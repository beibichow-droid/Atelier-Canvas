//! Existing-browser Google Cloud Credits bridge. No browser credentials or cookies enter the app.
use axum::{extract::{DefaultBodyLimit, State}, http::{HeaderMap, StatusCode}, routing::{get, post}, Json, Router};
use serde_json::{json, Value};
use std::{path::{Path, PathBuf}, sync::{Mutex, OnceLock}, time::{Duration, Instant}};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_opener::OpenerExt;

const BILLING_HOME: &str = "https://console.cloud.google.com/billing";
static LAST_ATTEMPT: Mutex<Option<Instant>> = Mutex::new(None);
static LAST_SUCCESS: Mutex<Option<Instant>> = Mutex::new(None);
static LAST_SEEN: Mutex<Option<Instant>> = Mutex::new(None);
static PENDING: Mutex<Option<Job>> = Mutex::new(None);
static JOB_NOTIFY: OnceLock<tokio::sync::Notify> = OnceLock::new();

struct Job {
    id: String,
    billing_account_id: String,
    claimed: bool,
    sender: tokio::sync::oneshot::Sender<Value>,
}

fn job_notify() -> &'static tokio::sync::Notify {
    JOB_NOTIFY.get_or_init(tokio::sync::Notify::new)
}

fn valid_billing_account_id(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let candidate = if let Some(idx) = trimmed.find("/billing/") {
        let rest = &trimmed[idx + "/billing/".len()..];
        rest.split(|c| c == '/' || c == '?' || c == '#').next().unwrap_or("")
    } else {
        trimmed
    };
    let upper = candidate.trim().to_ascii_uppercase();
    let parts: Vec<&str> = upper.split('-').collect();
    if parts.len() == 3 && parts.iter().all(|p| p.len() == 6 && p.bytes().all(|b| b.is_ascii_alphanumeric())) {
        Some(upper)
    } else {
        None
    }
}

fn credits_url_for(billing_account_id: &str) -> String {
    match valid_billing_account_id(billing_account_id) {
        Some(id) => format!("{BILLING_HOME}/{id}/credits/all"),
        None => BILLING_HOME.to_string(),
    }
}

fn extension_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|_| "无法读取本机目录")?.join("extensions").join("google-balance"))
}

fn write_extension_files(directory: &Path) -> Result<(), String> {
    std::fs::create_dir_all(directory).map_err(|_| "无法创建扩展目录")?;
    for (name, contents) in [
        ("manifest.json", include_str!("../../browser-extensions/google-balance/manifest.json")),
        ("background.js", include_str!("../../browser-extensions/google-balance/background.js")),
        ("popup.html", include_str!("../../browser-extensions/google-balance/popup.html")),
        ("popup.js", include_str!("../../browser-extensions/google-balance/popup.js")),
        ("read-balance.js", include_str!("google_billing_page.js")),
    ] {
        let target = directory.join(name);
        if std::fs::read_to_string(&target).ok().as_deref() != Some(contents) {
            std::fs::write(target, contents).map_err(|_| "无法写入扩展文件")?;
        }
    }
    Ok(())
}

fn token_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|_| "无法读取本机目录")?.join("google-balance-bridge-token"))
}

fn read_token(app: &AppHandle) -> Option<String> {
    let value = std::fs::read_to_string(token_path(app).ok()?).ok()?;
    (value.len() == 64 && value.bytes().all(|v| v.is_ascii_hexdigit())).then_some(value)
}

fn authorized(app: &AppHandle, headers: &HeaderMap) -> bool {
    let Some(token) = read_token(app) else { return false; };
    headers.get("authorization").and_then(|v| v.to_str().ok()) == Some(format!("Bearer {token}").as_str())
}

fn ensure_bridge(app: &AppHandle) {
    app.state::<crate::ExtensionBridgeManaged>().0.ensure_running();
}

fn claim_pending_job() -> Result<Option<Value>, StatusCode> {
    let mut pending = PENDING.lock().map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(pending.as_mut().filter(|job| !job.claimed).map(|job| {
        job.claimed = true;
        json!({
            "id": job.id,
            "billingAccountId": job.billing_account_id,
        })
    }))
}

#[tauri::command]
pub async fn google_billing_login(app: AppHandle, billing_account_id: Option<String>) -> Result<(), String> {
    ensure_bridge(&app);
    let url = credits_url_for(billing_account_id.as_deref().unwrap_or(""));
    app.opener().open_url(url, None::<&str>).map_err(|_| "无法打开默认浏览器".to_string())
}

#[tauri::command]
pub async fn google_billing_status(app: AppHandle) -> Result<Value, String> {
    ensure_bridge(&app);
    let directory = extension_dir(&app)?;
    if directory.exists() {
        let _ = write_extension_files(&directory);
    }
    let has_token = read_token(&app).is_some();
    let last_seen_ago = LAST_SEEN.lock().map_err(|_| "连接状态不可用")?.map(|last| last.elapsed().as_secs());
    let connected = has_token && last_seen_ago.is_some_and(|secs| secs < 90);
    Ok(json!({
        "hasToken": has_token,
        "connected": connected,
        "lastSeenAgoSec": last_seen_ago,
        "extensionDirectory": directory.to_string_lossy(),
    }))
}

#[tauri::command]
pub async fn google_billing_extension_setup(app: AppHandle) -> Result<Value, String> {
    let directory = extension_dir(&app)?;
    write_extension_files(&directory)?;
    let token = match read_token(&app) {
        Some(token) => token,
        None => {
            let token = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
            std::fs::write(token_path(&app)?, &token).map_err(|_| "无法保存本机连接码")?;
            token
        }
    };
    ensure_bridge(&app);
    Ok(json!({ "directory": directory.to_string_lossy(), "token": token }))
}

#[tauri::command]
pub async fn google_billing_logout(app: AppHandle) -> Result<(), String> {
    let path = token_path(&app)?;
    if path.exists() {
        std::fs::remove_file(path).map_err(|_| "无法清除本机连接码")?;
    }
    *LAST_SEEN.lock().map_err(|_| "连接状态不可用")? = None;
    *LAST_ATTEMPT.lock().map_err(|_| "连接状态不可用")? = None;
    *LAST_SUCCESS.lock().map_err(|_| "连接状态不可用")? = None;
    if let Some(job) = PENDING.lock().map_err(|_| "连接状态不可用")?.take() {
        let _ = job.sender.send(json!({"error": "已断开浏览器连接。"}));
    }
    Ok(())
}

async fn status(State(app): State<AppHandle>, headers: HeaderMap) -> Result<Json<Value>, StatusCode> {
    if !authorized(&app, &headers) { return Err(StatusCode::UNAUTHORIZED); }
    *LAST_SEEN.lock().map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)? = Some(Instant::now());
    Ok(Json(json!({"ok": true})))
}

async fn pending(State(app): State<AppHandle>, headers: HeaderMap) -> Result<Json<Value>, StatusCode> {
    if !authorized(&app, &headers) { return Err(StatusCode::UNAUTHORIZED); }
    *LAST_SEEN.lock().map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)? = Some(Instant::now());
    let wait_secs = headers
        .get("x-atelier-wait")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0)
        .min(25);

    let notified = job_notify().notified();
    if let Some(job) = claim_pending_job()? {
        return Ok(Json(json!({"job": job})));
    }
    if wait_secs > 0 {
        let _ = tokio::time::timeout(Duration::from_secs(wait_secs), notified).await;
        *LAST_SEEN.lock().map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)? = Some(Instant::now());
        if let Some(job) = claim_pending_job()? {
            return Ok(Json(json!({"job": job})));
        }
    }
    Ok(Json(json!({"job": Value::Null})))
}

async fn result(State(app): State<AppHandle>, headers: HeaderMap, Json(value): Json<Value>) -> Result<Json<Value>, StatusCode> {
    if !authorized(&app, &headers) { return Err(StatusCode::UNAUTHORIZED); }
    *LAST_SEEN.lock().map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)? = Some(Instant::now());
    let mut pending = PENDING.lock().map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    if pending.as_ref().map_or(true, |job| value.get("id").and_then(Value::as_str) != Some(job.id.as_str())) {
        return Err(StatusCode::CONFLICT);
    }
    if let Some(job) = pending.take() {
        let _ = job.sender.send(value);
    }
    Ok(Json(json!({"ok": true})))
}

async fn push(State(app): State<AppHandle>, headers: HeaderMap, Json(value): Json<Value>) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    if !authorized(&app, &headers) {
        return Err((StatusCode::UNAUTHORIZED, Json(json!({"error": "画布未连接或连接码已失效，请重新连接。"}))));
    }
    if let Ok(mut last) = LAST_SEEN.lock() { *last = Some(Instant::now()); }
    let snapshot = verified_balance(&value, "").map_err(|error| (StatusCode::BAD_REQUEST, Json(json!({"error": error}))))?;
    if let Ok(mut last) = LAST_SUCCESS.lock() { *last = Some(Instant::now()); }
    if let Ok(mut last) = LAST_ATTEMPT.lock() { *last = Some(Instant::now()); }
    let _ = app.emit("google-billing-snapshot", &snapshot);
    Ok(Json(json!({"ok": true, "snapshot": snapshot})))
}

pub fn router(app: AppHandle) -> Router {
    Router::new()
        .route("/google-billing/status", get(status))
        .route("/google-billing/pending", get(pending))
        .route("/google-billing/result", post(result).layer(DefaultBodyLimit::max(32768)))
        .route("/google-billing/push", post(push).layer(DefaultBodyLimit::max(32768)))
        .with_state(app)
}

fn sanitize_currency(raw: Option<&str>) -> String {
    let trimmed = raw.unwrap_or("$").trim();
    if trimmed.is_empty() || trimmed.len() > 8 {
        return "$".to_string();
    }
    if trimmed.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '$' | '¥' | '€' | '£' | ' ')) {
        trimmed.to_string()
    } else {
        "$".to_string()
    }
}

fn sanitize_credits(raw: Option<&Value>) -> Vec<Value> {
    let Some(arr) = raw.and_then(Value::as_array) else { return Vec::new(); };
    arr.iter()
        .take(20)
        .filter_map(|item| {
            let remaining = item.get("remaining").and_then(Value::as_f64).filter(|v| v.is_finite() && *v >= 0.0)?;
            let original = item.get("original").and_then(Value::as_f64).filter(|v| v.is_finite() && *v >= 0.0);
            let name = item.get("name").and_then(Value::as_str).unwrap_or("赠金").trim().chars().take(120).collect::<String>();
            let credit_id = item.get("creditId").and_then(Value::as_str).map(|s| s.trim().chars().take(80).collect::<String>());
            Some(json!({
                "name": if name.is_empty() { "赠金".to_string() } else { name },
                "remaining": (remaining * 100.0).round() / 100.0,
                "original": original.map(|v| (v * 100.0).round() / 100.0),
                "creditId": credit_id,
            }))
        })
        .collect()
}

fn verified_balance(page: &Value, expected_account_id: &str) -> Result<Value, String> {
    if let Some(error) = page.get("error").and_then(Value::as_str) {
        return Err(error.chars().take(300).collect());
    }
    let balance = page
        .get("balance")
        .and_then(Value::as_f64)
        .filter(|v| v.is_finite() && *v >= 0.0)
        .ok_or("Google Cloud 赠金余额格式无效")?;
    let account_id = page
        .get("billingAccountId")
        .and_then(Value::as_str)
        .and_then(valid_billing_account_id)
        .ok_or("无法确认 Google Cloud 结算账号 ID")?;
    if let Some(expected) = valid_billing_account_id(expected_account_id) {
        if expected != account_id {
            return Err("当前浏览器打开的 Google Cloud 结算账号与画布配置不一致，请切换账号或修改结算账号 ID。".into());
        }
    }
    let original_total = page
        .get("originalTotal")
        .and_then(Value::as_f64)
        .filter(|v| v.is_finite() && *v >= 0.0)
        .map(|v| (v * 100.0).round() / 100.0);
    let currency = sanitize_currency(page.get("currency").and_then(Value::as_str));
    let credits = sanitize_credits(page.get("credits"));
    let checked_at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|_| "系统时间无效")?
        .as_millis() as u64;
    Ok(json!({
        "balance": (balance * 100.0).round() / 100.0,
        "originalTotal": original_total,
        "currency": currency,
        "billingAccountId": account_id,
        "credits": credits,
        "source": "extension",
        "checkedAt": checked_at,
    }))
}

#[tauri::command]
pub async fn google_billing_sync(app: AppHandle, billing_account_id: String, manual: bool) -> Result<Value, String> {
    ensure_bridge(&app);
    if let Ok(directory) = extension_dir(&app) {
        if directory.exists() {
            let _ = write_extension_files(&directory);
        }
    }
    if read_token(&app).is_none()
        || !LAST_SEEN
            .lock()
            .map_err(|_| "连接状态不可用")?
            .is_some_and(|last| last.elapsed() < Duration::from_secs(90))
    {
        return Err("请先加载 Google 赠金同步扩展，并在扩展中粘贴画布连接码；浏览器需保持运行。".into());
    }
    {
        let mut last_attempt = LAST_ATTEMPT.lock().map_err(|_| "连接状态不可用")?;
        if manual {
            let last_success = LAST_SUCCESS.lock().map_err(|_| "连接状态不可用")?;
            if last_success.is_some_and(|last| last.elapsed() < Duration::from_secs(30))
                || last_attempt.is_some_and(|last| last.elapsed() < Duration::from_secs(3))
            {
                return Err("刚刚已同步，请稍后再试。".into());
            }
        } else if last_attempt.is_some_and(|last| last.elapsed() < Duration::from_secs(300)) {
            return Err("刚刚已同步，请稍后再试。".into());
        }
        *last_attempt = Some(Instant::now());
    }
    let normalized_account = valid_billing_account_id(&billing_account_id).unwrap_or_default();
    let id = uuid::Uuid::new_v4().to_string();
    let (sender, receiver) = tokio::sync::oneshot::channel();
    {
        let mut pending = PENDING.lock().map_err(|_| "连接状态不可用")?;
        if pending.is_some() {
            return Err("赠金余额正在同步，请稍候。".into());
        }
        *pending = Some(Job {
            id: id.clone(),
            billing_account_id: normalized_account.clone(),
            claimed: false,
            sender,
        });
    }
    job_notify().notify_waiters();
    let result = tokio::time::timeout(Duration::from_secs(60), receiver).await;
    {
        let mut pending = PENDING.lock().map_err(|_| "连接状态不可用")?;
        if pending.as_ref().is_some_and(|job| job.id == id) {
            *pending = None;
        }
    }
    match result {
        Ok(Ok(value)) => {
            let verified = verified_balance(&value, &normalized_account)?;
            if let Ok(mut last_success) = LAST_SUCCESS.lock() {
                *last_success = Some(Instant::now());
            }
            Ok(verified)
        }
        _ => Err("浏览器扩展未回传赠金余额，请确认浏览器仍在运行，并打开 Google Cloud 赠金页检查登录状态。".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_billing_account_id_from_raw_or_url() {
        assert_eq!(
            valid_billing_account_id("01128c-a8a803-e981cd"),
            Some("01128C-A8A803-E981CD".to_string())
        );
        assert_eq!(
            valid_billing_account_id("https://console.cloud.google.com/billing/01128C-A8A803-E981CD/credits/all?organizationId=0"),
            Some("01128C-A8A803-E981CD".to_string())
        );
        assert_eq!(valid_billing_account_id("not-an-account"), None);
    }

    #[test]
    fn validates_google_credits_snapshot_without_trusting_client_time() {
        let value = verified_balance(
            &json!({
                "balance": 3134.9,
                "originalTotal": 3134.9,
                "currency": "$",
                "billingAccountId": "01128C-A8A803-E981CD",
                "credits": [
                    { "name": "迎新赠金", "remaining": 2351.17, "original": 2351.17, "creditId": "Starter:Credit-1" },
                    { "name": "Google Developer Program", "remaining": 783.73, "original": 783.73, "creditId": "c8a6f187" }
                ],
                "checkedAt": 0
            }),
            "01128C-A8A803-E981CD",
        )
        .unwrap();
        assert_eq!(value["balance"], 3134.9);
        assert_eq!(value["billingAccountId"], "01128C-A8A803-E981CD");
        assert_eq!(value["credits"].as_array().unwrap().len(), 2);
        assert!(value["checkedAt"].as_u64().unwrap() > 0);
        assert!(verified_balance(
            &json!({"balance": 100.0, "billingAccountId": "AAAAAA-BBBBBB-CCCCCC"}),
            "01128C-A8A803-E981CD"
        )
        .is_err());
        assert!(verified_balance(
            &json!({"balance": -1.0, "billingAccountId": "01128C-A8A803-E981CD"}),
            ""
        )
        .is_err());
    }
}

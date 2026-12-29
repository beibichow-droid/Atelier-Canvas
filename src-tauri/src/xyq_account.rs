//! Account cookies stay in a dedicated WebView profile and never cross IPC.
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use std::time::Duration;

const LABEL: &str = "account-xyq";
const HOME: &str = "https://xyq.jianying.com/home?tab_name=home";
#[cfg(not(target_os = "windows"))]
const PROFILE: &str = "https://xyq.jianying.com/passport/web/account/info/?aid=795647&language=zh&account_app_language=zh-CN&account_sdk_source=web";
const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";
static ACCOUNT_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountStatus { logged_in: bool, display_name: Option<String>, login_pending: bool }

fn account_window(app: &AppHandle, create: bool) -> Result<Option<WebviewWindow>, String> {
    if let Some(window) = app.get_webview_window(LABEL) { return Ok(Some(window)); }
    let directory = app.path().app_data_dir().map_err(|_| "无法读取账号目录")?.join("accounts").join("xyq");
    if !create && !directory.exists() { return Ok(None); }
    std::fs::create_dir_all(&directory).map_err(|_| "无法创建账号目录")?;
    // This label deliberately has no application IPC capability (unlike main/wsb-*).
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External("https://xyq.jianying.com".parse().unwrap()))
        .title("小云雀账号登录").inner_size(1120.0, 820.0).center().visible(false)
        .data_directory(directory).user_agent(USER_AGENT)
        .on_navigation(|url| url.scheme() == "https" || url.as_str() == "about:blank")
        .on_new_window(|url, _| {
            if url.scheme() == "https" { tauri::webview::NewWindowResponse::Allow }
            else { tauri::webview::NewWindowResponse::Deny }
        })
        .build().map_err(|_| "无法创建小云雀登录窗口")?;
    let hidden = window.clone();
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event { api.prevent_close(); let _ = hidden.hide(); }
    });
    Ok(Some(window))
}

#[tauri::command]
pub async fn xyq_account_login(app: AppHandle, force: bool) -> Result<(), String> {
    let _guard = ACCOUNT_LOCK.lock().await;
    let window = account_window(&app, true)?.ok_or("无法创建登录窗口")?;
    if force { clear_session(&window)?; }
    window.navigate(HOME.parse().unwrap()).map_err(|_| "无法打开登录页")?;
    window.show().map_err(|_| "无法显示登录窗口")?;
    window.set_focus().map_err(|_| "无法聚焦登录窗口".to_string())
}

fn clear_session(window: &WebviewWindow) -> Result<(), String> {
    window.navigate("about:blank".parse().unwrap()).map_err(|_| "无法停止账号页面")?;
    window.clear_all_browsing_data().map_err(|_| "无法清除账号登录状态")?;
    // Verify deletion rather than assuming a successful call means logout completed.
    if window.cookies().map_err(|_| "无法检查账号状态")?.iter().any(|cookie| {
        cookie.domain().unwrap_or("").trim_start_matches('.').ends_with("jianying.com")
            && matches!(cookie.name(), "sessionid" | "sessionid_ss" | "sid_tt" | "sid_guard")
    }) { return Err("账号状态尚未清除，请重试".into()); }
    Ok(())
}

#[tauri::command]
pub async fn xyq_account_logout(app: AppHandle) -> Result<(), String> {
    let _guard = ACCOUNT_LOCK.lock().await;
    if let Some(window) = account_window(&app, false)? {
        clear_session(&window)?;
        window.hide().map_err(|_| "无法关闭登录窗口")?;
    }
    Ok(())
}

fn verified_profile(value: &Value) -> Option<&Value> {
    if value.get("code").is_some_and(|v| v.as_i64() != Some(0) && v.as_str() != Some("0")) { return None; }
    let data = value.get("data").unwrap_or(value);
    [Some(data), data.get("user"), data.get("user_info"), data.get("account"), data.get("userInfo"), data.get("profile")].into_iter().flatten().find(|profile| {
        ["user_id", "userId", "uid", "id", "account_id", "accountId", "open_id", "openId", "passport_uid", "passportUid", "sec_uid", "secUid", "unique_id", "uniqueId", "user_unique_id", "userUniqueId"].iter().any(|key| {
            profile.get(key).is_some_and(|id| id.as_str().is_some_and(|s| !s.is_empty() && s != "0") || id.as_u64().is_some_and(|n| n > 0))
        })
    })
}

#[tauri::command]
pub async fn xyq_account_status(app: AppHandle) -> Result<AccountStatus, String> {
    let _guard = ACCOUNT_LOCK.lock().await;
    let Some(window) = account_window(&app, false)? else {
        return Ok(AccountStatus { logged_in: false, display_name: None, login_pending: false });
    };
    let mut status = AccountStatus { logged_in: false, display_name: None, login_pending: window.is_visible().unwrap_or(false) };
    let checked = browser_profile(window.clone()).await?;
    if checked.get("pending").and_then(Value::as_bool) == Some(true) { return Ok(status); }
    if checked.get("status").and_then(Value::as_u64) == Some(401) { return Ok(status); }
    if checked.get("status").and_then(Value::as_u64) == Some(403) { return Err("小云雀暂未允许账号验证（403），请在登录页完成验证后刷新".into()); }
    if checked.get("ok").and_then(Value::as_bool) != Some(true) { return Err("账号验证服务暂不可用，请稍后刷新".into()); }
    let payload = checked.get("profile").unwrap_or(&Value::Null);
    if let Some(profile) = verified_profile(payload) {
        status.logged_in = true; status.login_pending = false;
        status.display_name = ["screen_name", "name", "nickname", "nick_name", "username"].iter().find_map(|key| profile.get(key).and_then(Value::as_str)).map(str::to_owned);
        let _ = window.hide();
    }
    Ok(status)
}

#[cfg(target_os = "windows")]
async fn browser_profile(window: WebviewWindow) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
        use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2CallDevToolsProtocolMethodCompletedHandler;
        let (tx, rx) = std::sync::mpsc::channel::<Result<Value, String>>();
        window.with_webview(move |platform| {
            let webview = match unsafe { platform.controller().CoreWebView2() } {
                Ok(view) => view,
                Err(_) => { let _ = tx.send(Err("无法访问登录窗口".into())); return; }
            };
            let params = serde_json::json!({
                "expression": include_str!("xyq_account_profile.js"),
                "awaitPromise": true, "returnByValue": true,
            }).to_string();
            let params: Vec<u16> = params.encode_utf16().chain(Some(0)).collect();
            let completed = tx.clone();
            let handler: ICoreWebView2CallDevToolsProtocolMethodCompletedHandler =
                CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |hr, json| {
                    let result = if hr.is_ok() {
                        serde_json::from_str::<Value>(&json).ok()
                            .filter(|value| value.get("exceptionDetails").is_none())
                            .and_then(|value| value.get("result")?.get("value").cloned())
                            .ok_or_else(|| "登录页尚未就绪或账号验证失败，请稍后刷新".to_string())
                    } else { Err("无法在登录窗口验证账号".into()) };
                    let _ = completed.send(result);
                    Ok(())
                })).into();
            if unsafe { webview.CallDevToolsProtocolMethod(windows_core::w!("Runtime.evaluate"), windows_core::PCWSTR(params.as_ptr()), &handler) }.is_err() {
                let _ = tx.send(Err("无法启动账号验证".into()));
            }
        }).map_err(|_| "无法访问登录窗口")?;
        rx.recv_timeout(Duration::from_secs(16)).map_err(|_| "账号验证超时，请刷新重试".to_string())?
    }).await.map_err(|_| "账号验证中断".to_string())?
}

#[cfg(not(target_os = "windows"))]
async fn browser_profile(window: WebviewWindow) -> Result<Value, String> {
    let cookies = window.cookies_for_url(PROFILE.parse().unwrap()).map_err(|_| "无法读取登录状态")?;
    let cookie_header = cookies.iter().map(|c| format!("{}={}", c.name(), c.value())).collect::<Vec<_>>().join("; ");
    let client = reqwest::Client::builder().timeout(Duration::from_secs(15)).redirect(reqwest::redirect::Policy::none()).build().map_err(|_| "无法检查账号")?;
    let response = client.get(PROFILE).header("Cookie", cookie_header).header("User-Agent", USER_AGENT).header("Referer", HOME)
        .header("appid", "795647").header("appvr", "1.1.4").header("pf", "7").header("entrance-from", "web")
        .send().await.map_err(|_| "账号验证网络请求失败")?;
    let status = response.status();
    let payload: Value = response.json().await.map_err(|_| "无法解析账号验证结果")?;
    Ok(serde_json::json!({ "ok": status.is_success(), "status": status.as_u16(), "profile": payload }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn requires_verified_identity_not_display_name_or_cookie() {
        assert!(verified_profile(&json!({"code": 0, "data": {"user_id": "123", "name": "test"}})).is_some());
        assert!(verified_profile(&json!({"data": {"user_info": {"uid": 123}}})).is_some());
        assert!(verified_profile(&json!({"code": "0", "data": {"userInfo": {"userUniqueId": "123"}}})).is_some());
        for invalid in [json!({"data": {"name": "test"}}), json!({"code": 401, "data": {"uid": 123}}), json!({"data": {"uid": "0"}})] {
            assert!(verified_profile(&invalid).is_none());
        }
    }
}

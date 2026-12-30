//! 供 Chrome 扩展与 Tauri 桌面画布联动：本机 HTTP 桥（扩展无法注入 WebView）
//! 端口 47328：POST 创建 gen-image；GET/POST 同步 Skill 快照（CORS *）
//! Codex 本地桥接：/agent/*（兼容 /tuai/agent/*、/jiubanbn/agent/*）

use axum::{
    body::Body,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Router,
};
use serde::Deserialize;
use serde_json::Value;
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use tower_http::cors::{Any, CorsLayer};

use crate::local_bridge::{
    append_action_log, extract_action_node_id, is_agent_linked, is_allowed_agent_action,
    mark_agent_linked, prepare_agent_action_for_emit, touch_request, validate_agent_action_body,
    validate_connect_instructions, verify_bearer_token, LocalBridgeState, APP_NAME,
    BRIDGE_INSTRUCTION_HEAD, BRIDGE_INSTRUCTION_LINE_COUNT, BRIDGE_INSTRUCTION_TAIL,
    BRIDGE_VERSION,
};

/// 与扩展 `background.js` 中 `TAURI_EXTENSION_BRIDGE_PORT` 一致
pub const EXTENSION_BRIDGE_PORT: u16 = 47328;

/// Axum 0.7 默认请求体约 2MB；Skill 参考图以 data URL 随「发送到画布」一并 POST，易超限导致桥返回 413、
/// 扩展无法回退注入 Tauri WebView，表现为带图发送失败。本路由仅监听本机回环，放宽上限。
const CODEX_CREATE_BODY_LIMIT_BYTES: usize = 128 * 1024 * 1024;

#[derive(Clone)]
struct BridgeState {
    app: AppHandle,
    /// 画布前端 POST 的 raw JSON 数组字符串，扩展 GET 拉取
    skills_json: Arc<Mutex<String>>,
    canvas_state_json: Arc<Mutex<String>>,
    capabilities_json: Arc<Mutex<String>>,
    local_bridge: Arc<LocalBridgeState>,
    production_api: Arc<Mutex<ProductionApiRuntime>>,
    canvas_replies: Arc<Mutex<HashMap<String, tokio::sync::oneshot::Sender<Value>>>>,
}

struct ProductionApiRuntime {
    enabled: bool,
    scopes: Vec<String>,
    snapshot: Value,
    idempotency: HashMap<String, Value>,
    idempotency_order: VecDeque<String>,
}

impl Default for ProductionApiRuntime {
    fn default() -> Self {
        Self {
            enabled: false,
            scopes: vec!["read".to_string(), "run".to_string()],
            snapshot: serde_json::json!({
                "ok": true,
                "recipes": [],
                "activeRun": null,
                "queue": { "running": 0, "queued": 0, "maxConcurrent": 0 },
                "apiRequests": []
            }),
            idempotency: HashMap::new(),
            idempotency_order: VecDeque::new(),
        }
    }
}

#[derive(Debug, Deserialize)]
struct CodexCreateBody {
    #[serde(default)]
    zh: String,
    #[serde(default)]
    en: String,
    #[serde(default)]
    json: String,
    /// 扩展当前选中的「中文/英文/JSON」对应正文
    #[serde(default, rename = "nodePrompt")]
    node_prompt: String,
    #[serde(default, rename = "activeFormat")]
    active_format: String,
    /// Skill 参考图 data URL（与 gen-image 自动连线）
    #[serde(default, rename = "referenceImages")]
    reference_images: Vec<String>,
    /// 与 referenceImages 同序：源文件名等，供画布节点标题
    #[serde(default, rename = "referenceImageNames")]
    reference_image_names: Vec<String>,
}

fn json_response(status: StatusCode, body: String) -> Response {
    let mut res = Response::new(Body::from(body));
    *res.status_mut() = status;
    res.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    res
}

fn bearer_from_headers(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
}

async fn health_handler() -> impl IntoResponse {
    json_response(
        StatusCode::OK,
        r#"{"ok":true,"service":"jiubanbn-extension-bridge"}"#.to_string(),
    )
}

async fn skills_get_handler(State(state): State<BridgeState>) -> impl IntoResponse {
    touch_request(&state.local_bridge);
    let s = state
        .skills_json
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "[]".to_string());
    json_response(StatusCode::OK, s)
}

async fn skills_push_handler(State(state): State<BridgeState>, body: String) -> impl IntoResponse {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        if let Ok(mut g) = state.skills_json.lock() {
            *g = "[]".to_string();
        }
    } else if let Ok(mut g) = state.skills_json.lock() {
        *g = body;
    }
    json_response(StatusCode::OK, r#"{"ok":true}"#.to_string())
}

async fn agent_health_handler() -> impl IntoResponse {
    let body = serde_json::json!({
        "ok": true,
        "appName": APP_NAME,
        "version": env!("CARGO_PKG_VERSION"),
        "bridgeVersion": BRIDGE_VERSION,
        "authRequired": true,
        "service": "tuai-canvas-agent",
        "transport": "localBridgeOnly",
        "actionPath": "/agent/action",
        "connectPath": "/agent/connect",
        "connectRequired": true,
        "instructionLineCount": BRIDGE_INSTRUCTION_LINE_COUNT,
        "mcpDisabled": false,
        "canvasMcpPath": "/canvas/v1/request"
    });
    json_response(StatusCode::OK, body.to_string())
}

fn default_capabilities_json() -> String {
    const EMBEDDED: &str = include_str!("../../src/config/builtin-canvas-agent-capabilities.json");
    EMBEDDED.trim().to_string()
}

#[derive(Debug, Deserialize)]
struct CapabilitiesQuery {
    mode: Option<String>,
}

fn quick_capabilities_json() -> String {
    serde_json::json!({
        "ok": true,
        "version": "quick-1",
        "actions": [
            "gen_image",
            "write_text",
            "create_image_series",
            "create_node",
            "connect_nodes",
            "connect_multi_refs",
            "run_generation"
        ],
        "nodeTypes": ["input-image", "gen-image", "gen-video", "text-node"],
        "quickStart": [
            "用户粘贴桥接凭证后，必须先 POST /connect，Body: {\"instructions\":\"<用户粘贴的全文>\"}，Header: Authorization: Bearer <token>；格式必须与画布复制说明逐字一致（4 行，缺字改字均失败）。",
            "connect 成功后再 GET /health 与 GET /capabilities?mode=quick；面向用户只回复「已链接」。",
            "连接确认成功只回复：已链接。",
            "已从 GET /state 定位 referenceNodeId 后，直接一次 POST /action create_image_series；不要先读 workflows、不要在 Node REPL 里分步试变量。",
            "POST /action 必须是 { \"action\":\"…\", \"payload\":{…} }；referenceNodeId 与 prompts[] 只能放在 payload 内。ok 但 count=0 说明未包裹 payload，整包重发。",
            "多图生成首选 create_image_series：只需传 referenceNodeId、model、ratio、resolution、prompts[]、platformGroup?，画布会逐张创建、连接参考图并立即 run_generation。",
            "不要自己反复 create/connect/run；除非 create_image_series 不满足任务。",
            "发送图片到画布使用 create_node type=input-image，可传 content/url/filePath/path；画布会转成本地缩略图与原图缓存。",
            "create_node 返回 nodeId，后续直接使用，不要为 nodeId 反复 GET /state。",
            "切换模型 Key 分组：GET /capabilities 的 platformGroups.options 列出可用分组；update_node/create_node 的 settings.platformGroup=options[].value；用户说「用 gemini-t3 分组的 key」即 platformGroup=gemini-t3。",
            "中文请求用 UTF-8 JSON，避免 PowerShell ConvertTo-Json。"
        ],
        "transport": {
            "mode": "localBridgeOnly",
            "actionPath": "/agent/action",
            "connectPath": "/agent/connect",
            "connectRequired": true,
            "contentType": "application/json; charset=utf-8"
        },
        "instructionFormat": {
            "lineCount": BRIDGE_INSTRUCTION_LINE_COUNT,
            "lines": [
                BRIDGE_INSTRUCTION_HEAD,
                "Base URL: {baseUrl}",
                "Authorization: Bearer {token}",
                BRIDGE_INSTRUCTION_TAIL
            ],
            "strict": true
        }
    }).to_string()
}

async fn agent_capabilities_get_handler(
    State(state): State<BridgeState>,
    Query(query): Query<CapabilitiesQuery>,
) -> impl IntoResponse {
    touch_request(&state.local_bridge);
    if query
        .mode
        .as_deref()
        .map(|m| m.eq_ignore_ascii_case("quick"))
        .unwrap_or(false)
    {
        return json_response(StatusCode::OK, quick_capabilities_json());
    }
    let s = state
        .capabilities_json
        .lock()
        .map(|g| {
            let v = g.clone();
            if v.trim().is_empty() {
                default_capabilities_json()
            } else {
                v
            }
        })
        .unwrap_or_else(|_| default_capabilities_json());
    json_response(StatusCode::OK, s)
}

async fn agent_capabilities_push_handler(
    State(state): State<BridgeState>,
    body: String,
) -> impl IntoResponse {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return json_response(
            StatusCode::BAD_REQUEST,
            r#"{"ok":false,"error":"empty capabilities"}"#.to_string(),
        );
    }
    if serde_json::from_str::<Value>(trimmed).is_err() {
        return json_response(
            StatusCode::BAD_REQUEST,
            r#"{"ok":false,"error":"invalid capabilities json"}"#.to_string(),
        );
    }
    if let Ok(mut g) = state.capabilities_json.lock() {
        *g = body;
    }
    json_response(StatusCode::OK, r#"{"ok":true}"#.to_string())
}

async fn agent_state_get_handler(
    State(state): State<BridgeState>,
    headers: HeaderMap,
) -> impl IntoResponse {
    touch_request(&state.local_bridge);
    if !verify_bearer_token(&state.local_bridge, bearer_from_headers(&headers)) {
        let minimal = r#"{"ok":true,"version":1,"authRequired":true,"linked":false,"nodeCount":0,"connectionCount":0}"#;
        if let Ok(full) = state.canvas_state_json.lock() {
            if let Ok(parsed) = serde_json::from_str::<Value>(&full) {
                let node_count = parsed
                    .get("nodes")
                    .and_then(|v| v.as_array())
                    .map(|a| a.len())
                    .unwrap_or(0);
                let conn_count = parsed
                    .get("connections")
                    .and_then(|v| v.as_array())
                    .map(|a| a.len())
                    .unwrap_or(0);
                let body = serde_json::json!({
                    "ok": true,
                    "version": 1,
                    "authRequired": true,
                    "linked": false,
                    "nodeCount": node_count,
                    "connectionCount": conn_count
                });
                return json_response(StatusCode::OK, body.to_string());
            }
        }
        return json_response(StatusCode::OK, minimal.to_string());
    }
    if !is_agent_linked(&state.local_bridge) {
        return json_response(
            StatusCode::FORBIDDEN,
            r#"{"ok":false,"linked":false,"error":"agent not linked: POST /connect with exact bridge instructions"}"#
                .to_string(),
        );
    }
    let s = state
        .canvas_state_json
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| r#"{"ok":false,"error":"canvas state unavailable"}"#.to_string());
    json_response(StatusCode::OK, s)
}

async fn agent_state_push_handler(
    State(state): State<BridgeState>,
    body: String,
) -> impl IntoResponse {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return json_response(
            StatusCode::BAD_REQUEST,
            r#"{"ok":false,"error":"empty canvas state"}"#.to_string(),
        );
    }
    if serde_json::from_str::<Value>(trimmed).is_err() {
        return json_response(
            StatusCode::BAD_REQUEST,
            r#"{"ok":false,"error":"invalid canvas state json"}"#.to_string(),
        );
    }
    if let Ok(mut g) = state.canvas_state_json.lock() {
        *g = body;
    }
    json_response(StatusCode::OK, r#"{"ok":true}"#.to_string())
}

async fn agent_action_handler(
    State(state): State<BridgeState>,
    headers: HeaderMap,
    axum::Json(body): axum::Json<Value>,
) -> impl IntoResponse {
    touch_request(&state.local_bridge);
    if !verify_bearer_token(&state.local_bridge, bearer_from_headers(&headers)) {
        append_action_log(
            &state.local_bridge,
            body.get("action").and_then(Value::as_str).unwrap_or(""),
            extract_action_node_id(&body),
            false,
            Some("missing or invalid bearer token".to_string()),
        );
        return json_response(
            StatusCode::UNAUTHORIZED,
            r#"{"ok":false,"error":"missing or invalid bearer token"}"#.to_string(),
        );
    }
    if !is_agent_linked(&state.local_bridge) {
        append_action_log(
            &state.local_bridge,
            body.get("action").and_then(Value::as_str).unwrap_or(""),
            extract_action_node_id(&body),
            false,
            Some("agent not linked: POST /connect with exact bridge instructions".to_string()),
        );
        return json_response(
            StatusCode::FORBIDDEN,
            r#"{"ok":false,"linked":false,"error":"agent not linked: POST /connect with exact bridge instructions"}"#
                .to_string(),
        );
    }

    let action = body
        .get("action")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    let node_id = extract_action_node_id(&body);
    if action.is_empty() {
        append_action_log(
            &state.local_bridge,
            &action,
            node_id.clone(),
            false,
            Some("missing action".to_string()),
        );
        return json_response(
            StatusCode::BAD_REQUEST,
            r#"{"ok":false,"error":"missing action"}"#.to_string(),
        );
    }
    if !is_allowed_agent_action(&action) {
        append_action_log(
            &state.local_bridge,
            &action,
            node_id.clone(),
            false,
            Some("action not allowed".to_string()),
        );
        return json_response(
            StatusCode::FORBIDDEN,
            format!(r#"{{"ok":false,"error":"action not allowed: {}"}}"#, action),
        );
    }
    if let Err(reason) = validate_agent_action_body(&action, &body) {
        append_action_log(
            &state.local_bridge,
            &action,
            node_id.clone(),
            false,
            Some(reason.clone()),
        );
        return json_response(
            StatusCode::BAD_REQUEST,
            format!(r#"{{"ok":false,"error":"{}"}}"#, reason.replace('"', "'")),
        );
    }
    let mut emit_body = body;
    let success_json = prepare_agent_action_for_emit(&action, &mut emit_body);
    let logged_node_id = extract_action_node_id(&emit_body).or(node_id);
    if let Err(e) = state.app.emit("jiubanbn-agent-action", emit_body) {
        log::error!("[extension_bridge] agent action emit failed: {}", e);
        append_action_log(
            &state.local_bridge,
            &action,
            logged_node_id,
            false,
            Some(format!("emit failed: {e}")),
        );
        return json_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!(r#"{{"ok":false,"error":"emit failed: {}"}}"#, e),
        );
    }
    append_action_log(&state.local_bridge, &action, logged_node_id, true, None);
    json_response(StatusCode::OK, success_json)
}

#[derive(Debug, Deserialize)]
struct AgentConnectBody {
    instructions: String,
}

async fn agent_connect_handler(
    State(state): State<BridgeState>,
    headers: HeaderMap,
    axum::Json(body): axum::Json<AgentConnectBody>,
) -> impl IntoResponse {
    touch_request(&state.local_bridge);
    if !verify_bearer_token(&state.local_bridge, bearer_from_headers(&headers)) {
        return json_response(
            StatusCode::UNAUTHORIZED,
            r#"{"ok":false,"error":"missing or invalid bearer token"}"#.to_string(),
        );
    }
    let base_url = format!("http://127.0.0.1:{}/agent", EXTENSION_BRIDGE_PORT);
    let token = crate::local_bridge::get_local_bridge_token(&state.local_bridge);
    if let Err(reason) = validate_connect_instructions(&body.instructions, &token, &base_url) {
        append_action_log(
            &state.local_bridge,
            "connect",
            None,
            false,
            Some(reason.clone()),
        );
        return json_response(
            StatusCode::BAD_REQUEST,
            format!(
                r#"{{"ok":false,"linked":false,"error":"{}"}}"#,
                reason.replace('"', "'")
            ),
        );
    }
    mark_agent_linked(&state.local_bridge);
    append_action_log(&state.local_bridge, "connect", None, true, None);
    json_response(StatusCode::OK, r#"{"ok":true,"linked":true}"#.to_string())
}

async fn codex_create_handler(
    State(state): State<BridgeState>,
    axum::Json(body): axum::Json<CodexCreateBody>,
) -> impl IntoResponse {
    let np = body.node_prompt.trim();
    let z = body.zh.trim();
    if np.is_empty() && z.is_empty() {
        return json_response(
            StatusCode::BAD_REQUEST,
            r#"{"ok":false,"error":"missing nodePrompt or zh"}"#.to_string(),
        );
    }
    let node_prompt = if np.is_empty() { z } else { np };
    let payload = serde_json::json!({
        "zh": body.zh,
        "en": body.en,
        "json": body.json,
        "nodePrompt": node_prompt,
        "activeFormat": body.active_format,
        "referenceImages": body.reference_images,
        "referenceImageNames": body.reference_image_names,
    });
    if let Err(e) = state.app.emit("jiubanbn-codex-create-gen-image", payload) {
        log::error!("[extension_bridge] emit failed: {}", e);
        return json_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!(r#"{{"ok":false,"error":"emit failed: {}"}}"#, e),
        );
    }
    json_response(StatusCode::OK, r#"{"ok":true}"#.to_string())
}

fn production_api_scopes(values: Vec<String>) -> Vec<String> {
    let mut scopes = Vec::new();
    for value in values {
        let scope = value.trim().to_ascii_lowercase();
        if matches!(scope.as_str(), "read" | "run" | "control") && !scopes.contains(&scope) {
            scopes.push(scope);
        }
    }
    scopes
}

fn production_api_authorize(
    state: &BridgeState,
    headers: &HeaderMap,
    required_scope: &str,
) -> Result<(), Response> {
    touch_request(&state.local_bridge);
    if !verify_bearer_token(&state.local_bridge, bearer_from_headers(headers)) {
        return Err(json_response(
            StatusCode::UNAUTHORIZED,
            r#"{"ok":false,"error":"missing or invalid bearer token"}"#.to_string(),
        ));
    }
    let runtime = state.production_api.lock().map_err(|_| {
        json_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            r#"{"ok":false,"error":"production api state unavailable"}"#.to_string(),
        )
    })?;
    if !runtime.enabled {
        return Err(json_response(
            StatusCode::SERVICE_UNAVAILABLE,
            r#"{"ok":false,"error":"production api is disabled"}"#.to_string(),
        ));
    }
    if !runtime.scopes.iter().any(|scope| scope == required_scope) {
        return Err(json_response(
            StatusCode::FORBIDDEN,
            format!(
                r#"{{"ok":false,"error":"missing scope: {}"}}"#,
                required_scope
            ),
        ));
    }
    Ok(())
}

fn production_api_idempotency_key(headers: &HeaderMap, body: &Value) -> String {
    let header_value = headers
        .get("idempotency-key")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .trim()
        .chars()
        .take(160)
        .collect::<String>()
        .trim()
        .to_string();
    if !header_value.is_empty() {
        return header_value;
    }
    body.get("idempotencyKey")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim()
        .chars()
        .take(160)
        .collect::<String>()
        .trim()
        .to_string()
}

fn production_api_callback_url(body: &Value) -> Result<Option<String>, String> {
    let raw = body
        .get("callbackUrl")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim();
    if raw.is_empty() {
        return Ok(None);
    }
    if raw.len() > 2048 {
        return Err("callbackUrl is too long".to_string());
    }
    let mut parsed = reqwest::Url::parse(raw).map_err(|_| "callbackUrl is invalid".to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("callbackUrl must use http or https".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("callbackUrl must not contain credentials".to_string());
    }
    parsed.set_fragment(None);
    Ok(Some(parsed.to_string()))
}

fn production_api_enqueue(
    state: &BridgeState,
    action: &str,
    idempotency_key: &str,
    mut payload: Value,
) -> Response {
    if idempotency_key.is_empty() {
        return json_response(
            StatusCode::BAD_REQUEST,
            r#"{"ok":false,"error":"Idempotency-Key header is required"}"#.to_string(),
        );
    }
    let storage_key = format!("{}:{}", action, idempotency_key);
    if let Ok(runtime) = state.production_api.lock() {
        if let Some(existing) = runtime.idempotency.get(&storage_key) {
            let mut duplicate = existing.clone();
            duplicate["idempotent"] = Value::Bool(true);
            return json_response(StatusCode::OK, duplicate.to_string());
        }
    }

    let command_id = format!("production-api-{}", uuid::Uuid::new_v4());
    payload["commandId"] = Value::String(command_id.clone());
    payload["idempotencyKey"] = Value::String(idempotency_key.to_string());
    payload["action"] = Value::String(action.to_string());
    payload["receivedAt"] = Value::from(chrono::Utc::now().timestamp_millis());
    if let Err(error) = state.app.emit("production-api-command", payload) {
        return json_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            serde_json::json!({ "ok": false, "error": format!("emit failed: {error}") })
                .to_string(),
        );
    }

    let response = serde_json::json!({
        "ok": true,
        "accepted": true,
        "idempotent": false,
        "commandId": command_id,
        "status": "accepted"
    });
    if let Ok(mut runtime) = state.production_api.lock() {
        runtime
            .idempotency
            .insert(storage_key.clone(), response.clone());
        runtime.idempotency_order.push_back(storage_key);
        while runtime.idempotency_order.len() > 200 {
            if let Some(oldest) = runtime.idempotency_order.pop_front() {
                runtime.idempotency.remove(&oldest);
            }
        }
    }
    json_response(StatusCode::ACCEPTED, response.to_string())
}

async fn production_api_health_handler(State(state): State<BridgeState>) -> impl IntoResponse {
    let (enabled, scopes) = state
        .production_api
        .lock()
        .map(|runtime| (runtime.enabled, runtime.scopes.clone()))
        .unwrap_or((false, Vec::new()));
    json_response(
        StatusCode::OK,
        serde_json::json!({
            "ok": true,
            "service": "qiaodoumayi-production-api",
            "version": 1,
            "enabled": enabled,
            "authRequired": true,
            "scopes": scopes
        })
        .to_string(),
    )
}

async fn production_api_state_handler(
    State(state): State<BridgeState>,
    headers: HeaderMap,
) -> impl IntoResponse {
    if let Err(response) = production_api_authorize(&state, &headers, "read") {
        return response;
    }
    let snapshot = state
        .production_api
        .lock()
        .map(|runtime| runtime.snapshot.clone())
        .unwrap_or_else(|_| serde_json::json!({ "ok": false, "error": "snapshot unavailable" }));
    json_response(StatusCode::OK, snapshot.to_string())
}

async fn production_api_command_handler(
    State(state): State<BridgeState>,
    Path(command_id): Path<String>,
    headers: HeaderMap,
) -> impl IntoResponse {
    if let Err(response) = production_api_authorize(&state, &headers, "read") {
        return response;
    }
    let command_id = command_id.trim();
    let found = state.production_api.lock().ok().and_then(|runtime| {
        runtime
            .snapshot
            .get("apiRequests")?
            .as_array()?
            .iter()
            .find(|item| item.get("commandId").and_then(Value::as_str) == Some(command_id))
            .cloned()
            .or_else(|| {
                runtime
                    .idempotency
                    .values()
                    .find(|item| item.get("commandId").and_then(Value::as_str) == Some(command_id))
                    .cloned()
            })
    });
    match found {
        Some(command) => json_response(
            StatusCode::OK,
            serde_json::json!({ "ok": true, "command": command }).to_string(),
        ),
        None => json_response(
            StatusCode::NOT_FOUND,
            r#"{"ok":false,"error":"command not found"}"#.to_string(),
        ),
    }
}

async fn production_api_run_handler(
    State(state): State<BridgeState>,
    headers: HeaderMap,
    axum::Json(body): axum::Json<Value>,
) -> impl IntoResponse {
    if let Err(response) = production_api_authorize(&state, &headers, "run") {
        return response;
    }
    let recipe_id = body
        .get("recipeId")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim();
    if recipe_id.is_empty() {
        return json_response(
            StatusCode::BAD_REQUEST,
            r#"{"ok":false,"error":"recipeId is required"}"#.to_string(),
        );
    }
    let callback_url = match production_api_callback_url(&body) {
        Ok(value) => value,
        Err(error) => {
            return json_response(
                StatusCode::BAD_REQUEST,
                serde_json::json!({ "ok": false, "error": error }).to_string(),
            )
        }
    };
    let idempotency_key = production_api_idempotency_key(&headers, &body);
    let mut payload = serde_json::json!({
        "recipeId": recipe_id,
        "bindings": body.get("bindings").cloned().unwrap_or_else(|| serde_json::json!({})),
        "inputs": body.get("inputs").and_then(Value::as_array).map(|items| {
            Value::Array(items.iter().take(8).cloned().collect())
        }).unwrap_or_else(|| Value::Array(Vec::new()))
    });
    if let Some(callback_url) = callback_url {
        payload["callbackUrl"] = Value::String(callback_url);
    }
    production_api_enqueue(&state, "start_recipe", &idempotency_key, payload)
}

async fn production_api_control_handler(
    State(state): State<BridgeState>,
    Path((run_id, operation)): Path<(String, String)>,
    headers: HeaderMap,
    body: String,
) -> impl IntoResponse {
    if let Err(response) = production_api_authorize(&state, &headers, "control") {
        return response;
    }
    let action = match operation.trim().to_ascii_lowercase().as_str() {
        "pause" => "pause_run",
        "resume" => "resume_run",
        "cancel" => "cancel_run",
        "retry" => "retry_run",
        _ => {
            return json_response(
                StatusCode::NOT_FOUND,
                r#"{"ok":false,"error":"unknown control operation"}"#.to_string(),
            )
        }
    };
    let parsed = if body.trim().is_empty() {
        serde_json::json!({})
    } else {
        match serde_json::from_str::<Value>(&body) {
            Ok(value) => value,
            Err(_) => {
                return json_response(
                    StatusCode::BAD_REQUEST,
                    r#"{"ok":false,"error":"invalid json"}"#.to_string(),
                )
            }
        }
    };
    if run_id.trim().is_empty() {
        return json_response(
            StatusCode::BAD_REQUEST,
            r#"{"ok":false,"error":"runId is required"}"#.to_string(),
        );
    }
    let idempotency_key = production_api_idempotency_key(&headers, &parsed);
    production_api_enqueue(
        &state,
        action,
        &idempotency_key,
        serde_json::json!({ "runId": run_id.trim() }),
    )
}

async fn canvas_external_request(
    State(state): State<BridgeState>, headers: HeaderMap, axum::Json(request): axum::Json<Value>,
) -> Response {
    if let Err(response) = production_api_authorize(&state, &headers, "read") { return response; }
    let operation = request.get("operation").and_then(Value::as_str).unwrap_or("");
    if !matches!(operation, "state" | "capabilities" | "action" | "task" | "image" | "psd") {
        return json_response(StatusCode::BAD_REQUEST, r#"{"ok":false,"error":"unknown operation"}"#.into());
    }
    if operation == "action" {
        for scope in ["run", "control"] {
            if let Err(response) = production_api_authorize(&state, &headers, scope) { return response; }
        }
    }
    let rpc_id = uuid::Uuid::new_v4().to_string();
    let (sender, receiver) = tokio::sync::oneshot::channel();
    {
        let mut pending = state.canvas_replies.lock().unwrap();
        if pending.len() >= 32 {
            return json_response(StatusCode::TOO_MANY_REQUESTS, r#"{"ok":false,"error":"canvas busy"}"#.into());
        }
        pending.insert(rpc_id.clone(), sender);
    }
    if let Err(error) = state.app.emit("canvas-external-request", serde_json::json!({"rpcId": rpc_id, "request": request})) {
        state.canvas_replies.lock().unwrap().remove(&rpc_id);
        return json_response(StatusCode::SERVICE_UNAVAILABLE, serde_json::json!({"ok":false,"error":error.to_string()}).to_string());
    }
    let response = tokio::time::timeout(std::time::Duration::from_secs(25), receiver).await;
    state.canvas_replies.lock().unwrap().remove(&rpc_id);
    match response {
        Ok(Ok(result)) => json_response(StatusCode::OK, result.to_string()),
        _ => json_response(StatusCode::GATEWAY_TIMEOUT,
            r#"{"ok":false,"error":"canvas_not_responding: open the canvas; retry writes with the SAME requestId"}"#.into()),
    }
}

fn mount_production_api_routes(router: Router<BridgeState>) -> Router<BridgeState> {
    router
        .route("/canvas/v1/request", post(canvas_external_request).layer(DefaultBodyLimit::max(2 * 1024 * 1024)))
        .route("/production/v1/health", get(production_api_health_handler))
        .route("/production/v1/state", get(production_api_state_handler))
        .route(
            "/production/v1/commands/:command_id",
            get(production_api_command_handler),
        )
        .route(
            "/production/v1/runs",
            post(production_api_run_handler).layer(DefaultBodyLimit::max(1024 * 1024)),
        )
        .route(
            "/production/v1/runs/:run_id/:operation",
            post(production_api_control_handler).layer(DefaultBodyLimit::max(64 * 1024)),
        )
}

fn mount_agent_routes(router: Router<BridgeState>) -> Router<BridgeState> {
    let capabilities = get(agent_capabilities_get_handler)
        .post(agent_capabilities_push_handler)
        .layer(DefaultBodyLimit::max(CODEX_CREATE_BODY_LIMIT_BYTES));
    let state = get(agent_state_get_handler)
        .post(agent_state_push_handler)
        .layer(DefaultBodyLimit::max(CODEX_CREATE_BODY_LIMIT_BYTES));
    let action =
        post(agent_action_handler).layer(DefaultBodyLimit::max(CODEX_CREATE_BODY_LIMIT_BYTES));
    let connect =
        post(agent_connect_handler).layer(DefaultBodyLimit::max(CODEX_CREATE_BODY_LIMIT_BYTES));

    router
        .route("/agent/health", get(agent_health_handler))
        .route("/jiubanbn/agent/health", get(agent_health_handler))
        .route("/tuai/agent/health", get(agent_health_handler))
        .route("/agent/connect", connect.clone())
        .route("/jiubanbn/agent/connect", connect.clone())
        .route("/tuai/agent/connect", connect)
        .route("/agent/capabilities", capabilities.clone())
        .route("/jiubanbn/agent/capabilities", capabilities.clone())
        .route("/tuai/agent/capabilities", capabilities)
        .route("/agent/state", state.clone())
        .route("/jiubanbn/agent/state", state.clone())
        .route("/tuai/agent/state", state)
        .route("/agent/action", action.clone())
        .route("/jiubanbn/agent/action", action.clone())
        .route("/tuai/agent/action", action)
}

/// 供 setup / get_local_bridge_info 复用：保留 capabilities 与 state 快照，支持 ensure 重试启动
pub struct ExtensionBridgeHandle {
    state: BridgeState,
    /// 已派发独立 server 线程（绑定失败时会清零以允许重试）
    server_thread_started: Arc<AtomicBool>,
}

impl ExtensionBridgeHandle {
    pub fn new(app: AppHandle, local_bridge: Arc<LocalBridgeState>) -> Self {
        Self {
            state: BridgeState {
                app,
                skills_json: Arc::new(Mutex::new("[]".to_string())),
                canvas_state_json: Arc::new(Mutex::new(
                    r#"{"ok":true,"version":1,"projectName":"未命名项目","view":{"zoom":1,"centerX":0,"centerY":0},"nodes":[],"connections":[],"selectedNodeId":null,"selectedNodeIds":[],"visibleModels":[],"availableWorkflows":[]}"#.to_string(),
                )),
                capabilities_json: Arc::new(Mutex::new(default_capabilities_json())),
                local_bridge,
                production_api: Arc::new(Mutex::new(ProductionApiRuntime::default())),
                canvas_replies: Arc::new(Mutex::new(HashMap::new())),
            },
            server_thread_started: Arc::new(AtomicBool::new(false)),
        }
    }

    /// 健康检查失败时拉起本机桥（独立 tokio 线程，避免 dev 热重载后 async_runtime 未跑长任务）
    pub fn ensure_running(&self) {
        if probe_extension_bridge_health_blocking() {
            return;
        }
        if self
            .server_thread_started
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }
        let state = self.state.clone();
        let started_flag = Arc::clone(&self.server_thread_started);
        if let Err(e) = std::thread::Builder::new()
            .name("extension-bridge".into())
            .spawn(move || {
                let rt = match tokio::runtime::Builder::new_multi_thread()
                    .worker_threads(2)
                    .enable_all()
                    .thread_name("extension-bridge-worker")
                    .build()
                {
                    Ok(rt) => rt,
                    Err(e) => {
                        log::error!("[extension_bridge] tokio runtime 创建失败: {}", e);
                        started_flag.store(false, Ordering::SeqCst);
                        return;
                    }
                };
                rt.block_on(run_extension_bridge_server(state, started_flag));
            })
        {
            log::error!("[extension_bridge] 无法启动 server 线程: {}", e);
            self.server_thread_started.store(false, Ordering::SeqCst);
        }
    }

    pub fn configure_production_api(&self, enabled: bool, scopes: Vec<String>) -> Value {
        let scopes = production_api_scopes(scopes);
        if let Ok(mut runtime) = self.state.production_api.lock() {
            runtime.enabled = enabled;
            runtime.scopes = scopes.clone();
        }
        serde_json::json!({
            "ok": true,
            "enabled": enabled,
            "scopes": scopes,
            "baseUrl": format!("http://127.0.0.1:{}/production/v1", EXTENSION_BRIDGE_PORT)
        })
    }

    pub fn canvas_external_reply(&self, rpc_id: String, result: Value) -> Result<(), String> {
        if let Some(sender) = self.state.canvas_replies.lock().map_err(|_| "canvas reply unavailable")?.remove(&rpc_id) {
            let _ = sender.send(result);
        }
        Ok(())
    }

    pub fn sync_production_api_snapshot(&self, snapshot: Value) -> Result<(), String> {
        let mut runtime = self
            .state
            .production_api
            .lock()
            .map_err(|_| "production api state unavailable".to_string())?;
        runtime.snapshot = snapshot;
        Ok(())
    }
}

pub fn probe_extension_bridge_health_blocking() -> bool {
    use std::net::{SocketAddr, TcpStream};
    use std::time::Duration;
    let Ok(addr) = format!("127.0.0.1:{}", EXTENSION_BRIDGE_PORT).parse::<SocketAddr>() else {
        return false;
    };
    TcpStream::connect_timeout(&addr, Duration::from_millis(80)).is_ok()
}

pub fn start_in_background(handle: &ExtensionBridgeHandle) {
    handle.ensure_running();
}

async fn run_extension_bridge_server(state: BridgeState, started_flag: Arc<AtomicBool>) {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers(Any);

    let app_router = mount_production_api_routes(mount_agent_routes(
        Router::new()
            .route("/jiubanbn/health", get(health_handler))
            .route("/jiubanbn/skills", get(skills_get_handler))
            .route("/jiubanbn/push-skills", post(skills_push_handler))
            .route(
                "/jiubanbn/codex-create-gen-image",
                post(codex_create_handler)
                    .layer(DefaultBodyLimit::max(CODEX_CREATE_BODY_LIMIT_BYTES)),
            ),
    ))
    .with_state(state.clone())
    .merge(crate::openai_billing::router(state.app.clone()))
    .merge(crate::google_billing::router(state.app.clone()))
    .layer(cors);

    let addr = format!("127.0.0.1:{}", EXTENSION_BRIDGE_PORT);
    let listener = match tokio::net::TcpListener::bind(&addr).await {
        Ok(l) => l,
        Err(e) => {
            log::warn!(
                "[extension_bridge] 无法绑定 {}（扩展将回退到浏览器标签注入）：{}",
                addr,
                e
            );
            started_flag.store(false, Ordering::SeqCst);
            return;
        }
    };

    log::info!(
        "[extension_bridge] 本地桥已启动 http://{}/agent/…（仅 127.0.0.1）",
        addr
    );

    if let Err(e) = axum::serve(listener, app_router).await {
        log::error!("[extension_bridge] server error: {}", e);
        started_flag.store(false, Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn production_api_scopes_drop_unknown_and_duplicate_values() {
        assert_eq!(
            production_api_scopes(vec![
                "RUN".into(),
                "root".into(),
                "control".into(),
                "run".into(),
            ]),
            vec!["run".to_string(), "control".to_string()],
        );
    }

    #[test]
    fn production_api_idempotency_prefers_header_and_limits_length() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "idempotency-key",
            HeaderValue::from_static("request-from-header"),
        );
        let body = serde_json::json!({ "idempotencyKey": "request-from-body" });
        assert_eq!(
            production_api_idempotency_key(&headers, &body),
            "request-from-header"
        );

        let empty_headers = HeaderMap::new();
        let long_key = "x".repeat(200);
        assert_eq!(
            production_api_idempotency_key(
                &empty_headers,
                &serde_json::json!({ "idempotencyKey": long_key }),
            )
            .len(),
            160,
        );
    }

    #[test]
    fn production_api_callback_accepts_http_and_rejects_embedded_credentials() {
        assert_eq!(
            production_api_callback_url(&serde_json::json!({
                "callbackUrl": "https://example.com/hooks/production#ignored"
            }))
            .unwrap(),
            Some("https://example.com/hooks/production".to_string()),
        );
        assert!(production_api_callback_url(&serde_json::json!({
            "callbackUrl": "file:///tmp/result.json"
        }))
        .is_err());
        assert!(production_api_callback_url(&serde_json::json!({
            "callbackUrl": "https://user:secret@example.com/hook"
        }))
        .is_err());
    }
}

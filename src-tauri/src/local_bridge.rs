//! Codex 本地桥接：本机 token 与操作日志（存 AppData，不写进源码）

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const TOKEN_FILE: &str = "tuai-local-bridge.json";
const MAX_LOGS: usize = 200;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeActionLog {
    pub at: String,
    pub action: String,
    pub node_id: Option<String>,
    pub ok: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct TokenFile {
    token: String,
}

#[derive(Debug, Clone, Default)]
pub struct LocalBridgeMeta {
    pub last_request_at: Option<u64>,
    pub last_action_summary: Option<String>,
    pub logs: Vec<BridgeActionLog>,
    pub agent_linked: bool,
}

pub struct LocalBridgeState {
    pub token: Arc<Mutex<String>>,
    pub meta: Arc<Mutex<LocalBridgeMeta>>,
}

fn token_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|p| p.join(TOKEN_FILE))
        .map_err(|e| format!("无法解析 AppData 目录: {e}"))
}

fn generate_token() -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let mut hasher = Sha256::new();
    hasher.update(now.as_nanos().to_le_bytes());
    hasher.update(std::process::id().to_le_bytes());
    hasher.update(b"tuai-local-bridge-v1");
    hex::encode(hasher.finalize())
}

fn read_or_create_token_file(path: &PathBuf) -> Result<String, String> {
    if path.is_file() {
        let text = fs::read_to_string(path).map_err(|e| format!("读取桥接 token 失败: {e}"))?;
        if let Ok(parsed) = serde_json::from_str::<TokenFile>(&text) {
            let token = parsed.token.trim().to_string();
            if !token.is_empty() {
                return Ok(token);
            }
        }
    }
    let token = generate_token();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建 AppData 目录失败: {e}"))?;
    }
    let payload = TokenFile {
        token: token.clone(),
    };
    fs::write(
        path,
        serde_json::to_string_pretty(&payload).map_err(|e| format!("序列化 token 失败: {e}"))?,
    )
    .map_err(|e| format!("写入桥接 token 失败: {e}"))?;
    Ok(token)
}

pub fn init_local_bridge(app: &AppHandle) -> Result<LocalBridgeState, String> {
    let path = token_path(app)?;
    let token = read_or_create_token_file(&path)?;
    Ok(LocalBridgeState {
        token: Arc::new(Mutex::new(token)),
        meta: Arc::new(Mutex::new(LocalBridgeMeta::default())),
    })
}

pub fn reset_local_bridge_token(
    app: &AppHandle,
    state: &LocalBridgeState,
) -> Result<String, String> {
    let path = token_path(app)?;
    let token = generate_token();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建 AppData 目录失败: {e}"))?;
    }
    let payload = TokenFile {
        token: token.clone(),
    };
    fs::write(
        &path,
        serde_json::to_string_pretty(&payload).map_err(|e| format!("序列化 token 失败: {e}"))?,
    )
    .map_err(|e| format!("写入桥接 token 失败: {e}"))?;
    if let Ok(mut guard) = state.token.lock() {
        *guard = token.clone();
    }
    clear_agent_linked(state);
    Ok(token)
}

pub fn get_local_bridge_token(state: &LocalBridgeState) -> String {
    state.token.lock().map(|g| g.clone()).unwrap_or_default()
}

pub fn touch_request(state: &LocalBridgeState) {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    if let Ok(mut meta) = state.meta.lock() {
        meta.last_request_at = Some(now);
    }
}

pub fn append_action_log(
    state: &LocalBridgeState,
    action: &str,
    node_id: Option<String>,
    ok: bool,
    error: Option<String>,
) {
    let summary = format!(
        "{}{}",
        action,
        node_id
            .as_ref()
            .map(|id| format!(" → {id}"))
            .unwrap_or_default()
    );
    let log = BridgeActionLog {
        at: Utc::now().to_rfc3339(),
        action: action.to_string(),
        node_id,
        ok,
        error: error.map(|e| summarize_error(&e)),
    };
    if let Ok(mut meta) = state.meta.lock() {
        meta.last_action_summary = Some(summary);
        meta.logs.push(log);
        if meta.logs.len() > MAX_LOGS {
            let drain = meta.logs.len() - MAX_LOGS;
            meta.logs.drain(0..drain);
        }
    }
}

fn summarize_error(value: &str) -> String {
    crate::text_preview::truncate_to_preview(value.trim())
}

pub fn verify_bearer_token(state: &LocalBridgeState, auth_header: Option<&str>) -> bool {
    let expected = get_local_bridge_token(state);
    if expected.is_empty() {
        return false;
    }
    let Some(header) = auth_header else {
        return false;
    };
    let trimmed = header.trim();
    let token = trimmed
        .strip_prefix("Bearer ")
        .or_else(|| trimmed.strip_prefix("bearer "))
        .unwrap_or(trimmed)
        .trim();
    token == expected
}

pub const BRIDGE_INSTRUCTION_HEAD: &str = "我的桥豆麻衣画布已开启 Codex 本地桥接：";
pub const BRIDGE_INSTRUCTION_TAIL: &str = "请先 GET /health 和 /capabilities?mode=quick。";
pub const BRIDGE_BASE_URL_LABEL: &str = "Base URL: ";
pub const BRIDGE_AUTH_LABEL: &str = "Authorization: Bearer ";
pub const BRIDGE_INSTRUCTION_LINE_COUNT: usize = 4;

fn normalize_connect_instructions(text: &str) -> String {
    text.replace("\r\n", "\n")
        .replace('\r', "\n")
        .trim()
        .to_string()
}

pub fn build_expected_connect_instructions(expected_token: &str, base_url: &str) -> String {
    format!(
        "{}\n{}{}\n{}{}\n{}",
        BRIDGE_INSTRUCTION_HEAD,
        BRIDGE_BASE_URL_LABEL,
        base_url.trim(),
        BRIDGE_AUTH_LABEL,
        expected_token.trim(),
        BRIDGE_INSTRUCTION_TAIL
    )
}

pub fn validate_connect_instructions(
    text: &str,
    expected_token: &str,
    base_url: &str,
) -> Result<(), String> {
    let normalized = normalize_connect_instructions(text);
    let expected = build_expected_connect_instructions(expected_token, base_url);
    if normalized == expected {
        return Ok(());
    }

    let lines: Vec<&str> = normalized.split('\n').collect();
    if lines.len() != BRIDGE_INSTRUCTION_LINE_COUNT {
        return Err(format!(
            "连接说明必须为 {} 行（当前 {} 行）",
            BRIDGE_INSTRUCTION_LINE_COUNT,
            lines.len()
        ));
    }
    if lines[0] != BRIDGE_INSTRUCTION_HEAD {
        return Err(format!("首行必须为：{}", BRIDGE_INSTRUCTION_HEAD));
    }
    let expected_line2 = format!("{}{}", BRIDGE_BASE_URL_LABEL, base_url.trim());
    if lines[1] != expected_line2 {
        return Err(format!("第二行必须为：{}", expected_line2));
    }
    let expected_line3 = format!("{}{}", BRIDGE_AUTH_LABEL, expected_token.trim());
    if lines[2] != expected_line3 {
        return Err("Authorization Bearer token 与当前画布 token 不匹配".to_string());
    }
    if lines[3] != BRIDGE_INSTRUCTION_TAIL {
        return Err(format!("第四行必须为：{}", BRIDGE_INSTRUCTION_TAIL));
    }
    Ok(())
}

pub fn mark_agent_linked(state: &LocalBridgeState) {
    if let Ok(mut meta) = state.meta.lock() {
        meta.agent_linked = true;
    }
}

pub fn clear_agent_linked(state: &LocalBridgeState) {
    if let Ok(mut meta) = state.meta.lock() {
        meta.agent_linked = false;
    }
}

pub fn is_agent_linked(state: &LocalBridgeState) -> bool {
    state
        .meta
        .lock()
        .map(|meta| meta.agent_linked)
        .unwrap_or(false)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalBridgeInfo {
    pub token: String,
    pub bridge_running: bool,
    pub capabilities_available: bool,
    pub agent_linked: bool,
    pub last_request_at: Option<u64>,
    pub last_action_summary: Option<String>,
    pub logs: Vec<BridgeActionLog>,
}

pub fn build_local_bridge_info(
    state: &LocalBridgeState,
    bridge_running: bool,
    capabilities_available: bool,
) -> LocalBridgeInfo {
    let (last_request_at, last_action_summary, logs, agent_linked) = state
        .meta
        .lock()
        .map(|meta| {
            (
                meta.last_request_at,
                meta.last_action_summary.clone(),
                meta.logs.clone(),
                meta.agent_linked,
            )
        })
        .unwrap_or((None, None, vec![], false));
    LocalBridgeInfo {
        token: get_local_bridge_token(state),
        bridge_running,
        capabilities_available,
        agent_linked,
        last_request_at,
        last_action_summary,
        logs,
    }
}

pub const ALLOWED_AGENT_ACTIONS: &[&str] = &[
    "gen_image",
    "write_text",
    "create_node",
    "update_node",
    "connect_nodes",
    "connect_multi_refs",
    "select_node",
    "run_generation",
    "delete_node",
    "cleanup_orphan_nodes",
    "arrange_nodes",
    "rename_project",
    "batch_actions",
    "create_image_series",
    "undo",
    "redo",
    "director_create",
    "director_get_scene",
    "director_edit_scene",
    "director_capture",
];

pub fn is_allowed_agent_action(action: &str) -> bool {
    ALLOWED_AGENT_ACTIONS.contains(&action.trim())
}

pub fn extract_action_node_id(body: &serde_json::Value) -> Option<String> {
    let payload = body.get("payload").and_then(|v| v.as_object());
    let direct = body
        .get("nodeId")
        .or_else(|| body.get("id"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if direct.is_some() {
        return direct;
    }
    payload.and_then(|p| {
        p.get("nodeId")
            .or_else(|| p.get("id"))
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    })
}

const FORBIDDEN_PAYLOAD_KEYS: &[&str] = &[
    "aireadable",
    "aiwritable",
    "hidden",
    "token",
    "apikey",
    "api_key",
    "password",
    "secret",
    "accesskey",
    "access_key",
    "env",
];

const CODEX_CREATABLE_TYPES: &[&str] = &[
    "input-image",
    "text-node",
    "gen-image",
    "gen-video",
    "preview",
    "custom-agent",
    "gen-music",
    "gen-speech",
    "motion-control",
    "video-input",
    "jimeng-super-resolution",
    "virtual-try-on",
    "video-relight",
    "topaz-upscale",
];

const PUBLIC_SETTINGS_KEYS: &[&str] = &[
    "model",
    "ratio",
    "resolution",
    "duration",
    "batchCount",
    "batchSize",
    "chatModel",
    "text",
    "useOss",
    "ossUploadEnabled",
    "isAsync",
    "platformGroup",
    "seedanceVolcIsUploadAsset",
    "seedanceVolcGenerateAudio",
    "seedanceGenerateAudio",
    "mode",
    "lyrics",
    "tags",
    "title",
    "isInstrumental",
    "instrumentalDescription",
    "voiceId",
    "emotion",
    "speechSpeed",
    "speechVol",
    "speechPitch",
    "klingMotionControlMode",
    "klingMotionControlCharacterOrientation",
    "klingVideoKeepSound",
    "scale",
    "virtualTryOnMode",
    "virtualTryOnNumImages",
    "virtualTryOnAspectRatio",
    "virtualTryOnSeed",
    "idV2vMode",
    "idV2vResolution",
    "idV2vNumFrames",
    "idV2vSegmentationPrompt",
    "imageEnhanceProvider",
    "jimengUpscaleResolution",
    "superResMode",
];

fn resolve_action_payload<'a>(body: &'a Value) -> &'a Value {
    body.get("payload")
        .filter(|v| v.is_object())
        .unwrap_or(body)
}

fn prompts_array_len(payload: &Value) -> usize {
    payload
        .get("prompts")
        .or_else(|| payload.get("items"))
        .or_else(|| payload.get("variants"))
        .or_else(|| payload.get("regions"))
        .and_then(Value::as_array)
        .map(|a| a.len())
        .unwrap_or(0)
}

fn payload_object(body: &serde_json::Value) -> Option<&serde_json::Map<String, Value>> {
    body.get("payload")
        .and_then(|v| v.as_object())
        .or_else(|| body.as_object())
}

/// 对齐前端 resolveCanvasAgentActionPayload：batch 子项常把 nodeId/from/to 写在扁平字段，
/// 不能只读 item.payload（否则整批在创建前就因 run_generation requires nodeId 失败）。
fn merge_batch_item_payload(item_obj: &serde_json::Map<String, Value>) -> Value {
    let mut merged = serde_json::Map::new();
    if let Some(Value::Object(nested)) = item_obj.get("payload") {
        for (k, v) in nested {
            merged.insert(k.clone(), v.clone());
        }
    }
    for (k, v) in item_obj {
        if k == "action" || k == "payload" || k == "requestId" {
            continue;
        }
        merged.entry(k.clone()).or_insert_with(|| v.clone());
    }
    Value::Object(merged)
}

fn batch_item_sub_body(item_obj: &serde_json::Map<String, Value>, sub_action: &str) -> Value {
    serde_json::json!({
        "action": sub_action,
        "payload": merge_batch_item_payload(item_obj),
    })
}

fn key_is_forbidden(key: &str) -> bool {
    let normalized = key.trim().to_lowercase();
    FORBIDDEN_PAYLOAD_KEYS
        .iter()
        .any(|k| normalized == k.to_lowercase())
}

fn walk_forbidden_keys(value: &Value, depth: usize) -> Option<String> {
    if depth > 6 {
        return None;
    }
    match value {
        Value::Object(map) => {
            for (key, val) in map {
                if key_is_forbidden(key) {
                    return Some(key.to_string());
                }
                if let Some(hit) = walk_forbidden_keys(val, depth + 1) {
                    return Some(hit);
                }
            }
            None
        }
        Value::Array(items) => {
            for item in items {
                if let Some(hit) = walk_forbidden_keys(item, depth + 1) {
                    return Some(hit);
                }
            }
            None
        }
        _ => None,
    }
}

fn settings_keys_allowed(settings: &Value, allow_keys: &[&str]) -> Option<String> {
    let Some(map) = settings.as_object() else {
        return None;
    };
    for key in map.keys() {
        if !allow_keys.iter().any(|k| k.eq_ignore_ascii_case(key)) {
            return Some(key.to_string());
        }
    }
    None
}

fn text_looks_encoding_corrupted(value: &str) -> bool {
    let trimmed = value.trim();
    if trimmed.len() < 6 {
        return false;
    }
    let chars: Vec<char> = trimmed.chars().collect();
    let question_marks = chars.iter().filter(|c| **c == '?').count();
    if question_marks == 0 {
        return false;
    }
    let meaningful = chars
        .iter()
        .filter(|c| {
            let c = **c;
            c != '?' && c != ',' && c != ' ' && c != ':' && c != ';' && !c.is_whitespace()
        })
        .count();
    question_marks * 2 >= chars.len() && meaningful <= std::cmp::max(2, chars.len() / 8)
}

fn validate_prompt_encoding(payload: &serde_json::Map<String, Value>) -> Result<(), String> {
    let mut texts: Vec<&str> = Vec::new();
    if let Some(prompt) = payload.get("prompt").and_then(Value::as_str) {
        texts.push(prompt);
    }
    if let Some(settings) = payload.get("settings").and_then(Value::as_object) {
        if let Some(text) = settings.get("text").and_then(Value::as_str) {
            texts.push(text);
        }
    }
    for text in texts {
        if text_looks_encoding_corrupted(text) {
            return Err(
                "prompt encoding corrupted (????); resend POST as UTF-8 JSON via curl.exe --data-binary @file.json or fetch+JSON.stringify, not PowerShell ConvertTo-Json".to_string(),
            );
        }
    }
    Ok(())
}

const MAX_BATCH_AGENT_ACTIONS: usize = 32;
const MAX_IMAGE_SERIES_ITEMS: usize = 24;

pub fn validate_agent_action_body(action: &str, body: &Value) -> Result<(), String> {
    if matches!(action, "undo" | "redo") {
        if let Some(key) = walk_forbidden_keys(body, 0) {
            return Err(format!("forbidden field: {key}"));
        }
        return Ok(());
    }
    let payload = payload_object(body).ok_or_else(|| "missing payload".to_string())?;
    if let Some(key) = walk_forbidden_keys(body, 0) {
        return Err(format!("forbidden field: {key}"));
    }

    match action {
        "gen_image" => {
            let task_key = payload.get("taskKey").and_then(Value::as_str).unwrap_or("").trim();
            let prompt = payload.get("prompt").and_then(Value::as_str).unwrap_or("").trim();
            if task_key.is_empty() || task_key.chars().count() > 128 {
                return Err("gen_image requires taskKey (1-128 characters)".to_string());
            }
            if prompt.chars().count() < 8 {
                return Err("gen_image requires a final image prompt (at least 8 characters)".to_string());
            }
            let references = payload.get("references").or_else(|| payload.get("referenceNodeIds"))
                .and_then(Value::as_array).ok_or_else(|| "gen_image requires references[]".to_string())?;
            if references.len() > 4 {
                return Err("gen_image supports at most 4 references".to_string());
            }
            // Frontend validates live asset identities/roles before performing the composite action.
            let mut create_payload = payload.clone();
            create_payload.insert("type".to_string(), Value::String("gen-image".to_string()));
            validate_agent_action_body("create_node", &serde_json::json!({ "payload": create_payload }))
        }
        "create_image_series" => {
            let reference = payload
                .get("referenceNodeId")
                .or_else(|| payload.get("referenceId"))
                .or_else(|| payload.get("from"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if reference.is_empty() {
                return Err("create_image_series requires referenceNodeId".to_string());
            }
            let prompts = payload
                .get("prompts")
                .or_else(|| payload.get("items"))
                .or_else(|| payload.get("variants"))
                .or_else(|| payload.get("regions"))
                .and_then(Value::as_array)
                .ok_or_else(|| "create_image_series requires prompts[]".to_string())?;
            if prompts.is_empty() {
                return Err("create_image_series prompts[] is empty".to_string());
            }
            if prompts.len() > MAX_IMAGE_SERIES_ITEMS {
                return Err(format!(
                    "create_image_series max {MAX_IMAGE_SERIES_ITEMS} prompts"
                ));
            }
            for (index, item) in prompts.iter().enumerate() {
                let prompt = match item {
                    Value::String(s) => s.as_str(),
                    Value::Object(map) => map
                        .get("prompt")
                        .or_else(|| map.get("text"))
                        .and_then(Value::as_str)
                        .unwrap_or(""),
                    _ => "",
                }
                .trim();
                if prompt.is_empty() {
                    return Err(format!(
                        "create_image_series prompts[{index}] missing prompt"
                    ));
                }
                if text_looks_encoding_corrupted(prompt) {
                    return Err("prompt encoding corrupted (????); resend POST as UTF-8 JSON via curl.exe --data-binary @file.json or fetch+JSON.stringify, not PowerShell ConvertTo-Json".to_string());
                }
            }
            Ok(())
        }
        "batch_actions" => {
            let actions = payload
                .get("actions")
                .and_then(Value::as_array)
                .ok_or_else(|| "batch_actions requires actions[]".to_string())?;
            if actions.is_empty() {
                return Err("batch_actions actions[] is empty".to_string());
            }
            if actions.len() > MAX_BATCH_AGENT_ACTIONS {
                return Err(format!("batch_actions max {MAX_BATCH_AGENT_ACTIONS} items"));
            }
            let mut saw_create = false;
            let mut valid_count = 0usize;
            for (index, item) in actions.iter().enumerate() {
                let Some(item_obj) = item.as_object() else {
                    // 少拦：跳过非对象子项（模型偶发塞入 string/null）
                    continue;
                };
                let sub_action = item_obj
                    .get("action")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim();
                if sub_action.is_empty() {
                    continue;
                }
                if sub_action == "batch_actions" {
                    return Err(format!("batch_actions[{index}] nested batch forbidden"));
                }
                if !is_allowed_agent_action(sub_action) {
                    return Err(format!(
                        "batch_actions[{index}] action not allowed: {sub_action}"
                    ));
                }
                valid_count += 1;
                let sub_body = batch_item_sub_body(item_obj, sub_action);
                // 同批 create 后再 run：允许暂时缺 nodeId，前端逐步执行时回填 lastGenNodeId
                if saw_create
                    && matches!(
                        sub_action,
                        "run_generation" | "update_node" | "select_node" | "delete_node"
                    )
                {
                    let sub_payload = merge_batch_item_payload(item_obj);
                    let node_id = sub_payload
                        .get("nodeId")
                        .or_else(|| sub_payload.get("id"))
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .trim();
                    if node_id.is_empty() {
                        continue;
                    }
                }
                validate_agent_action_body(sub_action, &sub_body)
                    .map_err(|e| format!("batch_actions[{index}]: {e}"))?;
                if sub_action == "create_node" {
                    saw_create = true;
                }
            }
            if valid_count == 0 {
                return Err("batch_actions requires non-empty actions[]".to_string());
            }
            Ok(())
        }
        "create_node" => {
            let node_type = payload
                .get("type")
                .and_then(Value::as_str)
                .unwrap_or("text-node")
                .trim();
            if !CODEX_CREATABLE_TYPES.contains(&node_type) {
                return Err(format!("node type not creatable by Codex: {node_type}"));
            }
            if let Some(settings) = payload.get("settings") {
                if let Some(key) = settings_keys_allowed(settings, PUBLIC_SETTINGS_KEYS) {
                    return Err(format!("settings key not allowed on create: {key}"));
                }
            }
            validate_prompt_encoding(payload)?;
            Ok(())
        }
        "update_node" => {
            let node_id = payload
                .get("nodeId")
                .or_else(|| payload.get("id"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if node_id.is_empty() {
                return Err("update_node requires nodeId".to_string());
            }
            if let Some(settings) = payload.get("settings") {
                if let Some(key) = settings_keys_allowed(settings, PUBLIC_SETTINGS_KEYS) {
                    return Err(format!("settings key not allowed on update: {key}"));
                }
            }
            validate_prompt_encoding(payload)?;
            Ok(())
        }
        "connect_nodes" => {
            let from = payload
                .get("from")
                .or_else(|| payload.get("fromNodeId"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            let to = payload
                .get("to")
                .or_else(|| payload.get("toNodeId"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if from.is_empty() || to.is_empty() {
                return Err("connect_nodes requires from and to".to_string());
            }
            Ok(())
        }
        "connect_multi_refs" => {
            let to = payload
                .get("to")
                .or_else(|| payload.get("toNodeId"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if to.is_empty() {
                return Err("connect_multi_refs requires to".to_string());
            }
            let from_nodes = payload
                .get("fromNodes")
                .or_else(|| payload.get("refs"))
                .or_else(|| payload.get("from"));
            let count = match from_nodes {
                Some(Value::Array(arr)) => arr.len(),
                Some(Value::String(s)) if !s.trim().is_empty() => 1,
                _ => 0,
            };
            if count == 0 {
                return Err("connect_multi_refs requires fromNodes[]".to_string());
            }
            Ok(())
        }
        "select_node" => {
            let node_id = payload
                .get("nodeId")
                .or_else(|| payload.get("id"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if node_id.is_empty() {
                return Err("select_node requires nodeId".to_string());
            }
            Ok(())
        }
        "run_generation" => {
            let node_id = payload
                .get("nodeId")
                .or_else(|| payload.get("id"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if node_id.is_empty() {
                return Err("run_generation requires nodeId".to_string());
            }
            Ok(())
        }
        "delete_node" => {
            let node_id = payload
                .get("nodeId")
                .or_else(|| payload.get("id"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if node_id.is_empty() {
                return Err("delete_node requires nodeId".to_string());
            }
            Ok(())
        }
        "write_text" => {
            let text = payload
                .get("content")
                .or_else(|| payload.get("text"))
                .or_else(|| payload.get("prompt"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if text.is_empty() {
                return Err("write_text requires content".to_string());
            }
            if text.chars().count() > 8000 {
                return Err("write_text content is too long".to_string());
            }
            Ok(())
        }
        "cleanup_orphan_nodes" | "undo" | "redo" => Ok(()),
        "arrange_nodes" => match payload.get("nodeIds") {
            Some(Value::Array(ids)) if ids.len() >= 2 => Ok(()),
            _ => Err("arrange_nodes requires nodeIds[] with at least 2 ids".to_string()),
        },
        "rename_project" => {
            let name = payload
                .get("name")
                .or_else(|| payload.get("projectName"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if name.is_empty() {
                return Err("rename_project requires name".to_string());
            }
            if name.chars().count() > 80 {
                return Err("rename_project name must be at most 80 characters".to_string());
            }
            Ok(())
        }
        "director_create" => match payload.get("ops") {
            None | Some(Value::Array(_)) => Ok(()),
            _ => Err("director_create ops must be an array".to_string()),
        },
        "director_get_scene" | "director_edit_scene" | "director_capture" => {
            let node_id = payload
                .get("nodeId")
                .or_else(|| payload.get("id"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if node_id.is_empty() {
                return Err(format!("{action} requires nodeId"));
            }
            if action == "director_edit_scene" && !matches!(payload.get("ops"), Some(Value::Array(ops)) if !ops.is_empty()) {
                return Err("director_edit_scene requires ops[]".to_string());
            }
            Ok(())
        }
        _ => Err(format!("action not allowed: {action}")),
    }
}

static AGENT_NODE_ID_COUNTER: AtomicU64 = AtomicU64::new(0);

pub fn generate_agent_node_id() -> String {
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let counter = AGENT_NODE_ID_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{ms}-{counter}-agent")
}

fn inject_node_id_into_body(body: &mut Value, id: &str) {
    let id_val = Value::String(id.to_string());
    if let Some(payload) = body.get_mut("payload").and_then(|v| v.as_object_mut()) {
        if !payload.contains_key("nodeId") {
            payload.insert("nodeId".to_string(), id_val.clone());
        }
        if !payload.contains_key("id") {
            payload.insert("id".to_string(), id_val);
        }
        return;
    }
    if let Some(obj) = body.as_object_mut() {
        if !obj.contains_key("nodeId") {
            obj.insert("nodeId".to_string(), id_val.clone());
        }
        if !obj.contains_key("id") {
            obj.insert("id".to_string(), id_val);
        }
    }
}

/// emit 前补全 create_node 的 nodeId，并返回含 nodeId 的成功响应 JSON
pub fn prepare_agent_action_for_emit(action: &str, body: &mut Value) -> String {
    let normalized = action.trim();
    let mut response = serde_json::json!({ "ok": true });

    if normalized == "batch_actions" {
        let mut results: Vec<Value> = Vec::new();
        if let Some(actions) = body
            .pointer_mut("/payload/actions")
            .and_then(|v| v.as_array_mut())
        {
            for item in actions.iter_mut() {
                let Some(item_obj) = item.as_object_mut() else {
                    results.push(serde_json::json!({ "ok": false, "error": "invalid batch item" }));
                    continue;
                };
                let sub_action = item_obj
                    .get("action")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let mut sub_body = batch_item_sub_body(item_obj, &sub_action);
                let item_response = prepare_agent_action_for_emit(&sub_action, &mut sub_body);
                if let Some(payload) = sub_body.get("payload") {
                    item_obj.insert("payload".to_string(), payload.clone());
                }
                match serde_json::from_str::<Value>(&item_response) {
                    Ok(parsed) => results.push(parsed),
                    Err(_) => results
                        .push(serde_json::json!({ "ok": false, "error": "invalid sub response" })),
                }
            }
        }
        response["results"] = Value::Array(results.clone());
        response["count"] = Value::Number(results.len().into());
        return response.to_string();
    }

    if normalized == "create_image_series" {
        let payload = resolve_action_payload(body);
        let prompts_len = prompts_array_len(payload);
        let mut node_ids: Vec<Value> = Vec::new();
        for _ in 0..prompts_len {
            node_ids.push(Value::String(generate_agent_node_id()));
        }
        response["nodeIds"] = Value::Array(node_ids);
        response["count"] = Value::Number(prompts_len.into());
        return response.to_string();
    }

    match normalized {
        "create_node" => {
            let node_id = extract_action_node_id(body).unwrap_or_else(|| {
                let id = generate_agent_node_id();
                inject_node_id_into_body(body, &id);
                id
            });
            response["nodeId"] = Value::String(node_id);
        }
        "update_node" | "run_generation" | "select_node" => {
            if let Some(id) = extract_action_node_id(body) {
                response["nodeId"] = Value::String(id);
            }
        }
        _ => {}
    }

    response.to_string()
}

pub const BRIDGE_VERSION: u32 = 2;
pub const APP_NAME: &str = "tuai";

#[cfg(test)]
mod image_action_tests {
    use super::*;

    #[test]
    fn complete_image_action_reaches_frontend_validation() {
        assert!(is_allowed_agent_action("gen_image"));
        let body = serde_json::json!({"payload": {
            "taskKey": "poster-1", "prompt": "a complete poster design", "references": []
        }});
        assert!(validate_agent_action_body("gen_image", &body).is_ok());
    }

    #[test]
    fn incomplete_image_actions_and_private_settings_are_rejected() {
        let missing = serde_json::json!({"payload": {"prompt": "a complete poster design"}});
        assert!(validate_agent_action_body("gen_image", &missing).is_err());
        let forbidden = serde_json::json!({"payload": {
            "taskKey": "poster-1", "prompt": "a complete poster design", "references": [],
            "settings": {"apiKey": "test-only"}
        }});
        assert!(validate_agent_action_body("gen_image", &forbidden).is_err());
    }

    #[test]
    fn undo_and_redo_do_not_require_payload() {
        assert!(is_allowed_agent_action("undo"));
        assert!(is_allowed_agent_action("redo"));
        assert!(validate_agent_action_body("undo", &serde_json::json!({})).is_ok());
        assert!(validate_agent_action_body("redo", &serde_json::json!({})).is_ok());
    }
}

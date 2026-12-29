//! Figma 连接器：走官方 REST API（个人访问令牌），读取文件结构并把画框导出为 PNG 交给模型查看。
//! Figma 不开放外部程序修改设计稿，所以只有读取与导出，没有 execute。

use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::path::Path;
use std::time::Duration;

const API: &str = "https://api.figma.com/v1";
const MAX_FRAMES: usize = 300;
const MAX_PREVIEW_BYTES: usize = 3_500_000;

struct Request {
    action: String,
    request_id: String,
    token: String,
    file_key: String,
    node_id: String,
    workspace_root: String,
}

/// 接受文件链接或文件 key；链接里的 node-id=1-2 会转成 API 用的 1:2。
fn parse_target(target: &str) -> Result<(String, String), String> {
    let target = target.trim();
    if target.is_empty() { return Ok((String::new(), String::new())); }
    let (key, node) = if target.contains("figma.com/") {
        let after = ["/file/", "/design/", "/proto/", "/board/"].iter()
            .find_map(|marker| target.split_once(marker).map(|(_, rest)| rest))
            .ok_or("无法从链接中识别 Figma 文件，请使用文件链接")?;
        let key = after.split(['/', '?', '#']).next().unwrap_or_default().to_string();
        let node = target.split_once("node-id=").map(|(_, rest)| rest.split(['&', '#']).next().unwrap_or_default().replace("%3A", ":").replace('-', ":")).unwrap_or_default();
        (key, node)
    } else { (target.to_string(), String::new()) };
    if key.len() < 10 || key.len() > 64 || !key.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("Figma 文件 key 无效，请提供文件链接或 key".into());
    }
    Ok((key, node))
}

fn valid_node(node: &str) -> bool {
    !node.is_empty() && node.len() <= 64 && node.chars().all(|c| c.is_ascii_digit() || c == ':' || c == ';')
}

fn parse_request(value: &Value) -> Result<Request, String> {
    let text = |key: &str| value.get(key).and_then(Value::as_str).unwrap_or_default().trim().to_string();
    let action = text("action");
    if !["status", "connect", "inspect", "preview", "cancel"].contains(&action.as_str()) {
        return Err("未知 Figma 操作".into());
    }
    let request_id = text("requestId");
    if uuid::Uuid::parse_str(&request_id).is_err() {
        return Err("Figma 请求 ID 无效".into());
    }
    let token = text("token");
    if ["connect", "inspect", "preview"].contains(&action.as_str()) && (token.is_empty() || token.len() > 200 || !token.chars().all(|c| c.is_ascii_graphic())) {
        return Err("请先在连接器详情中填写 Figma 个人访问令牌".into());
    }
    let (file_key, linked_node) = parse_target(&text("target"))?;
    let node_id = match text("nodeId") { node if node.is_empty() => linked_node, node => node.replace('-', ":") };
    if action == "preview" {
        if file_key.is_empty() { return Err("请提供要导出的 Figma 文件链接或 key".into()); }
        if !valid_node(&node_id) { return Err("请提供要导出的画框 node_id（先 inspect 获取）".into()); }
        let root = text("workspaceRoot");
        if !Path::new(&root).is_absolute() || !Path::new(&root).is_dir() { return Err("请先选择当前对话的工作区".into()); }
    }
    Ok(Request { action, request_id, token, file_key, node_id, workspace_root: text("workspaceRoot") })
}

async fn get(client: &reqwest::Client, token: &str, url: &str) -> Result<Value, String> {
    let response = client.get(url).header("X-Figma-Token", token).send().await.map_err(|e| format!("无法连接 Figma: {e}"))?;
    let status = response.status();
    if status.as_u16() == 403 { return Err("Figma 令牌无效、已过期，或无权访问该文件".into()); }
    if status.as_u16() == 404 { return Err("找不到该 Figma 文件或画框".into()); }
    if status.as_u16() == 429 { return Err("Figma 接口请求过于频繁，请稍后再试".into()); }
    if !status.is_success() { return Err(format!("Figma 接口返回 {status}")); }
    response.json::<Value>().await.map_err(|e| format!("Figma 返回内容无法解析: {e}"))
}

fn frames(page: &Value) -> Vec<Value> {
    page.get("children").and_then(Value::as_array).into_iter().flatten().take(MAX_FRAMES).map(|node| {
        let size = node.get("absoluteBoundingBox");
        json!({
            "id": node.get("id"), "name": node.get("name"), "type": node.get("type"),
            "width": size.and_then(|s| s.get("width")), "height": size.and_then(|s| s.get("height")),
        })
    }).collect()
}

async fn inspect(client: &reqwest::Client, request: &Request) -> Result<Value, String> {
    let me = get(client, &request.token, &format!("{API}/me")).await?;
    let account = me.get("handle").or(me.get("email")).and_then(Value::as_str).unwrap_or_default().to_string();
    if request.file_key.is_empty() {
        return Ok(json!({ "ok": true, "state": { "version": "Figma REST API", "documents": [], "activeDocumentName": null, "account": account } }));
    }
    let file = get(client, &request.token, &format!("{API}/files/{}?depth=2", request.file_key)).await?;
    let name = file.get("name").and_then(Value::as_str).unwrap_or("Figma 文件").to_string();
    let pages: Vec<Value> = file.pointer("/document/children").and_then(Value::as_array).into_iter().flatten()
        .map(|page| json!({ "id": page.get("id"), "name": page.get("name"), "frames": frames(page) })).collect();
    Ok(json!({
        "ok": true,
        "state": { "version": "Figma REST API", "documents": [{ "name": name, "width": 0, "height": 0, "saved": true }], "activeDocumentName": name, "account": account },
        "value": { "fileKey": request.file_key, "name": name, "lastModified": file.get("lastModified"), "pages": pages, "styles": file.get("styles").and_then(Value::as_object).map(|styles| styles.len()) },
    }))
}

async fn preview(client: &reqwest::Client, request: &Request) -> Result<Value, String> {
    let dir = Path::new(&request.workspace_root).join(".atelier").join("figma");
    std::fs::create_dir_all(&dir).map_err(|e| format!("无法创建预览目录: {e}"))?;
    let mut bytes = Vec::new();
    // 大画框先按 1 倍导出，超出体积再降到 0.5 倍。
    for scale in ["1", "0.5"] {
        let images = get(client, &request.token, &format!("{API}/images/{}?ids={}&format=png&scale={scale}", request.file_key, request.node_id)).await?;
        if let Some(error) = images.get("err").and_then(Value::as_str) { return Err(format!("Figma 导出失败: {error}")); }
        let url = images.get("images").and_then(|map| map.get(&request.node_id)).and_then(Value::as_str).ok_or("Figma 没有返回该画框的图片，请确认 node_id")?;
        bytes = client.get(url).send().await.map_err(|e| format!("下载 Figma 图片失败: {e}"))?.bytes().await.map_err(|e| format!("下载 Figma 图片失败: {e}"))?.to_vec();
        if bytes.len() <= MAX_PREVIEW_BYTES { break; }
    }
    let path = dir.join(format!("{}.png", request.request_id));
    std::fs::write(&path, &bytes).map_err(|e| format!("保存 Figma 预览失败: {e}"))?;
    Ok(json!({
        "ok": true,
        "state": { "version": "Figma REST API", "documents": [], "activeDocumentName": null },
        "value": { "fileKey": request.file_key, "nodeId": request.node_id, "previewPath": path.to_string_lossy() },
        "preview": { "path": path.to_string_lossy(), "dataUrl": format!("data:image/png;base64,{}", STANDARD.encode(&bytes)) },
    }))
}

async fn handle(value: Value) -> Result<Value, String> {
    let request = parse_request(&value)?;
    let mut result = match request.action.as_str() {
        // 网络请求各自有超时，没有可取消的长任务。
        "cancel" => json!({ "cancelled": true }),
        "status" => json!({ "installed": true, "running": true }),
        _ => {
            let client = reqwest::Client::builder().timeout(Duration::from_secs(60)).build().map_err(|e| format!("无法创建网络客户端: {e}"))?;
            if request.action == "preview" { preview(&client, &request).await? } else { inspect(&client, &request).await? }
        }
    };
    result["requestId"] = json!(request.request_id);
    Ok(result)
}

#[tauri::command]
pub async fn figma_connector(request: Value) -> Value {
    match handle(request).await {
        Ok(data) => json!({ "ok": true, "data": data }),
        Err(error) => json!({ "ok": false, "error": error }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_file_key_and_node_from_links() {
        assert_eq!(parse_target("https://www.figma.com/design/AbCdEfGhIjKlMn/Landing?node-id=12-34&t=x").unwrap(), ("AbCdEfGhIjKlMn".to_string(), "12:34".to_string()));
        assert_eq!(parse_target("https://www.figma.com/file/AbCdEfGhIjKlMn/Landing").unwrap().0, "AbCdEfGhIjKlMn");
        assert_eq!(parse_target("AbCdEfGhIjKlMn").unwrap(), ("AbCdEfGhIjKlMn".to_string(), String::new()));
        assert!(parse_target("../etc/passwd").is_err());
        assert!(parse_target("https://example.com/other").is_err());
    }

    #[test]
    fn requires_token_and_node_before_network() {
        let id = uuid::Uuid::new_v4().to_string();
        let cwd = std::env::current_dir().unwrap().to_string_lossy().to_string();
        assert!(parse_request(&json!({ "action": "status", "requestId": id })).is_ok());
        assert!(parse_request(&json!({ "action": "connect", "requestId": id })).is_err());
        assert!(parse_request(&json!({ "action": "preview", "requestId": id, "token": "figd_x", "target": "AbCdEfGhIjKlMn", "workspaceRoot": cwd })).is_err());
        assert!(parse_request(&json!({ "action": "preview", "requestId": id, "token": "figd_x", "target": "AbCdEfGhIjKlMn", "nodeId": "1-2", "workspaceRoot": cwd })).is_ok());
    }
}

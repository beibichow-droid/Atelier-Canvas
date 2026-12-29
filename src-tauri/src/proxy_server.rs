use axum::{
    body::Body,
    extract::Path,
    http::{HeaderMap, Method, StatusCode},
    response::IntoResponse,
    routing::{delete, get, patch, post, put},
    Router,
};
use std::net::TcpListener;
use std::sync::Mutex;
use tauri::State;
use tokio::task::JoinHandle;

pub struct ProxyServerState {
    port: Mutex<u16>,
    server_handle: Mutex<Option<JoinHandle<()>>>,
}

impl ProxyServerState {
    pub fn new() -> Self {
        Self {
            port: Mutex::new(9527),
            server_handle: Mutex::new(None),
        }
    }
}

/// 查找可用的端口
fn find_available_port(start_port: u16) -> u16 {
    for port in start_port..start_port + 100 {
        if let Ok(listener) = TcpListener::bind(format!("127.0.0.1:{}", port)) {
            drop(listener);
            return port;
        }
    }
    start_port
}

/// 启动代理服务器
#[tauri::command]
pub async fn start_proxy_server(
    state: State<'_, ProxyServerState>,
    port: Option<u16>,
) -> Result<String, String> {
    // 确定端口
    let target_port = port.unwrap_or(9527);
    let actual_port = find_available_port(target_port);

    log::info!("Starting proxy server on port {}", actual_port);

    // 启动 HTTP 服务器
    let server_handle = tokio::spawn(async move {
        if let Err(e) = run_proxy_server(actual_port).await {
            log::error!("Proxy server error: {}", e);
        }
    });

    *state.port.lock().unwrap() = actual_port;
    *state.server_handle.lock().unwrap() = Some(server_handle);

    log::info!("Proxy server started on port {}", actual_port);
    Ok(format!("代理服务器已启动，端口: {}", actual_port))
}

/// 运行代理服务器
pub async fn run_proxy_server(port: u16) -> Result<(), Box<dyn std::error::Error>> {
    let app = Router::new()
        .route("/api/proxy/*path", post(proxy_handler))
        .route("/api/proxy/*path", get(proxy_handler))
        .route("/api/proxy/*path", put(proxy_handler))
        .route("/api/proxy/*path", delete(proxy_handler))
        .route("/api/proxy/*path", patch(proxy_handler));

    let listener = tokio::net::TcpListener::bind(format!("127.0.0.1:{}", port)).await?;
    log::info!("Proxy server listening on 127.0.0.1:{}", port);

    axum::serve(listener, app).await?;
    Ok(())
}

/// 代理请求处理器
async fn proxy_handler(
    method: Method,
    Path(path): Path<String>,
    headers: HeaderMap,
    body: Body,
) -> impl IntoResponse {
    // axum 的 Path 提取器已经移除了路由中的 /api/proxy 部分
    // 所以 path 变量只包含剩余的部分，例如：/api/v1/services/aigc/image-generation/generation
    let api_path = if path.is_empty() || path == "/" {
        "/".to_string()
    } else if path.starts_with('/') {
        path.clone()
    } else {
        format!("/{}", path)
    };

    // 构建完整 URL
    let url = format!("https://dashscope.aliyuncs.com{}", api_path);

    log::info!("[Proxy] {} {} -> {}", method, path, url);

    // 转发请求到 DashScope（共享客户端，复用连接池）
    let client = crate::http_clients::shared();

    let mut request = match method {
        Method::GET => client.get(&url),
        Method::POST => client.post(&url),
        Method::PUT => client.put(&url),
        Method::DELETE => client.delete(&url),
        Method::PATCH => client.patch(&url),
        _ => {
            return (StatusCode::METHOD_NOT_ALLOWED, "Method not allowed").into_response();
        }
    };

    // 转发请求头（排除某些头）
    for (key, value) in headers.iter() {
        let key_str = key.as_str().to_lowercase();
        if !["host", "connection", "content-length"].contains(&key_str.as_str()) {
            if let Ok(value_str) = value.to_str() {
                // 将 axum 的 HeaderName 转换为字符串，然后转换为 reqwest 的 HeaderName
                if let Ok(header_name) = key_str.parse::<reqwest::header::HeaderName>() {
                    request = request.header(header_name, value_str);
                }
            }
        }
    }

    // 转发请求体
    let body_bytes = match axum::body::to_bytes(body, usize::MAX).await {
        Ok(b) => b,
        Err(e) => {
            log::error!("[Proxy] Failed to read request body: {}", e);
            return (StatusCode::BAD_REQUEST, "Failed to read request body").into_response();
        }
    };

    if !body_bytes.is_empty() {
        request = request.body(body_bytes);
    }

    // 发送请求
    match request.send().await {
        Ok(response) => {
            let status = response.status();

            match response.bytes().await {
                Ok(bytes) => {
                    log::info!("[Proxy] Response: {} - {} bytes", status, bytes.len());
                    // 转换 reqwest::StatusCode 到 axum::http::StatusCode
                    let axum_status = StatusCode::from_u16(status.as_u16())
                        .unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
                    (axum_status, bytes).into_response()
                }
                Err(e) => {
                    log::error!("[Proxy] Failed to read response body: {}", e);
                    (StatusCode::INTERNAL_SERVER_ERROR, "Failed to read response").into_response()
                }
            }
        }
        Err(e) => {
            log::error!("[Proxy] Request failed: {}", e);
            (StatusCode::BAD_GATEWAY, format!("Proxy error: {}", e)).into_response()
        }
    }
}

/// 停止代理服务器
#[tauri::command]
pub async fn stop_proxy_server(state: State<'_, ProxyServerState>) -> Result<String, String> {
    let mut handle = state.server_handle.lock().unwrap();
    if let Some(h) = handle.take() {
        h.abort();
        log::info!("Proxy server stopped");
    }
    Ok("代理服务器已停止".to_string())
}

/// 代理 DashScope API 请求（在 Tauri 后端处理）
///
/// 参数：
/// - path: API 路径（如 "/api/v1/services/aigc/text-generation/qwen-turbo"）
/// - method: HTTP 方法（GET, POST 等）
/// - headers: 请求头（JSON 对象）
/// - body: 请求体（可选，JSON 字符串）
#[tauri::command]
pub async fn proxy_api_request(
    path: String,
    method: String,
    headers: std::collections::HashMap<String, String>,
    body: Option<String>,
) -> Result<String, String> {
    log::info!("========== API Proxy Request ==========");
    log::info!("Method: {}", method);
    log::info!("Path: {}", path);

    // 构建完整 URL
    let url = format!("https://dashscope.aliyuncs.com{}", path);
    log::info!("Full URL: {}", url);

    let client = crate::http_clients::shared();

    // 构建请求
    let mut request = match method.to_uppercase().as_str() {
        "GET" => client.get(&url),
        "POST" => client.post(&url),
        "PUT" => client.put(&url),
        "DELETE" => client.delete(&url),
        "PATCH" => client.patch(&url),
        _ => {
            log::error!("Unsupported HTTP method: {}", method);
            return Err(format!("Unsupported HTTP method: {}", method));
        }
    };

    // 添加请求头
    for (key, value) in headers {
        request = request.header(&key, &value);
    }

    // 添加请求体
    if let Some(body_str) = body {
        request = request.body(body_str);
    }

    // 发送请求
    log::info!("Sending request to DashScope...");
    let response = request.send().await.map_err(|e| {
        log::error!("Request failed: {}", e);
        format!("Request failed: {}", e)
    })?;

    let status = response.status();
    log::info!("Response status: {}", status);

    let response_text = response.text().await.map_err(|e| {
        log::error!("Failed to read response: {}", e);
        format!("Failed to read response: {}", e)
    })?;

    if !status.is_success() {
        log::error!("API error: {} - {}", status, response_text);
        return Err(format!("API error {}: {}", status, response_text));
    }

    log::info!("API request successful: {} bytes", response_text.len());
    log::info!("========== End API Proxy Request ==========");

    Ok(response_text)
}

/// 获取代理服务器状态
#[tauri::command]
pub async fn get_proxy_server_status(
    state: State<'_, ProxyServerState>,
) -> Result<serde_json::Value, String> {
    let port = *state.port.lock().unwrap();

    Ok(serde_json::json!({
        "running": true,
        "port": port,
        "url": format!("http://127.0.0.1:{}", port)
    }))
}

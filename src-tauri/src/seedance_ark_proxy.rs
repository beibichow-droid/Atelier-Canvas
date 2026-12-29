//! 内置 Seedance 方舟代理（127.0.0.1:9530），与 electron/seedance-ark-proxy.cjs 路由对齐。
//! 第一次使用方舟相关功能时按需拉起，供前端绕过 CORS 访问 ark.cn-beijing.volces.com。

use axum::{
    body::Body,
    extract::Request,
    http::{header::HeaderName, HeaderMap, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    Router,
};
use std::convert::Infallible;
use std::sync::atomic::{AtomicBool, Ordering};

const PORT: u16 = 9530;
const ARK_BASE: &str = "https://ark.cn-beijing.volces.com/api/v3";
static STARTING_OR_RUNNING: AtomicBool = AtomicBool::new(false);

fn cors_header_map() -> HeaderMap {
    let mut h = HeaderMap::new();
    h.insert(
        HeaderName::from_static("access-control-allow-origin"),
        HeaderValue::from_static("*"),
    );
    h.insert(
        HeaderName::from_static("access-control-allow-methods"),
        HeaderValue::from_static("GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD"),
    );
    h.insert(
        HeaderName::from_static("access-control-allow-headers"),
        HeaderValue::from_static("Content-Type, Authorization, Accept"),
    );
    h
}

fn json_response(status: StatusCode, body: impl Into<Body>) -> Response {
    let mut res = Response::new(body.into());
    *res.status_mut() = status;
    let headers = res.headers_mut();
    for (k, v) in cors_header_map().iter() {
        headers.insert(k.clone(), v.clone());
    }
    headers.insert(
        HeaderName::from_static("content-type"),
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    res
}

fn extract_bearer_token(headers: &HeaderMap) -> Option<String> {
    let auth = headers.get("authorization")?.to_str().ok()?;
    let token = auth.strip_prefix("Bearer ")?.trim();
    if token.is_empty() {
        None
    } else {
        Some(token.to_string())
    }
}

async fn probe_existing() -> bool {
    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_millis(800))
        .build()
    {
        Ok(c) => c,
        Err(_) => return false,
    };
    let resp = match client
        .get(format!("http://127.0.0.1:{}/health", PORT))
        .send()
        .await
    {
        Ok(r) => r,
        Err(_) => return false,
    };
    if !resp.status().is_success() {
        return false;
    }
    resp.text()
        .await
        .map(|t| t.contains("Seedance") && t.contains("方舟代理"))
        .unwrap_or(false)
}

pub fn start_in_background() {
    if STARTING_OR_RUNNING.swap(true, Ordering::AcqRel) {
        return;
    }
    if let Err(e) = std::thread::Builder::new()
        .name("seedance-ark-proxy".into())
        .spawn(|| {
            let rt = match tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .thread_name("seedance-ark-proxy-worker")
                .build()
            {
                Ok(rt) => rt,
                Err(e) => {
                    log::error!("[seedance_ark_proxy] tokio runtime 创建失败: {}", e);
                    STARTING_OR_RUNNING.store(false, Ordering::Release);
                    return;
                }
            };
            rt.block_on(async {
                if probe_existing().await {
                    log::info!(
                        "[seedance_ark_proxy] 检测到 127.0.0.1:{} 已有 Seedance 方舟代理在运行，跳过内置启动",
                        PORT
                    );
                    return;
                }
                if let Err(e) = run_server().await {
                    let msg = e.to_string();
                    if msg.contains("address already in use") || msg.contains("os error 10048") {
                        log::warn!(
                            "[seedance_ark_proxy] 端口 {} 已被占用；若已手动启动代理可继续使用",
                            PORT
                        );
                    } else {
                        log::error!("[seedance_ark_proxy] Server error: {}", e);
                    }
                }
            });
            STARTING_OR_RUNNING.store(false, Ordering::Release);
        })
    {
        STARTING_OR_RUNNING.store(false, Ordering::Release);
        log::error!("[seedance_ark_proxy] 无法启动 server 线程: {}", e);
    }
}

async fn run_server() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let app = Router::new().fallback(handler);
    let listener = tokio::net::TcpListener::bind(format!("127.0.0.1:{}", PORT)).await?;
    log::info!(
        "[seedance_ark_proxy] Seedance 方舟代理已启动 http://127.0.0.1:{}（Tauri 内置，无需单独运行 bat）",
        PORT
    );
    axum::serve(listener, app).await?;
    Ok(())
}

async fn handler(req: Request<Body>) -> Result<Response, Infallible> {
    Ok(dispatch(req).await)
}

async fn dispatch(req: Request<Body>) -> Response {
    let method = req.method().clone();
    if method == Method::OPTIONS {
        return (StatusCode::NO_CONTENT, cors_header_map()).into_response();
    }

    let path = req.uri().path().to_string();
    log::info!("[seedance_ark_proxy] {} {}", method, path);

    if path == "/health" && method == Method::GET {
        return json_response(
            StatusCode::OK,
            r#"{"status":"ok","message":"Seedance 方舟代理运行中"}"#,
        );
    }

    let is_api_v3 = path.starts_with("/api/v3/");
    let is_chat = path == "/v1/chat/completions";
    if !is_api_v3 && !is_chat {
        return json_response(
            StatusCode::NOT_FOUND,
            format!(
                r#"{{"error":"未找到","path":"{}","message":"Seedance 方舟代理仅支持 /api/v3/* 以及 /v1/chat/completions"}}"#,
                path
            ),
        );
    }

    let api_key = match extract_bearer_token(req.headers()) {
        Some(k) => k,
        None => {
            return json_response(
                StatusCode::BAD_REQUEST,
                r#"{"code":-1,"message":"请在画布「模型接口配置」中填写方舟 API KEY（方舟 API Key 管理中的 Key）"}"#,
            );
        }
    };

    let body_bytes = if method == Method::GET || method == Method::HEAD {
        Vec::new()
    } else {
        match axum::body::to_bytes(req.into_body(), 50 * 1024 * 1024).await {
            Ok(b) => b.to_vec(),
            Err(e) => {
                return json_response(
                    StatusCode::BAD_REQUEST,
                    format!(r#"{{"code":-1,"message":"读取请求体失败: {}"}}"#, e),
                );
            }
        }
    };

    // 共享客户端：复用连接池；总超时按每请求设置
    let client = crate::http_clients::shared();

    if is_chat {
        let mut extra_accept = false;
        if !body_bytes.is_empty() {
            if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&body_bytes) {
                extra_accept = v.get("stream").and_then(|s| s.as_bool()).unwrap_or(false);
            }
        }
        let upstream_url = format!("{}/chat/completions", ARK_BASE);
        let mut builder = client
            .post(&upstream_url)
            .timeout(std::time::Duration::from_secs(300))
            .header("Authorization", format!("Bearer {}", api_key))
            .header("Content-Type", "application/json");
        if extra_accept {
            builder = builder.header("Accept", "text/event-stream");
        }
        if !body_bytes.is_empty() {
            builder = builder.body(body_bytes);
        }
        return forward_upstream(builder.send().await, true).await;
    }

    let ark_path = path.strip_prefix("/api/v3").unwrap_or(&path);
    let upstream_url = format!("{}{}", ARK_BASE, ark_path);
    let mut builder = match method {
        Method::GET => client.get(&upstream_url),
        Method::POST => client.post(&upstream_url),
        Method::PUT => client.put(&upstream_url),
        Method::PATCH => client.patch(&upstream_url),
        Method::DELETE => client.delete(&upstream_url),
        Method::HEAD => client.head(&upstream_url),
        _ => {
            return json_response(
                StatusCode::METHOD_NOT_ALLOWED,
                r#"{"code":-1,"message":"不支持的 HTTP 方法"}"#,
            );
        }
    };
    builder = builder
        .timeout(std::time::Duration::from_secs(300))
        .header("Authorization", format!("Bearer {}", api_key))
        .header("Content-Type", "application/json");
    if !body_bytes.is_empty() {
        builder = builder.body(body_bytes);
    }
    forward_upstream(builder.send().await, false).await
}

async fn forward_upstream(
    result: Result<reqwest::Response, reqwest::Error>,
    stream_body: bool,
) -> Response {
    let upstream = match result {
        Ok(r) => r,
        Err(e) => {
            return json_response(
                StatusCode::BAD_GATEWAY,
                format!(r#"{{"code":-1,"message":"上游请求失败: {}"}}"#, e),
            );
        }
    };

    let status =
        StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    if status.as_u16() >= 400 {
        log::warn!("[seedance_ark_proxy] 上游返回 HTTP {}", status);
    }

    let mut headers = cors_header_map();
    for (k, v) in upstream.headers() {
        if k == reqwest::header::TRANSFER_ENCODING || k == reqwest::header::CONNECTION {
            continue;
        }
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(k.as_str().as_bytes()),
            HeaderValue::from_bytes(v.as_bytes()),
        ) {
            headers.insert(name, val);
        }
    }

    if stream_body {
        let stream = upstream.bytes_stream();
        return (status, headers, Body::from_stream(stream)).into_response();
    }

    match upstream.bytes().await {
        Ok(bytes) => (status, headers, Body::from(bytes)).into_response(),
        Err(e) => json_response(
            StatusCode::BAD_GATEWAY,
            format!(r#"{{"code":-1,"message":"读取上游响应失败: {}"}}"#, e),
        ),
    }
}

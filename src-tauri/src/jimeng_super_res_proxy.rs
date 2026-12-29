//! 内置即梦智能超清代理（127.0.0.1:9529），与 electron/jimeng-super-res-proxy.cjs 路由对齐。

use crate::volc_openapi_sign::{sign_visual_post, VolcCredentials};

use axum::{
    body::Body,
    extract::Request,
    http::{header::HeaderName, HeaderMap, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    Router,
};
use std::convert::Infallible;
use std::sync::atomic::{AtomicBool, Ordering};

const PORT: u16 = 9529;
static STARTING_OR_RUNNING: AtomicBool = AtomicBool::new(false);

#[derive(Debug)]
struct CredentialError {
    message: String,
}

fn cors_header_map() -> HeaderMap {
    let mut h = HeaderMap::new();
    h.insert(
        HeaderName::from_static("access-control-allow-origin"),
        HeaderValue::from_static("*"),
    );
    h.insert(
        HeaderName::from_static("access-control-allow-methods"),
        HeaderValue::from_static("GET, POST, OPTIONS"),
    );
    h.insert(
        HeaderName::from_static("access-control-allow-headers"),
        HeaderValue::from_static("Content-Type, Authorization"),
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

fn extract_volc_credentials(headers: &HeaderMap) -> Result<VolcCredentials, CredentialError> {
    let auth = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if let Some(raw) = auth.strip_prefix("Bearer ") {
        let raw = raw.trim().replace(['\r', '\n'], "");
        if let Some(idx) = raw.find(':') {
            if idx > 0 {
                let ak = raw[..idx].trim();
                let sk = raw[idx + 1..].trim();
                if !ak.is_empty() && !sk.is_empty() {
                    return Ok(VolcCredentials {
                        access_key: ak.to_string(),
                        secret_key: sk.to_string(),
                    });
                }
            }
        }
        if !raw.is_empty() && !raw.contains(':') {
            return Err(CredentialError {
                message: "API KEY 格式需为 AccessKeyId:SecretAccessKey（英文冒号连接）".to_string(),
            });
        }
    }
    Err(CredentialError {
        message: "即梦智能超清使用火山引擎 Visual 接口，需「访问控制」-「API 密钥」的 AK/SK（格式 AccessKeyId:SecretAccessKey），不是方舟 API Key。请在画布 API KEY 中填写 AK:SK".to_string(),
    })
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
        .map(|t| t.contains("即梦智能超清"))
        .unwrap_or(false)
}

pub fn start_in_background() {
    if STARTING_OR_RUNNING.swap(true, Ordering::AcqRel) {
        return;
    }
    if let Err(e) = std::thread::Builder::new()
        .name("jimeng-super-res-proxy".into())
        .spawn(|| {
            let rt = match tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .thread_name("jimeng-super-res-proxy-worker")
                .build()
            {
                Ok(rt) => rt,
                Err(e) => {
                    log::error!("[jimeng_super_res_proxy] tokio runtime 创建失败: {}", e);
                    STARTING_OR_RUNNING.store(false, Ordering::Release);
                    return;
                }
            };
            rt.block_on(async {
                if probe_existing().await {
                    log::info!(
                        "[jimeng_super_res_proxy] 检测到 127.0.0.1:{} 已有即梦智能超清代理在运行，跳过内置启动",
                        PORT
                    );
                    return;
                }
                if let Err(e) = run_server().await {
                    let msg = e.to_string();
                    if msg.contains("address already in use") || msg.contains("os error 10048") {
                        log::warn!(
                            "[jimeng_super_res_proxy] 端口 {} 已被占用；若已手动启动代理可继续使用",
                            PORT
                        );
                    } else {
                        log::error!("[jimeng_super_res_proxy] Server error: {}", e);
                    }
                }
            });
            STARTING_OR_RUNNING.store(false, Ordering::Release);
        })
    {
        STARTING_OR_RUNNING.store(false, Ordering::Release);
        log::error!("[jimeng_super_res_proxy] 无法启动 server 线程: {}", e);
    }
}

async fn run_server() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let app = Router::new().fallback(handler);
    let listener = tokio::net::TcpListener::bind(format!("127.0.0.1:{}", PORT)).await?;
    log::info!(
        "[jimeng_super_res_proxy] 即梦智能超清代理已启动 http://127.0.0.1:{}（Tauri 内置，无需单独运行 bat）",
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
    log::info!("[jimeng_super_res_proxy] {} {}", method, path);

    if path == "/health" && method == Method::GET {
        return json_response(
            StatusCode::OK,
            r#"{"status":"ok","message":"即梦智能超清代理运行中"}"#,
        );
    }

    let is_submit = path == "/jimeng/visual/super-resolution/submit" && method == Method::POST;
    let is_result = path == "/jimeng/visual/super-resolution/result" && method == Method::POST;
    if !is_submit && !is_result {
        return json_response(
            StatusCode::NOT_FOUND,
            format!(
                r#"{{"error":"未找到","path":"{}","message":"即梦智能超清代理仅支持 POST /jimeng/visual/super-resolution/submit 与 /result"}}"#,
                path
            ),
        );
    }

    let cred = match extract_volc_credentials(req.headers()) {
        Ok(c) => c,
        Err(e) => {
            return json_response(
                StatusCode::BAD_REQUEST,
                format!(
                    r#"{{"code":-1,"message":"{}"}}"#,
                    e.message.replace('"', "\\\"")
                ),
            );
        }
    };

    let body_bytes = match axum::body::to_bytes(req.into_body(), 50 * 1024 * 1024).await {
        Ok(b) => b.to_vec(),
        Err(e) => {
            return json_response(
                StatusCode::BAD_REQUEST,
                format!(r#"{{"code":-1,"message":"读取请求体失败: {}"}}"#, e),
            );
        }
    };
    let body_str = String::from_utf8_lossy(&body_bytes).to_string();

    let action = if is_submit {
        "CVSync2AsyncSubmitTask"
    } else {
        "CVSync2AsyncGetResult"
    };

    let (url, signed_headers) = match sign_visual_post(&cred, action, &body_str) {
        Ok(v) => v,
        Err(e) => {
            return json_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!(r#"{{"code":-1,"message":"签名失败: {}"}}"#, e),
            );
        }
    };

    // 共享客户端：复用连接池；总超时按每请求设置
    let client = crate::http_clients::shared();

    let mut builder = client
        .post(&url)
        .timeout(std::time::Duration::from_secs(300));
    for (k, v) in signed_headers {
        builder = builder.header(&k, &v);
    }
    if !body_bytes.is_empty() {
        builder = builder.body(body_bytes);
    }

    match builder.send().await {
        Ok(upstream) => {
            let status =
                StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
            if status.as_u16() >= 400 {
                log::warn!(
                    "[jimeng_super_res_proxy] Visual API 上游返回 HTTP {}",
                    status
                );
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
            match upstream.bytes().await {
                Ok(body_bytes) => {
                    if status.as_u16() >= 400 {
                        let snippet = String::from_utf8_lossy(&body_bytes);
                        let preview: String = snippet.chars().take(400).collect();
                        log::warn!("[jimeng_super_res_proxy] 上游响应体: {}", preview);
                    }
                    (status, headers, Body::from(body_bytes)).into_response()
                }
                Err(e) => json_response(
                    StatusCode::BAD_GATEWAY,
                    format!(r#"{{"code":-1,"message":"读取上游响应失败: {}"}}"#, e),
                ),
            }
        }
        Err(e) => json_response(
            StatusCode::BAD_GATEWAY,
            format!(r#"{{"code":-1,"message":"上游请求失败: {}"}}"#, e),
        ),
    }
}

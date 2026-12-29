//! 内置即梦 CLI 代理（127.0.0.1:9531）

use axum::{
    body::Body,
    extract::{DefaultBodyLimit, Path, Request},
    http::{header, HeaderMap, HeaderName, HeaderValue, Method, StatusCode},
    response::Response,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use tower_http::cors::CorsLayer;

use crate::jimeng_cli::{self, query_media, GenerateImageRequest, GenerateVideoRequest, UpscaleImageRequest, JimengCliError};
use crate::jimeng_canvas_generation::{generate_image, generate_video, upscale_image, upscale_video, UpscaleVideoRequest};

const PORT: u16 = 9531;
static STARTING_OR_RUNNING: AtomicBool = AtomicBool::new(false);

fn cors_headers() -> HeaderMap {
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

fn json_response(status: StatusCode, body: Value) -> Response {
    let bytes = serde_json::to_vec(&body).unwrap_or_default();
    let mut res = Response::new(Body::from(bytes));
    *res.status_mut() = status;
    let headers = res.headers_mut();
    for (k, v) in cors_headers().iter() {
        headers.insert(k.clone(), v.clone());
    }
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    res
}

fn err_response(err: JimengCliError) -> Response {
    json_response(
        StatusCode::from_u16(err.status).unwrap_or(StatusCode::BAD_GATEWAY),
        json!({ "error": err.message, "detail": err.message }),
    )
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
        .get(format!("http://127.0.0.1:{PORT}/health"))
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
        .map(|t| t.contains("即梦 CLI"))
        .unwrap_or(false)
}

async fn health() -> Response {
    json_response(
        StatusCode::OK,
        json!({ "status": "ok", "message": "即梦 CLI 内置代理运行中", "engine": "dreamina-canvas" }),
    )
}

async fn models() -> Response {
    json_response(StatusCode::OK, jimeng_cli::models_payload())
}

#[derive(Deserialize)]
struct QueryMediaBody {
    submit_id: String,
    kind: Option<String>,
}

async fn query_media_handler(Json(body): Json<QueryMediaBody>) -> Response {
    let submit_id = body.submit_id.trim();
    if submit_id.is_empty() {
        return err_response(JimengCliError::bad_request("缺少 submit_id"));
    }
    let kind = body.kind.as_deref().unwrap_or("image");
    match query_media(submit_id, kind).await {
        Ok(v) => json_response(StatusCode::OK, v),
        Err(e) => err_response(e),
    }
}

async fn generate_image_handler(Json(body): Json<GenerateImageRequest>) -> Response {
    match generate_image(body).await {
        Ok(v) => {
            if v.get("jimeng_pending").and_then(|x| x.as_bool()) == Some(true) {
                json_response(StatusCode::ACCEPTED, v)
            } else {
                json_response(StatusCode::OK, v)
            }
        }
        Err(e) => err_response(e),
    }
}

async fn canvas_confirm(Json(body): Json<crate::jimeng_canvas_generation::ConfirmRequest>) -> Response {
    match crate::jimeng_canvas_generation::confirm(body).await {
        Ok(value) => json_response(StatusCode::OK, value),
        Err(error) => err_response(error),
    }
}

#[derive(Deserialize)]
struct CanvasAuthBody { device_code: Option<String> }

async fn canvas_auth(Path(action): Path<String>, Json(body): Json<CanvasAuthBody>) -> Response {
    let args = match action.as_str() {
        "status" => vec!["auth".into(), "account".into()],
        "version" => vec!["version".into()],
        "logout" => vec!["auth".into(), "logout".into()],
        "login" => vec!["auth".into(), "login".into()],
        "relogin" => vec!["auth".into(), "login".into(), "--force".into()],
        "wait" => {
            let code = body.device_code.unwrap_or_default();
            if code.is_empty() { return err_response(JimengCliError::bad_request("缺少授权码")); }
            vec!["auth".into(), "wait".into(), format!("--device-code={code}"), "--timeout=20s".into()]
        },
        _ => return err_response(JimengCliError::bad_request("不支持的授权操作")),
    };
    match crate::jimeng_canvas_upscale::run(args, 30).await.and_then(|raw| crate::jimeng_canvas_upscale::data(&raw)) {
        Ok(value) => json_response(StatusCode::OK, value),
        Err(error) => err_response(error),
    }
}

async fn generate_video_handler(Json(body): Json<GenerateVideoRequest>) -> Response {
    match generate_video(body).await {
        Ok(v) => {
            if v.get("jimeng_pending").and_then(|x| x.as_bool()) == Some(true) {
                json_response(StatusCode::ACCEPTED, v)
            } else {
                json_response(StatusCode::OK, v)
            }
        }
        Err(e) => err_response(e),
    }
}

async fn upscale_image_handler(Json(body): Json<UpscaleImageRequest>) -> Response {
    match upscale_image(body).await {
        Ok(v) => {
            let status = if v.get("jimeng_pending").and_then(|x| x.as_bool()) == Some(true) {
                StatusCode::ACCEPTED
            } else {
                StatusCode::OK
            };
            json_response(status, v)
        }
        Err(e) => err_response(e),
    }
}

async fn workbench(Json(body): Json<Value>) -> Response {
    match crate::jimeng_canvas_workbench::handle(body).await {
        Ok(value) => json_response(StatusCode::OK, value),
        Err(error) => err_response(error),
    }
}

async fn generate_3d_handler(Json(body): Json<crate::jimeng_canvas_generation::Generate3DRequest>) -> Response {
    match crate::jimeng_canvas_generation::generate_3d(body).await {
        Ok(value) => json_response(if value["jimeng_pending"] == true { StatusCode::ACCEPTED } else { StatusCode::OK }, value),
        Err(error) => err_response(error),
    }
}

async fn generate_audio_handler(Json(body): Json<crate::jimeng_canvas_generation::GenerateAudioRequest>) -> Response {
    match crate::jimeng_canvas_generation::generate_audio(body).await {
        Ok(value) => json_response(if value["jimeng_pending"] == true { StatusCode::ACCEPTED } else { StatusCode::OK }, value),
        Err(error) => err_response(error),
    }
}

async fn voices_handler(Path(model): Path<String>) -> Response {
    match crate::jimeng_canvas_generation::voices(&model).await {
        Ok(value) => json_response(StatusCode::OK, value),
        Err(error) => err_response(error),
    }
}

async fn upscale_video_handler(Json(body): Json<UpscaleVideoRequest>) -> Response {
    match upscale_video(body).await {
        Ok(value) => json_response(if value["jimeng_pending"] == true { StatusCode::ACCEPTED } else { StatusCode::OK }, value),
        Err(error) => err_response(error),
    }
}

async fn serve_output(Path(filename): Path<String>) -> Response {
    let safe = filename
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-');
    if !safe || filename.contains("..") {
        return Response::builder()
            .status(StatusCode::BAD_REQUEST)
            .body(Body::empty())
            .unwrap();
    }
    let path = jimeng_cli::output_dir().join(&filename);
    match tokio::fs::read(&path).await {
        Ok(bytes) => {
            let filename = filename.to_ascii_lowercase();
            let ct = if filename.ends_with(".glb") {
                "model/gltf-binary"
            } else if filename.ends_with(".mp4") {
                "video/mp4"
            } else if filename.ends_with(".webm") {
                "video/webm"
            } else if filename.ends_with(".jpg") {
                "image/jpeg"
            } else if filename.ends_with(".webp") {
                "image/webp"
            } else if filename.ends_with(".mp3") {
                "audio/mpeg"
            } else if filename.ends_with(".wav") {
                "audio/wav"
            } else if filename.ends_with(".m4a") {
                "audio/mp4"
            } else if filename.ends_with(".ogg") {
                "audio/ogg"
            } else if filename.ends_with(".flac") {
                "audio/flac"
            } else if filename.ends_with(".fbx") {
                "application/octet-stream"
            } else {
                "image/png"
            };
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, ct)
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .body(Body::from(bytes))
                .unwrap()
        }
        Err(_) => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Body::empty())
            .unwrap(),
    }
}

async fn fallback(req: Request) -> Response {
    if req.method() == Method::OPTIONS {
        let mut res = Response::new(Body::empty());
        *res.status_mut() = StatusCode::NO_CONTENT;
        for (k, v) in cors_headers().iter() {
            res.headers_mut().insert(k.clone(), v.clone());
        }
        return res;
    }
    json_response(
        StatusCode::NOT_FOUND,
        json!({ "error": "未找到", "path": req.uri().path() }),
    )
}

fn build_router() -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/api/jimeng/models", get(models))
        .route("/api/jimeng/query-media", post(query_media_handler))
        .route("/api/jimeng/generate/image", post(generate_image_handler))
        .route("/api/jimeng/upscale/image", post(upscale_image_handler))
        .route("/api/jimeng/upscale/video", post(upscale_video_handler))
        .route("/api/jimeng/generate/video", post(generate_video_handler))
        .route("/api/jimeng/generate/audio", post(generate_audio_handler))
        .route("/api/jimeng/generate/model3d", post(generate_3d_handler))
        .route("/api/jimeng/voices/:model", get(voices_handler))
        .route("/api/jimeng/canvas/confirm", post(canvas_confirm))
        .route("/api/jimeng/canvas/auth/:action", post(canvas_auth))
        // Imported originals are base64 JSON; Axum's 2 MiB default rejects normal canvas images.
        .route("/api/jimeng/workbench", post(workbench).layer(DefaultBodyLimit::max(128 * 1024 * 1024)))
        .route("/output/:filename", get(serve_output))
        .fallback(fallback)
        .layer(CorsLayer::permissive())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn workbench_accepts_originals_larger_than_two_mib_before_action_validation() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move { axum::serve(listener, build_router()).await.unwrap() });
        // Unsupported action cannot reach upload or generation, regardless of the body size.
        let response = reqwest::Client::new().post(format!("http://{address}/api/jimeng/workbench"))
            .header("Origin", "http://localhost:5173")
            .json(&json!({"action":"invalid-test-action", "projectId":uuid::Uuid::new_v4(), "padding":"x".repeat(3 * 1024 * 1024)}))
            .send().await.unwrap();
        assert_eq!(response.status().as_u16(), StatusCode::BAD_REQUEST.as_u16());
        assert_eq!(response.headers()["access-control-allow-origin"], "*");
        assert!(response.text().await.unwrap().contains("不支持的工作台操作"));
        server.abort();
    }
}

pub fn start_in_background() {
    if STARTING_OR_RUNNING.swap(true, Ordering::AcqRel) {
        return;
    }
    if let Err(e) = std::thread::Builder::new()
        .name("jimeng-cli-proxy".into())
        .spawn(|| {
            let rt = match tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .thread_name("jimeng-cli-proxy-worker")
                .build()
            {
                Ok(rt) => rt,
                Err(e) => {
                    log::error!("[jimeng_cli_proxy] tokio runtime 创建失败: {e}");
                    STARTING_OR_RUNNING.store(false, Ordering::Release);
                    return;
                }
            };
            rt.block_on(async {
                if probe_existing().await {
                    log::info!(
                        "[jimeng_cli_proxy] 检测到 127.0.0.1:{} 已有即梦 CLI 代理在运行，跳过内置启动",
                        PORT
                    );
                    return;
                }
                let app = build_router();
                let addr = std::net::SocketAddr::from(([127, 0, 0, 1], PORT));
                let listener = match tokio::net::TcpListener::bind(addr).await {
                    Ok(l) => l,
                    Err(e) => {
                        log::error!("[jimeng_cli_proxy] 端口 {} 绑定失败: {}", PORT, e);
                        return;
                    }
                };
                log::info!(
                    "[jimeng_cli_proxy] 即梦 CLI 代理已启动 http://127.0.0.1:{}（Tauri 内置）",
                    PORT
                );
                if let Err(e) = axum::serve(listener, app).await {
                    log::error!("[jimeng_cli_proxy] Server error: {e}");
                }
            });
            STARTING_OR_RUNNING.store(false, Ordering::Release);
        })
    {
        STARTING_OR_RUNNING.store(false, Ordering::Release);
        log::error!("[jimeng_cli_proxy] 无法启动 server 线程: {e}");
    }
}

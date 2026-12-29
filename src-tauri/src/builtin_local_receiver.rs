//! 内置本地接收器（127.0.0.1:9528），替代外部 Python「本地接受器 beat 版」。
//! 加载或创建「本地保存」节点时按需拉起，通过 HTTP 保存文件到磁盘。

use axum::{
    body::Body,
    extract::{DefaultBodyLimit, Json, State},
    http::{header, HeaderMap, HeaderName, HeaderValue, StatusCode},
    response::Response,
    routing::{get, post},
    Router,
};
use base64::Engine;
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

const PORT: u16 = 9528;
static STARTING_OR_RUNNING: AtomicBool = AtomicBool::new(false);
const VERSION: &str = "1.2.0-tauri";
const BODY_LIMIT: usize = 100 * 1024 * 1024;

#[derive(Clone)]
struct AppState {
    config: Arc<Mutex<ReceiverConfig>>,
}

#[derive(Debug, Clone)]
struct ReceiverConfig {
    save_path: PathBuf,
    image_save_path: String,
    video_save_path: String,
    auto_create_dir: bool,
    allow_overwrite: bool,
    convert_png_to_jpg: bool,
    jpg_quality: u8,
}

impl ReceiverConfig {
    fn new() -> Self {
        Self {
            save_path: default_save_path(),
            image_save_path: String::new(),
            video_save_path: String::new(),
            auto_create_dir: true,
            allow_overwrite: false,
            convert_png_to_jpg: true,
            jpg_quality: 95,
        }
    }

    fn save_path_str(&self) -> String {
        self.save_path.to_string_lossy().replace('\\', "/")
    }

    fn image_save_path_str(&self) -> String {
        if self.image_save_path.is_empty() {
            self.save_path_str()
        } else {
            self.image_save_path.clone()
        }
    }

    fn video_save_path_str(&self) -> String {
        if self.video_save_path.is_empty() {
            self.save_path_str()
        } else {
            self.video_save_path.clone()
        }
    }

    fn to_ping_json(&self) -> Value {
        json!({
            "status": "running",
            "version": VERSION,
            "receiver": "tauri-builtin",
            "save_path": self.save_path_str(),
            "image_save_path": self.image_save_path_str(),
            "video_save_path": self.video_save_path_str(),
            "port": PORT,
            "pil_available": true,
            "convert_png_to_jpg": self.convert_png_to_jpg,
        })
    }

    fn to_config_json(&self) -> Value {
        json!({
            "save_path": self.save_path_str(),
            "image_save_path": self.image_save_path_str(),
            "video_save_path": self.video_save_path_str(),
            "auto_create_dir": self.auto_create_dir,
            "allow_overwrite": self.allow_overwrite,
            "convert_png_to_jpg": self.convert_png_to_jpg,
            "jpg_quality": self.jpg_quality,
            "pil_available": true,
        })
    }
}

fn default_save_path() -> PathBuf {
    let home = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from);
    if let Some(h) = home {
        h.join("Downloads").join("QiaoDoumayi")
    } else {
        PathBuf::from("QiaoDoumayi")
    }
}

fn expand_path(path: &str) -> PathBuf {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return PathBuf::new();
    }
    if trimmed == "~" || trimmed.starts_with("~/") || trimmed.starts_with("~\\") {
        if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
            let rest = trimmed
                .trim_start_matches('~')
                .trim_start_matches(['/', '\\']);
            return PathBuf::from(home).join(rest);
        }
    }
    PathBuf::from(trimmed)
}

fn cors_headers() -> HeaderMap {
    let mut h = HeaderMap::new();
    h.insert(
        HeaderName::from_static("access-control-allow-origin"),
        HeaderValue::from_static("*"),
    );
    h.insert(
        HeaderName::from_static("access-control-allow-methods"),
        HeaderValue::from_static("GET, POST, HEAD, OPTIONS"),
    );
    h.insert(
        HeaderName::from_static("access-control-allow-headers"),
        HeaderValue::from_static("Content-Type, X-Requested-With"),
    );
    h.insert(
        HeaderName::from_static("access-control-max-age"),
        HeaderValue::from_static("86400"),
    );
    h
}

fn json_response(status: StatusCode, body: Value) -> Response {
    let mut res = Response::new(Body::from(body.to_string()));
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

fn is_image_file(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .as_deref(),
        Some("jpg" | "jpeg" | "png" | "gif" | "webp" | "bmp")
    )
}

fn ensure_dir(path: &Path) -> std::io::Result<()> {
    if !path.exists() {
        std::fs::create_dir_all(path)?;
    }
    Ok(())
}

fn unique_filepath(path: PathBuf) -> PathBuf {
    if !path.exists() {
        return path;
    }
    let parent = path.parent().unwrap_or(Path::new("."));
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("file");
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("");
    let mut counter = 1;
    loop {
        let candidate = if ext.is_empty() {
            parent.join(format!("{}_{}", stem, counter))
        } else {
            parent.join(format!("{}_{}.{}", stem, counter, ext))
        };
        if !candidate.exists() {
            return candidate;
        }
        counter += 1;
    }
}

fn convert_png_to_jpg(data: &[u8], quality: u8) -> Result<Vec<u8>, String> {
    let img = image::load_from_memory(data).map_err(|e| format!("PNG解码失败: {}", e))?;
    let rgb = img.to_rgb8();
    let mut buf = Vec::new();
    let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, quality);
    encoder
        .encode(
            rgb.as_raw(),
            rgb.width(),
            rgb.height(),
            image::ExtendedColorType::Rgb8,
        )
        .map_err(|e| format!("JPG编码失败: {}", e))?;
    Ok(buf)
}

async fn fetch_url_bytes(url: &str) -> Result<Vec<u8>, String> {
    let client = crate::http_clients::shared();
    let resp = client
        .get(url)
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        )
        .timeout(std::time::Duration::from_secs(120))
        .send()
        .await
        .map_err(|e| format!("URL下载失败: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("URL下载失败: HTTP {}", resp.status()));
    }
    resp.bytes()
        .await
        .map(|b| b.to_vec())
        .map_err(|e| format!("读取响应失败: {}", e))
}

fn decode_content(content: &str) -> Result<Vec<u8>, String> {
    let trimmed = content.trim();
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return Err("__URL__".to_string());
    }
    let b64 = if let Some((_, data)) = trimmed.split_once(',') {
        data
    } else {
        trimmed
    };
    base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| format!("base64解码失败: {}", e))
}

async fn resolve_content(content: &str) -> Result<Vec<u8>, String> {
    match decode_content(content) {
        Ok(bytes) => Ok(bytes),
        Err(e) if e == "__URL__" => fetch_url_bytes(content.trim()).await,
        Err(e) => Err(e),
    }
}

fn maybe_convert_png(
    mut filepath: PathBuf,
    data: Vec<u8>,
    cfg: &ReceiverConfig,
) -> Result<(PathBuf, Vec<u8>, bool), String> {
    if !cfg.convert_png_to_jpg || !is_image_file(&filepath) {
        return Ok((filepath, data, false));
    }
    if filepath
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("png"))
        != Some(true)
    {
        return Ok((filepath, data, false));
    }
    let jpg_data = convert_png_to_jpg(&data, cfg.jpg_quality)?;
    let base = filepath.with_extension("");
    filepath = base.with_extension("jpg");
    Ok((filepath, jpg_data, true))
}

async fn write_file(
    cfg: &ReceiverConfig,
    subfolder: &str,
    filename: &str,
    content: &str,
) -> Result<Value, String> {
    let save_dir = if subfolder.is_empty() {
        cfg.save_path.clone()
    } else {
        cfg.save_path.join(subfolder)
    };
    if cfg.auto_create_dir {
        ensure_dir(&save_dir).map_err(|e| format!("创建目录失败: {}", e))?;
    } else if !save_dir.exists() {
        return Err(format!("目录不存在: {}", save_dir.to_string_lossy()));
    }

    let mut filepath = save_dir.join(filename);
    if !cfg.allow_overwrite {
        filepath = unique_filepath(filepath);
    }

    let data = resolve_content(content).await?;
    let (filepath, data, converted) = maybe_convert_png(filepath, data, cfg)?;
    std::fs::write(&filepath, &data).map_err(|e| format!("写入失败: {}", e))?;
    log::info!(
        "[builtin_local_receiver] 已保存: {} ({} bytes)",
        filepath.display(),
        data.len()
    );

    Ok(json!({
        "filename": filepath.file_name().and_then(|n| n.to_str()).unwrap_or(filename),
        "path": filepath.to_string_lossy().replace('\\', "/"),
        "success": true,
        "size": data.len(),
        "converted": converted,
    }))
}

#[derive(Debug, Deserialize)]
struct SaveRequest {
    filename: Option<String>,
    content: Option<String>,
    url: Option<String>,
    subfolder: Option<String>,
    path: Option<String>,
}

#[derive(Debug, Deserialize)]
struct BatchFileItem {
    filename: Option<String>,
    content: Option<String>,
}

#[derive(Debug, Deserialize)]
struct BatchSaveRequest {
    files: Vec<BatchFileItem>,
    subfolder: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ConfigUpdateRequest {
    save_path: Option<String>,
    image_save_path: Option<String>,
    video_save_path: Option<String>,
    auto_create_dir: Option<bool>,
    allow_overwrite: Option<bool>,
    convert_png_to_jpg: Option<bool>,
    jpg_quality: Option<i64>,
}

async fn ping_handler(State(state): State<AppState>) -> Response {
    let cfg = state.config.lock().unwrap().clone();
    json_response(StatusCode::OK, cfg.to_ping_json())
}

async fn get_config_handler(State(state): State<AppState>) -> Response {
    let cfg = state.config.lock().unwrap().clone();
    json_response(StatusCode::OK, cfg.to_config_json())
}

async fn post_config_handler(
    State(state): State<AppState>,
    Json(body): Json<ConfigUpdateRequest>,
) -> Response {
    let mut cfg = state.config.lock().unwrap();
    if let Some(p) = body.save_path {
        if !p.trim().is_empty() {
            cfg.save_path = expand_path(&p);
        }
    }
    if let Some(p) = body.image_save_path {
        cfg.image_save_path = if p.trim().is_empty() {
            String::new()
        } else {
            expand_path(&p).to_string_lossy().replace('\\', "/")
        };
    }
    if let Some(p) = body.video_save_path {
        cfg.video_save_path = if p.trim().is_empty() {
            String::new()
        } else {
            expand_path(&p).to_string_lossy().replace('\\', "/")
        };
    }
    if let Some(v) = body.auto_create_dir {
        cfg.auto_create_dir = v;
    }
    if let Some(v) = body.allow_overwrite {
        cfg.allow_overwrite = v;
    }
    if let Some(v) = body.convert_png_to_jpg {
        cfg.convert_png_to_jpg = v;
    }
    if let Some(q) = body.jpg_quality {
        cfg.jpg_quality = q.clamp(1, 100) as u8;
    }

    json_response(
        StatusCode::OK,
        json!({
            "success": true,
            "message": "配置已更新",
            "config": cfg.to_config_json(),
        }),
    )
}

async fn save_handler(State(state): State<AppState>, Json(body): Json<SaveRequest>) -> Response {
    let cfg = state.config.lock().unwrap().clone();
    let filename = body.filename.unwrap_or_default();
    let custom_path = body.path.unwrap_or_default();
    let subfolder = body.subfolder.unwrap_or_default();
    let content = body.content.or(body.url).unwrap_or_default();

    if filename.is_empty() && custom_path.is_empty() {
        return json_response(
            StatusCode::BAD_REQUEST,
            json!({"success": false, "error": "缺少文件名"}),
        );
    }
    if content.is_empty() {
        return json_response(
            StatusCode::BAD_REQUEST,
            json!({"success": false, "error": "缺少文件内容"}),
        );
    }

    let result = if !custom_path.is_empty() {
        let filepath = expand_path(&custom_path);
        let save_dir = filepath.parent().unwrap_or(&cfg.save_path).to_path_buf();
        if cfg.auto_create_dir {
            if let Err(e) = ensure_dir(&save_dir) {
                return json_response(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    json!({"success": false, "error": format!("创建目录失败: {}", e)}),
                );
            }
        }
        let mut filepath = filepath;
        if !cfg.allow_overwrite {
            filepath = unique_filepath(filepath);
        }
        match resolve_content(&content).await {
            Ok(data) => match maybe_convert_png(filepath, data, &cfg) {
                Ok((path, data, converted)) => {
                    if let Err(e) = std::fs::write(&path, &data) {
                        json_response(
                            StatusCode::INTERNAL_SERVER_ERROR,
                            json!({"success": false, "error": e.to_string()}),
                        )
                    } else {
                        json_response(
                            StatusCode::OK,
                            json!({
                                "success": true,
                                "message": "文件保存成功",
                                "path": path.to_string_lossy().replace('\\', "/"),
                                "size": data.len(),
                                "converted": converted,
                            }),
                        )
                    }
                }
                Err(e) => json_response(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    json!({"success": false, "error": e}),
                ),
            },
            Err(e) => json_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                json!({"success": false, "error": e}),
            ),
        }
    } else {
        match write_file(&cfg, &subfolder, &filename, &content).await {
            Ok(item) => json_response(
                StatusCode::OK,
                json!({
                    "success": true,
                    "message": "文件保存成功",
                    "path": item["path"],
                    "size": item["size"],
                    "converted": item["converted"],
                }),
            ),
            Err(e) => json_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                json!({"success": false, "error": e}),
            ),
        }
    };

    result
}

async fn save_batch_handler(
    State(state): State<AppState>,
    Json(body): Json<BatchSaveRequest>,
) -> Response {
    let cfg = state.config.lock().unwrap().clone();
    let subfolder = body.subfolder.unwrap_or_default();
    if body.files.is_empty() {
        return json_response(
            StatusCode::BAD_REQUEST,
            json!({"success": false, "error": "没有要保存的文件"}),
        );
    }

    let save_dir = if subfolder.is_empty() {
        cfg.save_path.clone()
    } else {
        cfg.save_path.join(&subfolder)
    };
    if cfg.auto_create_dir {
        if let Err(e) = ensure_dir(&save_dir) {
            return json_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                json!({"success": false, "error": format!("创建目录失败: {}", e)}),
            );
        }
    }

    let mut results = Vec::new();
    for (idx, file_info) in body.files.iter().enumerate() {
        let filename = file_info
            .filename
            .clone()
            .unwrap_or_else(|| format!("file_{}.png", idx));
        let content = match &file_info.content {
            Some(c) if !c.is_empty() => c.clone(),
            _ => {
                results.push(json!({
                    "filename": filename,
                    "success": false,
                    "error": "缺少内容",
                }));
                continue;
            }
        };

        let mut filepath = save_dir.join(&filename);
        if !cfg.allow_overwrite {
            filepath = unique_filepath(filepath);
        }

        match resolve_content(&content).await {
            Ok(data) => match maybe_convert_png(filepath, data, &cfg) {
                Ok((path, data, converted)) => {
                    let saved_name = path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or(&filename)
                        .to_string();
                    if let Err(e) = std::fs::write(&path, &data) {
                        results.push(json!({
                            "filename": filename,
                            "success": false,
                            "error": e.to_string(),
                        }));
                    } else {
                        log::info!("[builtin_local_receiver] 批量保存: {}", path.display());
                        results.push(json!({
                            "filename": saved_name,
                            "path": path.to_string_lossy().replace('\\', "/"),
                            "success": true,
                            "size": data.len(),
                            "converted": converted,
                        }));
                    }
                }
                Err(e) => {
                    results.push(json!({
                        "filename": filename,
                        "success": false,
                        "error": e,
                    }));
                }
            },
            Err(e) => {
                results.push(json!({
                    "filename": filename,
                    "success": false,
                    "error": e,
                }));
            }
        }
    }

    let success_count = results
        .iter()
        .filter(|r| r.get("success").and_then(|v| v.as_bool()) == Some(true))
        .count();

    json_response(
        StatusCode::OK,
        json!({
            "success": true,
            "message": format!("已保存 {}/{} 个文件", success_count, body.files.len()),
            "results": results,
        }),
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
        .get(format!("http://127.0.0.1:{}/ping", PORT))
        .send()
        .await
    {
        Ok(r) => r,
        Err(_) => return false,
    };
    if !resp.status().is_success() {
        return false;
    }
    resp.json::<Value>()
        .await
        .map(|v| v.get("status").and_then(|s| s.as_str()) == Some("running"))
        .unwrap_or(false)
}

pub fn start_in_background() {
    if STARTING_OR_RUNNING.swap(true, Ordering::AcqRel) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        if probe_existing().await {
            log::info!(
                "[builtin_local_receiver] 检测到 127.0.0.1:{} 已有本地接收器在运行，跳过内置启动",
                PORT
            );
            STARTING_OR_RUNNING.store(false, Ordering::Release);
            return;
        }
        if let Err(e) = run_server().await {
            let msg = e.to_string();
            if msg.contains("address already in use") || msg.contains("os error 10048") {
                log::warn!(
                    "[builtin_local_receiver] 端口 {} 已被占用；若已手动启动接收器可继续使用",
                    PORT
                );
            } else {
                log::error!("[builtin_local_receiver] Server error: {}", e);
            }
        }
        STARTING_OR_RUNNING.store(false, Ordering::Release);
    });
}

async fn run_server() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let state = AppState {
        config: Arc::new(Mutex::new(ReceiverConfig::new())),
    };

    let app = Router::new()
        .route("/ping", get(ping_handler))
        .route("/status", get(ping_handler))
        .route("/config", get(get_config_handler).post(post_config_handler))
        .route(
            "/save",
            post(save_handler).layer(DefaultBodyLimit::max(BODY_LIMIT)),
        )
        .route(
            "/save-batch",
            post(save_batch_handler).layer(DefaultBodyLimit::max(BODY_LIMIT)),
        )
        .layer(
            tower_http::cors::CorsLayer::new()
                .allow_origin(tower_http::cors::Any)
                .allow_methods(tower_http::cors::Any)
                .allow_headers(tower_http::cors::Any),
        )
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(format!("127.0.0.1:{}", PORT)).await?;
    log::info!(
        "[builtin_local_receiver] 本地接收器已启动 http://127.0.0.1:{}（Tauri 内置，无需单独运行 bat）",
        PORT
    );
    axum::serve(listener, app).await?;
    Ok(())
}

//! 工作区内置浏览器：子 Webview 贴在主窗口内容区上（对齐 MiniMax WebContentsView + setBounds）。
//! 创建必须走 async 命令，避免 Windows 上同步命令死锁。

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{atomic::{AtomicBool, Ordering}, Mutex};
use tauri::webview::{Color, NewWindowFeatures, NewWindowResponse, PageLoadEvent, ScrollBarStyle, WebviewBuilder};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Url, WebviewUrl, WebviewWindowBuilder,
};

const EVENT: &str = "workspace-browser-state";
const OPEN_TAB_EVENT: &str = "workspace-browser-open-tab";
const LABEL_PREFIX: &str = "wsb-";
/// Windows 内置浏览器子 WebView 独立于主画布 WebView2 环境（workspace-browser-profile），
/// 两个 WebView2 GPU 进程长时间并发抢占显存与 DirectComposition 表面，且叠加 Win32 SetWindowRgn 裁切，
/// 极易触发内置浏览器合成层丢画面变纯黑。
/// 统一关闭子 WebView 的 GPU 合成层（所有共享 workspace-browser-profile 的子 WebView 与弹窗必须传完全一致参数），
/// 彻底消除双 GPU 进程争抢与黑屏，同时 100% 保留用户登录态与 Cookie。
#[cfg(target_os = "windows")]
const WORKSPACE_BROWSER_ADDITIONAL_ARGS: &str = "--disable-gpu-compositing";

#[derive(Default)]
pub struct WorkspaceBrowserState {
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    occluded: HashMap<String, bool>,
    visible: HashMap<String, bool>,
    owners: HashMap<String, String>,
    pending_popups: HashMap<String, String>,
    worker_downloads: HashMap<String, WorkerDownload>,
    /// 缓存每个子 WebView 上一次设置的 Win32 Region 参数，避免尺寸未变时重复 SetWindowRgn 引起闪烁/丢帧
    last_clip_sig: HashMap<String, (i32, i32, i32, Option<(i32, i32, i32, i32, i32)>)>,
}

#[derive(Clone, Copy, Deserialize, PartialEq, Eq)]
pub enum FlowImageSize {
    #[serde(rename = "1K")]
    Original,
    #[serde(rename = "2K")]
    TwoK,
    #[serde(rename = "4K")]
    FourK,
    #[serde(rename = "8K")]
    EightK,
}

impl FlowImageSize {
    fn label(self) -> &'static str {
        match self { Self::Original => "1K", Self::TwoK => "2K", Self::FourK => "4K", Self::EightK => "8K" }
    }

    fn validate_dimensions(self, width: u32, height: u32) -> Result<(), String> {
        let minimum = match self { Self::Original => 0, Self::TwoK => 2000, Self::FourK => 3840, Self::EightK => 7680 };
        if width.max(height) < minimum {
            return Err(format!("Flow 下载尺寸为 {width} × {height}，尚未达到 {}", self.label()));
        }
        Ok(())
    }
}

#[derive(Clone)]
enum WorkerDownload {
    Armed(std::path::PathBuf, FlowImageSize),
    Saving(std::path::PathBuf, FlowImageSize),
    Finished(std::path::PathBuf, FlowImageSize),
    Failed,
}

fn flow_worker(id: &str) -> bool {
    id.strip_prefix("wsb-flow-job-").is_some_and(|s| uuid::Uuid::parse_str(s).is_ok())
}

fn gemini_worker(id: &str) -> bool {
    id.strip_prefix("wsb-gemini-job-").is_some_and(|s| uuid::Uuid::parse_str(s).is_ok())
}

fn is_background_worker(id: &str) -> bool {
    flow_worker(id) || gemini_worker(id)
}

// The native download belongs only to the worker that clicked the chosen rendition.
fn worker_download_event(app: &AppHandle, id: &str, event: tauri::webview::DownloadEvent<'_>) -> bool {
    use tauri::webview::DownloadEvent;
    with_state(app, |g| match event {
        DownloadEvent::Requested { destination, .. } => {
            let Some(WorkerDownload::Armed(base, image_size)) = g.worker_downloads.get(id) else { return gemini_worker(id) && !g.worker_downloads.contains_key(id); };
            let image_size = *image_size;
            let extension = destination.extension().and_then(|s| s.to_str()).unwrap_or("png").to_ascii_lowercase();
            let extension = match extension.as_str() { "png" | "webp" | "jpg" | "jpeg" => &extension, _ => "png" };
            let path = if base.extension().is_some_and(|ext| ext == "mp3" || ext == "mp4") { base.clone() }
                else if gemini_worker(id) && destination.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("gif")) { base.with_extension("gif") }
                else { base.with_extension(extension) };
            if path.exists() { g.worker_downloads.insert(id.into(), WorkerDownload::Failed); return false; }
            *destination = path.clone();
            g.worker_downloads.insert(id.into(), WorkerDownload::Saving(path, image_size));
            true
        }
        DownloadEvent::Finished { success, path, .. } => {
            if let Some(WorkerDownload::Saving(expected, image_size)) = g.worker_downloads.get(id) {
                let next = if success && path.as_ref().is_none_or(|p| p == expected) {
                    WorkerDownload::Finished(expected.clone(), *image_size)
                } else { WorkerDownload::Failed };
                g.worker_downloads.insert(id.into(), next);
            }
            true
        }
        _ => false,
    }).unwrap_or(false)
}

#[tauri::command]
pub async fn workspace_browser_flow_download(app: AppHandle, id: String, scope: String, arm: bool, image_size: Option<FlowImageSize>, high_resolution: Option<bool>, video: Option<bool>) -> Result<Option<String>, String> {
    if !flow_worker(&id) { return Err("仅支持 Flow 任务的下载".into()); }
    if video == Some(true) { return worker_download(&app, id, &scope, arm, FlowImageSize::Original, Some("mp4")).await; }
    let size = image_size.unwrap_or(if high_resolution.unwrap_or(true) { FlowImageSize::TwoK } else { FlowImageSize::Original });
    worker_download(&app, id, &scope, arm, size, None).await
}

#[tauri::command]
pub async fn workspace_browser_gemini_music_download(app: AppHandle, id: String, scope: String, arm: bool) -> Result<Option<String>, String> {
    if !gemini_worker(&id) { return Err("仅支持 Gemini 音乐任务的下载".into()); }
    worker_download(&app, id, &scope, arm, FlowImageSize::Original, Some("mp3")).await
}

#[tauri::command]
pub async fn workspace_browser_gemini_image_download(app: AppHandle, id: String, scope: String, arm: bool) -> Result<Option<String>, String> {
    if !gemini_worker(&id) { return Err("仅支持 Gemini 绘画任务的下载".into()); }
    worker_download(&app, id, &scope, arm, FlowImageSize::Original, None).await
}

#[tauri::command]
pub async fn workspace_browser_gemini_video_download(app: AppHandle, id: String, scope: String, arm: bool) -> Result<Option<String>, String> {
    if !gemini_worker(&id) { return Err("仅支持 Gemini 视频任务的下载".into()); }
    worker_download(&app, id, &scope, arm, FlowImageSize::Original, Some("mp4")).await
}

async fn worker_download(app: &AppHandle, id: String, scope: &str, arm: bool, image_size: FlowImageSize, media_extension: Option<&'static str>) -> Result<Option<String>, String> {
    require_owner(app, &id, scope)?;
    let gemini = gemini_worker(&id);
    if arm {
        let dir = if image_size != FlowImageSize::Original { app.path().download_dir().map_err(|e| e.to_string())? } else { std::env::temp_dir() }
            .join(if gemini { "Atelier Gemini" } else { "Atelier Flow" });
        tokio::fs::create_dir_all(&dir).await.map_err(|e| e.to_string())?;
        let size = image_size.label();
        let base = if let Some(extension) = media_extension { dir.join(&id).with_extension(extension) } else if gemini { dir.join(&id) } else { dir.join(format!("Flow-{}-{size}", &id["wsb-flow-job-".len()..])) };
        return with_state(app, |g| {
            if g.worker_downloads.contains_key(&id) { return Err("本次下载已经开始".into()); }
            g.worker_downloads.insert(id, WorkerDownload::Armed(base, image_size));
            Ok(None)
        })?;
    }
    let (path, image_size) = match with_state(app, |g| g.worker_downloads.get(&id).cloned())? {
        Some(WorkerDownload::Finished(path, image_size)) => (path, image_size),
        Some(WorkerDownload::Failed) => return Err("浏览器下载失败".into()),
        _ => return Ok(None),
    };
    Ok(finished_worker_file(path, image_size, media_extension, gemini).await?.map(|(bytes, mime)| {
        use base64::Engine;
        format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&bytes))
    }))
}

/// Reads and validates a finished worker download. `None` means the browser has not finished yet.
async fn finished_worker_file(path: std::path::PathBuf, image_size: FlowImageSize, media_extension: Option<&'static str>, gemini: bool) -> Result<Option<(Vec<u8>, &'static str)>, String> {
    let size = tokio::fs::metadata(&path).await.map_err(|e| e.to_string())?.len();
    let limit_mb = if image_size == FlowImageSize::EightK { 200 } else { 80 };
    if size == 0 || size > limit_mb * 1024 * 1024 { return Err("浏览器下载文件大小异常".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
        if media_extension == Some("mp4") {
            if bytes.get(4..8) != Some(b"ftyp") { return Err("网页下载的文件不是 MP4 视频".into()); }
            return Ok(Some((bytes, "video/mp4")));
        }
        if media_extension == Some("mp3") {
            if !bytes.starts_with(b"ID3") && !(bytes.len() > 3 && bytes[0] == 0xff && bytes[1] & 0xe6 == 0xe2) {
                return Err("Gemini 下载的文件不是 MP3 音轨".into());
            }
            return Ok(Some((bytes, "audio/mpeg")));
        }
        let image = image::ImageReader::new(std::io::Cursor::new(&bytes)).with_guessed_format().map_err(|e| e.to_string())?;
        let mime = match image.format() {
            Some(image::ImageFormat::Png) => "image/png", Some(image::ImageFormat::Jpeg) => "image/jpeg",
            Some(image::ImageFormat::WebP) => "image/webp", Some(image::ImageFormat::Gif) if gemini => "image/gif",
            _ => return Err("网页下载的文件不是支持的图片".into()),
        };
        let (w,h) = image.into_dimensions().map_err(|e| e.to_string())?;
        if let Err(reason) = image_size.validate_dimensions(w, h) {
            if matches!(image_size, FlowImageSize::FourK | FlowImageSize::EightK) { let _ = std::fs::remove_file(&path); }
            return Err(reason);
        }
        Ok(Some((bytes, mime)))
    }).await.map_err(|e| e.to_string())?
}

/// Binary variant of `workspace_browser_flow_download` (poll only, image only). Large originals such as
/// 8K skip the base64 string over IPC; an empty body means the download has not finished yet.
#[tauri::command]
pub async fn workspace_browser_flow_download_bytes(app: AppHandle, id: String, scope: String) -> Result<tauri::ipc::Response, String> {
    if !flow_worker(&id) { return Err("仅支持 Flow 任务的下载".into()); }
    require_owner(&app, &id, &scope)?;
    let (path, image_size) = match with_state(&app, |g| g.worker_downloads.get(&id).cloned())? {
        Some(WorkerDownload::Finished(path, image_size)) => (path, image_size),
        Some(WorkerDownload::Failed) => return Err("浏览器下载失败".into()),
        _ => return Ok(tauri::ipc::Response::new(Vec::new())),
    };
    Ok(tauri::ipc::Response::new(finished_worker_file(path, image_size, None, false).await?.map(|(bytes, _)| bytes).unwrap_or_default()))
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TabStatePayload {
    id: String,
    url: String,
    title: String,
    status: String,
}

fn valid_id(id: &str) -> Result<(), String> {
    if id.starts_with(LABEL_PREFIX)
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == ':' || c == '/')
    {
        Ok(())
    } else {
        Err("invalid browser tab id".into())
    }
}

fn owner_matches(owners: &HashMap<String, String>, id: &str, scope: &str) -> bool {
    !scope.is_empty() && owners.get(id).map(|owner| owner == scope).unwrap_or(false)
}
fn require_owner(app: &AppHandle, id: &str, scope: &str) -> Result<(), String> {
    if scope.is_empty() || !with_state(app, |g| owner_matches(&g.owners, id, scope))? {
        return Err("browser tab belongs to another session".into());
    }
    Ok(())
}
#[tauri::command]
pub fn workspace_browser_owned_tabs(app: AppHandle, scope: String) -> Result<Vec<String>, String> {
    with_state(&app, |g| g.owners.iter().filter(|(_, owner)| **owner == scope).map(|(id, _)| id.clone()).collect())
}
fn emit_open_tab(app: &AppHandle, source: &str, url: &Url) {
    if let Ok(Some(scope)) = with_state(app, |g| g.owners.get(source).cloned()) {
        let _ = app.emit(OPEN_TAB_EVENT, serde_json::json!({ "scope": scope, "url": url.as_str() }));
    }
}
fn parse_url(url: &str) -> Result<Url, String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Url::parse("about:blank").map_err(|e| e.to_string());
    }
    let parsed = Url::parse(trimmed).map_err(|e| e.to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") && parsed.as_str() != "about:blank" { return Err("unsupported browser URL scheme".into()); }
    if !parsed.username().is_empty() || parsed.password().is_some() { return Err("credentials in browser URL are not allowed".into()); }
    Ok(parsed)
}

fn emit_state(app: &AppHandle, payload: TabStatePayload) {
    let _ = app.emit(EVENT, payload);
}

fn with_state<T>(app: &AppHandle, f: impl FnOnce(&mut Inner) -> T) -> Result<T, String> {
    let state = app.state::<WorkspaceBrowserState>();
    let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
    Ok(f(&mut guard))
}

fn apply_visible(app: &AppHandle, id: &str, want_visible: bool) -> Result<(), String> {
    let Some(webview) = app.get_webview(id) else {
        return Ok(());
    };
    let occluded = with_state(app, |g| g.owners.get(id).and_then(|owner| g.occluded.get(owner)).copied().unwrap_or(true)).unwrap_or(true);
    if want_visible && !occluded {
        webview.show().map_err(|e| e.to_string())
    } else {
        webview.hide().map_err(|e| e.to_string())
    }
}

fn host_window(app: &AppHandle) -> Result<tauri::Window<tauri::Wry>, String> {
    app.get_window("main")
        .or_else(|| app.get_webview("main").map(|webview| webview.window()))
        .ok_or_else(|| "main window missing".into())
}

fn clip_left_px(clip_left: Option<f64>) -> f64 {
    clip_left.unwrap_or(0.0).max(0.0)
}

fn punch_of(x: f64, y: f64, width: f64, height: f64, radius: f64) -> Option<(f64, f64, f64, f64, f64)> {
    if width < 8.0 || height < 8.0 {
        None
    } else {
        Some((x.max(0.0), y.max(0.0), width, height, radius.clamp(0.0, width.min(height) / 2.0)))
    }
}

fn apply_webview_bounds(
    webview: &tauri::Webview<tauri::Wry>,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    clip_left: f64,
    punch: Option<(f64, f64, f64, f64, f64)>,
) -> Result<(), String> {
    // Windows 挖空菜单所占区域，页面本身不重排。其它平台把网页右缘收到菜单左边。
    let fitted = match punch {
        #[cfg(windows)]
        _ => (width.max(1.0), height.max(1.0)),
        #[cfg(not(windows))]
        Some((px, _, _, _, _)) if px >= 48.0 => (px, height.max(1.0)),
        #[cfg(not(windows))]
        _ => (width.max(1.0), height.max(1.0)),
    };
    webview
        .set_bounds(tauri::Rect {
            position: LogicalPosition::new(x.max(0.0), y.max(0.0)).into(),
            size: LogicalSize::new(fitted.0, fitted.1).into(),
        })
        .map_err(|e| e.to_string())?;
    clip_webview(webview, clip_left, width.max(1.0), height.max(1.0), punch);
    Ok(())
}

fn clip_webview(
    webview: &tauri::Webview<tauri::Wry>,
    clip_left: f64,
    width: f64,
    height: f64,
    punch: Option<(f64, f64, f64, f64, f64)>,
) {
    #[cfg(not(windows))]
    {
        let _ = (webview, clip_left, width, height, punch);
    }
    #[cfg(windows)]
    {
        let scale = webview.window().scale_factor().unwrap_or(1.0);
        let clip_px = (clip_left * scale).round() as i32;
        let phys_w = (width * scale).round().max(1.0) as i32;
        let phys_h = (height * scale).round().max(1.0) as i32;
        let punch_px = punch.map(|(x, y, w, h, r)| {
            (
                (x * scale).round() as i32,
                (y * scale).round() as i32,
                ((x + w) * scale).round() as i32,
                ((y + h) * scale).round() as i32,
                (r * 2.0 * scale).round() as i32,
            )
        });
        let sig = (clip_px, phys_w, phys_h, punch_px);
        let label = webview.label().to_string();
        if let Ok(unchanged) = with_state(webview.app_handle(), |g| {
            if g.last_clip_sig.get(&label) == Some(&sig) {
                true
            } else {
                g.last_clip_sig.insert(label.clone(), sig);
                false
            }
        }) {
            if unchanged {
                return;
            }
        }
        let _ = webview.with_webview(move |platform| {
            use windows::Win32::Foundation::HWND;
            use windows::Win32::Graphics::Gdi::{
                CombineRgn, CreateRectRgn, CreateRoundRectRgn, DeleteObject, SetWindowRgn, HGDIOBJ, RGN_DIFF,
            };
            let mut hwnd = HWND::default();
            if unsafe { platform.controller().ParentWindow(&mut hwnd) }.is_err() || hwnd.is_invalid() {
                return;
            }
            let region = if clip_px <= 0 && punch_px.is_none() {
                None
            } else {
                let full = unsafe {
                    CreateRectRgn(clip_px.min(phys_w.saturating_sub(1)), 0, phys_w.max(1), phys_h.max(1))
                };
                if let Some((left, top, right, bottom, diameter)) = punch_px {
                    if right - left >= 1 && bottom - top >= 1 {
                        // 圆角挖空与菜单形状一致；CreateRoundRectRgn 不含右下边，补 1px
                        let hole = unsafe {
                            if diameter > 0 {
                                CreateRoundRectRgn(left, top, right + 1, bottom + 1, diameter, diameter)
                            } else {
                                CreateRectRgn(left, top, right, bottom)
                            }
                        };
                        let _ = unsafe { CombineRgn(Some(full), Some(full), Some(hole), RGN_DIFF) };
                        let _ = unsafe { DeleteObject(HGDIOBJ(hole.0)) };
                    }
                }
                Some(full)
            };
            let _ = unsafe { SetWindowRgn(hwnd, region, true) };
        });
    }
}

fn is_native_app_login(url: &Url) -> bool {
    matches!(
        url.scheme(),
        "tencent" | "tim" | "mqqapi" | "wtlogin" | "weixin" | "wechat" | "wxwork"
    )
}

fn is_auth_url(url: &Url) -> bool {
    let host = url.host_str().unwrap_or("").to_ascii_lowercase();
    let path = url.path().to_ascii_lowercase();
    let query = url.query().unwrap_or("").to_ascii_lowercase();
    let hay = format!("{host}{path}?{query}");
    [
        "login",
        "signin",
        "sign-in",
        "signup",
        "sign-up",
        "register",
        "oauth",
        "authorize",
        "passport",
        "/sso",
        "account/auth",
        "ptlogin",
        "qrconnect",
        "weixin",
        "accounts.",
    ]
    .iter()
    .any(|key| hay.contains(key))
}

fn looks_like_popup(url: &Url, features: &NewWindowFeatures) -> bool {
    if is_auth_url(url) {
        return true;
    }
    if let Some(size) = features.size() {
        if (size.width > 0.0 && size.width < 1100.0) || (size.height > 0.0 && size.height < 860.0) {
            return true;
        }
    }
    false
}

fn should_close_auth_popup(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https") && !is_auth_url(url)
}

fn open_os_url(url: &Url) {
    let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
}

fn browser_profile(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("workspace-browser-profile"))
}
fn source_profile(app: &AppHandle, source: &str) -> Result<std::path::PathBuf, String> {
    if !with_state(app, |g| g.owners.contains_key(source))? { return Err("browser owner no longer exists".into()); }
    browser_profile(app)
}

fn build_popup(
    app: &AppHandle,
    source: &str,
    url: Url,
    features: NewWindowFeatures,
) -> NewWindowResponse<tauri::Wry> {
    let label = format!("wsb-popup-{}", uuid::Uuid::new_v4().simple());
    let close_after_auth = is_auth_url(&url);
    let popup_source = source.to_string();
    let opener = app.clone();
    let Ok(profile) = source_profile(app, source) else { return NewWindowResponse::Deny; };
    let builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(url.clone()))
        .data_directory(profile)
        .title(if close_after_auth { "登录" } else { "窗口" })
        .focused(true)
        .visible(true)
        .inner_size(480.0, 640.0)
        .center()
        .enable_clipboard_access()
        .disable_drag_drop_handler()
        .scroll_bar_style(ScrollBarStyle::FluentOverlay)
        .window_features(features);
    #[cfg(target_os = "windows")]
    let builder = builder.additional_browser_args(WORKSPACE_BROWSER_ADDITIONAL_ARGS);
    let builder = builder
        .on_new_window(move |next, next_features| handle_new_window(&opener, &popup_source, next, next_features))
        .on_page_load(move |window, payload| {
            if !close_after_auth || payload.event() != PageLoadEvent::Finished {
                return;
            }
            if !should_close_auth_popup(payload.url()) {
                return;
            }
            let win = window.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(450));
                let _ = win.close();
            });
        });
    match builder.build() {
        Ok(window) => {
            let _ = with_state(app, |g| g.pending_popups.insert(label, source.to_string()));
            NewWindowResponse::Create { window }
        },
        Err(_) => {
            emit_open_tab(app, source, &url);
            NewWindowResponse::Deny
        }
    }
}

fn handle_new_window(
    app: &AppHandle,
    source: &str,
    url: Url,
    features: NewWindowFeatures,
) -> NewWindowResponse<tauri::Wry> {
    if is_native_app_login(&url) {
        open_os_url(&url);
        return NewWindowResponse::Deny;
    }
    if looks_like_popup(&url, &features) {
        return build_popup(app, source, url, features);
    }
    emit_open_tab(app, source, &url);
    NewWindowResponse::Deny
}

// window.open('') must return a real WindowProxy: sites assign its location later.
fn build_deferred_tab(app: &AppHandle, source: &str, features: NewWindowFeatures) -> NewWindowResponse<tauri::Wry> {
    let label = format!("wsb-popup-{}", uuid::Uuid::new_v4().simple());
    let navigation_app = app.clone();
    let navigation_label = label.clone();
    let navigation_pending = AtomicBool::new(true);
    let navigation_source = source.to_string();
    let Ok(profile) = source_profile(app, source) else { return NewWindowResponse::Deny; };
    let builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(Url::parse("about:blank").unwrap()))
        .data_directory(profile)
        .title("窗口")
        .visible(false)
        .focused(false)
        .inner_size(480.0, 640.0)
        .enable_clipboard_access()
        .disable_drag_drop_handler()
        .window_features(features);
    #[cfg(target_os = "windows")]
    let builder = builder.additional_browser_args(WORKSPACE_BROWSER_ADDITIONAL_ARGS);
    let builder = builder
        .on_navigation(move |url| {
            if !matches!(url.scheme(), "http" | "https") || !navigation_pending.swap(false, Ordering::SeqCst) {
                return true;
            }
            let app = navigation_app.clone();
            let label = navigation_label.clone();
            if is_auth_url(url) {
                // Keep a real opener relationship for login popups.
                std::thread::spawn(move || {
                    if let Some(window) = app.get_webview_window(&label) { let _ = window.show(); }
                });
                return true;
            }
            emit_open_tab(&app, &navigation_source, url);
            std::thread::spawn(move || {
                if let Some(window) = app.get_webview_window(&label) { let _ = window.close(); }
                let _ = with_state(&app, |g| g.pending_popups.remove(&label));
            });
            false
        });
    match builder.build() {
        Ok(window) => {
            let _ = with_state(app, |g| g.pending_popups.insert(label, source.to_string()));
            NewWindowResponse::Create { window }
        }
        Err(error) => {
            log::warn!("create deferred browser tab: {error}");
            NewWindowResponse::Deny
        }
    }
}

fn attach_handlers(app: AppHandle, id: String, builder: WebviewBuilder<tauri::Wry>) -> WebviewBuilder<tauri::Wry> {
    let title_app = app.clone();
    let title_id = id.clone();
    let load_app = app.clone();
    let load_id = id.clone();
    let popup_app = app.clone();
    let popup_id = id.clone();
    builder
        .on_document_title_changed(move |webview, title| {
            let url = webview.url().map(|u| u.to_string()).unwrap_or_default();
            emit_state(
                &title_app,
                TabStatePayload {
                    id: title_id.clone(),
                    url,
                    title,
                    status: String::new(),
                },
            );
        })
        .on_page_load(move |webview, payload| {
            let status = match payload.event() {
                PageLoadEvent::Started => "loading",
                PageLoadEvent::Finished => "complete",
            };
            let url = payload.url().to_string();
            let title = webview.url().ok().map(|u| u.to_string()).unwrap_or_else(|| url.clone());
            emit_state(
                &load_app,
                TabStatePayload {
                    id: load_id.clone(),
                    url,
                    title,
                    status: status.into(),
                },
            );
        })
        .on_new_window(move |url, features| {
            if flow_worker(&popup_id) || gemini_worker(&popup_id) {
                return NewWindowResponse::Deny;
            }
            if url.as_str() == "about:blank" {
                build_deferred_tab(&popup_app, &popup_id, features)
            } else {
                handle_new_window(&popup_app, &popup_id, url, features)
            }
        })
}

#[cfg(target_os = "windows")]
fn attach_failure_handlers(app: AppHandle, id: String, webview: &tauri::Webview) -> Result<(), String> {
    use webview2_com::{NavigationCompletedEventHandler, ProcessFailedEventHandler};
    use webview2_com::Microsoft::Web::WebView2::Win32::*;

    webview.with_webview(move |platform| unsafe {
        let install = || -> windows_core::Result<()> {
            let core = platform.controller().CoreWebView2()?;
            let load_app = app.clone();
            let load_id = id.clone();
            let mut token = 0;
            core.add_NavigationCompleted(&NavigationCompletedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()); };
                let mut success = windows_core::BOOL::default();
                let mut error = COREWEBVIEW2_WEB_ERROR_STATUS::default();
                args.IsSuccess(&mut success)?;
                args.WebErrorStatus(&mut error)?;
                // Replaced navigations are expected when the user enters another address.
                if !success.as_bool() && error != COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED {
                    emit_state(&load_app, TabStatePayload { id: load_id.clone(), url: String::new(), title: String::new(), status: "error".into() });
                }
                Ok(())
            })), &mut token)?;
            core.add_ProcessFailed(&ProcessFailedEventHandler::create(Box::new(move |webview_core, args| {
                let Some(args) = args else { return Ok(()); };
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                args.ProcessFailedKind(&mut kind)?;
                if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_GPU_PROCESS_EXITED {
                    log::warn!("[workspace_browser] GPU process exited on tab {}, triggering reload recovery", id);
                    if let Some(core_ref) = webview_core {
                        let _ = core_ref.Reload();
                    }
                    return Ok(());
                }
                if matches!(
                    kind,
                    COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED
                        | COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                        | COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE
                        | COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED
                ) {
                    emit_state(&app, TabStatePayload { id: id.clone(), url: String::new(), title: String::new(), status: "error".into() });
                }
                Ok(())
            })), &mut token)?;
            Ok(())
        };
        if let Err(error) = install() { log::warn!("install browser failure handlers: {error}"); }
    }).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn workspace_browser_create(
    app: AppHandle,
    id: String, scope: String,
    url: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    clip_left: Option<f64>,
    punch_x: Option<f64>,
    punch_y: Option<f64>,
    punch_width: Option<f64>,
    punch_height: Option<f64>,
    punch_radius: Option<f64>,
) -> Result<(), String> {
    valid_id(&id)?;
    if scope.is_empty() || scope.len() > 4096 { return Err("invalid browser scope".into()); }
    with_state(&app, |g| {
        if g.owners.get(&id).is_some_and(|owner| owner != &scope) { return Err("browser tab belongs to another session".to_string()); }
        g.owners.insert(id.clone(), scope.clone()); Ok(())
    })??;
    if app.get_webview(&id).is_some() {
        workspace_browser_navigate(app.clone(), id.clone(), scope.clone(), url).await?;
        workspace_browser_set_bounds(
            app, id, scope, x, y, width, height, clip_left, punch_x, punch_y, punch_width, punch_height, punch_radius,
        )
        .await?;
        return Ok(());
    }

    let parsed = parse_url(&url)?;
    let window = host_window(&app)?;
    let worker = flow_worker(&id);
    let gemini = gemini_worker(&id);
    if gemini && !(parsed.scheme() == "https" && parsed.host_str() == Some("gemini.google.com") && parsed.port().is_none()) {
        return Err("请选择 Gemini 网页对话".into());
    }
    if worker && !(parsed.scheme() == "https" && parsed.host_str() == Some("flow.google.com") && parsed.path().starts_with("/project/")) {
        return Err("请选择已登录的 Flow 项目".into());
    }
    let raw_builder = WebviewBuilder::new(&id, WebviewUrl::External(parsed))
        .initialization_script(include_str!("../../src/app/workspaceBrowser/workspaceBrowserObserver.js"))
        .data_directory(browser_profile(&app)?)
        .focused(false)
        .background_color(Color(9, 9, 11, 255))
        .enable_clipboard_access()
        // Tauri 默认会接管系统拖放并关掉 WebView2 外部拖入，网页就收不到文件，剪贴板贴文件也会被挡住。
        .disable_drag_drop_handler()
        .scroll_bar_style(ScrollBarStyle::FluentOverlay);
    #[cfg(target_os = "windows")]
    let raw_builder = raw_builder.additional_browser_args(WORKSPACE_BROWSER_ADDITIONAL_ARGS);
    let builder = attach_handlers(app.clone(), id.clone(), raw_builder);

    let builder = if worker || gemini {
        let owner = app.clone();
        let job = id.clone();
        builder.on_download(move |_, event| worker_download_event(&owner, &job, event))
    } else { builder };
    let webview = window
        .add_child(
            builder,
            LogicalPosition::new(x.max(0.0), y.max(0.0)),
            LogicalSize::new(width.max(1.0), height.max(1.0)),
        )
        .map_err(|e| format!("create webview: {e}"))?;
    #[cfg(target_os = "windows")]
    attach_failure_handlers(app.clone(), id.clone(), &webview)?;
    clip_webview(
        &webview,
        clip_left_px(clip_left),
        width.max(1.0),
        height.max(1.0),
        punch_of(
            punch_x.unwrap_or(0.0),
            punch_y.unwrap_or(0.0),
            punch_width.unwrap_or(0.0),
            punch_height.unwrap_or(0.0),
            punch_radius.unwrap_or(0.0),
        ),
    );
    if worker || gemini {
        // Gemini processes attachment previews only while WebView2 is rendering.
        // Render outside the main window without activating the tab or changing the canvas surface.
        webview.show().map_err(|e| e.to_string())?;
    } else { webview.hide().map_err(|e| e.to_string())?; }
    let _ = with_state(&app, |g| {
        g.visible.insert(id.clone(), false);
    });
    Ok(())
}

#[tauri::command]
pub async fn workspace_browser_navigate(app: AppHandle, id: String, scope: String, url: String) -> Result<(), String> {
    valid_id(&id)?;
    require_owner(&app, &id, &scope)?;
    let parsed = parse_url(&url)?;
    let Some(webview) = app.get_webview(&id) else {
        return Err("tab not created".into());
    };
    webview.navigate(parsed).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn workspace_browser_set_bounds(
    app: AppHandle,
    id: String, scope: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    clip_left: Option<f64>,
    punch_x: Option<f64>,
    punch_y: Option<f64>,
    punch_width: Option<f64>,
    punch_height: Option<f64>,
    punch_radius: Option<f64>,
) -> Result<(), String> {
    valid_id(&id)?;
    require_owner(&app, &id, &scope)?;
    let Some(webview) = app.get_webview(&id) else {
        return Ok(());
    };
    apply_webview_bounds(
        &webview,
        x,
        y,
        width,
        height,
        clip_left_px(clip_left),
        punch_of(
            punch_x.unwrap_or(0.0),
            punch_y.unwrap_or(0.0),
            punch_width.unwrap_or(0.0),
            punch_height.unwrap_or(0.0),
            punch_radius.unwrap_or(0.0),
        ),
    )
}

#[tauri::command]
pub async fn workspace_browser_show(app: AppHandle, id: String, scope: String) -> Result<(), String> {
    valid_id(&id)?;
    require_owner(&app, &id, &scope)?;
    if app.get_webview(&id).is_none() { return Ok(()); }
    let hidden = with_state(&app, |g| {
        let mut hidden = Vec::new();
        for (other, visible) in &mut g.visible {
            if other != &id && *visible {
                *visible = false;
                hidden.push(other.clone());
            }
        }
        g.visible.insert(id.clone(), true);
        hidden
    })?;
    for other in hidden { apply_visible(&app, &other, false)?; }
    apply_visible(&app, &id, true)
}

#[tauri::command]
pub async fn workspace_browser_hide(app: AppHandle, id: String, scope: String) -> Result<(), String> {
    valid_id(&id)?;
    if !scope.is_empty() && app.get_webview(&id).is_none() && with_state(&app, |g| !g.owners.contains_key(&id))? {
        return Ok(());
    }
    require_owner(&app, &id, &scope)?;
    let _ = with_state(&app, |g| {
        g.visible.insert(id.clone(), false);
    });
    apply_visible(&app, &id, false)
}

#[tauri::command]
pub async fn workspace_browser_destroy(app: AppHandle, id: String, scope: String) -> Result<(), String> {
    valid_id(&id)?;
    if !scope.is_empty() && app.get_webview(&id).is_none() && with_state(&app, |g| !g.owners.contains_key(&id))? {
        return Ok(());
    }
    require_owner(&app, &id, &scope)?;
    workspace_browser_hide(app.clone(), id.clone(), scope.clone()).await?;
    if let Some(webview) = app.get_webview(&id) {
        webview.close().map_err(|e| e.to_string())?;
    }
    let (popups, temporary_download) = with_state(&app, |g| {
        g.visible.remove(&id);
        g.owners.remove(&id);
        g.last_clip_sig.remove(&id);
        let temporary_download = match g.worker_downloads.remove(&id) {
            Some(WorkerDownload::Finished(path, FlowImageSize::Original) | WorkerDownload::Saving(path, FlowImageSize::Original)) => Some(path),
            _ => None,
        };
        let popups = g.pending_popups.iter().filter(|(_, owner)| *owner == &id).map(|(label, _)| label.clone()).collect::<Vec<_>>();
        for label in &popups { g.pending_popups.remove(label); }
        (popups, temporary_download)
    })?;
    if let Some(path) = temporary_download { let _ = tokio::fs::remove_file(path).await; }
    for label in popups {
        if let Some(window) = app.get_webview_window(&label) { let _ = window.close(); }
    }
    Ok(())
}

#[tauri::command]
pub async fn workspace_browser_reload(app: AppHandle, id: String, scope: String) -> Result<(), String> {
    valid_id(&id)?;
    require_owner(&app, &id, &scope)?;
    let Some(webview) = app.get_webview(&id) else {
        return Ok(());
    };
    webview.reload().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn workspace_browser_back(app: AppHandle, id: String, scope: String) -> Result<(), String> {
    valid_id(&id)?;
    require_owner(&app, &id, &scope)?;
    let Some(webview) = app.get_webview(&id) else {
        return Ok(());
    };
    webview.eval("history.back()").map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn workspace_browser_forward(app: AppHandle, id: String, scope: String) -> Result<(), String> {
    valid_id(&id)?;
    require_owner(&app, &id, &scope)?;
    let Some(webview) = app.get_webview(&id) else {
        return Ok(());
    };
    webview.eval("history.forward()").map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn workspace_browser_set_zoom(app: AppHandle, id: String, scope: String, factor: f64) -> Result<(), String> {
    valid_id(&id)?;
    require_owner(&app, &id, &scope)?;
    let Some(webview) = app.get_webview(&id) else {
        return Ok(());
    };
    webview.set_zoom(factor.clamp(0.5, 2.0)).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn workspace_browser_eval(app: AppHandle, id: String, scope: String, js: String) -> Result<(), String> {
    valid_id(&id)?;
    require_owner(&app, &id, &scope)?;
    let Some(webview) = app.get_webview(&id) else {
        return Err("tab not created".into());
    };
    webview.eval(js).map_err(|e| e.to_string())
}

#[cfg(target_os = "windows")]
fn call_browser_devtools(webview: &tauri::Webview, method: &'static str, params: serde_json::Value) -> Result<serde_json::Value, String> {
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2;
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2CallDevToolsProtocolMethodCompletedHandler;

    let (tx, rx) = std::sync::mpsc::channel::<Result<serde_json::Value, String>>();
    webview
        .with_webview(move |platform| {
            let controller = platform.controller();
            let webview2: ICoreWebView2 = match unsafe { controller.CoreWebView2() } {
                Ok(w) => w,
                Err(e) => {
                    let _ = tx.send(Err(format!("get CoreWebView2 failed: {e}")));
                    return;
                }
            };
            let method_name = windows_core::HSTRING::from(method);
            let params = windows_core::HSTRING::from(params.to_string());
            let tx_done = tx.clone();
            let handler: ICoreWebView2CallDevToolsProtocolMethodCompletedHandler =
                CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |hr, json| {
                    match hr {
                        Ok(()) => {
                            let result = serde_json::from_str::<serde_json::Value>(&json).map_err(|e| e.to_string());
                            let _ = tx_done.send(result);
                        }
                        Err(e) => {
                            let _ = tx_done.send(Err(format!("{method} failed: {e:?}")));
                        }
                    }
                    Ok(())
                }))
                .into();
            if let Err(e) = unsafe {
                webview2
                    .CallDevToolsProtocolMethod(&method_name, &params, &handler)
                    .map_err(|e| format!("CallDevToolsProtocolMethod failed: {e}"))
            } {
                let _ = tx.send(Err(e));
            }
        })
        .map_err(|e| format!("with_webview failed: {e}"))?;

    match rx.recv_timeout(std::time::Duration::from_secs(8)) {
        Ok(v) => v,
        Err(e) => Err(format!("page evaluation timeout: {e}")),
    }
}

#[cfg(target_os = "windows")]
fn evaluate_page(webview: &tauri::Webview, js: String) -> Result<String, String> {
    let value = call_browser_devtools(webview, "Runtime.evaluate", serde_json::json!({ "expression": js, "returnByValue": true, "awaitPromise": true, "timeout": 7000 }))?;
    if value.get("exceptionDetails").is_some() { return Err("页面操作失败，请刷新快照后确认；操作不会自动重放".into()); }
    value.pointer("/result/value").map(|v| v.to_string()).ok_or_else(|| "页面没有返回可读取的结果".into())
}

fn browser_key_events(input: &str) -> Result<Vec<serde_json::Value>, String> {
    let mut keys: Vec<&str> = input.split('+').collect();
    let key = keys.pop().unwrap_or("");
    let mut modifiers = 0;
    for modifier in keys {
        modifiers |= match modifier { "Alt" => 1, "Control" | "Ctrl" => 2, "Meta" | "Cmd" => 4, "Shift" => 8, _ => return Err("不支持的按键修饰符".into()) };
    }
    let (key, code, vk, text) = match key {
        "Enter" => ("Enter", "Enter", 13, "\r"), "Tab" => ("Tab", "Tab", 9, ""), "Escape" => ("Escape", "Escape", 27, ""),
        "Backspace" => ("Backspace", "Backspace", 8, ""), "Delete" => ("Delete", "Delete", 46, ""),
        "ArrowLeft" => ("ArrowLeft", "ArrowLeft", 37, ""), "ArrowUp" => ("ArrowUp", "ArrowUp", 38, ""),
        "ArrowRight" => ("ArrowRight", "ArrowRight", 39, ""), "ArrowDown" => ("ArrowDown", "ArrowDown", 40, ""),
        "Home" => ("Home", "Home", 36, ""), "End" => ("End", "End", 35, ""),
        "PageUp" => ("PageUp", "PageUp", 33, ""), "PageDown" => ("PageDown", "PageDown", 34, ""),
        "Space" | " " => (" ", "Space", 32, " "),
        "a" | "A" if modifiers & 6 != 0 => ("a", "KeyA", 65, ""), "c" | "C" if modifiers & 6 != 0 => ("c", "KeyC", 67, ""),
        "v" | "V" if modifiers & 6 != 0 => ("v", "KeyV", 86, ""), "x" | "X" if modifiers & 6 != 0 => ("x", "KeyX", 88, ""),
        "y" | "Y" if modifiers & 6 != 0 => ("y", "KeyY", 89, ""), "z" | "Z" if modifiers & 6 != 0 => ("z", "KeyZ", 90, ""),
        _ => return Err("不支持此按键；文字请使用 fill".into()),
    };
    let mut down = serde_json::json!({ "type": "keyDown", "key": key, "code": code, "windowsVirtualKeyCode": vk, "modifiers": modifiers });
    if !text.is_empty() && modifiers & 7 == 0 { down["text"] = text.into(); }
    Ok(vec![down, serde_json::json!({ "type": "keyUp", "key": key, "code": code, "windowsVirtualKeyCode": vk, "modifiers": modifiers })])
}

#[tauri::command]
pub async fn workspace_browser_press(app: AppHandle, id: String, scope: String, key: String) -> Result<(), String> {
    valid_id(&id)?;
    require_owner(&app, &id, &scope)?;
    let events = browser_key_events(&key)?;
    let webview = app.get_webview(&id).ok_or("tab not created")?;
    #[cfg(not(target_os = "windows"))]
    { let _ = (webview, events); Err("当前平台尚不支持页面按键".into()) }
    #[cfg(target_os = "windows")]
    tauri::async_runtime::spawn_blocking(move || {
        for event in events { call_browser_devtools(&webview, "Input.dispatchKeyEvent", event)?; }
        Ok(())
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn workspace_browser_evaluate(app: AppHandle, id: String, scope: String, js: String) -> Result<serde_json::Value, String> {
    valid_id(&id)?;
    require_owner(&app, &id, &scope)?;
    if js.len() > 100_000 { return Err("页面操作超过大小限制".into()); }
    let webview = app.get_webview(&id).ok_or("tab not created")?;
    #[cfg(not(target_os = "windows"))]
    { let _ = (webview, js); Err("当前平台尚不支持页面工具".into()) }
    #[cfg(target_os = "windows")]
    {
        let result = tauri::async_runtime::spawn_blocking(move || evaluate_page(&webview, js)).await.map_err(|e| e.to_string())??;
        serde_json::from_str(&result).map_err(|e| e.to_string())
    }
}

#[cfg(target_os = "windows")]
fn capture_png(webview: &tauri::Webview) -> Result<String, String> {
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2;
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2CallDevToolsProtocolMethodCompletedHandler;

    let (tx, rx) = std::sync::mpsc::channel::<Result<String, String>>();
    webview
        .with_webview(move |platform| {
            let controller = platform.controller();
            let webview2: ICoreWebView2 = match unsafe { controller.CoreWebView2() } {
                Ok(w) => w,
                Err(e) => {
                    let _ = tx.send(Err(format!("get CoreWebView2 failed: {e}")));
                    return;
                }
            };
            let method = windows_core::w!("Page.captureScreenshot");
            let params = windows_core::w!(r#"{"format":"png"}"#);
            let tx_done = tx.clone();
            let handler: ICoreWebView2CallDevToolsProtocolMethodCompletedHandler =
                CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |hr, json| {
                    match hr {
                        Ok(()) => {
                            let data = serde_json::from_str::<serde_json::Value>(&json)
                                .ok()
                                .and_then(|v| v.get("data")?.as_str().map(str::to_string))
                                .filter(|s| !s.is_empty());
                            match data {
                                Some(b64) => {
                                    let _ = tx_done.send(Ok(format!("data:image/png;base64,{b64}")));
                                }
                                None => {
                                    let _ = tx_done.send(Err("empty screenshot".into()));
                                }
                            }
                        }
                        Err(e) => {
                            let _ = tx_done.send(Err(format!("Page.captureScreenshot failed: {e:?}")));
                        }
                    }
                    Ok(())
                }))
                .into();
            if let Err(e) = unsafe {
                webview2
                    .CallDevToolsProtocolMethod(method, params, &handler)
                    .map_err(|e| format!("CallDevToolsProtocolMethod failed: {e}"))
            } {
                let _ = tx.send(Err(e));
            }
        })
        .map_err(|e| format!("with_webview failed: {e}"))?;

    match rx.recv_timeout(std::time::Duration::from_secs(8)) {
        Ok(v) => v,
        Err(e) => Err(format!("screenshot timeout: {e}")),
    }
}

#[tauri::command]
pub async fn workspace_browser_screenshot(app: AppHandle, id: String, scope: String) -> Result<String, String> {
    valid_id(&id)?;
    require_owner(&app, &id, &scope)?;
    let Some(webview) = app.get_webview(&id) else {
        return Err("tab not created".into());
    };
    #[cfg(not(target_os = "windows"))]
    {
        let _ = webview;
        Err("screenshot unsupported".into())
    }
    #[cfg(target_os = "windows")]
    tauri::async_runtime::spawn_blocking(move || capture_png(&webview))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn workspace_browser_clear_cache(app: AppHandle, id: String, scope: String) -> Result<(), String> {
    valid_id(&id)?;
    require_owner(&app, &id, &scope)?;
    let webview = app.get_webview(&id).ok_or("tab not created")?;
    #[cfg(target_os = "windows")]
    return tauri::async_runtime::spawn_blocking(move || {
        call_browser_devtools(&webview, "Network.clearBrowserCache", serde_json::json!({})).map(|_| ())
    }).await.map_err(|e| e.to_string())?;
    #[cfg(not(target_os = "windows"))]
    { let _ = webview; Err("此平台暂不支持单独清除浏览器缓存".into()) }
}

#[tauri::command]
pub async fn workspace_browser_clear_data(app: AppHandle, id: String, scope: String) -> Result<(), String> {
    valid_id(&id)?;
    require_owner(&app, &id, &scope)?;
    let Some(webview) = app.get_webview(&id) else {
        return Ok(());
    };
    webview.clear_all_browsing_data().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn workspace_browser_set_occlusion(app: AppHandle, scope: String, occluded: bool) -> Result<(), String> {
    let ids = with_state(&app, |g| {
        g.occluded.insert(scope.clone(), occluded);
        g.visible.iter().filter(|(id, _)| !is_background_worker(id) && g.owners.get(*id) == Some(&scope)).map(|(k, v)| (k.clone(), *v)).collect::<Vec<_>>()
    })?;
    for (id, visible) in ids {
        apply_visible(&app, &id, visible)?;
    }
    Ok(())
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChromeBookmarkItem {
    url: String,
    title: String,
}

fn chrome_user_data_roots() -> Vec<std::path::PathBuf> {
    let Some(local) = std::env::var_os("LOCALAPPDATA") else {
        return Vec::new();
    };
    let local = std::path::PathBuf::from(local);
    [
        local.join("Google").join("Chrome").join("User Data"),
        local.join("Google").join("Chrome Beta").join("User Data"),
        local.join("Chromium").join("User Data"),
    ]
    .into_iter()
    .filter(|path| path.is_dir())
    .collect()
}

fn collect_bookmark_urls(node: &serde_json::Value, out: &mut Vec<ChromeBookmarkItem>) {
    if node.get("type").and_then(|value| value.as_str()) == Some("url") {
        let url = node.get("url").and_then(|value| value.as_str()).unwrap_or("").trim();
        if url.starts_with("http://") || url.starts_with("https://") {
            let title = node
                .get("name")
                .and_then(|value| value.as_str())
                .unwrap_or("")
                .trim();
            out.push(ChromeBookmarkItem {
                url: url.to_string(),
                title: if title.is_empty() {
                    url.to_string()
                } else {
                    title.to_string()
                },
            });
        }
    }
    if let Some(children) = node.get("children").and_then(|value| value.as_array()) {
        for child in children {
            collect_bookmark_urls(child, out);
        }
    }
}

fn read_chrome_bookmarks_file(path: &std::path::Path) -> Vec<ChromeBookmarkItem> {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return Vec::new();
    };
    let mut items = Vec::new();
    if let Some(roots) = json.get("roots") {
        for key in ["bookmark_bar", "other", "synced"] {
            if let Some(node) = roots.get(key) {
                collect_bookmark_urls(node, &mut items);
            }
        }
    }
    items
}

#[tauri::command]
pub fn workspace_browser_import_chrome_bookmarks() -> Result<Vec<ChromeBookmarkItem>, String> {
    let mut items = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let skip = ["System Profile", "Crashpad", "GrShaderCache", "ShaderCache", "SwReporter"];
    for root in chrome_user_data_roots() {
        let Ok(entries) = std::fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if skip.iter().any(|key| name.eq_ignore_ascii_case(key)) {
                continue;
            }
            let dir = entry.path();
            if !dir.is_dir() {
                continue;
            }
            let file = if dir.join("Bookmarks").is_file() {
                dir.join("Bookmarks")
            } else if dir.join("Bookmarks.bak").is_file() {
                dir.join("Bookmarks.bak")
            } else {
                continue;
            };
            for item in read_chrome_bookmarks_file(&file) {
                if seen.insert(item.url.clone()) {
                    items.push(item);
                }
            }
        }
    }
    if items.is_empty() {
        return Err("未找到本机 Chrome 书签".into());
    }
    items.truncate(300);
    Ok(items)
}

#[cfg(test)]
mod scope_tests {
    use super::*;
    #[test]
    fn flow_4k_download_checks_the_long_edge() {
        let size: FlowImageSize = serde_json::from_str(r#""4K""#).unwrap();
        assert_eq!(size.label(), "4K");
        assert!(size.validate_dimensions(3840, 2160).is_ok());
        assert!(size.validate_dimensions(2304, 4096).is_ok());
        assert!(size.validate_dimensions(2048, 2048).unwrap_err().contains("4K"));
    }
    #[test]
    fn flow_8k_download_checks_the_long_edge() {
        let size: FlowImageSize = serde_json::from_str(r#""8K""#).unwrap();
        assert_eq!(size.label(), "8K");
        assert!(size.validate_dimensions(7680, 4320).is_ok());
        assert!(size.validate_dimensions(4096, 4096).unwrap_err().contains("8K"));
    }
    #[test]
    fn key_events_use_real_input_and_reject_arbitrary_commands() {
        let enter = browser_key_events("Enter").unwrap();
        assert_eq!(enter.len(), 2);
        assert_eq!(enter[0]["text"], "\r");
        assert_eq!(enter[1]["type"], "keyUp");
        let select = browser_key_events("Control+a").unwrap();
        assert_eq!(select[0]["modifiers"], 2);
        assert_eq!(select[0]["code"], "KeyA");
        assert!(select[0].get("text").is_none());
        assert_eq!(browser_key_events("Shift+Tab").unwrap()[0]["modifiers"], 8);
        for key in ["", "a", "Alt+F4", "Control+javascript:alert(1)", "Unknown+Enter"] { assert!(browser_key_events(key).is_err()); }
    }
    #[test]
    fn native_browser_commands_require_the_tab_owner() {
        let owners = HashMap::from([("wsb-a".into(), "home:a:session".into())]);
        assert!(owner_matches(&owners, "wsb-a", "home:a:session"));
        assert!(!owner_matches(&owners, "wsb-a", "home:b:session"));
        assert!(!owner_matches(&owners, "wsb-a", "canvas:a:session"));
        assert!(!owner_matches(&owners, "wsb-missing", "home:a:session"));
        assert!(!owner_matches(&owners, "wsb-a", ""));
    }
    #[test]
    fn browser_navigation_rejects_credential_and_local_code_urls() {
        for url in ["https://github.com", "http://example.org", "about:blank"] { assert!(parse_url(url).is_ok()); }
        for url in ["javascript:alert(1)", "file:///C:/private", "data:text/html,hello", "https://user:secret@example.org"] { assert!(parse_url(url).is_err()); }
    }
    #[test]
    fn background_workers_include_both_flow_and_gemini_jobs() {
        let id = uuid::Uuid::new_v4();
        assert!(is_background_worker(&format!("wsb-flow-job-{id}")));
        assert!(is_background_worker(&format!("wsb-gemini-job-{id}")));
        assert!(!is_background_worker("wsb-abcdef1234"));
        assert!(!is_background_worker("wsb-flow-job-not-a-uuid"));
    }
}

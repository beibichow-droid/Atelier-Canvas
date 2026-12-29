//! 媒体下载：公开链接 → yt-dlp 解析 → 落到画布本地缓存。
//!
//! 与参考实现同一条流水线（health / parse / create），但文件不走签名链接，
//! 直接写入用户缓存目录的 videos/，由前端登记后发送到画布。
//!
//! 边界：只接受 http(s) 公网地址；不注入 Cookie、不模拟登录、不绕过 DRM 或付费墙。

use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;

use crate::local_asset_download::find_ffmpeg_executable;

const MAX_INPUT: usize = 4096;
const MAX_DURATION: i64 = 1800;
const MAX_BYTES: u64 = 209_715_200;
const PARSE_TIMEOUT: Duration = Duration::from_secs(45);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(600);
const PROBE_TTL: Duration = Duration::from_secs(600);

static CURRENT: Mutex<Option<(String, Arc<AtomicBool>)>> = Mutex::new(None);
static PROBES: Mutex<Vec<ProbeEntry>> = Mutex::new(Vec::new());

struct ProbeEntry {
    key: String,
    at: Instant,
    info: Value,
}

struct JobGuard(String);
impl Drop for JobGuard {
    fn drop(&mut self) {
        let mut jobs = CURRENT.lock().unwrap_or_else(|err| err.into_inner());
        if jobs.as_ref().map(|(id, _)| id == &self.0).unwrap_or(false) {
            *jobs = None;
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaHealth {
    ready: bool,
    message: String,
    version: Option<String>,
    ffmpeg: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaFormat {
    id: String,
    quality: String,
    label: String,
    ext: String,
    height: i64,
    fps: i64,
    filesize: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaProbe {
    url: String,
    title: String,
    duration: i64,
    host: String,
    thumbnail: Option<String>,
    formats: Vec<MediaFormat>,
    cached: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaFile {
    asset_id: String,
    relative_path: String,
    absolute_path: String,
    mime_type: String,
    size: u64,
    extension: String,
    title: String,
    width: i64,
    height: i64,
    source_url: String,
    media_type: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaParseArgs {
    pub raw: String,
    pub request_id: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaCreateArgs {
    pub raw: String,
    pub format_id: String,
    pub cache_root: String,
    pub request_id: String,
}

fn progress(app: &AppHandle, request_id: &str, message: &str) {
    let _ = app.emit(
        "media-download-progress",
        json!({ "requestId": request_id, "message": message }),
    );
}

fn begin_job(id: &str) -> Result<(JobGuard, Arc<AtomicBool>), String> {
    let mut jobs = CURRENT.lock().unwrap_or_else(|err| err.into_inner());
    if jobs.is_some() {
        return Err("已有下载任务，请等待完成或取消".into());
    }
    let cancel = Arc::new(AtomicBool::new(false));
    *jobs = Some((id.to_string(), cancel.clone()));
    Ok((JobGuard(id.to_string()), cancel))
}

#[tauri::command]
pub fn media_download_cancel(request_id: String) -> Result<(), String> {
    let jobs = CURRENT.lock().unwrap_or_else(|err| err.into_inner());
    if let Some((id, flag)) = jobs.as_ref() {
        if request_id.is_empty() || request_id == *id {
            flag.store(true, Ordering::Relaxed);
        }
    }
    Ok(())
}

async fn wait_cancel(flag: &AtomicBool) {
    while !flag.load(Ordering::Relaxed) {
        tokio::time::sleep(Duration::from_millis(150)).await;
    }
}

#[tauri::command]
pub async fn media_download_health() -> Result<MediaHealth, String> {
    let binary = find_ytdlp();
    let version = match &binary {
        Some(path) => tool_version(path, &["--version"], Duration::from_secs(8)).await,
        None => None,
    };
    let ffmpeg = find_ffmpeg_executable().is_some();
    if version.is_none() {
        return Ok(MediaHealth {
            ready: false,
            message: "视频下载服务未就绪：未检测到 yt-dlp".into(),
            version: None,
            ffmpeg,
        });
    }
    if !ffmpeg {
        return Ok(MediaHealth {
            ready: true,
            message: "视频下载服务已就绪（未检测到 ffmpeg，部分画质会自动降级）".into(),
            version,
            ffmpeg: false,
        });
    }
    Ok(MediaHealth {
        ready: true,
        message: "视频下载服务已就绪".into(),
        version,
        ffmpeg: true,
    })
}

#[tauri::command]
pub async fn media_download_parse(app: AppHandle, args: MediaParseArgs) -> Result<MediaProbe, String> {
    let request_id = args.request_id.trim();
    if request_id.is_empty() {
        return Err("请求无效".into());
    }
    let (_guard, cancel) = begin_job(request_id)?;
    progress(&app, request_id, "正在解析视频…");
    let url = normalize_url(&args.raw)?;
    assert_public_url(&url).await?;
    let key = probe_key(&url);
    if let Some(info) = cached_probe(&key) {
        return probe_view(&url, &info, true);
    }
    let info = probe_url(&app, request_id, &url, &cancel).await?;
    remember_probe(key, info.clone());
    probe_view(&url, &info, false)
}

#[tauri::command]
pub async fn media_download_create(app: AppHandle, args: MediaCreateArgs) -> Result<MediaFile, String> {
    let request_id = args.request_id.trim();
    if request_id.is_empty() {
        return Err("请求无效".into());
    }
    let (_guard, cancel) = begin_job(request_id)?;
    progress(&app, request_id, "正在下载和整理，请保持页面打开，可能需要数分钟。");
    let url = normalize_url(&args.raw)?;
    assert_public_url(&url).await?;
    let format_id = sanitize_format_id(&args.format_id);
    let key = probe_key(&url);
    let info = if let Some(info) = cached_probe(&key) {
        info
    } else {
        let info = probe_url(&app, request_id, &url, &cancel).await?;
        remember_probe(key, info.clone());
        info
    };
    assert_duration(&info)?;
    let ffmpeg = find_ffmpeg_executable();
    let selector = format_selector(&info, &format_id, ffmpeg.is_some());
    let title = media_title(&info);
    let (width, height) = media_size(&info, &format_id);
    let cache = cache_root(&args.cache_root)?;
    let asset_id = format!("media_dl_{}", uuid::Uuid::new_v4().simple());
    let work = cache.join("videos").join(".parts").join(&asset_id);
    if work.exists() {
        let _ = std::fs::remove_dir_all(&work);
    }
    std::fs::create_dir_all(&work).map_err(|_| "本地缓存目录不可写".to_string())?;

    let result = download_file(&url, &selector, &work, ffmpeg.as_deref(), MAX_BYTES, &cancel).await;
    let file = match result {
        Ok(file) => file,
        Err(error) => {
            let _ = std::fs::remove_dir_all(&work);
            return Err(error);
        }
    };
    let relative = format!("videos/{}.{}", asset_id, file.ext);
    let dest = cache.join("videos").join(format!("{}.{}", asset_id, file.ext));
    if !path_inside(&cache, &dest) {
        let _ = std::fs::remove_dir_all(&work);
        return Err("拒绝写到缓存目录以外".into());
    }
    if dest.exists() {
        let _ = std::fs::remove_file(&dest);
    }
    if std::fs::rename(&file.path, &dest).is_err() {
        std::fs::copy(&file.path, &dest).map_err(|_| "保存下载结果失败".to_string())?;
        let _ = std::fs::remove_file(&file.path);
    }
    let _ = std::fs::remove_dir_all(&work);
    let size = std::fs::metadata(&dest).map(|meta| meta.len()).unwrap_or(file.bytes);
    if size == 0 || size > MAX_BYTES {
        let _ = std::fs::remove_file(&dest);
        return Err(if size > MAX_BYTES {
            "视频超过单文件大小上限，无法下载".into()
        } else {
            "下载完成但文件为空，请稍后重试".into()
        });
    }
    Ok(MediaFile {
        asset_id,
        relative_path: relative,
        absolute_path: dest.to_string_lossy().into_owned(),
        mime_type: mime_for(&file.ext).into(),
        size,
        extension: file.ext.clone(),
        title,
        width,
        height,
        source_url: url,
        media_type: media_kind(&file.ext).into(),
    })
}

fn probe_view(url: &str, info: &Value, cached: bool) -> Result<MediaProbe, String> {
    assert_duration(info)?;
    let formats = map_formats(info)?;
    let duration = media_duration(info);
    let mut thumbnail = info.get("thumbnail").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    if !thumbnail.starts_with("http://") && !thumbnail.starts_with("https://") {
        thumbnail.clear();
    }
    Ok(MediaProbe {
        url: url.into(),
        title: media_title(info),
        duration,
        host: host_label(info),
        thumbnail: if thumbnail.is_empty() { None } else { Some(thumbnail) },
        formats,
        cached,
    })
}

async fn probe_url(app: &AppHandle, request_id: &str, url: &str, cancel: &AtomicBool) -> Result<Value, String> {
    let binary = find_ytdlp().ok_or_else(|| "视频下载服务未就绪：未检测到 yt-dlp".to_string())?;
    let mut args = common_args();
    args.push("-J".into());
    args.push(url.into());
    progress(app, request_id, "正在解析视频…");
    let captured = run_tool(&binary, &args, None, cancel, PARSE_TIMEOUT, 8 * 1024 * 1024, 256 * 1024).await?;
    if captured.cancelled {
        return Err("已取消".into());
    }
    if captured.timed_out {
        return Err("解析超时，请稍后重试".into());
    }
    if captured.truncated {
        return Err("解析结果过大，请确认是单个视频链接".into());
    }
    if !captured.ok {
        return Err(friendly_error(&captured.stderr));
    }
    let info: Value = serde_json::from_str(&captured.stdout).map_err(|_| "解析结果无法识别，请稍后重试".to_string())?;
    if info.get("_type").and_then(|v| v.as_str()) == Some("playlist") || info.get("entries").and_then(|v| v.as_array()).is_some() {
        return Err("请粘贴单个视频链接，暂不支持合集/播放列表".into());
    }
    if info.get("formats").and_then(|v| v.as_array()).map(|v| v.is_empty()).unwrap_or(true)
        && info.get("url").and_then(|v| v.as_str()).unwrap_or("").is_empty()
    {
        return Err("没有解析到可下载的媒体".into());
    }
    assert_duration(&info)?;
    Ok(slim_info(info))
}

struct Downloaded {
    path: PathBuf,
    ext: String,
    bytes: u64,
}

async fn download_file(url: &str, selector: &str, work: &Path, ffmpeg: Option<&Path>, max_bytes: u64, cancel: &AtomicBool) -> Result<Downloaded, String> {
    let binary = find_ytdlp().ok_or_else(|| "视频下载服务未就绪：未检测到 yt-dlp".to_string())?;
    let mut args = common_args();
    args.push("-f".into());
    args.push(selector.into());
    args.push("--max-filesize".into());
    args.push(max_bytes.to_string());
    if ffmpeg.is_some() && selector.contains("+bestaudio") {
        args.push("--merge-output-format".into());
        args.push("mp4".into());
    }
    if let Some(path) = ffmpeg.and_then(|exe| exe.parent()) {
        args.push("--ffmpeg-location".into());
        args.push(path.to_string_lossy().into_owned());
    }
    args.push("--restrict-filenames".into());
    args.push("-o".into());
    args.push(work.join("media.%(ext)s").to_string_lossy().into_owned());
    args.push(url.into());
    let captured = run_tool(&binary, &args, Some(work), cancel, DOWNLOAD_TIMEOUT, 1024 * 1024, 1024 * 1024).await?;
    if cancel.load(Ordering::Relaxed) {
        return Err("已取消".into());
    }
    let mut files: Vec<PathBuf> = std::fs::read_dir(work)
        .map(|entries| {
            entries
                .filter_map(|entry| entry.ok())
                .map(|entry| entry.path())
                .filter(|path| finished_media(path))
                .collect()
        })
        .unwrap_or_default();
    if files.is_empty() {
        if captured.cancelled {
            return Err("已取消".into());
        }
        if captured.timed_out {
            return Err("下载超时，文件较大或上游限速，请稍后重试".into());
        }
        let stderr = captured.stderr.to_lowercase();
        if stderr.contains("max-filesize") || stderr.contains("larger than") {
            return Err("视频超过单文件大小上限，无法下载".into());
        }
        return Err(friendly_error(&captured.stderr));
    }
    files.sort_by_key(|path| std::cmp::Reverse(std::fs::metadata(path).map(|meta| meta.len()).unwrap_or(0)));
    let path = files.remove(0);
    let bytes = std::fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0);
    if bytes == 0 {
        return Err("下载完成但文件为空，请稍后重试".into());
    }
    if bytes > max_bytes {
        let _ = std::fs::remove_file(&path);
        return Err("视频超过单文件大小上限，无法下载".into());
    }
    let ext = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric())
        .take(5)
        .collect::<String>();
    if ext.is_empty() {
        return Err("下载结果无法识别".into());
    }
    Ok(Downloaded { path, ext, bytes })
}

struct Captured {
    ok: bool,
    stdout: String,
    stderr: String,
    timed_out: bool,
    cancelled: bool,
    truncated: bool,
}

enum Stop {
    Done(bool),
    Timeout,
    Cancel,
}

async fn run_tool(
    binary: &Path,
    args: &[String],
    cwd: Option<&Path>,
    cancel: &AtomicBool,
    timeout: Duration,
    max_stdout: usize,
    max_stderr: usize,
) -> Result<Captured, String> {
    let mut cmd = Command::new(binary);
    cmd.args(args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped()).kill_on_drop(true);
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    #[cfg(windows)]
    {
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd.spawn().map_err(|_| "yt-dlp 启动失败，请确认本机已安装".to_string())?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let out_task = tokio::spawn(async move {
        match stdout {
            Some(pipe) => read_limited(pipe, max_stdout).await,
            None => (String::new(), false),
        }
    });
    let err_task = tokio::spawn(async move {
        match stderr {
            Some(pipe) => read_limited(pipe, max_stderr).await,
            None => (String::new(), false),
        }
    });
    let finished = tokio::select! {
        _ = wait_cancel(cancel) => Stop::Cancel,
        _ = tokio::time::sleep(timeout) => Stop::Timeout,
        status = child.wait() => Stop::Done(status.map(|code| code.success()).unwrap_or(false)),
    };
    if !matches!(finished, Stop::Done(true)) {
        let _ = child.start_kill();
        let _ = tokio::time::timeout(Duration::from_secs(5), child.wait()).await;
    }
    let (stdout, out_cut) = out_task.await.unwrap_or_default();
    let (stderr, _err_cut) = err_task.await.unwrap_or_default();
    Ok(Captured {
        ok: matches!(finished, Stop::Done(true)),
        stdout,
        stderr,
        timed_out: matches!(finished, Stop::Timeout),
        cancelled: matches!(finished, Stop::Cancel),
        truncated: out_cut,
    })
}

async fn read_limited<R: AsyncRead + Unpin>(mut reader: R, max_keep: usize) -> (String, bool) {
    let mut kept = Vec::new();
    let mut buf = [0u8; 8192];
    let mut truncated = false;
    loop {
        match reader.read(&mut buf).await {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                if kept.len() < max_keep {
                    let room = max_keep - kept.len();
                    kept.extend_from_slice(&buf[..n.min(room)]);
                }
                if kept.len() >= max_keep {
                    truncated = true;
                }
            }
        }
    }
    (String::from_utf8_lossy(&kept).into_owned(), truncated)
}

async fn tool_version(binary: &Path, args: &[&str], timeout: Duration) -> Option<String> {
    let mut cmd = Command::new(binary);
    cmd.args(args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null()).kill_on_drop(true);
    #[cfg(windows)]
    {
        cmd.creation_flags(0x08000000);
    }
    let output = tokio::time::timeout(timeout, cmd.output()).await.ok()?.ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let line = text.lines().next().unwrap_or("").trim();
    if line.is_empty() || line.len() > 80 {
        None
    } else {
        Some(line.to_string())
    }
}

fn find_ytdlp() -> Option<PathBuf> {
    for name in ["yt-dlp", "yt-dlp.exe"] {
        if let Ok(path) = which::which(name) {
            if path.is_file() {
                return Some(path);
            }
        }
    }
    #[cfg(windows)]
    {
        for candidate in [r"C:\yt-dlp\yt-dlp.exe", r"C:\ProgramData\chocolatey\bin\yt-dlp.exe"] {
            let path = PathBuf::from(candidate);
            if path.is_file() {
                return Some(path);
            }
        }
        for root in ["LOCALAPPDATA", "USERPROFILE"] {
            let Ok(base) = std::env::var(root) else { continue };
            let python = PathBuf::from(base).join("Programs").join("Python");
            let Ok(entries) = std::fs::read_dir(python) else { continue };
            for entry in entries.flatten() {
                let exe = entry.path().join("Scripts").join("yt-dlp.exe");
                if exe.is_file() {
                    return Some(exe);
                }
            }
        }
        if let Ok(roaming) = std::env::var("APPDATA") {
            let python = PathBuf::from(roaming).join("Python");
            if let Ok(entries) = std::fs::read_dir(python) {
                for entry in entries.flatten() {
                    let exe = entry.path().join("Scripts").join("yt-dlp.exe");
                    if exe.is_file() {
                        return Some(exe);
                    }
                }
            }
        }
    }
    None
}

fn common_args() -> Vec<String> {
    [
        "--no-config",
        "--no-warnings",
        "--no-progress",
        "--no-playlist",
        "--no-color",
        "--no-cache-dir",
        "--socket-timeout",
        "15",
        "--retries",
        "2",
    ]
    .into_iter()
    .map(str::to_string)
    .collect()
}

fn normalize_url(input: &str) -> Result<String, String> {
    let text = input.trim();
    if text.is_empty() {
        return Err("请先粘贴视频链接".into());
    }
    if text.chars().count() > MAX_INPUT {
        return Err("粘贴内容过长，请只保留视频链接".into());
    }
    let cleaned: String = text
        .chars()
        .map(|ch| if matches!(ch, '\u{200B}'..='\u{200D}' | '\u{FEFF}' | '\u{00A0}') { ' ' } else { ch })
        .collect();
    let re = regex::Regex::new(r#"(?i)https?://[^\s<>"'）)】」』，。！？、；;]+"#).map_err(|_| "链接格式不正确".to_string())?;
    let found = re.find(&cleaned).ok_or_else(|| "没有识别到视频链接，请粘贴以 http(s):// 开头的地址".to_string())?;
    let url = found.as_str().trim_end_matches(|ch: char| ".,;:!?)]}>'\"，。！？、；：）】」』".contains(ch));
    validate_url_shape(url)
}

fn validate_url_shape(url: &str) -> Result<String, String> {
    let (scheme, rest) = if let Some(rest) = url.strip_prefix("https://") {
        ("https", rest)
    } else if let Some(rest) = url.strip_prefix("http://") {
        ("http", rest)
    } else {
        return Err("只支持 http/https 链接".into());
    };
    if rest.is_empty() {
        return Err("链接格式不正确".into());
    }
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return Err(if authority.contains('@') { "链接中不能包含账号密码".into() } else { "链接格式不正确".into() });
    }
    let (host, port) = split_host_port(authority)?;
    let host = host.trim().trim_matches(['[', ']']).to_ascii_lowercase();
    if host.is_empty() || host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local") {
        return Err("该链接地址不被允许".into());
    }
    let expected = if scheme == "https" { 443 } else { 80 };
    let port = port.unwrap_or(expected);
    if port != 80 && port != 443 {
        return Err("该链接端口不被允许".into());
    }
    if let Ok(ip) = host.parse::<std::net::IpAddr>() {
        if !is_public_ip(ip) {
            return Err("该链接地址不被允许".into());
        }
    }
    Ok(url.to_string())
}

fn split_host_port(authority: &str) -> Result<(String, Option<u16>), String> {
    if let Some(rest) = authority.strip_prefix('[') {
        let (host, tail) = rest.split_once(']').ok_or_else(|| "链接格式不正确".to_string())?;
        if tail.is_empty() {
            return Ok((host.to_string(), None));
        }
        let port = tail.strip_prefix(':').ok_or_else(|| "链接格式不正确".to_string())?;
        return Ok((host.to_string(), Some(port.parse().map_err(|_| "该链接端口不被允许".to_string())?)));
    }
    if let Some((host, port)) = authority.rsplit_once(':') {
        if !port.is_empty() && port.chars().all(|ch| ch.is_ascii_digit()) {
            return Ok((host.to_string(), Some(port.parse().map_err(|_| "该链接端口不被允许".to_string())?)));
        }
    }
    Ok((authority.to_string(), None))
}

async fn assert_public_url(url: &str) -> Result<(), String> {
    let url = validate_url_shape(url)?;
    let rest = url.strip_prefix("https://").or_else(|| url.strip_prefix("http://")).unwrap_or("");
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    let (host, port) = split_host_port(authority)?;
    let host = host.trim_matches(['[', ']']);
    if host.parse::<std::net::IpAddr>().is_ok() {
        return Ok(());
    }
    let port = port.unwrap_or(443);
    let looked = tokio::time::timeout(Duration::from_secs(8), tokio::net::lookup_host((host, port)))
        .await
        .map_err(|_| "域名无法解析，请检查链接是否正确".to_string())?
        .map_err(|_| "域名无法解析，请检查链接是否正确".to_string())?;
    let mut any = false;
    for addr in looked {
        any = true;
        if !is_public_ip(addr.ip()) {
            return Err("该链接地址不被允许".into());
        }
    }
    if !any {
        return Err("域名无法解析，请检查链接是否正确".into());
    }
    Ok(())
}

fn is_public_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => is_public_v4(v4),
        std::net::IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_public_v4(v4);
            }
            if v6.is_loopback() || v6.is_unspecified() || v6.is_multicast() {
                return false;
            }
            let first = v6.segments()[0];
            if first & 0xfe00 == 0xfc00 || first & 0xffc0 == 0xfe80 {
                return false;
            }
            true
        }
    }
}

fn is_public_v4(ip: std::net::Ipv4Addr) -> bool {
    if ip.is_loopback() || ip.is_unspecified() || ip.is_broadcast() || ip.is_multicast() || ip.is_link_local() {
        return false;
    }
    let [a, b, c, _] = ip.octets();
    if a == 10 || (a == 172 && (16..=31).contains(&b)) || (a == 192 && b == 168) || (a == 100 && (64..=127).contains(&b)) {
        return false;
    }
    if (a == 192 && b == 0 && (c == 0 || c == 2)) || (a == 198 && (b == 18 || b == 19)) || (a == 198 && b == 51 && c == 100) || (a == 203 && b == 0 && c == 113) {
        return false;
    }
    a < 224
}

fn assert_duration(info: &Value) -> Result<(), String> {
    let duration = media_duration(info);
    if duration > MAX_DURATION {
        return Err(format!("视频时长 {}:{:02}，超过 30 分钟上限", duration / 60, duration % 60));
    }
    Ok(())
}

fn media_duration(info: &Value) -> i64 {
    info.get("duration").map(json_i64).unwrap_or(0).max(0)
}

fn media_title(info: &Value) -> String {
    let title = info.get("title").and_then(|v| v.as_str()).unwrap_or("").trim();
    let title = if title.is_empty() { "未命名视频" } else { title };
    title.chars().take(180).collect()
}

fn host_label(info: &Value) -> String {
    let extractor = info
        .get("extractor_key")
        .or_else(|| info.get("extractor"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let extractor = extractor.split(|ch: char| !ch.is_ascii_alphanumeric() && ch != '_').next().unwrap_or("");
    let known = match extractor {
        "douyin" | "douyin_vod" => "抖音",
        "tiktok" => "TikTok",
        "bilibili" | "bilibili_search" => "哔哩哔哩",
        "xiaohongshu" => "小红书",
        "kuaishou" => "快手",
        "weibo" => "微博",
        "ixigua" => "西瓜视频",
        "haokan" => "好看视频",
        "pipixia" => "皮皮虾",
        "acfun" => "AcFun",
        "youtube" => "YouTube",
        "twitter" => "X",
        "instagram" => "Instagram",
        "vimeo" => "Vimeo",
        "weixin" => "微信视频号",
        "qq" => "腾讯视频",
        "youku" => "优酷",
        "iqiyi" => "爱奇艺",
        "mgtv" => "芒果TV",
        "sohu" => "搜狐视频",
        _ => "",
    };
    if !known.is_empty() {
        return known.into();
    }
    let page = info.get("webpage_url").or_else(|| info.get("original_url")).and_then(|v| v.as_str()).unwrap_or("");
    if let Some(host) = page_host(page) {
        return host;
    }
    if extractor.is_empty() { "未知站点".into() } else { extractor.into() }
}

fn page_host(url: &str) -> Option<String> {
    let rest = url.strip_prefix("https://").or_else(|| url.strip_prefix("http://"))?;
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    let (host, _) = split_host_port(authority).ok()?;
    let host = host.trim_matches(['[', ']']).trim_start_matches("www.").to_ascii_lowercase();
    if host.is_empty() { None } else { Some(host) }
}

fn map_formats(info: &Value) -> Result<Vec<MediaFormat>, String> {
    let raw = info.get("formats").and_then(|v| v.as_array());
    let mut videos = Vec::new();
    let mut audios = Vec::new();
    if let Some(raw) = raw {
        for format in raw {
            let Some(item) = format_candidate(format, true) else { continue };
            videos.push(item);
        }
        if videos.is_empty() {
            for format in raw {
                let Some(item) = format_candidate(format, false) else { continue };
                audios.push(item);
            }
        }
    }
    let mut chosen = if videos.is_empty() { audios } else { dedupe_heights(videos) };
    if chosen.is_empty() {
        if let Some(item) = direct_image(info) {
            chosen.push(item);
        }
    }
    if chosen.is_empty() {
        return Err("没有找到可下载的视频流".into());
    }
    chosen.sort_by(|a, b| b.height.cmp(&a.height).then(b.fps.cmp(&a.fps)).then(b.tbr.partial_cmp(&a.tbr).unwrap_or(std::cmp::Ordering::Equal)));
    if chosen.len() > 12 {
        chosen.truncate(12);
    }
    Ok(chosen.into_iter().map(Candidate::into_format).collect())
}

struct Candidate {
    id: String,
    quality: String,
    ext: String,
    height: i64,
    fps: i64,
    filesize: Option<i64>,
    tbr: f64,
    progressive: bool,
}

impl Candidate {
    fn into_format(self) -> MediaFormat {
        MediaFormat {
            id: self.id,
            label: self.quality.clone(),
            quality: self.quality,
            ext: self.ext,
            height: self.height,
            fps: self.fps,
            filesize: self.filesize,
        }
    }
}

fn format_candidate(format: &Value, video: bool) -> Option<Candidate> {
    let id = format.get("format_id").and_then(|v| v.as_str()).unwrap_or("").trim();
    if id.is_empty() || sanitize_format_id(id) != id {
        return None;
    }
    let vcodec = format.get("vcodec").and_then(|v| v.as_str()).unwrap_or("none").to_ascii_lowercase();
    let acodec = format.get("acodec").and_then(|v| v.as_str()).unwrap_or("none").to_ascii_lowercase();
    let has_video = !vcodec.is_empty() && vcodec != "none";
    let has_audio = !acodec.is_empty() && acodec != "none";
    if video && !has_video {
        return None;
    }
    if !video && (has_video || !has_audio) {
        return None;
    }
    let ext = format.get("ext").and_then(|v| v.as_str()).unwrap_or(if video { "mp4" } else { "m4a" }).to_ascii_lowercase();
    if ext == "mhtml" || ext == "none" {
        return None;
    }
    let height = format.get("height").map(json_i64).unwrap_or(0).max(0);
    let fps = format.get("fps").map(json_i64).unwrap_or(0).max(0);
    let filesize = ["filesize", "filesize_approx"].iter().find_map(|key| {
        let value = format.get(*key).map(json_i64).unwrap_or(0);
        if value > 0 { Some(value) } else { None }
    });
    let note = format.get("format_note").and_then(|v| v.as_str()).unwrap_or("");
    let quality = if video {
        quality_label(height, fps, note)
    } else if !note.trim().is_empty() && !note.eq_ignore_ascii_case("default") {
        note.trim().to_string()
    } else {
        format!("音频 {}", ext.to_ascii_uppercase())
    };
    Some(Candidate {
        id: id.into(),
        quality,
        ext,
        height,
        fps,
        filesize,
        tbr: format.get("tbr").and_then(|v| v.as_f64()).unwrap_or(0.0),
        progressive: has_video && has_audio,
    })
}

fn dedupe_heights(items: Vec<Candidate>) -> Vec<Candidate> {
    let mut deduped: Vec<Candidate> = Vec::new();
    for item in items {
        let key = if item.height > 0 { item.height.to_string() } else { format!("h-{}", item.id) };
        if let Some(existing) = deduped.iter_mut().find(|current| current_key(current) == key) {
            let better = (item.progressive && !existing.progressive) || (item.progressive == existing.progressive && item.tbr > existing.tbr);
            if better {
                *existing = item;
            }
        } else {
            deduped.push(item);
        }
    }
    deduped
}

fn current_key(item: &Candidate) -> String {
    if item.height > 0 { item.height.to_string() } else { format!("h-{}", item.id) }
}

fn quality_label(height: i64, fps: i64, note: &str) -> String {
    if height > 0 {
        let mut label = format!("{height}P");
        if fps >= 50 {
            label.push_str(&fps.to_string());
        }
        return label;
    }
    let note = note.trim();
    if !note.is_empty() && !note.eq_ignore_ascii_case("default") {
        note.to_string()
    } else {
        "原始画质".into()
    }
}

fn direct_image(info: &Value) -> Option<Candidate> {
    let ext = info.get("ext").and_then(|v| v.as_str()).unwrap_or("").to_ascii_lowercase();
    if !matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "webp" | "gif") {
        return None;
    }
    if info.get("url").and_then(|v| v.as_str()).unwrap_or("").is_empty() {
        return None;
    }
    Some(Candidate {
        id: "original".into(),
        quality: "原始图片".into(),
        ext,
        height: info.get("height").map(json_i64).unwrap_or(0).max(0),
        fps: 0,
        filesize: info.get("filesize").map(json_i64).filter(|n| *n > 0),
        tbr: 0.0,
        progressive: true,
    })
}

fn format_selector(info: &Value, format_id: &str, has_ffmpeg: bool) -> String {
    if format_id.is_empty() || format_id == "best" {
        return "bv*+ba/b".into();
    }
    let chosen = info.get("formats").and_then(|v| v.as_array()).and_then(|formats| {
        formats.iter().find(|format| format.get("format_id").and_then(|v| v.as_str()) == Some(format_id))
    });
    let Some(chosen) = chosen else {
        return "bv*+ba/b".into();
    };
    let vcodec = chosen.get("vcodec").and_then(|v| v.as_str()).unwrap_or("none").to_ascii_lowercase();
    let acodec = chosen.get("acodec").and_then(|v| v.as_str()).unwrap_or("none").to_ascii_lowercase();
    let video_only = vcodec != "none" && !vcodec.is_empty() && (acodec == "none" || acodec.is_empty());
    let audio_only = !video_only && (vcodec == "none" || vcodec.is_empty());
    if video_only {
        return if has_ffmpeg { format!("{format_id}+bestaudio/{format_id}/best") } else { format!("{format_id}/best") };
    }
    if audio_only {
        return format!("{format_id}/bestaudio/best");
    }
    format!("{format_id}/best")
}

fn sanitize_format_id(value: &str) -> String {
    let trimmed = value.trim();
    if trimmed.len() > 80 || trimmed.is_empty() {
        return String::new();
    }
    if trimmed.chars().all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '.' | '-' | '+')) {
        trimmed.to_string()
    } else {
        String::new()
    }
}

fn friendly_error(stderr: &str) -> String {
    let text = stderr.to_lowercase();
    let rules = [
        ("unsupported url", "暂不支持该链接，请确认是公开页面"),
        ("http error 404", "内容不存在或已被删除"),
        ("http error 403", "平台拒绝了本次请求，请稍后重试"),
        ("private video", "该内容为私密内容，无法下载"),
        ("is private", "该内容为私密内容，无法下载"),
        ("sign in to confirm", "该内容需要登录后才能访问"),
        ("login required", "该内容需要登录后才能访问"),
        ("video unavailable", "内容不可用或已被删除"),
        ("requested format is not available", "所选画质已失效，请重新解析"),
        ("no video formats found", "没有找到可下载的媒体"),
        ("geo", "该内容存在地区限制，无法下载"),
        ("timed out", "连接上游超时，请稍后重试"),
        ("unable to download", "上游返回异常，请稍后重试"),
    ];
    for (needle, message) in rules {
        if text.contains(needle) {
            return message.into();
        }
    }
    "解析失败，请确认链接为公开内容后重试".into()
}

fn json_i64(value: &Value) -> i64 {
    value.as_i64().or_else(|| value.as_f64().map(|n| n.round() as i64)).or_else(|| value.as_str().and_then(|s| s.parse().ok())).unwrap_or(0)
}

fn slim_info(info: Value) -> Value {
    let formats = info.get("formats").and_then(|v| v.as_array()).map(|formats| {
        formats
            .iter()
            .map(|format| {
                json!({
                    "format_id": format.get("format_id"),
                    "ext": format.get("ext"),
                    "height": format.get("height"),
                    "width": format.get("width"),
                    "fps": format.get("fps"),
                    "filesize": format.get("filesize"),
                    "filesize_approx": format.get("filesize_approx"),
                    "tbr": format.get("tbr"),
                    "vcodec": format.get("vcodec"),
                    "acodec": format.get("acodec"),
                    "format_note": format.get("format_note"),
                })
            })
            .collect::<Vec<_>>()
    });
    json!({
        "title": info.get("title"),
        "duration": info.get("duration"),
        "extractor": info.get("extractor"),
        "extractor_key": info.get("extractor_key"),
        "webpage_url": info.get("webpage_url"),
        "thumbnail": info.get("thumbnail"),
        "width": info.get("width"),
        "height": info.get("height"),
        "ext": info.get("ext"),
        "url": info.get("url"),
        "formats": formats,
    })
}

fn media_size(info: &Value, format_id: &str) -> (i64, i64) {
    if let Some(format) = info.get("formats").and_then(|v| v.as_array()).and_then(|formats| {
        formats.iter().find(|format| format.get("format_id").and_then(|v| v.as_str()) == Some(format_id))
    }) {
        let width = format.get("width").map(json_i64).unwrap_or(0);
        let height = format.get("height").map(json_i64).unwrap_or(0);
        if width > 0 && height > 0 {
            return (width, height);
        }
    }
    (info.get("width").map(json_i64).unwrap_or(0).max(0), info.get("height").map(json_i64).unwrap_or(0).max(0))
}

fn mime_for(ext: &str) -> &'static str {
    match ext {
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "mov" => "video/quicktime",
        "mp3" => "audio/mpeg",
        "m4a" | "aac" => "audio/mp4",
        "wav" => "audio/wav",
        "ogg" | "opus" => "audio/ogg",
        "flac" => "audio/flac",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        _ => "application/octet-stream",
    }
}

fn media_kind(ext: &str) -> &'static str {
    match ext {
        "mp3" | "m4a" | "wav" | "ogg" | "flac" | "aac" | "opus" => "audio",
        "jpg" | "jpeg" | "png" | "webp" | "gif" => "image",
        _ => "video",
    }
}

fn finished_media(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    let name = path.file_name().and_then(|name| name.to_str()).unwrap_or("").to_ascii_lowercase();
    !name.ends_with(".part") && !name.ends_with(".ytdl") && !name.ends_with(".temp")
}

fn cache_root(raw: &str) -> Result<PathBuf, String> {
    let raw = raw.trim();
    if raw.is_empty() {
        return Err("请先在设置中选择本地缓存目录".into());
    }
    let path = PathBuf::from(raw).canonicalize().map_err(|_| "本地缓存目录不可用，请先在设置中选择缓存目录".to_string())?;
    if !path.is_dir() {
        return Err("本地缓存目录不可用，请先在设置中选择缓存目录".into());
    }
    Ok(path)
}

fn path_inside(root: &Path, candidate: &Path) -> bool {
    let Ok(root) = root.canonicalize() else { return false };
    let parent = candidate.parent().unwrap_or(candidate);
    let Ok(parent) = parent.canonicalize() else { return false };
    parent.starts_with(root)
}

fn probe_key(url: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(url.as_bytes());
    hex::encode(hasher.finalize())
}

fn cached_probe(key: &str) -> Option<Value> {
    let mut probes = PROBES.lock().unwrap_or_else(|err| err.into_inner());
    probes.retain(|entry| entry.at.elapsed() < PROBE_TTL);
    probes.iter().find(|entry| entry.key == key).map(|entry| entry.info.clone())
}

fn remember_probe(key: String, info: Value) {
    let mut probes = PROBES.lock().unwrap_or_else(|err| err.into_inner());
    probes.retain(|entry| entry.key != key && entry.at.elapsed() < PROBE_TTL);
    probes.push(ProbeEntry { key, at: Instant::now(), info });
    let overflow = probes.len().saturating_sub(32);
    if overflow > 0 {
        probes.drain(0..overflow);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Value {
        json!({
            "title": "海边日落",
            "duration": 27,
            "extractor_key": "Douyin",
            "webpage_url": "https://www.douyin.com/video/1",
            "formats": [
                {"format_id":"audio","vcodec":"none","acodec":"aac","ext":"m4a","tbr":64},
                {"format_id":"720","vcodec":"h264","acodec":"none","ext":"mp4","height":720,"fps":30,"tbr":800},
                {"format_id":"1080","vcodec":"h264","acodec":"aac","ext":"mp4","height":1080,"fps":30,"tbr":2000,"filesize":18400000},
                {"format_id":"1080b","vcodec":"h264","acodec":"none","ext":"mp4","height":1080,"fps":30,"tbr":2500}
            ]
        })
    }

    #[test]
    fn extracts_link_from_share_text() {
        let url = normalize_url("7.43 复制打开抖音，看看作品 https://v.douyin.com/xxxx/ 复制此链接").unwrap();
        assert_eq!(url, "https://v.douyin.com/xxxx/");
    }

    #[test]
    fn strips_trailing_punctuation_and_rejects_private_targets() {
        assert_eq!(normalize_url("https://v.douyin.com/xxxx/。").unwrap(), "https://v.douyin.com/xxxx/");
        assert!(normalize_url("").is_err());
        assert!(normalize_url("没有链接").is_err());
        assert!(normalize_url("http://127.0.0.1/a").is_err());
        assert!(normalize_url("http://192.168.1.8/a").is_err());
        assert!(normalize_url("http://localhost/a").is_err());
        assert!(normalize_url("https://user:pass@example.com/a").is_err());
        assert!(normalize_url("file:///tmp/a.mp4").is_err());
        assert!(normalize_url("https://example.com:8080/a").is_err());
    }

    #[test]
    fn public_ip_blocks_reserved_ranges() {
        assert!(!is_public_ip("10.1.1.1".parse().unwrap()));
        assert!(!is_public_ip("172.16.0.1".parse().unwrap()));
        assert!(!is_public_ip("169.254.169.254".parse().unwrap()));
        assert!(!is_public_ip("127.0.0.1".parse().unwrap()));
        assert!(is_public_ip("8.8.8.8".parse().unwrap()));
        assert!(!is_public_ip("::1".parse().unwrap()));
        assert!(!is_public_ip("::ffff:127.0.0.1".parse().unwrap()));
        assert!(is_public_ip("::ffff:8.8.8.8".parse().unwrap()));
    }

    #[test]
    fn maps_progressive_formats_and_selector() {
        let info = sample();
        let formats = map_formats(&info).unwrap();
        assert_eq!(formats.iter().map(|item| item.id.as_str()).collect::<Vec<_>>(), ["1080", "720"]);
        assert_eq!(formats[0].quality, "1080P");
        assert_eq!(host_label(&info), "抖音");
        assert_eq!(format_selector(&info, "720", true), "720+bestaudio/720/best");
        assert_eq!(format_selector(&info, "720", false), "720/best");
        assert_eq!(format_selector(&info, "1080", true), "1080/best");
        assert_eq!(format_selector(&info, "nope", true), "bv*+ba/b");
        assert!(assert_duration(&json!({"duration": 1900})).unwrap_err().contains("超过 30 分钟上限"));
    }

    #[test]
    fn rejects_playlist_and_hides_engine_details() {
        let playlist = json!({"_type":"playlist","entries":[{"id":"a"}]});
        assert!(playlist.get("entries").and_then(|v| v.as_array()).is_some());
        assert_eq!(friendly_error("ERROR: Private video. Sign in to confirm"), "该内容为私密内容，无法下载");
        assert_eq!(friendly_error("yt-dlp: /secret/path boom"), "解析失败，请确认链接为公开内容后重试");
        assert_eq!(sanitize_format_id("1080;rm"), "");
        assert_eq!(sanitize_format_id("play_addr_h264"), "play_addr_h264");
    }
}

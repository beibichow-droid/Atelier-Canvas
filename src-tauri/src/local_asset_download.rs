//! API HTTPS 结果：Rust 流式下载并直写本地缓存目录（不经 JS Blob / IndexedDB）。
//!
//! - 分块读取响应体并逐块写盘，避免 `response.bytes()` 整包入内存
//! - 先写 `*.part`，flush 后原子重命名
//! - 目标路径必须落在已 canonicalize 的缓存根目录内

use futures_util::StreamExt;
use image::GenericImageView;
use image::ImageReader;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};
use tokio::io::AsyncWriteExt;

/// 图片解码 / 缩放 / ffmpeg 抽帧的全局并发上限。
/// 前端批量请求缩略图时，tokio 阻塞线程池最多可起 512 个线程，会同时解码大量大图，
/// CPU 与内存一起冲高；按 CPU 核数限流，排队的请求不受影响，只是稍后执行。
fn media_work_permits() -> &'static tokio::sync::Semaphore {
    static PERMITS: std::sync::OnceLock<tokio::sync::Semaphore> = std::sync::OnceLock::new();
    PERMITS.get_or_init(|| {
        let n = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4);
        tokio::sync::Semaphore::new(n.clamp(2, 8))
    })
}

use crate::http_clients;

#[cfg(test)]
#[path = "local_asset_download_tests.rs"]
mod download_tests;

static ACTIVE_CACHE_ROOT: Mutex<Option<PathBuf>> = Mutex::new(None);

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadUrlToLocalAssetArgs {
    pub url: String,
    pub asset_id: String,
    /// 本地缓存根目录（用户选定）
    pub cache_root: String,
    /// 子目录覆盖：images / videos / audio / local / thumbnails / other
    #[serde(default)]
    pub subdir: Option<String>,
    #[serde(default)]
    pub mime_hint: Option<String>,
    #[serde(default)]
    pub file_name_hint: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadUrlToLocalAssetResult {
    pub asset_id: String,
    pub relative_path: String,
    pub absolute_path: String,
    pub mime_type: String,
    pub size: u64,
    pub file_name: String,
    pub remote_url: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterLocalCacheAssetScopeArgs {
    pub cache_root: String,
    #[serde(default)]
    pub previous_cache_root: Option<String>,
}

fn strip_verbatim_prefix(path: &Path) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{}", rest));
    }
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        return PathBuf::from(rest);
    }
    path.to_path_buf()
}

fn normalize_for_compare(path: &Path) -> PathBuf {
    strip_verbatim_prefix(path)
        .to_string_lossy()
        .replace('/', "\\")
        .trim_end_matches(['\\', '/'])
        .to_lowercase()
        .into()
}

fn path_is_within_root(root: &Path, candidate: &Path) -> bool {
    let root_n = normalize_for_compare(root);
    let cand_n = normalize_for_compare(candidate);
    let root_s = root_n.to_string_lossy();
    let cand_s = cand_n.to_string_lossy();
    cand_s == root_s || cand_s.starts_with(&format!("{}\\", root_s))
}

fn ensure_cache_root(cache_root: &str) -> Result<PathBuf, String> {
    let raw = PathBuf::from(cache_root.trim());
    if raw.as_os_str().is_empty() {
        return Err("cache_root 为空".into());
    }
    if !raw.exists() {
        fs::create_dir_all(&raw).map_err(|e| format!("创建缓存根目录失败: {e}"))?;
    }
    let canonical =
        fs::canonicalize(&raw).map_err(|e| format!("canonicalize 缓存根目录失败: {e}"))?;
    Ok(strip_verbatim_prefix(&canonical))
}

fn reject_path_escape(relative: &str) -> Result<(), String> {
    let p = Path::new(relative);
    if p.is_absolute() {
        return Err("相对路径不得为绝对路径".into());
    }
    for c in p.components() {
        match c {
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!("非法相对路径组件: {relative}"));
            }
            _ => {}
        }
    }
    Ok(())
}

fn hash_asset_id(asset_id: &str) -> String {
    let mut h: u32 = 2166136261;
    for b in asset_id.as_bytes() {
        h ^= u32::from(*b);
        h = h.wrapping_mul(16777619);
    }
    radix_fmt_base36(h)
}

fn radix_fmt_base36(mut n: u32) -> String {
    const DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    if n == 0 {
        return "0".into();
    }
    let mut out = Vec::new();
    while n > 0 {
        out.push(DIGITS[(n % 36) as usize]);
        n /= 36;
    }
    out.reverse();
    String::from_utf8(out).unwrap_or_else(|_| "0".into())
}

fn sanitize_id_fragment(s: &str) -> String {
    s.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

fn today_yyyymmdd() -> String {
    chrono::Local::now().format("%Y%m%d").to_string()
}

fn infer_mime(url: &str, content_type: Option<&str>, hint: Option<&str>) -> String {
    if let Some(h) = hint.map(str::trim).filter(|s| !s.is_empty()) {
        return h.to_string();
    }
    if let Some(ct) = content_type {
        let main = ct.split(';').next().unwrap_or(ct).trim();
        if !main.is_empty() && main != "application/octet-stream" && main != "binary/octet-stream" {
            return main.to_string();
        }
    }
    let lower = url.split('?').next().unwrap_or(url).to_lowercase();
    if lower.contains(".mp4") || lower.contains("/video") {
        return "video/mp4".into();
    }
    if lower.ends_with(".webm") {
        return "video/webm".into();
    }
    if lower.ends_with(".mov") {
        return "video/quicktime".into();
    }
    if lower.ends_with(".png") {
        return "image/png".into();
    }
    if lower.ends_with(".webp") {
        return "image/webp".into();
    }
    if lower.ends_with(".gif") {
        return "image/gif".into();
    }
    if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        return "image/jpeg".into();
    }
    if lower.ends_with(".mp3") {
        return "audio/mpeg".into();
    }
    if lower.ends_with(".wav") {
        return "audio/wav".into();
    }
    "application/octet-stream".into()
}

fn mime_to_subdir(mime: &str) -> &'static str {
    if mime.starts_with("image/") {
        "images"
    } else if mime.starts_with("video/") {
        "videos"
    } else if mime.starts_with("audio/") {
        "audio"
    } else {
        "other"
    }
}

fn mime_to_ext_owned(mime: &str) -> String {
    match mime {
        "image/jpeg" | "image/jpg" => return "jpg".into(),
        "image/png" => return "png".into(),
        "image/webp" => return "webp".into(),
        "image/gif" => return "gif".into(),
        "image/bmp" => return "bmp".into(),
        "video/mp4" => return "mp4".into(),
        "video/webm" => return "webm".into(),
        "video/quicktime" => return "mov".into(),
        "audio/mpeg" | "audio/mp3" => return "mp3".into(),
        "audio/wav" | "audio/x-wav" => return "wav".into(),
        _ => {}
    }
    if let Some(rest) = mime.split('/').nth(1) {
        let cleaned: String = rest
            .chars()
            .take(8)
            .filter(|c| c.is_ascii_alphanumeric())
            .collect();
        if !cleaned.is_empty() && cleaned != "octet" {
            return if cleaned == "jpeg" {
                "jpg".into()
            } else {
                cleaned
            };
        }
    }
    "bin".into()
}

/// 按文件头魔数识别常见图片 MIME（不依赖扩展名 / Content-Type）。
/// 多图 API 常带 `.png` 文件名 hint，但 CDN 实际返回 JPEG/WebP。
fn sniff_image_mime_from_bytes(buf: &[u8]) -> Option<&'static str> {
    if buf.len() >= 8 && &buf[0..8] == b"\x89PNG\r\n\x1a\n" {
        return Some("image/png");
    }
    if buf.len() >= 3 && buf[0] == 0xFF && buf[1] == 0xD8 && buf[2] == 0xFF {
        return Some("image/jpeg");
    }
    if buf.len() >= 12 && &buf[0..4] == b"RIFF" && &buf[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if buf.len() >= 6 && (&buf[0..6] == b"GIF87a" || &buf[0..6] == b"GIF89a") {
        return Some("image/gif");
    }
    // JPEG XL / HEIC 等暂不处理；BMP
    if buf.len() >= 2 && &buf[0..2] == b"BM" {
        return Some("image/bmp");
    }
    None
}

fn sniff_image_mime_from_path(path: &Path) -> Option<&'static str> {
    let mut f = fs::File::open(path).ok()?;
    let mut buf = [0u8; 16];
    let n = f.read(&mut buf).ok()?;
    sniff_image_mime_from_bytes(&buf[..n])
}

fn path_extension_lower(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

fn ext_matches_image_mime(ext: &str, mime: &str) -> bool {
    match mime {
        "image/jpeg" => ext == "jpg" || ext == "jpeg",
        "image/png" => ext == "png",
        "image/webp" => ext == "webp",
        "image/gif" => ext == "gif",
        "image/bmp" => ext == "bmp",
        _ => false,
    }
}

/// 落盘后按魔数校正扩展名与 mime，避免 `.png` 实为 JPEG 导致 Rust preview 解码失败。
fn reconcile_image_path_with_magic(
    cache_root: &Path,
    absolute_path: PathBuf,
    relative_path: String,
    file_name: String,
    mime_type: String,
) -> Result<(PathBuf, String, String, String), String> {
    let Some(sniffed) = sniff_image_mime_from_path(&absolute_path) else {
        // 非图片（视频/音频等）或读失败：原样返回，不影响主流程
        return Ok((absolute_path, relative_path, file_name, mime_type));
    };
    let correct_ext = mime_to_ext_owned(sniffed);
    let current_ext = path_extension_lower(&absolute_path);
    let mime_out = sniffed.to_string();
    if ext_matches_image_mime(&current_ext, sniffed) {
        // 扩展名正确：仅用嗅探结果修正 mime（Content-Type 可能是 octet-stream）
        return Ok((absolute_path, relative_path, file_name, mime_out));
    }

    let new_abs = absolute_path.with_extension(&correct_ext);
    if !path_is_within_root(cache_root, &new_abs) {
        return Err("拒绝校正到缓存目录以外的图片路径".into());
    }
    if new_abs != absolute_path {
        if new_abs.exists() {
            let _ = fs::remove_file(&new_abs);
        }
        fs::rename(&absolute_path, &new_abs).map_err(|e| format!("校正图片扩展名失败: {e}"))?;
    }
    let new_file_name = new_abs
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&file_name)
        .to_string();
    let new_relative = if let Some(parent) = Path::new(&relative_path).parent() {
        let parent_s = parent.to_string_lossy().replace('\\', "/");
        if parent_s.is_empty() || parent_s == "." {
            new_file_name.clone()
        } else {
            format!("{parent_s}/{new_file_name}")
        }
    } else {
        new_file_name.clone()
    };
    log::info!(
        "[local_asset_download] corrected image ext {} -> {} (mime {})",
        current_ext,
        correct_ext,
        sniffed
    );
    Ok((new_abs, new_relative, new_file_name, mime_out))
}

/// 不按扩展名解码：多图回传常把 JPEG 落成 `.png`，`image::open` 会报 Invalid PNG signature。
fn open_image_guess_format(path: &Path) -> Result<image::DynamicImage, String> {
    ImageReader::open(path)
        .map_err(|e| format!("打开原图失败: {e}"))?
        .with_guessed_format()
        .map_err(|e| format!("探测图片格式失败: {e}"))?
        .decode()
        .map_err(|e| format!("打开原图失败: {e}"))
}

fn build_relative_path(
    asset_id: &str,
    mime: &str,
    subdir_override: Option<&str>,
    file_name_hint: Option<&str>,
) -> Result<(String, String), String> {
    let subdir = subdir_override
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| mime_to_subdir(mime));
    reject_path_escape(subdir)?;
    if subdir.contains('/') || subdir.contains('\\') {
        return Err(format!("subdir 不得包含路径分隔符: {subdir}"));
    }

    let ext = mime_to_ext_owned(mime);
    let file_name = if let Some(hint) = file_name_hint.map(str::trim).filter(|s| !s.is_empty()) {
        let base = Path::new(hint)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(hint);
        reject_path_escape(base)?;
        // 保留真实扩展名：sanitize 会把 `.` 变成 `_`，导致 video_xxx.mp4 → xxx_mp4
        let path_hint = Path::new(base);
        if let Some(stem) = path_hint.file_stem().and_then(|s| s.to_str()) {
            let hint_ext = path_hint
                .extension()
                .and_then(|s| s.to_str())
                .filter(|e| !e.is_empty())
                .unwrap_or(ext.as_str());
            format!(
                "{}.{}",
                sanitize_id_fragment(stem).replace("__", "_"),
                sanitize_id_fragment(hint_ext)
            )
        } else {
            format!("{}.{}", sanitize_id_fragment(base), ext)
        }
    } else {
        let id_hash = hash_asset_id(asset_id);
        let short = if asset_id.len() > 16 {
            format!(
                "{}_{}_{}",
                &asset_id[..8.min(asset_id.len())],
                &id_hash[..8.min(id_hash.len())],
                &asset_id[asset_id.len().saturating_sub(8)..]
            )
        } else {
            format!("{}_{}", &asset_id[..asset_id.len().min(16)], id_hash)
        };
        format!(
            "{}_{}.{}",
            today_yyyymmdd(),
            sanitize_id_fragment(&short),
            ext
        )
    };

    let relative = format!("{}/{}", subdir, file_name).replace('\\', "/");
    reject_path_escape(&relative)?;
    Ok((relative, file_name))
}

fn atomic_replace(part: &Path, target: &Path) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建子目录失败: {e}"))?;
    }
    // 并发写同一 preview：另一任务已落盘且有效时直接成功，避免 os error 2
    if target.is_file() {
        let target_len = fs::metadata(target).map(|m| m.len()).unwrap_or(0);
        if target_len > 0 {
            let _ = fs::remove_file(part);
            return Ok(());
        }
        let _ = fs::remove_file(target);
    }
    if !part.is_file() {
        // part 被并发删掉，但目标已有有效文件
        if target.is_file() && fs::metadata(target).map(|m| m.len()).unwrap_or(0) > 0 {
            return Ok(());
        }
        return Err("原子替换失败：临时文件不存在".into());
    }
    match fs::rename(part, target) {
        Ok(()) => Ok(()),
        Err(first) => {
            // Windows 跨卷/占用时降级：复制后删 part
            match fs::copy(part, target) {
                Ok(_) => {
                    let _ = fs::remove_file(part);
                    Ok(())
                }
                Err(second) => {
                    // 竞态：复制时目标已被别的任务写好
                    if target.is_file() && fs::metadata(target).map(|m| m.len()).unwrap_or(0) > 0 {
                        let _ = fs::remove_file(part);
                        return Ok(());
                    }
                    Err(format!("原子重命名失败: {first}; 复制失败: {second}"))
                }
            }
        }
    }
}

fn is_transient_download_error(msg: &str) -> bool {
    let m = msg.to_ascii_lowercase();
    m.contains("timed out")
        || m.contains("timeout")
        || m.contains("connection reset")
        || m.contains("broken pipe")
        || m.contains("unexpected eof")
        || m.contains("connection closed")
        || m.contains("error sending request")
        || m.contains("读取响应分块失败")
}

pub(crate) fn is_loopback_download_url(url: &str) -> bool {
    let Ok(parsed) = reqwest::Url::parse(url) else {
        return false;
    };
    matches!(
        parsed.host_str().unwrap_or("").to_ascii_lowercase().as_str(),
        "localhost" | "127.0.0.1" | "::1"
    )
}

/// 即梦 CLI 已把成片写到本机 `/output/`。只接受 127.0.0.1:9531 上的单层文件名。
pub(crate) fn jimeng_cli_output_filename(url: &str) -> Option<String> {
    let parsed = reqwest::Url::parse(url).ok()?;
    if !is_loopback_download_url(url) || parsed.port() != Some(9531) {
        return None;
    }
    let name = parsed.path().strip_prefix("/output/")?;
    if name.is_empty()
        || name.contains('/')
        || name.contains('\\')
        || name.contains("..")
        || !name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
    {
        return None;
    }
    Some(name.to_string())
}

fn should_retry_gateway_direct(status: u16, proxy_in_use: bool, already_direct: bool) -> bool {
    matches!(status, 502 | 503 | 504) && proxy_in_use && !already_direct
}

fn content_type_for_filename(name: &str) -> Option<String> {
    match name
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => Some("image/png".into()),
        "jpg" | "jpeg" => Some("image/jpeg".into()),
        "webp" => Some("image/webp".into()),
        "gif" => Some("image/gif".into()),
        "mp4" => Some("video/mp4".into()),
        "webm" => Some("video/webm".into()),
        "mov" => Some("video/quicktime".into()),
        _ => None,
    }
}

/// 即梦 CLI 回传已经写在临时目录里时，直接读出字节。给仍走整包下载的调用方用。
pub(crate) async fn read_jimeng_cli_output_bytes(url: &str) -> Option<Vec<u8>> {
    let name = jimeng_cli_output_filename(url)?;
    let source = crate::jimeng_cli::output_dir().join(&name);
    if source.file_name().and_then(|s| s.to_str()) != Some(name.as_str()) {
        return None;
    }
    let bytes = tokio::fs::read(&source).await.ok()?;
    if bytes.is_empty() {
        return None;
    }
    log::info!(
        "[local_asset_download] 即梦 CLI 回传从磁盘读取 {} ({} bytes)",
        name,
        bytes.len()
    );
    Some(bytes)
}

/// 即梦回传文件已在临时目录时直接复制到缓存 `.part`，不再经 9531 和系统代理绕一圈。
async fn copy_jimeng_cli_output_to_part(
    url: &str,
    part_path: &Path,
) -> Result<Option<(u64, Option<String>)>, String> {
    let Some(name) = jimeng_cli_output_filename(url) else {
        return Ok(None);
    };
    let source = crate::jimeng_cli::output_dir().join(&name);
    if source.file_name().and_then(|s| s.to_str()) != Some(name.as_str()) {
        return Err("即梦回传文件名非法".into());
    }
    let exists = tokio::fs::metadata(&source)
        .await
        .ok()
        .filter(|meta| meta.is_file() && meta.len() > 0);
    if exists.is_none() {
        return Ok(None);
    }
    if let Some(parent) = part_path.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("创建目录失败: {e}"))?;
    }
    let mut src = tokio::fs::File::open(&source)
        .await
        .map_err(|e| format!("读取即梦回传文件失败: {e}"))?;
    let mut dst = tokio::fs::File::create(part_path)
        .await
        .map_err(|e| format!("创建临时文件失败: {e}"))?;
    let copied = tokio::io::copy(&mut src, &mut dst).await.map_err(|e| {
        let _ = std::fs::remove_file(part_path);
        format!("复制即梦回传文件失败: {e}")
    })?;
    dst.flush().await.map_err(|e| format!("flush 失败: {e}"))?;
    if copied == 0 {
        let _ = tokio::fs::remove_file(part_path).await;
        return Err("即梦回传文件为空".into());
    }
    log::info!(
        "[local_asset_download] 即梦 CLI 回传已在本地，直接复制 {} ({} bytes)",
        name,
        copied
    );
    Ok(Some((copied, content_type_for_filename(&name))))
}

fn build_metaso_download_client(
    accept_invalid_certs: bool,
    timeout_secs: u64,
    direct: bool,
    ipv4_hint: Option<&(String, std::net::SocketAddr)>,
) -> Result<http_clients::HttpClient, String> {
    let mut builder = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(20))
        .timeout(std::time::Duration::from_secs(timeout_secs.max(60)))
        .use_native_tls()
        .http1_only();
    if accept_invalid_certs {
        builder = builder.danger_accept_invalid_certs(true);
    }
    if direct {
        builder = builder.no_proxy();
    }
    if let Some((host, addr)) = ipv4_hint {
        builder = builder.resolve(host, *addr);
    }
    http_clients::HttpClient::build(builder)
        .map_err(|e| format!("请求失败: {e}"))
}

async fn send_download_get(
    client: &http_clients::HttpClient,
    url: &str,
    timeout_secs: u64,
    with_referer: bool,
) -> Result<reqwest::Response, String> {
    let mut request = client
        .get(url)
        .timeout(std::time::Duration::from_secs(timeout_secs.max(60)))
        .header(
            reqwest::header::USER_AGENT,
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        );
    if with_referer {
        if let Ok(parsed) = reqwest::Url::parse(url) {
            request = request.header(
                reqwest::header::REFERER,
                format!("{}/", parsed.origin().ascii_serialization()),
            );
        }
    }
    request
        .send()
        .await
        .map_err(|e| format!("请求失败: {e}"))
}

/// 流式下载到 `.part`。`timeout_secs` 为整次请求（含读 body）上限。
async fn stream_download_to_part(
    url: &str,
    part_path: &Path,
    accept_invalid_certs: bool,
    timeout_secs: u64,
    with_referer: bool,
) -> Result<(u64, Option<String>), String> {
    // 回环地址（即梦 127.0.0.1:9531）必须直连，全局代理会把本机回传打成 502。
    // 秘塔 / Soon 成片：HTTP/1.1 + IPv4。开了本机代理先直连，直连失败再走代理。
    let loopback = is_loopback_download_url(url);
    let metaso = http_clients::host_is_metaso(url);
    let soon = http_clients::host_is_soonstudio(url);
    let relay = metaso || soon;
    let ipv4_hint = if relay {
        http_clients::soonstudio_ipv4_hint(url).await
    } else {
        None
    };
    let proxy_on = crate::localhost_system_proxy_in_use();
    let direct_first = loopback || (relay && proxy_on);
    let owned_client;
    let client: &http_clients::HttpClient = if loopback || relay {
        owned_client = build_metaso_download_client(
            accept_invalid_certs,
            timeout_secs,
            direct_first,
            ipv4_hint.as_ref(),
        )?;
        &owned_client
    } else if accept_invalid_certs {
        http_clients::shared_insecure()
    } else {
        http_clients::shared()
    };

    let mut response = send_download_get(client, url, timeout_secs, with_referer).await;
    if direct_first && !loopback {
        if let Err(ref err) = response {
            if is_transient_download_error(err) {
                log::warn!("[local_asset_download] 直连失败，改走系统代理: {}", err);
                let proxy_client = build_metaso_download_client(
                    accept_invalid_certs,
                    timeout_secs,
                    false,
                    ipv4_hint.as_ref(),
                )?;
                response = send_download_get(&proxy_client, url, timeout_secs, with_referer).await;
            }
        }
    }
    let mut response = response?;

    let mut status = response.status();
    if should_retry_gateway_direct(status.as_u16(), proxy_on, direct_first) {
        log::warn!(
            "[local_asset_download] 系统代理返回 HTTP {}，改为直连重试",
            status
        );
        drop(response);
        let direct_client = build_metaso_download_client(
            accept_invalid_certs,
            timeout_secs,
            true,
            ipv4_hint.as_ref(),
        )?;
        response = send_download_get(&direct_client, url, timeout_secs, with_referer).await?;
        status = response.status();
    }
    // This is a full-file download; an unsolicited range must never become a finished asset.
    if status == reqwest::StatusCode::PARTIAL_CONTENT {
        return Err("下载返回不完整的分段文件，请重试".into());
    }
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(format!(
            "HTTP {}: {}",
            status,
            body.chars().take(200).collect::<String>()
        ));
    }

    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    if let Some(parent) = part_path.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("创建目录失败: {e}"))?;
    }

    let mut file = tokio::fs::File::create(part_path)
        .await
        .map_err(|e| format!("创建临时文件失败: {e}"))?;

    let mut stream = response.bytes_stream();
    let mut size: u64 = 0;
    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|e| format!("读取响应分块失败: {e}"))?;
        file.write_all(&bytes)
            .await
            .map_err(|e| format!("写入临时文件失败: {e}"))?;
        size += bytes.len() as u64;
    }
    file.flush().await.map_err(|e| format!("flush 失败: {e}"))?;
    drop(file);

    if size == 0 {
        let _ = tokio::fs::remove_file(part_path).await;
        return Err("下载结果为空".into());
    }

    Ok((size, content_type))
}

/// 标准 TLS 重试 + 超时拉长；仍失败再试宽松 TLS。避免「仅换证书、同样 120s」对超时无效。
async fn stream_download_to_part_with_retries(
    url: &str,
    part_path: &Path,
    with_referer: bool,
) -> Result<(u64, Option<String>), String> {
    // 生成回图 CDN 偶发卡顿；4K/多图并发时 120s 易在读 body 中途超时
    const ATTEMPTS: &[(bool, u64)] = &[(false, 300), (false, 480), (true, 480)];
    let mut last_err = String::from("下载失败");
    let mut send_referer = with_referer;
    for (i, &(insecure, timeout_secs)) in ATTEMPTS.iter().enumerate() {
        if i > 0 {
            let _ = tokio::fs::remove_file(part_path).await;
            tokio::time::sleep(std::time::Duration::from_millis(400 * i as u64)).await;
        }
        match stream_download_to_part(url, part_path, insecure, timeout_secs, send_referer).await {
            Ok(v) => {
                if i > 0 {
                    log::info!(
                        "[local_asset_download] download ok on attempt {} (insecure={}, timeout={}s)",
                        i + 1,
                        insecure,
                        timeout_secs
                    );
                }
                return Ok(v);
            }
            Err(e) => {
                last_err = e;
                let transient = is_transient_download_error(&last_err);
                log::warn!(
                    "[local_asset_download] attempt {} failed (insecure={}, timeout={}s, transient={}): {}",
                    i + 1,
                    insecure,
                    timeout_secs,
                    transient,
                    last_err
                );
                // 4xx 等明确失败无需加长超时 / 换 TLS 空转
                if last_err.contains("HTTP 4") {
                    if send_referer && last_err.contains("HTTP 403") {
                        send_referer = false;
                    } else {
                        break;
                    }
                }
                if !transient && insecure {
                    break;
                }
            }
        }
    }
    let _ = tokio::fs::remove_file(part_path).await;
    Err(format!("下载失败: {last_err}"))
}

/// User downloads share the cache's bounded-memory transfer, then publish only the complete file.
pub(crate) async fn stream_download_to_path(url: &str, target: &Path) -> Result<u64, String> {
    let part = target.with_file_name(format!(
        ".{}.{}.part",
        target.file_name().unwrap_or_default().to_string_lossy(),
        uuid::Uuid::new_v4(),
    ));
    let result = async {
        let (size, content_type) = stream_download_to_part_with_retries(url, &part, true).await?;
        let mime = content_type.unwrap_or_default().to_ascii_lowercase();
        if mime.starts_with("text/html") || mime.starts_with("application/json") {
            return Err("下载返回了错误页面，未保存为媒体文件，请检查视频原地址".into());
        }
        let source = part.clone();
        let destination = target.to_path_buf();
        tauri::async_runtime::spawn_blocking(move || crate::atomic_replace_file(&source, &destination))
            .await.map_err(|e| format!("写入任务失败: {e}"))??;
        Ok(size)
    }.await;
    if result.is_err() {
        let _ = tokio::fs::remove_file(&part).await;
    }
    result
}

/// 将用户选定的缓存目录加入 asset protocol scope；切换目录时 forbid 旧根。
#[tauri::command]
pub fn register_local_cache_asset_scope(
    app: AppHandle,
    args: RegisterLocalCacheAssetScopeArgs,
) -> Result<String, String> {
    let root = ensure_cache_root(&args.cache_root)?;
    let scope = app.asset_protocol_scope();

    if let Some(prev) = args
        .previous_cache_root
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if let Ok(prev_root) = ensure_cache_root(prev) {
            if normalize_for_compare(&prev_root) != normalize_for_compare(&root) {
                let _ = scope.forbid_directory(&prev_root, true);
            }
        }
    }

    scope
        .allow_directory(&root, true)
        .map_err(|e| format!("允许 asset protocol 目录失败: {e}"))?;

    if let Ok(mut guard) = ACTIVE_CACHE_ROOT.lock() {
        *guard = Some(root.clone());
    }

    log::info!(
        "[local_asset_download] asset protocol scope allowed: {}",
        root.display()
    );
    Ok(root.to_string_lossy().into_owned())
}

/// 将已存在目录加入 asset protocol 可读范围（不改缓存根、不 forbid 旧目录）。
/// Local Skill 工作区可能在 Downloads 等缓存根之外，对话内预览图片需要这条。
#[tauri::command]
pub fn allow_asset_protocol_directory(app: AppHandle, path: String) -> Result<String, String> {
    let root = ensure_cache_root(&path)?;
    app.asset_protocol_scope()
        .allow_directory(&root, true)
        .map_err(|e| format!("允许 asset protocol 目录失败: {e}"))?;
    log::info!(
        "[local_asset_download] extra asset protocol dir allowed: {}",
        root.display()
    );
    Ok(root.to_string_lossy().into_owned())
}

/// HTTPS URL → 缓存目录流式落盘，仅返回元数据（不经 IPC 传二进制）。
#[tauri::command]
pub async fn download_url_to_local_asset(
    args: DownloadUrlToLocalAssetArgs,
) -> Result<DownloadUrlToLocalAssetResult, String> {
    let url = args.url.trim().to_string();
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("仅支持 http(s) URL 直写磁盘".into());
    }
    let asset_id = args.asset_id.trim().to_string();
    if asset_id.is_empty() {
        return Err("assetId 为空".into());
    }

    let cache_root = ensure_cache_root(&args.cache_root)?;

    // 先用 hint 推断路径；若 Content-Type 更准确，可在下载后仍沿用已选扩展名（避免半文件重命名复杂）
    let preliminary_mime = infer_mime(&url, None, args.mime_hint.as_deref());
    let (relative_path, file_name) = build_relative_path(
        &asset_id,
        &preliminary_mime,
        args.subdir.as_deref(),
        args.file_name_hint.as_deref(),
    )?;

    let absolute_path = {
        let mut p = cache_root.clone();
        for part in relative_path.split(['/', '\\']) {
            if !part.is_empty() {
                p.push(part);
            }
        }
        p
    };
    if !path_is_within_root(&cache_root, &absolute_path) {
        return Err("拒绝写入缓存目录以外的路径".into());
    }

    let part_path = {
        let mut p = absolute_path.as_os_str().to_owned();
        p.push(".part");
        PathBuf::from(p)
    };
    if !path_is_within_root(&cache_root, &part_path) {
        return Err("拒绝写入缓存目录以外的临时路径".into());
    }

    let (size, content_type) = match copy_jimeng_cli_output_to_part(&url, &part_path).await? {
        Some(copied) => copied,
        None => stream_download_to_part_with_retries(&url, &part_path, false).await?,
    };

    let mime_type = infer_mime(&url, content_type.as_deref(), args.mime_hint.as_deref());

    // 同步侧原子替换（小临界区）
    let abs_clone = absolute_path.clone();
    let part_clone = part_path.clone();
    tauri::async_runtime::spawn_blocking(move || atomic_replace(&part_clone, &abs_clone))
        .await
        .map_err(|e| format!("任务 join 失败: {e}"))??;

    // 再校验一次落点
    let final_abs = fs::canonicalize(&absolute_path)
        .map(|p| strip_verbatim_prefix(&p))
        .unwrap_or_else(|_| absolute_path.clone());
    if !path_is_within_root(&cache_root, &final_abs) {
        let _ = fs::remove_file(&final_abs);
        return Err("落盘路径校验失败：文件不在缓存根目录内".into());
    }

    // URL / fileNameHint 常写 `.png`，实际 CDN 可能是 JPEG/WebP：按魔数校正扩展名与 mime
    let (final_abs, relative_path, file_name, mime_type) = reconcile_image_path_with_magic(
        &cache_root,
        final_abs,
        relative_path,
        file_name,
        mime_type,
    )?;
    let final_abs = fs::canonicalize(&final_abs)
        .map(|p| strip_verbatim_prefix(&p))
        .unwrap_or(final_abs);
    if !path_is_within_root(&cache_root, &final_abs) {
        let _ = fs::remove_file(&final_abs);
        return Err("落盘路径校验失败：文件不在缓存根目录内".into());
    }

    // 可选：快速写一点元数据校验 size
    let meta_size = fs::metadata(&final_abs).map(|m| m.len()).unwrap_or(size);

    log::info!(
        "[local_asset_download] saved {} ({} bytes) -> {}",
        asset_id,
        meta_size,
        relative_path
    );

    Ok(DownloadUrlToLocalAssetResult {
        asset_id,
        relative_path,
        absolute_path: final_abs.to_string_lossy().into_owned(),
        mime_type,
        size: meta_size,
        file_name,
        remote_url: url,
    })
}

/// 供测试/诊断：当前已登记的缓存根
#[allow(dead_code)]
pub fn active_cache_root() -> Option<PathBuf> {
    ACTIVE_CACHE_ROOT.lock().ok().and_then(|g| g.clone())
}

#[cfg(test)]
pub(crate) fn replace_cache_root_for_test(root: Option<PathBuf>) -> Option<PathBuf> {
    std::mem::replace(&mut *ACTIVE_CACHE_ROOT.lock().unwrap(), root)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteDataUrlToLocalAssetArgs {
    /// 完整 `data:mime;base64,...` 或裸 base64
    pub data_url: String,
    pub asset_id: String,
    pub cache_root: String,
    #[serde(default)]
    pub subdir: Option<String>,
    #[serde(default)]
    pub mime_hint: Option<String>,
    #[serde(default)]
    pub file_name_hint: Option<String>,
}

fn parse_data_url_payload(raw: &str) -> Result<(String, Vec<u8>), String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("data URL / base64 为空".into());
    }

    let (mime, b64_part) = if trimmed.starts_with("data:") {
        let comma = trimmed
            .find(',')
            .ok_or_else(|| "非法 data URL：缺少逗号".to_string())?;
        let header = &trimmed[5..comma];
        let payload = &trimmed[comma + 1..];
        let mime = header
            .split(';')
            .next()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("application/octet-stream")
            .to_string();
        if !header.to_ascii_lowercase().contains("base64") {
            // 非 base64 data URL：按 percent-encoding 处理极少见，直接拒绝走旧链路
            return Err("仅支持 base64 data URL".into());
        }
        (mime, payload)
    } else {
        let mime = "application/octet-stream".to_string();
        (mime, trimmed)
    };

    // 官方 Gemini 等常见无空白整段 b64：直接解码，避免再 collect 一份等长 String（16MB+ 峰值翻倍）
    let bytes = if b64_part.bytes().any(|b| b.is_ascii_whitespace()) {
        let cleaned: String = b64_part.chars().filter(|c| !c.is_whitespace()).collect();
        base64::Engine::decode(&base64::engine::general_purpose::STANDARD, &cleaned)
            .or_else(|_| {
                base64::Engine::decode(&base64::engine::general_purpose::STANDARD_NO_PAD, &cleaned)
            })
            .map_err(|e| format!("base64 解码失败: {e}"))?
    } else {
        base64::Engine::decode(&base64::engine::general_purpose::STANDARD, b64_part)
            .or_else(|_| {
                base64::Engine::decode(&base64::engine::general_purpose::STANDARD_NO_PAD, b64_part)
            })
            .map_err(|e| format!("base64 解码失败: {e}"))?
    };
    if bytes.is_empty() {
        return Err("base64 解码结果为空".into());
    }
    Ok((mime, bytes))
}

/// Phase2：data URL / 裸 base64 → 缓存目录直写（不经 JS Blob / IndexedDB）
#[tauri::command]
pub async fn write_data_url_to_local_asset(
    args: WriteDataUrlToLocalAssetArgs,
) -> Result<DownloadUrlToLocalAssetResult, String> {
    let asset_id = args.asset_id.trim().to_string();
    if asset_id.is_empty() {
        return Err("assetId 为空".into());
    }
    let cache_root = ensure_cache_root(&args.cache_root)?;
    let data_url = args.data_url;
    let mime_hint = args.mime_hint.clone();
    let subdir = args.subdir.clone();
    let file_name_hint = args.file_name_hint.clone();

    let (parsed_mime, bytes) =
        tauri::async_runtime::spawn_blocking(move || parse_data_url_payload(&data_url))
            .await
            .map_err(|e| format!("任务 join 失败: {e}"))??;

    let mime_type = mime_hint
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(parsed_mime.as_str())
        .to_string();

    let (relative_path, file_name) = build_relative_path(
        &asset_id,
        &mime_type,
        subdir.as_deref(),
        file_name_hint.as_deref(),
    )?;

    let absolute_path = {
        let mut p = cache_root.clone();
        for part in relative_path.split(['/', '\\']) {
            if !part.is_empty() {
                p.push(part);
            }
        }
        p
    };
    if !path_is_within_root(&cache_root, &absolute_path) {
        return Err("拒绝写入缓存目录以外的路径".into());
    }

    let part_path = {
        let mut p = absolute_path.as_os_str().to_owned();
        p.push(".part");
        PathBuf::from(p)
    };
    if !path_is_within_root(&cache_root, &part_path) {
        return Err("拒绝写入缓存目录以外的临时路径".into());
    }

    if let Some(parent) = part_path.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("创建目录失败: {e}"))?;
    }

    {
        let mut file = tokio::fs::File::create(&part_path)
            .await
            .map_err(|e| format!("创建临时文件失败: {e}"))?;
        // 分块写入，避免一次巨大 write_all 峰值
        const CHUNK: usize = 256 * 1024;
        for chunk in bytes.chunks(CHUNK) {
            file.write_all(chunk)
                .await
                .map_err(|e| format!("写入临时文件失败: {e}"))?;
        }
        file.flush().await.map_err(|e| format!("flush 失败: {e}"))?;
    }

    let size = bytes.len() as u64;
    drop(bytes);

    let abs_clone = absolute_path.clone();
    let part_clone = part_path.clone();
    tauri::async_runtime::spawn_blocking(move || atomic_replace(&part_clone, &abs_clone))
        .await
        .map_err(|e| format!("任务 join 失败: {e}"))??;

    let final_abs = fs::canonicalize(&absolute_path)
        .map(|p| strip_verbatim_prefix(&p))
        .unwrap_or_else(|_| absolute_path.clone());
    if !path_is_within_root(&cache_root, &final_abs) {
        let _ = fs::remove_file(&final_abs);
        return Err("落盘路径校验失败：文件不在缓存根目录内".into());
    }

    // data URL / fileNameHint 常写 `.png`，实际可能是 JPEG/WebP：按魔数校正扩展名与 mime
    let (final_abs, relative_path, file_name, mime_type) = reconcile_image_path_with_magic(
        &cache_root,
        final_abs,
        relative_path,
        file_name,
        mime_type,
    )?;
    let final_abs = fs::canonicalize(&final_abs)
        .map(|p| strip_verbatim_prefix(&p))
        .unwrap_or(final_abs);
    if !path_is_within_root(&cache_root, &final_abs) {
        let _ = fs::remove_file(&final_abs);
        return Err("落盘路径校验失败：文件不在缓存根目录内".into());
    }

    let meta_size = fs::metadata(&final_abs).map(|m| m.len()).unwrap_or(size);
    log::info!(
        "[local_asset_download] data-url saved {} ({} bytes) -> {}",
        asset_id,
        meta_size,
        relative_path
    );

    Ok(DownloadUrlToLocalAssetResult {
        asset_id,
        relative_path,
        absolute_path: final_abs.to_string_lossy().into_owned(),
        mime_type,
        size: meta_size,
        file_name,
        remote_url: String::new(),
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteLocalAssetImagePreviewArgs {
    pub cache_root: String,
    /// 原图相对缓存根路径（manifest.fileName）
    pub source_relative_path: String,
    /// 预览资产 ID，通常为 `preview_{assetId}`
    pub preview_asset_id: String,
    #[serde(default = "default_preview_max_dim")]
    pub max_dim: u32,
}

fn default_preview_max_dim() -> u32 {
    512
}

/// Phase2：磁盘原图 → 缩略图直写 thumbnails/（Rust 解码缩放，不经 JS 读原图 Blob）
#[tauri::command]
pub async fn write_local_asset_image_preview(
    args: WriteLocalAssetImagePreviewArgs,
) -> Result<DownloadUrlToLocalAssetResult, String> {
    let preview_asset_id = args.preview_asset_id.trim().to_string();
    if preview_asset_id.is_empty() {
        return Err("previewAssetId 为空".into());
    }
    let source_rel = args.source_relative_path.trim().replace('\\', "/");
    reject_path_escape(&source_rel)?;
    if source_rel.is_empty() {
        return Err("sourceRelativePath 为空".into());
    }

    let cache_root = ensure_cache_root(&args.cache_root)?;
    // 允许到 2048：本地发参 API（Seedance 等）需要比列表 512 预览更大，仍远小于原图进 JS 解码
    let max_dim = args.max_dim.clamp(64, 2048);

    let source_abs = {
        let mut p = cache_root.clone();
        for part in source_rel.split('/') {
            if !part.is_empty() {
                p.push(part);
            }
        }
        p
    };
    if !path_is_within_root(&cache_root, &source_abs) {
        return Err("拒绝读取缓存目录以外的原图".into());
    }
    if !source_abs.is_file() {
        return Err(format!("原图不存在: {}", source_abs.display()));
    }

    let (relative_path, file_name) = build_relative_path(
        &preview_asset_id,
        "image/jpeg",
        Some("thumbnails"),
        Some(&format!("{preview_asset_id}.jpg")),
    )?;
    let absolute_path = {
        let mut p = cache_root.clone();
        for part in relative_path.split(['/', '\\']) {
            if !part.is_empty() {
                p.push(part);
            }
        }
        p
    };
    if !path_is_within_root(&cache_root, &absolute_path) {
        return Err("拒绝写入缓存目录以外的缩略图路径".into());
    }

    let part_path = {
        let mut p = absolute_path.as_os_str().to_owned();
        p.push(".part");
        PathBuf::from(p)
    };

    let source_for_worker = source_abs.clone();
    let part_for_worker = part_path.clone();
    let _media_permit = media_work_permits().acquire().await.map_err(|e| format!("媒体任务排队失败: {e}"))?;
    let size = tauri::async_runtime::spawn_blocking(move || {
        // 不按扩展名解码：多图回传常把 JPEG 落成 `.png`，image::open 会报 Invalid PNG signature
        let img = open_image_guess_format(&source_for_worker)?;
        let (w, h) = img.dimensions();
        if w == 0 || h == 0 {
            return Err("原图尺寸无效".into());
        }
        let long = w.max(h);
        let resized = if long > max_dim {
            img.resize(max_dim, max_dim, image::imageops::FilterType::Triangle)
        } else {
            img
        };
        if let Some(parent) = part_for_worker.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建缩略图目录失败: {e}"))?;
        }
        let mut out = fs::File::create(&part_for_worker)
            .map_err(|e| format!("创建缩略图临时文件失败: {e}"))?;
        resized
            .write_to(&mut out, image::ImageFormat::Jpeg)
            .map_err(|e| format!("写入 JPEG 缩略图失败: {e}"))?;
        out.sync_all()
            .map_err(|e| format!("sync 缩略图失败: {e}"))?;
        let meta_len = fs::metadata(&part_for_worker).map(|m| m.len()).unwrap_or(0);
        Ok::<u64, String>(meta_len)
    })
    .await
    .map_err(|e| format!("任务 join 失败: {e}"))??;

    let abs_clone = absolute_path.clone();
    let part_clone = part_path.clone();
    tauri::async_runtime::spawn_blocking(move || atomic_replace(&part_clone, &abs_clone))
        .await
        .map_err(|e| format!("任务 join 失败: {e}"))??;

    let final_abs = fs::canonicalize(&absolute_path)
        .map(|p| strip_verbatim_prefix(&p))
        .unwrap_or_else(|_| absolute_path.clone());
    if !path_is_within_root(&cache_root, &final_abs) {
        let _ = fs::remove_file(&final_abs);
        return Err("缩略图路径校验失败".into());
    }

    let meta_size = fs::metadata(&final_abs).map(|m| m.len()).unwrap_or(size);
    log::info!(
        "[local_asset_download] image preview saved {} ({} bytes) -> {}",
        preview_asset_id,
        meta_size,
        relative_path
    );

    Ok(DownloadUrlToLocalAssetResult {
        asset_id: preview_asset_id,
        relative_path,
        absolute_path: final_abs.to_string_lossy().into_owned(),
        mime_type: "image/jpeg".into(),
        size: meta_size,
        file_name,
        remote_url: String::new(),
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitLocalAssetImage2x2Args {
    pub cache_root: String,
    /// 四宫格复合图相对缓存根路径（manifest.fileName）
    pub source_relative_path: String,
    /// 四个分图 assetId（长度必须为 4）
    pub split_asset_ids: Vec<String>,
    #[serde(default = "default_preview_max_dim")]
    pub preview_max_dim: u32,
    /// true 时优先 C:\\ffmpeg / PATH 的 ffmpeg crop；默认 false 用 image crate
    #[serde(default)]
    pub prefer_ffmpeg: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitLocalAssetImage2x2Slot {
    pub asset_id: String,
    pub relative_path: String,
    pub absolute_path: String,
    pub mime_type: String,
    pub size: u64,
    pub file_name: String,
    pub preview_asset_id: String,
    pub preview_relative_path: String,
    pub preview_absolute_path: String,
    pub preview_size: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitLocalAssetImage2x2Result {
    pub slots: Vec<SplitLocalAssetImage2x2Slot>,
    /// "image" | "ffmpeg"
    pub engine: String,
}

fn resolve_cache_rel_abs(cache_root: &Path, relative: &str) -> Result<PathBuf, String> {
    let rel = relative.trim().replace('\\', "/");
    reject_path_escape(&rel)?;
    if rel.is_empty() {
        return Err("相对路径为空".into());
    }
    let mut abs = cache_root.to_path_buf();
    for part in rel.split('/') {
        if !part.is_empty() {
            abs.push(part);
        }
    }
    if !path_is_within_root(cache_root, &abs) {
        return Err(format!("拒绝访问缓存目录以外的路径: {rel}"));
    }
    Ok(abs)
}

fn write_jpeg_preview_from_dynamic(
    img: &image::DynamicImage,
    part_path: &Path,
    max_dim: u32,
) -> Result<u64, String> {
    let (w, h) = img.dimensions();
    if w == 0 || h == 0 {
        return Err("裁切图尺寸无效".into());
    }
    let long = w.max(h);
    let resized = if long > max_dim {
        img.resize(max_dim, max_dim, image::imageops::FilterType::Triangle)
    } else {
        img.clone()
    };
    if let Some(parent) = part_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建缩略图目录失败: {e}"))?;
    }
    let mut out =
        fs::File::create(part_path).map_err(|e| format!("创建缩略图临时文件失败: {e}"))?;
    resized
        .write_to(&mut out, image::ImageFormat::Jpeg)
        .map_err(|e| format!("写入 JPEG 缩略图失败: {e}"))?;
    out.sync_all()
        .map_err(|e| format!("sync 缩略图失败: {e}"))?;
    Ok(fs::metadata(part_path).map(|m| m.len()).unwrap_or(0))
}

fn split_2x2_with_image_crate(
    source_abs: &Path,
    slot_targets: &[(String, PathBuf, PathBuf)],
    preview_max_dim: u32,
) -> Result<Vec<(u64, u64)>, String> {
    let img = open_image_guess_format(source_abs)?;
    let (w, h) = img.dimensions();
    if w < 2 || h < 2 {
        return Err(format!("原图过小无法 2×2 切分: {w}x{h}"));
    }
    let half_w = w / 2;
    let half_h = h / 2;
    let origins = [(0u32, 0u32), (half_w, 0), (0, half_h), (half_w, half_h)];
    let mut sizes = Vec::with_capacity(4);
    for (i, ((ox, oy), (_id, split_abs, preview_abs))) in
        origins.iter().zip(slot_targets.iter()).enumerate()
    {
        let cropped = img.crop_imm(*ox, *oy, half_w, half_h);
        let split_part = {
            let mut p = split_abs.as_os_str().to_owned();
            p.push(".part");
            PathBuf::from(p)
        };
        if let Some(parent) = split_part.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建分图目录失败: {e}"))?;
        }
        {
            let mut out = fs::File::create(&split_part)
                .map_err(|e| format!("创建分图临时文件失败 [{i}]: {e}"))?;
            cropped
                .write_to(&mut out, image::ImageFormat::Png)
                .map_err(|e| format!("写入分图 PNG 失败 [{i}]: {e}"))?;
            out.sync_all()
                .map_err(|e| format!("sync 分图失败 [{i}]: {e}"))?;
        }
        atomic_replace(&split_part, split_abs)?;
        let split_size = fs::metadata(split_abs).map(|m| m.len()).unwrap_or(0);

        let preview_part = {
            let mut p = preview_abs.as_os_str().to_owned();
            p.push(".part");
            PathBuf::from(p)
        };
        let preview_size =
            write_jpeg_preview_from_dynamic(&cropped, &preview_part, preview_max_dim)?;
        atomic_replace(&preview_part, preview_abs)?;
        let preview_size = fs::metadata(preview_abs)
            .map(|m| m.len())
            .unwrap_or(preview_size);
        sizes.push((split_size, preview_size));
    }
    Ok(sizes)
}

fn split_2x2_with_ffmpeg(
    ffmpeg: &Path,
    source_abs: &Path,
    slot_targets: &[(String, PathBuf, PathBuf)],
    preview_max_dim: u32,
) -> Result<Vec<(u64, u64)>, String> {
    use std::process::Command;

    // 一次 filter_complex 写出 4 宫格，避免 WebView 解码。
    let tmp_dir = {
        let mut p = source_abs
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf();
        p.push(format!(
            ".mj_split_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        ));
        p
    };
    fs::create_dir_all(&tmp_dir).map_err(|e| format!("创建 ffmpeg 临时目录失败: {e}"))?;
    let cleanup = || {
        let _ = fs::remove_dir_all(&tmp_dir);
    };

    let outs: Vec<PathBuf> = (0..4)
        .map(|i| tmp_dir.join(format!("cell_{i}.png")))
        .collect();
    let status = {
        let mut cmd = Command::new(ffmpeg);
        cmd.args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
            .arg(source_abs)
            .args([
                "-filter_complex",
                "[0:v]crop=iw/2:ih/2:0:0[tl];[0:v]crop=iw/2:ih/2:iw/2:0[tr];[0:v]crop=iw/2:ih/2:0:ih/2[bl];[0:v]crop=iw/2:ih/2:iw/2:ih/2[br]",
            ])
            .arg("-map")
            .arg("[tl]")
            .arg(&outs[0])
            .arg("-map")
            .arg("[tr]")
            .arg(&outs[1])
            .arg("-map")
            .arg("[bl]")
            .arg(&outs[2])
            .arg("-map")
            .arg("[br]")
            .arg(&outs[3]);
        cmd.status().map_err(|e| {
            cleanup();
            format!("启动 ffmpeg 切图失败: {e}")
        })?
    };
    if !status.success() {
        cleanup();
        return Err("ffmpeg 2×2 切图失败".into());
    }

    let mut sizes = Vec::with_capacity(4);
    for (i, ((_id, split_abs, preview_abs), tmp_out)) in
        slot_targets.iter().zip(outs.iter()).enumerate()
    {
        if !tmp_out.is_file() || fs::metadata(tmp_out).map(|m| m.len()).unwrap_or(0) == 0 {
            cleanup();
            return Err(format!("ffmpeg 未产出有效分图 [{i}]"));
        }
        if let Some(parent) = split_abs.parent() {
            fs::create_dir_all(parent).map_err(|e| {
                cleanup();
                format!("创建分图目录失败: {e}")
            })?;
        }
        // 先落到 .part 再原子替换
        let split_part = {
            let mut p = split_abs.as_os_str().to_owned();
            p.push(".part");
            PathBuf::from(p)
        };
        fs::copy(tmp_out, &split_part).map_err(|e| {
            cleanup();
            format!("复制 ffmpeg 分图失败 [{i}]: {e}")
        })?;
        if let Err(e) = atomic_replace(&split_part, split_abs) {
            cleanup();
            return Err(e);
        }
        let split_size = fs::metadata(split_abs).map(|m| m.len()).unwrap_or(0);

        // preview：复用 image crate 缩放（ffmpeg 已切完，单格更小）
        let cell = open_image_guess_format(split_abs).map_err(|e| {
            cleanup();
            e
        })?;
        let preview_part = {
            let mut p = preview_abs.as_os_str().to_owned();
            p.push(".part");
            PathBuf::from(p)
        };
        let preview_size = write_jpeg_preview_from_dynamic(&cell, &preview_part, preview_max_dim)
            .map_err(|e| {
            cleanup();
            e
        })?;
        if let Err(e) = atomic_replace(&preview_part, preview_abs) {
            cleanup();
            return Err(e);
        }
        let preview_size = fs::metadata(preview_abs)
            .map(|m| m.len())
            .unwrap_or(preview_size);
        sizes.push((split_size, preview_size));
    }
    cleanup();
    Ok(sizes)
}

/// 本地缓存 MJ 四宫格：磁盘直切 2×2 + 写 preview，不经 WebView Canvas/Blob。
/// 默认 image crate；可选 preferFfmpeg 或解码失败时回退 C:\\ffmpeg。
#[tauri::command]
pub async fn split_local_asset_image_2x2(
    args: SplitLocalAssetImage2x2Args,
) -> Result<SplitLocalAssetImage2x2Result, String> {
    if args.split_asset_ids.len() != 4 {
        return Err(format!(
            "splitAssetIds 必须恰好 4 个，当前 {}",
            args.split_asset_ids.len()
        ));
    }
    let mut ids = Vec::with_capacity(4);
    for (i, raw) in args.split_asset_ids.iter().enumerate() {
        let id = raw.trim().to_string();
        if id.is_empty() {
            return Err(format!("splitAssetIds[{i}] 为空"));
        }
        ids.push(id);
    }

    let cache_root = ensure_cache_root(&args.cache_root)?;
    let source_rel = args.source_relative_path.trim().replace('\\', "/");
    let source_abs = resolve_cache_rel_abs(&cache_root, &source_rel)?;
    if !source_abs.is_file() {
        return Err(format!("复合图不存在: {}", source_abs.display()));
    }

    let preview_max_dim = args.preview_max_dim.clamp(64, 2048);

    // 预计算 4 个分图 + preview 目标路径
    let mut slot_paths: Vec<(String, String, PathBuf, String, PathBuf)> = Vec::with_capacity(4);
    for id in &ids {
        let (split_rel, _) =
            build_relative_path(id, "image/png", Some("images"), Some(&format!("{id}.png")))?;
        let split_abs = resolve_cache_rel_abs(&cache_root, &split_rel)?;
        let preview_id = format!("preview_{id}");
        let (preview_rel, _) = build_relative_path(
            &preview_id,
            "image/jpeg",
            Some("thumbnails"),
            Some(&format!("{preview_id}.jpg")),
        )?;
        let preview_abs = resolve_cache_rel_abs(&cache_root, &preview_rel)?;
        slot_paths.push((id.clone(), split_rel, split_abs, preview_rel, preview_abs));
    }

    let slot_targets: Vec<(String, PathBuf, PathBuf)> = slot_paths
        .iter()
        .map(|(id, _, split_abs, _, preview_abs)| {
            (id.clone(), split_abs.clone(), preview_abs.clone())
        })
        .collect();

    let source_for_worker = source_abs.clone();
    let prefer_ffmpeg = args.prefer_ffmpeg;
    let _media_permit = media_work_permits().acquire().await.map_err(|e| format!("媒体任务排队失败: {e}"))?;
    let (engine, sizes) = tauri::async_runtime::spawn_blocking(move || {
        let try_ffmpeg = || -> Result<Vec<(u64, u64)>, String> {
            let ffmpeg = find_ffmpeg_executable().ok_or_else(|| {
                "未找到 ffmpeg（请确认 C:\\ffmpeg\\ffmpeg.exe 或 PATH）".to_string()
            })?;
            split_2x2_with_ffmpeg(&ffmpeg, &source_for_worker, &slot_targets, preview_max_dim)
        };
        let try_image =
            || split_2x2_with_image_crate(&source_for_worker, &slot_targets, preview_max_dim);

        if prefer_ffmpeg {
            match try_ffmpeg() {
                Ok(sizes) => Ok(("ffmpeg".to_string(), sizes)),
                Err(ff_err) => {
                    log::warn!(
                        "[local_asset_download] ffmpeg 2×2 失败，回退 image crate: {ff_err}"
                    );
                    try_image().map(|sizes| ("image".to_string(), sizes))
                }
            }
        } else {
            match try_image() {
                Ok(sizes) => Ok(("image".to_string(), sizes)),
                Err(img_err) => {
                    log::warn!(
                        "[local_asset_download] image crate 2×2 失败，回退 ffmpeg: {img_err}"
                    );
                    try_ffmpeg().map(|sizes| ("ffmpeg".to_string(), sizes))
                }
            }
        }
    })
    .await
    .map_err(|e| format!("任务 join 失败: {e}"))??;

    let mut slots = Vec::with_capacity(4);
    for (i, (id, split_rel, split_abs, preview_rel, preview_abs)) in
        slot_paths.into_iter().enumerate()
    {
        let (split_size, preview_size) = sizes[i];
        let final_split = fs::canonicalize(&split_abs)
            .map(|p| strip_verbatim_prefix(&p))
            .unwrap_or(split_abs);
        let final_preview = fs::canonicalize(&preview_abs)
            .map(|p| strip_verbatim_prefix(&p))
            .unwrap_or(preview_abs);
        if !path_is_within_root(&cache_root, &final_split)
            || !path_is_within_root(&cache_root, &final_preview)
        {
            return Err("分图路径校验失败".into());
        }
        let file_name = Path::new(&split_rel)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();
        slots.push(SplitLocalAssetImage2x2Slot {
            asset_id: id.clone(),
            relative_path: split_rel,
            absolute_path: final_split.to_string_lossy().into_owned(),
            mime_type: "image/png".into(),
            size: fs::metadata(&final_split)
                .map(|m| m.len())
                .unwrap_or(split_size),
            file_name,
            preview_asset_id: format!("preview_{id}"),
            preview_relative_path: preview_rel,
            preview_absolute_path: final_preview.to_string_lossy().into_owned(),
            preview_size: fs::metadata(&final_preview)
                .map(|m| m.len())
                .unwrap_or(preview_size),
        });
    }

    log::info!(
        "[local_asset_download] MJ 2×2 split via {} -> {} slots",
        engine,
        slots.len()
    );
    Ok(SplitLocalAssetImage2x2Result { slots, engine })
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CropRectArg {
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CropLocalAssetImageRegionsArgs {
    pub cache_root: String,
    pub source_relative_path: String,
    pub regions: Vec<CropRectArg>,
    pub split_asset_ids: Vec<String>,
    #[serde(default = "default_preview_max_dim")]
    pub preview_max_dim: u32,
    #[serde(default)]
    pub prefer_ffmpeg: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CropLocalAssetImageRegionSlot {
    pub asset_id: String,
    pub relative_path: String,
    pub absolute_path: String,
    pub mime_type: String,
    pub size: u64,
    pub file_name: String,
    pub preview_asset_id: String,
    pub preview_relative_path: String,
    pub preview_absolute_path: String,
    pub preview_size: u64,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CropLocalAssetImageRegionsResult {
    pub slots: Vec<CropLocalAssetImageRegionSlot>,
    pub engine: String,
}

fn clamp_crop_rect(
    rect: &CropRectArg,
    img_w: u32,
    img_h: u32,
) -> Result<(u32, u32, u32, u32), String> {
    if img_w == 0 || img_h == 0 {
        return Err("原图尺寸无效".into());
    }
    let x = rect.x.min(img_w.saturating_sub(1));
    let y = rect.y.min(img_h.saturating_sub(1));
    let w = rect.w.max(1).min(img_w.saturating_sub(x));
    let h = rect.h.max(1).min(img_h.saturating_sub(y));
    if w == 0 || h == 0 {
        return Err(format!(
            "无效裁切区域: {}x{}+{}+{}",
            rect.w, rect.h, rect.x, rect.y
        ));
    }
    Ok((x, y, w, h))
}

fn crop_regions_with_image_crate(
    source_abs: &Path,
    regions: &[CropRectArg],
    slot_targets: &[(String, PathBuf, PathBuf)],
    preview_max_dim: u32,
) -> Result<Vec<(u64, u64, u32, u32)>, String> {
    let img = open_image_guess_format(source_abs)?;
    let (img_w, img_h) = img.dimensions();
    let mut sizes = Vec::with_capacity(regions.len());
    for (i, (rect, (_id, split_abs, preview_abs))) in
        regions.iter().zip(slot_targets.iter()).enumerate()
    {
        let (x, y, w, h) = clamp_crop_rect(rect, img_w, img_h)?;
        let cropped = img.crop_imm(x, y, w, h);
        let split_part = {
            let mut p = split_abs.as_os_str().to_owned();
            p.push(".part");
            PathBuf::from(p)
        };
        if let Some(parent) = split_part.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建分图目录失败: {e}"))?;
        }
        {
            let mut out = fs::File::create(&split_part)
                .map_err(|e| format!("创建分图临时文件失败 [{i}]: {e}"))?;
            cropped
                .write_to(&mut out, image::ImageFormat::Png)
                .map_err(|e| format!("写入分图 PNG 失败 [{i}]: {e}"))?;
            out.sync_all()
                .map_err(|e| format!("sync 分图失败 [{i}]: {e}"))?;
        }
        atomic_replace(&split_part, split_abs)?;
        let split_size = fs::metadata(split_abs).map(|m| m.len()).unwrap_or(0);

        let preview_part = {
            let mut p = preview_abs.as_os_str().to_owned();
            p.push(".part");
            PathBuf::from(p)
        };
        let preview_size =
            write_jpeg_preview_from_dynamic(&cropped, &preview_part, preview_max_dim)?;
        atomic_replace(&preview_part, preview_abs)?;
        let preview_size = fs::metadata(preview_abs)
            .map(|m| m.len())
            .unwrap_or(preview_size);
        sizes.push((split_size, preview_size, w, h));
    }
    Ok(sizes)
}

fn crop_regions_with_ffmpeg(
    ffmpeg: &Path,
    source_abs: &Path,
    regions: &[CropRectArg],
    slot_targets: &[(String, PathBuf, PathBuf)],
    preview_max_dim: u32,
) -> Result<Vec<(u64, u64, u32, u32)>, String> {
    use std::process::Command;

    // 先读尺寸以便 clamp（不进 JS）
    let (img_w, img_h) = {
        let img = open_image_guess_format(source_abs)?;
        img.dimensions()
    };

    let tmp_dir = {
        let mut p = source_abs
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf();
        p.push(format!(
            ".crop_regions_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        ));
        p
    };
    fs::create_dir_all(&tmp_dir).map_err(|e| format!("创建 ffmpeg 临时目录失败: {e}"))?;
    let cleanup = || {
        let _ = fs::remove_dir_all(&tmp_dir);
    };

    let mut sizes = Vec::with_capacity(regions.len());
    for (i, (rect, (_id, split_abs, preview_abs))) in
        regions.iter().zip(slot_targets.iter()).enumerate()
    {
        let (x, y, w, h) = match clamp_crop_rect(rect, img_w, img_h) {
            Ok(v) => v,
            Err(e) => {
                cleanup();
                return Err(e);
            }
        };
        let tmp_out = tmp_dir.join(format!("cell_{i}.png"));
        let crop_vf = format!("crop={w}:{h}:{x}:{y}");
        let status = Command::new(ffmpeg)
            .args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
            .arg(source_abs)
            .args(["-vf", &crop_vf])
            .arg(&tmp_out)
            .status()
            .map_err(|e| {
                cleanup();
                format!("启动 ffmpeg 裁切失败 [{i}]: {e}")
            })?;
        if !status.success()
            || !tmp_out.is_file()
            || fs::metadata(&tmp_out).map(|m| m.len()).unwrap_or(0) == 0
        {
            cleanup();
            return Err(format!("ffmpeg 裁切失败 [{i}] crop={crop_vf}"));
        }
        if let Some(parent) = split_abs.parent() {
            if let Err(e) = fs::create_dir_all(parent) {
                cleanup();
                return Err(format!("创建分图目录失败: {e}"));
            }
        }
        let split_part = {
            let mut p = split_abs.as_os_str().to_owned();
            p.push(".part");
            PathBuf::from(p)
        };
        if let Err(e) = fs::copy(&tmp_out, &split_part) {
            cleanup();
            return Err(format!("复制 ffmpeg 分图失败 [{i}]: {e}"));
        }
        if let Err(e) = atomic_replace(&split_part, split_abs) {
            cleanup();
            return Err(e);
        }
        let split_size = fs::metadata(split_abs).map(|m| m.len()).unwrap_or(0);

        let cell = match open_image_guess_format(split_abs) {
            Ok(v) => v,
            Err(e) => {
                cleanup();
                return Err(e);
            }
        };
        let preview_part = {
            let mut p = preview_abs.as_os_str().to_owned();
            p.push(".part");
            PathBuf::from(p)
        };
        let preview_size =
            match write_jpeg_preview_from_dynamic(&cell, &preview_part, preview_max_dim) {
                Ok(v) => v,
                Err(e) => {
                    cleanup();
                    return Err(e);
                }
            };
        if let Err(e) = atomic_replace(&preview_part, preview_abs) {
            cleanup();
            return Err(e);
        }
        let preview_size = fs::metadata(preview_abs)
            .map(|m| m.len())
            .unwrap_or(preview_size);
        sizes.push((split_size, preview_size, w, h));
    }
    cleanup();
    Ok(sizes)
}

/// 宫格/自由/快速切分：按像素矩形磁盘直切 + preview，不经 WebView Canvas。
#[tauri::command]
pub async fn crop_local_asset_image_regions(
    args: CropLocalAssetImageRegionsArgs,
) -> Result<CropLocalAssetImageRegionsResult, String> {
    let n = args.regions.len();
    if n == 0 {
        return Err("regions 为空".into());
    }
    if n > 81 {
        return Err(format!("一次最多裁切 81 块，当前 {n}"));
    }
    if args.split_asset_ids.len() != n {
        return Err(format!(
            "splitAssetIds 数量({})与 regions({})不一致",
            args.split_asset_ids.len(),
            n
        ));
    }

    let mut ids = Vec::with_capacity(n);
    for (i, raw) in args.split_asset_ids.iter().enumerate() {
        let id = raw.trim().to_string();
        if id.is_empty() {
            return Err(format!("splitAssetIds[{i}] 为空"));
        }
        ids.push(id);
    }

    let cache_root = ensure_cache_root(&args.cache_root)?;
    let source_rel = args.source_relative_path.trim().replace('\\', "/");
    let source_abs = resolve_cache_rel_abs(&cache_root, &source_rel)?;
    if !source_abs.is_file() {
        return Err(format!("原图不存在: {}", source_abs.display()));
    }
    let preview_max_dim = args.preview_max_dim.clamp(64, 2048);
    let regions = args.regions.clone();

    let mut slot_paths: Vec<(String, String, PathBuf, String, PathBuf)> = Vec::with_capacity(n);
    for id in &ids {
        let (split_rel, split_name) =
            build_relative_path(id, "image/png", Some("images"), Some(&format!("{id}.png")))?;
        let _ = split_name;
        let split_abs = resolve_cache_rel_abs(&cache_root, &split_rel)?;
        let preview_id = format!("preview_{id}");
        let (preview_rel, _) = build_relative_path(
            &preview_id,
            "image/jpeg",
            Some("thumbnails"),
            Some(&format!("{preview_id}.jpg")),
        )?;
        let preview_abs = resolve_cache_rel_abs(&cache_root, &preview_rel)?;
        slot_paths.push((id.clone(), split_rel, split_abs, preview_rel, preview_abs));
    }

    let slot_targets: Vec<(String, PathBuf, PathBuf)> = slot_paths
        .iter()
        .map(|(id, _, split_abs, _, preview_abs)| {
            (id.clone(), split_abs.clone(), preview_abs.clone())
        })
        .collect();

    let source_for_worker = source_abs.clone();
    let prefer_ffmpeg = args.prefer_ffmpeg;
    let _media_permit = media_work_permits().acquire().await.map_err(|e| format!("媒体任务排队失败: {e}"))?;
    let (engine, sizes) = tauri::async_runtime::spawn_blocking(move || {
        let try_ffmpeg = || -> Result<Vec<(u64, u64, u32, u32)>, String> {
            let ffmpeg = find_ffmpeg_executable().ok_or_else(|| {
                "未找到 ffmpeg（请确认 C:\\ffmpeg\\ffmpeg.exe 或 PATH）".to_string()
            })?;
            crop_regions_with_ffmpeg(
                &ffmpeg,
                &source_for_worker,
                &regions,
                &slot_targets,
                preview_max_dim,
            )
        };
        let try_image = || {
            crop_regions_with_image_crate(
                &source_for_worker,
                &regions,
                &slot_targets,
                preview_max_dim,
            )
        };

        if prefer_ffmpeg {
            match try_ffmpeg() {
                Ok(sizes) => Ok(("ffmpeg".to_string(), sizes)),
                Err(ff_err) => {
                    log::warn!(
                        "[local_asset_download] ffmpeg 区域裁切失败，回退 image crate: {ff_err}"
                    );
                    try_image().map(|sizes| ("image".to_string(), sizes))
                }
            }
        } else {
            match try_image() {
                Ok(sizes) => Ok(("image".to_string(), sizes)),
                Err(img_err) => {
                    log::warn!(
                        "[local_asset_download] image crate 区域裁切失败，回退 ffmpeg: {img_err}"
                    );
                    try_ffmpeg().map(|sizes| ("ffmpeg".to_string(), sizes))
                }
            }
        }
    })
    .await
    .map_err(|e| format!("任务 join 失败: {e}"))??;

    let mut slots = Vec::with_capacity(n);
    for (i, (id, split_rel, split_abs, preview_rel, preview_abs)) in
        slot_paths.into_iter().enumerate()
    {
        let (split_size, preview_size, width, height) = sizes[i];
        let final_split = fs::canonicalize(&split_abs)
            .map(|p| strip_verbatim_prefix(&p))
            .unwrap_or(split_abs);
        let final_preview = fs::canonicalize(&preview_abs)
            .map(|p| strip_verbatim_prefix(&p))
            .unwrap_or(preview_abs);
        if !path_is_within_root(&cache_root, &final_split)
            || !path_is_within_root(&cache_root, &final_preview)
        {
            return Err("分图路径校验失败".into());
        }
        let file_name = Path::new(&split_rel)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();
        slots.push(CropLocalAssetImageRegionSlot {
            asset_id: id.clone(),
            relative_path: split_rel,
            absolute_path: final_split.to_string_lossy().into_owned(),
            mime_type: "image/png".into(),
            size: fs::metadata(&final_split)
                .map(|m| m.len())
                .unwrap_or(split_size),
            file_name,
            preview_asset_id: format!("preview_{id}"),
            preview_relative_path: preview_rel,
            preview_absolute_path: final_preview.to_string_lossy().into_owned(),
            preview_size: fs::metadata(&final_preview)
                .map(|m| m.len())
                .unwrap_or(preview_size),
            width,
            height,
        });
    }

    log::info!(
        "[local_asset_download] region crop via {} -> {} slots",
        engine,
        slots.len()
    );
    Ok(CropLocalAssetImageRegionsResult { slots, engine })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CropImageRegionsTempArgs {
    /// 远程原图；与 source_absolute_path 二选一
    #[serde(default)]
    pub source_url: Option<String>,
    #[serde(default)]
    pub source_absolute_path: Option<String>,
    #[serde(default)]
    pub regions: Vec<CropRectArg>,
    /// true：忽略 regions，按 2×2 均分（MJ OSS 回退）
    #[serde(default)]
    pub auto_2x2: bool,
    #[serde(default = "default_preview_max_dim")]
    pub preview_max_dim: u32,
    #[serde(default)]
    pub prefer_ffmpeg: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CropImageRegionsTempSlot {
    pub absolute_path: String,
    pub preview_absolute_path: String,
    pub width: u32,
    pub height: u32,
    pub size: u64,
    pub preview_size: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CropImageRegionsTempResult {
    pub work_dir: String,
    pub slots: Vec<CropImageRegionsTempSlot>,
    pub engine: String,
}

fn assert_temp_crop_work_dir(path: &Path) -> Result<(), String> {
    let temp_root = strip_verbatim_prefix(&std::env::temp_dir());
    let cand = strip_verbatim_prefix(path);
    if !path_is_within_root(&temp_root, &cand) {
        return Err("拒绝清理非临时目录".into());
    }
    let name = cand.file_name().and_then(|s| s.to_str()).unwrap_or("");
    if !name.starts_with(".qdmy_crop_") {
        return Err("拒绝清理非本应用裁切临时目录".into());
    }
    Ok(())
}

/// OSS 全局：本机临时目录 ffmpeg/image 裁切，不写本地缓存 images/。
#[tauri::command]
pub async fn crop_image_regions_temp(
    args: CropImageRegionsTempArgs,
) -> Result<CropImageRegionsTempResult, String> {
    let prefer_ffmpeg = args.prefer_ffmpeg;
    let preview_max_dim = args.preview_max_dim.clamp(64, 2048);
    let auto_2x2 = args.auto_2x2;
    let mut regions = args.regions.clone();

    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let work_dir = {
        let mut p = std::env::temp_dir();
        p.push(format!(".qdmy_crop_{stamp}"));
        p
    };
    fs::create_dir_all(&work_dir).map_err(|e| format!("创建临时裁切目录失败: {e}"))?;
    let work_dir_str = work_dir.to_string_lossy().into_owned();

    let cleanup_all = |dir: &Path| {
        let _ = fs::remove_dir_all(dir);
    };

    // 1) 准备源文件
    let source_abs = {
        let src_path = args
            .source_absolute_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);
        if let Some(p) = src_path {
            if !p.is_file() {
                cleanup_all(&work_dir);
                return Err(format!("源图不存在: {}", p.display()));
            }
            p
        } else {
            let url = args
                .source_url
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("")
                .to_string();
            if !(url.starts_with("http://") || url.starts_with("https://")) {
                cleanup_all(&work_dir);
                return Err("需要 sourceUrl 或 sourceAbsolutePath".into());
            }
            let part = work_dir.join("source.part");
            let dest = work_dir.join("source.bin");
            if let Err(e) = stream_download_to_part_with_retries(&url, &part, false).await {
                cleanup_all(&work_dir);
                return Err(format!("下载原图失败: {e}"));
            }
            if let Err(e) = atomic_replace(&part, &dest) {
                cleanup_all(&work_dir);
                return Err(e);
            }
            dest
        }
    };

    // 2) auto 2x2：读尺寸生成 regions
    if auto_2x2 {
        let (w, h) = match open_image_guess_format(&source_abs) {
            Ok(img) => img.dimensions(),
            Err(e) => {
                cleanup_all(&work_dir);
                return Err(e);
            }
        };
        if w < 2 || h < 2 {
            cleanup_all(&work_dir);
            return Err(format!("原图过小无法 2×2: {w}x{h}"));
        }
        let hw = w / 2;
        let hh = h / 2;
        regions = vec![
            CropRectArg {
                x: 0,
                y: 0,
                w: hw,
                h: hh,
            },
            CropRectArg {
                x: hw,
                y: 0,
                w: w - hw,
                h: hh,
            },
            CropRectArg {
                x: 0,
                y: hh,
                w: hw,
                h: h - hh,
            },
            CropRectArg {
                x: hw,
                y: hh,
                w: w - hw,
                h: h - hh,
            },
        ];
    }

    let n = regions.len();
    if n == 0 {
        cleanup_all(&work_dir);
        return Err("regions 为空".into());
    }
    if n > 81 {
        cleanup_all(&work_dir);
        return Err(format!("一次最多裁切 81 块，当前 {n}"));
    }

    let mut slot_targets: Vec<(String, PathBuf, PathBuf)> = Vec::with_capacity(n);
    for i in 0..n {
        let split_abs = work_dir.join(format!("cell_{i}.png"));
        let preview_abs = work_dir.join(format!("preview_{i}.jpg"));
        slot_targets.push((format!("cell_{i}"), split_abs, preview_abs));
    }

    let source_for_worker = source_abs.clone();
    let regions_for_worker = regions.clone();
    let slot_targets_for_worker = slot_targets.clone();
    let _media_permit = media_work_permits().acquire().await.map_err(|e| format!("媒体任务排队失败: {e}"))?;
    let (engine, sizes) = match tauri::async_runtime::spawn_blocking(move || {
        let try_ffmpeg = || -> Result<Vec<(u64, u64, u32, u32)>, String> {
            let ffmpeg = find_ffmpeg_executable().ok_or_else(|| {
                "未找到 ffmpeg（请确认 C:\\ffmpeg\\ffmpeg.exe 或 PATH）".to_string()
            })?;
            crop_regions_with_ffmpeg(
                &ffmpeg,
                &source_for_worker,
                &regions_for_worker,
                &slot_targets_for_worker,
                preview_max_dim,
            )
        };
        let try_image = || {
            crop_regions_with_image_crate(
                &source_for_worker,
                &regions_for_worker,
                &slot_targets_for_worker,
                preview_max_dim,
            )
        };
        if prefer_ffmpeg {
            match try_ffmpeg() {
                Ok(s) => Ok(("ffmpeg".to_string(), s)),
                Err(ff_err) => {
                    log::warn!("[local_asset_download] temp ffmpeg crop failed: {ff_err}");
                    try_image().map(|s| ("image".to_string(), s))
                }
            }
        } else {
            match try_image() {
                Ok(s) => Ok(("image".to_string(), s)),
                Err(img_err) => {
                    log::warn!("[local_asset_download] temp image crop failed: {img_err}");
                    try_ffmpeg().map(|s| ("ffmpeg".to_string(), s))
                }
            }
        }
    })
    .await
    {
        Ok(Ok(v)) => v,
        Ok(Err(e)) => {
            cleanup_all(&work_dir);
            return Err(e);
        }
        Err(e) => {
            cleanup_all(&work_dir);
            return Err(format!("任务 join 失败: {e}"));
        }
    };

    let mut slots = Vec::with_capacity(n);
    for (i, (_id, split_abs, preview_abs)) in slot_targets.into_iter().enumerate() {
        let (split_size, preview_size, width, height) = sizes[i];
        slots.push(CropImageRegionsTempSlot {
            absolute_path: split_abs.to_string_lossy().into_owned(),
            preview_absolute_path: preview_abs.to_string_lossy().into_owned(),
            width,
            height,
            size: fs::metadata(&split_abs)
                .map(|m| m.len())
                .unwrap_or(split_size),
            preview_size: fs::metadata(&preview_abs)
                .map(|m| m.len())
                .unwrap_or(preview_size),
        });
    }

    log::info!(
        "[local_asset_download] temp region crop via {} -> {} slots ({})",
        engine,
        slots.len(),
        work_dir_str
    );
    Ok(CropImageRegionsTempResult {
        work_dir: work_dir_str,
        slots,
        engine,
    })
}

#[tauri::command]
pub async fn cleanup_crop_work_dir(work_dir: String) -> Result<(), String> {
    let raw = work_dir.trim();
    if raw.is_empty() {
        return Ok(());
    }
    let path = PathBuf::from(raw);
    assert_temp_crop_work_dir(&path)?;
    if path.is_dir() {
        fs::remove_dir_all(&path).map_err(|e| format!("清理临时裁切目录失败: {e}"))?;
    }
    Ok(())
}

pub(crate) fn find_ffmpeg_executable() -> Option<PathBuf> {
    // 对齐 Infinite-Canvas：本机 ffmpeg 抽帧，不经 JS 读整段 mp4。
    if let Ok(path) = which_ffmpeg_from_path() {
        return Some(path);
    }
    #[cfg(windows)]
    {
        // 常见安装：C:\ffmpeg\ffmpeg.exe（无 bin 子目录）与 C:\ffmpeg\bin\ffmpeg.exe
        for candidate in [
            r"C:\ffmpeg\ffmpeg.exe",
            r"C:\ffmpeg\bin\ffmpeg.exe",
            r"C:\Program Files\ffmpeg\bin\ffmpeg.exe",
            r"C:\Program Files\ffmpeg\ffmpeg.exe",
            r"C:\ProgramData\chocolatey\bin\ffmpeg.exe",
        ] {
            let p = PathBuf::from(candidate);
            if p.is_file() {
                return Some(p);
            }
        }
        // 兜底：扫描 C:\ffmpeg 下一层子目录里的 ffmpeg.exe
        if let Ok(entries) = fs::read_dir(r"C:\ffmpeg") {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file()
                    && path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .map(|n| n.eq_ignore_ascii_case("ffmpeg.exe"))
                        .unwrap_or(false)
                {
                    return Some(path);
                }
                if path.is_dir() {
                    let nested = path.join("ffmpeg.exe");
                    if nested.is_file() {
                        return Some(nested);
                    }
                }
            }
        }
    }
    None
}

fn which_ffmpeg_from_path() -> Result<PathBuf, ()> {
    for name in ["ffmpeg", "ffmpeg.exe"] {
        if let Ok(path) = which::which(name) {
            if path.is_file() {
                return Ok(path);
            }
        }
    }
    Err(())
}

/// Phase2：磁盘视频 → ffmpeg 抽首帧直写 thumbnails/（media-preview，不经 JS 读整段 mp4）
#[tauri::command]
pub async fn write_local_asset_video_preview(
    args: WriteLocalAssetImagePreviewArgs,
) -> Result<DownloadUrlToLocalAssetResult, String> {
    let preview_asset_id = args.preview_asset_id.trim().to_string();
    if preview_asset_id.is_empty() {
        return Err("previewAssetId 为空".into());
    }
    let source_rel = args.source_relative_path.trim().replace('\\', "/");
    reject_path_escape(&source_rel)?;
    if source_rel.is_empty() {
        return Err("sourceRelativePath 为空".into());
    }

    let cache_root = ensure_cache_root(&args.cache_root)?;
    let max_dim = args.max_dim.clamp(64, 1024);

    let source_abs = {
        let mut p = cache_root.clone();
        for part in source_rel.split('/') {
            if !part.is_empty() {
                p.push(part);
            }
        }
        p
    };
    if !path_is_within_root(&cache_root, &source_abs) {
        return Err("拒绝读取缓存目录以外的视频".into());
    }
    if !source_abs.is_file() {
        return Err(format!("视频不存在: {}", source_abs.display()));
    }

    let ffmpeg = find_ffmpeg_executable().ok_or_else(|| {
        "未找到 ffmpeg，无法生成视频预览图（请安装到 C:\\ffmpeg 或加入 PATH）".to_string()
    })?;
    eprintln!(
        "[local_asset_download] video preview via ffmpeg: {}",
        ffmpeg.display()
    );

    let (relative_path, file_name) = build_relative_path(
        &preview_asset_id,
        "image/jpeg",
        Some("thumbnails"),
        Some(&format!("{preview_asset_id}.jpg")),
    )?;
    let absolute_path = {
        let mut p = cache_root.clone();
        for part in relative_path.split(['/', '\\']) {
            if !part.is_empty() {
                p.push(part);
            }
        }
        p
    };
    if !path_is_within_root(&cache_root, &absolute_path) {
        return Err("拒绝写入缓存目录以外的缩略图路径".into());
    }

    // 已有有效封面：直接返回，避免并发 ffmpeg 互相踩
    if absolute_path.is_file() {
        let existing_len = fs::metadata(&absolute_path).map(|m| m.len()).unwrap_or(0);
        if existing_len > 0 {
            let final_abs = fs::canonicalize(&absolute_path)
                .map(|p| strip_verbatim_prefix(&p))
                .unwrap_or_else(|_| absolute_path.clone());
            log::info!(
                "[local_asset_download] video preview reuse {} ({} bytes) -> {}",
                preview_asset_id,
                existing_len,
                relative_path
            );
            return Ok(DownloadUrlToLocalAssetResult {
                asset_id: preview_asset_id,
                relative_path,
                absolute_path: final_abs.to_string_lossy().into_owned(),
                mime_type: "image/jpeg".into(),
                size: existing_len,
                file_name,
                remote_url: String::new(),
            });
        }
    }

    let part_path = {
        // 并发抽帧：每任务独立临时名，避免互相删掉 .part / .ffmpeg.jpg
        let stamp = format!(
            "{}.{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        );
        let mut p = absolute_path.as_os_str().to_owned();
        p.push(format!(".{stamp}.part"));
        PathBuf::from(p)
    };
    let frame_tmp = {
        let stamp = format!(
            "{}.{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        );
        let mut p = absolute_path.as_os_str().to_owned();
        p.push(format!(".{stamp}.ffmpeg.jpg"));
        PathBuf::from(p)
    };

    let source_for_worker = source_abs.clone();
    let part_for_worker = part_path.clone();
    let frame_for_worker = frame_tmp.clone();
    let ffmpeg_for_worker = ffmpeg;
    let _media_permit = media_work_permits().acquire().await.map_err(|e| format!("媒体任务排队失败: {e}"))?;
    let size = tauri::async_runtime::spawn_blocking(move || -> Result<u64, String> {
        use std::process::Command;
        if let Some(parent) = frame_for_worker.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建缩略图目录失败: {e}"))?;
        }
        let _ = fs::remove_file(&frame_for_worker);
        let scale = format!("scale='min({max_dim},iw)':-2");
        let status = Command::new(&ffmpeg_for_worker)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-ss",
                "0.5",
                "-i",
            ])
            .arg(&source_for_worker)
            .args(["-frames:v", "1", "-vf", &scale])
            .arg(&frame_for_worker)
            .status()
            .map_err(|e| format!("启动 ffmpeg 失败: {e}"))?;
        if !status.success() || !frame_for_worker.is_file() {
            let _ = fs::remove_file(&frame_for_worker);
            return Err("ffmpeg 未能抽取视频首帧".into());
        }
        let frame_len = fs::metadata(&frame_for_worker)
            .map(|m| m.len())
            .unwrap_or(0);
        if frame_len == 0 {
            let _ = fs::remove_file(&frame_for_worker);
            return Err("ffmpeg 输出空帧".into());
        }

        // 优先：image 统一 JPEG；失败则直接用 ffmpeg 输出帧
        let encoded = (|| -> Result<u64, String> {
            let img = open_image_guess_format(&frame_for_worker)?;
            let (w, h) = img.dimensions();
            if w == 0 || h == 0 {
                return Err("帧尺寸无效".into());
            }
            let long = w.max(h);
            let resized = if long > max_dim {
                img.resize(max_dim, max_dim, image::imageops::FilterType::Triangle)
            } else {
                img
            };
            let mut out = fs::File::create(&part_for_worker)
                .map_err(|e| format!("创建缩略图临时文件失败: {e}"))?;
            resized
                .write_to(&mut out, image::ImageFormat::Jpeg)
                .map_err(|e| format!("写入 JPEG 缩略图失败: {e}"))?;
            out.sync_all()
                .map_err(|e| format!("sync 缩略图失败: {e}"))?;
            Ok(fs::metadata(&part_for_worker).map(|m| m.len()).unwrap_or(0))
        })();

        match encoded {
            Ok(len) => {
                let _ = fs::remove_file(&frame_for_worker);
                Ok(len)
            }
            Err(e) => {
                log::warn!(
                    "[local_asset_download] video preview re-encode failed, use ffmpeg jpg: {e}"
                );
                let _ = fs::remove_file(&part_for_worker);
                fs::rename(&frame_for_worker, &part_for_worker).map_err(|err| {
                    let _ = fs::remove_file(&frame_for_worker);
                    format!("移动 ffmpeg 帧失败: {err}")
                })?;
                Ok(fs::metadata(&part_for_worker).map(|m| m.len()).unwrap_or(0))
            }
        }
    })
    .await
    .map_err(|e| format!("任务 join 失败: {e}"))??;

    let abs_clone = absolute_path.clone();
    let part_clone = part_path.clone();
    tauri::async_runtime::spawn_blocking(move || atomic_replace(&part_clone, &abs_clone))
        .await
        .map_err(|e| format!("任务 join 失败: {e}"))??;

    let final_abs = fs::canonicalize(&absolute_path)
        .map(|p| strip_verbatim_prefix(&p))
        .unwrap_or_else(|_| absolute_path.clone());
    if !path_is_within_root(&cache_root, &final_abs) {
        let _ = fs::remove_file(&final_abs);
        return Err("缩略图路径校验失败".into());
    }

    let meta_size = fs::metadata(&final_abs).map(|m| m.len()).unwrap_or(size);
    log::info!(
        "[local_asset_download] video preview saved {} ({} bytes) -> {}",
        preview_asset_id,
        meta_size,
        relative_path
    );

    Ok(DownloadUrlToLocalAssetResult {
        asset_id: preview_asset_id,
        relative_path,
        absolute_path: final_abs.to_string_lossy().into_owned(),
        mime_type: "image/jpeg".into(),
        size: meta_size,
        file_name,
        remote_url: String::new(),
    })
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractRemoteVideoPosterArgs {
    pub source_url: String,
    #[serde(default)]
    pub max_dim: Option<u32>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractRemoteVideoPosterResult {
    pub jpeg_base64: String,
    pub width: u32,
    pub height: u32,
}

fn run_ffmpeg_extract_frame(
    ffmpeg: &Path,
    input: &std::ffi::OsStr,
    output: &Path,
    max_dim: u32,
) -> Result<(), String> {
    use std::process::Command;
    let _ = fs::remove_file(output);
    let scale = format!("scale='min({max_dim},iw)':-2");
    let status = Command::new(ffmpeg)
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-ss",
            "0.5",
            "-i",
        ])
        .arg(input)
        .args(["-frames:v", "1", "-vf", &scale])
        .arg(output)
        .status()
        .map_err(|e| format!("启动 ffmpeg 失败: {e}"))?;
    if !status.success() || !output.is_file() {
        return Err("ffmpeg 未能抽取视频封面帧".into());
    }
    let len = fs::metadata(output).map(|m| m.len()).unwrap_or(0);
    if len == 0 {
        return Err("ffmpeg 封面输出为空".into());
    }
    Ok(())
}

fn read_poster_jpeg_bytes(frame_path: &Path, max_dim: u32) -> Result<(Vec<u8>, u32, u32), String> {
    let mut width = 0u32;
    let mut height = 0u32;
    let jpeg_bytes = match open_image_guess_format(frame_path) {
        Ok(img) => {
            let (w, h) = img.dimensions();
            width = w;
            height = h;
            let long = w.max(h);
            let resized = if long > max_dim {
                img.resize(max_dim, max_dim, image::imageops::FilterType::Triangle)
            } else {
                img
            };
            let mut buf = Vec::new();
            {
                let mut cursor = std::io::Cursor::new(&mut buf);
                resized
                    .write_to(&mut cursor, image::ImageFormat::Jpeg)
                    .map_err(|e| format!("编码 JPEG 封面失败: {e}"))?;
            }
            buf
        }
        Err(_) => fs::read(frame_path).map_err(|e| format!("读取封面失败: {e}"))?,
    };
    if jpeg_bytes.is_empty() {
        return Err("封面 JPEG 为空".into());
    }
    Ok((jpeg_bytes, width, height))
}

/// 从远程/可播视频 URL 抽一帧 JPEG（仅经 IPC 返回小图，整片视频不进 WebView）。
/// 优先 ffmpeg HTTP 输入；失败则流式落临时文件再抽帧。
#[tauri::command]
pub async fn extract_remote_video_poster_jpeg(
    args: ExtractRemoteVideoPosterArgs,
) -> Result<ExtractRemoteVideoPosterResult, String> {
    let source_url = args.source_url.trim().to_string();
    if !(source_url.starts_with("http://") || source_url.starts_with("https://")) {
        return Err("仅支持 http(s) 视频 URL 抽封面".into());
    }
    let max_dim = args.max_dim.unwrap_or(512).clamp(64, 1024);
    let ffmpeg = find_ffmpeg_executable().ok_or_else(|| {
        "未找到 ffmpeg，无法生成视频封面（请安装到 C:\\ffmpeg 或加入 PATH）".to_string()
    })?;

    let work_dir = {
        let mut p = std::env::temp_dir();
        p.push(format!(
            "qiaodoumayi-video-poster-{}",
            chrono::Utc::now().timestamp_millis()
        ));
        p
    };
    fs::create_dir_all(&work_dir).map_err(|e| format!("创建临时目录失败: {e}"))?;
    let frame_path = work_dir.join("poster.jpg");
    let video_tmp = work_dir.join("source.mp4");

    let cleanup_work_dir = || {
        let _ = fs::remove_dir_all(&work_dir);
    };

    // 1) 直接对远程 URL 抽帧
    let direct = {
        let ffmpeg = ffmpeg.clone();
        let frame_path = frame_path.clone();
        let source_url = source_url.clone();
        tauri::async_runtime::spawn_blocking(move || {
            run_ffmpeg_extract_frame(
                &ffmpeg,
                std::ffi::OsStr::new(&source_url),
                &frame_path,
                max_dim,
            )
        })
        .await
        .map_err(|e| {
            cleanup_work_dir();
            format!("任务 join 失败: {e}")
        })?
    };

    if direct.is_err() {
        // 2) 异步流式下载到临时文件，再抽帧（不经 JS 堆）；视频体量大，单独加长超时
        let download = match stream_download_to_part(&source_url, &video_tmp, false, 600, false).await {
            Ok(v) => Ok(v),
            Err(first) => {
                if is_transient_download_error(&first) {
                    let _ = tokio::fs::remove_file(&video_tmp).await;
                    stream_download_to_part(&source_url, &video_tmp, false, 900, false).await
                } else {
                    stream_download_to_part(&source_url, &video_tmp, true, 600, false).await
                }
            }
        };
        if let Err(e) = download {
            cleanup_work_dir();
            return Err(format!("下载视频抽封面失败: {e}"));
        }
        let ffmpeg = ffmpeg.clone();
        let frame_path = frame_path.clone();
        let video_tmp = video_tmp.clone();
        let local = tauri::async_runtime::spawn_blocking(move || {
            run_ffmpeg_extract_frame(&ffmpeg, video_tmp.as_os_str(), &frame_path, max_dim)
        })
        .await
        .map_err(|e| {
            cleanup_work_dir();
            format!("任务 join 失败: {e}")
        })?;
        if let Err(e) = local {
            cleanup_work_dir();
            return Err(e);
        }
    }

    let frame_path_for_read = frame_path.clone();
    let encode = tauri::async_runtime::spawn_blocking(move || {
        read_poster_jpeg_bytes(&frame_path_for_read, max_dim)
    })
    .await
    .map_err(|e| {
        cleanup_work_dir();
        format!("任务 join 失败: {e}")
    })?;

    let (jpeg_bytes, width, height) = match encode {
        Ok(v) => v,
        Err(e) => {
            cleanup_work_dir();
            return Err(e);
        }
    };
    cleanup_work_dir();

    use base64::Engine;
    let jpeg_base64 = base64::engine::general_purpose::STANDARD.encode(&jpeg_bytes);
    log::info!(
        "[local_asset_download] remote video poster extracted ({} bytes, {}x{})",
        jpeg_bytes.len(),
        width,
        height
    );
    Ok(ExtractRemoteVideoPosterResult {
        jpeg_base64,
        width,
        height,
    })
}

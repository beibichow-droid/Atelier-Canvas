use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::io::{BufRead, BufReader};
use std::sync::{Arc, Mutex, OnceLock, atomic::{AtomicBool, Ordering}};
use tokio::io::AsyncWriteExt;

use crate::http_clients;
use crate::local_asset_download::find_ffmpeg_executable;

const MIN_CLIP_SECONDS: f64 = 0.02;
const MAX_EXPORT_DIMENSION: u32 = 3840;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoTimelineExportClip {
    input: String,
    source_start: f64,
    source_end: f64,
    #[serde(default)]
    kind: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportVideoTimelineArgs {
    clips: Vec<VideoTimelineExportClip>,
    output_path: String,
    target_width: u32,
    target_height: u32,
    temporary_input_directory: Option<String>,
    #[serde(default)]
    muted: bool,
    #[serde(default)]
    object_fit: Option<String>,
    #[serde(default)]
    job_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportVideoTimelineResult {
    output_path: String,
    file_name: String,
    clip_count: usize,
    duration_seconds: f64,
    size: u64,
    width: u32,
    height: u32,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineExportProgress {
    phase: String,
    progress: f64,
    message: String,
}

#[derive(Clone, Default)]
struct ExportControl {
    cancelled: Arc<AtomicBool>,
    channel: Option<tauri::ipc::Channel<TimelineExportProgress>>,
}
impl ExportControl {
    fn check(&self) -> Result<(), String> {
        if self.cancelled.load(Ordering::Relaxed) { Err("导出已取消".into()) } else { Ok(()) }
    }
    fn emit(&self, phase: &str, progress: f64, message: &str) {
        if let Some(channel) = &self.channel {
            let _ = channel.send(TimelineExportProgress { phase: phase.into(), progress: progress.clamp(0.0, 100.0), message: message.into() });
        }
    }
    async fn wait_cancelled(&self) {
        while self.check().is_ok() { tokio::time::sleep(std::time::Duration::from_millis(50)).await; }
    }
}
static EXPORT_JOBS: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();

#[tauri::command]
pub fn cancel_video_timeline_export(job_id: String) -> bool {
    let jobs = EXPORT_JOBS.get_or_init(Default::default).lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(cancelled) = jobs.get(&job_id) { cancelled.store(true, Ordering::Relaxed); true } else { false }
}

fn timeline_command(ffmpeg: &Path) -> Command {
    let mut command = Command::new(ffmpeg);
    #[cfg(windows)] {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command
}

fn run_timeline_ffmpeg(ffmpeg: &Path, args: &[String], stage: &str, phase: &str, control: &ExportControl, base: f64, span: f64, duration: f64) -> Result<(), String> {
    control.check()?;
    control.emit(phase, base, stage);
    let mut child = timeline_command(ffmpeg).args(["-progress", "pipe:1", "-nostats"]).args(args)
        .stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| format!("{stage}启动失败: {e}"))?;
    let stdout = child.stdout.take().unwrap();
    let stderr = child.stderr.take().unwrap();
    let progress_control = control.clone();
    let progress_stage = stage.to_string();
    let progress_phase = phase.to_string();
    let progress_reader = std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(seconds) = line.strip_prefix("out_time_us=").and_then(|s| s.parse::<f64>().ok()).map(|v| v / 1_000_000.0) {
                progress_control.emit(&progress_phase, base + span * (seconds / duration.max(0.02)).clamp(0.0, 1.0), &progress_stage);
            }
        }
    });
    let error_reader = std::thread::spawn(move || {
        let mut tail = std::collections::VecDeque::new();
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if tail.len() == 12 { tail.pop_front(); }
            tail.push_back(line.chars().take(2000).collect::<String>());
        }
        tail.into_iter().collect::<Vec<_>>().join("\n")
    });
    let status = loop {
        if let Err(error) = control.check() { let _ = child.kill(); let _ = child.wait(); break Err(error); }
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(50)),
            Err(error) => { let _ = child.kill(); let _ = child.wait(); break Err(format!("{stage}失败: {error}")); }
        }
    };
    let _ = progress_reader.join();
    let details = error_reader.join().unwrap_or_default();
    let status = status?;
    if status.success() { control.check() } else { Err(format!("{stage}失败\n{details}")) }
}

fn timeline_input_info(ffmpeg: &Path, input: &str) -> Result<(bool, Option<f64>), String> {
    let output = timeline_command(ffmpeg).args(["-hide_banner", "-i", input]).output().map_err(|e| format!("读取素材信息失败: {e}"))?;
    let text = String::from_utf8_lossy(&output.stderr);
    if !text.contains("Video:") { return Err(format!("素材没有可导出的视频画面\n{}", stderr_tail(&output))); }
    let duration = text.lines().find_map(|line| {
        let raw = line.trim().strip_prefix("Duration:")?.split(',').next()?.trim();
        let values = raw.split(':').map(str::parse::<f64>).collect::<Result<Vec<_>, _>>().ok()?;
        (values.len() == 3).then(|| values[0] * 3600.0 + values[1] * 60.0 + values[2])
    });
    Ok((text.contains(" Audio: "), duration))
}

fn even_dimension(value: u32, fallback: u32) -> u32 {
    let clamped = if value < 2 { fallback } else { value }.clamp(2, MAX_EXPORT_DIMENSION);
    clamped - (clamped % 2)
}

fn export_dimensions(width: u32, height: u32) -> (u32, u32) {
    let source_width = if width < 2 { 1280 } else { width };
    let source_height = if height < 2 { 720 } else { height };
    let longest = source_width.max(source_height);
    let scale = if longest > MAX_EXPORT_DIMENSION {
        MAX_EXPORT_DIMENSION as f64 / longest as f64
    } else {
        1.0
    };
    (
        even_dimension((source_width as f64 * scale).round() as u32, 1280),
        even_dimension((source_height as f64 * scale).round() as u32, 720),
    )
}

fn decode_file_url(raw: &str) -> Result<String, String> {
    if !raw.to_ascii_lowercase().starts_with("file://") {
        return Ok(raw.to_string());
    }
    let without_scheme = raw.get(7..).unwrap_or_default();
    let decoded = urlencoding::decode(without_scheme)
        .map_err(|error| format!("无法解析本地视频路径: {error}"))?
        .into_owned();
    #[cfg(windows)]
    let decoded = if decoded.starts_with('/') && decoded.as_bytes().get(2).copied() == Some(b':') {
        decoded[1..].to_string()
    } else {
        decoded
    };
    Ok(decoded)
}

fn is_remote_http_url(raw: &str) -> bool {
    let lower = raw.trim().to_ascii_lowercase();
    lower.starts_with("http://") || lower.starts_with("https://")
}

fn remote_file_extension(url: &str) -> &'static str {
    let path = url
        .split(['?', '#'])
        .next()
        .unwrap_or(url)
        .to_ascii_lowercase();
    if path.ends_with(".png") { "png" }
    else if path.ends_with(".jpg") || path.ends_with(".jpeg") { "jpg" }
    else if path.ends_with(".webp") { "webp" }
    else if path.ends_with(".gif") { "gif" }
    else if path.ends_with(".webm") {
        "webm"
    } else if path.ends_with(".mov") {
        "mov"
    } else if path.ends_with(".mkv") {
        "mkv"
    } else if path.ends_with(".avi") {
        "avi"
    } else {
        "mp4"
    }
}

fn normalize_input(raw: &str) -> Result<String, String> {
    let input = decode_file_url(raw.trim())?;
    if input.is_empty() {
        return Err("时间线片段缺少视频源".to_string());
    }
    if is_remote_http_url(&input) {
        return Ok(input);
    }
    let path = PathBuf::from(&input);
    if !path.is_file() {
        return Err(format!("找不到时间线源视频: {}", path.display()));
    }
    Ok(path.to_string_lossy().to_string())
}

async fn stream_remote_video_to_file(
    url: &str,
    dest: &Path,
    accept_invalid_certs: bool,
) -> Result<(), String> {
    let client = if accept_invalid_certs {
        http_clients::shared_insecure()
    } else {
        http_clients::shared()
    };
    let mut request = client
        .get(url)
        .timeout(std::time::Duration::from_secs(600))
        .header(
            reqwest::header::USER_AGENT,
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        );
    if let Ok(parsed) = reqwest::Url::parse(url) {
        let origin = format!("{}://{}/", parsed.scheme(), parsed.host_str().unwrap_or(""));
        request = request.header("Referer", origin);
    }
    let response = request
        .send()
        .await
        .map_err(|error| format!("请求失败: {error}"))?;
    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(format!(
            "HTTP {}: {}",
            status,
            body.chars().take(200).collect::<String>()
        ));
    }
    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|error| format!("创建下载目录失败: {error}"))?;
    }
    let mut file = tokio::fs::File::create(dest)
        .await
        .map_err(|error| format!("创建下载文件失败: {error}"))?;
    let mut stream = response.bytes_stream();
    let mut size: u64 = 0;
    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|error| format!("读取视频分块失败: {error}"))?;
        file.write_all(&bytes)
            .await
            .map_err(|error| format!("写入视频失败: {error}"))?;
        size += bytes.len() as u64;
    }
    file.flush()
        .await
        .map_err(|error| format!("保存视频失败: {error}"))?;
    if size == 0 {
        let _ = tokio::fs::remove_file(dest).await;
        return Err("下载结果为空".to_string());
    }
    Ok(())
}

async fn download_remote_video(url: &str, dest: &Path) -> Result<(), String> {
    match stream_remote_video_to_file(url, dest, false).await {
        Ok(()) => Ok(()),
        Err(first) => {
            log::warn!("[video_timeline_export] OSS download failed with strict TLS: {first}");
            stream_remote_video_to_file(url, dest, true)
                .await
                .map_err(|second| {
                    format!("下载 OSS 视频失败. Standard: {first}. Relaxed: {second}")
                })
        }
    }
}

/// OSS / HTTPS 源先落到临时文件，避免 FFmpeg 直拉图床时缺 Referer 或证书失败。
async fn materialize_remote_clips(
    args: &mut ExportVideoTimelineArgs,
    control: &ExportControl,
) -> Result<Option<PathBuf>, String> {
    let remote_indexes = args
        .clips
        .iter()
        .enumerate()
        .filter(|(_, clip)| is_remote_http_url(&clip.input))
        .map(|(index, _)| index)
        .collect::<Vec<_>>();
    if remote_indexes.is_empty() {
        return Ok(None);
    }

    let download_dir =
        std::env::temp_dir().join(format!("qdm_video_timeline_dl_{}", uuid::Uuid::new_v4()));
    tokio::fs::create_dir_all(&download_dir)
        .await
        .map_err(|error| format!("创建时间线下载目录失败: {error}"))?;

    let mut downloaded_by_url = HashMap::<String, PathBuf>::new();
    for (order, index) in remote_indexes.into_iter().enumerate() {
        let url = args.clips[index].input.trim().to_string();
        if let Some(existing) = downloaded_by_url.get(&url) {
            args.clips[index].input = existing.to_string_lossy().to_string();
            continue;
        }
        let dest = download_dir.join(format!("source-{order:04}.{}", remote_file_extension(&url)));
        let download = tokio::select! {
            result = download_remote_video(&url, &dest) => result,
            _ = control.wait_cancelled() => Err("导出已取消".into()),
        };
        if let Err(error) = download {
            let _ = tokio::fs::remove_dir_all(&download_dir).await;
            return Err(format!(
                "第 {} 个片段的云端视频下载失败: {error}",
                index + 1
            ));
        }
        downloaded_by_url.insert(url, dest.clone());
        args.clips[index].input = dest.to_string_lossy().to_string();
    }
    Ok(Some(download_dir))
}

fn stderr_tail(output: &Output) -> String {
    let text = String::from_utf8_lossy(&output.stderr);
    let mut lines = text.lines().rev().take(12).collect::<Vec<_>>();
    lines.reverse();
    lines.join("\n")
}

fn run_ffmpeg(ffmpeg: &Path, args: &[String], stage: &str) -> Result<(), String> {
    let output = Command::new(ffmpeg)
        .args(args)
        .output()
        .map_err(|error| format!("{stage}启动失败: {error}"))?;
    if output.status.success() {
        return Ok(());
    }
    Err(format!("{stage}失败\n{}", stderr_tail(&output)))
}

fn input_has_audio(ffmpeg: &Path, input: &str) -> bool {
    Command::new(ffmpeg)
        .args(["-hide_banner", "-i", input])
        .output()
        .map(|output| {
            String::from_utf8_lossy(&output.stderr)
                .lines()
                .any(|line| line.contains(" Audio: "))
        })
        .unwrap_or(false)
}

fn safe_remove_temporary_input_directory(raw: Option<&str>) {
    let Some(raw) = raw.map(str::trim).filter(|value| !value.is_empty()) else {
        return;
    };
    let path = PathBuf::from(raw);
    let Ok(temp_root) = std::env::temp_dir().canonicalize() else {
        return;
    };
    let Ok(candidate) = path.canonicalize() else {
        return;
    };
    let expected_prefix = candidate
        .file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.starts_with("qdm_export_assets_"))
        .unwrap_or(false);
    if expected_prefix && candidate.starts_with(temp_root) {
        let _ = fs::remove_dir_all(candidate);
    }
}

#[tauri::command]
pub fn cleanup_video_timeline_export_temp_dir(directory: String) {
    safe_remove_temporary_input_directory(Some(&directory));
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegCropVideoArgs {
    input: String,
    output_path: String,
    crop_x: u32,
    crop_y: u32,
    crop_w: u32,
    crop_h: u32,
    out_w: u32,
    out_h: u32,
    mirror: bool,
}

fn ffmpeg_crop_video_sync(args: FfmpegCropVideoArgs) -> Result<String, String> {
    let ffmpeg = find_ffmpeg_executable().ok_or_else(|| {
        "未找到 FFmpeg，无法按原时长裁剪（请安装到 C:\\ffmpeg 或加入 PATH）".to_string()
    })?;
    let input = normalize_input(&args.input)?;
    let output_path = PathBuf::from(args.output_path.trim());
    if output_path.as_os_str().is_empty() {
        return Err("裁剪输出路径无效".to_string());
    }
    if let Some(parent) = output_path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent).map_err(|error| format!("创建裁剪目录失败: {error}"))?;
    }

    let even_side = |value: u32| {
        let v = value.max(2);
        v - (v % 2)
    };
    let crop_w = even_side(args.crop_w);
    let crop_h = even_side(args.crop_h);
    let out_w = even_side(args.out_w);
    let out_h = even_side(args.out_h);
    let mut filters = vec![format!(
        "crop={crop_w}:{crop_h}:{}:{}",
        args.crop_x, args.crop_y
    )];
    if out_w != crop_w || out_h != crop_h {
        filters.push(format!("scale={out_w}:{out_h}"));
    }
    if args.mirror {
        filters.push("hflip".to_string());
    }

    let has_audio = input_has_audio(&ffmpeg, &input);
    let mut command_args = vec![
        "-y".to_string(),
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-i".to_string(),
        input.clone(),
        "-vf".to_string(),
        filters.join(","),
        "-c:v".to_string(),
        "libx264".to_string(),
        "-preset".to_string(),
        "veryfast".to_string(),
        "-crf".to_string(),
        "20".to_string(),
        "-pix_fmt".to_string(),
        "yuv420p".to_string(),
    ];
    if has_audio {
        command_args.extend(["-c:a".to_string(), "copy".to_string()]);
    } else {
        command_args.push("-an".to_string());
    }
    command_args.extend([
        "-movflags".to_string(),
        "+faststart".to_string(),
        output_path.to_string_lossy().to_string(),
    ]);

    match run_ffmpeg(&ffmpeg, &command_args, "视频宽高裁剪") {
        Ok(()) => {}
        Err(first) if has_audio => {
            let mut retry = command_args.clone();
            if let Some(index) = retry.iter().position(|item| item == "-c:a") {
                retry[index + 1] = "aac".to_string();
            }
            run_ffmpeg(&ffmpeg, &retry, "视频宽高裁剪").map_err(|second| {
                format!("{first}\n回退重编码音轨仍失败: {second}")
            })?;
        }
        Err(error) => return Err(error),
    }

    if !output_path.is_file() {
        return Err("裁剪结果未生成".to_string());
    }
    Ok(output_path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn ffmpeg_crop_video(args: FfmpegCropVideoArgs) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || ffmpeg_crop_video_sync(args))
        .await
        .map_err(|error| format!("宽高裁剪任务异常: {error}"))?
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegTrimVideoArgs {
    input: String,
    output_path: String,
    start: f64,
    end: f64,
}

fn ffmpeg_trim_video_sync(args: FfmpegTrimVideoArgs) -> Result<String, String> {
    let ffmpeg = find_ffmpeg_executable().ok_or_else(|| {
        "未找到 FFmpeg，无法裁剪视频长度（请安装到 C:\\ffmpeg 或加入 PATH）".to_string()
    })?;
    let input = normalize_input(&args.input)?;
    let output_path = PathBuf::from(args.output_path.trim());
    if output_path.as_os_str().is_empty() {
        return Err("裁剪输出路径无效".to_string());
    }
    if let Some(parent) = output_path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent).map_err(|error| format!("创建裁剪目录失败: {error}"))?;
    }

    let start = args.start.max(0.0);
    let end = args.end.max(start + MIN_CLIP_SECONDS);
    let duration = (end - start).max(MIN_CLIP_SECONDS);
    let has_audio = input_has_audio(&ffmpeg, &input);
    let mut command_args = vec![
        "-y".to_string(),
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-i".to_string(),
        input.clone(),
        "-ss".to_string(),
        format!("{start:.3}"),
        "-t".to_string(),
        format!("{duration:.3}"),
        "-c:v".to_string(),
        "libx264".to_string(),
        "-preset".to_string(),
        "veryfast".to_string(),
        "-crf".to_string(),
        "18".to_string(),
        "-pix_fmt".to_string(),
        "yuv420p".to_string(),
    ];
    if has_audio {
        command_args.extend(["-c:a".to_string(), "copy".to_string()]);
    } else {
        command_args.push("-an".to_string());
    }
    command_args.extend([
        "-movflags".to_string(),
        "+faststart".to_string(),
        output_path.to_string_lossy().to_string(),
    ]);

    match run_ffmpeg(&ffmpeg, &command_args, "视频长度裁剪") {
        Ok(()) => {}
        Err(first) if has_audio => {
            let mut retry = command_args.clone();
            if let Some(index) = retry.iter().position(|item| item == "-c:a") {
                retry[index + 1] = "aac".to_string();
            }
            run_ffmpeg(&ffmpeg, &retry, "视频长度裁剪").map_err(|second| {
                format!("{first}\n回退重编码音轨仍失败: {second}")
            })?;
        }
        Err(error) => return Err(error),
    }

    if !output_path.is_file() {
        return Err("裁剪结果未生成".to_string());
    }
    Ok(output_path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn ffmpeg_trim_video(args: FfmpegTrimVideoArgs) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || ffmpeg_trim_video_sync(args))
        .await
        .map_err(|error| format!("长度裁剪任务异常: {error}"))?
}

fn ffmpeg_reverse_video_sync(args: FfmpegTrimVideoArgs) -> Result<String, String> {
    let ffmpeg = find_ffmpeg_executable().ok_or_else(|| {
        "未找到 FFmpeg，无法倒序视频（请安装到 C:\\ffmpeg 或加入 PATH）".to_string()
    })?;
    let input = normalize_input(&args.input)?;
    let output_path = PathBuf::from(args.output_path.trim());
    if output_path.as_os_str().is_empty() {
        return Err("倒序输出路径无效".to_string());
    }
    if let Some(parent) = output_path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent).map_err(|error| format!("创建倒序目录失败: {error}"))?;
    }

    let start = args.start.max(0.0);
    let end = args.end.max(start + MIN_CLIP_SECONDS);
    let duration = (end - start).max(MIN_CLIP_SECONDS);
    let has_audio = input_has_audio(&ffmpeg, &input);
    let mut command_args = vec![
        "-y".to_string(),
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-i".to_string(),
        input.clone(),
        "-ss".to_string(),
        format!("{start:.3}"),
        "-t".to_string(),
        format!("{duration:.3}"),
        "-vf".to_string(),
        "reverse".to_string(),
        "-c:v".to_string(),
        "libx264".to_string(),
        "-preset".to_string(),
        "veryfast".to_string(),
        "-crf".to_string(),
        "18".to_string(),
        "-pix_fmt".to_string(),
        "yuv420p".to_string(),
    ];
    if has_audio {
        command_args.extend([
            "-af".to_string(),
            "areverse".to_string(),
            "-c:a".to_string(),
            "aac".to_string(),
        ]);
    } else {
        command_args.push("-an".to_string());
    }
    command_args.extend([
        "-movflags".to_string(),
        "+faststart".to_string(),
        output_path.to_string_lossy().to_string(),
    ]);

    match run_ffmpeg(&ffmpeg, &command_args, "视频倒序") {
        Ok(()) => {}
        Err(first) if has_audio => {
            let mut retry = command_args.clone();
            if let Some(index) = retry.iter().position(|item| item == "-af") {
                retry.remove(index + 1);
                retry.remove(index);
            }
            if let Some(index) = retry.iter().position(|item| item == "-c:a") {
                retry.remove(index + 1);
                retry.remove(index);
            }
            retry.insert(
                retry
                    .iter()
                    .position(|item| item == "-movflags")
                    .unwrap_or(retry.len() - 1),
                "-an".to_string(),
            );
            run_ffmpeg(&ffmpeg, &retry, "视频倒序").map_err(|second| {
                format!("{first}\n回退无音轨倒序仍失败: {second}")
            })?;
        }
        Err(error) => return Err(error),
    }

    if !output_path.is_file() {
        return Err("倒序结果未生成".to_string());
    }
    Ok(output_path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn ffmpeg_reverse_video(args: FfmpegTrimVideoArgs) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || ffmpeg_reverse_video_sync(args))
        .await
        .map_err(|error| format!("视频倒序任务异常: {error}"))?
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegExtractAudioArgs {
    input: String,
    output_path: String,
    start: f64,
    end: f64,
}

fn ffmpeg_extract_audio_sync(args: FfmpegExtractAudioArgs) -> Result<String, String> {
    let ffmpeg = find_ffmpeg_executable().ok_or_else(|| {
        "未找到 FFmpeg，无法提取音频（请安装到 C:\\ffmpeg 或加入 PATH）".to_string()
    })?;
    let input = normalize_input(&args.input)?;
    let output_path = PathBuf::from(args.output_path.trim());
    if output_path.as_os_str().is_empty() {
        return Err("音频输出路径无效".to_string());
    }
    if let Some(parent) = output_path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent).map_err(|error| format!("创建音频输出目录失败: {error}"))?;
    }
    if !input_has_audio(&ffmpeg, &input) {
        return Err("该视频没有音频轨道".to_string());
    }

    let start = args.start.max(0.0);
    let end = args.end.max(start + MIN_CLIP_SECONDS);
    let duration = (end - start).max(MIN_CLIP_SECONDS);
    let prefer_mp3 = output_path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("mp3"))
        .unwrap_or(true);

    let mut command_args = vec![
        "-y".to_string(),
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-i".to_string(),
        input,
        "-ss".to_string(),
        format!("{start:.3}"),
        "-t".to_string(),
        format!("{duration:.3}"),
        "-vn".to_string(),
        "-map".to_string(),
        "0:a:0".to_string(),
    ];
    if prefer_mp3 {
        command_args.extend([
            "-c:a".to_string(),
            "libmp3lame".to_string(),
            "-b:a".to_string(),
            "192k".to_string(),
        ]);
    } else {
        command_args.extend(["-c:a".to_string(), "pcm_s16le".to_string()]);
    }
    command_args.push(output_path.to_string_lossy().to_string());

    match run_ffmpeg(&ffmpeg, &command_args, "提取音频") {
        Ok(()) => {}
        Err(first) if prefer_mp3 => {
            let mut retry = command_args.clone();
            if let Some(index) = retry.iter().position(|item| item == "-c:a") {
                retry[index + 1] = "mp3".to_string();
                if let Some(bitrate_index) = retry.iter().position(|item| item == "-b:a") {
                    retry[bitrate_index] = "-b:a".to_string();
                }
            }
            run_ffmpeg(&ffmpeg, &retry, "提取音频").map_err(|second| {
                format!("{first}\n回退内置 mp3 编码器仍失败: {second}")
            })?;
        }
        Err(error) => return Err(error),
    }

    if !output_path.is_file() {
        return Err("音频提取结果未生成".to_string());
    }
    Ok(output_path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn ffmpeg_extract_audio(args: FfmpegExtractAudioArgs) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || ffmpeg_extract_audio_sync(args))
        .await
        .map_err(|error| format!("提取音频任务异常: {error}"))?
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegCompressVideoArgs {
    input: String,
    output_path: String,
    width: u32,
    height: u32,
    fps: Option<f64>,
}

fn ffmpeg_compress_video_sync(args: FfmpegCompressVideoArgs) -> Result<String, String> {
    let ffmpeg = find_ffmpeg_executable().ok_or_else(|| {
        "未找到 FFmpeg，无法压缩视频（请安装到 C:\\ffmpeg 或加入 PATH）".to_string()
    })?;
    let input = normalize_input(&args.input)?;
    let output_path = PathBuf::from(args.output_path.trim());
    if output_path.as_os_str().is_empty() {
        return Err("压缩输出路径无效".to_string());
    }
    if let Some(parent) = output_path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent).map_err(|error| format!("创建压缩目录失败: {error}"))?;
    }

    let even_side = |value: u32| {
        let v = value.max(2);
        v - (v % 2)
    };
    let out_w = even_side(args.width);
    let out_h = even_side(args.height);
    let mut filters = Vec::new();
    if let Some(fps) = args.fps.filter(|value| *value > 0.0) {
        filters.push(format!("fps={fps}"));
    }
    filters.push(format!(
        "scale={out_w}:{out_h}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1"
    ));

    let has_audio = input_has_audio(&ffmpeg, &input);
    let mut command_args = vec![
        "-y".to_string(),
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-i".to_string(),
        input.clone(),
        "-vf".to_string(),
        filters.join(","),
        "-c:v".to_string(),
        "libx264".to_string(),
        "-preset".to_string(),
        "veryfast".to_string(),
        "-crf".to_string(),
        "24".to_string(),
        "-pix_fmt".to_string(),
        "yuv420p".to_string(),
    ];
    if has_audio {
        command_args.extend(["-c:a".to_string(), "copy".to_string()]);
    } else {
        command_args.push("-an".to_string());
    }
    command_args.extend([
        "-movflags".to_string(),
        "+faststart".to_string(),
        output_path.to_string_lossy().to_string(),
    ]);

    match run_ffmpeg(&ffmpeg, &command_args, "视频压缩") {
        Ok(()) => {}
        Err(first) if has_audio => {
            let mut retry = command_args.clone();
            if let Some(index) = retry.iter().position(|item| item == "-c:a") {
                retry[index + 1] = "aac".to_string();
            }
            run_ffmpeg(&ffmpeg, &retry, "视频压缩").map_err(|second| {
                format!("{first}\n回退重编码音轨仍失败: {second}")
            })?;
        }
        Err(error) => return Err(error),
    }

    if !output_path.is_file() {
        return Err("压缩结果未生成".to_string());
    }
    Ok(output_path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn ffmpeg_compress_video(args: FfmpegCompressVideoArgs) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || ffmpeg_compress_video_sync(args))
        .await
        .map_err(|error| format!("视频压缩任务异常: {error}"))?
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegLutVideoArgs {
    input: String,
    output_path: String,
    cube_path: Option<String>,
    strength: f32,
    brightness: f32,
    contrast: f32,
    saturation: f32,
    gamma: f32,
    vignette: f32,
}

fn escape_ffmpeg_filter_path(path: &str) -> String {
    path.replace('\\', "/")
        .replace(':', "\\:")
        .replace('\'', "\\'")
}

fn ffmpeg_lut_video_sync(args: FfmpegLutVideoArgs) -> Result<String, String> {
    let ffmpeg = find_ffmpeg_executable().ok_or_else(|| {
        "未找到 FFmpeg，无法对视频应用 LUT（请安装到 C:\\ffmpeg 或加入 PATH）".to_string()
    })?;
    let input = normalize_input(&args.input)?;
    let output_path = PathBuf::from(args.output_path.trim());
    if output_path.as_os_str().is_empty() {
        return Err("调色输出路径无效".to_string());
    }
    if let Some(parent) = output_path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent).map_err(|error| format!("创建调色目录失败: {error}"))?;
    }

    let mut chain: Vec<String> = Vec::new();
    let strength = args.strength.clamp(0.0, 100.0) / 100.0;
    let mut prefix = String::new();
    if let Some(cube) = args
        .cube_path
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        let cube_path = PathBuf::from(cube);
        if !cube_path.is_file() {
            return Err(format!("找不到 LUT 文件: {}", cube_path.display()));
        }
        let escaped = escape_ffmpeg_filter_path(&cube_path.to_string_lossy());
        let lut = format!("lut3d=file='{escaped}':interp=tetrahedral");
        if strength >= 0.999 {
            chain.push(lut);
        } else if strength > 0.001 {
            prefix = format!(
                "split[o][l];[l]{lut}[g];[o][g]blend=all_expr='A*(1-{strength})+B*{strength}'[m];[m]"
            );
        }
    }

    let brightness = args.brightness.clamp(-1.0, 1.0);
    let contrast = if args.contrast <= 0.0 { 1.0 } else { args.contrast.clamp(0.1, 3.0) };
    let saturation = args.saturation.clamp(0.0, 3.0);
    let gamma = if args.gamma <= 0.0 { 1.0 } else { args.gamma.clamp(0.1, 3.0) };
    if brightness.abs() > 0.002 || (contrast - 1.0).abs() > 0.002 || (saturation - 1.0).abs() > 0.002 || (gamma - 1.0).abs() > 0.002 {
        chain.push(format!(
            "eq=brightness={brightness:.4}:contrast={contrast:.4}:saturation={saturation:.4}:gamma={gamma:.4}"
        ));
    }
    if args.vignette.abs() > 0.01 {
        let angle = (0.4 + args.vignette.abs() * 0.7).clamp(0.2, 1.4);
        chain.push(format!("vignette=angle={angle:.3}"));
    }
    if prefix.is_empty() && chain.is_empty() {
        return Err("没有可应用的调色参数".to_string());
    }
    if chain.is_empty() {
        chain.push("null".to_string());
    }
    let filter = format!("{prefix}{}", chain.join(","));

    let has_audio = input_has_audio(&ffmpeg, &input);
    let uses_labels = filter.contains('[');
    let mut command_args = vec![
        "-y".to_string(),
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-i".to_string(),
        input.clone(),
        if uses_labels { "-filter_complex".to_string() } else { "-vf".to_string() },
        filter,
        "-c:v".to_string(),
        "libx264".to_string(),
        "-preset".to_string(),
        "veryfast".to_string(),
        "-crf".to_string(),
        "18".to_string(),
        "-pix_fmt".to_string(),
        "yuv420p".to_string(),
    ];
    if has_audio {
        command_args.extend(["-c:a".to_string(), "copy".to_string()]);
    } else {
        command_args.push("-an".to_string());
    }
    command_args.extend([
        "-movflags".to_string(),
        "+faststart".to_string(),
        output_path.to_string_lossy().to_string(),
    ]);

    match run_ffmpeg(&ffmpeg, &command_args, "视频 LUT 调色") {
        Ok(()) => {}
        Err(first) if has_audio => {
            let mut retry = command_args.clone();
            if let Some(index) = retry.iter().position(|item| item == "-c:a") {
                retry[index + 1] = "aac".to_string();
            }
            run_ffmpeg(&ffmpeg, &retry, "视频 LUT 调色").map_err(|second| {
                format!("{first}\n回退重编码音轨仍失败: {second}")
            })?;
        }
        Err(error) => return Err(error),
    }

    if !output_path.is_file() {
        return Err("调色结果未生成".to_string());
    }
    Ok(output_path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn ffmpeg_lut_video(args: FfmpegLutVideoArgs) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || ffmpeg_lut_video_sync(args))
        .await
        .map_err(|error| format!("视频调色任务异常: {error}"))?
}

fn export_video_timeline_controlled(
    args: &ExportVideoTimelineArgs,
    control: &ExportControl,
) -> Result<ExportVideoTimelineResult, String> {
    control.check()?;
    if args.clips.is_empty() {
        return Err("时间线中没有可导出的片段".to_string());
    }
    let ffmpeg = find_ffmpeg_executable().ok_or_else(|| {
        "未找到 FFmpeg，无法合并时间线（请安装到 C:\\ffmpeg 或加入 PATH）".to_string()
    })?;

    let output_path = PathBuf::from(args.output_path.trim());
    if output_path.as_os_str().is_empty() {
        return Err("没有选择导出位置".to_string());
    }
    let output_parent = output_path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .ok_or_else(|| "导出路径无效".to_string())?;
    fs::create_dir_all(output_parent).map_err(|error| format!("创建导出目录失败: {error}"))?;

    let (width, height) = export_dimensions(args.target_width, args.target_height);
    let work_dir =
        std::env::temp_dir().join(format!("qdm_video_timeline_{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&work_dir).map_err(|error| format!("创建时间线临时目录失败: {error}"))?;
    let partial_output = output_parent.join(format!(".qdm-timeline-{}.mp4", uuid::Uuid::new_v4()));

    let export_result = (|| {
        let mut total_duration = 0.0_f64;
        let expected_duration: f64 = args.clips.iter().map(|clip| clip.source_end - clip.source_start).sum();
        if !expected_duration.is_finite() || expected_duration <= 0.0 { return Err("时间线时长无效".into()); }
        let mut probe_cache = HashMap::new();
        let video_filter = if args.object_fit.as_deref() == Some("cover") {
            format!("scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},setsar=1,fps=30,setpts=PTS-STARTPTS")
        } else {
            format!("scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,setpts=PTS-STARTPTS")
        };

        for (index, clip) in args.clips.iter().enumerate() {
            control.check()?;
            if clip.source_start < 0.0 || !clip.source_start.is_finite() || !clip.source_end.is_finite() {
                return Err(format!("第 {} 个片段的时间范围无效", index + 1));
            }
            let source_start = clip.source_start.max(0.0);
            let duration = clip.source_end - source_start;
            if duration < MIN_CLIP_SECONDS {
                return Err(format!("第 {} 个片段过短，无法导出", index + 1));
            }
            let input = normalize_input(&clip.input)?;
            let segment_path = work_dir.join(format!("segment-{index:04}.mp4"));
            if output_path.exists() && fs::canonicalize(&input).ok() == fs::canonicalize(&output_path).ok() { return Err("导出位置不能覆盖时间线源素材".into()); }
            let is_image = clip.kind.as_deref() == Some("image");
            let info = if let Some(info) = probe_cache.get(&input) { *info } else {
                let info = timeline_input_info(&ffmpeg, &input)?;
                probe_cache.insert(input.clone(), info); info
            };
            if !is_image && info.1.is_some_and(|length| clip.source_end > length + 0.075) { return Err(format!("第 {} 个片段超出源视频时长", index + 1)); }
            let has_audio = info.0 && !is_image && !args.muted;
            let start_arg = format!("{source_start:.6}");
            let duration_arg = format!("{duration:.6}");

            let mut command_args = vec![
                "-y".to_string(),
                "-hide_banner".to_string(),
                "-loglevel".to_string(),
                "error".to_string(),
            ];
            if is_image {
                command_args.extend(["-loop".into(), "1".into(), "-framerate".into(), "30".into()]);
            } else {
                command_args.extend(["-ss".into(), start_arg]);
            }
            command_args.extend(["-t".into(), duration_arg.clone(), "-i".into(), input]);
            if !has_audio {
                command_args.extend([
                    "-f".to_string(),
                    "lavfi".to_string(),
                    "-t".to_string(),
                    duration_arg.clone(),
                    "-i".to_string(),
                    "anullsrc=channel_layout=stereo:sample_rate=48000".to_string(),
                ]);
            }
            command_args.extend([
                "-map".to_string(),
                "0:v:0".to_string(),
                "-map".to_string(),
                if has_audio { "0:a:0" } else { "1:a:0" }.to_string(),
                "-vf".to_string(),
                video_filter.clone(),
            ]);
            if has_audio {
                command_args.extend([
                    "-af".to_string(),
                    "aresample=48000:async=1:first_pts=0,apad".to_string(),
                ]);
            }
            command_args.extend([
                "-t".to_string(),
                duration_arg,
                "-c:v".to_string(),
                "libx264".to_string(),
                "-preset".to_string(),
                "veryfast".to_string(),
                "-crf".to_string(),
                "20".to_string(),
                "-pix_fmt".to_string(),
                "yuv420p".to_string(),
                "-c:a".to_string(),
                "aac".to_string(),
                "-ar".to_string(),
                "48000".to_string(),
                "-ac".to_string(),
                "2".to_string(),
                "-b:a".to_string(),
                "160k".to_string(),
                "-video_track_timescale".to_string(),
                "90000".to_string(),
                segment_path.to_string_lossy().to_string(),
            ]);
            run_timeline_ffmpeg(&ffmpeg, &command_args, &format!("正在处理第 {} / {} 个片段", index + 1, args.clips.len()), "rendering", control,
                5.0 + 90.0 * total_duration / expected_duration, 90.0 * duration / expected_duration, duration)?;
            total_duration += duration;
        }

        let concat_path = work_dir.join("concat.txt");
        let concat_body = (0..args.clips.len())
            .map(|index| format!("file 'segment-{index:04}.mp4'\nduration {:.6}", args.clips[index].source_end - args.clips[index].source_start))
            .collect::<Vec<_>>()
            .join("\n");
        fs::write(&concat_path, concat_body)
            .map_err(|error| format!("写入合并清单失败: {error}"))?;
        let concat_args = vec![
            "-y".to_string(),
            "-hide_banner".to_string(),
            "-loglevel".to_string(),
            "error".to_string(),
            "-f".to_string(),
            "concat".to_string(),
            "-safe".to_string(),
            "0".to_string(),
            "-i".to_string(),
            concat_path.to_string_lossy().to_string(),
            "-t".to_string(),
            format!("{total_duration:.6}"),
            "-c".to_string(),
            "copy".to_string(),
            "-movflags".to_string(),
            "+faststart".to_string(),
            partial_output.to_string_lossy().to_string(),
        ];
        run_timeline_ffmpeg(&ffmpeg, &concat_args, "正在封装 MP4…", "packaging", control, 95.0, 4.0, total_duration)?;
        control.check()?;

        let backup = output_parent.join(format!(".qdm-timeline-backup-{}.mp4", uuid::Uuid::new_v4()));
        let replacing = output_path.exists();
        if replacing { fs::rename(&output_path, &backup).map_err(|error| format!("无法替换已有文件: {error}"))?; }
        if let Err(error) = fs::rename(&partial_output, &output_path) {
            if replacing { let _ = fs::rename(&backup, &output_path); }
            return Err(format!("保存导出视频失败: {error}"));
        }
        if replacing { let _ = fs::remove_file(&backup); }
        let metadata =
            fs::metadata(&output_path).map_err(|error| format!("读取导出文件失败: {error}"))?;
        Ok(ExportVideoTimelineResult {
            output_path: output_path.to_string_lossy().to_string(),
            file_name: output_path
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("timeline.mp4")
                .to_string(),
            clip_count: args.clips.len(),
            duration_seconds: total_duration,
            size: metadata.len(),
            width,
            height,
        })
    })();

    let _ = fs::remove_dir_all(&work_dir);
    if export_result.is_err() {
        let _ = fs::remove_file(&partial_output);
    }
    export_result
}

#[tauri::command]
pub async fn export_video_timeline(
    mut args: ExportVideoTimelineArgs,
    on_progress: tauri::ipc::Channel<TimelineExportProgress>,
) -> Result<ExportVideoTimelineResult, String> {
    let job_id = args.job_id.clone().unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    let control = ExportControl { cancelled: Arc::new(AtomicBool::new(false)), channel: Some(on_progress) };
    {
        let mut jobs = EXPORT_JOBS.get_or_init(Default::default).lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if !jobs.is_empty() { return Err("已有时间线正在导出，请等待完成或取消后再试".into()); }
        jobs.insert(job_id.clone(), control.cancelled.clone());
    }
    control.emit("preparing", 0.0, "正在读取原始素材…");
    let temporary_input_directory = args.temporary_input_directory.clone();
    let mut downloaded_dir = None;
    let result = async {
        downloaded_dir = materialize_remote_clips(&mut args, &control).await?;
        control.check()?;
        let render_control = control.clone();
        tauri::async_runtime::spawn_blocking(move || export_video_timeline_controlled(&args, &render_control))
            .await.map_err(|error| format!("时间线导出任务异常: {error}"))?
    }.await;
    safe_remove_temporary_input_directory(temporary_input_directory.as_deref());
    if let Some(dir) = downloaded_dir { let _ = tokio::fs::remove_dir_all(&dir).await; }
    EXPORT_JOBS.get_or_init(Default::default).lock().unwrap_or_else(|poisoned| poisoned.into_inner()).remove(&job_id);
    result
}

#[cfg(test)]
fn export_video_timeline_sync(args: &ExportVideoTimelineArgs) -> Result<ExportVideoTimelineResult, String> {
    export_video_timeline_controlled(args, &ExportControl::default())
}

#[cfg(test)]
mod tests {
    use super::{
        even_dimension, export_dimensions, export_video_timeline_sync, find_ffmpeg_executable,
        run_ffmpeg, ExportVideoTimelineArgs, VideoTimelineExportClip,
    };
    use std::fs;

    #[test]
    fn export_dimensions_are_even_and_bounded() {
        assert_eq!(even_dimension(721, 720), 720);
        assert_eq!(even_dimension(0, 720), 720);
        assert_eq!(even_dimension(9999, 720), 3840);
        assert_eq!(export_dimensions(7680, 4320), (3840, 2160));
    }

    #[test]
    fn remote_file_extension_keeps_video_suffix_and_strips_query() {
        assert_eq!(
            super::remote_file_extension("https://cdn.example.com/a/clip.webm?Expires=1"),
            "webm"
        );
        assert_eq!(
            super::remote_file_extension("https://oss.example.com/videos/out.mp4#frag"),
            "mp4"
        );
        assert_eq!(
            super::remote_file_extension("https://oss.example.com/raw"),
            "mp4"
        );
    }

    #[test]
    fn merges_trimmed_clips_with_and_without_audio_when_ffmpeg_is_available() {
        let Some(ffmpeg) = find_ffmpeg_executable() else {
            return;
        };
        let test_dir =
            std::env::temp_dir().join(format!("qdm_video_timeline_test_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&test_dir).expect("create test directory");
        let source_a = test_dir.join("source-a.mp4");
        let source_b = test_dir.join("source-b.mp4");
        let output = test_dir.join("merged.mp4");

        let source_a_args = vec![
            "-y".into(),
            "-hide_banner".into(),
            "-loglevel".into(),
            "error".into(),
            "-f".into(),
            "lavfi".into(),
            "-i".into(),
            "color=c=red:s=320x240:r=30:d=2".into(),
            "-f".into(),
            "lavfi".into(),
            "-i".into(),
            "sine=frequency=440:sample_rate=48000:duration=2".into(),
            "-c:v".into(),
            "libx264".into(),
            "-pix_fmt".into(),
            "yuv420p".into(),
            "-c:a".into(),
            "aac".into(),
            source_a.to_string_lossy().to_string(),
        ];
        let source_b_args = vec![
            "-y".into(),
            "-hide_banner".into(),
            "-loglevel".into(),
            "error".into(),
            "-f".into(),
            "lavfi".into(),
            "-i".into(),
            "color=c=blue:s=240x320:r=30:d=2".into(),
            "-c:v".into(),
            "libx264".into(),
            "-pix_fmt".into(),
            "yuv420p".into(),
            source_b.to_string_lossy().to_string(),
        ];

        let result = (|| {
            run_ffmpeg(&ffmpeg, &source_a_args, "生成有声测试视频")?;
            run_ffmpeg(&ffmpeg, &source_b_args, "生成无声测试视频")?;
            export_video_timeline_sync(&ExportVideoTimelineArgs {
                clips: vec![
                    VideoTimelineExportClip {
                        input: source_a.to_string_lossy().to_string(),
                        source_start: 0.4,
                        source_end: 1.5,
                        kind: None,
                    },
                    VideoTimelineExportClip {
                        input: source_b.to_string_lossy().to_string(),
                        source_start: 0.2,
                        source_end: 1.1,
                        kind: None,
                    },
                ],
                output_path: output.to_string_lossy().to_string(),
                target_width: 320,
                target_height: 240,
                temporary_input_directory: None,
                muted: false,
                object_fit: None,
                job_id: None,
            })
        })();

        let cleanup = || {
            let _ = fs::remove_dir_all(&test_dir);
        };
        match result {
            Ok(result) => {
                assert_eq!(result.clip_count, 2);
                assert!((result.duration_seconds - 2.0).abs() < 0.001);
                assert!(result.size > 0);
                let probe = std::process::Command::new(&ffmpeg)
                    .args(["-hide_banner", "-i", &result.output_path])
                    .output()
                    .expect("probe merged timeline");
                let stderr = String::from_utf8_lossy(&probe.stderr);
                assert!(stderr.contains("Video: h264"));
                assert!(stderr.contains("Audio: aac"));
                cleanup();
            }
            Err(error) => {
                cleanup();
                panic!("timeline smoke export failed: {error}");
            }
        }
    }
    #[test]
    fn exports_stills_and_muted_video_and_cancels_without_partial_output() {
        let ffmpeg = find_ffmpeg_executable().expect("FFmpeg is required for the timeline native regression");
        let directory = std::env::temp_dir().join(format!("qdm_timeline_export_regression_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&directory).unwrap();
        let image = directory.join("still.png");
        let video = directory.join("video.mp4");
        run_ffmpeg(&ffmpeg, &vec!["-y".into(), "-f".into(), "lavfi".into(), "-i".into(), "color=c=yellow:s=320x240".into(), "-frames:v".into(), "1".into(), image.to_string_lossy().to_string()], "generate still").unwrap();
        run_ffmpeg(&ffmpeg, &vec!["-y".into(), "-f".into(), "lavfi".into(), "-i".into(), "color=c=blue:s=240x320:r=30:d=2".into(), "-f".into(), "lavfi".into(), "-i".into(), "sine=frequency=440:sample_rate=48000:duration=2".into(), "-c:v".into(), "libx264".into(), "-pix_fmt".into(), "yuv420p".into(), "-c:a".into(), "aac".into(), video.to_string_lossy().to_string()], "generate video").unwrap();
        let output = directory.join("mixed-muted.mp4");
        let mut args = ExportVideoTimelineArgs {
            clips: vec![
                VideoTimelineExportClip { input: image.to_string_lossy().to_string(), source_start: 0.0, source_end: 0.7, kind: Some("image".into()) },
                VideoTimelineExportClip { input: video.to_string_lossy().to_string(), source_start: 0.3, source_end: 1.3, kind: None },
            ], output_path: output.to_string_lossy().to_string(), target_width: 320, target_height: 240, temporary_input_directory: None, muted: true, object_fit: None, job_id: None,
        };
        let result = export_video_timeline_sync(&args).unwrap();
        assert!((result.duration_seconds - 1.7).abs() < 0.001);
        assert_eq!((result.width, result.height), (320, 240));
        let probe = super::timeline_input_info(&ffmpeg, &result.output_path).unwrap();
        assert!((probe.1.unwrap() - 1.7).abs() <= 0.04, "output duration: {:?}", probe.1);
        let volume = super::timeline_command(&ffmpeg).args(["-hide_banner", "-i", &result.output_path, "-af", "volumedetect", "-f", "null", "-"]).output().unwrap();
        assert!(String::from_utf8_lossy(&volume.stderr).contains("max_volume: -91.0 dB") || String::from_utf8_lossy(&volume.stderr).contains("max_volume: -inf dB"), "muted output must contain silence");
        args.clips[1].source_end = 99.0;
        args.output_path = directory.join("out-of-bounds.mp4").to_string_lossy().to_string();
        assert!(export_video_timeline_sync(&args).unwrap_err().contains("超出源视频时长"));
        assert!(!std::path::Path::new(&args.output_path).exists());
        let original_size = fs::metadata(&video).unwrap().len();
        args.clips[1].source_end = 1.3;
        args.output_path = video.to_string_lossy().to_string();
        assert!(export_video_timeline_sync(&args).unwrap_err().contains("不能覆盖时间线源素材"));
        assert_eq!(fs::metadata(&video).unwrap().len(), original_size);
        args.clips.truncate(1); args.clips[0].source_end = 600.0;
        args.target_width = 1920; args.target_height = 1080;
        args.output_path = directory.join("cancelled.mp4").to_string_lossy().to_string();
        let control = super::ExportControl::default();
        let flag = control.cancelled.clone();
        let cancel = std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_millis(400)); flag.store(true, std::sync::atomic::Ordering::Relaxed); });
        let started = std::time::Instant::now();
        assert_eq!(super::export_video_timeline_controlled(&args, &control).unwrap_err(), "导出已取消");
        cancel.join().unwrap();
        assert!(started.elapsed().as_secs() < 5);
        assert!(!std::path::Path::new(&args.output_path).exists());
        assert!(!fs::read_dir(&directory).unwrap().filter_map(Result::ok).any(|entry| entry.file_name().to_string_lossy().starts_with(".qdm-timeline-")));
        if let Ok(proof_dir) = std::env::var("TIMELINE_EXPORT_PROOF_DIR") {
            fs::create_dir_all(&proof_dir).unwrap();
            fs::copy(&output, std::path::Path::new(&proof_dir).join("native-mixed-muted.mp4")).unwrap();
        }
        fs::remove_dir_all(directory).unwrap();
    }

}

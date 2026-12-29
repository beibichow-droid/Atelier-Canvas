//! Shared media types and file transport for the official dreamina-canvas CLI.
use base64::Engine;
use futures_util::StreamExt;
use serde_json::{json, Value};
use std::{path::{Path, PathBuf}, time::Duration};
use tokio::{io::AsyncWriteExt, process::Command};
use uuid::Uuid;

#[derive(Debug)]
pub struct JimengCliError {
    pub message: String,
    pub status: u16,
}

impl JimengCliError {
    pub(crate) fn bad_request(msg: impl Into<String>) -> Self {
        Self {
            message: msg.into(),
            status: 400,
        }
    }
    pub(crate) fn gateway(msg: impl Into<String>) -> Self {
        Self {
            message: msg.into(),
            status: 502,
        }
    }
    pub(crate) fn timeout(msg: impl Into<String>) -> Self {
        Self {
            message: msg.into(),
            status: 504,
        }
    }
}

pub fn output_dir() -> PathBuf {
    std::env::temp_dir().join("jianyiban_jimeng_output")
}

pub fn ensure_output_dir() -> std::io::Result<PathBuf> {
    let dir = output_dir();
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

pub(super) fn find_in_path(exe_names: &[&str]) -> Option<String> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        for name in exe_names {
            let direct = dir.join(name);
            if direct.is_file() {
                return Some(direct.to_string_lossy().into_owned());
            }
            #[cfg(windows)]
            {
                let base = name.trim_end_matches(".exe").trim_end_matches(".cmd");
                let with_exe = dir.join(format!("{base}.exe"));
                if with_exe.is_file() {
                    return Some(with_exe.to_string_lossy().into_owned());
                }
                let with_cmd = dir.join(format!("{base}.cmd"));
                if with_cmd.is_file() {
                    return Some(with_cmd.to_string_lossy().into_owned());
                }
            }
        }
    }
    None
}

pub(super) fn configure_hidden_tokio_command(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.as_std_mut().creation_flags(CREATE_NO_WINDOW);
    }
}

fn image_suffix_from_bytes(bytes: &[u8]) -> &'static str {
    if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]) {
        ".png"
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        ".jpg"
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        ".webp"
    } else {
        ".png"
    }
}

#[derive(Default)]
pub(super) struct TempReferences(Vec<PathBuf>);
impl Drop for TempReferences {
    fn drop(&mut self) {
        for path in &self.0 {
            let _ = std::fs::remove_file(path);
        }
    }
}

fn media_suffix(bytes: &[u8], mime: &str, kind: &str) -> &'static str {
    match mime.split(';').next().unwrap_or("") {
        "video/webm" | "audio/webm" => ".webm",
        "video/quicktime" => ".mov",
        "audio/wav" | "audio/x-wav" => ".wav",
        "audio/mp4" | "audio/x-m4a" => ".m4a",
        "audio/aac" => ".aac",
        "audio/ogg" => ".ogg",
        "audio/flac" => ".flac",
        _ if kind == "image" => image_suffix_from_bytes(bytes),
        _ if kind == "video" => ".mp4",
        _ if kind == "model3d" => ".glb",
        _ => ".mp3",
    }
}

enum ReferenceDownloadError {
    Network(reqwest::Error),
    Local(JimengCliError),
}

impl From<reqwest::Error> for ReferenceDownloadError {
    fn from(error: reqwest::Error) -> Self { Self::Network(error) }
}

impl From<std::io::Error> for ReferenceDownloadError {
    fn from(error: std::io::Error) -> Self {
        Self::Local(JimengCliError::gateway(format!("保存即梦参考素材失败：{error}")))
    }
}

fn retryable_reference_download(error: &reqwest::Error) -> bool {
    if let Some(status) = error.status() {
        return status.is_server_error() || matches!(status.as_u16(), 408 | 429);
    }
    error.is_connect() || error.is_timeout() || error.is_body() || error.is_decode() || error.is_request()
}

async fn download_reference_once(
    url: &str, kind: &str, temps: &mut TempReferences,
) -> Result<PathBuf, ReferenceDownloadError> {
    let response = crate::http_clients::shared().get(url)
        .timeout(Duration::from_secs(300)).send().await?.error_for_status()?;
    let mime = response.headers().get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let mut stream = response.bytes_stream();
    let first = stream.next().await
        .ok_or_else(|| ReferenceDownloadError::Local(JimengCliError::bad_request("即梦参考素材为空")))??;
    let suffix = media_suffix(&first, &mime, kind);
    let path = std::env::temp_dir().join(format!("jimeng_ref_{}{suffix}", Uuid::new_v4().simple()));
    temps.0.push(path.clone());
    let mut file = tokio::fs::File::create(&path).await?;
    file.write_all(&first).await?;
    while let Some(chunk) = stream.next().await {
        file.write_all(&chunk?).await?;
    }
    file.flush().await?;
    Ok(path)
}

async fn download_reference(
    url: &str, kind: &str, temps: &mut TempReferences,
) -> Result<PathBuf, JimengCliError> {
    // Retry only this read-only download, never upload/create/run or an accepted submission.
    for attempt in 1..=3 {
        let mut attempt_files = TempReferences::default();
        match download_reference_once(url, kind, &mut attempt_files).await {
            Ok(path) => {
                temps.0.append(&mut attempt_files.0);
                return Ok(path);
            }
            Err(ReferenceDownloadError::Local(error)) => return Err(error),
            Err(ReferenceDownloadError::Network(error)) => {
                // Remove partial downloads before retrying; never upload a truncated file.
                drop(attempt_files);
                if attempt < 3 && retryable_reference_download(&error) {
                    tokio::time::sleep(Duration::from_millis(500 * attempt)).await;
                    continue;
                }
                let reason = if error.is_timeout() { "下载超时" }
                    else if error.is_connect() { "网络连接或 TLS 握手失败" }
                    else if error.is_body() || error.is_decode() { "下载连接中断" }
                    else { "下载失败" };
                // Signed reference URLs must not leak into alerts/logs through reqwest errors.
                return Err(JimengCliError::gateway(format!(
                    "即梦参考素材准备失败：{reason}（已尝试 {attempt} 次）。尚未提交生成任务，请检查素材链接或网络后重试。详情：{}",
                    error.without_url()
                )));
            }
        }
    }
    unreachable!()
}

pub(super) async fn prepare_ref_file(
    url: &str,
    kind: &str,
    temps: &mut TempReferences,
) -> Result<PathBuf, JimengCliError> {
    let text = url.trim();
    // Borrow existing originals; they must never enter the temporary cleanup list.
    if Path::new(text).is_file() {
        return Ok(PathBuf::from(text));
    }
    let (bytes, mime) = if text.starts_with("data:") {
        let (header, data) = text
            .split_once(";base64,")
            .ok_or_else(|| JimengCliError::bad_request("data URL 缺少 base64"))?;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(data)
            .map_err(|e| JimengCliError::bad_request(e.to_string()))?;
        (bytes, header.trim_start_matches("data:").to_string())
    } else if text.starts_with("http://") || text.starts_with("https://") {
        return download_reference(text, kind, temps).await;
    } else {
        return Err(JimengCliError::bad_request(
            "即梦 CLI 参考素材必须是可用的本地文件或 URL",
        ));
    };
    if bytes.is_empty() {
        return Err(JimengCliError::bad_request("即梦参考素材为空"));
    }
    let suffix = media_suffix(&bytes, &mime, kind);
    let path = std::env::temp_dir().join(format!("jimeng_ref_{}{suffix}", Uuid::new_v4().simple()));
    temps.0.push(path.clone());
    tokio::fs::write(&path, bytes)
        .await
        .map_err(|e| JimengCliError::gateway(e.to_string()))?;
    Ok(path)
}

#[derive(Debug, serde::Deserialize)]
pub struct GenerateImageRequest {
    pub prompt: String,
    pub model: String,
    pub aspect_ratio: Option<String>,
    pub resolution: Option<String>,
    pub reference_images: Option<Vec<String>>,
    pub quality: Option<String>,
    #[serde(default)]
    pub background: Option<String>,
    #[serde(default)]
    pub force_size: Option<bool>,
}

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UpscaleImageRequest {
    pub image: String,
    pub resolution: String,
}

#[derive(Debug, serde::Deserialize)]
pub struct VideoRef {
    pub url: String,
    pub role: Option<String>,
}

#[derive(Debug, serde::Deserialize)]
pub struct GenerateVideoRequest {
    pub prompt: String,
    pub model: String,
    pub duration: Option<u32>,
    pub aspect_ratio: Option<String>,
    pub resolution: Option<String>,
    pub images: Option<Vec<VideoRef>>,
    pub videos: Option<Vec<String>>,
    pub audios: Option<Vec<String>>,
}

pub async fn query_media(id: &str, _kind: &str) -> Result<Value, JimengCliError> {
    if id.starts_with(crate::jimeng_canvas_generation::TASK_PREFIX) {
        return crate::jimeng_canvas_generation::query(id).await;
    }
    if id.starts_with(crate::jimeng_canvas_upscale::TASK_PREFIX) || id.starts_with(crate::jimeng_canvas_upscale::VIDEO_TASK_PREFIX) {
        return crate::jimeng_canvas_upscale::query(id).await;
    }
    Err(JimengCliError::bad_request("此任务由已停用的旧版 CLI 创建，画布 CLI 无法查询；已保存的结果仍可使用，请到即梦官网查看旧任务"))
}

pub fn models_payload() -> Value {
    let mut models: Vec<Value> = serde_json::from_str(include_str!("../../src/config/jimengCanvasModels.json")).unwrap();
    models.extend(serde_json::from_str::<Vec<Value>>(crate::jimeng_canvas_generation::AUDIO_CATALOG).unwrap());
    models.extend(serde_json::from_str::<Vec<Value>>(crate::jimeng_canvas_generation::MODEL3D_CATALOG).unwrap());
    json!({"models": models})
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn reference_server(responses: Vec<&'static [u8]>) -> (String, tokio::task::JoinHandle<usize>) {
        use tokio::io::AsyncReadExt;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/image?token=private-reference", listener.local_addr().unwrap());
        let task = tokio::spawn(async move {
            let mut requests = 0;
            for response in responses {
                let Ok(Ok((mut socket, _))) = tokio::time::timeout(Duration::from_secs(2), listener.accept()).await else { break };
                let mut request = [0; 2048];
                socket.read(&mut request).await.unwrap();
                requests += 1;
                socket.write_all(response).await.unwrap();
                // Let the client receive a partial body before simulating a broken connection.
                tokio::time::sleep(Duration::from_millis(20)).await;
                socket.shutdown().await.unwrap();
            }
            requests
        });
        (url, task)
    }

    const IMAGE_RESPONSE: &[u8] = b"HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 8\r\nConnection: close\r\n\r\n\x89PNGdone";

    #[tokio::test]
    async fn reference_download_recovers_connection_and_body_interruptions() {
        for interrupted in [b"".as_slice(), b"HTTP/1.1 200 OK\r\nContent-Length: 100\r\nConnection: close\r\n\r\n\x89PNGpartial".as_slice()] {
            let (url, server) = reference_server(vec![interrupted, IMAGE_RESPONSE]).await;
            let mut temps = TempReferences::default();
            let path = prepare_ref_file(&url, "image", &mut temps).await.unwrap();
            assert_eq!(tokio::fs::read(&path).await.unwrap(), b"\x89PNGdone");
            assert_eq!(temps.0, vec![path.clone()]);
            assert_eq!(server.await.unwrap(), 2);
            drop(temps);
            assert!(!path.exists());
        }
    }

    #[tokio::test]
    async fn reference_download_limits_retries_and_hides_signed_urls() {
        let busy = b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".as_slice();
        let missing = b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".as_slice();
        for (responses, attempts) in [(vec![busy, busy, busy, IMAGE_RESPONSE], 3), (vec![missing, IMAGE_RESPONSE], 1)] {
            let (url, server) = reference_server(responses).await;
            let mut temps = TempReferences::default();
            let error = prepare_ref_file(&url, "image", &mut temps).await.unwrap_err();
            assert!(error.message.contains(&format!("已尝试 {attempts} 次")));
            assert!(error.message.contains("尚未提交生成任务"));
            assert!(!error.message.contains("private-reference"));
            assert!(!error.message.contains("http://"));
            assert!(temps.0.is_empty());
            assert_eq!(server.await.unwrap(), attempts);
        }
    }

    #[tokio::test]
    #[ignore = "read-only network smoke test; requires JIMENG_REFERENCE_TEST_URL"]
    async fn live_reference_download() {
        let url = std::env::var("JIMENG_REFERENCE_TEST_URL").unwrap();
        let mut temps = TempReferences::default();
        let path = prepare_ref_file(&url, "image", &mut temps).await.unwrap();
        assert!(tokio::fs::metadata(&path).await.unwrap().len() > 0);
        drop(temps);
        assert!(!path.exists());
    }

    #[tokio::test]
    async fn borrowed_originals_survive_cleanup_and_owned_temps_do_not() {
        let original = std::env::temp_dir().join(format!("jimeng_test_{}.png", Uuid::new_v4()));
        tokio::fs::write(&original, b"original").await.unwrap();
        let mut temps = TempReferences::default();
        let borrowed = prepare_ref_file(original.to_str().unwrap(), "image", &mut temps)
            .await
            .unwrap();
        assert_eq!(borrowed, original);
        assert!(temps.0.is_empty());
        let owned = prepare_ref_file("data:audio/wav;base64,UklGRg==", "audio", &mut temps)
            .await
            .unwrap();
        assert_eq!(owned.extension().unwrap(), "wav");
        assert!(prepare_ref_file("missing", "image", &mut temps)
            .await
            .is_err());
        drop(temps);
        assert!(original.exists());
        assert!(!owned.exists());
        tokio::fs::remove_file(original).await.unwrap();
    }

    #[tokio::test]
    async fn legacy_tasks_never_invoke_the_removed_cli() {
        assert!(query_media("550e8400-e29b-41d4-a716-446655440000", "image").await.unwrap_err().message.contains("旧版 CLI"));
    }
}

//! 生成结果转存：区分首包、读体停滞与总时长，重试使用新连接且保持证书校验。
use std::time::{Duration, Instant};
use tokio::time::timeout;

const HEADER_TIMEOUT: Duration = Duration::from_secs(20);
const BODY_IDLE_TIMEOUT: Duration = Duration::from_secs(15);
const BROWSER_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaPrefix {
    content_type: String,
    bytes: Vec<u8>,
}

/// Metadata probes must not fetch an entire video into the WebView or require CDN CORS.
#[tauri::command]
pub async fn probe_remote_media_prefix(url: String) -> Result<MediaPrefix, String> {
    let parsed = reqwest::Url::parse(&url).map_err(|_| "Invalid media URL")?;
    if !matches!(parsed.scheme(), "http" | "https") { return Err("Expected HTTP media URL".into()); }
    let mut response = crate::http_clients::shared().get(parsed)
        .timeout(Duration::from_secs(15))
        .header(reqwest::header::RANGE, "bytes=0-63")
        .header(reqwest::header::ACCEPT, "video/*,application/octet-stream,*/*;q=0.8")
        .send().await.map_err(|e| e.without_url().to_string())?
        .error_for_status().map_err(|e| e.without_url().to_string())?;
    let content_type = response.headers().get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok()).unwrap_or_default().to_string();
    let mut bytes = Vec::with_capacity(64);
    // Stop even when the server ignores Range and sends a full response.
    while bytes.len() < 64 {
        let Some(chunk) = response.chunk().await.map_err(|e| e.without_url().to_string())? else { break; };
        bytes.extend_from_slice(&chunk[..chunk.len().min(64 - bytes.len())]);
    }
    Ok(MediaPrefix { content_type, bytes })
}

fn client(retry: bool) -> Result<crate::http_clients::HttpClient, String> {
    if !retry {
        return Ok(crate::http_clients::shared().clone());
    }
    // 不复用可能已失效的连接；HTTP/1.1 兼容部分代理/CDN 的 HTTP/2 故障。
    let builder = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .pool_max_idle_per_host(0)
        .http1_only()
        .use_native_tls();
    crate::http_clients::HttpClient::build(builder)
        .map_err(|e| format!("转存连接初始化失败: {}", e.without_url()))
}

fn retryable_status(status: reqwest::StatusCode) -> bool {
    status.is_server_error() || matches!(status.as_u16(), 408 | 429)
}

async fn read_body(mut response: reqwest::Response, idle: Duration) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    loop {
        let chunk = timeout(idle, response.chunk())
            .await
            .map_err(|_| format!("读取响应体停滞超时（已接收 {} 字节）", bytes.len()))?
            .map_err(|e| format!("读取响应体失败: {}", e.without_url()))?;
        match chunk {
            Some(chunk) => bytes.extend_from_slice(&chunk),
            None => return Ok(bytes),
        }
    }
}

pub async fn fetch(source_url: &str, accept: &str) -> Result<(Vec<u8>, String), String> {
    fetch_with_timeouts(source_url, accept, HEADER_TIMEOUT, BODY_IDLE_TIMEOUT).await
}

async fn fetch_with_timeouts(
    source_url: &str,
    accept: &str,
    header_timeout: Duration,
    body_idle_timeout: Duration,
) -> Result<(Vec<u8>, String), String> {
    let host = reqwest::Url::parse(source_url)
        .ok()
        .and_then(|u| u.host_str().map(str::to_string))
        .unwrap_or_default();
    let mut last_error = String::new();
    for attempt in 0..2 {
        let started = Instant::now();
        let client = client(attempt > 0)?;
        let result = async {
            let response = timeout(
                header_timeout,
                client
                    .get(source_url)
                    .timeout(Duration::from_secs(300))
                    .header(reqwest::header::USER_AGENT, BROWSER_UA)
                    .header(reqwest::header::ACCEPT, accept)
                    .send(),
            )
            .await
            .map_err(|_| ("连接或等待响应头超时".to_string(), true))?
            .map_err(|e| (format!("请求失败: {}", e.without_url()), true))?;
            let status = response.status();
            if !status.is_success() {
                return Err((format!("HTTP {}", status), retryable_status(status)));
            }
            let content_type = response
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("application/octet-stream")
                .split(';')
                .next()
                .unwrap_or("application/octet-stream")
                .trim()
                .to_string();
            let bytes = read_body(response, body_idle_timeout)
                .await
                .map_err(|e| (e, true))?;
            if bytes.is_empty() {
                return Err(("响应体为空".to_string(), true));
            }
            Ok((bytes, content_type))
        }
        .await;
        match result {
            Ok(value) => {
                log::info!(
                    "[rehost] stage=source-download host={} attempt={} elapsedMs={} bytes={}",
                    host,
                    attempt + 1,
                    started.elapsed().as_millis(),
                    value.0.len()
                );
                return Ok(value);
            }
            Err((error, retryable)) => {
                last_error = format!("下载生成结果失败（{}）: {}", host, error);
                log::warn!(
                    "[rehost] stage=source-download attempt={} elapsedMs={} {}",
                    attempt + 1,
                    started.elapsed().as_millis(),
                    last_error
                );
                if !retryable {
                    break;
                }
            }
        }
    }
    Err(last_error)
}

pub fn qiniu_upload_hosts(region: &str) -> [&'static str; 2] {
    match region.trim().to_ascii_lowercase().as_str() {
        "z1" => ["https://up-z1.qiniup.com", "https://upload-z1.qiniup.com"],
        "z2" => ["https://up-z2.qiniup.com", "https://upload-z2.qiniup.com"],
        "na0" => ["https://up-na0.qiniup.com", "https://upload-na0.qiniup.com"],
        "as0" => ["https://up-as0.qiniup.com", "https://upload-as0.qiniup.com"],
        "cn-east-2" => [
            "https://up-cn-east-2.qiniup.com",
            "https://upload-cn-east-2.qiniup.com",
        ],
        _ => ["https://up.qiniup.com", "https://upload.qiniup.com"],
    }
}

pub async fn upload_qiniu(
    hosts: &[&str],
    token: &str,
    object_key: &str,
    bytes: Vec<u8>,
    content_type: &str,
    cache_control: Option<&str>,
) -> Result<(), String> {
    // Bytes 克隆共享底层缓冲，重试不复制整张大图/视频。
    let bytes = axum::body::Bytes::from(bytes);
    let budget = if object_key.split('/').any(|part| part == "thumbnails") {
        Duration::from_secs(8) // 给 20 秒的缩略图总预算留出备用节点尝试。
    } else {
        Duration::from_secs((30 + bytes.len() as u64 / (256 * 1024)).min(300))
    };
    let mut last_error = String::new();
    for (attempt, host) in hosts.iter().enumerate() {
        let started = Instant::now();
        let part = reqwest::multipart::Part::stream_with_length(bytes.clone(), bytes.len() as u64)
            .mime_str(content_type)
            .map_err(|e| format!("七牛云 MIME 无效: {}", e))?
            .file_name(
                object_key
                    .rsplit('/')
                    .next()
                    .unwrap_or("upload.bin")
                    .to_string(),
            );
        let mut form = reqwest::multipart::Form::new()
            .text("token", token.to_string())
            .text("key", object_key.to_string())
            .part("file", part);
        if let Some(cc) = cache_control.map(str::trim).filter(|s| !s.is_empty()) {
            form = form.text("cacheControl", cc.to_string());
        }
        let client = client(attempt > 0)?;
        let result = async {
            let response = client
                .post(*host)
                .multipart(form)
                .timeout(budget)
                .send()
                .await
                .map_err(|e| (format!("上传请求失败: {}", e.without_url()), true))?;
            let status = response.status();
            if !status.is_success() {
                return Err((
                    format!("HTTP {}（检查桶区域、凭证和权限）", status),
                    retryable_status(status),
                ));
            }
            // 必须收到完整确认；旧代码吞掉 body 超时后会误报上传成功。
            let body = read_body(response, BODY_IDLE_TIMEOUT)
                .await
                .map_err(|e| (e, true))?;
            let ack = serde_json::from_slice::<serde_json::Value>(&body)
                .map_err(|_| ("上传确认不是有效 JSON".to_string(), false))?;
            if ack.get("key").and_then(|v| v.as_str()) != Some(object_key) {
                return Err(("上传确认缺少匹配的对象 key".to_string(), false));
            }
            Ok(())
        }
        .await;
        match result {
            Ok(()) => {
                log::info!(
                    "[qiniu] stage=upload host={} key={} attempt={} elapsedMs={} bytes={}",
                    host,
                    object_key,
                    attempt + 1,
                    started.elapsed().as_millis(),
                    bytes.len()
                );
                return Ok(());
            }
            Err((error, retryable)) => {
                last_error = format!("七牛云上传失败（{}）: {}", host, error);
                log::warn!(
                    "[qiniu] stage=upload key={} attempt={} elapsedMs={} {}",
                    object_key,
                    attempt + 1,
                    started.elapsed().as_millis(),
                    last_error
                );
                if !retryable {
                    break;
                }
            }
        }
    }
    Err(last_error)
}

#[cfg(test)]
#[path = "media_transfer_tests.rs"]
mod tests;

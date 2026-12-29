//! 共享 reqwest Client（进程级单例）
//!
//! 之前每个 command 都现场 `Client::builder().build()`：每次新建连接池、
//! 重新 TLS 握手、无法复用 HTTP/2 连接。OSS 批量上传/下载、代理转发等
//! 高频请求每次白白多付 100-300ms 握手成本。
//!
//! 用法约定：
//! - Client 级只配置 connect_timeout / 连接池 / keepalive，**不配置总超时**；
//!   各调用点用 `RequestBuilder::timeout(...)` 设置每请求超时（与原行为等价）。
//! - 需要上游代理 / http1_only / resolve 覆盖等特殊配置的请求，
//!   仍然现场 build（这些场景低频，不值得为组合配置开缓存）。

use std::net::SocketAddr;
use std::sync::OnceLock;
use std::time::Duration;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum HttpMode {
    #[default]
    #[serde(rename = "auto")]
    Auto,
    #[serde(rename = "http1.1")]
    Http11,
    #[serde(rename = "http1.0")]
    Http10,
}

static MODE: std::sync::RwLock<HttpMode> = std::sync::RwLock::new(HttpMode::Auto);

#[tauri::command]
pub fn get_http_mode() -> HttpMode {
    *MODE.read().unwrap()
}

#[tauri::command]
pub async fn diagnose_gateway_dns(host: String) -> Result<usize, String> {
    let addresses = tokio::time::timeout(Duration::from_secs(5), tokio::net::lookup_host((host.as_str(), 443)))
        .await.map_err(|_| "timeout".to_string())?.map_err(|_| "dns".to_string())?;
    Ok(addresses.collect::<std::collections::HashSet<_>>().len())
}

fn config_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    use tauri::Manager;
    app.path().app_config_dir().map(|p| p.join("http-mode.json")).map_err(|e| e.to_string())
}

pub fn load_http_mode(app: &tauri::AppHandle) {
    let result = config_path(app).and_then(|path| {
        match std::fs::read(path) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| e.to_string()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(HttpMode::Auto),
            Err(e) => Err(e.to_string()),
        }
    });
    match result {
        Ok(mode) => *MODE.write().unwrap() = mode,
        Err(e) => log::warn!("无法读取 HTTP 兼容模式，使用自动协商: {e}"),
    }
}

#[tauri::command]
pub fn set_http_mode(app: tauri::AppHandle, mode: HttpMode) -> Result<(), String> {
    let mut current = MODE.write().unwrap();
    let bytes = serde_json::to_vec(&mode).map_err(|e| e.to_string())?;
    crate::write_atomic_bytes(&config_path(&app)?, &bytes)?;
    *current = mode;
    Ok(())
}

// Keep TLS negotiation and the request-line version on the same snapshot,
// including when the user changes the preference during a transfer.
#[derive(Clone)]
pub struct HttpClient {
    inner: reqwest::Client,
    mode: HttpMode,
}

impl HttpClient {
    pub fn build(builder: reqwest::ClientBuilder) -> Result<Self, reqwest::Error> {
        Self::with_mode(builder, get_http_mode())
    }

    fn with_mode(builder: reqwest::ClientBuilder, mode: HttpMode) -> Result<Self, reqwest::Error> {
        let builder = match mode {
            HttpMode::Auto => builder,
            HttpMode::Http11 | HttpMode::Http10 => builder.http1_only(),
        };
        Ok(Self { inner: builder.build()?, mode })
    }

    pub fn request(&self, method: reqwest::Method, url: impl reqwest::IntoUrl) -> reqwest::RequestBuilder {
        let request = self.inner.request(method, url);
        match self.mode {
            HttpMode::Http10 => request.version(reqwest::Version::HTTP_10),
            _ => request,
        }
    }

    pub fn get(&self, url: impl reqwest::IntoUrl) -> reqwest::RequestBuilder {
        self.request(reqwest::Method::GET, url)
    }

    pub fn head(&self, url: impl reqwest::IntoUrl) -> reqwest::RequestBuilder {
        self.request(reqwest::Method::HEAD, url)
    }

    pub fn post(&self, url: impl reqwest::IntoUrl) -> reqwest::RequestBuilder {
        self.request(reqwest::Method::POST, url)
    }

    pub fn put(&self, url: impl reqwest::IntoUrl) -> reqwest::RequestBuilder {
        self.request(reqwest::Method::PUT, url)
    }

    pub fn patch(&self, url: impl reqwest::IntoUrl) -> reqwest::RequestBuilder {
        self.request(reqwest::Method::PATCH, url)
    }

    pub fn delete(&self, url: impl reqwest::IntoUrl) -> reqwest::RequestBuilder {
        self.request(reqwest::Method::DELETE, url)
    }
}

fn build_client(accept_invalid_certs: bool, mode: HttpMode) -> HttpClient {
    let builder = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(30))
        .pool_idle_timeout(Duration::from_secs(90))
        .pool_max_idle_per_host(10)
        .tcp_keepalive(Duration::from_secs(60))
        .use_native_tls()
        .danger_accept_invalid_certs(accept_invalid_certs);
    HttpClient::with_mode(builder, mode).unwrap_or_else(|e| {
        log::error!("[http_clients] shared client build failed, fallback to default: {}", e);
        HttpClient::with_mode(reqwest::Client::builder(), mode).expect("default HTTP client")
    })
}

fn url_host(url: &str) -> Option<String> {
    reqwest::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_ascii_lowercase()))
}

pub fn host_is_soonstudio(url: &str) -> bool {
    url_host(url)
        .map(|h| h == "soonstudio.ai" || h.ends_with(".soonstudio.ai"))
        .unwrap_or(false)
}

/// Comfly / T8Star 共用同一 CDN。Windows 双栈下先连 IPv6，或 HTTP/2 ALPN 会把 TLS 握手当场掐掉。
pub fn host_is_comfly_or_t8(url: &str) -> bool {
    let Some(host) = url_host(url) else {
        return false;
    };
    ["t8star.org", "t8star.cn", "comfly.org", "comfly.chat"]
        .iter()
        .any(|domain| host == *domain || host.ends_with(&format!(".{domain}")))
}

/// 秘塔成片在 files.metaso.cn。Windows 上 HTTP/2 或系统代理会把 TLS 握手当场掐掉。
pub fn host_is_metaso(url: &str) -> bool {
    url_host(url)
        .map(|h| h == "metaso.cn" || h.ends_with(".metaso.cn"))
        .unwrap_or(false)
}

pub fn needs_http1_only(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.contains("generativelanguage.googleapis.com")
        || host_is_soonstudio(url)
        || host_is_comfly_or_t8(url)
        || host_is_metaso(url)
}

pub async fn first_ipv4(host: &str, port: u16) -> Option<SocketAddr> {
    tokio::net::lookup_host((host, port))
        .await
        .ok()?
        .find(|addr| addr.is_ipv4())
}

/// Cloudflare 双栈下 Windows 常先连 IPv6，TLS 握手被对端掐掉（unexpected EOF during handshake）。
pub async fn soonstudio_ipv4_hint(url: &str) -> Option<(String, SocketAddr)> {
    if !host_is_soonstudio(url) && !host_is_comfly_or_t8(url) && !host_is_metaso(url) {
        return None;
    }
    let parsed = reqwest::Url::parse(url).ok()?;
    let host = parsed.host_str()?.to_string();
    let port = parsed.port_or_known_default().unwrap_or(443);
    let addr = first_ipv4(&host, port).await?;
    Some((host, addr))
}

pub fn should_insert_browser_ua<'a>(keys: impl Iterator<Item = &'a str>) -> bool {
    let mut has_ua = false;
    let mut has_auth = false;
    for key in keys {
        let lower = key.to_ascii_lowercase();
        if lower == "user-agent" {
            has_ua = true;
        }
        if matches!(
            lower.as_str(),
            "authorization" | "x-api-key" | "x-goog-api-key" | "api-key"
        ) {
            has_auth = true;
        }
    }
    !has_ua && !has_auth
}

// reqwest 0.12 exposes transport details via Error::source. The proxy retry
// rules need the actual TLS / tunnel cause as well as the outer request error.
pub fn transport_error(error: &reqwest::Error) -> String {
    use std::error::Error;
    use std::fmt::Write;
    let mut message = error.to_string();
    let mut source = error.source();
    while let Some(cause) = source {
        let _ = write!(message, ": {cause}");
        source = cause.source();
    }
    message
}

pub fn is_transient_handshake_error(message: &str) -> bool {
    let lower = message.to_ascii_lowercase();
    lower.contains("unexpected eof")
        || lower.contains("handshake")
        || lower.contains("connection reset")
        || lower.contains("(os error 10054)")
        || lower.contains("connection closed before message completed")
        || lower.contains("broken pipe")
        || lower.contains("http2")
}

/// 系统代理（Clash / V2Ray 等）把 HTTPS 隧道回了非 200，或连代理端口本身失败。
/// 这类错误发生在请求写到源站之前，可以再直连一次。
pub fn is_system_proxy_tunnel_error(message: &str) -> bool {
    let lower = message.to_ascii_lowercase();
    lower.contains("unsuccessful tunnel")
        || lower.contains("tunnel error:")
        || lower.contains("while tunneling")
        || lower.contains("proxy authentication required")
        || lower.contains("proxy connect")
        || lower.contains("proxy headers too long")
        || lower.contains("error trying to connect")
        || lower.contains("os error 10060")
        || lower.contains("os error 10061")
}

/// 本机 HTTP 代理开着且这次失败像是隧道/连代理失败时，改直连再试。
pub fn should_retry_direct_after_system_proxy(message: &str) -> bool {
    is_system_proxy_tunnel_error(message) && crate::localhost_system_proxy_in_use()
}

#[cfg(test)]
mod tests {
    use super::{
        host_is_comfly_or_t8, host_is_metaso, host_is_soonstudio, is_system_proxy_tunnel_error,
        needs_http1_only,
    };

    #[test]
    fn t8_and_comfly_use_http1_without_matching_lookalike_hosts() {
        assert!(needs_http1_only("https://ai.t8star.org/api/token/"));
        assert!(needs_http1_only("https://ai.t8star.cn/v1/chat/completions"));
        assert!(host_is_comfly_or_t8("https://ai.comfly.org/api/pricing"));
        assert!(host_is_comfly_or_t8("https://shop.comfly.chat/"));
        assert!(!host_is_comfly_or_t8(
            "https://ai.t8star.org.attacker.invalid/api/token/"
        ));
        assert!(!host_is_soonstudio("https://soonstudio.ai.attacker.invalid/"));
        assert!(needs_http1_only("https://soonstudio.ai/api/integrations"));
        assert!(host_is_metaso(
            "https://files.metaso.cn/api/minimax/v2/video_generation/1"
        ));
        assert!(needs_http1_only(
            "https://files.metaso.cn/api/minimax/v2/video_generation/1"
        ));
        assert!(!host_is_metaso("https://files.metaso.cn.attacker.invalid/v"));
    }

    #[tokio::test]
    async fn compatibility_mode_reaches_upstream_through_redirects() {
        use super::{HttpClient, HttpMode};
        use axum::{extract::Request, response::Redirect, routing::get, Router};
        let router = Router::new()
            .route("/start", get(|| async { Redirect::temporary("/version") }))
            .route("/version", get(|req: Request| async move { format!("{:?}", req.version()) }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/start", listener.local_addr().unwrap());
        let server = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        for (mode, version) in [
            (HttpMode::Auto, "HTTP/1.1"),
            (HttpMode::Http11, "HTTP/1.1"),
            (HttpMode::Http10, "HTTP/1.0"),
        ] {
            let client = HttpClient::with_mode(reqwest::Client::builder().no_proxy(), mode).unwrap();
            assert_eq!(client.get(&url).send().await.unwrap().text().await.unwrap(), version);
        }
        server.abort();
    }

    #[test]
    fn recognizes_localized_windows_connection_resets() {
        let reset = "client error (Connect): 远程主机强迫关闭了一个现有的连接。 (os error 10054)";
        assert!(super::is_transient_handshake_error(reset));
        assert!(super::is_transient_handshake_error("connection reset by peer"));
        assert!(!super::is_transient_handshake_error("HTTP 401: task 10054"));
        assert!(!super::is_transient_handshake_error("client error (Connect): invalid certificate"));
    }

    #[test]
    fn proxy_tunnel_failures_are_safe_to_retry_direct() {
        assert!(is_system_proxy_tunnel_error(
            "error sending request for url (https://metaso.cn/api/minimax/v1/models): error trying to connect: unsuccessful tunnel"
        ));
        assert!(is_system_proxy_tunnel_error(
            "Request failed: unexpected eof while tunneling"
        ));
        assert!(is_system_proxy_tunnel_error(
            "由于目标计算机积极拒绝，无法连接。 (os error 10061)"
        ));
        assert!(is_system_proxy_tunnel_error("client error (Connect): tunnel error: unsuccessful"));
        assert!(!is_system_proxy_tunnel_error("HTTP 401: invalid api key"));
        assert!(!is_system_proxy_tunnel_error("Read body failed: connection reset"));
    }
}

// Separate pools prevent an old HTTP/2 connection being reused in compatibility mode.
fn shared_pool(pools: &'static [OnceLock<HttpClient>; 3], insecure: bool) -> &'static HttpClient {
    let mode = get_http_mode();
    pools[mode as usize].get_or_init(|| build_client(insecure, mode))
}

pub fn shared() -> &'static HttpClient {
    static POOLS: [OnceLock<HttpClient>; 3] = [OnceLock::new(), OnceLock::new(), OnceLock::new()];
    shared_pool(&POOLS, false)
}

pub fn shared_insecure() -> &'static HttpClient {
    static POOLS: [OnceLock<HttpClient>; 3] = [OnceLock::new(), OnceLock::new(), OnceLock::new()];
    shared_pool(&POOLS, true)
}

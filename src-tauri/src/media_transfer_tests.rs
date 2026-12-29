use super::*;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

type Requests = Arc<Mutex<Vec<Vec<u8>>>>;

// 每条脚本是一条连接，分段响应模拟首包停滞/响应体中断，不访问真实图床。
async fn server(scripts: Vec<Vec<(u64, &'static str)>>) -> (String, Requests) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let requests: Requests = Arc::new(Mutex::new(Vec::new()));
    let captured = requests.clone();
    tokio::spawn(async move {
        for script in scripts {
            let (mut socket, _) = listener.accept().await.unwrap();
            let captured = captured.clone();
            tokio::spawn(async move {
                let mut request = Vec::new();
                let mut buffer = [0; 4096];
                loop {
                    let n = socket.read(&mut buffer).await.unwrap_or(0);
                    if n == 0 {
                        return;
                    }
                    request.extend_from_slice(&buffer[..n]);
                    if let Some(end) = request.windows(4).position(|w| w == b"\r\n\r\n") {
                        let headers = String::from_utf8_lossy(&request[..end]).to_lowercase();
                        let length = headers
                            .lines()
                            .find_map(|line| {
                                line.strip_prefix("content-length:")
                                    .and_then(|v| v.trim().parse::<usize>().ok())
                            })
                            .unwrap_or(0);
                        if request.len() >= end + 4 + length {
                            break;
                        }
                    }
                }
                captured.lock().unwrap().push(request);
                for (delay, part) in script {
                    tokio::time::sleep(Duration::from_millis(delay)).await;
                    if socket.write_all(part.as_bytes()).await.is_err() {
                        break;
                    }
                }
            });
        }
    });
    (url, requests)
}

const OK: &str = "HTTP/1.1 200 OK\r\nContent-Length: 4\r\nContent-Type: image/png; charset=binary\r\nConnection: close\r\n\r\nGOOD";
const DENIED: &str = "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
const BUSY: &str =
    "HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
const ACK: &str =
    "HTTP/1.1 200 OK\r\nContent-Length: 15\r\nConnection: close\r\n\r\n{\"key\":\"a.png\"}";

#[cfg(windows)]
#[tokio::test]
async fn raw_proxy_retries_windows_resets_during_tls_connect() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let resets = tokio::spawn(async move {
        for _ in 0..3 {
            let (mut socket, _) = listener.accept().await.unwrap();
            assert_eq!(socket.read_u8().await.unwrap(), 0x16); // TLS ClientHello
            #[allow(deprecated)]
            socket.set_linger(Some(Duration::ZERO)).unwrap(); // TCP RST
        }
    });
    let args = serde_json::from_value(serde_json::json!({
        "url": format!("https://{addr}/fixture/generativelanguage.googleapis.com"),
        "method": "POST", "headers": {}, "body": "{}", "timeoutSecs": 2,
    }))
    .unwrap();
    let result = crate::proxy_fetch_raw(args).await;
    assert!(matches!(result, Err(ref e) if e.contains("os error 10054")));
    timeout(Duration::from_secs(2), resets).await.unwrap().unwrap();
}

#[tokio::test]
async fn raw_proxy_does_not_replay_writes_after_partial_response() {
    const PARTIAL: &str =
        "HTTP/1.1 200 OK\r\nContent-Length: 15\r\nConnection: close\r\n\r\n{";
    for (method, expected_requests) in [("GET", 2), ("POST", 1)] {
        let (url, requests) = server(vec![vec![(0, PARTIAL)], vec![(0, ACK)]]).await;
        let args = serde_json::from_value(serde_json::json!({
            "url": format!("{url}/fixture/generativelanguage.googleapis.com"),
            "method": method,
            "headers": {},
            "body": (method == "POST").then_some("{}"),
            "timeoutSecs": 2,
        }))
        .unwrap();
        let result = crate::proxy_fetch_raw(args).await;
        if method == "POST" {
            assert!(matches!(result, Err(ref error) if error.starts_with("Read body failed:")));
        } else {
            assert_eq!(result.unwrap().body, "{\"key\":\"a.png\"}");
        }
        assert_eq!(requests.lock().unwrap().len(), expected_requests, "{method}");
    }
}

#[tokio::test]
async fn media_prefix_stops_at_64_bytes_when_range_is_ignored() {
    let (url, requests) = server(vec![vec![
        (0, "HTTP/1.1 200 OK\r\nContent-Length: 1000000\r\nContent-Type: video/mp4\r\nConnection: close\r\n\r\n0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"),
        (1000, "more video data"),
    ]]).await;
    let result = timeout(Duration::from_millis(500), probe_remote_media_prefix(url)).await.unwrap().unwrap();
    assert_eq!(result.bytes.len(), 64);
    assert_eq!(result.content_type, "video/mp4");
    assert!(String::from_utf8_lossy(&requests.lock().unwrap()[0]).to_lowercase().contains("range: bytes=0-63"));
}

#[tokio::test]
async fn media_prefix_rejects_http_failures_and_non_http_urls() {
    let (url, _) = server(vec![vec![(0, DENIED)]]).await;
    assert!(probe_remote_media_prefix(url).await.is_err());
    assert!(probe_remote_media_prefix("file:///private/video.mp4".into()).await.is_err());
}

#[tokio::test]
async fn download_stalled_headers_or_body_retries_without_partial_bytes() {
    for stalled in [
        vec![(400, OK)],
        vec![
            (
                0,
                "HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\nBA",
            ),
            (400, "D!"),
        ],
        vec![(
            0,
            "HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\nBA",
        )],
    ] {
        let (url, requests) = server(vec![stalled, vec![(0, OK)]]).await;
        let (body, mime) = fetch_with_timeouts(
            &url,
            "image/*",
            Duration::from_millis(100),
            Duration::from_millis(100),
        )
        .await
        .unwrap();
        assert_eq!(body, b"GOOD");
        assert_eq!(mime, "image/png");
        assert_eq!(requests.lock().unwrap().len(), 2);
    }
}

#[tokio::test]
async fn progressing_body_is_not_cut_off_by_idle_timeout() {
    let (url, requests) = server(vec![vec![
        (
            0,
            "HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\nG",
        ),
        (60, "O"),
        (60, "O"),
        (60, "D"),
    ]])
    .await;
    let (body, _) = fetch_with_timeouts(
        &url,
        "image/*",
        Duration::from_secs(1),
        Duration::from_millis(120),
    )
    .await
    .unwrap();
    assert_eq!(body, b"GOOD");
    assert_eq!(requests.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn download_stops_after_two_failures_and_does_not_retry_forbidden() {
    for (response, count) in [(BUSY, 2), (DENIED, 1)] {
        let (url, requests) = server(vec![vec![(0, response)]; count]).await;
        let error = fetch(&format!("{url}/image?token=PRIVATE"), "image/*")
            .await
            .unwrap_err();
        assert!(!error.contains("PRIVATE"));
        assert_eq!(requests.lock().unwrap().len(), count);
    }
}

#[tokio::test]
async fn qiniu_retries_same_key_and_bytes_on_backup_host() {
    let (primary, first) = server(vec![vec![(0, BUSY)]]).await;
    let (backup, second) = server(vec![vec![(0, ACK)]]).await;
    upload_qiniu(
        &[&primary, &backup],
        "test-token",
        "a.png",
        b"original-pixels".to_vec(),
        "image/png",
        Some("public"),
    )
    .await
    .unwrap();
    for requests in [first, second] {
        let captured = requests.lock().unwrap();
        assert_eq!(captured.len(), 1);
        let request = String::from_utf8_lossy(&captured[0]);
        assert!(request.contains("a.png"));
        assert!(request.contains("original-pixels"));
        assert!(request.contains("test-token"));
    }
}

#[tokio::test]
async fn qiniu_does_not_retry_credentials_or_accept_incomplete_confirmation() {
    for response in [
        DENIED,
        "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
    ] {
        let (url, requests) = server(vec![vec![(0, response)]]).await;
        assert!(upload_qiniu(
            &[&url, "http://127.0.0.1:1"],
            "test-token",
            "a.png",
            vec![1],
            "image/png",
            None
        )
        .await
        .is_err());
        assert_eq!(requests.lock().unwrap().len(), 1);
    }
    let (primary, _) = server(vec![vec![(
        0,
        "HTTP/1.1 200 OK\r\nContent-Length: 100\r\nConnection: close\r\n\r\n{\"key\":",
    )]])
    .await;
    let (backup, requests) = server(vec![vec![(0, ACK)]]).await;
    upload_qiniu(
        &[&primary, &backup],
        "test-token",
        "a.png",
        vec![1],
        "image/png",
        None,
    )
    .await
    .unwrap();
    assert_eq!(requests.lock().unwrap().len(), 1);
}

#[test]
fn qiniu_backup_stays_in_same_region() {
    for region in ["z0", "z1", "z2", "na0", "as0", "cn-east-2"] {
        let [primary, backup] = qiniu_upload_hosts(region);
        assert_eq!(primary.replacen("https://up", "https://upload", 1), backup);
    }
}

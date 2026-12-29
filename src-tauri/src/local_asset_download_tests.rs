use super::*;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

struct DownloadDir(PathBuf);
impl DownloadDir {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("qdm-stream-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }
}
impl Drop for DownloadDir {
    fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
}

#[tokio::test]
async fn streams_slow_video_without_publishing_a_partial_file() {
    let dir = DownloadDir::new();
    let target = dir.0.join("video.mp4");
    fs::write(&target, b"previous").unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/video.mp4", listener.local_addr().unwrap());
    let (started_tx, started_rx) = tokio::sync::oneshot::channel();
    let (resume_tx, resume_rx) = tokio::sync::oneshot::channel();
    let server = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut request = [0; 4096];
        socket.read(&mut request).await.unwrap();
        socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2097152\r\nContent-Type: video/mp4\r\nConnection: close\r\n\r\n").await.unwrap();
        let chunk = vec![42; 65536];
        for _ in 0..4 { socket.write_all(&chunk).await.unwrap(); }
        started_tx.send(()).unwrap();
        resume_rx.await.unwrap();
        for _ in 4..32 { socket.write_all(&chunk).await.unwrap(); }
    });
    let path = target.clone();
    let download = tokio::spawn(async move { stream_download_to_path(&url, &path).await });
    started_rx.await.unwrap();
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        loop {
            if fs::read_dir(&dir.0).unwrap().flatten().any(|e|
                e.path().extension().is_some_and(|ext| ext == "part") && fs::File::open(e.path()).unwrap().metadata().unwrap().len() > 0) { break; }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    }).await.unwrap_or_else(|e| panic!("{e}; temporary files: {:?}", fs::read_dir(&dir.0).unwrap().flatten().map(|e| (e.file_name(), e.metadata().unwrap().len())).collect::<Vec<_>>()));
    assert!(!download.is_finished());
    assert_eq!(fs::read(&target).unwrap(), b"previous");
    resume_tx.send(()).unwrap();
    assert_eq!(download.await.unwrap().unwrap(), 2097152);
    server.await.unwrap();
    assert_eq!(fs::read(&target).unwrap(), vec![42; 2097152]);
    assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 1);
}

#[tokio::test]
async fn rejects_error_pages_and_partial_responses_without_overwriting() {
    for (response, attempts) in [
        ("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 5\r\nConnection: close\r\n\r\nerror", 1),
        ("HTTP/1.1 206 Partial Content\r\nContent-Type: video/mp4\r\nContent-Length: 5\r\nConnection: close\r\n\r\nbytes", 3),
        ("HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nContent-Length: 100\r\nConnection: close\r\n\r\nshort", 3),
    ] {
        let dir = DownloadDir::new();
        let target = dir.0.join("video.mp4");
        fs::write(&target, b"previous").unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/video.mp4", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            for _ in 0..attempts {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut request = [0; 4096];
                socket.read(&mut request).await.unwrap();
                socket.write_all(response.as_bytes()).await.unwrap();
            }
        });
        assert!(stream_download_to_path(&url, &target).await.is_err());
        server.await.unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"previous");
        assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 1);
    }
}

#[tokio::test]
async fn retries_without_referer_when_cdn_rejects_it() {
    let dir = DownloadDir::new();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/video.mp4", listener.local_addr().unwrap());
    let server = tokio::spawn(async move {
        for attempt in 0..2 {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = [0; 4096];
            let n = socket.read(&mut request).await.unwrap();
            assert_eq!(String::from_utf8_lossy(&request[..n]).to_lowercase().contains("referer:"), attempt == 0);
            let response = if attempt == 0 { "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n" }
                else { "HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nContent-Length: 5\r\nConnection: close\r\n\r\nvideo" };
            socket.write_all(response.as_bytes()).await.unwrap();
        }
    });
    let target = dir.0.join("video.mp4");
    assert_eq!(stream_download_to_path(&url, &target).await.unwrap(), 5);
    server.await.unwrap();
    assert_eq!(fs::read(target).unwrap(), b"video");
}

#[test]
fn jimeng_output_url_only_matches_the_local_proxy_file() {
    assert_eq!(
        jimeng_cli_output_filename("http://127.0.0.1:9531/output/canvas_result_a.png").as_deref(),
        Some("canvas_result_a.png")
    );
    assert_eq!(
        jimeng_cli_output_filename("http://localhost:9531/output/clip.mp4").as_deref(),
        Some("clip.mp4")
    );
    assert!(jimeng_cli_output_filename("http://127.0.0.1:9531/output/../secret.png").is_none());
    assert!(jimeng_cli_output_filename("http://127.0.0.1:80/output/a.png").is_none());
    assert!(jimeng_cli_output_filename("https://soonstudio.ai/api/media/v1_x").is_none());
    assert!(jimeng_cli_output_filename("http://evil.example/output/a.png").is_none());
    assert!(should_retry_gateway_direct(502, true, false));
    assert!(!should_retry_gateway_direct(502, true, true));
    assert!(!should_retry_gateway_direct(502, false, false));
    assert!(!should_retry_gateway_direct(404, true, false));
}

#[tokio::test]
async fn copies_jimeng_cli_output_into_the_cache_part_without_http() {
    let name = format!("canvas_result_{}.png", uuid::Uuid::new_v4());
    let output = crate::jimeng_cli::output_dir();
    fs::create_dir_all(&output).unwrap();
    let source = output.join(&name);
    fs::write(&source, b"\x89PNGlocal-result").unwrap();
    let dest = DownloadDir::new();
    let part = dest.0.join("out.png.part");
    let url = format!("http://127.0.0.1:9531/output/{name}");
    let copied = copy_jimeng_cli_output_to_part(&url, &part).await.unwrap().unwrap();
    assert_eq!(copied.0, b"\x89PNGlocal-result".len() as u64);
    assert_eq!(copied.1.as_deref(), Some("image/png"));
    assert_eq!(fs::read(&part).unwrap(), b"\x89PNGlocal-result");
    assert!(copy_jimeng_cli_output_to_part("https://soonstudio.ai/api/media/v1_x", &part)
        .await
        .unwrap()
        .is_none());
    let _ = fs::remove_file(&source);
}

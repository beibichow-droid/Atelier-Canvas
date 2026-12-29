//! Original public terrain assets: pinned downloads in the user's selected cache, never in the EXE.
use axum::{body::Body, extract::Path as RoutePath, http::{header, StatusCode}, response::{IntoResponse, Response}};
use futures_util::StreamExt;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{collections::HashMap, path::{Path, PathBuf}, sync::{Arc, Mutex, OnceLock}, time::Duration};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

#[derive(Deserialize)]
struct Asset { size: u64, sha256: String }
#[derive(Deserialize)]
struct Manifest { commit: String, source: String, files: HashMap<String, Asset> }
fn manifest() -> &'static Manifest {
    static MANIFEST: OnceLock<Manifest> = OnceLock::new();
    MANIFEST.get_or_init(|| serde_json::from_str(include_str!("../resources/terrain/manifest.json")).expect("terrain resource manifest"))
}
fn active(root: &Path) -> Result<(), String> {
    if crate::local_asset_download::active_cache_root().as_deref() != Some(root) {
        return Err("缓存目录已变更，请重新打开地形编辑器。".into());
    }
    Ok(())
}
async fn verified(path: &Path, asset: &Asset) -> bool {
    let (path, size, sha) = (path.to_path_buf(), asset.size, asset.sha256.clone());
    tokio::task::spawn_blocking(move || -> Option<bool> {
        use std::io::Read;
        let mut file = std::fs::File::open(path).ok()?;
        if file.metadata().ok()?.len() != size { return Some(false); }
        let mut hash = Sha256::new(); let mut buffer = vec![0; 1024 * 1024];
        loop { let n = file.read(&mut buffer).ok()?; if n == 0 { break; } hash.update(&buffer[..n]); }
        Some(format!("{:x}", hash.finalize()) == sha)
    }).await.ok().flatten().unwrap_or(false)
}
fn destination(root: &Path, path: &str) -> Result<PathBuf, String> {
    let relative = format!("tool-resources/procedural-terrains/{}/{path}", manifest().commit);
    if relative.split('/').any(|part| part.is_empty() || part == "." || part == ".." || part.contains(['\\', ':'])) {
        return Err("无效的地形资源路径。".into());
    }
    let target = root.join(&relative);
    let mut current = root.to_path_buf();
    let parts: Vec<_> = relative.split('/').collect();
    for part in &parts[..parts.len() - 1] {
        current.push(part);
        match std::fs::create_dir(&current) {
            Ok(()) => {},
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {},
            Err(error) => return Err(error.to_string()),
        }
        let meta = std::fs::symlink_metadata(&current).map_err(|e| e.to_string())?;
        if meta.file_type().is_symlink() || !meta.is_dir() { return Err("地形缓存路径不能指向其他目录。".into()); }
    }
    for file in [&target, &target.with_extension("part")] {
        if std::fs::symlink_metadata(file).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err("地形缓存文件不能使用符号链接。".into());
        }
    }
    Ok(target)
}
async fn download(client: &reqwest::Client, root: &Path, url: &str, target: &Path, asset: &Asset) -> Result<(), String> {
    active(root)?;
    let partial = target.with_extension("part");
    let mut offset = tokio::fs::metadata(&partial).await.map(|m| m.len()).unwrap_or(0);
    if offset > asset.size { tokio::fs::remove_file(&partial).await.map_err(|e| e.to_string())?; offset = 0; }
    if offset < asset.size {
        let mut request = client.get(url).header(reqwest::header::ACCEPT_ENCODING, "identity").timeout(Duration::from_secs(180));
        if offset > 0 { request = request.header(reqwest::header::RANGE, format!("bytes={offset}-")); }
        let response = request.send().await.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?;
        if response.status() == reqwest::StatusCode::PARTIAL_CONTENT {
            let range = response.headers().get(reqwest::header::CONTENT_RANGE).and_then(|v| v.to_str().ok()).unwrap_or("");
            if !range.starts_with(&format!("bytes {offset}-")) || !range.ends_with(&format!("/{}", asset.size)) {
                return Err("下载服务器返回了错误的续传位置。".into());
            }
        } else { offset = 0; }
        active(root)?;
        let mut file = tokio::fs::OpenOptions::new().create(true).write(true).append(offset > 0).truncate(offset == 0)
            .open(&partial).await.map_err(|e| e.to_string())?;
        let mut stream = response.bytes_stream();
        while let Some(chunk) = stream.next().await {
            active(root)?;
            let chunk = chunk.map_err(|e| e.to_string())?;
            offset += chunk.len() as u64;
            if offset > asset.size { return Err("下载资源大小异常。".into()); }
            file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        }
        file.flush().await.map_err(|e| e.to_string())?;
    }
    if !verified(&partial, asset).await {
        if offset >= asset.size { let _ = tokio::fs::remove_file(&partial).await; }
        return Err("资源校验未通过，请检查网络后重试。".into());
    }
    active(root)?;
    if target.exists() { tokio::fs::remove_file(target).await.map_err(|e| e.to_string())?; }
    tokio::fs::rename(&partial, target).await.map_err(|e| e.to_string())
}
fn client(url: &str) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder().https_only(true).http1_only()
        .user_agent(concat!("Atelier/", env!("CARGO_PKG_VERSION"))).connect_timeout(Duration::from_secs(30));
    #[cfg(windows)]
    if !["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"].iter()
        .any(|key| std::env::var(key).is_ok_and(|v| !v.trim().is_empty())) {
        builder = builder.no_proxy();
        if let Some(proxy) = crate::resolve_windows_system_proxy_url(url) {
            builder = builder.proxy(reqwest::Proxy::https(proxy).map_err(|e| e.to_string())?);
        }
    }
    let _ = url;
    builder.build().map_err(|e| e.to_string())
}
async fn cached_asset(root: &Path, path: &str, asset: &Asset, client: &reqwest::Client, url: &str) -> Result<PathBuf, String> {
    static LOCKS: OnceLock<Mutex<HashMap<PathBuf, Arc<tokio::sync::Mutex<()>>>>> = OnceLock::new();
    static DOWNLOADS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(4);
    active(root)?;
    let target = destination(root, path)?;
    let lock = LOCKS.get_or_init(Default::default).lock().unwrap().entry(target.clone()).or_default().clone();
    let _guard = lock.lock().await;
    active(root)?;
    if verified(&target, asset).await { return Ok(target); }
    let _permit = DOWNLOADS.acquire().await.map_err(|e| e.to_string())?;
    let mut error = String::new();
    for attempt in 0..3 {
        active(root)?;
        match download(client, root, url, &target, asset).await {
            Ok(()) => return Ok(target),
            Err(message) => error = message,
        }
        if attempt < 2 { tokio::time::sleep(Duration::from_millis(500 * (attempt + 1))).await; }
    }
    Err(format!("地形资源 {path} 下载失败：{error}\n缓存位置：{}", target.display()))
}
async fn response(commit: &str, path: &str) -> Result<Response, (StatusCode, String)> {
    let m = manifest();
    let asset = m.files.get(path).filter(|_| commit == m.commit).ok_or((StatusCode::NOT_FOUND, "未知的地形资源。".into()))?;
    let root = crate::local_asset_download::active_cache_root()
        .ok_or((StatusCode::PRECONDITION_REQUIRED, "请先在设置中选择并启用缓存目录，再打开地形编辑。".into()))?;
    let url = format!("{}{path}", m.source);
    let client = client(&url).map_err(|e| (StatusCode::BAD_GATEWAY, e))?;
    let target = cached_asset(&root, path, asset, &client, &url).await.map_err(|e| (StatusCode::BAD_GATEWAY, e))?;
    active(&root).map_err(|e| (StatusCode::CONFLICT, e))?;
    let file = tokio::fs::File::open(target).await.map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let stream = futures_util::stream::try_unfold(file, move |mut file| async move {
        let mut bytes = vec![0; 64 * 1024];
        let n = file.read(&mut bytes).await?;
        if n == 0 { return Ok::<_, std::io::Error>(None); }
        bytes.truncate(n); Ok(Some((bytes, file)))
    });
    let mime = match Path::new(path).extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
        "json" => "application/json", "png" => "image/png", "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp", "cur" => "image/x-icon", "zip" => "application/zip", _ => "application/octet-stream",
    };
    Ok(([(header::CONTENT_TYPE, mime), (header::CACHE_CONTROL, "no-store")], Body::from_stream(stream)).into_response())
}
pub async fn serve(RoutePath((commit, path)): RoutePath<(String, String)>) -> Response {
    let mut response = match response(&commit, &path).await { Ok(response) => response, Err(error) => error.into_response() };
    response.headers_mut().insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*".parse().unwrap());
    response.headers_mut().insert("cross-origin-resource-policy", "cross-origin".parse().unwrap());
    response
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct CacheGuard { root: PathBuf, previous: Option<PathBuf> }
    impl CacheGuard {
        fn new() -> Self {
            let root = std::env::temp_dir().join(format!("atelier-terrain-test-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&root).unwrap();
            let root = std::fs::canonicalize(root).unwrap();
            let previous = crate::local_asset_download::replace_cache_root_for_test(Some(root.clone()));
            Self { root, previous }
        }
    }
    impl Drop for CacheGuard {
        fn drop(&mut self) {
            crate::local_asset_download::replace_cache_root_for_test(self.previous.take());
            assert!(self.root.file_name().unwrap().to_string_lossy().starts_with("atelier-terrain-test-"));
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }

    #[tokio::test]
    async fn resumes_verifies_deduplicates_and_respects_cache_switch() {
        use axum::{http::HeaderMap, routing::get, Router};
        let cache = CacheGuard::new();
        let bytes = Arc::new(vec![37u8; 128 * 1024]);
        let asset = Asset { size: bytes.len() as u64, sha256: format!("{:x}", Sha256::digest(bytes.as_slice())) };
        let calls = Arc::new(AtomicUsize::new(0)); let mode = Arc::new(AtomicUsize::new(0));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/asset", listener.local_addr().unwrap());
        let app = Router::new().route("/asset", get({
            let (bytes, calls, mode) = (bytes.clone(), calls.clone(), mode.clone());
            move |headers: HeaderMap| {
                let (bytes, calls, mode) = (bytes.clone(), calls.clone(), mode.clone());
                async move {
                    calls.fetch_add(1, Ordering::SeqCst);
                    let offset = headers.get(header::RANGE).and_then(|h| h.to_str().ok()).and_then(|s| s.strip_prefix("bytes="))
                        .and_then(|s| s.strip_suffix('-')).map(|s| s.parse::<usize>().unwrap());
                    let mut data = bytes[offset.unwrap_or(0)..].to_vec();
                    if mode.load(Ordering::SeqCst) == 1 { data[0] ^= 1; }
                    let mut response = axum::http::Response::builder();
                    if let Some(offset) = offset {
                        response = response.status(StatusCode::PARTIAL_CONTENT).header(header::CONTENT_RANGE,
                            format!("bytes {}-{}/{}", if mode.load(Ordering::SeqCst) == 2 { offset + 1 } else { offset }, bytes.len() - 1, bytes.len()));
                    }
                    if mode.load(Ordering::SeqCst) == 3 {
                        let stream = futures_util::stream::unfold((data, 0), |(data, offset)| async move {
                            if offset >= data.len() { return None; }
                            tokio::time::sleep(Duration::from_millis(100)).await;
                            let end = (offset + 1024).min(data.len());
                            Some((Ok::<_, std::io::Error>(data[offset..end].to_vec()), (data, end)))
                        });
                        response.body(Body::from_stream(stream)).unwrap()
                    } else { response.body(Body::from(data)).unwrap() }
                }
            }
        }));
        let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap(); });
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let path = "textures/test/512.pbr";
        let target = destination(&cache.root, path).unwrap();
        std::fs::write(target.with_extension("part"), &bytes[..1024]).unwrap();
        let (a, b) = tokio::join!(cached_asset(&cache.root, path, &asset, &client, &url), cached_asset(&cache.root, path, &asset, &client, &url));
        assert_eq!(a.unwrap(), b.unwrap());
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        assert_eq!(std::fs::read(&target).unwrap(), bytes.as_slice());
        assert!(!target.with_extension("part").exists());
        assert!(destination(&cache.root, "../escape").is_err());
        assert_eq!(response("wrong-version", path).await.unwrap_err().0, StatusCode::NOT_FOUND);

        mode.store(1, Ordering::SeqCst);
        assert!(cached_asset(&cache.root, "textures/bad.pbr", &asset, &client, &url).await.is_err());
        let bad = destination(&cache.root, "textures/bad.pbr").unwrap();
        assert!(!bad.exists() && !bad.with_extension("part").exists());
        mode.store(2, Ordering::SeqCst);
        let wrong = destination(&cache.root, "textures/range.pbr").unwrap();
        std::fs::write(wrong.with_extension("part"), &bytes[..1024]).unwrap();
        assert!(cached_asset(&cache.root, "textures/range.pbr", &asset, &client, &url).await.unwrap_err().contains("续传位置"));
        assert!(!wrong.exists());

        mode.store(3, Ordering::SeqCst);
        let old_calls = calls.load(Ordering::SeqCst);
        let pending = cached_asset(&cache.root, "textures/switch.pbr", &asset, &client, &url);
        let switch = async {
            while calls.load(Ordering::SeqCst) == old_calls { tokio::time::sleep(Duration::from_millis(10)).await; }
            tokio::time::sleep(Duration::from_millis(150)).await;
            crate::local_asset_download::replace_cache_root_for_test(Some(cache.root.join("new-cache")));
        };
        let (result, _) = tokio::join!(pending, switch);
        assert!(result.unwrap_err().contains("缓存目录已变更"));
        assert!(!cache.root.join(format!("tool-resources/procedural-terrains/{}/textures/switch.pbr", manifest().commit)).exists());
        assert!(target.exists());
        crate::local_asset_download::replace_cache_root_for_test(Some(cache.root.clone()));

        server.abort();
        let before = calls.load(Ordering::SeqCst);
        assert_eq!(cached_asset(&cache.root, path, &asset, &client, &url).await.unwrap(), target);
        assert_eq!(calls.load(Ordering::SeqCst), before);
    }

    #[tokio::test]
    #[ignore = "downloads a pinned original GitHub asset into an isolated cache"]
    async fn github_download_smoke() {
        let cache = CacheGuard::new();
        for path in ["textures/terrain/pbr/catalog.json", "textures/terrain/pbr/aerial_grass_rock/512.pbr"] {
            let response = serve(RoutePath((manifest().commit.clone(), path.into()))).await;
            assert_eq!(response.status(), StatusCode::OK);
            let mut stream = response.into_body().into_data_stream();
            let mut hash = Sha256::new(); let mut count = 0;
            while let Some(chunk) = stream.next().await { let chunk = chunk.unwrap(); count += chunk.len() as u64; hash.update(&chunk); }
            let asset = &manifest().files[path];
            assert_eq!(count, asset.size); assert_eq!(format!("{:x}", hash.finalize()), asset.sha256);
            println!("GITHUB_TERRAIN_CACHE_OK {path}: {count} bytes in {}", cache.root.display());
        }
    }
}

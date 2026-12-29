//! Pinned, checksum-verified downloads, isolated from OSS and other model installers.
use super::{model_root, valid};
use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{io::Read, path::{Path, PathBuf}, sync::{atomic::{AtomicBool, Ordering}, Mutex}, time::Duration};
use tokio::io::AsyncWriteExt;

struct Asset { file: &'static str, url: &'static str, size: u64, sha: &'static str }
const BOOTSTRAP: Asset = Asset { file: "7zr.exe", url: "https://github.com/ip7z/7zip/releases/download/26.03/7zr.exe", size: 602624, sha: "ad4c82fadcbdf93c03b4fc440f300509c7d60c5c2f4d183e35d9d70d6957037d" };
const ARCHIVER: Asset = Asset { file: "7z-setup.exe", url: "https://github.com/ip7z/7zip/releases/download/26.03/7z2603-x64.exe", size: 1661239, sha: "0859c524b8a63551848f0c246abddcb1d0b7b656b0fbfe879f8d85e61a9e6edd" };
const RUNTIME: Asset = Asset { file: "digup-setup.exe", url: "https://github.com/ARahim3/DigUp/releases/download/v0.7.0-beta.1/DigUp_0.7.0-beta.1_x64-setup.exe", size: 40468894, sha: "0d57036a1547b614cd6830633542169249bbef8e2b0a7e78b5092abc8889a9c6" };
const MODELS: [Asset; 2] = [
    Asset { file: "embeddinggemma-2-Q8_0.gguf", url: "https://huggingface.co/ggml-org/embeddinggemma-2-GGUF/resolve/bfcd298762cc34d0357ece5ebdd31791a3a374d8/embeddinggemma-2-Q8_0.gguf", size: 309855456, sha: "2188ac1deca4b77dffefd603c2776a9d76d9d74ec01841392982ebb840b09135" },
    Asset { file: "mmproj-embeddinggemma-2-Q8_0.gguf", url: "https://huggingface.co/ggml-org/embeddinggemma-2-GGUF/resolve/bfcd298762cc34d0357ece5ebdd31791a3a374d8/mmproj-embeddinggemma-2-Q8_0.gguf", size: 554821024, sha: "c4a8a52691ecef40618438928bdf9e68379b854e24166f292592353db0aab64f" },
];

#[derive(Clone, Default, Serialize)]
pub struct Progress { running: bool, root: String, phase: String, downloaded: u64, total: u64, error: String }
static PROGRESS: Mutex<Option<Progress>> = Mutex::new(None);
static INSTALL: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static CANCEL: AtomicBool = AtomicBool::new(false);

pub(super) fn models_present(root: &Path) -> bool {
    MODELS.iter().all(|asset| std::fs::metadata(root.join("models").join(asset.file)).is_ok_and(|m| m.len() == asset.size))
}
fn check(root: &Path) -> Result<(), String> {
    if CANCEL.load(Ordering::Relaxed) { return Err("下载已暂停，可继续下载".into()); }
    if model_root()?.as_path() != root { return Err("缓存目录已变更，请在新目录重试".into()); }
    Ok(())
}
fn progress(phase: &str, downloaded: u64, total: u64) {
    if let Some(p) = PROGRESS.lock().unwrap().as_mut() {
        p.phase = phase.into(); p.downloaded = downloaded; p.total = total;
    }
}
async fn verified(path: &Path, asset: &Asset) -> bool {
    let path = path.to_path_buf(); let size = asset.size; let sha = asset.sha;
    tokio::task::spawn_blocking(move || -> Option<bool> {
        let mut file = std::fs::File::open(path).ok()?;
        if file.metadata().ok()?.len() != size { return Some(false); }
        let mut hash = Sha256::new(); let mut buf = vec![0; 1024 * 1024];
        loop { let n = file.read(&mut buf).ok()?; if n == 0 { break; } hash.update(&buf[..n]); }
        Some(format!("{:x}", hash.finalize()) == sha)
    }).await.ok().flatten().unwrap_or(false)
}
async fn fetch(client: &reqwest::Client, root: &Path, folder: &Path, asset: &Asset) -> Result<PathBuf, String> {
    check(root)?;
    tokio::fs::create_dir_all(folder).await.map_err(|e| e.to_string())?;
    let dest = folder.join(asset.file);
    if verified(&dest, asset).await { return Ok(dest); }
    let partial = folder.join(format!("{}.part", asset.file));
    let mut offset = tokio::fs::metadata(&partial).await.map(|m| m.len()).unwrap_or(0);
    if offset > asset.size { offset = 0; }
    progress(asset.file, offset, asset.size);
    if offset < asset.size {
        let mut request = client.get(asset.url);
        if offset > 0 { request = request.header(reqwest::header::RANGE, format!("bytes={offset}-")); }
        let response = tokio::time::timeout(Duration::from_secs(30), request.send()).await
            .map_err(|_| "下载连接超时，请重试".to_string())?.map_err(|e| format!("下载连接失败：{e}"))?.error_for_status().map_err(|e| e.to_string())?;
        if response.status() == reqwest::StatusCode::PARTIAL_CONTENT {
            let expected = format!("bytes {offset}-");
            if !response.headers().get(reqwest::header::CONTENT_RANGE).and_then(|v| v.to_str().ok()).is_some_and(|v| v.starts_with(&expected)) {
                return Err("下载服务器返回了错误的续传位置".into());
            }
        } else { offset = 0; }
        let mut file = tokio::fs::OpenOptions::new().create(true).write(true).append(offset > 0).truncate(offset == 0)
            .open(&partial).await.map_err(|e| e.to_string())?;
        let mut stream = response.bytes_stream();
        let mut last_chunk = std::time::Instant::now();
        loop {
            check(root)?;
            if last_chunk.elapsed() > Duration::from_secs(30) { return Err("下载超时，可重试续传".into()); }
            let chunk = tokio::select! {
                value = stream.next() => value,
                _ = tokio::time::sleep(Duration::from_millis(250)) => { continue; }
            };
            let Some(chunk) = chunk else { break; };
            let chunk = chunk.map_err(|e| e.to_string())?;
            last_chunk = std::time::Instant::now();
            offset += chunk.len() as u64;
            if offset > asset.size { return Err("下载文件大小异常".into()); }
            file.write_all(&chunk).await.map_err(|e| e.to_string())?;
            progress(asset.file, offset, asset.size);
        }
        file.flush().await.map_err(|e| e.to_string())?;
    }
    progress("正在校验模型文件…", offset, asset.size);
    if !verified(&partial, asset).await {
        // Preserve incomplete files for resume; discard only a complete but corrupt download.
        if offset >= asset.size { let _ = tokio::fs::remove_file(&partial).await; }
        return Err("下载文件校验失败，请重试".into());
    }
    check(root)?;
    if dest.exists() { tokio::fs::remove_file(&dest).await.map_err(|e| e.to_string())?; }
    tokio::fs::rename(&partial, &dest).await.map_err(|e| e.to_string())?;
    Ok(dest)
}
async fn extract(root: &Path, tool: &Path, archive: &Path, dest: &Path, files: &[&str]) -> Result<(), String> {
    check(root)?; progress("正在准备画面搜索运行组件…", 0, 0);
    let mut cmd = tokio::process::Command::new(tool);
    cmd.arg("x").arg(archive).arg(format!("-o{}", dest.display())).arg("-y").args(files)
        .stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let started = std::time::Instant::now();
    loop {
        check(root)?;
        if started.elapsed() > Duration::from_secs(120) { return Err("运行组件解压超时".into()); }
        tokio::select! {
            result = child.wait() => return if result.map_err(|e| e.to_string())?.success() { Ok(()) } else { Err("运行组件解压失败，请重试".into()) },
            _ = tokio::time::sleep(Duration::from_millis(250)) => {}
        }
    }
}
async fn prepare(root: &Path) -> Result<(), String> {
    if valid(root) { return Ok(()); }
    let client = reqwest::Client::builder().connect_timeout(Duration::from_secs(20))
        .user_agent("Atelier-MaterialSearch/1").build().map_err(|e| e.to_string())?;
    let downloads = root.join("downloads");
    if !root.join("runtime/helper/digup.exe").is_file() || !root.join("runtime/helper/llama.dll").is_file() {
        let bootstrap = fetch(&client, root, &downloads, &BOOTSTRAP).await?;
        let archiver = fetch(&client, root, &downloads, &ARCHIVER).await?;
        let runtime = fetch(&client, root, &downloads, &RUNTIME).await?;
        let portable = downloads.join("7zip");
        extract(root, &bootstrap, &archiver, &portable, &["7z.exe", "7z.dll", "License.txt"]).await?;
        // Extract payload only. Never execute either application's installer.
        let staging = root.join("runtime-pending");
        extract(root, &portable.join("7z.exe"), &runtime, &staging, &["helper/*", "THIRD-PARTY-NOTICES.txt"]).await?;
        check(root)?;
        let destination = root.join("runtime");
        // Only replace this feature's generated runtime after the entire extraction succeeds.
        if destination.exists() { tokio::fs::remove_dir_all(&destination).await.map_err(|e| e.to_string())?; }
        tokio::fs::rename(&staging, &destination).await.map_err(|e| e.to_string())?;
    }
    for asset in &MODELS { fetch(&client, root, &root.join("models"), asset).await?; }
    check(root)?;
    if !valid(root) { return Err("画面搜索组件不完整，请重试".into()); }
    Ok(())
}

#[tauri::command]
pub fn material_search_install_status() -> Progress { PROGRESS.lock().unwrap().clone().unwrap_or_default() }
#[tauri::command]
pub fn material_search_install_cancel() { CANCEL.store(true, Ordering::Relaxed); }
#[tauri::command]
pub async fn material_search_install() -> Result<(), String> {
    let root = model_root()?;
    let _guard = match INSTALL.try_lock() {
        Ok(guard) => guard,
        Err(_) => {
            let guard = INSTALL.lock().await;
            let previous = material_search_install_status();
            // Reopening the page joins the existing download, including its cancellation/error.
            if previous.root == root.to_string_lossy() {
                return if valid(&root) { Ok(()) } else { Err(previous.error) };
            }
            guard
        }
    };
    if model_root()? != root { return Err("缓存目录已变更，请重试".into()); }
    CANCEL.store(false, Ordering::Relaxed);
    *PROGRESS.lock().unwrap() = Some(Progress { running: true, root: root.to_string_lossy().into_owned(), phase: "正在准备画面搜索…".into(), ..Default::default() });
    let result = prepare(&root).await;
    if let Some(p) = PROGRESS.lock().unwrap().as_mut() {
        p.running = false; p.error = result.clone().err().unwrap_or_default();
        if result.is_ok() { p.phase = "模型已就绪".into(); }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    #[ignore = "downloads pinned runtime and verifies predownloaded model files in an isolated cache"]
    async fn automatic_prepare_resume_and_cache_switch() {
        let package = PathBuf::from(std::env::var("MATERIAL_SEARCH_TEST_PACKAGE").unwrap());
        let cache = std::env::temp_dir().join(format!("atelier-material-search-install-{}", std::process::id()));
        assert!(!cache.exists());
        let root = cache.join("local-models/material-search");
        std::fs::create_dir_all(root.join("models")).unwrap();
        // Complete partial model files exercise verification/promotion without downloading 865 MB again.
        for asset in &MODELS {
            std::fs::copy(package.join("models").join(asset.file), root.join("models").join(format!("{}.part", asset.file))).unwrap();
        }
        struct Restore(Option<PathBuf>);
        impl Drop for Restore { fn drop(&mut self) { crate::local_asset_download::replace_cache_root_for_test(self.0.take()); } }
        let _restore = Restore(crate::local_asset_download::replace_cache_root_for_test(Some(cache.clone())));
        assert_eq!(model_root().unwrap(), root);
        material_search_install().await.unwrap();
        assert!(valid(&root));
        let mut worker = super::super::Worker::start_at(&root, &root.join("test-worker.log")).await.unwrap();
        assert_eq!(worker.embed("text", "task: search result | query: 喷火的幻兽").await.unwrap().len(), super::super::DIM);
        worker.child.kill().await.unwrap();
        for asset in &MODELS { assert!(verified(&root.join("models").join(asset.file), asset).await); }
        // A second use must take the fast path, leaving the existing files untouched.
        let modified = std::fs::metadata(root.join("models").join(MODELS[0].file)).unwrap().modified().unwrap();
        material_search_install().await.unwrap();
        assert_eq!(modified, std::fs::metadata(root.join("models").join(MODELS[0].file)).unwrap().modified().unwrap());
        material_search_install_cancel();
        assert!(check(&root).unwrap_err().contains("暂停"));
        CANCEL.store(false, Ordering::Relaxed);
        crate::local_asset_download::replace_cache_root_for_test(Some(cache.join("changed")));
        assert!(check(&root).unwrap_err().contains("变更"));
        crate::local_asset_download::replace_cache_root_for_test(None);
        assert!(model_root().unwrap_err().contains("本地缓存目录"));
        println!("Automatic runtime download, extraction, model promotion, reuse, cancellation and cache switch passed: {}", root.display());
        // This unique test-owned directory never contains user cache data.
        std::fs::remove_dir_all(cache).unwrap();
    }
}

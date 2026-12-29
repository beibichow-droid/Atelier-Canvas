//! WebView2 缓存清理：画布黑白屏 / 卡顿时清掉浏览器层缓存。
//!
//! 运行中 WebView2 锁着这些目录，所以清理分两步：前端请求后写入标记并退出，
//! 由隐藏的 PowerShell 等本进程结束再拉起应用；下次启动在创建主窗口前删除目录。
//! 常规清理只删可重建的缓存；深度清理额外删 IndexedDB / Network（含素材库、
//! 桌宠素材、灵感库等浏览器端数据与站点登录态），需前端二次确认。
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

const BASIC_DIRS: &[&str] = &[
    "Cache",
    "Code Cache",
    "GPUCache",
    "DawnGraphiteCache",
    "DawnWebGPUCache",
    "Service Worker",
    "blob_storage",
];
const DEEP_DIRS: &[&str] = &["IndexedDB", "Network"];
const MARKER: &str = "webview-cache-cleanup.pending.json";
const RESULT: &str = "webview-cache-cleanup.last.json";

#[derive(Serialize, Deserialize)]
struct PendingCleanup {
    deep: bool,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupResult {
    deep: bool,
    freed_bytes: u64,
    failed: Vec<String>,
    finished_at: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheItem {
    name: String,
    bytes: u64,
    deep: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStatus {
    supported: bool,
    items: Vec<CacheItem>,
    last: Option<CleanupResult>,
}

fn data_root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_local_data_dir().map_err(|e| e.to_string())
}

fn profile_dir(root: &Path) -> PathBuf {
    root.join("EBWebView").join("Default")
}

fn dir_size(path: &Path) -> u64 {
    let Ok(meta) = fs::symlink_metadata(path) else { return 0 };
    if !meta.is_dir() {
        return meta.len();
    }
    fs::read_dir(path)
        .map(|entries| entries.flatten().map(|entry| dir_size(&entry.path())).sum())
        .unwrap_or(0)
}

#[tauri::command]
pub async fn webview_cache_status(app: AppHandle) -> Result<CacheStatus, String> {
    let root = data_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let profile = profile_dir(&root);
        let items = BASIC_DIRS
            .iter()
            .map(|name| (name, false))
            .chain(DEEP_DIRS.iter().map(|name| (name, true)))
            .map(|(name, deep)| CacheItem { name: name.to_string(), bytes: dir_size(&profile.join(name)), deep })
            .collect();
        let last = fs::read(root.join(RESULT)).ok().and_then(|raw| serde_json::from_slice(&raw).ok());
        CacheStatus { supported: cfg!(windows), items, last }
    })
    .await
    .map_err(|e| e.to_string())
}

/// 写入清理标记，拉起等待进程后退出；应用重启时由 [`run_pending`] 执行删除。
#[tauri::command]
pub fn webview_cache_schedule_cleanup(app: AppHandle, deep: bool) -> Result<(), String> {
    if !cfg!(windows) {
        return Err("仅 Windows 桌面版支持清理 WebView2 缓存".into());
    }
    let root = data_root(&app)?;
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let marker = serde_json::to_vec(&PendingCleanup { deep }).map_err(|e| e.to_string())?;
    fs::write(root.join(MARKER), marker).map_err(|e| format!("写入清理标记失败: {e}"))?;
    if let Err(error) = spawn_relauncher() {
        let _ = fs::remove_file(root.join(MARKER));
        return Err(error);
    }
    log::info!("[webview_cache] cleanup scheduled (deep={deep}); restarting");
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(50)).await;
        app.exit(0);
    });
    Ok(())
}

#[cfg(windows)]
fn spawn_relauncher() -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    // 路径经环境变量传入，避免中文 / 空格路径在命令行里转义出错。
    let script = "$p=Get-Process -Id $env:QDM_CLEANUP_PID -ErrorAction SilentlyContinue;\
        if($p){$p.WaitForExit(30000)|Out-Null};Start-Sleep -Milliseconds 800;\
        Start-Process -FilePath $env:QDM_CLEANUP_EXE";
    std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script])
        .env("QDM_CLEANUP_PID", std::process::id().to_string())
        .env("QDM_CLEANUP_EXE", exe)
        .creation_flags(0x0800_0000)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("启动重启进程失败: {e}"))
}

#[cfg(not(windows))]
fn spawn_relauncher() -> Result<(), String> {
    Err("仅 Windows 桌面版支持".into())
}

/// 启动早期、创建主窗口前调用。上一个进程的 WebView2 子进程可能还在退出，删除失败时短暂重试。
pub fn run_pending(app: &AppHandle) {
    let Ok(root) = data_root(app) else { return };
    let marker = root.join(MARKER);
    let Ok(raw) = fs::read(&marker) else { return };
    let _ = fs::remove_file(&marker);
    let Ok(pending) = serde_json::from_slice::<PendingCleanup>(&raw) else { return };
    let profile = profile_dir(&root);
    let names = BASIC_DIRS.iter().chain(if pending.deep { DEEP_DIRS } else { &[] });
    let mut freed_bytes = 0;
    let mut failed = Vec::new();
    for name in names {
        let path = profile.join(name);
        if !path.exists() {
            continue;
        }
        let before = dir_size(&path);
        let mut removed = false;
        for _ in 0..20 {
            if fs::remove_dir_all(&path).is_ok() || !path.exists() {
                removed = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        if removed {
            freed_bytes += before;
        } else {
            freed_bytes += before.saturating_sub(dir_size(&path));
            failed.push(name.to_string());
        }
    }
    let result = CleanupResult {
        deep: pending.deep,
        freed_bytes,
        failed,
        finished_at: SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0),
    };
    log::info!("[webview_cache] cleaned {} bytes, failed {:?}", result.freed_bytes, result.failed);
    if let Ok(raw) = serde_json::to_vec(&result) {
        let _ = fs::write(root.join(RESULT), raw);
    }
}

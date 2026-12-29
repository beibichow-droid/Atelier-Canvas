//! qiaodoumay CLI 子进程执行（内置 Chat Agent → CLI）
//! 仅本机使用：spawn `node <cli_path> <args>`，带超时、输出上限与进程树清理。
//! 路径解析优先级：显式传入 cliPath > 环境变量 QDMY_CLI_PATH > 源码仓（CARGO_MANIFEST_DIR 上级）> 打包资源。

use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const MAX_OUTPUT_CHARS: usize = 2_000_000;
const DEFAULT_TIMEOUT_MS: u64 = 120_000;
const MAX_TIMEOUT_MS: u64 = 600_000;
const MAX_ARGS: usize = 128;

#[cfg(target_os = "windows")]
fn hide_windows_console(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    command.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(target_os = "windows"))]
fn hide_windows_console(_command: &mut Command) {}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QdmCliResult {
    pub ok: bool,
    pub code: Option<i32>,
    pub timed_out: bool,
    pub stdout: String,
    pub stderr: String,
    pub duration_ms: u64,
}

fn truncate(s: String) -> String {
    let mut chars = s.chars();
    let mut out: String = chars.by_ref().take(MAX_OUTPUT_CHARS).collect();
    if chars.next().is_some() {
        out.push_str("\n…(输出过长已截断)");
    }
    out
}

fn resolve_cli_path(cli_path_override: Option<String>) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(p) = cli_path_override {
        candidates.push(PathBuf::from(p));
    }
    if let Ok(p) = std::env::var("QDMY_CLI_PATH") {
        candidates.push(PathBuf::from(p));
    }
    // 源码/开发态：CARGO_MANIFEST_DIR = <repo>/src-tauri → 上级的 cli/qiaodoumay-cli/bin
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
    if let Some(repo) = manifest.parent() {
        candidates.push(repo.join("cli/qiaodoumay-cli/bin/qiaodoumay.mjs"));
    }
    // 打包态：Tauri resources 通常在可执行文件同级或 resources 子目录。
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("cli/qiaodoumay-cli/bin/qiaodoumay.mjs"));
            candidates.push(dir.join("resources/cli/qiaodoumay-cli/bin/qiaodoumay.mjs"));
            candidates.push(dir.join("../Resources/cli/qiaodoumay-cli/bin/qiaodoumay.mjs"));
        }
    }
    for c in candidates {
        if c.is_file() {
            return Some(c);
        }
    }
    None
}

pub(crate) fn resolve_node_path() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let bundled = dir.join(if cfg!(windows) { "node.exe" } else { "node" });
            if bundled.is_file() {
                return bundled;
            }
        }
    }
    PathBuf::from("node")
}

pub(crate) fn resolve_codex_worker_path() -> Option<PathBuf> {
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut candidates = Vec::new();
    if let Some(repo) = manifest.parent() {
        candidates.push(repo.join("electron/codex-image-worker.mjs"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("resources/electron/codex-image-worker.mjs"));
            candidates.push(dir.join("electron/codex-image-worker.mjs"));
        }
    }
    candidates.into_iter().find(|candidate| candidate.is_file())
}

#[cfg(target_os = "windows")]
pub(crate) fn kill_tree(pid: u32) {
    let mut command = Command::new("taskkill");
    hide_windows_console(&mut command);
    let _ = command
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn kill_tree(pid: u32) {
    let _ = Command::new("kill")
        .arg("-9")
        .arg(pid.to_string())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

fn run_cli_blocking(
    args: Vec<String>,
    cli_path: Option<String>,
    timeout_ms: Option<u64>,
) -> Result<QdmCliResult, String> {
    if args.len() > MAX_ARGS {
        return Err("CLI 参数过多".to_string());
    }
    for a in &args {
        if a.contains('\0') {
            return Err("CLI 参数含非法字符".to_string());
        }
    }
    let cli = resolve_cli_path(cli_path).ok_or_else(|| {
        "未找到 qiaodoumay CLI（cli/qiaodoumay-cli/bin/qiaodoumay.mjs）。可用环境变量 QDMY_CLI_PATH 指定。"
            .to_string()
    })?;
    let timeout =
        Duration::from_millis(timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS).min(MAX_TIMEOUT_MS));

    let start = Instant::now();
    let mut command = Command::new(resolve_node_path());
    hide_windows_console(&mut command);
    let mut child = command
        .arg(&cli)
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("无法启动 node: {e}"))?;
    let pid = child.id();

    let mut stdout_pipe = child.stdout.take().ok_or("无法读取 stdout")?;
    let mut stderr_pipe = child.stderr.take().ok_or("无法读取 stderr")?;
    let (tx, rx) = mpsc::channel::<()>();
    let tx_out = tx.clone();
    let tx_err = tx.clone();
    let stdout_thread = thread::spawn(move || {
        let mut buf = String::new();
        let _ = stdout_pipe.read_to_string(&mut buf);
        let _ = tx_out.send(());
        buf
    });
    let stderr_thread = thread::spawn(move || {
        let mut buf = String::new();
        let _ = stderr_pipe.read_to_string(&mut buf);
        let _ = tx_err.send(());
        buf
    });
    drop(tx);

    let timed_out: bool;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let _ = rx.recv_timeout(Duration::from_secs(5));
                let code = status.code();
                let stdout = truncate(stdout_thread.join().unwrap_or_default());
                let stderr = truncate(stderr_thread.join().unwrap_or_default());
                return Ok(QdmCliResult {
                    ok: code == Some(0),
                    code,
                    timed_out: false,
                    stdout,
                    stderr,
                    duration_ms: start.elapsed().as_millis() as u64,
                });
            }
            Ok(None) => {
                if start.elapsed() >= timeout {
                    timed_out = true;
                    kill_tree(pid);
                    break;
                }
                thread::sleep(Duration::from_millis(50));
            }
            Err(e) => {
                kill_tree(pid);
                return Err(format!("等待 CLI 进程失败: {e}"));
            }
        }
    }

    let _ = rx.recv_timeout(Duration::from_secs(3));
    let stdout = truncate(stdout_thread.join().unwrap_or_default());
    let stderr = truncate(stderr_thread.join().unwrap_or_default());
    let duration_ms = start.elapsed().as_millis() as u64;
    if timed_out {
        return Ok(QdmCliResult {
            ok: false,
            code: None,
            timed_out: true,
            stdout,
            stderr,
            duration_ms,
        });
    }
    Ok(QdmCliResult {
        ok: false,
        code: None,
        timed_out: false,
        stdout,
        stderr,
        duration_ms,
    })
}

#[tauri::command]
pub async fn run_qiaodoumay_cli(
    args: Vec<String>,
    cli_path: Option<String>,
    timeout_ms: Option<u64>,
) -> Result<QdmCliResult, String> {
    tauri::async_runtime::spawn_blocking(move || run_cli_blocking(args, cli_path, timeout_ms))
        .await
        .map_err(|e| format!("CLI 任务失败: {e}"))?
}

#[tauri::command]
pub async fn run_codex_image_generation(
    request: Value,
    timeout_ms: Option<u64>,
) -> Result<QdmCliResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let worker = resolve_codex_worker_path().ok_or_else(|| {
            "未找到 Codex 图片工作器（electron/codex-image-worker.mjs）".to_string()
        })?;
        let unique = format!(
            "jianyiban-codex-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        );
        let request_dir = std::env::temp_dir().join(unique);
        fs::create_dir_all(&request_dir).map_err(|e| format!("无法创建 Codex 临时目录: {e}"))?;
        let request_path = request_dir.join("request.json");
        fs::write(
            &request_path,
            serde_json::to_vec(&request).map_err(|e| format!("Codex 请求序列化失败: {e}"))?,
        )
        .map_err(|e| format!("无法写入 Codex 请求: {e}"))?;

        let result = run_cli_blocking(
            vec![
                "--request-file".to_string(),
                request_path.to_string_lossy().to_string(),
            ],
            Some(worker.to_string_lossy().to_string()),
            Some(timeout_ms.unwrap_or(600_000).min(900_000)),
        );
        let _ = fs::remove_dir_all(&request_dir);
        result
    })
    .await
    .map_err(|e| format!("Codex 图片任务失败: {e}"))?
}

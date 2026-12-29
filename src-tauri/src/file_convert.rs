//! Small desktop bridge; the already bundled Node runtime manages Filee in app-local data.
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{ChildStdin, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

struct Run { input: ChildStdin, exclusive: bool }
static RUNS: OnceLock<Mutex<HashMap<String, Run>>> = OnceLock::new();
static STATUS: OnceLock<Mutex<HashMap<String, Value>>> = OnceLock::new();

fn worker_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    #[cfg(debug_assertions)]
    {
        let source = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../electron/file-convert-worker.mjs");
        if source.is_file() { return Ok(source); }
    }
    let resource = app.path().resource_dir().map_err(|e| e.to_string())?.join("electron/file-convert-worker.mjs");
    if resource.is_file() { return Ok(resource); }
    Err("未找到文件转换组件，请更新桌面端".into())
}

#[tauri::command]
pub fn file_convert_cancel(request_id: String) -> Result<(), String> {
    let mut runs = RUNS.get_or_init(Default::default).lock().map_err(|e| e.to_string())?;
    if let Some(run) = runs.get_mut(&request_id) { writeln!(run.input, "{{\"action\":\"cancel\"}}").map_err(|e| e.to_string())?; }
    else {
        let mut status = STATUS.get_or_init(Default::default).lock().map_err(|e| e.to_string())?;
        if !status.contains_key(&request_id) {
            if status.len() >= 64 { status.retain(|_, v| v["type"] == "progress"); }
            status.insert(request_id, json!({ "type": "cancel-requested" }));
        }
    }
    Ok(())
}

#[tauri::command]
pub fn file_convert_status(request_id: String) -> Result<Value, String> {
    Ok(STATUS.get_or_init(Default::default).lock().map_err(|e| e.to_string())?.get(&request_id).cloned().unwrap_or(Value::Null))
}

#[tauri::command]
pub async fn file_convert_request(app: tauri::AppHandle, request_id: String, request: Value) -> Result<Value, String> {
    if request_id.is_empty() || request_id.len() > 100 || !request_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') { return Err("无效请求 ID".into()); }
    if !matches!(request["action"].as_str(), Some("health" | "inspect" | "install" | "convert" | "history" | "export")) { return Err("无效文件转换操作".into()); }
    if !cfg!(windows) { return Err("文件转换目前支持 Windows 桌面版".into()); }
    let worker = crate::canvas_mcp_node_path(&worker_path(&app)?);
    let root = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("file-convert");
    let exclusive = matches!(request["action"].as_str(), Some("install" | "convert"));
    tauri::async_runtime::spawn_blocking(move || {
        let mut runs = RUNS.get_or_init(Default::default).lock().map_err(|e| e.to_string())?;
        if STATUS.get_or_init(Default::default).lock().map_err(|e| e.to_string())?.get(&request_id).is_some_and(|v| v["type"] == "cancel-requested") { return Err("已取消".into()); }
        if runs.contains_key(&request_id) || (exclusive && runs.values().any(|r| r.exclusive)) { return Err("已有文件转换或安装任务，请等待完成或取消".into()); }
        let mut command = Command::new(crate::qdm_cli::resolve_node_path());
        #[cfg(windows)]
        { use std::os::windows::process::CommandExt; command.creation_flags(0x0800_0000); }
        let mut child = command.arg(worker).arg(root).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|e| format!("文件转换组件启动失败：{e}"))?;
        let pid = child.id();
        let mut input = child.stdin.take().ok_or("转换组件输入不可用")?;
        if let Err(e) = writeln!(input, "{}", request) { crate::qdm_cli::kill_tree(pid); let _ = child.wait(); return Err(e.to_string()); }
        runs.insert(request_id.clone(), Run { input, exclusive }); drop(runs);
        let update = |event: Value| {
            if let Ok(mut status) = STATUS.get_or_init(Default::default).lock() {
                if status.len() >= 64 { status.retain(|_, v| v["type"] == "progress"); }
                status.insert(request_id.clone(), event.clone());
            }
            let _ = app.emit(&format!("file-convert-{request_id}"), event);
        };
        update(json!({ "type": "progress", "phase": "starting", "message": "正在准备…" }));
        let (tx, rx) = std::sync::mpsc::channel();
        let stdout = child.stdout.take().ok_or("转换组件输出不可用")?;
        std::thread::spawn(move || { for line in BufReader::new(stdout).lines() { match line { Ok(line) => { if tx.send(line).is_err() { break; } }, Err(_) => break } } });
        let started = Instant::now();
        let outcome = loop {
            if started.elapsed() > Duration::from_secs(7200) { break Err("文件任务超时，已停止".to_string()); }
            match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(line) => {
                    let Ok(event) = serde_json::from_str::<Value>(&line) else { continue; };
                    update(event.clone());
                    match event["type"].as_str() {
                        Some("result") => break Ok(event["result"].clone()),
                        Some("error") => break Err(event["error"].as_str().unwrap_or("文件转换失败").to_string()),
                        _ => {}
                    }
                },
                Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break Err("文件转换进程意外退出".to_string()),
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
            }
        };
        if let Ok(mut runs) = RUNS.get_or_init(Default::default).lock() { runs.remove(&request_id); }
        crate::qdm_cli::kill_tree(pid); let _ = child.wait();
        if let Err(ref error) = outcome { update(json!({ "type": "error", "error": error })); }
        outcome
    }).await.map_err(|e| e.to_string())?
}

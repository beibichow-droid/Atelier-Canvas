use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::process::{ChildStdin, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::Emitter;

static RUNS: OnceLock<Mutex<HashMap<String, ChildStdin>>> = OnceLock::new();

#[tauri::command]
pub fn respond_codex_chat_tool(request_id: String, call_id: String, result: Value) -> Result<(), String> {
    let mut runs = RUNS.get_or_init(Default::default).lock().map_err(|e| e.to_string())?;
    let input = runs.get_mut(&request_id).ok_or("Codex 工具请求已结束")?;
    writeln!(input, "{}", json!({"action": "tool-result", "callId": call_id, "result": result})).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn cancel_codex_chat(request_id: String) -> Result<(), String> {
    let mut runs = RUNS.get_or_init(Default::default).lock().map_err(|e| e.to_string())?;
    if let Some(input) = runs.get_mut(&request_id) {
        writeln!(input, "{{\"action\":\"cancel\"}}").map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn run_codex_chat(app: tauri::AppHandle, request_id: String, request: Value) -> Result<Value, String> {
    if request_id.is_empty() || request_id.len() > 100 || !request_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("无效的 Codex 请求 ID".into());
    }
    if !matches!(request["action"].as_str(), Some("models" | "chat" | "agent" | "studio-agent")) {
        return Err("无效的 Codex 操作".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let worker = super::qdm_cli::resolve_codex_worker_path()
            .and_then(|p| p.parent().map(|dir| dir.join("codex-chat-worker.mjs")))
            .filter(|p| p.is_file()).ok_or("未找到 Codex Chat 工作器，请更新桌面端")?;
        let mut command = Command::new(super::qdm_cli::resolve_node_path());
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        let mut child = command.arg(worker).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
            .spawn().map_err(|e| format!("启动 Codex Chat 失败: {e}"))?;
        let pid = child.id();
        let mut registered = false;
        let outcome = (|| -> Result<Value, String> {
            let mut stdin = child.stdin.take().ok_or("Codex stdin 不可用")?;
            writeln!(stdin, "{}", request).map_err(|e| e.to_string())?;
            let mut runs = RUNS.get_or_init(Default::default).lock().map_err(|e| e.to_string())?;
            if runs.contains_key(&request_id) { return Err("Codex 请求 ID 重复".into()); }
            runs.insert(request_id.clone(), stdin);
            registered = true;
            drop(runs);
            let event_name = format!("codex-chat-{}", request_id);
            let _ = app.emit(&event_name, json!({ "type": "started" }));
            let stdout = child.stdout.take().ok_or("Codex stdout 不可用")?;
            let (tx, rx) = std::sync::mpsc::channel();
            std::thread::spawn(move || {
                for line in BufReader::new(stdout).lines() {
                    match line {
                        Ok(line) => { if tx.send(line).is_err() { break; } }
                        Err(_) => break,
                    }
                }
            });
            let started = Instant::now();
            let timeout = if request["action"] == "models" { 120 } else { 1800 };
            loop {
                if started.elapsed() > Duration::from_secs(timeout) { return Err("Codex 请求超时".into()); }
                match rx.recv_timeout(Duration::from_millis(200)) {
                    Ok(line) => {
                        let Ok(event) = serde_json::from_str::<Value>(&line) else { continue; };
                        match event["type"].as_str() {
                            Some("result") => return Ok(event["result"].clone()),
                            Some("error") => return Err(event["message"].as_str().unwrap_or("Codex 对话失败").into()),
                            _ => { let _ = app.emit(&event_name, event); }
                        }
                    }
                    Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => return Err("Codex 连接已关闭".into()),
                    Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
                }
            }
        })();
        if registered {
            if let Ok(mut runs) = RUNS.get_or_init(Default::default).lock() { runs.remove(&request_id); }
        }
        super::qdm_cli::kill_tree(pid);
        let _ = child.wait();
        outcome
    }).await.map_err(|e| e.to_string())?
}

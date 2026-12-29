use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{Mutex, OnceLock},
};
use tauri::{Emitter, Manager};

fn component(app: &tauri::AppHandle, name: &str) -> Result<Command, String> {
    let exe = app.path().resource_dir().map_err(|e| e.to_string())?.join("sketch-ui/sketch_ui.exe");
    let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tools/sketch-ui").join(name);
    let mut cmd = if cfg!(debug_assertions) && file.is_file() {
        let mut cmd = Command::new("python");
        cmd.args(["-X", "utf8", "-B"]).arg(file);
        cmd
    } else if exe.is_file() {
        let mut cmd = Command::new(exe);
        if name == "agent_runner.py" { cmd.arg("agent"); }
        cmd
    } else {
        return Err("UI 草图精绘组件缺失，请重新安装 Atelier".into());
    };
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    Ok(cmd)
}

fn dir(s: &str) -> Result<(), String> {
    if Path::new(s).is_absolute() { Ok(()) } else { Err("请指定绝对工作目录".into()) }
}

#[tauri::command]
pub async fn sketch_ui_job(app: tauri::AppHandle, action: String, workdir: String, payload: Value) -> Result<Value, String> {
    dir(&workdir)?;
    if !matches!(action.as_str(), "init" | "get" | "plan" | "submit" | "review" | "preview" | "export") {
        return Err("未知图层操作".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        // The worker publishes job.json by atomic rename. Polling it must not unpack a one-file executable.
        if action == "get" {
            let file = Path::new(&workdir).join("job.json");
            let bytes = std::fs::read(file).map_err(|e| format!("无法读取草图任务：{e}"))?;
            let mut job: Value = serde_json::from_slice(&bytes).map_err(|e| format!("草图任务格式错误：{e}"))?;
            if job["schemaVersion"] != 1 || !job["layers"].is_array() { return Err("所选目录不是 UI 草图精绘任务".into()); }
            if let Some(map) = job.as_object_mut() { map.retain(|k, _| !k.starts_with('_')); }
            let mut reply = json!({ "ok": true, "workdir": workdir });
            for (path, rev) in [("psdPath", "exportRevision"), ("previewPath", "previewRevision")] {
                if job[rev] == job["revision"] && job[path].as_str().is_some_and(|p| Path::new(p).is_file()) {
                    reply[path] = job[path].clone();
                }
            }
            reply["job"] = job;
            return Ok(reply);
        }
        let mut cmd = component(&app, "sketch_ui.py")?;
        let mut child = cmd.arg(action).arg("--workdir").arg(workdir)
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()
            .map_err(|e| format!("无法启动分层组件，请检查 Python、Pillow 和 psd-tools：{e}"))?;
        child.stdin.take().ok_or("没有输入管道")?.write_all(&serde_json::to_vec(&payload).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        let out = child.wait_with_output().map_err(|e| e.to_string())?;
        let data: Value = serde_json::from_slice(&out.stdout).map_err(|_| format!("分层组件未返回结果：{}", String::from_utf8_lossy(&out.stderr).trim()))?;
        if !out.status.success() || data["ok"] != true {
            return Err(data["error"].as_str().unwrap_or("分层操作失败").to_owned());
        }
        Ok(data)
    }).await.map_err(|e| e.to_string())?
}

static RUNS: OnceLock<Mutex<HashMap<String, (PathBuf, u32)>>> = OnceLock::new();

#[tauri::command]
pub fn sketch_ui_cancel(request_id: String) -> Result<(), String> {
    let runs = RUNS.get_or_init(Default::default).lock().map_err(|e| e.to_string())?;
    if let Some((_, pid)) = runs.get(&request_id) { crate::qdm_cli::kill_tree(*pid); }
    Ok(())
}

#[tauri::command]
pub async fn sketch_ui_agent(app: tauri::AppHandle, request_id: String, workdir: String, stage: String, layer_id: Option<String>) -> Result<String, String> {
    dir(&workdir)?;
    if !matches!(stage.as_str(), "plan" | "paint") || uuid::Uuid::parse_str(&request_id).is_err() {
        return Err("无效的 Agent 操作".into());
    }
    let launch = crate::canvas_mcp_launch_info(app.clone())?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = component(&app, "agent_runner.py")?;
        let workdir = std::fs::canonicalize(workdir).map_err(|_| "请先建立草图任务")?;
        let normal = crate::canvas_mcp_node_path(&workdir);
        let mcp = launch["args"][0].as_str().ok_or("画布 MCP 路径不可用")?;
        cmd.arg(&stage).arg("--workdir").arg(&normal).arg("--server").arg(mcp);
        if let Some(id) = layer_id { cmd.arg("--layer-id").arg(id); }
        if let Some(node) = launch["command"].as_str() { cmd.env("ATELIER_SKETCH_NODE", node); }
        let runs = RUNS.get_or_init(Default::default);
        let mut child = {
            let mut running = runs.lock().map_err(|e| e.to_string())?;
            if running.contains_key(&request_id) || running.values().any(|(d, _)| d == &workdir) {
                return Err("此任务已有 Agent 正在运行".into());
            }
            let proc = cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
            running.insert(request_id.clone(), (workdir, proc.id()));
            proc
        };
        let outcome = (|| {
            let event = format!("sketch-ui-{request_id}");
            let _ = app.emit(&event, json!({"message":"Agent 已启动","started":true}));
            let mut stderr = child.stderr.take().ok_or("无法读取标准错误")?;
            let errors = std::thread::spawn(move || { let mut text = String::new(); let _ = stderr.read_to_string(&mut text); text });
            let mut message = String::new();
            let mut complete = None;
            for line in BufReader::new(child.stdout.take().ok_or("无法读取输出")?).lines() {
                let value: Value = match serde_json::from_str(&line.map_err(|e| e.to_string())?) { Ok(v) => v, Err(_) => continue };
                if value["type"] == "result" && value["ok"] == true {
                    let count = value["job"]["layers"].as_array().map_or(0, Vec::len);
                    complete = Some(if stage == "plan" { format!("已规划 {count} 个图层，可检查方案和整屏试拼。") }
                        else { "本次绘制与审图已结束，结果已保存在任务中。".to_string() });
                }
                if let Some(text) = value["message"].as_str().or(value["error"].as_str()) {
                    message = text.to_owned();
                    let _ = app.emit(&event, json!({"message":text}));
                }
            }
            let status = child.wait().map_err(|e| e.to_string())?;
            let diagnostic = errors.join().unwrap_or_default();
            if !status.success() {
                return Err(if !message.is_empty() {message} else if diagnostic.trim().is_empty() {"Agent 已停止，请核对已提交的画布任务".into()} else {diagnostic.trim().to_owned()});
            }
            complete.ok_or_else(|| "Agent 未返回完成回执，请核对任务状态。".to_string())
        })();
        runs.lock().map_err(|e| e.to_string())?.remove(&request_id);
        outcome
    }).await.map_err(|e| e.to_string())?
}

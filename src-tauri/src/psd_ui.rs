//! PSD → Unity UI 拆图桥接。
//! 读图层 / 生成方案 / 保存规则与覆盖：启动打包好的 psd_ui 命令行，按行回传进度。
//! 切图：命令行生成 run.jsx → 复用画布的 Photoshop 连接器（COM DoJavaScript）执行 → 命令行整理 manifest。
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;
use tauri::{Emitter, Manager};

/// 调试版优先仓库内 tools/psd-ui/psd_ui.py（便于即时生效），找不到或发布版使用 resources/psd-ui/psd_ui.exe。
fn tool_command(app: &tauri::AppHandle) -> Result<Command, String> {
    #[cfg(debug_assertions)]
    {
        let script = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tools/psd-ui/psd_ui.py");
        if script.is_file() {
            let mut command = Command::new("python");
            command.arg("-X").arg("utf8").arg(script);
            return Ok(command);
        }
    }
    if let Ok(dir) = app.path().resource_dir() {
        let exe = dir.join("psd-ui/psd_ui.exe");
        if exe.is_file() {
            return Ok(Command::new(exe));
        }
    }
    Err("未找到 PSD 拆图组件，请更新桌面端".into())
}

fn valid_id(request_id: &str) -> Result<(), String> {
    if request_id.is_empty()
        || request_id.len() > 100
        || !request_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err("无效请求 ID".into());
    }
    Ok(())
}

fn validate_workdir(workdir: &str) -> Result<PathBuf, String> {
    let dir = PathBuf::from(workdir);
    if !dir.is_absolute() || !dir.join("structure.json").is_file() {
        return Err("请先读取 PSD 图层结构".into());
    }
    Ok(dir)
}

fn emit(app: &tauri::AppHandle, request_id: &str, message: &str) {
    let _ = app.emit(
        &format!("psd-ui-{request_id}"),
        json!({ "type": "progress", "message": message }),
    );
}

fn read_json_or_empty(path: &Path) -> Value {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .unwrap_or_else(|| json!({}))
}

/// 同步运行命令行：stdout 逐行推送，stderr 单独线程读取（避免管道写满卡死子进程）。
fn run_tool(app: &tauri::AppHandle, request_id: &str, args: &[String]) -> Result<Vec<String>, String> {
    let mut command = tool_command(app)?;
    command
        .args(args)
        .env("PYTHONIOENCODING", "utf-8")
        .env("PYTHONUNBUFFERED", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let mut child = command.spawn().map_err(|e| format!("PSD 拆图组件启动失败：{e}"))?;
    let mut stderr = child.stderr.take().ok_or("拆图组件错误输出不可用")?;
    let err_reader = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = stderr.read_to_string(&mut s);
        s
    });
    let stdout = child.stdout.take().ok_or("拆图组件输出不可用")?;
    let mut lines: Vec<String> = Vec::new();
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        emit(app, request_id, &line);
        if lines.len() < 400 {
            lines.push(line);
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let err = err_reader.join().unwrap_or_default();
    if !status.success() {
        let detail = err
            .lines()
            .filter(|l| !l.trim().is_empty())
            .last()
            .map(str::to_string)
            .or_else(|| lines.last().cloned())
            .unwrap_or_default();
        return Err(format!("拆图失败（退出码 {}）：{detail}", status.code().unwrap_or(-1)));
    }
    Ok(lines)
}

#[tauri::command]
pub async fn psd_ui_run(app: tauri::AppHandle, request_id: String, args: Vec<String>) -> Result<Value, String> {
    valid_id(&request_id)?;
    if !matches!(args.first().map(String::as_str), Some("inspect" | "plan")) {
        return Err("无效 PSD 拆图操作".into());
    }
    if !cfg!(windows) {
        return Err("PSD 拆图目前支持 Windows 桌面版".into());
    }
    let workdir = match args[0].as_str() {
        "inspect" => args.iter().position(|a| a == "--out").and_then(|i| args.get(i + 1)).cloned(),
        _ => args.get(1).cloned(),
    }
    .ok_or("缺少工作目录")?;
    tauri::async_runtime::spawn_blocking(move || {
        let lines = run_tool(&app, &request_id, &args)?;
        let dir = Path::new(&workdir);
        let text = std::fs::read_to_string(dir.join("plan.json"))
            .map_err(|e| format!("读取拆分方案失败：{e}"))?;
        let plan: Value = serde_json::from_str(&text).map_err(|e| format!("拆分方案格式错误：{e}"))?;
        let overrides = read_json_or_empty(&dir.join("overrides.json"));
        let rules = read_json_or_empty(&dir.join("rules.json"));
        Ok(json!({ "lines": lines, "plan": plan, "overrides": overrides, "rules": rules }))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 读取工作目录的 structure.json / overrides.json / rules.json（供前端节点编辑和 LLM 辅助分析）。
#[tauri::command]
pub async fn psd_ui_read_state(workdir: String) -> Result<Value, String> {
    let dir = validate_workdir(&workdir)?;
    tauri::async_runtime::spawn_blocking(move || {
        let s_text = std::fs::read_to_string(dir.join("structure.json"))
            .map_err(|e| format!("读取图层结构失败：{e}"))?;
        let structure: Value =
            serde_json::from_str(&s_text).map_err(|e| format!("图层结构格式错误：{e}"))?;
        let overrides = read_json_or_empty(&dir.join("overrides.json"));
        let rules = read_json_or_empty(&dir.join("rules.json"));
        Ok(json!({ "structure": structure, "overrides": overrides, "rules": rules }))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 写入 overrides.json / rules.json 并立即重建 plan.json 返回。
#[tauri::command]
pub async fn psd_ui_save_config(
    app: tauri::AppHandle,
    request_id: String,
    workdir: String,
    overrides: Option<Value>,
    rules: Option<Value>,
) -> Result<Value, String> {
    valid_id(&request_id)?;
    if !cfg!(windows) {
        return Err("PSD 拆图目前支持 Windows 桌面版".into());
    }
    let dir = validate_workdir(&workdir)?;
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(ov) = overrides {
            let text = serde_json::to_string_pretty(&ov).map_err(|e| format!("序列化 overrides 失败：{e}"))?;
            std::fs::write(dir.join("overrides.json"), text).map_err(|e| format!("写入 overrides.json 失败：{e}"))?;
        }
        if let Some(r) = rules {
            let text = serde_json::to_string_pretty(&r).map_err(|e| format!("序列化 rules 失败：{e}"))?;
            std::fs::write(dir.join("rules.json"), text).map_err(|e| format!("写入 rules.json 失败：{e}"))?;
        }
        run_tool(&app, &request_id, &["plan".into(), workdir.clone()])?;
        let text = std::fs::read_to_string(dir.join("plan.json"))
            .map_err(|e| format!("读取拆分方案失败：{e}"))?;
        let plan: Value = serde_json::from_str(&text).map_err(|e| format!("拆分方案格式错误：{e}"))?;
        let saved_ov = read_json_or_empty(&dir.join("overrides.json"));
        let saved_rules = read_json_or_empty(&dir.join("rules.json"));
        Ok(json!({ "plan": plan, "overrides": saved_ov, "rules": saved_rules }))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 读 Photoshop 写的 ps_log.txt，取最后一条 “当前/总数 文件名”。
fn last_progress(log: &Path) -> Option<String> {
    let text = std::fs::read_to_string(log).ok()?;
    text.lines().rev().find_map(|l| {
        let head = l.split_whitespace().next()?;
        let (cur, total) = head.split_once('/')?;
        (cur.parse::<u32>().is_ok() && total.parse::<u32>().is_ok())
            .then(|| format!("PROGRESS export {cur} {total}"))
    })
}

/// 从 `prepare` 的标准输出解析 `PROGRESS export 0 <N>` 中的待切图总数。
fn parse_prepare_image_count(lines: &[String]) -> Option<usize> {
    lines.iter().rev().find_map(|line| {
        let mut parts = line.split_whitespace();
        if parts.next() == Some("PROGRESS") && parts.next() == Some("export") {
            parts.next()?;
            return parts.next()?.parse::<usize>().ok();
        }
        None
    })
}

/// 将路径转为 ES3 纯 ASCII 字符串字面量（中文转 \uXXXX），避免 ExtendScript 路径编码异常。
fn js_ascii_path(path: &Path) -> String {
    let raw = path.to_string_lossy().replace('\\', "/");
    let mut out = String::with_capacity(raw.len() + 16);
    for ch in raw.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            c if c.is_ascii() && !c.is_control() => out.push(c),
            c => {
                let mut buf = [0u16; 2];
                for u in c.encode_utf16(&mut buf) {
                    out.push_str(&format!("\\u{u:04x}"));
                }
            }
        }
    }
    out
}

#[tauri::command]
pub async fn psd_ui_export(
    app: tauri::AppHandle,
    request_id: String,
    workdir: String,
    artboard_id: Option<i64>,
    out_dir: Option<String>,
) -> Result<Value, String> {
    valid_id(&request_id)?;
    if !cfg!(windows) {
        return Err("PSD 拆图目前支持 Windows 桌面版".into());
    }
    let dir = PathBuf::from(&workdir);
    if !dir.is_absolute() || !dir.join("plan.json").is_file() {
        return Err("请先读取 PSD 图层结构".into());
    }
    let export_dir = match out_dir.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(custom) => {
            let p = PathBuf::from(custom);
            if !p.is_absolute() {
                return Err("切图输出目录必须是绝对路径".into());
            }
            std::fs::create_dir_all(&p).map_err(|e| format!("创建切图输出目录失败：{e}"))?;
            p
        }
        None => dir.clone(),
    };
    let out_dir_arg = (export_dir != dir).then(|| export_dir.to_string_lossy().to_string());

    tauri::async_runtime::spawn_blocking(move || {
        let mut prep_args = vec!["prepare".to_string(), workdir.clone()];
        let mut fin_args = vec!["finalize".to_string(), workdir.clone()];
        if let Some(ab) = artboard_id {
            prep_args.push("--artboard".into());
            prep_args.push(ab.to_string());
            fin_args.push("--artboard".into());
            fin_args.push(ab.to_string());
        }
        if let Some(ref custom_out) = out_dir_arg {
            prep_args.push("--out-dir".into());
            prep_args.push(custom_out.clone());
            fin_args.push("--out-dir".into());
            fin_args.push(custom_out.clone());
        }
        let prep_lines = run_tool(&app, &request_id, &prep_args)?;

        let run_jsx = dir.join("run.jsx");
        if !run_jsx.is_file() {
            return Err("未生成切图脚本 run.jsx".into());
        }
        // 以 prepare 输出的 "PROGRESS export 0 <N>" 为准判断是否需要调用 Photoshop，
        // 绝不能用全文包含 `"images":[]` 判断（export_layers.jsx 代码体内本身就含该字面量！）。
        let has_images = parse_prepare_image_count(&prep_lines).map(|n| n > 0).unwrap_or(true);
        if has_images {
            // 用极简 $.evalFile 加载磁盘上的 UTF-8 BOM 脚本，绕过 COM DoJavaScript 大脚本/长行限制
            let loader = format!(
                "(function(){{try{{var f=new File(\"{}\");if(!f.exists)return \"ERR:找不到脚本文件 \"+f.fsName;var r=$.evalFile(f);return r==null?\"\":String(r);}}catch(e){{return \"ERR:\"+String(e)+\" (line \"+e.line+\")\";}}}})()",
                js_ascii_path(&run_jsx)
            );
            emit(&app, &request_id, "正在连接 Photoshop…");
            let (tx, rx) = std::sync::mpsc::channel();
            std::thread::spawn(move || {
                let _ = tx.send(crate::photoshop_connector::run_photoshop_source(&loader));
            });
            let log = dir.join("ps_log.txt");
            let mut last = String::new();
            let mut waited_ms = 0u64;
            let mut warned_slow = false;
            let outcome = loop {
                match rx.recv_timeout(Duration::from_millis(500)) {
                    Ok(result) => break result,
                    Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                        waited_ms += 500;
                        if let Some(p) = last_progress(&log) {
                            if p != last {
                                emit(&app, &request_id, &p);
                                last = p;
                            }
                        } else if !warned_slow && waited_ms >= 20_000 {
                            warned_slow = true;
                            emit(&app, &request_id, "Photoshop 响应较慢，请检查是否有弹窗未关闭或重启 Photoshop…");
                        }
                    }
                    Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                        break Err("Photoshop 连接线程异常退出".into())
                    }
                }
            };
            let js_reply = outcome?;
            if let Some(err_msg) = js_reply.trim().strip_prefix("ERR:") {
                return Err(format!("Photoshop 执行出错：{}", err_msg.trim()));
            }
            if !dir.join("ps_result.json").is_file() {
                let hint = if js_reply.trim().is_empty() {
                    "请确认 Photoshop 桌面版正常运行且无未关闭弹窗（如后台残留僵死进程可重启 Photoshop 后重试）".to_string()
                } else {
                    format!("Photoshop 返回：{}", js_reply.trim())
                };
                return Err(format!("Photoshop 未生成切图结果：{hint}"));
            }
        }
        run_tool(&app, &request_id, &fin_args)?;
        let manifest_path = export_dir.join("manifest.json");
        let text = std::fs::read_to_string(&manifest_path)
            .map_err(|e| format!("读取 manifest 失败：{e}"))?;
        let manifest: Value =
            serde_json::from_str(&text).map_err(|e| format!("manifest 格式错误：{e}"))?;
        Ok(json!({
            "manifest": manifest_path.to_string_lossy(),
            "outDir": export_dir.to_string_lossy(),
            "spriteMap": manifest.get("spriteMap").cloned().unwrap_or_else(|| json!({})),
            "stats": manifest.get("stats").cloned().unwrap_or_else(|| json!({})),
            "artboardManifests": manifest.get("artboardManifests").cloned().unwrap_or_else(|| json!([])),
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_prepare_progress_image_count() {
        assert_eq!(
            parse_prepare_image_count(&["PROGRESS export 0 42".into()]),
            Some(42)
        );
        assert_eq!(
            parse_prepare_image_count(&["其他日志".into(), "PROGRESS export 0 0".into()]),
            Some(0)
        );
        assert_eq!(parse_prepare_image_count(&["无进度行".into()]), None);
    }

    #[test]
    fn encodes_non_ascii_path_to_es3_ascii_escapes() {
        let escaped = js_ascii_path(Path::new(r"C:\Users\中文\run.jsx"));
        assert_eq!(escaped, r"C:/Users/\u4e2d\u6587/run.jsx");
    }
}

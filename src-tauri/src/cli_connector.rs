//! 脚本启动型连接器：After Effects（`AfterFX.exe -r` 把脚本交给正在运行的 AE）、
//! Houdini（后台无界面 hython 打开并保存工程文件）。Blender / Maya / Unity / Unreal 走软件内实时桥接，见 bridge_connector。
//! 运行时脚本在编译期内嵌；每次请求写入临时脚本与配置，由脚本写回执文件，前端信封与 COM 连接器一致。

use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tokio::sync::oneshot;

const MAX_CODE_CHARS: usize = 60_000;
const MAX_TARGET_CHARS: usize = 1024;
const SCRIPT_TIMEOUT: Duration = Duration::from_secs(300);
const LAUNCH_TIMEOUT: Duration = Duration::from_secs(180);
const AE_SCRIPT_PREF: &str = "\"Pref_SCRIPTING_FILE_NETWORK_SECURITY\"";

#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind {
    /// 发给正在运行的 After Effects，结果靠回执文件轮询。
    AfterEffects,
    /// hython：直接运行脚本，工程文件由运行时脚本打开。
    PythonHost,
}

pub struct CliApp {
    key: &'static str,
    label: &'static str,
    kind: Kind,
    /// 可执行文件名，用于识别运行中的进程和校验自定义路径。
    executable: &'static str,
    runtime: &'static str,
    extension: &'static str,
    /// 允许打开的工程文件扩展名；After Effects 的目标是合成名，不是文件。
    project_extensions: &'static [&'static str],
    candidates: fn() -> Vec<PathBuf>,
    busy: AtomicBool,
}

static AFTER_EFFECTS: CliApp = CliApp {
    key: "aftereffects",
    label: "After Effects",
    kind: Kind::AfterEffects,
    executable: "AfterFX.exe",
    runtime: include_str!("../../cli/qiaodoumay-cli/lib/aftereffects-runtime.jsx"),
    extension: "jsx",
    project_extensions: &[],
    candidates: after_effects_candidates,
    busy: AtomicBool::new(false),
};

static HOUDINI: CliApp = CliApp {
    key: "houdini",
    label: "Houdini",
    kind: Kind::PythonHost,
    executable: "hython.exe",
    runtime: include_str!("../../cli/qiaodoumay-cli/lib/houdini-runtime.py"),
    extension: "py",
    project_extensions: &["hip", "hipnc", "hiplc"],
    candidates: houdini_candidates,
    busy: AtomicBool::new(false),
};

fn cancels() -> &'static Mutex<HashMap<String, oneshot::Sender<()>>> {
    static CANCELS: OnceLock<Mutex<HashMap<String, oneshot::Sender<()>>>> = OnceLock::new();
    CANCELS.get_or_init(Default::default)
}

// ---------- 安装位置发现 ----------

pub(crate) fn program_files() -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = Vec::new();
    for name in ["ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(value) = std::env::var_os(name) {
            let path = PathBuf::from(value);
            if !roots.contains(&path) { roots.push(path); }
        }
    }
    roots
}

/// `base` 下名称以 `prefix` 开头的目录，按名称倒序（新版本优先）。
pub(crate) fn versioned_dirs(base: &Path, prefix: &str) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::fs::read_dir(base).into_iter().flatten().flatten()
        .filter(|entry| entry.path().is_dir() && entry.file_name().to_string_lossy().to_lowercase().starts_with(&prefix.to_lowercase()))
        .map(|entry| entry.path())
        .collect();
    dirs.sort_by(|a, b| b.cmp(a));
    dirs
}

pub(crate) fn running_executable(name: &str) -> Option<PathBuf> {
    let mut system = sysinfo::System::new();
    system.refresh_processes();
    let found = system.processes_by_exact_name(name).find_map(|process| process.exe().map(Path::to_path_buf));
    found
}

fn process_running(name: &str) -> bool {
    let mut system = sysinfo::System::new();
    system.refresh_processes();
    let running = system.processes_by_exact_name(name).next().is_some();
    running
}

fn after_effects_candidates() -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = running_executable("AfterFX.exe").into_iter().collect();
    #[cfg(windows)]
    {
        use winreg::{enums::HKEY_LOCAL_MACHINE, RegKey};
        if let Ok(root) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey("SOFTWARE\\Adobe\\After Effects") {
            let mut versions: Vec<String> = root.enum_keys().flatten().collect();
            versions.sort_by(|a, b| b.cmp(a));
            for version in versions {
                if let Ok(install) = root.open_subkey(&version).and_then(|key| key.get_value::<String, _>("InstallPath")) {
                    paths.push(Path::new(&install).join("AfterFX.exe"));
                }
            }
        }
    }
    for root in program_files() {
        for dir in versioned_dirs(&root.join("Adobe"), "Adobe After Effects") {
            paths.push(dir.join("Support Files").join("AfterFX.exe"));
        }
    }
    paths
}

fn houdini_candidates() -> Vec<PathBuf> {
    program_files().iter()
        .flat_map(|root| versioned_dirs(&root.join("Side Effects Software"), "Houdini"))
        .map(|dir| dir.join("bin").join("hython.exe"))
        .collect()
}

pub(crate) fn same_name(path: &Path, name: &str) -> bool {
    path.file_name().map(|file| file.to_string_lossy().eq_ignore_ascii_case(name)).unwrap_or(false)
}

/// 用户在连接器页填写的路径优先；只接受该软件的可执行文件名，避免借此启动任意程序。
fn locate(app: &CliApp, custom: &str) -> Result<Option<PathBuf>, String> {
    if !custom.is_empty() {
        let mut path = PathBuf::from(custom.trim_matches('"'));
        // 填的是安装文件夹时，补上可执行文件名。
        if path.is_dir() { path = path.join(app.executable); }
        if !path.is_absolute() || !path.is_file() || !same_name(&path, app.executable) {
            return Err(format!("自定义路径需要指向本机的 {}", app.executable));
        }
        return Ok(Some(path));
    }
    Ok((app.candidates)().into_iter().find(|path| path.is_file()))
}

// ---------- 请求 ----------

struct Request {
    action: String,
    request_id: String,
    code: String,
    target: String,
    executable_path: String,
    workspace_root: String,
}

fn parse_request(app: &CliApp, value: &Value) -> Result<Request, String> {
    let label = app.label;
    let text = |key: &str| value.get(key).and_then(Value::as_str).unwrap_or_default().trim().to_string();
    let action = text("action");
    if !["status", "connect", "inspect", "execute", "preview", "cancel", "install"].contains(&action.as_str()) {
        return Err(format!("未知 {label} 操作"));
    }
    let request_id = text("requestId");
    if uuid::Uuid::parse_str(&request_id).is_err() {
        return Err(format!("{label} 请求 ID 无效"));
    }
    let target = text("target");
    if target.chars().count() > MAX_TARGET_CHARS {
        return Err(format!("{label} 目标过长"));
    }
    let scoped = ["connect", "inspect", "execute", "preview"].contains(&action.as_str());
    if !target.is_empty() && !app.project_extensions.is_empty() && scoped {
        let path = Path::new(&target);
        let extension = path.extension().map(|ext| ext.to_string_lossy().to_lowercase()).unwrap_or_default();
        if !path.is_absolute() || !path.is_file() || !app.project_extensions.contains(&extension.as_str()) {
            return Err(format!("file_path 需要是已存在的 {label} 工程（.{}）的绝对路径；新建场景传空字符串", app.project_extensions.join(" / .")));
        }
    }
    let workspace_root = text("workspaceRoot");
    if ["execute", "preview"].contains(&action.as_str()) && (!Path::new(&workspace_root).is_absolute() || !Path::new(&workspace_root).is_dir()) {
        return Err("请先选择当前对话的工作区".into());
    }
    let code = value.get("code").and_then(Value::as_str).unwrap_or_default().to_string();
    if action == "execute" && (code.trim().is_empty() || code.chars().count() > MAX_CODE_CHARS) {
        return Err(format!("{label} 脚本不能为空，且不能超过 {MAX_CODE_CHARS} 字符"));
    }
    Ok(Request { action, request_id, code, target, executable_path: text("executablePath"), workspace_root })
}

/// After Effects 每个版本的主首选项文件（文件名随界面语言变化，如 "Prefs.txt" / "设置.txt"）。
fn after_effects_pref_files() -> Vec<PathBuf> {
    let Some(appdata) = std::env::var_os("APPDATA") else { return Vec::new() };
    let mut files = Vec::new();
    for dir in versioned_dirs(&Path::new(&appdata).join("Adobe").join("After Effects"), "") {
        for entry in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if !name.starts_with("Adobe After Effects") || !name.ends_with(".txt") || name.contains("-indep-") { continue; }
            if std::fs::read_to_string(entry.path()).map(|text| text.contains("[\"Main Pref Section v2\"]")).unwrap_or(false) {
                files.push(entry.path());
            }
        }
    }
    files
}

fn ae_script_access_enabled(text: &str) -> bool {
    text.lines().any(|line| {
        let line = line.trim();
        line.starts_with(AE_SCRIPT_PREF) && matches!(line[AE_SCRIPT_PREF.len()..].trim().trim_start_matches('=').trim(), "\"1\"" | "01" | "1")
    })
}

fn enable_ae_script_access(text: &str) -> String {
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let mut lines: Vec<String> = text.split(newline).map(str::to_string).collect();
    let entry = format!("\t{AE_SCRIPT_PREF} = \"1\"");
    if let Some(line) = lines.iter_mut().find(|line| line.trim().starts_with(AE_SCRIPT_PREF)) {
        *line = entry;
    } else if let Some(index) = lines.iter().position(|line| line.trim() == "[\"Main Pref Section v2\"]") {
        lines.insert(index + 1, entry);
    }
    lines.join(newline)
}

/// 宿主侧桥接件状态；不需要插件的软件返回 null。
fn plugin_status(app: &CliApp) -> Value {
    match app.kind {
        Kind::AfterEffects => {
            let files = after_effects_pref_files();
            let installed = !files.is_empty() && files.iter().all(|file| std::fs::read_to_string(file).map(|text| ae_script_access_enabled(&text)).unwrap_or(false));
            json!({ "name": "脚本访问权限", "installed": installed, "ready": !files.is_empty(),
                "detail": if files.is_empty() { "还没有找到 After Effects 首选项，请先启动并退出一次 After Effects" } else if installed { "已允许脚本写入文件和访问网络" } else { "将开启「允许脚本写入文件和访问网络」；安装前请先退出 After Effects" } })
        }
        _ => Value::Null,
    }
}

fn install_plugin(app: &CliApp) -> Result<(), String> {
    match app.kind {
        Kind::AfterEffects => {
            if process_running(app.executable) { return Err("请先退出 After Effects：它退出时会用内存里的设置覆盖首选项文件".into()); }
            let files = after_effects_pref_files();
            if files.is_empty() { return Err("还没有找到 After Effects 首选项，请先启动并退出一次 After Effects 再安装".into()); }
            for file in files {
                let text = std::fs::read_to_string(&file).map_err(|e| format!("读取首选项失败: {e}"))?;
                if ae_script_access_enabled(&text) { continue; }
                let backup = PathBuf::from(format!("{}.atelier-backup", file.to_string_lossy()));
                if !backup.exists() { std::fs::write(&backup, &text).map_err(|e| format!("备份首选项失败: {e}"))?; }
                std::fs::write(&file, enable_ae_script_access(&text)).map_err(|e| format!("写入首选项失败: {e}"))?;
            }
            Ok(())
        }
        _ => Err(format!("{} 不需要安装插件", app.label)),
    }
}

fn forward(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

struct Files {
    script: PathBuf,
    config: PathBuf,
    result: PathBuf,
    preview: Option<PathBuf>,
}

impl Files {
    fn cleanup(&self) {
        for path in [&self.script, &self.config, &self.result] { let _ = std::fs::remove_file(path); }
    }
}

fn prepare(app: &CliApp, request: &Request) -> Result<Files, String> {
    let dir = std::env::temp_dir().join("atelier-connectors").join(app.key);
    std::fs::create_dir_all(&dir).map_err(|e| format!("无法创建 {} 临时目录: {e}", app.label))?;
    let preview = if request.action == "preview" {
        let preview_dir = Path::new(&request.workspace_root).join(".atelier").join(app.key);
        std::fs::create_dir_all(&preview_dir).map_err(|e| format!("无法创建预览目录: {e}"))?;
        Some(preview_dir.join(format!("{}.png", request.request_id)))
    } else { None };
    Ok(Files {
        script: dir.join(format!("{}.{}", request.request_id, app.extension)),
        config: dir.join(format!("{}.config.json", request.request_id)),
        result: dir.join(format!("{}.result.json", request.request_id)),
        preview,
    })
}

fn config_json(request: &Request, files: &Files) -> String {
    json!({
        // 连接只读取状态，和 inspect 相同。
        "action": if request.action == "connect" { "inspect" } else { request.action.as_str() },
        "code": request.code,
        "target": request.target,
        "workspace": forward(Path::new(&request.workspace_root)),
        "previewPath": files.preview.as_deref().map(forward).unwrap_or_default(),
        "resultPath": forward(&files.result),
    })
    .to_string()
}

/// After Effects 的配置直接内嵌进 JSX（脚本在 AE 进程内运行，读不到本进程的环境变量）。
fn build_jsx(app: &CliApp, config: &str) -> String {
    let literal = config.replace('\u{2028}', "\\u2028").replace('\u{2029}', "\\u2029");
    app.runtime.replacen("__ATELIER_CONFIG__", &literal, 1)
}

fn launch_args(app: &CliApp, script: &Path) -> Vec<String> {
    let script = script.to_string_lossy().to_string();
    match app.kind {
        Kind::AfterEffects => vec!["-r".into(), script],
        Kind::PythonHost => vec![script],
    }
}

fn tail(text: &[u8]) -> String {
    let text = String::from_utf8_lossy(text);
    let chars: Vec<char> = text.trim().chars().collect();
    chars[chars.len().saturating_sub(800)..].iter().collect()
}

/// 失败时给模型看的输出：优先挑出编译错误和 Python 异常行，否则取末尾。
fn failure_detail(output: &[u8]) -> String {
    let text = String::from_utf8_lossy(output);
    let errors: Vec<&str> = text.lines().map(str::trim).filter(|line| line.starts_with("Traceback") || line.contains("Error:")).take(8).collect();
    if errors.is_empty() { tail(output) } else { errors.join("\n") }
}

pub(crate) fn read_receipt(path: &Path) -> Option<Value> {
    let text = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()
}

struct BusyGuard(&'static CliApp);
impl Drop for BusyGuard {
    fn drop(&mut self) { self.0.busy.store(false, Ordering::SeqCst); }
}

async fn run(app: &'static CliApp, request: &Request, executable: &Path, files: &Files) -> Result<Value, String> {
    let label = app.label;
    let config = config_json(request, files);
    if app.kind == Kind::AfterEffects {
        // UTF-8 BOM 让 AE 按 UTF-8 读取中文。
        let mut bytes = vec![0xEF, 0xBB, 0xBF];
        bytes.extend_from_slice(build_jsx(app, &config).as_bytes());
        std::fs::write(&files.script, bytes).map_err(|e| format!("写入 {label} 脚本失败: {e}"))?;
    } else {
        std::fs::write(&files.script, app.runtime).map_err(|e| format!("写入 {label} 脚本失败: {e}"))?;
        std::fs::write(&files.config, &config).map_err(|e| format!("写入 {label} 配置失败: {e}"))?;
    }
    let (cancel_tx, mut cancel_rx) = oneshot::channel();
    cancels().lock().unwrap().insert(request.request_id.clone(), cancel_tx);
    let launch = request.action == "connect";
    let timeout = if launch { LAUNCH_TIMEOUT } else { SCRIPT_TIMEOUT };
    let args = launch_args(app, &files.script);
    let outcome = if app.kind == Kind::AfterEffects {
        // -r 由运行中的 AE 接收脚本；启动器本身很快退出，结果只能等回执文件。
        if !launch && !process_running(app.executable) {
            Err(format!("{label} 未启动，请先启动 {label} 或在连接器页面点击连接"))
        } else {
            match std::process::Command::new(executable).args(&args).spawn() {
                Err(e) => Err(format!("无法启动 {label}: {e}")),
                Ok(_) => {
                    let started = Instant::now();
                    loop {
                        if let Some(receipt) = read_receipt(&files.result) { break Ok(receipt); }
                        if started.elapsed() > timeout {
                            break Err(format!("{label} 没有返回执行回执。请在 AE「编辑 > 首选项 > 脚本和表达式」中勾选「允许脚本写入文件和访问网络」，并关闭 AE 中的弹窗后重试；脚本可能已执行，先重新读取再继续。"));
                        }
                        if cancel_rx.try_recv().is_ok() {
                            break Err(format!("已取消等待 {label}；脚本可能仍在执行，先重新连接并核对工程，勿重复提交。"));
                        }
                        tokio::time::sleep(Duration::from_millis(300)).await;
                    }
                }
            }
        }
    } else {
        let mut command = tokio::process::Command::new(executable);
        command.args(&args).env("ATELIER_CONFIG", &files.config).env("PYTHONIOENCODING", "utf-8")
            .stdin(std::process::Stdio::null()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped()).kill_on_drop(true);
        #[cfg(windows)]
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        match command.spawn() {
            Err(e) => Err(format!("无法启动 {label}: {e}")),
            Ok(child) => tokio::select! {
                output = child.wait_with_output() => match output {
                    Err(e) => Err(format!("{label} 运行失败: {e}")),
                    Ok(output) => read_receipt(&files.result).ok_or_else(|| {
                        let detail = failure_detail(if output.stderr.is_empty() { &output.stdout } else { &output.stderr });
                        format!("{label} 未返回执行回执（退出码 {:?}）{}", output.status.code(), if detail.is_empty() { String::new() } else { format!("：{detail}") })
                    }),
                },
                _ = &mut cancel_rx => Err(format!("已取消 {label} 任务，进程已结束；工程文件可能未保存。")),
                _ = tokio::time::sleep(timeout) => Err(format!("{label} 执行超时（{} 秒），进程已结束；工程文件可能未保存。", timeout.as_secs())),
            },
        }
    };
    cancels().lock().unwrap().remove(&request.request_id);
    outcome
}

async fn handle(app: &'static CliApp, value: Value) -> Result<Value, String> {
    let request = parse_request(app, &value)?;
    if request.action == "cancel" {
        if let Some(tx) = cancels().lock().unwrap().remove(&request.request_id) { let _ = tx.send(()); }
        return Ok(json!({ "cancelled": true, "requestId": request.request_id }));
    }
    let custom = request.executable_path.clone();
    let executable = tokio::task::spawn_blocking(move || locate(app, &custom)).await.map_err(|_| "查找安装位置失败".to_string())??;
    if request.action == "install" {
        tokio::task::spawn_blocking(move || install_plugin(app)).await.map_err(|_| "安装插件失败".to_string())??;
    }
    if request.action == "status" || request.action == "install" {
        let (running, plugin) = tokio::task::spawn_blocking(move || {
            // 后台脚本型软件不需要常驻进程，装好即可用。
            let running = if app.kind == Kind::AfterEffects { process_running(app.executable) } else { true };
            (running, plugin_status(app))
        }).await.unwrap_or((false, Value::Null));
        let installed = executable.is_some();
        return Ok(json!({ "installed": installed, "running": installed && running, "executable": executable.map(|path| path.to_string_lossy().to_string()), "plugin": plugin, "requestId": request.request_id }));
    }
    let executable = executable.ok_or(format!("未找到 {}，请先安装，或在连接器详情里填写 {} 的路径", app.label, app.executable))?;
    if app.busy.swap(true, Ordering::SeqCst) {
        return Err(format!("{} 正在处理另一项请求，请等待完成", app.label));
    }
    let _guard = BusyGuard(app);
    let files = prepare(app, &request)?;
    let outcome = run(app, &request, &executable, &files).await;
    files.cleanup();
    let mut result = outcome?;
    if result.get("ok").and_then(Value::as_bool) != Some(true) {
        let fallback = format!("{} 请求失败", app.label);
        let error = result.get("error").and_then(Value::as_str).unwrap_or(&fallback);
        return Err(match result.get("line").and_then(Value::as_i64) { Some(line) => format!("{error}（第 {line} 行）"), None => error.to_string() });
    }
    if let Some(path) = &files.preview {
        // AE 的 saveFrameToPng 写盘稍有延迟。
        let started = Instant::now();
        while !path.is_file() && started.elapsed() < Duration::from_secs(20) { tokio::time::sleep(Duration::from_millis(250)).await; }
        let bytes = std::fs::read(path).map_err(|e| format!("读取 {} 预览失败: {e}", app.label))?;
        result["preview"] = json!({ "path": path.to_string_lossy(), "dataUrl": format!("data:image/png;base64,{}", STANDARD.encode(bytes)) });
    }
    result["requestId"] = json!(request.request_id);
    Ok(result)
}

pub(crate) fn envelope(outcome: Result<Value, String>) -> Value {
    match outcome {
        Ok(data) => json!({ "ok": true, "data": data }),
        Err(error) => json!({ "ok": false, "error": error }),
    }
}

#[tauri::command]
pub async fn aftereffects_connector(request: Value) -> Value { envelope(handle(&AFTER_EFFECTS, request).await) }

#[tauri::command]
pub async fn houdini_connector(request: Value) -> Value { envelope(handle(&HOUDINI, request).await) }

#[cfg(test)]
mod tests {
    use super::*;

    fn cwd() -> String { std::env::current_dir().unwrap().to_string_lossy().to_string() }

    #[test]
    fn validates_requests_before_launching() {
        let id = uuid::Uuid::new_v4().to_string();
        assert!(parse_request(&HOUDINI, &json!({ "action": "quit", "requestId": id })).is_err());
        assert!(parse_request(&HOUDINI, &json!({ "action": "status", "requestId": "bad" })).is_err());
        assert!(parse_request(&HOUDINI, &json!({ "action": "execute", "requestId": id, "workspaceRoot": cwd(), "code": "" })).is_err());
        assert!(parse_request(&HOUDINI, &json!({ "action": "execute", "requestId": id, "workspaceRoot": cwd(), "code": "result = 1", "target": "C:/missing/scene.hip" })).is_err());
        assert!(parse_request(&HOUDINI, &json!({ "action": "execute", "requestId": id, "workspaceRoot": cwd(), "code": "result = 1", "target": "" })).is_ok());
        // AE 的目标是合成名，不按文件校验。
        assert!(parse_request(&AFTER_EFFECTS, &json!({ "action": "execute", "requestId": id, "workspaceRoot": cwd(), "code": "return 1;", "target": "主合成" })).is_ok());
    }

    #[test]
    fn custom_path_must_be_the_app_executable() {
        let notepad = std::env::current_exe().unwrap();
        assert!(locate(&HOUDINI, &notepad.to_string_lossy()).is_err());
        assert!(locate(&HOUDINI, "relative/hython.exe").is_err());
        // 文件夹里没有 hython.exe 时同样拒绝。
        assert!(locate(&HOUDINI, &std::env::temp_dir().to_string_lossy()).is_err());
    }

    #[test]
    fn builds_launch_arguments_per_host() {
        let script = Path::new("C:/tmp/run.py");
        assert_eq!(launch_args(&HOUDINI, script), vec![script.to_string_lossy().to_string()]);
        assert_eq!(launch_args(&AFTER_EFFECTS, Path::new("C:/tmp/run.jsx"))[0], "-r");
    }

    #[test]
    fn embeds_after_effects_config_as_es3_safe_literal() {
        let id = uuid::Uuid::new_v4().to_string();
        let request = parse_request(&AFTER_EFFECTS, &json!({ "action": "execute", "requestId": id, "workspaceRoot": cwd(), "code": "return '片头\u{2028}';", "target": "主合成" })).unwrap();
        let files = prepare(&AFTER_EFFECTS, &request).unwrap();
        let script = build_jsx(&AFTER_EFFECTS, &config_json(&request, &files));
        files.cleanup();
        assert!(!script.contains("__ATELIER_CONFIG__"));
        assert!(!script.contains('\u{2028}'));
        assert!(script.contains("\"target\":\"主合成\""));
        assert!(script.contains("app.endSuppressDialogs(false)"));
    }

    #[test]
    fn toggles_after_effects_script_access_preference() {
        let prefs = "[\"Main Pref Section v2\"]\r\n\t\"Pref_REPORT_ONLY\" = 00\r\n\t\"Pref_SCRIPTING_FILE_NETWORK_SECURITY\" = 00\r\n";
        assert!(!ae_script_access_enabled(prefs));
        let enabled = enable_ae_script_access(prefs);
        assert!(ae_script_access_enabled(&enabled));
        assert!(enabled.contains("\r\n\t\"Pref_REPORT_ONLY\" = 00\r\n"));
        let missing = enable_ae_script_access("[\"Main Pref Section v2\"]\n\t\"Pref_REPORT_ONLY\" = 00\n");
        assert!(ae_script_access_enabled(&missing));
    }

    #[test]
    fn python_runtimes_read_config_from_environment() {
        for app in [&HOUDINI] {
            assert!(app.runtime.contains("ATELIER_CONFIG"), "{} runtime", app.key);
            assert!(app.runtime.contains("resultPath"), "{} runtime", app.key);
        }
    }
}

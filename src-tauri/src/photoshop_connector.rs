//! 设计软件连接器（原生）：exe 内直接走 COM `<App>.Application.DoJavaScript`，
//! 不依赖 node.exe / CLI 资源 / PowerShell，单 exe 便携版也能直接使用。
//! Photoshop 脚本模板与 CLI 共用 cli/qiaodoumay-cli/lib/photoshop-runtime.jsx；Illustrator 用同目录的 illustrator-runtime.jsx（编译期内嵌）。

use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tokio::sync::oneshot;

const MAX_CODE_CHARS: usize = 60_000;
const MAX_DOCUMENT_NAME_CHARS: usize = 260;
const SCRIPT_TIMEOUT: Duration = Duration::from_secs(120);
// 首次连接可能需要冷启动软件。
const LAUNCH_TIMEOUT: Duration = Duration::from_secs(180);

/// 一个可由 COM + ExtendScript 驱动的本机软件。
pub struct App {
    key: &'static str,
    label: &'static str,
    prog_id: &'static str,
    process: &'static str,
    runtime: &'static str,
    /// Photoshop 文档有稳定数字 ID；Illustrator 没有，按文档名定位。
    named_documents: bool,
    /// 脚本入口：Photoshop / Illustrator 是 DoJavaScript(source)，InDesign 是 DoScript(source, language)。
    method: &'static str,
    language: Option<i32>,
    busy: AtomicBool,
}

static PHOTOSHOP: App = App {
    key: "photoshop",
    label: "Photoshop",
    prog_id: "Photoshop.Application",
    process: "Photoshop.exe",
    runtime: include_str!("../../cli/qiaodoumay-cli/lib/photoshop-runtime.jsx"),
    named_documents: false,
    method: "DoJavaScript",
    language: None,
    busy: AtomicBool::new(false),
};

static ILLUSTRATOR: App = App {
    key: "illustrator",
    label: "Illustrator",
    prog_id: "Illustrator.Application",
    process: "Illustrator.exe",
    runtime: include_str!("../../cli/qiaodoumay-cli/lib/illustrator-runtime.jsx"),
    named_documents: true,
    method: "DoJavaScript",
    language: None,
    busy: AtomicBool::new(false),
};

static INDESIGN: App = App {
    key: "indesign",
    label: "InDesign",
    prog_id: "InDesign.Application",
    process: "InDesign.exe",
    runtime: include_str!("../../cli/qiaodoumay-cli/lib/indesign-runtime.jsx"),
    named_documents: true,
    method: "DoScript",
    // ScriptLanguage.JAVASCRIPT ('JAVA')
    language: Some(1_246_973_031),
    busy: AtomicBool::new(false),
};

fn cancels() -> &'static Mutex<HashMap<String, oneshot::Sender<()>>> {
    static CANCELS: OnceLock<Mutex<HashMap<String, oneshot::Sender<()>>>> = OnceLock::new();
    CANCELS.get_or_init(Default::default)
}

struct Request {
    action: String,
    request_id: String,
    code: String,
    document_id: i64,
    document_name: String,
    workspace_root: String,
}

fn parse_request(app: &App, value: &Value) -> Result<Request, String> {
    let label = app.label;
    let action = value.get("action").and_then(Value::as_str).unwrap_or_default().to_string();
    if !["status", "connect", "inspect", "execute", "preview", "cancel"].contains(&action.as_str()) {
        return Err(format!("未知 {label} 操作"));
    }
    let request_id = value.get("requestId").and_then(Value::as_str).unwrap_or_default().to_string();
    if uuid::Uuid::parse_str(&request_id).is_err() {
        return Err(format!("{label} 请求 ID 无效"));
    }
    let targeted = ["execute", "preview"].contains(&action.as_str());
    let (document_id, document_name) = if app.named_documents {
        let name = match value.get("documentName") {
            None | Some(Value::Null) if !targeted => String::new(),
            Some(Value::String(name)) if name.chars().count() <= MAX_DOCUMENT_NAME_CHARS => name.clone(),
            _ => return Err(format!("请先读取 {label} 文档，并提供活动文档名 documentName；新建文档使用空字符串")),
        };
        (0, name)
    } else {
        let id = match value.get("documentId") {
            None | Some(Value::Null) if !targeted => 0,
            Some(v) => v.as_i64().filter(|id| *id >= 0).ok_or(format!("请先读取 {label} 文档，并提供有效的 documentId；新建文档使用 0"))?,
            None => return Err(format!("请先读取 {label} 文档，并提供 documentId；新建文档使用 0")),
        };
        (id, String::new())
    };
    let workspace_root = value.get("workspaceRoot").and_then(Value::as_str).unwrap_or_default().trim().to_string();
    if targeted && (!Path::new(&workspace_root).is_absolute() || !Path::new(&workspace_root).is_dir()) {
        return Err("请先选择当前对话的工作区".into());
    }
    let code = value.get("code").and_then(Value::as_str).unwrap_or_default().to_string();
    if action == "execute" && (code.trim().is_empty() || code.chars().count() > MAX_CODE_CHARS) {
        return Err(format!("{label} 脚本不能为空，且不能超过 {MAX_CODE_CHARS} 字符"));
    }
    Ok(Request { action, request_id, code, document_id, document_name, workspace_root })
}

fn forward(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

/// ES3 字符串字面量不允许 U+2028/2029，JSON 却允许，需额外转义。
fn build_script(app: &App, request: &Request, preview_path: &str) -> String {
    let config = json!({
        "action": request.action,
        "code": request.code,
        "documentId": request.document_id,
        "documentName": request.document_name,
        "workspace": forward(Path::new(&request.workspace_root)),
        "previewPath": preview_path,
    })
    .to_string()
    .replace('\u{2028}', "\\u2028")
    .replace('\u{2029}', "\\u2029");
    app.runtime.replacen("__ATELIER_CONFIG__", &config, 1)
}

fn read_preview(app: &App, path: &Path) -> Result<Value, String> {
    let bytes = std::fs::read(path).map_err(|e| format!("读取 {} 预览失败: {e}", app.label))?;
    Ok(json!({ "path": path.to_string_lossy(), "dataUrl": format!("data:image/png;base64,{}", STANDARD.encode(bytes)) }))
}

fn app_running(app: &App) -> bool {
    let mut system = sysinfo::System::new();
    system.refresh_processes();
    let running = system.processes_by_exact_name(app.process).next().is_some();
    running
}
#[cfg(windows)]
mod com {
    use super::App;
    use std::path::PathBuf;
    use std::time::{Duration, Instant};
    use windows::core::{BSTR, GUID, HSTRING, PCWSTR};
    use windows::Win32::Foundation::{RPC_E_CALL_REJECTED, RPC_E_SERVERCALL_RETRYLATER};
    use windows::Win32::System::Com::{
        CLSIDFromProgID, CoCreateInstance, CoInitializeEx, CoUninitialize, IDispatch, CLSCTX_LOCAL_SERVER,
        COINIT_APARTMENTTHREADED, DISPATCH_METHOD, DISPPARAMS, EXCEPINFO,
    };
    use windows::Win32::System::Variant::{VARIANT, VT_BSTR};
    use windows_core::IUnknown;

    pub fn installed(app: &App) -> bool {
        unsafe { CLSIDFromProgID(&HSTRING::from(app.prog_id)).is_ok() }
    }

    /// 在独立 STA 线程内调用；`launch` 为 true 时允许由 COM 冷启动软件。
    pub fn do_javascript(app: &App, source: &str, launch: bool) -> Result<String, String> {
        unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok().map_err(|e| format!("COM 初始化失败: {e}"))?;
            let result = call(app, source, launch);
            CoUninitialize();
            result
        }
    }

    /// 从注册表 LocalServer32 命令行提取可执行文件路径（去除 /Automation 等参数）。
    pub(super) fn extract_exe_from_local_server(raw: &str) -> Option<PathBuf> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return None;
        }
        if let Some(rest) = trimmed.strip_prefix('"') {
            let end = rest.find('"')?;
            return Some(PathBuf::from(&rest[..end]));
        }
        let lower = trimmed.to_ascii_lowercase();
        let idx = lower.find(".exe")?;
        Some(PathBuf::from(&trimmed[..idx + 4]))
    }

    fn lookup_local_server_exe(prog_id: &str) -> Option<PathBuf> {
        use winreg::enums::HKEY_CLASSES_ROOT;
        use winreg::RegKey;
        let hkcr = RegKey::predef(HKEY_CLASSES_ROOT);
        let clsid: String = hkcr.open_subkey(format!("{prog_id}\\CLSID")).ok()?.get_value("").ok()?;
        let raw: String = hkcr.open_subkey(format!("CLSID\\{}\\LocalServer32", clsid.trim())).ok()?.get_value("").ok()?;
        let exe = extract_exe_from_local_server(&raw)?;
        exe.is_file().then_some(exe)
    }

    fn process_has_visible_window(target_pid: u32) -> bool {
        use windows::core::BOOL;
        use windows::Win32::Foundation::{HWND, LPARAM};
        use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId, IsWindowVisible};
        struct State { target: u32, found: bool }
        unsafe extern "system" fn cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let st = &mut *(lparam.0 as *mut State);
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == st.target && IsWindowVisible(hwnd).as_bool() {
                st.found = true;
                return BOOL(0);
            }
            BOOL(1)
        }
        let mut state = State { target: target_pid, found: false };
        unsafe {
            let _ = EnumWindows(Some(cb), LPARAM(&mut state as *mut State as isize));
        }
        state.found
    }

    /// Photoshop 2026 由 DCOM 按 `/Automation -Embedding` 无界面冷启动后，客户端断开容易进入卡死/CO_E_SERVER_EXEC_FAILURE。
    /// 若尚未运行，先以普通 GUI 方式拉起 Photoshop.exe 并等主窗口就绪后再走 COM 附着。
    fn ensure_gui_launched(app: &App) {
        if app.key != "photoshop" {
            return;
        }
        let Some(exe) = lookup_local_server_exe(app.prog_id) else {
            return;
        };
        let Ok(child) = std::process::Command::new(exe).spawn() else {
            return;
        };
        let pid = child.id();
        let deadline = Instant::now() + Duration::from_secs(20);
        while Instant::now() < deadline {
            if process_has_visible_window(pid) {
                std::thread::sleep(Duration::from_millis(1800));
                break;
            }
            std::thread::sleep(Duration::from_millis(400));
        }
    }

    unsafe fn call(app: &App, source: &str, launch: bool) -> Result<String, String> {
        let label = app.label;
        let clsid: GUID = CLSIDFromProgID(&HSTRING::from(app.prog_id)).map_err(|_| format!("未检测到 {label} 桌面版，请先安装 {label}"))?;
        // Adobe 软件是单实例 COM 服务：已运行时 CoCreateInstance 直接附着到该实例（与 VBS CreateObject 相同）。
        // 新版不在 ROT 注册，GetActiveObject 会返回 MK_E_UNAVAILABLE，因此按进程判断是否允许冷启动。
        if !super::app_running(app) {
            if !launch {
                return Err(format!("{label} 未启动，请先启动 {label} 或在连接器页面点击连接"));
            }
            ensure_gui_launched(app);
        }
        let instance: IDispatch = CoCreateInstance(&clsid, None::<&IUnknown>, CLSCTX_LOCAL_SERVER).map_err(|e| format!("无法连接 {label}: {}", e.message()))?;
        let name = HSTRING::from(app.method);
        let names = [PCWSTR(name.as_ptr())];
        let mut dispid = 0i32;
        instance.GetIDsOfNames(&GUID::zeroed(), names.as_ptr(), 1, 0, &mut dispid).map_err(|e| format!("{label} 不支持脚本接口: {}", e.message()))?;
        // IDispatch 参数按倒序传入：DoScript(source, language) => [language, source]。
        let mut args: Vec<VARIANT> = match app.language {
            Some(language) => vec![VARIANT::from(language), VARIANT::from(BSTR::from(source))],
            None => vec![VARIANT::from(BSTR::from(source))],
        };
        let params = DISPPARAMS { rgvarg: args.as_mut_ptr(), rgdispidNamedArgs: std::ptr::null_mut(), cArgs: args.len() as u32, cNamedArgs: 0 };
        // 软件忙（模态框、正在渲染）时会拒绝来电，稍后重试而不是直接报错。
        let started = Instant::now();
        loop {
            let mut result = VARIANT::default();
            let mut excep = EXCEPINFO::default();
            match instance.Invoke(dispid, &GUID::zeroed(), 0, DISPATCH_METHOD, &params, Some(&mut result), Some(&mut excep), None) {
                Ok(()) => return Ok(if result.vt() == VT_BSTR { result.Anonymous.Anonymous.Anonymous.bstrVal.to_string() } else { String::new() }),
                Err(e) if (e.code() == RPC_E_CALL_REJECTED || e.code() == RPC_E_SERVERCALL_RETRYLATER) && started.elapsed() < Duration::from_secs(30) => {
                    std::thread::sleep(Duration::from_millis(500));
                }
                Err(e) if e.code() == RPC_E_CALL_REJECTED || e.code() == RPC_E_SERVERCALL_RETRYLATER => {
                    return Err(format!("{label} 正忙（可能有弹窗未关闭），请在 {label} 中处理后重试"));
                }
                Err(e) => {
                    let detail = excep.bstrDescription.to_string();
                    return Err(if detail.is_empty() { format!("{label} 脚本调用失败: {}", e.message()) } else { format!("{label} 脚本错误: {detail}") });
                }
            }
        }
    }
}

#[cfg(not(windows))]
mod com {
    use super::App;
    pub fn installed(_app: &App) -> bool { false }
    pub fn do_javascript(app: &App, _source: &str, _launch: bool) -> Result<String, String> {
        Err(format!("此 {} 连接器当前支持 Windows 桌面版", app.label))
    }
}

/// 供 PSD 拆图等长任务调用：整段脚本直接走同一条 COM 通道（可冷启动 Photoshop），
/// 不套 runtime 模板、不设 120 秒等待上限；与其他连接器请求共用忙碌标记，避免并发。
pub fn run_photoshop_source(source: &str) -> Result<String, String> {
    if PHOTOSHOP.busy.swap(true, Ordering::SeqCst) {
        return Err("Photoshop 正在处理另一项请求，请等待完成".into());
    }
    let _guard = BusyGuard(&PHOTOSHOP);
    com::do_javascript(&PHOTOSHOP, source, true)
}

struct BusyGuard(&'static App);
impl Drop for BusyGuard {
    fn drop(&mut self) { self.0.busy.store(false, Ordering::SeqCst); }
}

async fn run_script(app: &'static App, request: &Request, source: String) -> Result<String, String> {
    let label = app.label;
    if app.busy.swap(true, Ordering::SeqCst) {
        return Err(format!("{label} 正在处理另一项请求，请等待完成"));
    }
    let (cancel_tx, cancel_rx) = oneshot::channel();
    cancels().lock().unwrap().insert(request.request_id.clone(), cancel_tx);
    let (done_tx, done_rx) = oneshot::channel();
    let launch = request.action == "connect";
    // COM 调用无法中途打断：超时或取消只停止等待，忙标记在脚本真正结束后才释放。
    std::thread::spawn(move || {
        let _guard = BusyGuard(app);
        let _ = done_tx.send(com::do_javascript(app, &source, launch));
    });
    let timeout = if launch { LAUNCH_TIMEOUT } else { SCRIPT_TIMEOUT };
    let outcome = tokio::select! {
        result = done_rx => result.unwrap_or_else(|_| Err(format!("{label} 连接线程异常退出"))),
        _ = cancel_rx => Err(format!("已取消等待 {label}；脚本可能仍在执行，先重新连接并核对文档，勿重复提交。")),
        _ = tokio::time::sleep(timeout) => Err(format!("{label} 执行等待超时；脚本可能仍在执行，先重新连接并核对文档，勿重复提交。")),
    };
    cancels().lock().unwrap().remove(&request.request_id);
    outcome
}

async fn handle(app: &'static App, value: Value) -> Result<Value, String> {
    let request = parse_request(app, &value)?;
    match request.action.as_str() {
        "cancel" => {
            if let Some(tx) = cancels().lock().unwrap().remove(&request.request_id) { let _ = tx.send(()); }
            return Ok(json!({ "cancelled": true, "requestId": request.request_id }));
        }
        "status" => {
            let installed = com::installed(app);
            let running = tokio::task::spawn_blocking(move || app_running(app)).await.unwrap_or(false);
            return Ok(json!({ "installed": installed, "running": running, "requestId": request.request_id }));
        }
        _ => {}
    }
    let preview_path: Option<PathBuf> = if request.action == "preview" {
        let dir = Path::new(&request.workspace_root).join(".atelier").join(app.key);
        std::fs::create_dir_all(&dir).map_err(|e| format!("无法创建预览目录: {e}"))?;
        Some(dir.join(format!("{}.png", request.request_id)))
    } else { None };
    let source = build_script(app, &request, &preview_path.as_deref().map(forward).unwrap_or_default());
    let receipt = run_script(app, &request, source).await?;
    let mut result: Value = serde_json::from_str(&receipt).map_err(|_| format!("{} 未返回执行回执，请核对文档后再继续", app.label))?;
    if result.get("ok").and_then(Value::as_bool) != Some(true) {
        let fallback = format!("{} 请求失败", app.label);
        let error = result.get("error").and_then(Value::as_str).unwrap_or(&fallback);
        return Err(match result.get("line").and_then(Value::as_i64) { Some(line) => format!("{error}（第 {line} 行）"), None => error.to_string() });
    }
    if let Some(path) = preview_path { result["preview"] = read_preview(app, &path)?; }
    result["requestId"] = json!(request.request_id);
    Ok(result)
}

/// 返回与 CLI `--json` 相同的信封 `{ ok, data | error }`，前端无需区分来源。
fn envelope(outcome: Result<Value, String>) -> Value {
    match outcome {
        Ok(data) => json!({ "ok": true, "data": data }),
        Err(error) => json!({ "ok": false, "error": error }),
    }
}

#[tauri::command]
pub async fn photoshop_connector(request: Value) -> Value {
    envelope(handle(&PHOTOSHOP, request).await)
}

#[tauri::command]
pub async fn illustrator_connector(request: Value) -> Value {
    envelope(handle(&ILLUSTRATOR, request).await)
}

#[tauri::command]
pub async fn indesign_connector(request: Value) -> Value {
    envelope(handle(&INDESIGN, request).await)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(value: Value) -> Result<Request, String> { parse_request(&PHOTOSHOP, &value) }

    #[test]
    fn rejects_malformed_requests_before_dispatch() {
        let id = uuid::Uuid::new_v4().to_string();
        let cwd = std::env::current_dir().unwrap().to_string_lossy().to_string();
        assert!(request(json!({ "action": "quit", "requestId": id })).is_err());
        assert!(request(json!({ "action": "cancel", "requestId": "../../bad" })).is_err());
        assert!(request(json!({ "action": "execute", "requestId": id, "workspaceRoot": "relative", "code": "return 1;", "documentId": 0 })).is_err());
        assert!(request(json!({ "action": "execute", "requestId": id, "workspaceRoot": cwd, "code": " ", "documentId": 0 })).is_err());
        assert!(request(json!({ "action": "execute", "requestId": id, "workspaceRoot": cwd, "code": "return 1;" })).is_err());
        assert!(request(json!({ "action": "inspect", "requestId": id, "documentId": -1 })).is_err());
        assert!(request(json!({ "action": "inspect", "requestId": id })).is_ok());
        assert!(request(json!({ "action": "execute", "requestId": id, "workspaceRoot": cwd, "code": "return 1;", "documentId": 0 })).is_ok());
    }

    #[test]
    fn embeds_config_as_es3_safe_literal() {
        let id = uuid::Uuid::new_v4().to_string();
        let cwd = std::env::current_dir().unwrap().to_string_lossy().to_string();
        let req = request(json!({ "action": "execute", "requestId": id, "workspaceRoot": cwd, "code": "return '独立\u{2028}桥接';", "documentId": 42 })).unwrap();
        let script = build_script(&PHOTOSHOP, &req, "");
        assert!(!script.contains("__ATELIER_CONFIG__"));
        assert!(!script.contains('\u{2028}'));
        assert!(script.contains("\"documentId\":42"));
        assert!(script.contains("app.displayDialogs = dialogs"));
    }

    #[test]
    fn illustrator_targets_documents_by_name() {
        let id = uuid::Uuid::new_v4().to_string();
        let cwd = std::env::current_dir().unwrap().to_string_lossy().to_string();
        let parse = |value: Value| parse_request(&ILLUSTRATOR, &value);
        assert!(parse(json!({ "action": "inspect", "requestId": id })).is_ok());
        assert!(parse(json!({ "action": "execute", "requestId": id, "workspaceRoot": cwd, "code": "return 1;", "documentId": 3 })).is_err());
        assert!(parse(json!({ "action": "execute", "requestId": id, "workspaceRoot": cwd, "code": "return 1;", "documentName": "x".repeat(300) })).is_err());
        let req = parse(json!({ "action": "execute", "requestId": id, "workspaceRoot": cwd, "code": "return 1;", "documentName": "标志.ai" })).unwrap();
        let script = build_script(&ILLUSTRATOR, &req, "");
        assert!(!script.contains("__ATELIER_CONFIG__"));
        assert!(script.contains("\"documentName\":\"标志.ai\""));
        assert!(script.contains("app.userInteractionLevel = interaction"));
    }

    #[test]
    fn indesign_uses_do_script_with_javascript_language() {
        let id = uuid::Uuid::new_v4().to_string();
        let cwd = std::env::current_dir().unwrap().to_string_lossy().to_string();
        assert_eq!(INDESIGN.method, "DoScript");
        assert_eq!(INDESIGN.language, Some(1_246_973_031));
        let req = parse_request(&INDESIGN, &json!({ "action": "preview", "requestId": id, "workspaceRoot": cwd, "documentName": "画册.indd" })).unwrap();
        let script = build_script(&INDESIGN, &req, "C:/preview.png");
        assert!(script.contains("\"documentName\":\"画册.indd\""));
        assert!(script.contains("userInteractionLevel = interaction"));
    }

    #[cfg(windows)]
    #[test]
    fn extracts_exe_path_from_local_server_registry_value() {
        assert_eq!(
            com::extract_exe_from_local_server(r"C:\Program Files\Adobe\Adobe Photoshop 2026\Photoshop.exe /Automation"),
            Some(PathBuf::from(r"C:\Program Files\Adobe\Adobe Photoshop 2026\Photoshop.exe"))
        );
        assert_eq!(
            com::extract_exe_from_local_server(r#""C:\Program Files\Adobe\Photoshop.exe" /Automation -Embedding"#),
            Some(PathBuf::from(r"C:\Program Files\Adobe\Photoshop.exe"))
        );
        assert_eq!(com::extract_exe_from_local_server(""), None);
    }
}

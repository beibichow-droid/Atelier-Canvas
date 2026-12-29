//! 软件内实时连接器：Blender / Maya / Unity / Unreal。
//! 一键安装把桥接插件放进宿主软件（Blender 启动脚本、Maya userSetup、Unity 编辑器包、Unreal init_unreal.py），
//! 软件打开后桥接在主线程轮询邮箱目录：桌面端写入 `<id>.request.json`，桥接在用户正在看的场景里执行，
//! 写回 `<id>.result.json`，并每 2 秒刷新 heartbeat.json 表示在线。所有改动实时出现在软件窗口里，可撤销。

use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::oneshot;

use crate::cli_connector::{envelope, program_files, read_receipt, running_executable, same_name, versioned_dirs};

const MAX_CODE_CHARS: usize = 60_000;
/// 心跳超过这个时长没有刷新，视为软件已关闭或桥接未加载。
const HEARTBEAT_STALE: Duration = Duration::from_secs(10);
const BRIDGE_MARKER: &str = "# atelier-bridge";
const UNITY_PACKAGE: &str = "com.atelier.bridge";
const UNITY_PACKAGE_JSON: &str = include_str!("../../cli/qiaodoumay-cli/lib/unity-bridge/package.json");
const UNITY_PACKAGE_ASMDEF: &str = include_str!("../../cli/qiaodoumay-cli/lib/unity-bridge/Atelier.Bridge.Editor.asmdef");
const UNREAL_PLUGINS: [&str; 2] = ["PythonScriptPlugin", "EditorScriptingUtilities"];

#[derive(Clone, Copy, PartialEq, Debug)]
enum Host {
    Blender,
    Maya,
    /// 邮箱在工程 Library/AtelierBridge；模型代码写成 C# 由编辑器编译。
    Unity,
    /// 邮箱在工程 Saved/AtelierBridge。
    Unreal,
}

pub struct BridgeApp {
    key: &'static str,
    label: &'static str,
    host: Host,
    /// 用于定位安装位置、校验自定义路径。
    executable: &'static str,
    /// 软件内桥接脚本源码，编译期内嵌。
    source: &'static str,
    busy: AtomicBool,
}

static BLENDER: BridgeApp = BridgeApp {
    key: "blender", label: "Blender", host: Host::Blender, executable: "blender.exe",
    source: include_str!("../../cli/qiaodoumay-cli/lib/bridges/blender_bridge.py"), busy: AtomicBool::new(false),
};

static MAYA: BridgeApp = BridgeApp {
    key: "maya", label: "Maya", host: Host::Maya, executable: "maya.exe",
    source: include_str!("../../cli/qiaodoumay-cli/lib/bridges/maya_bridge.py"), busy: AtomicBool::new(false),
};

static UNITY: BridgeApp = BridgeApp {
    key: "unity", label: "Unity", host: Host::Unity, executable: "Unity.exe",
    source: include_str!("../../cli/qiaodoumay-cli/lib/unity-bridge/AtelierBridge.cs"), busy: AtomicBool::new(false),
};

static UNREAL: BridgeApp = BridgeApp {
    key: "unreal", label: "Unreal Engine", host: Host::Unreal, executable: "UnrealEditor.exe",
    source: include_str!("../../cli/qiaodoumay-cli/lib/bridges/unreal_bridge.py"), busy: AtomicBool::new(false),
};

impl BridgeApp {
    fn engine(&self) -> bool { matches!(self.host, Host::Unity | Host::Unreal) }
    /// Unity 首次编译脚本可能较慢。
    /// Blender 渲染可能要好几分钟；这期间主线程被占用，心跳会停，靠进程是否存活判断。
    fn timeout(&self) -> Duration { Duration::from_secs(match self.host { Host::Blender => 900, Host::Unity => 600, _ => 300 }) }
}

fn cancels() -> &'static Mutex<HashMap<String, oneshot::Sender<()>>> {
    static CANCELS: OnceLock<Mutex<HashMap<String, oneshot::Sender<()>>>> = OnceLock::new();
    CANCELS.get_or_init(Default::default)
}

// ---------- 安装位置发现 ----------

/// Steam 的所有游戏库（Steam 可以装在任意盘，库列表在 libraryfolders.vdf）。
fn steam_libraries() -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = program_files().iter().map(|root| root.join("Steam")).collect();
    #[cfg(windows)]
    {
        use winreg::{enums::HKEY_CURRENT_USER, RegKey};
        if let Ok(path) = RegKey::predef(HKEY_CURRENT_USER).open_subkey("Software\\Valve\\Steam").and_then(|key| key.get_value::<String, _>("SteamPath")) {
            roots.insert(0, PathBuf::from(path));
        }
    }
    let pattern = regex::Regex::new(r#""path"\s+"([^"]+)""#).unwrap();
    let mut libraries: Vec<PathBuf> = Vec::new();
    for root in roots {
        let text = std::fs::read_to_string(root.join("steamapps").join("libraryfolders.vdf")).unwrap_or_default();
        let found = pattern.captures_iter(&text).map(|capture| PathBuf::from(capture[1].replace("\\\\", "\\")));
        for library in std::iter::once(root.clone()).chain(found) {
            if !libraries.contains(&library) { libraries.push(library); }
        }
    }
    libraries
}

fn blender_candidates() -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = running_executable("blender.exe").into_iter().collect();
    for root in program_files() {
        for dir in versioned_dirs(&root.join("Blender Foundation"), "Blender") { paths.push(dir.join("blender.exe")); }
    }
    for library in steam_libraries() {
        paths.push(library.join("steamapps").join("common").join("Blender").join("blender.exe"));
    }
    paths
}

fn maya_candidates() -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = running_executable("maya.exe").into_iter().collect();
    for root in program_files() {
        for dir in versioned_dirs(&root.join("Autodesk"), "Maya") { paths.push(dir.join("bin").join("maya.exe")); }
    }
    paths
}

/// Unity Hub 的编辑器目录；工程 ProjectSettings/ProjectVersion.txt 指定的版本排在最前。
fn unity_candidates(project: &str) -> Vec<PathBuf> {
    let wanted = std::fs::read_to_string(Path::new(project).join("ProjectSettings").join("ProjectVersion.txt")).ok()
        .and_then(|text| text.lines().find_map(|line| line.strip_prefix("m_EditorVersion:").map(|v| v.trim().to_string())));
    let mut paths: Vec<PathBuf> = running_executable("Unity.exe").into_iter().collect();
    let mut hubs: Vec<PathBuf> = program_files().iter().map(|root| root.join("Unity").join("Hub").join("Editor")).collect();
    if let Some(appdata) = std::env::var_os("APPDATA") {
        // Hub 自定义的安装位置保存为一个 JSON 字符串。
        if let Ok(text) = std::fs::read_to_string(Path::new(&appdata).join("UnityHub").join("secondaryInstallPath.json")) {
            if let Ok(Value::String(path)) = serde_json::from_str::<Value>(&text) { if !path.is_empty() { hubs.insert(0, PathBuf::from(path)); } }
        }
    }
    for hub in &hubs {
        if let Some(version) = &wanted { paths.insert(0, hub.join(version).join("Editor").join("Unity.exe")); }
        for dir in versioned_dirs(hub, "") { paths.push(dir.join("Editor").join("Unity.exe")); }
    }
    for root in program_files() {
        for dir in versioned_dirs(&root, "Unity") { paths.push(dir.join("Editor").join("Unity.exe")); }
    }
    paths
}

/// 按 .uproject 的 EngineAssociation（如 "5.4" 或源码版 GUID）找对应引擎。
fn unreal_candidates(project: &str) -> Vec<PathBuf> {
    let association = read_uproject(project).ok()
        .and_then(|(_, value)| value.get("EngineAssociation").and_then(Value::as_str).map(str::to_string))
        .unwrap_or_default();
    let mut roots: Vec<(String, PathBuf)> = Vec::new();
    #[cfg(windows)]
    {
        use winreg::{enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE}, RegKey};
        if let Ok(root) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey("SOFTWARE\\EpicGames\\Unreal Engine") {
            for version in root.enum_keys().flatten() {
                if let Ok(dir) = root.open_subkey(&version).and_then(|key| key.get_value::<String, _>("InstalledDirectory")) { roots.push((version, PathBuf::from(dir))); }
            }
        }
        if let Ok(builds) = RegKey::predef(HKEY_CURRENT_USER).open_subkey("SOFTWARE\\Epic Games\\Unreal Engine\\Builds") {
            for (name, _) in builds.enum_values().flatten() {
                if let Ok(dir) = builds.get_value::<String, _>(&name) { roots.push((name, PathBuf::from(dir))); }
            }
        }
    }
    for root in program_files() {
        for dir in versioned_dirs(&root.join("Epic Games"), "UE_") {
            let version = dir.file_name().map(|name| name.to_string_lossy().trim_start_matches("UE_").to_string()).unwrap_or_default();
            roots.push((version, dir));
        }
    }
    roots.sort_by_key(|(version, _)| !version.eq_ignore_ascii_case(&association));
    let mut paths: Vec<PathBuf> = running_executable("UnrealEditor.exe").into_iter().collect();
    paths.extend(roots.into_iter().map(|(_, dir)| dir.join("Engine").join("Binaries").join("Win64").join("UnrealEditor.exe")));
    paths
}

/// 用户填写的路径优先（可填安装文件夹）；只接受该软件的可执行文件名。
fn locate(app: &BridgeApp, custom: &str, project: &str) -> Result<Option<PathBuf>, String> {
    if !custom.is_empty() {
        let mut path = PathBuf::from(custom.trim_matches('"'));
        if path.is_dir() { path = path.join(app.executable); }
        if !path.is_absolute() || !path.is_file() || !same_name(&path, app.executable) {
            return Err(format!("自定义路径需要指向本机的 {}（或它所在的文件夹）", app.executable));
        }
        return Ok(Some(path));
    }
    let candidates = match app.host {
        Host::Blender => blender_candidates(),
        Host::Maya => maya_candidates(),
        Host::Unity => unity_candidates(project),
        Host::Unreal => unreal_candidates(project),
    };
    Ok(candidates.into_iter().find(|path| path.is_file()))
}

// ---------- 请求 ----------

struct Request {
    action: String,
    request_id: String,
    code: String,
    executable_path: String,
    workspace_root: String,
    /// Unity 工程文件夹或 .uproject；Blender / Maya 为空。
    project: String,
}

fn parse_request(app: &BridgeApp, value: &Value) -> Result<Request, String> {
    let label = app.label;
    let text = |key: &str| value.get(key).and_then(Value::as_str).unwrap_or_default().trim().to_string();
    let action = text("action");
    if !["status", "install", "connect", "inspect", "execute", "preview", "cancel"].contains(&action.as_str()) {
        return Err(format!("未知 {label} 操作"));
    }
    let request_id = text("requestId");
    if uuid::Uuid::parse_str(&request_id).is_err() {
        return Err(format!("{label} 请求 ID 无效"));
    }
    let project = text("projectPath");
    if app.engine() && !["status", "cancel"].contains(&action.as_str()) {
        check_project(app, &project)?;
    }
    let workspace_root = text("workspaceRoot");
    if ["execute", "preview"].contains(&action.as_str()) && (!Path::new(&workspace_root).is_absolute() || !Path::new(&workspace_root).is_dir()) {
        return Err("请先选择当前对话的工作区".into());
    }
    let code = value.get("code").and_then(Value::as_str).unwrap_or_default().to_string();
    if action == "execute" && (code.trim().is_empty() || code.chars().count() > MAX_CODE_CHARS) {
        return Err(format!("{label} 脚本不能为空，且不能超过 {MAX_CODE_CHARS} 字符"));
    }
    Ok(Request { action, request_id, code, executable_path: text("executablePath"), workspace_root, project })
}

fn check_project(app: &BridgeApp, project: &str) -> Result<(), String> {
    let path = Path::new(project);
    let valid = match app.host {
        Host::Unity => path.is_absolute() && path.join("Assets").is_dir() && path.join("ProjectSettings").is_dir(),
        _ => path.is_absolute() && path.is_file() && path.extension().map(|ext| ext.eq_ignore_ascii_case("uproject")).unwrap_or(false),
    };
    if valid { Ok(()) } else if app.host == Host::Unity {
        Err("请先在连接器详情里填写 Unity 工程文件夹（包含 Assets 和 ProjectSettings）".into())
    } else {
        Err("请先在连接器详情里填写 Unreal 工程的 .uproject 文件路径".into())
    }
}

// ---------- 邮箱与心跳 ----------

fn mailbox(app: &BridgeApp, project: &str) -> PathBuf {
    match app.host {
        Host::Unity => Path::new(project).join("Library").join("AtelierBridge"),
        Host::Unreal => Path::new(project).parent().unwrap_or(Path::new(project)).join("Saved").join("AtelierBridge"),
        _ => {
            let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
            base.join("Atelier").join("bridge").join(app.key)
        }
    }
}

fn bridge_online(app: &BridgeApp, project: &str) -> bool {
    std::fs::metadata(mailbox(app, project).join("heartbeat.json")).and_then(|meta| meta.modified())
        .map(|modified| SystemTime::now().duration_since(modified).map(|age| age < HEARTBEAT_STALE).unwrap_or(true))
        .unwrap_or(false)
}

fn heartbeat(app: &BridgeApp, project: &str) -> Option<Value> {
    serde_json::from_str(&std::fs::read_to_string(mailbox(app, project).join("heartbeat.json")).ok()?).ok()
}

/// 桥接源码里的 BRIDGE_VERSION；改了 Python 桥接就要改这个版本号，软件里正在运行的旧桥接才会被热更新。
fn source_version(source: &str) -> &str {
    source.split("BRIDGE_VERSION = '").nth(1).and_then(|rest| rest.split('\'').next()).unwrap_or_default()
}

fn pid_alive(pid: u32) -> bool {
    let mut system = sysinfo::System::new();
    system.refresh_process(sysinfo::Pid::from_u32(pid))
}

fn upgraded() -> &'static Mutex<HashSet<String>> {
    static UPGRADED: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    UPGRADED.get_or_init(|| Mutex::new(HashSet::new()))
}

/// 在正在运行的软件里把旧桥接替换成内嵌的新版本：新源码执行进同一个模块，已注册的定时器按名字调用新函数，不用重启软件。
fn upgrade_code(app: &BridgeApp) -> String {
    format!(
        "import sys\n_m = sys.modules.get('atelier_bridge')\nif _m is None:\n    raise RuntimeError('atelier_bridge 模块未加载')\nexec(compile({}, getattr(_m, '__file__', None) or 'atelier_bridge.py', 'exec'), _m.__dict__)\nresult = _m.BRIDGE_VERSION\n",
        serde_json::to_string(app.source).unwrap_or_default()
    )
}

async fn upgrade_if_outdated(app: &'static BridgeApp, request: &Request, executable: Option<&Path>) {
    if app.host == Host::Unity { return; }
    let expected = source_version(app.source);
    let running = heartbeat(app, &request.project).and_then(|beat| beat.get("bridge").and_then(Value::as_str).map(str::to_string)).unwrap_or_default();
    let key = format!("{}|{}", app.key, request.project);
    if running == expected || !upgraded().lock().unwrap().insert(key) { return; }
    // 先更新安装文件，下次启动直接是新版本；再热替换当前进程里的桥接。
    let _ = install_plugin(app, &request.project, executable);
    let upgrade = Request {
        action: "execute".into(), request_id: uuid::Uuid::new_v4().to_string(), code: upgrade_code(app),
        executable_path: String::new(), workspace_root: request.workspace_root.clone(), project: request.project.clone(),
    };
    let _ = call(app, &upgrade, None).await;
}

fn write_atomic(path: &Path, text: &str) -> Result<(), String> {
    let temporary = PathBuf::from(format!("{}.tmp", path.to_string_lossy()));
    std::fs::write(&temporary, text).and_then(|_| std::fs::rename(&temporary, path)).map_err(|e| format!("写入请求失败: {e}"))
}

// ---------- 插件安装 ----------

/// 文件内容与内嵌版本一致才算已安装（桥接升级后会提示重新安装）。
fn same_file(path: &Path, text: &str) -> bool {
    std::fs::read_to_string(path).map(|current| current.replace("\r\n", "\n") == text.replace("\r\n", "\n")).unwrap_or(false)
}

/// Blender 按版本存放用户脚本：%APPDATA%/Blender Foundation/Blender/<x.y>/scripts/startup。
fn blender_startup_dirs(executable: Option<&Path>) -> Vec<PathBuf> {
    let Some(appdata) = std::env::var_os("APPDATA") else { return Vec::new() };
    let config = Path::new(&appdata).join("Blender Foundation").join("Blender");
    let version = regex::Regex::new(r"^\d+\.\d+$").unwrap();
    let mut versions: Vec<String> = Vec::new();
    // 可执行文件旁的版本目录（如 5.3）就是该 Blender 读取的用户配置版本。
    for dir in executable.and_then(Path::parent).map(|dir| versioned_dirs(dir, "")).unwrap_or_default().into_iter().chain(versioned_dirs(&config, "")) {
        let name = dir.file_name().map(|name| name.to_string_lossy().to_string()).unwrap_or_default();
        if version.is_match(&name) && !versions.contains(&name) { versions.push(name); }
    }
    versions.into_iter().map(|name| config.join(name).join("scripts").join("startup")).collect()
}

/// 我的文档（可能被重定向到其它盘或 OneDrive）。
fn documents_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        use winreg::{enums::HKEY_CURRENT_USER, RegKey};
        if let Ok(path) = RegKey::predef(HKEY_CURRENT_USER).open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Shell Folders").and_then(|key| key.get_value::<String, _>("Personal")) {
            return Some(PathBuf::from(path));
        }
    }
    std::env::var_os("USERPROFILE").map(|home| PathBuf::from(home).join("Documents"))
}

fn maya_scripts_dir() -> Option<PathBuf> { documents_dir().map(|dir| dir.join("maya").join("scripts")) }

const MAYA_USER_SETUP: &str = "import maya.utils; maya.utils.executeDeferred('import atelier_bridge; atelier_bridge.start()')  # atelier-bridge";
const UNREAL_INIT: &str = "import atelier_bridge  # atelier-bridge";

/// 在启动脚本里追加一行（已有标记则不重复）。
fn append_line(path: &Path, line: &str) -> Result<(), String> {
    let current = std::fs::read_to_string(path).unwrap_or_default();
    if current.contains(BRIDGE_MARKER) { return Ok(()); }
    let separator = if current.is_empty() || current.ends_with('\n') { "" } else { "\n" };
    std::fs::write(path, format!("{current}{separator}{line}\n")).map_err(|e| format!("写入 {} 失败: {e}", path.display()))
}

fn has_marker(path: &Path) -> bool { std::fs::read_to_string(path).map(|text| text.contains(BRIDGE_MARKER)).unwrap_or(false) }

fn unity_package_dir(project: &str) -> PathBuf { Path::new(project).join("Packages").join(UNITY_PACKAGE) }

fn unity_generated_dir(project: &str) -> PathBuf { Path::new(project).join("Assets").join("Editor").join("AtelierGenerated") }

fn unreal_python_dir(project: &str) -> PathBuf { Path::new(project).parent().unwrap_or(Path::new(project)).join("Content").join("Python") }

fn read_uproject(project: &str) -> Result<(String, Value), String> {
    let text = std::fs::read_to_string(project).map_err(|e| format!("读取 .uproject 失败: {e}"))?;
    let value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|_| ".uproject 不是有效的 JSON".to_string())?;
    Ok((text, value))
}

fn unreal_plugin_enabled(value: &Value, name: &str) -> Option<bool> {
    value.get("Plugins")?.as_array()?.iter()
        .find(|plugin| plugin.get("Name").and_then(Value::as_str) == Some(name))
        .map(|plugin| plugin.get("Enabled").and_then(Value::as_bool).unwrap_or(false))
}

fn unreal_plugins_ready(value: &Value) -> bool {
    UNREAL_PLUGINS.iter().all(|name| unreal_plugin_enabled(value, name) == Some(true))
}

/// 在 .uproject 中启用 Python 与编辑器脚本插件；优先按文本插入，保留原有格式和键顺序。
fn enable_unreal_plugins(text: &str, value: &Value) -> Result<String, String> {
    if unreal_plugins_ready(value) { return Ok(text.to_string()); }
    let missing: Vec<&str> = UNREAL_PLUGINS.iter().copied().filter(|name| unreal_plugin_enabled(value, name).is_none()).collect();
    let entries = missing.iter().map(|name| format!("\n\t\t{{\n\t\t\t\"Name\": \"{name}\",\n\t\t\t\"Enabled\": true\n\t\t}}")).collect::<Vec<_>>().join(",");
    let pattern = regex::Regex::new(r#""Plugins"\s*:\s*\["#).unwrap();
    let inserted = if let Some(found) = pattern.find(text) {
        let empty = text[found.end()..].trim_start().starts_with(']');
        Some(format!("{}{}{}{}", &text[..found.end()], entries, if empty { "" } else { "," }, &text[found.end()..]))
    } else {
        text.rfind('}').map(|end| format!("{},\n\t\"Plugins\": [{}\n\t]\n}}{}", text[..end].trim_end(), entries, &text[end + 1..]))
    };
    let valid = |candidate: &String| serde_json::from_str::<Value>(candidate.trim_start_matches('\u{feff}')).map(|parsed| unreal_plugins_ready(&parsed)).unwrap_or(false);
    if let Some(inserted) = inserted.filter(valid) { return Ok(inserted); }
    // 文本插入不适用（如插件被显式停用）时整体重写。
    let mut value = value.clone();
    let plugins = value.as_object_mut().ok_or(".uproject 格式无效")?.entry("Plugins").or_insert_with(|| json!([]));
    let list = plugins.as_array_mut().ok_or(".uproject 的 Plugins 不是数组")?;
    for name in UNREAL_PLUGINS {
        match list.iter_mut().find(|plugin| plugin.get("Name").and_then(Value::as_str) == Some(name)) {
            Some(plugin) => plugin["Enabled"] = json!(true),
            None => list.push(json!({ "Name": name, "Enabled": true })),
        }
    }
    serde_json::to_string_pretty(&value).map_err(|e| e.to_string())
}

/// 插件状态：`ready` 表示具备安装条件，`installed` 表示文件已就位。
fn plugin_status(app: &BridgeApp, project: &str, executable: Option<&Path>) -> Value {
    let (name, ready, installed, missing_hint) = match app.host {
        Host::Blender => {
            let dirs = blender_startup_dirs(executable);
            let installed = !dirs.is_empty() && dirs.iter().all(|dir| same_file(&dir.join("atelier_bridge.py"), app.source));
            ("Atelier Bridge（Blender 启动脚本）", !dirs.is_empty(), installed, "还没有找到 Blender 的用户配置，请先启动一次 Blender")
        }
        Host::Maya => {
            let dir = maya_scripts_dir();
            let installed = dir.as_ref().map(|dir| same_file(&dir.join("atelier_bridge.py"), app.source) && has_marker(&dir.join("userSetup.py"))).unwrap_or(false);
            ("Atelier Bridge（Maya userSetup）", dir.is_some(), installed, "没有找到「文档」文件夹")
        }
        Host::Unity => {
            let ready = check_project(app, project).is_ok();
            let dir = unity_package_dir(project);
            let installed = ready && same_file(&dir.join("package.json"), UNITY_PACKAGE_JSON) && same_file(&dir.join("Editor").join("AtelierBridge.cs"), app.source);
            ("Atelier Bridge（UPM 包）", ready, installed, "先填写 Unity 工程文件夹")
        }
        Host::Unreal => {
            let ready = check_project(app, project).is_ok();
            let dir = unreal_python_dir(project);
            let installed = ready && read_uproject(project).map(|(_, value)| unreal_plugins_ready(&value)).unwrap_or(false)
                && same_file(&dir.join("atelier_bridge.py"), app.source) && has_marker(&dir.join("init_unreal.py"));
            ("Atelier Bridge（Python 编辑器脚本）", ready, installed, "先填写 .uproject 文件路径")
        }
    };
    let detail = if !ready { missing_hint.to_string() } else if installed {
        format!("已安装。打开 {} 后自动加载；正在运行的 {} 需要重启一次", if app.engine() { "工程" } else { app.label }, app.label)
    } else {
        match app.host {
            Host::Blender => "将装入 Blender 的 scripts/startup，随 Blender 启动自动加载".into(),
            Host::Maya => "将装入「文档/maya/scripts」，并在 userSetup.py 中自动启动".into(),
            Host::Unity => "将复制到工程 Packages/com.atelier.bridge，Unity 切回窗口时自动编译加载".into(),
            _ => "将启用 Python 编辑器脚本插件，并在 Content/Python 装入桥接（.uproject 会先备份）".into(),
        }
    };
    json!({ "name": name, "ready": ready, "installed": installed, "detail": detail })
}

fn install_plugin(app: &BridgeApp, project: &str, executable: Option<&Path>) -> Result<(), String> {
    let write = |path: PathBuf, text: &str| -> Result<(), String> {
        if let Some(parent) = path.parent() { std::fs::create_dir_all(parent).map_err(|e| format!("无法创建 {}: {e}", parent.display()))?; }
        std::fs::write(&path, text).map_err(|e| format!("写入 {} 失败: {e}", path.display()))
    };
    match app.host {
        Host::Blender => {
            let dirs = blender_startup_dirs(executable);
            if dirs.is_empty() { return Err("还没有找到 Blender 的用户配置，请先启动并关闭一次 Blender 再安装".into()); }
            for dir in dirs { write(dir.join("atelier_bridge.py"), app.source)?; }
            Ok(())
        }
        Host::Maya => {
            let dir = maya_scripts_dir().ok_or("没有找到「文档」文件夹")?;
            write(dir.join("atelier_bridge.py"), app.source)?;
            append_line(&dir.join("userSetup.py"), MAYA_USER_SETUP)
        }
        Host::Unity => {
            let dir = unity_package_dir(project);
            write(dir.join("package.json"), UNITY_PACKAGE_JSON)?;
            write(dir.join("Editor").join("Atelier.Bridge.Editor.asmdef"), UNITY_PACKAGE_ASMDEF)?;
            write(dir.join("Editor").join("AtelierBridge.cs"), app.source)
        }
        Host::Unreal => {
            let (text, value) = read_uproject(project)?;
            let updated = enable_unreal_plugins(&text, &value)?;
            if updated != text {
                let backup = PathBuf::from(format!("{project}.atelier-backup"));
                if !backup.exists() { std::fs::write(&backup, &text).map_err(|e| format!("备份 .uproject 失败: {e}"))?; }
                std::fs::write(project, updated).map_err(|e| format!("写入 .uproject 失败: {e}"))?;
            }
            let dir = unreal_python_dir(project);
            write(dir.join("atelier_bridge.py"), app.source)?;
            append_line(&dir.join("init_unreal.py"), UNREAL_INIT)
        }
    }
}

/// 模型代码包成一个静态方法，由 Unity 编译进 Assembly-CSharp-Editor；RequestId 让桥接确认编译的是本次代码。
fn unity_script(request_id: &str, code: &str) -> String {
    format!("// 由 Atelier 临时生成，执行后自动删除。\nusing System;\nusing System.Collections.Generic;\nusing System.IO;\nusing System.Linq;\nusing UnityEditor;\nusing UnityEditor.SceneManagement;\nusing UnityEngine;\nusing UnityEngine.SceneManagement;\nusing Object = UnityEngine.Object;\nusing Random = UnityEngine.Random;\nusing Debug = UnityEngine.Debug;\n\nnamespace AtelierGenerated\n{{\n    public static class AtelierScript\n    {{\n        public const string RequestId = \"{request_id}\";\n\n        public static object Execute(Dictionary<string, string> atelier)\n        {{\n#line 1\n{code}\n#line default\n        }}\n    }}\n}}\n")
}

fn remove_unity_generated(project: &str) {
    let dir = unity_generated_dir(project);
    let _ = std::fs::remove_dir_all(&dir);
    let _ = std::fs::remove_file(PathBuf::from(format!("{}.meta", dir.to_string_lossy())));
}

// ---------- 执行 ----------

struct BusyGuard(&'static BridgeApp);
impl Drop for BusyGuard {
    fn drop(&mut self) { self.0.busy.store(false, Ordering::SeqCst); }
}

fn not_running(app: &BridgeApp) -> String {
    match app.host {
        Host::Unity => "Unity 编辑器没有打开这个工程，或桥接还没加载：请用 Unity 打开工程并切到 Unity 窗口等待编译完成".into(),
        Host::Unreal => "Unreal 编辑器没有打开这个工程，或桥接还没加载：安装插件后需要重新打开工程".into(),
        _ => format!("{0} 没有运行，或桥接还没加载：请打开 {0}（安装插件后需要重启一次 {0}）", app.label),
    }
}

async fn call(app: &'static BridgeApp, request: &Request, preview: Option<&Path>) -> Result<Value, String> {
    let label = app.label;
    let dir = mailbox(app, &request.project);
    std::fs::create_dir_all(&dir).map_err(|e| format!("无法创建 {label} 邮箱目录: {e}"))?;
    let result_path = dir.join(format!("{}.result.json", request.request_id));
    let request_path = dir.join(format!("{}.request.json", request.request_id));
    let forward = |path: &Path| path.to_string_lossy().replace('\\', "/");
    if app.host == Host::Unity && request.action == "execute" {
        let generated = unity_generated_dir(&request.project);
        std::fs::create_dir_all(&generated).map_err(|e| format!("写入 {label} 脚本失败: {e}"))?;
        std::fs::write(generated.join("AtelierScript.cs"), unity_script(&request.request_id, &request.code)).map_err(|e| format!("写入 {label} 脚本失败: {e}"))?;
    }
    let payload = json!({
        "requestId": request.request_id,
        // 连接只读取状态，和 inspect 相同。
        "action": if request.action == "connect" { "inspect" } else { request.action.as_str() },
        "code": request.code,
        "workspace": forward(Path::new(&request.workspace_root)),
        "previewPath": preview.map(forward).unwrap_or_default(),
        "resultPath": forward(&result_path),
    });
    write_atomic(&request_path, &payload.to_string())?;
    let (cancel_tx, mut cancel_rx) = oneshot::channel();
    cancels().lock().unwrap().insert(request.request_id.clone(), cancel_tx);
    let started = Instant::now();
    let pid = heartbeat(app, &request.project).and_then(|beat| beat.get("pid").and_then(Value::as_u64)).map(|pid| pid as u32);
    let mut alive = (Instant::now(), true);
    let outcome = loop {
        if let Some(receipt) = read_receipt(&result_path) { break Ok(receipt); }
        let claimed = !request_path.exists();
        if cancel_rx.try_recv().is_ok() {
            break Err(if claimed { format!("已取消等待；{label} 可能仍在执行这段脚本，先重新读取场景再继续，勿重复提交。") } else { format!("已取消 {label} 请求，脚本没有执行。") });
        }
        if started.elapsed() > app.timeout() {
            break Err(format!("{label} 执行超时（{} 秒）；脚本可能仍在执行，先重新读取场景再继续。", app.timeout().as_secs()));
        }
        if !bridge_online(app, &request.project) && started.elapsed() > Duration::from_secs(3) {
            // 已认领的请求在主线程上跑（例如渲染），心跳暂停是正常的；只要进程还在就继续等。
            if claimed && alive.0.elapsed() > Duration::from_secs(2) {
                alive = (Instant::now(), pid.map(pid_alive).unwrap_or(false));
            }
            if !claimed || !alive.1 {
                break Err(if claimed { format!("{label} 在执行过程中被关闭或崩溃；重新打开后先读取场景再继续。") } else { not_running(app) });
            }
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    };
    cancels().lock().unwrap().remove(&request.request_id);
    // 没被认领的请求不能留给之后打开的软件执行。
    let _ = std::fs::remove_file(&request_path);
    let _ = std::fs::remove_file(&result_path);
    if app.host == Host::Unity && request.action == "execute" { remove_unity_generated(&request.project); }
    outcome
}

async fn handle(app: &'static BridgeApp, value: Value) -> Result<Value, String> {
    let request = parse_request(app, &value)?;
    if request.action == "cancel" {
        if let Some(tx) = cancels().lock().unwrap().remove(&request.request_id) { let _ = tx.send(()); }
        return Ok(json!({ "cancelled": true, "requestId": request.request_id }));
    }
    let (custom, project) = (request.executable_path.clone(), request.project.clone());
    let executable = tokio::task::spawn_blocking(move || locate(app, &custom, &project)).await.map_err(|_| "查找安装位置失败".to_string())??;
    if request.action == "install" {
        let (project, executable) = (request.project.clone(), executable.clone());
        tokio::task::spawn_blocking(move || install_plugin(app, &project, executable.as_deref())).await.map_err(|_| "安装插件失败".to_string())??;
    }
    if request.action == "status" || request.action == "install" {
        let (project, found) = (request.project.clone(), executable.clone());
        let (running, plugin) = tokio::task::spawn_blocking(move || (bridge_online(app, &project), plugin_status(app, &project, found.as_deref())))
            .await.unwrap_or((false, Value::Null));
        // 桥接在线说明软件已在运行，即使没找到安装位置也能用。
        let installed = executable.is_some() || running;
        return Ok(json!({ "installed": installed, "running": running, "executable": executable.map(|path| path.to_string_lossy().to_string()), "plugin": plugin, "requestId": request.request_id }));
    }
    if !bridge_online(app, &request.project) {
        let (project, found) = (request.project.clone(), executable.clone());
        let plugin = tokio::task::spawn_blocking(move || plugin_status(app, &project, found.as_deref())).await.unwrap_or(Value::Null);
        if plugin.get("installed").and_then(Value::as_bool) != Some(true) {
            return Err(format!("{} 插件未安装，请先在连接器详情里点击「安装插件」，然后{}", app.label, if app.engine() { "重新打开工程" } else { "重启软件" }));
        }
        return Err(not_running(app));
    }
    if app.busy.swap(true, Ordering::SeqCst) {
        return Err(format!("{} 正在处理另一项请求，请等待完成", app.label));
    }
    let _guard = BusyGuard(app);
    upgrade_if_outdated(app, &request, executable.as_deref()).await;
    let preview = if request.action == "preview" {
        let dir = Path::new(&request.workspace_root).join(".atelier").join(app.key);
        std::fs::create_dir_all(&dir).map_err(|e| format!("无法创建预览目录: {e}"))?;
        Some(dir.join(format!("{}.png", request.request_id)))
    } else { None };
    let mut result = call(app, &request, preview.as_deref()).await?;
    if result.get("ok").and_then(Value::as_bool) != Some(true) {
        let fallback = format!("{} 请求失败", app.label);
        let error = result.get("error").and_then(Value::as_str).unwrap_or(&fallback);
        return Err(match result.get("line").and_then(Value::as_i64) { Some(line) => format!("{error}（第 {line} 行）"), None => error.to_string() });
    }
    if let Some(path) = preview {
        // Unreal 的高分辨率截图在之后几帧才写盘。
        let started = Instant::now();
        while !path.is_file() && started.elapsed() < Duration::from_secs(20) { tokio::time::sleep(Duration::from_millis(250)).await; }
        let bytes = std::fs::read(&path).map_err(|e| format!("读取 {} 预览失败: {e}", app.label))?;
        result["preview"] = json!({ "path": path.to_string_lossy(), "dataUrl": format!("data:image/png;base64,{}", STANDARD.encode(bytes)) });
    }
    result["requestId"] = json!(request.request_id);
    Ok(result)
}

#[tauri::command]
pub async fn blender_connector(request: Value) -> Value { envelope(handle(&BLENDER, request).await) }

#[tauri::command]
pub async fn maya_connector(request: Value) -> Value { envelope(handle(&MAYA, request).await) }

#[tauri::command]
pub async fn unity_connector(request: Value) -> Value { envelope(handle(&UNITY, request).await) }

#[tauri::command]
pub async fn unreal_connector(request: Value) -> Value { envelope(handle(&UNREAL, request).await) }

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("atelier-{name}-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn validates_requests_and_projects() {
        let id = uuid::Uuid::new_v4().to_string();
        assert!(parse_request(&BLENDER, &json!({ "action": "quit", "requestId": id })).is_err());
        assert!(parse_request(&BLENDER, &json!({ "action": "status", "requestId": "bad" })).is_err());
        assert!(parse_request(&BLENDER, &json!({ "action": "execute", "requestId": id, "workspaceRoot": std::env::temp_dir(), "code": " " })).is_err());
        assert!(parse_request(&UNITY, &json!({ "action": "inspect", "requestId": id })).is_err());
        assert!(parse_request(&UNITY, &json!({ "action": "status", "requestId": id })).is_ok());
        let notepad = std::env::current_exe().unwrap();
        assert!(locate(&BLENDER, &notepad.to_string_lossy(), "").is_err());
        assert!(locate(&BLENDER, &std::env::temp_dir().to_string_lossy(), "").is_err());
    }

    #[test]
    fn installs_unity_package_and_reports_offline_bridge() {
        let dir = temp("unity");
        std::fs::create_dir_all(dir.join("Assets")).unwrap();
        std::fs::create_dir_all(dir.join("ProjectSettings")).unwrap();
        let project = dir.to_string_lossy().to_string();
        assert_eq!(plugin_status(&UNITY, &project, None)["installed"], json!(false));
        install_plugin(&UNITY, &project, None).unwrap();
        assert_eq!(plugin_status(&UNITY, &project, None)["installed"], json!(true));
        assert!(!bridge_online(&UNITY, &project));
        std::fs::create_dir_all(mailbox(&UNITY, &project)).unwrap();
        std::fs::write(mailbox(&UNITY, &project).join("heartbeat.json"), "{}").unwrap();
        assert!(bridge_online(&UNITY, &project));
        assert!(unity_script("abc", "return 1;").contains("RequestId = \"abc\""));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn installs_unreal_bridge_without_reordering_the_uproject() {
        let dir = temp("unreal");
        let project = dir.join("Game.uproject");
        std::fs::write(&project, "{\n\t\"FileVersion\": 3,\n\t\"EngineAssociation\": \"5.4\",\n\t\"Modules\": []\n}\n").unwrap();
        let project = project.to_string_lossy().to_string();
        install_plugin(&UNREAL, &project, None).unwrap();
        let (text, value) = read_uproject(&project).unwrap();
        assert!(text.find("FileVersion").unwrap() < text.find("EngineAssociation").unwrap());
        assert!(unreal_plugins_ready(&value));
        assert_eq!(plugin_status(&UNREAL, &project, None)["installed"], json!(true));
        // 重复安装不会重复追加 init_unreal.py。
        install_plugin(&UNREAL, &project, None).unwrap();
        assert_eq!(std::fs::read_to_string(unreal_python_dir(&project).join("init_unreal.py")).unwrap().matches(BRIDGE_MARKER).count(), 1);
        let existing = "{\"Plugins\": [{\"Name\": \"PythonScriptPlugin\", \"Enabled\": false}]}";
        let updated: Value = serde_json::from_str(&enable_unreal_plugins(existing, &serde_json::from_str(existing).unwrap()).unwrap()).unwrap();
        assert!(unreal_plugins_ready(&updated));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn bridges_poll_the_same_mailbox_protocol() {
        for app in [&BLENDER, &MAYA, &UNREAL] {
            assert!(app.host == Host::Unity || !source_version(app.source).is_empty(), "{}", app.key);
        assert!(app.source.contains(".request.json") && app.source.contains("heartbeat.json") && app.source.contains("resultPath"), "{}", app.key);
        }
        assert!(UNITY.source.contains("*.request.json") && UNITY.source.contains("RequestId"));
        assert!(BLENDER.source.contains("'blender'") && MAYA.source.contains("'maya'"));
    }
}

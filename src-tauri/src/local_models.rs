//! Managed, loopback-only ComfyUI. Model directories belong to this device, not API backups.
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager};
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::{Child, Command},
    sync::Mutex as AsyncMutex,
};

const FLUX_FILES: &[&str] = &[
    "diffusion_models/flux-2-klein-9b-Q4_K_M.gguf",
    "text_encoders/qwen_3_8b_fp8mixed.safetensors",
    "vae/flux2-vae.safetensors",
];
const H3_FILES: &[&str] = &[
    "diffusion_models/minimax_h3_ref2va_pruned_fp8_scaled.safetensors",
    "diffusion_models/minimax_h3_fl2va_pruned_fp8_scaled.safetensors",
    "text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors",
    "vae/minimax_h3_video_vae_fp16.safetensors",
    "vae/minimax_h3_audio_vae_fp32.safetensors",
    "loras/minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors",
    "loras/minimax_h3_fl2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors",
];
const NODE_FOLDERS: &[&str] = &["ComfyUI-GGUF", "comfyui-various"];
const H3_LOW_VRAM_NODE: &str = "ComfyUI-MiniMaxH3-LowVRAM";
const FACE_NODE: &str = "canvas_face_restore";
pub mod llm;
mod compute;
mod package_root;
pub mod image_models;
mod image_wash;
mod image_upscale;
mod image_upscale_gpu;
mod see_through;
pub mod see_through_install;
pub mod image_upscale_install;
pub mod image_wash_install;
use compute::{ComfyConfig, ComputeBackend};

#[derive(Default)]
struct Runtime {
    root: PathBuf,
    compute_key: String,
    model: Option<String>,
    child: Option<Child>,
    port: u16,
    ready: bool,
    session: String,
    logs: Vec<String>,
    last_output: Option<Instant>,
    upscale_progress: Option<(u8, String)>,
    see_through_progress: Option<(u8, String)>,
}

struct Job {
    cancelled: Arc<AtomicBool>,
    prompt_id: String,
    port: Option<u16>,
}

#[derive(Default)]
pub struct LocalModelsState {
    wash_install: image_wash_install::InstallState,
    upscale_install: image_upscale_install::InstallState,
    see_through_install: image_upscale_install::InstallState,
    runtime: Arc<Mutex<Runtime>>,
    llm_runtime: Arc<Mutex<Runtime>>,
    llm_stop_requested: AtomicBool,
    llm_lifecycle: AsyncMutex<()>,
    jobs: Mutex<HashMap<String, Job>>,
    // One GPU job at a time; the canvas remains the owner of task/history state.
    generation: AsyncMutex<()>,
    lifecycle: AsyncMutex<()>,
    stop_requested: AtomicBool,
    compute_cache: Mutex<HashMap<String, Result<compute::ComputeRuntime, String>>>,
    compute_detection: AsyncMutex<()>,
}

/// Called while the Tauri runtime is still alive, before the app exits.
pub fn shutdown(state: &LocalModelsState) {
    tauri::async_runtime::block_on(terminate(&state.runtime)).ok();
    tauri::async_runtime::block_on(terminate(&state.llm_runtime)).ok();
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Hardware {
    backend: ComputeBackend,
    gpu_name: String,
    gpu_uuid: String,
    vram_mib: u64,
    free_vram_mib: u64,
    driver: String,
    compute_capability: String,
    ram_gib: u64,
    error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    root: String,
    backend: ComputeBackend,
    python: String,
    version: String,
    state: String,
    port: Option<u16>,
    logs: Vec<String>,
    missing_files: Vec<String>,
    hardware: Hardware,
    pending_tasks: usize,
    h3_missing_files: Vec<String>,
    image_wash_missing_files: Vec<String>,
    image_wash_error: Option<String>,
    image_wash_cache_root: String,
    image_upscale_missing_files: Vec<String>,
    image_upscale_creative_missing_files: Vec<String>,
    image_upscale_cache_root: String,
    image_upscale_models: Vec<String>,
    image_upscale_creative_supported: bool,
    image_upscale_vulkan_ready: bool,
    see_through_missing_files: Vec<String>,
    see_through_cache_root: String,
    see_through_models: Vec<String>,
    low_vram: bool,
    image_model_source: String,
    image_models: Vec<image_models::ModelStatus>,
    image_models_error: Option<String>,
}

fn command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut cmd = Command::new(program);
    cmd.kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd
}

async fn hardware() -> Hardware {
    let mut system = sysinfo::System::new();
    system.refresh_memory();
    let mut h = Hardware {
        backend: ComputeBackend::Cuda,
        ram_gib: system.total_memory() / 1024 / 1024 / 1024,
        ..Default::default()
    };
    let output = tokio::time::timeout(
        Duration::from_secs(10),
        command("nvidia-smi")
            .args([
                "--query-gpu=name,uuid,memory.total,memory.free,driver_version,compute_cap",
                "--format=csv,noheader,nounits",
            ])
            .output(),
    )
    .await;
    let text = match output {
        Ok(Ok(o)) if o.status.success() => String::from_utf8_lossy(&o.stdout).into_owned(),
        _ => {
            h.error = Some("无法读取 NVIDIA 显卡，请检查驱动与 nvidia-smi".into());
            return h;
        }
    };
    let best = text
        .lines()
        .filter_map(|line| {
            let p: Vec<_> = line.split(',').map(str::trim).collect();
            if p.len() != 6 {
                return None;
            }
            Some((p[2].parse::<u64>().ok()?, p))
        })
        .max_by_key(|(vram, _)| *vram);
    if let Some((vram, p)) = best {
        h.gpu_name = p[0].into();
        h.gpu_uuid = p[1].into();
        h.vram_mib = vram;
        h.free_vram_mib = p[3].parse().unwrap_or(0);
        h.driver = p[4].into();
        h.compute_capability = p[5].into();
    } else {
        h.error = Some("显卡信息不完整".into());
    }
    h
}

fn check_hardware(h: &Hardware) -> Result<(), String> {
    if !cfg!(windows) {
        return Err("此整合包需要 Windows，支持 NVIDIA CUDA 或 AMD ROCm 运行环境".into());
    }
    if let Some(error) = &h.error {
        return Err(error.clone());
    }
    // Nominal capacity tolerance only. Never treat it as available memory.
    if h.vram_mib + 256 < 8192 {
        return Err("当前本地绘画 / 视频模型包需要至少 8GB 标称显存".into());
    }
    if h.ram_gib < 16 {
        return Err("当前本地绘画 / 视频模型包需要至少 16GB 系统内存".into());
    }
    if h.backend == ComputeBackend::Rocm {
        if !["gfx1100", "gfx1101", "gfx1200", "gfx1201"].contains(&h.compute_capability.as_str()) {
            return Err("当前先适配 AMD 官方 ROCm Windows 支持的 RDNA3 / RDNA4 独显，请核对官方显卡兼容表与驱动".into());
        }
        return Ok(());
    }
    if !["7.0", "7.5", "8.0", "8.6", "8.9", "9.0", "10.0", "12.0"]
        .contains(&h.compute_capability.as_str())
    {
        return Err("当前模型包不支持这张显卡的计算架构".into());
    }
    let version: Vec<u32> = h.driver.split('.').filter_map(|v| v.parse().ok()).collect();
    if version.get(0).copied().unwrap_or(0) < 576
        || (version.first() == Some(&576) && version.get(1).copied().unwrap_or(0) < 57)
    {
        return Err("模型包要求 NVIDIA 驱动 576.57 或以上".into());
    }
    Ok(())
}

fn low_vram(h: &Hardware) -> bool {
    h.vram_mib > 0 && h.vram_mib + 256 < 12288
}

fn memory_args(h: &Hardware, model: &str) -> &'static [&'static str] {
    if low_vram(h) {
        // Keep DynamicVRAM enabled: --lowvram is ignored by that loader.
        // MOSS can reuse staged weights during sampling; finish_generation exits the process afterward.
        if model == "moss-image" { return &["--reserve-vram", "1", "--cache-none"]; }
        &["--reserve-vram", "1", "--cache-none", "--disable-smart-memory"]
    } else {
        &[]
    }
}

fn h3_missing_files(root: &Path, low: bool) -> Vec<String> {
    let mut missing: Vec<_> = H3_FILES.iter()
        .filter(|f| !root.join("ComfyUI/models").join(f).is_file())
        .map(|f| f.to_string()).collect();
    if low {
        for file in ["__init__.py", "nodes.py", "h3_low_vram.py"] {
            let relative = format!("ComfyUI/custom_nodes/{H3_LOW_VRAM_NODE}/{file}");
            if !root.join(&relative).is_file() { missing.push(relative); }
        }
    }
    missing
}

fn check_h3_hardware(h: &Hardware) -> Result<(), String> {
    check_hardware(h)?;
    if h.ram_gib < 24 {
        return Err("当前 H3 模型包需要至少 24GB 系统内存；低显存兼容模式建议 48GB 或更多内存".into());
    }
    Ok(())
}

fn settings_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("local-model-directories.json"))
}

fn directories(app: &tauri::AppHandle) -> Result<HashMap<String, ComfyConfig>, String> {
    let p = settings_path(app)?;
    if !p.exists() {
        return Ok(HashMap::new());
    }
    serde_json::from_slice::<HashMap<String, compute::SavedPackage>>(&std::fs::read(p).map_err(|e| e.to_string())?)
        .map(|all| all.into_iter().map(|(id, package)| (id, package.config())).collect())
        .map_err(|e| format!("本地模型目录配置损坏：{e}"))
}

fn configured_package(app: &tauri::AppHandle, provider_id: &str) -> Result<ComfyConfig, String> {
    if provider_id == see_through::PROVIDER_ID { return see_through_install::resolve_package(); }
    if provider_id == image_wash_install::PROVIDER_ID {
        return image_wash_install::resolve_package(app);
    }
    let mut all = directories(app)?;
    if provider_id == image_upscale::PROVIDER_ID {
        return image_upscale_install::resolve_package();
    }
    all
        .remove(provider_id)
        .ok_or_else(|| "请先在 API 接入中关联本地模型目录".into())
}

fn package_check(config: &ComfyConfig) -> (String, Vec<String>) {
    package_check_for(config, false)
}

fn package_check_for(config: &ComfyConfig, wash: bool) -> (String, Vec<String>) {
    let root = Path::new(&config.root);
    let version = std::fs::read(root.join("canvas-local-package.json"))
        .or_else(|_| std::fs::read(root.join("7lai-local-package.json")))
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|v| v["version"].as_str().map(str::to_owned))
        .unwrap_or_default();
    let mut files = vec![
        "ComfyUI/main.py".to_string(),
    ];
    if wash {
        files.extend(image_wash::FILES.iter().map(|f| format!("ComfyUI/custom_nodes/{}/{f}", image_wash::PLUGIN)));
    } else {
    files.extend(FLUX_FILES.iter().map(|f| format!("ComfyUI/models/{f}")));
    files.extend(
        NODE_FOLDERS
            .iter()
            .map(|f| format!("ComfyUI/custom_nodes/{f}/__init__.py")),
    );
    }
    let mut missing: Vec<_> = files
        .into_iter()
        .filter(|p| !root.join(p).is_file())
        .collect();
    if !compute::python_candidates(config).iter().any(|p| compute::validate_python(p).is_ok()) {
        missing.push("Python 运行环境（python.exe）".into());
    }
    if version != "0.9" {
        missing.push("需要已适配的 0.9 版模型包清单".into());
    }
    (version, missing)
}

#[tauri::command]
pub async fn local_models_status(
    app: tauri::AppHandle,
    state: tauri::State<'_, LocalModelsState>,
    provider_id: String,
) -> Result<Status, String> {
    let config = if [image_upscale::PROVIDER_ID, see_through::PROVIDER_ID].contains(&provider_id.as_str()) {
        configured_package(&app, &provider_id).unwrap_or_default()
    } else if provider_id == image_wash_install::PROVIDER_ID {
        image_wash_install::resolve_package(&app).unwrap_or_default()
    } else { directories(&app)?.remove(&provider_id).unwrap_or_default() };
    let root = PathBuf::from(&config.root);
    let (version, missing_files) = package_check(&config);
    let hardware = if provider_id == see_through::PROVIDER_ID && !root.join("runtime.json").is_file() {
        hardware().await
    } else if provider_id == image_upscale::PROVIDER_ID {
        image_upscale_gpu::detect(&state, &config).await
    } else if config.root.is_empty() {
        if [image_wash_install::PROVIDER_ID, image_upscale::PROVIDER_ID].contains(&provider_id.as_str()) { hardware().await } else { Hardware::default() }
    } else {
        match compute::runtime(&state, &config, false).await {
            Ok(runtime) => runtime.hardware,
            Err(error) => Hardware { error: Some(error), ..Default::default() },
        }
    };
    let pending_tasks = state.jobs.lock().map_err(|e| e.to_string())?.len();
    let mut r = state.runtime.lock().map_err(|e| e.to_string())?;
    // The short-lived Vulkan process is reaped by its generation task, which needs its exit status.
    if r.port > 0 && r.child
        .as_mut()
        .is_some_and(|child| child.try_wait().ok().flatten().is_some())
    {
        r.child = None;
        r.ready = false;
    }
    let own = !root.as_os_str().is_empty() && r.root == root;
    let active = own && r.child.is_some();
    let image_wash_missing_files = package_check_for(&config, true).1;
    let image_upscale_missing_files = image_upscale::missing_files(&config);
    let image_upscale_creative_missing_files = image_upscale::creative_missing_files(&config);
    let (image_model_source, image_models, image_models_error) = image_models::status(&root);
    Ok(Status {
        image_model_source, image_models, image_models_error,
        see_through_missing_files: see_through::missing_files(&config),
        see_through_cache_root: see_through_install::cache_root().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default(),
        see_through_models: see_through_install::cached_models(&root),
        root: root.to_string_lossy().into_owned(),
        backend: config.backend,
        python: config.python,
        version,
        state: if root.as_os_str().is_empty() {
            "unconfigured"
        } else if active && r.ready {
            if pending_tasks > 0 {
                "busy"
            } else {
                "ready"
            }
        } else if active {
            "starting"
        } else {
            "stopped"
        }
        .into(),
        port: if active && r.port > 0 { Some(r.port) } else { None },
        logs: if own { r.logs.clone() } else { vec![] },
        missing_files,
        low_vram: low_vram(&hardware),
        h3_missing_files: h3_missing_files(&root, low_vram(&hardware)),
        image_wash_missing_files,
        image_wash_error: image_wash::check_hardware(&hardware).err(),
        image_wash_cache_root: image_wash_install::cache_root().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default(),
        image_upscale_missing_files,
        image_upscale_creative_missing_files,
        image_upscale_cache_root: image_upscale_install::cache_root().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default(),
        image_upscale_models: ["upscale_models/RealESRGAN_x4plus.pth", "upscale_models/RealESRGAN_x4plus_anime_6B.pth", "diffusion_models/flux-2-klein-4b-Q4_K_M.gguf", "text_encoders/Qwen3-4B-Q4_K_M.gguf", "diffusion_models/flux-2-klein-9b-Q4_K_M.gguf", "text_encoders/qwen_3_8b_fp8mixed.safetensors", "vae/flux2-vae.safetensors"].into_iter().filter(|f| root.join("ComfyUI/models").join(f).is_file()).map(str::to_owned).collect(),
        image_upscale_creative_supported: image_upscale_gpu::creative_supported(&hardware),
        image_upscale_vulkan_ready: image_upscale_gpu::ready(&root),
        hardware,
        pending_tasks,
    })
}

#[tauri::command]
pub async fn local_models_configure(
    app: tauri::AppHandle,
    state: tauri::State<'_, LocalModelsState>,
    provider_id: String,
    root: String,
    backend: Option<ComputeBackend>,
    python: Option<String>,
    model: Option<String>,
) -> Result<(), String> {
    let _slot = state
        .generation
        .try_lock()
        .map_err(|_| "请先完成或取消本地生成任务，再更改目录")?;
    let _guard = state.lifecycle.lock().await;
    if !state.jobs.lock().map_err(|e| e.to_string())?.is_empty() {
        return Err("请先完成或取消本地生成任务，再更改目录".into());
    }
    if provider_id.is_empty() || provider_id.len() > 160 {
        return Err("服务商 ID 无效".into());
    }
    let root = package_root::resolve(&root)?;
    let python = python.unwrap_or_default().trim().to_owned();
    if !python.is_empty() { compute::validate_python(Path::new(&python))?; }
    let config = ComfyConfig { root: root.to_string_lossy().into_owned(), backend: backend.unwrap_or_default(), python };
    let wash = model.as_deref() == Some("image-wash") || provider_id == image_wash_install::PROVIDER_ID;
    let missing = if model.as_deref() == Some("image-upscale") { if !Path::new(&config.root).join("ComfyUI/main.py").is_file() { vec!["ComfyUI/main.py".to_owned()] } else { vec![] } } else { package_check_for(&config, wash).1 };
    if !missing.is_empty() {
        return Err(format!("模型包不完整：{}", missing.join("、")));
    }
    if !wash && state.runtime.lock().map_err(|e| e.to_string())?.child.as_mut().is_some_and(|c| c.try_wait().ok().flatten().is_none()) {
        return Err("请先停止本地绘画 / 视频服务，再修改目录或运行环境".into());
    }
    // Detect runtime dependencies only; do not replace a valid config if detection fails.
    let runtime = compute::runtime(&state, &config, true).await?;
    if wash {
        image_wash::check_hardware(&runtime.hardware)?;
        terminate(&state.runtime).await?;
    }
    let mut all = directories(&app)?;
    all.insert(provider_id, config.clone());
    let p = settings_path(&app)?;
    let tmp = p.with_extension("tmp");
    std::fs::write(
        &tmp,
        serde_json::to_vec_pretty(&all).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    std::fs::rename(tmp, p).map_err(|e| e.to_string())?;
    Ok(())
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())
}

async fn json_request(port: u16, path: &str, body: Option<Value>) -> Result<Value, String> {
    let c = client()?;
    let url = format!("http://127.0.0.1:{port}{path}");
    let req = if let Some(data) = body {
        c.post(url).json(&data)
    } else {
        c.get(url)
    };
    let response = req
        .send()
        .await
        .map_err(|e| format!("本地服务未响应：{e}"))?;
    let status = response.status();
    let data: Value = response
        .json()
        .await
        .map_err(|e| format!("本地服务返回格式错误：{e}"))?;
    if !status.is_success() {
        return Err(format!(
            "ComfyUI {status}：{}",
            data.to_string().chars().take(1500).collect::<String>()
        ));
    }
    Ok(data)
}

fn workflow_error_message(messages: &Value) -> String {
    let error = messages.as_array().and_then(|events| events.iter().rev().find(|event| event[0] == "execution_error"));
    let details = if let Some(event) = error {
        let error = &event[1];
        format!("{} · {}：{}", error["node_type"].as_str().unwrap_or("未知节点"),
            error["exception_type"].as_str().unwrap_or("Error"), error["exception_message"].as_str().unwrap_or("工作流执行失败").trim())
    } else { messages.to_string() };
    details.chars().take(1800).collect()
}

async fn terminate(runtime: &Arc<Mutex<Runtime>>) -> Result<(), String> {
    let child = {
        let mut r = runtime.lock().map_err(|e| e.to_string())?;
        r.ready = false;
        r.session.clear();
        r.child.take()
    };
    if let Some(mut child) = child {
        let stopped = async {
            if child.try_wait().map_err(|e| e.to_string())?.is_some() { return Ok::<_, String>(()); }
            #[cfg(windows)]
            if let Some(id) = child.id() {
                let _ = tokio::time::timeout(Duration::from_secs(10), command("taskkill.exe")
                    .args(["/PID", &id.to_string(), "/T", "/F"]).output()).await;
            }
            if child.try_wait().map_err(|e| e.to_string())?.is_none() {
                child.start_kill().map_err(|e| format!("停止本地进程失败：{e}"))?;
            }
            tokio::time::timeout(Duration::from_secs(10), child.wait()).await
                .map_err(|_| "等待本地进程退出超时".to_string())?.map_err(|e| e.to_string())?;
            Ok(())
        }.await;
        if let Err(error) = stopped {
            // Retain the handle so a later stop can retry; never report a live process as released.
            runtime.lock().map_err(|e| e.to_string())?.child = Some(child);
            return Err(error);
        }
    }
    let mut r = runtime.lock().map_err(|e| e.to_string())?;
    r.port = 0;
    r.model = None;
    r.compute_key.clear();
    r.upscale_progress = None;
    r.see_through_progress = None;
    Ok(())
}

async fn start(
    state: &LocalModelsState,
    config: ComfyConfig,
    cancelled: Option<&AtomicBool>,
    model: &str,
) -> Result<u16, String> {
    let root = PathBuf::from(&config.root);
    let wash = model == "image-wash";
    let upscale = model == "image-upscale";
    let see_through = model == "see-through";
    let moss = model == "moss-image";
    let compute_key = format!("{}:wash={wash}:upscale={upscale}:see_through={see_through}:moss={moss}", serde_json::to_string(&config).map_err(|e| e.to_string())?);
    let _guard = state.lifecycle.lock().await;
    if cancelled.is_some_and(|c| c.load(Ordering::SeqCst)) {
        return Err("已取消本地生成".into());
    }
    state.stop_requested.store(false, Ordering::SeqCst);
    let reuse = {
        let r = state.runtime.lock().map_err(|e| e.to_string())?;
        if r.root == root && r.compute_key == compute_key && r.ready && r.child.is_some() {
            Some(r.port)
        } else {
            None
        }
    };
    if let Some(port) = reuse {
        if json_request(port, "/system_stats", None).await.is_ok() {
            return Ok(port);
        }
    }
    let missing = if see_through { see_through::missing_files(&config) } else if upscale { image_upscale::missing_files(&config) } else { package_check_for(&config, wash).1 };
    if !missing.is_empty() {
        return Err(format!("模型包不完整：{}", missing.join("、")));
    }
    if see_through { see_through::prepare_runtime(&root)?; }
    // Configuration changes explicitly refresh this cache; avoid importing torch twice per task.
    let compute = compute::runtime(state, &config, false).await?;
    let h = compute.hardware;
    if upscale {
        if let Some(error) = &h.error { return Err(error.clone()); }
    } else if wash { image_wash::check_hardware(&h)?; } else { check_hardware(&h)?; }
    terminate(&state.runtime).await?;
    let listener = std::net::TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    drop(listener);
    let session = uuid::Uuid::new_v4().to_string();
    let mut cmd = command(&compute.python);
    if wash { cmd.env("TE_DLSS5_RUNTIME_DIR", image_wash::runtime_dir(&root).await?); }
    cmd.current_dir(&root).args(["-X", "utf8", "-u", "-s"]);
    if see_through {
        see_through_install::cache_env(&mut cmd, &root);
        cmd.env("HF_HUB_OFFLINE", "1").env("TRANSFORMERS_OFFLINE", "1");
        cmd.args(["-c", "import os,runpy,sys; main=sys.argv.pop(1); sys.path.insert(0,os.path.join(os.getcwd(),'python-packages')); sys.path.insert(0,os.path.dirname(main)); runpy.run_path(main,run_name='__main__')"]);
    } else if upscale {
        // Embedded Python's ._pth may point at another ComfyUI (e.g. the isolated
        // AMD runtime). Load modules and models from this cache, without editing Python.
        cmd.args(["-c", "import os,runpy,sys; main=sys.argv.pop(1); sys.path.insert(0,os.path.dirname(main)); runpy.run_path(main,run_name='__main__')"]);
    }
    cmd.arg(root.join("ComfyUI/main.py"))
        .args([
            "--windows-standalone-build",
            "--disable-auto-launch",
            "--disable-metadata",
            "--listen",
            "127.0.0.1",
            "--port",
            &port.to_string(),
            "--disable-all-custom-nodes",
            "--whitelist-custom-nodes",
        ])
        .args(NODE_FOLDERS)
        .arg(H3_LOW_VRAM_NODE)
        .arg(FACE_NODE)
        .arg(image_wash::PLUGIN)
        .args(if upscale { &["--reserve-vram", "1"][..] } else { memory_args(&h, model) })
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    if see_through {
        cmd.arg("--whitelist-custom-nodes").arg(see_through::PLUGIN)
            .args(["--disable-cuda-malloc", "--disable-dynamic-vram"]);
        cmd.env("OMP_NUM_THREADS", "8").env("MKL_NUM_THREADS", "8");
        cmd.env("PYTORCH_CUDA_ALLOC_CONF", "backend:native").env("PYTORCH_ALLOC_CONF", "backend:native");
    }
    if upscale {
        cmd.arg("--whitelist-custom-nodes").arg(image_upscale::TILE_PLUGIN).arg("ComfyUI-GGUF").arg(image_upscale::PLUGIN);
        cmd.env("OMP_NUM_THREADS", "8").env("MKL_NUM_THREADS", "8");
    }
    if moss {
        cmd.arg("--whitelist-custom-nodes").arg("moss-image")
            .arg("--extra-model-paths-config").arg(root.join("canvas-image-models/extra-model-paths.json"));
        cmd.env("OMP_NUM_THREADS", "8").env("MKL_NUM_THREADS", "8");
    }
    compute::configure_command(&mut cmd, &h);
    let mut child = cmd.spawn().map_err(|e| format!("启动 Python 失败：{e}"))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    {
        let mut r = state.runtime.lock().map_err(|e| e.to_string())?;
        *r = Runtime {
            root,
            compute_key,
            model: None,
            child: Some(child),
            port,
            ready: false,
            session: session.clone(),
            logs: vec![format!("GPU：{} · {:?} · Python：{}", h.gpu_name, h.backend, compute.python.display()), if upscale {
                "正在启动本地图像放大（GPU 推理，显存自动调度）…"
            } else if low_vram(&h) {
                "正在启动本地 ComfyUI（低显存兼容：动态卸载、释放缓存；H3 使用 CPU 文本编码和分块处理）…"
            } else { "正在启动本地 ComfyUI…" }.into()],
            last_output: Some(Instant::now()),
            upscale_progress: None,
            see_through_progress: None,
        };
    }
    if let Some(s) = stdout {
        read_log(s, state.runtime.clone(), session.clone());
    }
    if let Some(s) = stderr {
        read_log(s, state.runtime.clone(), session.clone());
    }
    let startup = async {
        let started = Instant::now();
        loop {
            let timed_out = {
                let mut r = state.runtime.lock().map_err(|e| e.to_string())?;
                if r.session != session {
                    return Err("本地启动已取消".into());
                }
                if let Some(child) = r.child.as_mut() {
                    if let Some(exit) = child.try_wait().map_err(|e| e.to_string())? {
                        r.child = None;
                        return Err(format!("本地服务启动失败（{exit}），请查看运行日志"));
                    }
                }
                started.elapsed() > Duration::from_secs(1800)
                    || r.last_output
                        .is_some_and(|t| t.elapsed() > Duration::from_secs(300))
            };
            if timed_out
                || state.stop_requested.load(Ordering::SeqCst)
                || cancelled.is_some_and(|c| c.load(Ordering::SeqCst))
            {
                return Err(if timed_out {
                    "本地服务启动超时，请查看日志"
                } else {
                    "已取消本地生成"
                }
                .into());
            }
            if json_request(port, "/system_stats", None).await.is_ok() {
                let info = json_request(port, "/object_info", None).await?;
                let required = if see_through { see_through::graph(&["input.png".into()], &see_through::Options::default(), 42, "check")? }
                    else if upscale { image_upscale::graph(&["input.png".into()], Some(&image_upscale::Options { engine: "faithful".into(), ..Default::default() }), None)? }
                    else if wash { image_wash::graph(&["input.png".into()], None, None)? }
                    else if moss { json!({"model": node("MOSSImageUNETLoader", json!({})), "clip": node("MOSSImageCLIPLoader", json!({}))}) }
                    else { build_flux_graph("", &[], "1:1", "1K", 1)? };
                let missing: Vec<_> = required
                    .as_object()
                    .unwrap()
                    .values()
                    .filter_map(|node| node["class_type"].as_str())
                    .filter(|name| info.get(*name).is_none())
                    .collect();
                if !missing.is_empty() {
                    return Err(format!("缺少工作流节点：{}", missing.join("、")));
                }
                let mut r = state.runtime.lock().map_err(|e| e.to_string())?;
                if r.session != session {
                    return Err("本地启动已取消".into());
                }
                r.ready = true;
                return Ok(port);
            }
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    }.await;
    if startup.is_err() {
        // Includes failed /object_info reads after Python has already started.
        if let Err(error) = terminate(&state.runtime).await {
            if let Ok(mut r) = state.runtime.lock() { r.logs.push(format!("本地启动失败后的清理失败：{error}")); }
        }
    }
    startup
}

fn runtime_active(runtime: &Arc<Mutex<Runtime>>) -> Result<bool, String> {
    let mut r = runtime.lock().map_err(|e| e.to_string())?;
    if r.child
        .as_mut()
        .is_some_and(|c| c.try_wait().ok().flatten().is_some())
    {
        r.child = None;
        r.ready = false;
    }
    Ok(r.child.is_some())
}

fn read_log<T: tokio::io::AsyncRead + Unpin + Send + 'static>(
    stream: T,
    runtime: Arc<Mutex<Runtime>>,
    session: String,
) {
    tauri::async_runtime::spawn(async move {
        use tokio::io::AsyncReadExt;
        let mut stream = stream;
        let mut buffer = [0u8; 4096];
        let mut pending = Vec::new();
        let tiles = regex::Regex::new(r"USDU:.*\|\s*(\d+)/(\d+)").unwrap();
        while let Ok(count) = stream.read(&mut buffer).await {
            if count == 0 { break; }
            for byte in &buffer[..count] {
                if ![b'\n', b'\r'].contains(byte) { if pending.len() < 8192 { pending.push(*byte); } continue; }
                if pending.is_empty() { continue; }
                let line = String::from_utf8_lossy(&pending).into_owned(); pending.clear();
            if let Ok(mut r) = runtime.lock() {
                if r.session != session {
                    break;
                }
                r.last_output = Some(Instant::now());
                if let Some(data) = line.strip_prefix("ATELIER_SEETHROUGH=").and_then(|s| serde_json::from_str::<Value>(s).ok()) {
                    if let (Some(value), Some(message)) = (data["progress"].as_u64(), data["message"].as_str()) {
                        r.see_through_progress = Some((value.min(94) as u8, message.chars().take(200).collect()));
                    }
                }
                let previous_progress = r.upscale_progress.clone();
                if let Some(data) = line.strip_prefix("ATELIER_UPSCALE=").and_then(|s| serde_json::from_str::<Value>(s).ok()) {
                    let value = data["value"].as_u64().unwrap_or(0); let total = data["total"].as_u64().unwrap_or(1).max(1);
                    let (start, span, label) = if data["stage"] == "restore" { (90, 4, "轮廓对齐与细节处理") } else { (20, 15, "GPU 超分") };
                    r.upscale_progress = Some((start + (span * value.min(total) / total) as u8, format!("{label} · {value}/{total}")));
                } else if let Some(c) = tiles.captures(&line) {
                    if let (Ok(value), Ok(total)) = (c[1].parse::<u64>(), c[2].parse::<u64>()) { if total > 0 { r.upscale_progress = Some((40 + (48 * value.min(total) / total) as u8, format!("GPU 分块重绘 · {value}/{total}"))); } }
                } else if line.contains("Requested to load Qwen") || line.contains("Requested to load Flux") {
                    r.upscale_progress = Some((36, "GPU 加载模型与文字编码，8GB 显存会自动分配".into()));
                }
                if r.upscale_progress.as_ref().map(|p| p.0) < previous_progress.as_ref().map(|p| p.0) { r.upscale_progress = previous_progress; }
                r.logs.push(line.chars().take(2000).collect());
                if r.logs.len() > 100 {
                    r.logs.remove(0);
                }
            }
            }
        }
    });
}

#[tauri::command]
pub async fn local_models_start(
    app: tauri::AppHandle,
    state: tauri::State<'_, LocalModelsState>,
    provider_id: String,
) -> Result<(), String> {
    if !state.jobs.lock().map_err(|e| e.to_string())?.is_empty() {
        return Err("本地任务正在运行，请稍后再启动或切换服务".into());
    }
    start(&state, configured_package(&app, &provider_id)?, None, "flux")
        .await
        .map(|_| ())
}

#[tauri::command]
pub async fn local_models_stop(state: tauri::State<'_, LocalModelsState>) -> Result<(), String> {
    state.stop_requested.store(true, Ordering::SeqCst);
    for job in state.jobs.lock().map_err(|e| e.to_string())?.values() {
        job.cancelled.store(true, Ordering::SeqCst);
    }
    let _guard = state.lifecycle.lock().await;
    terminate(&state.runtime).await
}

fn node(kind: &str, inputs: Value) -> Value {
    json!({ "class_type": kind, "inputs": inputs })
}

pub fn build_flux_graph(
    prompt: &str,
    images: &[String],
    ratio: &str,
    resolution: &str,
    seed: u64,
) -> Result<Value, String> {
    if images.len() > 2 {
        return Err("本地 Flux 最多支持 2 张参考图".into());
    }
    if !["1K", "2K"].contains(&resolution) {
        return Err("本地 Flux 仅支持 1K / 2K".into());
    }
    let long: u64 = if resolution == "2K" { 2048 } else { 1024 };
    let (rw, rh) = match ratio {
        "1:1" | "Auto" => (1, 1),
        "4:3" => (4, 3),
        "3:4" => (3, 4),
        "16:9" => (16, 9),
        "9:16" => (9, 16),
        _ => return Err("本地 Flux 不支持此比例".into()),
    };
    let width = (long * rw / rw.max(rh) / 8) * 8;
    let height = (long * rh / rw.max(rh) / 8) * 8;
    let mut graph = json!({
        "model": node("UnetLoaderGGUF", json!({"unet_name": "flux-2-klein-9b-Q4_K_M.gguf"})),
        "clip": node("CLIPLoader", json!({"clip_name": "qwen_3_8b_fp8mixed.safetensors", "type": "flux2", "device": "default"})),
        "vae": node("VAELoader", json!({"vae_name": "flux2-vae.safetensors"})),
        "positive": node("CLIPTextEncode", json!({"text": prompt, "clip": ["clip", 0]})),
        "negative": node("CLIPTextEncode", json!({"text": "", "clip": ["clip", 0]})),
        "latent": node("EmptyFlux2LatentImage", json!({"width": width, "height": height, "batch_size": 1})),
        "schedule": node("Flux2Scheduler", json!({"width": width, "height": height, "steps": if images.is_empty() {20} else {4}})),
        "noise": node("RandomNoise", json!({"noise_seed": seed})),
        "guider": node("CFGGuider", json!({"cfg": if images.is_empty() {5.0} else {1.0}, "model": ["model", 0], "positive": ["positive", 0], "negative": ["negative", 0]})),
        "sampler": node("KSamplerSelect", json!({"sampler_name": "euler"})),
        "sample": node("SamplerCustomAdvanced", json!({"noise": ["noise", 0], "guider": ["guider", 0], "sampler": ["sampler", 0], "sigmas": ["schedule", 0], "latent_image": ["latent", 0]})),
        "decode": node("VAEDecode", json!({"samples": ["sample", 0], "vae": ["vae", 0]})),
        "save": node("SaveImage", json!({"images": ["decode", 0], "filename_prefix": "canvas-local"}))
    });
    for (i, image) in images.iter().enumerate() {
        let load = format!("load{i}");
        let resize = format!("resize{i}");
        let encode = format!("encode{i}");
        graph[&load] = node("LoadImage", json!({"image": image}));
        graph[&resize] = node(
            "JWImageResizeByLongerSide",
            json!({"image": [load, 0], "size": long, "interpolation_mode": "bilinear"}),
        );
        graph[&encode] = node(
            "VAEEncode",
            json!({"pixels": [resize, 0], "vae": ["vae", 0]}),
        );
        for kind in ["positive", "negative"] {
            let id = format!("{kind}{i}");
            let previous = graph["guider"]["inputs"][kind].clone();
            graph[&id] = node(
                "ReferenceLatent",
                json!({"conditioning": previous, "latent": [encode, 0]}),
            );
            graph["guider"]["inputs"][kind] = json!([id, 0]);
        }
    }
    // Explicit canvas ratios determine the output even when references have another shape.
    if !images.is_empty() && ratio == "Auto" {
        graph["size"] = node("GetImageSize", json!({"image": ["resize0", 0]}));
        for id in ["latent", "schedule"] {
            graph[id]["inputs"]["width"] = json!(["size", 0]);
            graph[id]["inputs"]["height"] = json!(["size", 1]);
        }
    }
    Ok(graph)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateRequest {
    provider_id: String,
    request_id: String,
    prompt: String,
    images: Vec<String>,
    ratio: String,
    resolution: String,
    seed: Option<u64>,
    #[serde(default)]
    model: String,
    #[serde(default)]
    mode: String,
    duration: Option<u32>,
    generation_mode: Option<String>,
    #[serde(default)]
    face_optimization_enabled: bool,
    generate_audio: Option<bool>,
    mask: Option<String>,
    image_enhancement: Option<image_wash::Options>,
    image_upscale: Option<image_upscale::Options>,
    see_through: Option<see_through::Options>,
}

fn generation_seed(request: &GenerateRequest) -> u64 {
    request.seed.unwrap_or_else(|| if request.model == "see-through" { 42 }
        else { (uuid::Uuid::new_v4().as_u128() as u64) % 9_007_199_254_740_991 })
}

fn build_request_graph(
    request: &GenerateRequest,
    images: &[String],
    mask: Option<&str>,
    seed: u64,
) -> Result<Value, String> {
    if request.model == "see-through" {
        if mask.is_some() { return Err("角色分层不接受编辑蒙版".into()); }
        return see_through::graph(images, request.see_through.as_ref().ok_or("缺少角色分层参数")?, seed, "canvas_see_through");
    }
    if request.model == "image-upscale" {
        return image_upscale::graph(images, request.image_upscale.as_ref(), mask);
    }
    if request.model == "image-wash" {
        return image_wash::graph(images, request.image_enhancement.as_ref(), mask);
    }
    if request.model == "h3" {
        if mask.is_some() {
            return Err("H3 视频不接受图片编辑蒙版".into());
        }
        return build_h3_graph(request, images, seed);
    }
    if !request.model.is_empty() && request.model != "flux" {
        return Err("未知的本地模型".into());
    }
    let mut graph = build_flux_graph(
        &request.prompt,
        images,
        &request.ratio,
        &request.resolution,
        seed,
    )?;
    let steps = match request.generation_mode.as_deref().unwrap_or("standard") {
        "fast" => if images.is_empty() { 12 } else { 2 },
        "standard" => if images.is_empty() { 20 } else { 4 },
        "high" => if images.is_empty() { 28 } else { 6 },
        _ => return Err("本地 Flux 生成模式请选择快速、标准或高质量".into()),
    };
    graph["schedule"]["inputs"]["steps"] = json!(steps);
    if request.face_optimization_enabled {
        graph["face"] = node("CanvasFaceOptimize", json!({
            "image": ["decode", 0], "enabled": true, "model": ["model", 0],
            "clip": ["clip", 0], "vae": ["vae", 0], "seed": seed
        }));
        graph["save"]["inputs"]["images"] = json!(["face", 0]);
    }
    if let Some(mask) = mask {
        if images.is_empty() {
            return Err("蒙版编辑需要一张原图".into());
        }
        let mut width = graph["latent"]["inputs"]["width"].clone();
        let mut height = graph["latent"]["inputs"]["height"].clone();
        // Align image and mask together so VAE cropping cannot shift the edited region.
        if request.ratio == "Auto" {
            for (id, dimension) in [("mask_width", 0), ("mask_height", 1)] {
                graph[id] = node(
                    "ComfyMathExpression",
                    json!({"values.a": ["size", dimension], "expression": "max(16, round(a / 16) * 16)"}),
                );
            }
            width = json!(["mask_width", 1]);
            height = json!(["mask_height", 1]);
            graph["schedule"]["inputs"]["width"] = width.clone();
            graph["schedule"]["inputs"]["height"] = height.clone();
        }
        graph["edit_pixels"] = node(
            "ImageScale",
            json!({"image": ["resize0", 0], "width": width, "height": height, "upscale_method": "lanczos", "crop": "disabled"}),
        );
        // Canvas masks use white = edit. Read RGB, not LoadImage's inverted alpha mask.
        graph["mask_load"] = node("LoadImage", json!({"image": mask}));
        graph["mask_size"] = node(
            "ImageScale",
            json!({"image": ["mask_load", 0], "width": width, "height": height, "upscale_method": "nearest-exact", "crop": "disabled"}),
        );
        graph["mask"] = node(
            "ImageToMask",
            json!({"image": ["mask_size", 0], "channel": "red"}),
        );
        graph["inpaint"] = node(
            "VAEEncodeForInpaint",
            json!({"pixels": ["edit_pixels", 0], "vae": ["vae", 0], "mask": ["mask", 0], "grow_mask_by": 6}),
        );
        graph["sample"]["inputs"]["latent_image"] = json!(["inpaint", 0]);
        graph["composite"] = node(
            "ImageCompositeMasked",
            json!({"destination": ["edit_pixels", 0], "source": graph["save"]["inputs"]["images"], "mask": ["mask", 0], "x": 0, "y": 0, "resize_source": false}),
        );
        graph["save"]["inputs"]["images"] = json!(["composite", 0]);
    }
    Ok(graph)
}

fn build_h3_graph(
    request: &GenerateRequest,
    images: &[String],
    seed: u64,
) -> Result<Value, String> {
    let frames_mode = request.mode == "frames" || images.is_empty();
    let steps = match request.generation_mode.as_deref() {
        Some("fast") => 4,
        Some("standard") => 8,
        None => if frames_mode { 8 } else { 4 }, // Preserve older clients' workflow defaults.
        _ => return Err("H3 生成模式请选择快速或标准".into()),
    };
    if !["", "frames", "reference"].contains(&request.mode.as_str()) {
        return Err("H3 视频模式无效".into());
    }
    if images.len() > if frames_mode { 2 } else { 3 } {
        return Err("H3 首尾帧最多 2 张图，参考模式最多 3 张图".into());
    }
    let duration = request.duration.unwrap_or(5);
    if !(4..=25).contains(&duration) {
        return Err("H3 时长请选择 4–25 秒".into());
    }
    let (rw, rh): (u32, u32) = match request.ratio.as_str() {
        "1:1" => (1, 1),
        "4:3" => (4, 3),
        "3:4" => (3, 4),
        "16:9" => (16, 9),
        "9:16" => (9, 16),
        "3:2" => (3, 2),
        "2:3" => (2, 3),
        "21:9" => (21, 9),
        _ => return Err("H3 不支持此比例".into()),
    };
    let short = match request.resolution.to_uppercase().as_str() {
        "480P" => 480,
        "720P" => 720,
        "1080P" => 1080,
        _ => return Err("H3 分辨率请选择 480P / 720P / 1080P".into()),
    };
    let width = (short * rw / rw.min(rh) / 2) * 2;
    let height = (short * rh / rw.min(rh) / 2) * 2;
    let latent_width = ((width + 16) / 32) * 32;
    let latent_height = ((height + 16) / 32) * 32;
    let frames = duration * 24 + (5 + 17 - (duration * 24) % 17) % 17;
    let mut graph = json!({
        "model": node("UNETLoader", json!({"unet_name": if frames_mode {H3_FILES[1].trim_start_matches("diffusion_models/")} else {H3_FILES[0].trim_start_matches("diffusion_models/")}, "weight_dtype": "default"})),
        "lora": node("LoraLoaderModelOnly", json!({"model": ["model", 0], "lora_name": if frames_mode {H3_FILES[6].trim_start_matches("loras/")} else {H3_FILES[5].trim_start_matches("loras/")}, "strength_model": 1.0})),
        "clip": node("CLIPLoader", json!({"clip_name": "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", "type": "minimax", "device": "default"})),
        "vae": node("VAELoader", json!({"vae_name": "minimax_h3_video_vae_fp16.safetensors"})),
        "audio_vae": node("VAELoader", json!({"vae_name": "minimax_h3_audio_vae_fp32.safetensors"})),
        "condition": node(if frames_mode {"MiniMaxH3ImageToVideo"} else {"MiniMaxH3ReferenceToVideo"}, json!({"clip": ["clip", 0], "vae": ["vae", 0], "prompt": request.prompt, "width": latent_width, "height": latent_height, "length": frames})),
        "schedule": node("BasicScheduler", json!({"model": ["lora", 0], "scheduler": "simple", "steps": steps, "denoise": 1.0})),
        "noise": node("RandomNoise", json!({"noise_seed": seed})),
        "guider": node("BasicGuider", json!({"model": ["lora", 0], "conditioning": ["condition", 0]})),
        "sampler": node("KSamplerSelect", json!({"sampler_name": if frames_mode {"er_sde"} else {"euler"}})),
        "sample": node("SamplerCustomAdvanced", json!({"noise": ["noise", 0], "guider": ["guider", 0], "sampler": ["sampler", 0], "sigmas": ["schedule", 0], "latent_image": ["condition", 1]})),
        "decode": node("VAEDecode", json!({"samples": ["sample", 0], "vae": ["vae", 0]})),
        "output_size": node("ImageScale", json!({"image": ["decode", 0], "width": width, "height": height, "upscale_method": "lanczos", "crop": "center"})),
        "audio": node("VAEDecodeAudio", json!({"samples": ["sample", 0], "vae": ["audio_vae", 0]})),
        "video": node("CreateVideo", json!({"images": ["output_size", 0], "audio": ["audio", 0], "fps": 24, "bit_depth": 8})),
        "save": node("SaveVideo", json!({"video": ["video", 0], "filename_prefix": "canvas-local", "format": "mp4", "codec": "h264"}))
    });
    if request.generate_audio == Some(false) {
        graph["video"]["inputs"].as_object_mut().unwrap().remove("audio");
        graph.as_object_mut().unwrap().remove("audio");
    }
    if frames_mode {
        graph["sigmas"] = node(
            "ExtendIntermediateSigmas",
            json!({"sigmas": ["schedule", 0], "steps": 1, "start_at_sigma": 0.75, "end_at_sigma": 0.7, "spacing": "cosine"}),
        );
        graph["sample"]["inputs"]["sigmas"] = json!(["sigmas", 0]);
    } else {
        graph["shift"] = node(
            "MiniMaxH3SigmaShift",
            json!({"model": ["lora", 0], "shift_video": 12.0, "shift_audio": 3.0}),
        );
        graph["schedule"]["inputs"]["model"] = json!(["shift", 0]);
        graph["guider"]["inputs"]["model"] = json!(["shift", 0]);
        graph["condition"]["inputs"]["audio_vae"] = json!(["audio_vae", 0]);
        graph["condition"]["inputs"]["ref_image_size"] = json!("match");
    }
    for (i, image) in images.iter().enumerate() {
        let id = format!("load{i}");
        graph[&id] = node("LoadImage", json!({"image": image}));
        if frames_mode {
            let resize = format!("resize{i}");
            graph[&resize] = node(
                "ImageScale",
                json!({"image": [id, 0], "width": latent_width, "height": latent_height, "upscale_method": "lanczos", "crop": "center"}),
            );
            graph["condition"]["inputs"][if i == 0 { "first_frame" } else { "last_frame" }] =
                json!([resize, 0]);
        } else {
            graph["condition"]["inputs"][format!("ref_images.ref_image_{i}")] = json!([id, 0]);
        }
    }
    Ok(graph)
}

fn apply_h3_low_vram(graph: &mut Value) {
    graph["memory"] = node("MiniMaxH3LowVRAM", json!({
        "model": ["model", 0], "enabled": true, "memory_profile": "minimum_vram",
        "custom_chunk_tokens": 2048, "block_prefetch": "disable", "verbose": true
    }));
    graph["lora"]["inputs"]["model"] = json!(["memory", 0]);
    graph["clip"]["inputs"]["device"] = json!("cpu");
    graph["decode"] = node("VAEDecodeTiled", json!({
        "samples": ["sample", 0], "vae": ["vae", 0], "tile_size": 256,
        "overlap": 64, "temporal_size": 16, "temporal_overlap": 4
    }));
}

fn emit_progress(app: &tauri::AppHandle, id: &str, progress: u8, message: &str) {
    let _ = app.emit(
        "local-model-progress",
        json!({"requestId": id, "progress": progress, "message": message}),
    );
}

fn output_path(root: &Path, filename: &str, subfolder: &str) -> Result<PathBuf, String> {
    let directory =
        std::fs::canonicalize(root.join("ComfyUI/output")).map_err(|e| e.to_string())?;
    let result = std::fs::canonicalize(directory.join(subfolder).join(filename))
        .map_err(|e| e.to_string())?;
    if !result.starts_with(&directory) || !result.is_file() {
        return Err("本地输出路径越界".into());
    }
    Ok(result)
}

async fn generate(
    app: &tauri::AppHandle,
    state: &LocalModelsState,
    request: &GenerateRequest,
    cancelled: Arc<AtomicBool>,
    prompt_id: &str,
) -> Result<Value, String> {
    emit_progress(app, &request.request_id, 5, "等待本地 GPU");
    let _slot = loop {
        tokio::select! {
            slot = state.generation.lock() => break slot,
            _ = tokio::time::sleep(Duration::from_millis(200)) => {
                if cancelled.load(Ordering::SeqCst) { return Err("已取消本地生成".into()); }
            }
        }
    };
    if cancelled.load(Ordering::SeqCst) {
        return Err("已取消本地生成".into());
    }
    emit_progress(app, &request.request_id, 10, "正在检查或启动本地服务");
    let config = configured_package(app, &request.provider_id)?;
    let root = PathBuf::from(&config.root);
    if ["qwen-image-2.1", "qwen-image-2.1-turbo"].contains(&request.model.as_str()) {
        if config.backend == ComputeBackend::Rocm { return Err("当前下载的 Qwen 推理组件为 NVIDIA CUDA 版，请使用 CUDA 环境".into()); }
        return image_models::run_qwen(app, state, &root, request, cancelled, prompt_id).await;
    }
    if request.model == "image-upscale" && config.backend == ComputeBackend::Vulkan {
        let bytes = image_upscale_gpu::run(state, &root, request, cancelled, prompt_id, |value, message| emit_progress(app, &request.request_id, value, message)).await?;
        return Ok(json!({"data": [{"url": format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))}]}));
    }
    let h = compute::runtime(state, &config, false).await?.hardware;
    if request.model == "see-through" { see_through::validate(request, &h)?; }
    let mut h3_low_vram = false;
    if request.model == "image-upscale" {
        let options = request.image_upscale.as_ref().ok_or("缺少放大参数")?;
        options.validate()?;
        let missing = image_upscale::selected_missing_files(&config, options);
        if !missing.is_empty() { return Err(format!("创意放大组件不完整：{}", missing.join("、"))); }
    }
    if request.model == "h3" {
        check_h3_hardware(&h)?;
        h3_low_vram = low_vram(&h);
        let missing = h3_missing_files(&root, h3_low_vram);
        if !missing.is_empty() {
            return Err(format!(
                "H3 模型包缺少文件：{}",
                missing.join("、")
            ));
        }
    }
    if request.model == "image-wash" {
        image_wash::check_hardware(&h)?;
        let (_, missing) = package_check_for(&config, true);
        if !missing.is_empty() { return Err(format!("图片增强组件不完整：{}", missing.join("、"))); }
    }
    if (request.model.is_empty() || request.model == "flux") && request.face_optimization_enabled {
        let required = [
            "ComfyUI/custom_nodes/canvas_face_restore/__init__.py",
            "ComfyUI/custom_nodes/canvas_face_restore/face_optimize.py",
            "ComfyUI/models/face_restore/detection_Resnet50_Final.pth",
            "ComfyUI/models/face_restore/parsing_parsenet.pth",
        ];
        let missing: Vec<_> = required.iter().filter(|file| !root.join(file).is_file()).copied().collect();
        if !missing.is_empty() {
            return Err(format!("人脸优化组件不完整：{}。请补齐组件或关闭人脸优化。", missing.join("、")));
        }
    }
    let port = start(state, config, Some(&cancelled), &request.model).await?;
    let session = state.runtime.lock().map_err(|e| e.to_string())?.session.clone();
    if let Some(job) = state
        .jobs
        .lock()
        .map_err(|e| e.to_string())?
        .get_mut(&request.request_id)
    {
        job.port = Some(port);
    }
    let input = root.join("ComfyUI/input/canvas-local");
    let mut created = Vec::new();
    let mut images = Vec::new();
    let mut submitted = false;
    let run = async {
        if cancelled.load(Ordering::SeqCst) { return Err("已取消本地生成".into()); }
        tokio::fs::create_dir_all(&input).await.map_err(|e| e.to_string())?;
        for (i, image) in request.images.iter().chain(request.mask.iter()).enumerate() {
            let (header, data) = image.split_once(',').ok_or("参考图必须为图片 Data URL")?;
            let extension = match header { "data:image/png;base64" => "png", "data:image/jpeg;base64" => "jpg", "data:image/webp;base64" => "webp", _ => return Err("参考图仅支持 PNG、JPEG 或 WebP".into()) };
            if data.len() > 48 * 1024 * 1024 { return Err("单张参考图不能超过 36MiB".into()); }
            let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| "参考图 Base64 无效")?;
            if request.model == "image-upscale" {
                let (w, h) = image::ImageReader::new(std::io::Cursor::new(&bytes)).with_guessed_format().map_err(|e| e.to_string())?
                    .into_dimensions().map_err(|e| format!("无法读取原图尺寸：{e}"))?;
                image_upscale::target(w, h, &request.image_upscale.as_ref().ok_or("缺少放大参数")?.scale)?;
            }
            let filename = format!("{prompt_id}-{i}.{extension}");
            let file = input.join(&filename);
            tokio::fs::write(&file, bytes).await.map_err(|e| e.to_string())?;
            created.push(file); images.push(format!("canvas-local/{filename}"));
        }
        let mask = if request.mask.is_some() { images.pop() } else { None };
        let mut graph = if request.model == "moss-image" { image_models::moss_graph(&root, request, generation_seed(request))? }
            else { build_request_graph(request, &images, mask.as_deref(), generation_seed(request))? };
        if h3_low_vram { apply_h3_low_vram(&mut graph); }
        if request.model == "h3" && h.backend == ComputeBackend::Rocm {
            // The bundled NVFP4 text encoder uses ComfyUI's CPU dequantization path.
            graph["clip"]["inputs"]["device"] = json!("cpu");
        }
        graph["save"]["inputs"]["filename_prefix"] = json!(if request.model == "see-through" { format!("canvas_st_{prompt_id}") } else { format!("canvas-local/{prompt_id}") });
        let info = json_request(port, "/object_info", None).await?;
        for node in graph.as_object().unwrap().values() {
            let class = node["class_type"].as_str().unwrap_or("");
            if info.get(class).is_none() { return Err(format!("工作流节点未加载：{class}，请查看启动日志")); }
        }
        if cancelled.load(Ordering::SeqCst) { return Err("已取消本地生成".into()); }
        emit_progress(app, &request.request_id, 20, "提交本地工作流");
        // No automatic POST retry: a lost acknowledgement must not duplicate a GPU job.
        submitted = true;
        if request.model == "image-upscale" { state.runtime.lock().map_err(|e| e.to_string())?.upscale_progress = None; }
        if request.model == "see-through" { state.runtime.lock().map_err(|e| e.to_string())?.see_through_progress = None; }
        json_request(port, "/prompt", Some(json!({"prompt": graph, "prompt_id": prompt_id, "client_id": "canvas-local", "extra_data": {"canvas_request_id": request.request_id}}))).await?;
        let started = Instant::now(); let mut failures = 0;
        loop {
            if cancelled.load(Ordering::SeqCst) {
                return Err("已取消本地生成".into());
            }
            if started.elapsed() > Duration::from_secs(3600) { return Err("本地生成等待超时，请检查运行日志和显存".into()); }
            let history = match json_request(port, &format!("/history/{prompt_id}"), None).await {
                Ok(h) => { failures = 0; h },
                Err(error) => { failures += 1; if failures >= if request.model == "h3" { 30 } else { 6 } { return Err(error); } tokio::time::sleep(Duration::from_secs(2)).await; continue; }
            };
            let record = &history[prompt_id];
            if record["status"]["status_str"] == "error" {
                let details = workflow_error_message(&record["status"]["messages"]);
                if request.model == "h3" && (details.to_lowercase().contains("out of memory") || details.contains("OutOfMemoryError")) {
                    return Err("H3 显存或内存不足。请选择 480P、4–5 秒并减少参考图；关闭其他占用显存的模型，Qwen 可切换 CPU 并行。低显存模式会降低占用，但不能保证所有配置都能完成生成。".into());
                }
                return Err(format!("本地工作流执行失败：{details}"));
            }
            if record["status"]["completed"] == true {
                emit_progress(app, &request.request_id, 95, "读取本地结果");
                if request.model == "see-through" {
                    let root = root.clone(); let prefix = format!("canvas_st_{prompt_id}");
                    return tokio::task::spawn_blocking(move || see_through::read_result(&root, &prefix)).await.map_err(|e| e.to_string())?;
                }
                let outputs = record["outputs"]["save"]["images"].as_array().ok_or("工作流完成但没有媒体结果")?;
                let mut results = vec![];
                for image in outputs {
                    if image["type"] != "output" { continue; }
                    let p = output_path(&root, image["filename"].as_str().ok_or("结果缺少文件名")?, image["subfolder"].as_str().unwrap_or(""))?;
                    if std::fs::metadata(&p).map_err(|e| e.to_string())?.len() > 100 * 1024 * 1024 { return Err("输出媒体超过 100MiB".into()); }
                    let mime = match p.extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase().as_str() { "png" => "image/png", "jpg" | "jpeg" => "image/jpeg", "webp" => "image/webp", "mp4" if request.model == "h3" => "video/mp4", _ => return Err("未知的输出媒体格式".into()) };
                    let data = tokio::fs::read(p).await.map_err(|e| e.to_string())?;
                    results.push(json!({"url": format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(data))}));
                }
                if results.is_empty() { return Err("本地工作流没有输出媒体".into()); }
                return Ok(json!({"data": results}));
            }
            if request.model == "image-upscale" {
                let progress = state.runtime.lock().map_err(|e| e.to_string())?.upscale_progress.clone();
                if let Some((value, message)) = progress { emit_progress(app, &request.request_id, value, &message); }
            } else if request.model == "see-through" {
                let progress = state.runtime.lock().map_err(|e| e.to_string())?.see_through_progress.clone();
                let (value, message) = progress.unwrap_or((25, "正在加载角色分层模型".into()));
                emit_progress(app, &request.request_id, value, &message);
            } else { emit_progress(app, &request.request_id, 35, "工作流执行中，首次加载权重可能较久"); }
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
    }.await;
    // Do not hand the GPU to the next task while a cancelled/uncertain task is still running.
    if run.is_err() && submitted {
        let _ = cancel_and_wait(port, prompt_id).await;
    }
    if run.is_ok() { emit_progress(app, &request.request_id, 98, "生成完成，正在释放本地内存和显存"); }
    // Keep the generation slot until cleanup finishes; queued jobs then start a fresh runtime.
    let run = finish_generation(state, port, &session, run).await;
    for p in created {
        let _ = tokio::fs::remove_file(p).await;
    }
    run
}

async fn finish_generation(
    state: &LocalModelsState,
    port: u16,
    session: &str,
    result: Result<Value, String>,
) -> Result<Value, String> {
    let _lifecycle = state.lifecycle.lock().await;
    let owned = state.runtime.lock().map(|r|
        !session.is_empty() && r.port == port && r.session == session
    ).unwrap_or(false);
    if owned {
        // Exiting also frees custom-node caches that ComfyUI's /free may not own.
        let cleanup = terminate(&state.runtime).await;
        if let Ok(mut r) = state.runtime.lock() {
            r.upscale_progress = None;
            r.see_through_progress = None;
            r.logs.push(match cleanup {
                Ok(()) => "本地任务结束：已退出推理服务，释放内存和显存；下次生成将自动重新加载。".into(),
                Err(error) => format!("本地自动清理失败，请停止服务释放资源：{error}"),
            });
            if r.logs.len() > 100 { r.logs.remove(0); }
        }
    }
    // Cleanup must never discard a completed result or replace the original generation error.
    result
}

async fn cancel_and_wait(port: u16, id: &str) -> Result<(), String> {
    let c = client()?;
    c.post(format!("http://127.0.0.1:{port}/queue"))
        .json(&json!({"delete": [id]}))
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?;
    c.post(format!("http://127.0.0.1:{port}/interrupt"))
        .json(&json!({"prompt_id": id}))
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?;
    for _ in 0..30 {
        let queue = json_request(port, "/queue", None).await?;
        let still_present = ["queue_running", "queue_pending"].iter().any(|key| {
            queue[*key]
                .as_array()
                .is_some_and(|items| items.iter().any(|item| item[1].as_str() == Some(id)))
        });
        if !still_present {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
    Err("本地任务未及时退出".into())
}

#[tauri::command]
pub async fn local_models_generate(
    app: tauri::AppHandle,
    state: tauri::State<'_, LocalModelsState>,
    request: GenerateRequest,
) -> Result<Value, String> {
    if request.request_id.is_empty()
        || request.request_id.len() > 160
        || request.prompt.len() > 100_000
    {
        return Err("本地生成参数无效".into());
    }
    if image_models::IDS.contains(&request.model.as_str()) { image_models::validate(&request)?; } else { build_request_graph(
        &request,
        &request.images,
        request.mask.as_deref(),
        request.seed.unwrap_or(0),
    )?; }
    let cancelled = Arc::new(AtomicBool::new(false));
    let prompt_id = uuid::Uuid::new_v4().to_string();
    {
        let mut jobs = state.jobs.lock().map_err(|e| e.to_string())?;
        if jobs.contains_key(&request.request_id) {
            return Err("此本地任务已提交，请勿重复生成".into());
        }
        jobs.insert(
            request.request_id.clone(),
            Job {
                cancelled: cancelled.clone(),
                prompt_id: prompt_id.clone(),
                port: None,
            },
        );
    }
    let result = generate(&app, &state, &request, cancelled, &prompt_id).await;
    state
        .jobs
        .lock()
        .map_err(|e| e.to_string())?
        .remove(&request.request_id);
    result
}

#[tauri::command]
pub async fn local_models_cancel(
    state: tauri::State<'_, LocalModelsState>,
    request_id: String,
) -> Result<(), String> {
    let target = {
        let jobs = state.jobs.lock().map_err(|e| e.to_string())?;
        jobs.get(&request_id).map(|j| {
            j.cancelled.store(true, Ordering::SeqCst);
            (j.port, j.prompt_id.clone())
        })
    };
    if let Some((Some(port), id)) = target {
        let _ = client()?
            .post(format!("http://127.0.0.1:{port}/queue"))
            .json(&json!({"delete": [&id]}))
            .send()
            .await;
        let _ = client()?
            .post(format!("http://127.0.0.1:{port}/interrupt"))
            .json(&json!({"prompt_id": id}))
            .send()
            .await;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn workflow_errors_show_the_cause_instead_of_tensor_inputs() {
        let messages = json!([
            ["execution_start", {"prompt_id": "test"}],
            ["execution_error", {"node_type": "EarlierNode", "exception_message": "Earlier error"}],
            ["execution_error", {"current_inputs": {"generated": "tensor".repeat(2000)},
                "node_type": "AtelierDetailRestore", "exception_type": "ValueError", "exception_message": "Reference and redraw dimensions must match\n"}],
            ["execution_interrupted", {"prompt_id": "test"}]
        ]);
        assert_eq!(workflow_error_message(&messages), "AtelierDetailRestore · ValueError：Reference and redraw dimensions must match");
        let oom = json!([["execution_error", {"exception_type": "torch.OutOfMemoryError", "exception_message": "CUDA out of memory"}]]);
        assert!(workflow_error_message(&oom).contains("out of memory"));
        assert_eq!(workflow_error_message(&json!([])), "[]");
    }

    #[test]
    fn see_through_defaults_to_reference_seed_and_preserves_explicit_seeds() {
        let mut request: GenerateRequest = serde_json::from_value(json!({"providerId":"local", "requestId":"test", "prompt":"", "images":[], "ratio":"1:1", "resolution":"1K", "model":"see-through"})).unwrap();
        assert_eq!(generation_seed(&request), 42);
        request.seed = Some(123);
        assert_eq!(generation_seed(&request), 123);
        request.seed = Some(0); request.model = "flux".into();
        assert_eq!(generation_seed(&request), 0);
    }
    #[tokio::test]
    async fn see_through_progress_uses_steps_and_ignores_invalid_logs() {
        let runtime = Arc::new(Mutex::new(Runtime::default()));
        read_log(b"ATELIER_SEETHROUGH={\"progress\":42,\"message\":\"body 11/30\"}\nATELIER_SEETHROUGH=invalid\n".as_slice(), runtime.clone(), String::new());
        tokio::time::timeout(Duration::from_secs(2), async {
            while runtime.lock().unwrap().logs.len() < 2 { tokio::time::sleep(Duration::from_millis(5)).await; }
        }).await.unwrap();
        assert_eq!(runtime.lock().unwrap().see_through_progress, Some((42, "body 11/30".into())));
    }

    #[tokio::test]
    async fn upscale_progress_keeps_the_latest_stage_when_logs_arrive_late() {
        let runtime = Arc::new(Mutex::new(Runtime::default()));
        read_log(b"USDU: 50%|x| 3/6\rATELIER_UPSCALE={\"stage\":\"restore\",\"value\":10,\"total\":10}\nUSDU: 100%|x| 6/6\r".as_slice(), runtime.clone(), String::new());
        tokio::time::timeout(Duration::from_secs(2), async {
            while runtime.lock().unwrap().logs.len() < 3 { tokio::time::sleep(Duration::from_millis(5)).await; }
        }).await.unwrap();
        assert_eq!(runtime.lock().unwrap().upscale_progress, Some((94, "轮廓对齐与细节处理 · 10/10".into())));
    }

    #[test]
    fn workflow_routes_and_validates_reference_inputs() {
        let text = build_flux_graph("test", &[], "16:9", "1K", 42).unwrap();
        assert_eq!(text["latent"]["inputs"]["height"], 576);
        assert_eq!(text["schedule"]["inputs"]["steps"], 20);
        let edit =
            build_flux_graph("edit", &["a.png".into(), "b.png".into()], "1:1", "1K", 9).unwrap();
        assert_eq!(
            edit["guider"]["inputs"]["positive"],
            json!(["positive1", 0])
        );
        assert_eq!(
            edit["positive1"]["inputs"]["conditioning"],
            json!(["positive0", 0])
        );
        assert_eq!(edit["schedule"]["inputs"]["steps"], 4);
        assert!(build_flux_graph("", &vec!["x".into(); 3], "1:1", "1K", 0).is_err());
        assert!(build_flux_graph("", &[], "1:1", "4K", 0).is_err());
    }

    #[test]
    fn rejects_output_path_escape() {
        let root = std::env::temp_dir().join(format!("canvas-local-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(root.join("ComfyUI/output")).unwrap();
        std::fs::write(root.join("private.png"), b"test").unwrap();
        assert!(output_path(&root, "private.png", "../..").is_err());
        std::fs::write(root.join("ComfyUI/output/result.png"), b"test").unwrap();
        assert!(output_path(&root, "result.png", "").is_ok());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn canvas_ratios_masks_and_h3_duration_bindings() {
        for (ratio, width, height) in [
            ("1:1", 1024, 1024),
            ("4:3", 1024, 768),
            ("3:4", 768, 1024),
            ("16:9", 1024, 576),
            ("9:16", 576, 1024),
        ] {
            for count in 0..=2 {
                let graph =
                    build_flux_graph("edit", &vec!["input.png".into(); count], ratio, "1K", 42)
                        .unwrap();
                assert_eq!(graph["latent"]["inputs"]["width"], width);
                assert_eq!(graph["latent"]["inputs"]["height"], height);
            }
        }
        let mut request: GenerateRequest = serde_json::from_value(json!({"providerId":"p", "requestId":"r", "model":"flux", "prompt":"edit", "images":["input.png"], "ratio":"Auto", "resolution":"1K", "mask":"mask.png"})).unwrap();
        let graph =
            build_request_graph(&request, &request.images, request.mask.as_deref(), 1).unwrap();
        assert_eq!(
            graph["sample"]["inputs"]["latent_image"],
            json!(["inpaint", 0])
        );
        assert_eq!(graph["composite"]["inputs"]["mask"], json!(["mask", 0]));
        assert_eq!(graph["mask"]["inputs"]["channel"], "red");
        assert_eq!(
            graph["mask_size"]["inputs"]["width"],
            graph["edit_pixels"]["inputs"]["width"]
        );
        request.model = "h3".into();
        request.mask = None;
        request.ratio = "16:9".into();
        request.resolution = "720P".into();
        request.duration = Some(5);
        request.mode = "frames".into();
        let graph = build_request_graph(
            &request,
            &vec!["first.png".into(), "last.png".into()],
            None,
            1,
        )
        .unwrap();
        assert_eq!(graph["condition"]["inputs"]["length"], 124);
        assert_eq!(graph["output_size"]["inputs"]["width"], 1280);
        assert_eq!(graph["output_size"]["inputs"]["height"], 720);
        assert_eq!(
            graph["condition"]["inputs"]["last_frame"],
            json!(["resize1", 0])
        );
        assert_eq!(graph["save"]["class_type"], "SaveVideo");
        request.mode = "reference".into();
        request.duration = Some(15);
        let graph = build_request_graph(&request, &vec!["ref.png".into(); 3], None, 1).unwrap();
        assert_eq!(graph["condition"]["inputs"]["length"], 362);
        assert_eq!(
            graph["condition"]["inputs"]["ref_images.ref_image_2"],
            json!(["load2", 0])
        );
        assert_eq!(graph["guider"]["inputs"]["model"], json!(["shift", 0]));
        for mode in ["frames", "reference"] {
            request.mode = mode.into();
            for duration in 4..=25 {
                request.duration = Some(duration);
                let graph = build_request_graph(&request, &request.images, None, 1).unwrap();
                let frames = graph["condition"]["inputs"]["length"].as_u64().unwrap();
                assert_eq!(frames % 17, 5);
                assert!(frames >= u64::from(duration) * 24 && frames < u64::from(duration) * 24 + 17);
                assert_eq!(graph["video"]["inputs"]["fps"], 24);
                if duration == 25 { assert_eq!(frames, 600); }
            }
            for duration in [3, 26] {
                request.duration = Some(duration);
                assert_eq!(build_request_graph(&request, &request.images, None, 1).unwrap_err(), "H3 时长请选择 4–25 秒");
            }
        }
    }

    #[test]
    fn h3_low_vram_preserves_video_settings_and_branches() {
        let mut request: GenerateRequest = serde_json::from_value(json!({
            "providerId":"p", "requestId":"r", "model":"h3", "prompt":"video",
            "images":[], "ratio":"9:16", "resolution":"480P", "duration":25, "mode":"frames"
        })).unwrap();
        for mode in ["frames", "reference"] {
            request.mode = mode.into();
            let images = vec!["ref.png".into()];
            let mut graph = build_request_graph(&request, &images, None, 1).unwrap();
            let size = graph["output_size"].clone();
            let condition = graph["condition"].clone();
            let schedule = graph["schedule"].clone();
            apply_h3_low_vram(&mut graph);
            assert_eq!(graph["output_size"], size);
            assert_eq!(graph["condition"], condition);
            assert_eq!(graph["schedule"], schedule);
            assert_eq!(graph["lora"]["inputs"]["model"], json!(["memory",0]));
            assert_eq!(graph["memory"]["inputs"]["model"], json!(["model",0]));
            assert_eq!(graph["clip"]["inputs"]["device"], "cpu");
            assert_eq!(graph["decode"]["class_type"], "VAEDecodeTiled");
            assert_eq!(graph["memory"]["inputs"]["block_prefetch"], "disable");
            assert_eq!(graph["video"]["inputs"]["audio"], json!(["audio",0]));
        }
    }

    #[test]
    fn local_generation_options_reach_workflows() {
        for (mode, text_steps, edit_steps) in [("fast", 12, 2), ("standard", 20, 4), ("high", 28, 6)] {
            for count in 0..=2 {
                let request: GenerateRequest = serde_json::from_value(json!({
                    "providerId":"p", "requestId":"r", "model":"flux", "prompt":"image",
                    "images":[], "ratio":"16:9", "resolution":"2K", "generationMode":mode,
                    "faceOptimizationEnabled":true
                })).unwrap();
                let refs = vec!["ref.png".into(); count];
                let graph = build_request_graph(&request, &refs, if count > 0 { Some("mask.png") } else { None }, 42).unwrap();
                assert_eq!(graph["schedule"]["inputs"]["steps"], if count == 0 { text_steps } else { edit_steps });
                assert_eq!(graph["face"]["class_type"], "CanvasFaceOptimize");
                assert_eq!(graph["face"]["inputs"]["seed"], 42);
                assert_eq!(graph["face"]["inputs"]["image"], json!(["decode", 0]));
                if count > 0 {
                    // Face refinement must still respect the user's edit mask.
                    assert_eq!(graph["composite"]["inputs"]["source"], json!(["face", 0]));
                    assert_eq!(graph["save"]["inputs"]["images"], json!(["composite", 0]));
                } else {
                    assert_eq!(graph["save"]["inputs"]["images"], json!(["face", 0]));
                }
            }
        }
        for mode in ["frames", "reference"] {
            for (quality, steps) in [("fast", 4), ("standard", 8)] {
                for audio in [true, false] {
                    let request: GenerateRequest = serde_json::from_value(json!({
                        "providerId":"p", "requestId":"r", "model":"h3", "prompt":"video", "images":[],
                        "ratio":"9:16", "resolution":"720P", "duration":25, "mode":mode,
                        "generationMode":quality, "generateAudio":audio
                    })).unwrap();
                    let mut graph = build_request_graph(&request, &["ref.png".into()], None, 42).unwrap();
                    apply_h3_low_vram(&mut graph);
                    assert_eq!(graph["schedule"]["inputs"]["steps"], steps);
                    assert_eq!(graph["condition"]["inputs"]["length"], 600);
                    assert_eq!(graph["video"]["inputs"].get("audio").is_some(), audio);
                    assert_eq!(graph.get("audio").is_some(), audio);
                }
            }
        }
        for model in ["flux", "h3"] {
            let request: GenerateRequest = serde_json::from_value(json!({
                "providerId":"p", "requestId":"r", "model":model, "prompt":"", "images":[],
                "ratio":"1:1", "resolution":if model == "h3" { "720P" } else { "1K" }, "generationMode":"invalid"
            })).unwrap();
            assert!(build_request_graph(&request, &[], None, 1).is_err());
        }
        let disabled: GenerateRequest = serde_json::from_value(json!({
            "providerId":"p", "requestId":"r", "model":"flux", "prompt":"", "images":[],
            "ratio":"1:1", "resolution":"1K", "faceOptimizationEnabled":false
        })).unwrap();
        let graph = build_request_graph(&disabled, &[], None, 1).unwrap();
        assert!(graph.get("face").is_none());
        assert_eq!(graph["save"]["inputs"]["images"], json!(["decode", 0]));
    }

    #[test]
    fn h3_eight_gb_uses_compatibility_without_twelve_gb_gate() {
        let mut h = Hardware { vram_mib: 8151, ram_gib: 96, driver: "576.57".into(), compute_capability: "12.0".into(), ..Default::default() };
        assert!(low_vram(&h));
        assert!(memory_args(&h, "h3").contains(&"--cache-none"));
        assert!(!memory_args(&h, "h3").contains(&"--disable-dynamic-vram"));
        assert!(memory_args(&h, "h3").contains(&"--disable-smart-memory"));
        assert_eq!(memory_args(&h, "moss-image"), &["--reserve-vram", "1", "--cache-none"]);
        if cfg!(windows) { assert!(check_h3_hardware(&h).is_ok()); }
        h.ram_gib = 16;
        assert!(check_h3_hardware(&h).is_err());
        h.vram_mib = 12200;
        assert!(!low_vram(&h));
        assert!(memory_args(&h, "h3").is_empty());
    }

    #[test]
    fn neutral_package_manifest_keeps_runtime_files_required() {
        let root = std::env::temp_dir().join(format!("canvas-package-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("canvas-local-package.json"), br#"{"version":"0.9"}"#).unwrap();
        let (version, missing) = package_check(&ComfyConfig { root: root.to_string_lossy().into_owned(), ..Default::default() });
        assert_eq!(version, "0.9");
        assert!(missing.contains(&"ComfyUI/main.py".to_string()));
        assert!(!missing.iter().any(|p| p.contains("清单")));
        assert!(h3_missing_files(&root, true).iter().any(|p| p.contains(H3_LOW_VRAM_NODE)));
        assert!(!h3_missing_files(&root, false).iter().any(|p| p.contains(H3_LOW_VRAM_NODE)));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[tokio::test]
    async fn cancellation_never_interrupts_another_prompt() {
        use axum::{
            routing::{get, post},
            Json, Router,
        };
        let bodies = Arc::new(Mutex::new(Vec::<Value>::new()));
        let delete_log = bodies.clone();
        let interrupt_log = bodies.clone();
        let app = Router::new()
            .route(
                "/queue",
                get(|| async {
                    Json(json!({"queue_running": [[0, "other-prompt"]], "queue_pending": []}))
                })
                .post(move |Json(body): Json<Value>| async move {
                    delete_log.lock().unwrap().push(body);
                    ""
                }),
            )
            .route(
                "/interrupt",
                post(move |Json(body): Json<Value>| async move {
                    interrupt_log.lock().unwrap().push(body);
                    ""
                }),
            );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        cancel_and_wait(port, "cancel-this-only").await.unwrap();
        server.abort();
        assert_eq!(
            *bodies.lock().unwrap(),
            vec![
                json!({"delete": ["cancel-this-only"]}),
                json!({"prompt_id": "cancel-this-only"})
            ]
        );
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn finished_tasks_release_their_runtime_without_losing_results_or_pending_jobs() {
        // Lightweight owned processes only: no Python, GPU, model loading or inference.
        let state = LocalModelsState::default();
        let next_cancelled = Arc::new(AtomicBool::new(false));
        state.jobs.lock().unwrap().insert("next".into(), Job {
            cancelled: next_cancelled.clone(), prompt_id: "next-prompt".into(), port: None,
        });
        let llm = command("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", "Start-Sleep -Seconds 60"]).spawn().unwrap();
        state.llm_runtime.lock().unwrap().child = Some(llm);
        for expected in [Ok(json!({"data":[{"url":"saved-result.png"}]})), Err("生成失败".into()), Err("已取消本地生成".into())] {
            let child = command("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", "Start-Sleep -Seconds 60"]).spawn().unwrap();
            *state.runtime.lock().unwrap() = Runtime { child: Some(child), port: 12345, session: "finished".into(), ready: true, model: Some("moss-image".into()), compute_key: "cached-runtime".into(), ..Default::default() };
            let slot = state.generation.lock().await;
            assert_eq!(finish_generation(&state, 12345, "finished", expected.clone()).await, expected);
            assert!(state.generation.try_lock().is_err());
            drop(slot);
            let r = state.runtime.lock().unwrap();
            assert!(r.child.is_none());
            assert!(!r.ready);
            assert_eq!(r.port, 0);
            assert!(r.model.is_none());
            assert!(r.compute_key.is_empty());
            assert!(r.logs.last().unwrap().contains("释放内存和显存"));
            assert!(!next_cancelled.load(Ordering::SeqCst));
            assert!(state.jobs.lock().unwrap().contains_key("next"));
            assert!(state.llm_runtime.lock().unwrap().child.as_mut().unwrap().try_wait().unwrap().is_none());
        }
        terminate(&state.llm_runtime).await.unwrap();
    }

    #[tokio::test]
    async fn exited_qwen_still_clears_runtime_state_and_preserves_result() {
        let state = LocalModelsState::default();
        // sd-cli exits itself before the output is read, including nonzero exits.
        for expected in [Ok(json!({"data": [{"url": "saved-qwen.png"}]})), Err("推理失败".into())] {
            *state.runtime.lock().unwrap() = Runtime { session: "qwen-job".into(), model: Some("qwen-image-2.1".into()), ..Default::default() };
            assert_eq!(finish_generation(&state, 0, "qwen-job", expected.clone()).await, expected);
            let r = state.runtime.lock().unwrap();
            assert!(r.child.is_none());
            assert!(r.session.is_empty());
            assert!(r.model.is_none());
            assert!(r.logs.last().unwrap().contains("释放内存和显存"));
        }
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn cleanup_does_not_stop_a_replacement_service_on_the_same_port() {
        let state = LocalModelsState::default();
        let child = command("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", "Start-Sleep -Seconds 60"]).spawn().unwrap();
        *state.runtime.lock().unwrap() = Runtime { child: Some(child), port: 12345, session: "new-session".into(), ready: true, ..Default::default() };
        let result = Ok(json!({"data":[]}));
        assert_eq!(finish_generation(&state, 12345, "old-session", result.clone()).await, result);
        {
            let mut r = state.runtime.lock().unwrap();
            assert!(r.ready);
            assert!(r.child.as_mut().unwrap().try_wait().unwrap().is_none());
        }
        terminate(&state.runtime).await.unwrap();
    }

    #[tokio::test]
    #[ignore = "Requires CANVAS_LOCAL_MODEL_PACKAGE and runs real GPU inference"]
    async fn packaged_flux_smoke() {
        let root =
            std::fs::canonicalize(std::env::var("CANVAS_LOCAL_MODEL_PACKAGE").unwrap()).unwrap();
        let state = LocalModelsState::default();
        let mut references = Vec::new();
        let result: Result<(), String> = async {
            let port = start(&state, ComfyConfig { root: root.to_string_lossy().into_owned(), ..Default::default() }, None, "flux").await?;
            println!("LOCAL_SMOKE ready port={port}");
            for count in 0..=2 {
                let id = uuid::Uuid::new_v4().to_string();
                let mut graph = build_flux_graph("A small red ceramic teapot on a light wood table, studio photograph, plain white background", &references, "1:1", "1K", 42)?;
                graph["save"]["inputs"]["filename_prefix"] = json!(format!("canvas-local-smoke/{id}"));
                json_request(port, "/prompt", Some(json!({"prompt": graph, "prompt_id": id}))).await?;
                let started = Instant::now();
                loop {
                    if started.elapsed() > Duration::from_secs(1800) { return Err("smoke inference timeout".into()); }
                    let history = json_request(port, &format!("/history/{id}"), None).await?;
                    let record = &history[&id];
                    if record["status"]["status_str"] == "error" { return Err(record.to_string()); }
                    if record["status"]["completed"] == true {
                        let image = &record["outputs"]["save"]["images"][0];
                        let p = output_path(&root, image["filename"].as_str().ok_or("missing output")?, image["subfolder"].as_str().unwrap_or(""))?;
                        let dimensions = image::image_dimensions(&p).map_err(|e| e.to_string())?;
                        if dimensions != (1024, 1024) { return Err(format!("unexpected dimensions: {dimensions:?}")); }
                        println!("LOCAL_SMOKE references={count} output={} seconds={}", p.display(), started.elapsed().as_secs());
                        let filename = format!("canvas-local-smoke-{id}-{count}.png");
                        std::fs::copy(p, root.join("ComfyUI/input").join(&filename)).map_err(|e| e.to_string())?;
                        references.push(filename);
                        break;
                    }
                    tokio::time::sleep(Duration::from_secs(3)).await;
                }
            }
            Ok(())
        }.await;
        let logs = state.runtime.lock().unwrap().logs.join("\n");
        terminate(&state.runtime).await.unwrap();
        for name in references {
            let _ = std::fs::remove_file(root.join("ComfyUI/input").join(name));
        }
        if let Err(e) = result {
            panic!("{e}\n{logs}");
        }
    }
}

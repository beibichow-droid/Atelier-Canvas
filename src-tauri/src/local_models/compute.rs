//! Local runtime selection; never installs dependencies or loads model weights.
use super::*;

#[derive(Clone, Copy, Default, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ComputeBackend {
    #[default]
    Auto,
    Cuda,
    Rocm,
    Vulkan,
}

#[derive(Clone, Default, Serialize, Deserialize)]
pub struct ComfyConfig {
    pub root: String,
    #[serde(default)]
    pub backend: ComputeBackend,
    #[serde(default)]
    pub python: String,
}

#[derive(Deserialize)]
#[serde(untagged)]
pub enum SavedPackage {
    Legacy(String),
    Config(ComfyConfig),
}

impl SavedPackage {
    pub fn config(self) -> ComfyConfig {
        match self {
            Self::Legacy(root) => ComfyConfig { root, ..Default::default() },
            Self::Config(config) => config,
        }
    }
}

#[derive(Clone)]
pub struct ComputeRuntime {
    pub python: PathBuf,
    pub hardware: Hardware,
}

pub fn python_candidates(config: &ComfyConfig) -> Vec<PathBuf> {
    if !config.python.is_empty() { return vec![PathBuf::from(&config.python)]; }
    let mut names = vec!["python_embeded/python.exe", "python_rocm/python.exe", "venv-rocm/Scripts/python.exe", ".venv/Scripts/python.exe"];
    if config.backend == ComputeBackend::Rocm { names.rotate_left(1); }
    names.into_iter().map(|p| Path::new(&config.root).join(p)).filter(|p| p.is_file()).collect()
}

pub fn validate_python(path: &Path) -> Result<(), String> {
    if !path.is_file() || !path.file_name().is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case("python.exe")) {
        return Err("请选择已安装 ComfyUI 依赖的 python.exe；AMD 需要 ROCm 版 PyTorch 环境".into());
    }
    Ok(())
}

fn parse_hardware(text: &str, backend: ComputeBackend) -> Result<Hardware, String> {
    let line = text.lines().rev().find_map(|line| line.strip_prefix("CANVAS_GPU="))
        .ok_or("运行环境未返回显卡信息")?;
    let h: Hardware = serde_json::from_str(line).map_err(|e| format!("显卡信息无效：{e}"))?;
    if let Some(error) = &h.error { return Err(error.clone()); }
    if !matches!(h.backend, ComputeBackend::Cuda | ComputeBackend::Rocm) {
        return Err("运行环境没有可用的 CUDA / ROCm GPU".into());
    }
    if backend != ComputeBackend::Auto && h.backend != backend {
        return Err(match backend {
            ComputeBackend::Rocm => "所选 Python 不是 AMD ROCm 环境，CUDA 版模型包不能直接用于 A 卡",
            _ => "所选 Python 不是 NVIDIA CUDA 环境",
        }.into());
    }
    Ok(h)
}

async fn inspect_runtime(config: &ComfyConfig) -> Result<ComputeRuntime, String> {
    let mut errors = Vec::new();
    for python in python_candidates(config) {
        validate_python(&python)?;
        let mut cmd = command(&python);
        cmd.args(["-I", "-c", include_str!("torch_probe.py")]);
        clear_device_masks(&mut cmd);
        let inspected = match tokio::time::timeout(Duration::from_secs(45), cmd.output()).await {
            Ok(Ok(output)) if output.status.success() => parse_hardware(&String::from_utf8_lossy(&output.stdout), config.backend),
            Ok(Ok(output)) => Err(String::from_utf8_lossy(&output.stderr).chars().take(600).collect()),
            Ok(Err(error)) => Err(error.to_string()),
            Err(_) => Err("检测运行环境超时".into()),
        };
        match inspected {
            Ok(mut h) => {
                let mut system = sysinfo::System::new();
                system.refresh_memory();
                h.ram_gib = system.total_memory() / 1073741824;
                if h.backend == ComputeBackend::Cuda {
                    let nvidia = hardware().await;
                    h.driver = nvidia.driver;
                    h.error = nvidia.error;
                }
                return Ok(ComputeRuntime { python, hardware: h });
            }
            Err(error) => errors.push(format!("{}：{error}", python.display())),
        }
    }
    Err(format!("未找到可用的 GPU 运行环境。NVIDIA 使用 CUDA；AMD 请选择官方 ROCm Python 环境。{}", errors.join("\n")))
}

pub async fn runtime(state: &LocalModelsState, config: &ComfyConfig, refresh: bool) -> Result<ComputeRuntime, String> {
    let _detection = state.compute_detection.lock().await;
    let key = serde_json::to_string(config).map_err(|e| e.to_string())?;
    if !refresh {
        if let Some(cached) = state.compute_cache.lock().map_err(|e| e.to_string())?.get(&key).cloned() { return cached; }
    }
    let result = inspect_runtime(config).await;
    state.compute_cache.lock().map_err(|e| e.to_string())?.insert(key, result.clone());
    result
}

fn clear_device_masks(cmd: &mut Command) {
    for key in ["CUDA_VISIBLE_DEVICES", "HIP_VISIBLE_DEVICES", "ROCR_VISIBLE_DEVICES"] { cmd.env_remove(key); }
}

pub fn configure_command(cmd: &mut Command, h: &Hardware) {
    clear_device_masks(cmd);
    if h.backend == ComputeBackend::Rocm {
        cmd.env("HIP_VISIBLE_DEVICES", &h.gpu_uuid).args([
            "--use-pytorch-cross-attention", "--disable-xformers", "--disable-triton-backend",
            "--disable-dynamic-vram", "--disable-pinned-memory", "--fp16-unet", "--fp16-text-enc",
        ]);
        if low_vram(h) { cmd.arg("--lowvram"); }
    } else {
        cmd.env("CUDA_VISIBLE_DEVICES", &h.gpu_uuid);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn old_directories_and_rocm_settings_round_trip() {
        let old: SavedPackage = serde_json::from_str(r#""J:\\models""#).unwrap();
        let config = old.config();
        assert_eq!(config.root, "J:\\models");
        assert_eq!(config.backend, ComputeBackend::Auto);
        assert!(config.python.is_empty());
        let config = ComfyConfig { backend: ComputeBackend::Rocm, python: "J:/rocm/python.exe".into(), ..config };
        let saved: SavedPackage = serde_json::from_str(&serde_json::to_string(&config).unwrap()).unwrap();
        assert_eq!(saved.config().python, config.python);
    }

    #[test]
    fn rocm_does_not_require_nvidia_or_cuda_environment() {
        let text = "warning\nCANVAS_GPU={\"backend\":\"rocm\",\"gpuName\":\"AMD Radeon RX 9070 XT\",\"gpuUuid\":\"1\",\"vramMib\":16384,\"freeVramMib\":12288,\"computeCapability\":\"gfx1201\"}";
        let mut h = parse_hardware(text, ComputeBackend::Rocm).unwrap();
        h.ram_gib = 64;
        if cfg!(windows) { assert!(check_h3_hardware(&h).is_ok()); }
        let mut cmd = command("python.exe");
        configure_command(&mut cmd, &h);
        let args: Vec<_> = cmd.as_std().get_args().map(|s| s.to_string_lossy()).collect();
        assert!(args.contains(&"--fp16-unet".into()));
        assert!(args.contains(&"--disable-dynamic-vram".into()));
        let env: HashMap<_, _> = cmd.as_std().get_envs().collect();
        assert_eq!(env[std::ffi::OsStr::new("CUDA_VISIBLE_DEVICES")], None);
        assert_eq!(env[std::ffi::OsStr::new("HIP_VISIBLE_DEVICES")], Some(std::ffi::OsStr::new("1")));
        assert!(parse_hardware(text, ComputeBackend::Cuda).is_err());
        assert!(parse_hardware("CANVAS_GPU={\"error\":\"No GPU\"}", ComputeBackend::Auto).is_err());
        h.compute_capability = "gfx1030".into();
        assert!(check_hardware(&h).is_err());
        h.backend = ComputeBackend::Cuda;
        h.gpu_uuid = "GPU-nvidia-fixture".into();
        let mut cmd = command("python.exe");
        configure_command(&mut cmd, &h);
        assert!(!cmd.as_std().get_args().any(|a| a == "--disable-dynamic-vram"));
        let env: HashMap<_, _> = cmd.as_std().get_envs().collect();
        assert_eq!(env[std::ffi::OsStr::new("CUDA_VISIBLE_DEVICES")], Some(std::ffi::OsStr::new("GPU-nvidia-fixture")));
        assert_eq!(env[std::ffi::OsStr::new("HIP_VISIBLE_DEVICES")], None);
    }
}

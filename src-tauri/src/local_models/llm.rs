//! Device-local llama.cpp package settings. No weights are copied or downloaded.
use super::*;

#[derive(Clone, Serialize, Deserialize)]
struct LlmConfig {
    root: String,
    model: String,
    #[serde(default)]
    mmproj: Option<String>,
    #[serde(default)]
    device: LlmDevice,
    #[serde(default)]
    executable: Option<String>,
}

#[derive(Clone, Copy, Default, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LlmDevice {
    #[default]
    Cpu,
    Gpu,
    Vulkan,
}

struct LlmPackage {
    executables: Vec<PathBuf>,
    models: Vec<LlmModel>,
    projectors: Vec<LlmModel>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmModel {
    path: String,
    name: String,
    size_gib: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmStatus {
    root: String,
    model: String,
    models: Vec<LlmModel>,
    mmproj: String,
    projectors: Vec<LlmModel>,
    device: LlmDevice,
    executable: String,
    resolved_executable: String,
    state: String,
    logs: Vec<String>,
    error: Option<String>,
    runtime_error: Option<String>,
    port: Option<u16>,
}

fn config_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(settings_path(app)?.with_file_name("local-llm-packages.json"))
}

fn configs(app: &tauri::AppHandle) -> Result<HashMap<String, LlmConfig>, String> {
    let path = config_path(app)?;
    if !path.exists() {
        return Ok(HashMap::new());
    }
    serde_json::from_slice(&std::fs::read(path).map_err(|e| e.to_string())?)
        .map_err(|e| format!("本地对话配置损坏：{e}"))
}

/// Scan only the selected package, at bounded depth; separate projector and main weights.
fn inspect(root: &Path) -> Result<LlmPackage, String> {
    let mut pending = vec![(root.to_owned(), 0)];
    let mut executables = Vec::new();
    let mut models = Vec::new();
    let mut projectors = Vec::new();
    while let Some((dir, depth)) = pending.pop() {
        for entry in std::fs::read_dir(dir).map_err(|e| format!("无法读取模型包：{e}"))? {
            let entry = entry.map_err(|e| e.to_string())?;
            let kind = entry.file_type().map_err(|e| e.to_string())?;
            if kind.is_symlink() {
                continue;
            }
            let path = entry.path();
            let resolved = std::fs::canonicalize(&path).map_err(|e| e.to_string())?;
            if !resolved.starts_with(root) {
                continue;
            }
            if kind.is_dir() && depth < 4 {
                pending.push((resolved, depth + 1));
                continue;
            }
            if !kind.is_file() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            let lower = name.to_lowercase();
            if lower == "llama-server.exe" {
                executables.push(resolved.clone());
            }
            if lower.ends_with(".gguf") && !lower.contains("draft") {
                let weights = LlmModel {
                    path: resolved.to_string_lossy().into_owned(),
                    name,
                    size_gib: (entry.metadata().map_err(|e| e.to_string())?.len() as f64
                        / 1073741824.0
                        * 100.0)
                        .round()
                        / 100.0,
                };
                if lower.contains("mmproj") {
                    projectors.push(weights);
                } else {
                    models.push(weights);
                }
            }
        }
    }
    models.sort_by(|a, b| a.size_gib.total_cmp(&b.size_gib).then(a.name.cmp(&b.name)));
    projectors.sort_by_key(|m| (!m.name.to_lowercase().contains("-f16"), m.path.clone()));
    executables.sort();
    if models.is_empty() {
        return Err("未找到主模型 GGUF 文件（不使用 draft 或 mmproj 作为主模型）".into());
    }
    Ok(LlmPackage {
        executables,
        models,
        projectors,
    })
}

fn resolve_executable(package: &LlmPackage, selected: Option<&str>, device: LlmDevice) -> Result<PathBuf, String> {
    let vulkan = |p: &PathBuf| p.parent().is_some_and(|dir| dir.join("ggml-vulkan.dll").is_file());
    let path = if let Some(path) = selected.filter(|p| !p.trim().is_empty()) {
        PathBuf::from(path.trim())
    } else if device == LlmDevice::Vulkan {
        package.executables.iter().find(|p| vulkan(p)).cloned()
            .ok_or("未找到 Vulkan 版 llama.cpp；请解压官方 Windows Vulkan 运行包，并选择其中的 llama-server.exe")?
    } else {
        package.executables.iter().find(|p| p.parent().is_some_and(|dir| dir.join("ggml-cuda.dll").is_file()))
            .or_else(|| package.executables.first()).cloned().ok_or("未找到 llama-server.exe，请选择模型包或单独指定运行程序")?
    };
    if !path.is_file() || !path.file_name().is_some_and(|s| s.to_string_lossy().eq_ignore_ascii_case("llama-server.exe")) {
        return Err("请选择有效的 llama-server.exe".into());
    }
    if device == LlmDevice::Vulkan && !vulkan(&path) {
        return Err("所选程序缺少 ggml-vulkan.dll。请完整解压 Vulkan 运行包，不能只复制 exe 或混用 CUDA DLL".into());
    }
    std::fs::canonicalize(path).map_err(|e| e.to_string())
}

fn select_gpu_device(text: &str, device: LlmDevice) -> Result<String, String> {
    text.lines().filter_map(|line| line.trim().split_once(':')).filter_map(|(id, description)| {
        let prefix = ["Vulkan", "CUDA", "ROCm", "HIP"].into_iter().find(|p| id.starts_with(p))?;
        let index = id.strip_prefix(prefix)?;
        if index.is_empty() || !index.chars().all(|c| c.is_ascii_digit())
            || (device == LlmDevice::Vulkan && prefix != "Vulkan") { return None; }
        let lower = description.to_lowercase();
        let amd_discrete = ["radeon rx", "radeon pro", "radeon ai pro"].iter().any(|s| lower.contains(s));
        let memory = description.rsplit_once('(').and_then(|(_, tail)| tail.split_whitespace().next())
            .and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
        Some((amd_discrete, memory, id.to_string()))
    }).max_by_key(|(amd, memory, _)| (*amd, *memory)).map(|(_, _, id)| id)
        .ok_or_else(|| "运行程序没有检测到可用 GPU。AMD 请选择 Vulkan 运行包并更新显卡驱动；不会自动改成 CPU 运行".into())
}

async fn gpu_device(executable: &Path, device: LlmDevice) -> Result<String, String> {
    let output = tokio::time::timeout(Duration::from_secs(30), command(executable)
        .current_dir(executable.parent().ok_or("运行程序目录无效")?).arg("--list-devices").output())
        .await.map_err(|_| "GPU 检测超时，请检查显卡驱动")?
        .map_err(|e| format!("无法检测 llama.cpp GPU：{e}"))?;
    if !output.status.success() {
        return Err(format!("llama.cpp GPU 检测失败，请使用完整的官方运行包：{}", String::from_utf8_lossy(&output.stderr).chars().take(600).collect::<String>()));
    }
    select_gpu_device(&format!("{}\n{}", String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr)), device)
}

fn resolve_mmproj(
    package: &LlmPackage,
    model: &str,
    selected: Option<&str>,
) -> Result<String, String> {
    if let Some(selected) = selected {
        if selected.is_empty() {
            return Ok(String::new()); // Explicit text-only selection.
        }
        let path =
            std::fs::canonicalize(selected).map_err(|_| "识图模型文件不存在，请重新选择 mmproj")?;
        return package
            .projectors
            .iter()
            .find(|m| Path::new(&m.path) == path)
            .map(|m| m.path.clone())
            .ok_or_else(|| "请选择该模型包内的 mmproj 文件".into());
    }
    let same_dir = package
        .projectors
        .iter()
        .find(|m| Path::new(&m.path).parent() == Path::new(model).parent());
    // A model stored outside models/ may share its package's only projector folder.
    let only_folder = package.projectors.first().filter(|first| {
        package
            .projectors
            .iter()
            .all(|m| Path::new(&m.path).parent() == Path::new(&first.path).parent())
    });
    Ok(same_dir
        .or(only_folder)
        .map(|m| m.path.clone())
        .unwrap_or_default())
}

fn launch_args(config: &LlmConfig, mmproj: &str) -> Vec<String> {
    let mut args: Vec<String> = [
        "-m",
        &config.model,
        "--alias",
        "qwen-local",
        "--host",
        "127.0.0.1",
        "--port",
        "8080",
        "-c",
        "4096",
        "--parallel",
        "1",
        "--jinja",
        "--reasoning",
        "off",
        "--reasoning-budget",
        "0",
        "--batch-size",
        "512",
        "--ubatch-size",
        "128",
    ]
    .into_iter()
    .map(String::from)
    .collect();
    // Bound CPU work even in hybrid mode so the canvas can remain responsive.
    let threads = std::thread::available_parallelism()
        .map(|n| n.get().saturating_sub(2).clamp(1, 8))
        .unwrap_or(4);
    args.extend(["--threads".into(), threads.to_string(), "--threads-batch".into(), threads.to_string()]);
    if !mmproj.is_empty() {
        args.extend(
            ["--mmproj", mmproj, "--image-max-tokens", "1024", "--no-mmproj-offload"]
                .into_iter()
                .map(String::from),
        );
    }
    let device_args: &[&str] = match config.device {
        LlmDevice::Cpu => &[
            "--device",
            "none",
            "--gpu-layers",
            "0",
            "--no-kv-offload",
            "--no-op-offload",
            "--fit",
            "off",
        ],
        // Fit the language model to free VRAM; keep the vision encoder on CPU
        // and reserve room for request-time buffers, rather than filling the GPU at load.
        LlmDevice::Gpu | LlmDevice::Vulkan => &["--fit", "on", "--fit-target", "2048"],
    };
    args.extend(device_args.iter().map(|s| s.to_string()));
    args
}

fn runtime_error(logs: &[String]) -> Option<String> {
    let detail = logs.iter().rev().find(|line| {
        let lower = line.to_lowercase();
        ["cuda error", "hip error", "vulkan error", "vk_error", "out of memory", "failed to allocate", "failed to load model",
            "ggml_assert", "got exception", "error loading model"]
            .iter().any(|pattern| lower.contains(pattern))
    })?;
    let lower = detail.to_lowercase();
    let hint = if lower.contains("out of memory") || lower.contains("failed to allocate") {
        "本地对话内存或显存不足。请停止其他占用显存的模型后重启对话，或改用更小的模型。"
    } else if lower.contains("cuda") || lower.contains("hip") || lower.contains("vulkan") || lower.contains("vk_error") {
        "本地对话 GPU 运行失败，请检查显卡驱动与 llama.cpp 运行库；可切换 CPU 模式排查。"
    } else {
        "本地对话运行失败。"
    };
    Some(format!("{hint}\n{}", detail.chars().take(600).collect::<String>()))
}

#[tauri::command]
pub async fn local_llm_status(
    app: tauri::AppHandle,
    state: tauri::State<'_, LocalModelsState>,
    provider_id: String,
) -> Result<LlmStatus, String> {
    let config = configs(&app)?.remove(&provider_id);
    let root = config.as_ref().map(|c| c.root.clone()).unwrap_or_default();
    let inspected = if root.is_empty() {
        Ok(LlmPackage {
            executables: vec![],
            models: vec![],
            projectors: vec![],
        })
    } else {
        inspect(Path::new(&root))
    };
    let mmproj = inspected
        .as_ref()
        .map_err(Clone::clone)
        .and_then(|package| {
            config
                .as_ref()
                .map(|c| resolve_mmproj(package, &c.model, c.mmproj.as_deref()))
                .unwrap_or_else(|| Ok(String::new()))
        });
    let executable = config.as_ref().and_then(|c| c.executable.clone()).unwrap_or_default();
    let resolved = inspected.as_ref().map_err(Clone::clone).and_then(|package| {
        if root.is_empty() { Ok(PathBuf::new()) } else {
            resolve_executable(package, Some(&executable), config.as_ref().map(|c| c.device).unwrap_or_default())
        }
    });
    let error = mmproj.as_ref().err().cloned().or_else(|| resolved.as_ref().err().cloned());
    let (models, projectors) = inspected
        .map(|p| (p.models, p.projectors))
        .unwrap_or_default();
    let running = runtime_active(&state.llm_runtime)?;
    let r = state.llm_runtime.lock().map_err(|e| e.to_string())?;
    let own = r.root == PathBuf::from(&root)
        && r.model.as_deref() == config.as_ref().map(|c| c.model.as_str());
    let active = own && running;
    Ok(LlmStatus {
        device: config.as_ref().map(|c| c.device).unwrap_or_default(),
        executable,
        resolved_executable: resolved.unwrap_or_default().to_string_lossy().into_owned(),
        mmproj: mmproj.unwrap_or_default(),
        projectors,
        model: config.map(|c| c.model).unwrap_or_default(),
        models,
        error,
        state: if root.is_empty() {
            "unconfigured"
        } else if active && r.ready {
            "ready"
        } else if active {
            "starting"
        } else {
            "stopped"
        }
        .into(),
        root,
        logs: if own { r.logs.clone() } else { vec![] },
        runtime_error: if own { runtime_error(&r.logs) } else { None },
        port: if active { Some(r.port) } else { None },
    })
}

#[tauri::command]
pub async fn local_llm_configure(
    app: tauri::AppHandle,
    state: tauri::State<'_, LocalModelsState>,
    provider_id: String,
    root: String,
    model: Option<String>,
    mmproj: Option<String>,
    device: Option<LlmDevice>,
    executable: Option<String>,
) -> Result<(), String> {
    if provider_id.is_empty() || provider_id.len() > 160 {
        return Err("服务商 ID 无效".into());
    }
    let root = std::fs::canonicalize(root.trim()).map_err(|e| format!("无法读取模型目录：{e}"))?;
    let package = inspect(&root)?;
    let models = &package.models;
    let selected = if let Some(model) = model.filter(|m| !m.is_empty()) {
        let path = std::fs::canonicalize(model)
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .into_owned();
        models
            .iter()
            .find(|m| m.path == path)
            .ok_or("请选择该目录内的主模型 GGUF 文件")?
    } else {
        &models[0]
    };
    let mmproj = resolve_mmproj(&package, &selected.path, mmproj.as_deref())?;
    let executable = executable.filter(|p| !p.trim().is_empty());
    resolve_executable(&package, executable.as_deref(), device.unwrap_or_default())?;
    let _guard = state.llm_lifecycle.lock().await;
    if runtime_active(&state.llm_runtime)? {
        return Err("请先停止本地对话服务，再更改目录或模型".into());
    }
    let mut all = configs(&app)?;
    all.insert(
        provider_id,
        LlmConfig {
            root: root.to_string_lossy().into_owned(),
            model: selected.path.clone(),
            mmproj: Some(mmproj),
            device: device.unwrap_or_default(),
            executable,
        },
    );
    let path = config_path(&app)?;
    let temporary = path.with_extension("tmp");
    std::fs::write(
        &temporary,
        serde_json::to_vec_pretty(&all).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    std::fs::rename(temporary, path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn local_llm_start(
    app: tauri::AppHandle,
    state: tauri::State<'_, LocalModelsState>,
    provider_id: String,
) -> Result<(), String> {
    let _guard = state.llm_lifecycle.lock().await;
    let config = configs(&app)?
        .remove(&provider_id)
        .ok_or("请先关联 Qwen 模型包目录")?;
    let root = std::fs::canonicalize(&config.root).map_err(|e| e.to_string())?;
    let package = inspect(&root)?;
    if !package.models.iter().any(|m| m.path == config.model) {
        return Err("已关联的 GGUF 文件不存在，请重新选择模型".into());
    }
    let mmproj = resolve_mmproj(&package, &config.model, config.mmproj.as_deref())?;
    let executable = resolve_executable(&package, config.executable.as_deref(), config.device)?;
    if runtime_active(&state.llm_runtime)? {
        let r = state.llm_runtime.lock().map_err(|e| e.to_string())?;
        if r.root == root && r.model.as_deref() == Some(config.model.as_str()) && r.ready {
            return Ok(());
        }
        return Err("已有本地对话服务运行，请先停止再切换".into());
    }
    // Never adopt or terminate an external server that owns this port.
    let port_check = std::net::TcpListener::bind("127.0.0.1:8080").map_err(|_| {
        "8080 端口已占用。请关闭外部 llama.cpp 启动窗口，或通过本地对话 API 地址接入已有服务"
    })?;
    drop(port_check);
    let gpu = if config.device == LlmDevice::Cpu { None } else { Some(gpu_device(&executable, config.device).await?) };
    state.llm_stop_requested.store(false, Ordering::SeqCst);
    let session = uuid::Uuid::new_v4().to_string();
    let mut cmd = command(&executable);
    cmd.current_dir(executable.parent().ok_or("运行程序目录无效")?)
        .args(launch_args(&config, &mmproj))
        .env_remove("LLAMA_ARG_CHAT_TEMPLATE_KWARGS")
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    if config.device == LlmDevice::Vulkan {
        if let Some(gpu) = &gpu { cmd.args(["--device", gpu]); }
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动 llama.cpp 失败：{e}"))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    *state.llm_runtime.lock().map_err(|e| e.to_string())? = Runtime {
        root,
        compute_key: String::new(),
        model: Some(config.model.clone()),
        child: Some(child),
        port: 8080,
        ready: false,
        session: session.clone(),
        logs: vec![format!("运行程序：{} · 设备：{}", executable.display(), gpu.as_deref().unwrap_or("CPU")), format!(
            "正在加载本地对话模型（{}，{}），首次启动可能较久…",
            if config.device == LlmDevice::Cpu {
                "CPU 并行模式"
            } else {
                "GPU 混合加速，识图编码使用 CPU，显存预留 2048 MiB"
            },
            if mmproj.is_empty() {
                "纯文字"
            } else {
                "已配置识图模型"
            }
        )],
        last_output: Some(Instant::now()),
        upscale_progress: None,
        see_through_progress: None,
    };
    if let Some(s) = stdout {
        read_log(s, state.llm_runtime.clone(), session.clone());
    }
    if let Some(s) = stderr {
        read_log(s, state.llm_runtime.clone(), session.clone());
    }
    let started = Instant::now();
    loop {
        if state.llm_stop_requested.load(Ordering::SeqCst)
            || started.elapsed() > Duration::from_secs(1200)
        {
            terminate(&state.llm_runtime).await?;
            return Err(if state.llm_stop_requested.load(Ordering::SeqCst) {
                "已停止本地对话启动"
            } else {
                "模型加载超时，请检查运行日志"
            }
            .into());
        }
        if !runtime_active(&state.llm_runtime)? {
            let r = state.llm_runtime.lock().map_err(|e| e.to_string())?;
            return Err(runtime_error(&r.logs).unwrap_or_else(|| "llama.cpp 已退出，请检查运行日志和内存".into()));
        }
        if json_request(8080, "/health", None).await.is_ok() {
            state.llm_runtime.lock().map_err(|e| e.to_string())?.ready = true;
            return Ok(());
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

#[tauri::command]
pub async fn local_llm_stop(state: tauri::State<'_, LocalModelsState>) -> Result<(), String> {
    state.llm_stop_requested.store(true, Ordering::SeqCst);
    let _guard = state.llm_lifecycle.lock().await;
    terminate(&state.llm_runtime).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn discovers_main_weights_in_nested_package_without_launching() {
        let root = std::env::temp_dir().join(format!("canvas-llm-{}", uuid::Uuid::new_v4()));
        let nested = root.join("一键启动包/llama.cpp/models/Qwen");
        std::fs::create_dir_all(&nested).unwrap();
        std::fs::write(
            root.join("一键启动包/llama.cpp/llama-server.exe"),
            b"fixture",
        )
        .unwrap();
        for name in [
            "Qwen-IQ2_M.gguf",
            "mmproj-F16.gguf",
            "mmproj-BF16.gguf",
            "Qwen-draft-Q4_0.gguf",
        ] {
            std::fs::write(nested.join(name), b"fixture").unwrap();
        }
        let package = inspect(&std::fs::canonicalize(&root).unwrap()).unwrap();
        assert_eq!(package.executables[0].file_name().unwrap(), "llama-server.exe");
        assert_eq!(package.models.len(), 1);
        assert_eq!(package.models[0].name, "Qwen-IQ2_M.gguf");
        assert_eq!(package.projectors.len(), 2);
        let model = &package.models[0].path;
        assert!(resolve_mmproj(&package, model, None)
            .unwrap()
            .ends_with("mmproj-F16.gguf"));
        assert_eq!(resolve_mmproj(&package, model, Some("")).unwrap(), "");
        let bf16 = &package.projectors[1].path;
        assert_eq!(resolve_mmproj(&package, model, Some(bf16)).unwrap(), *bf16);
        assert!(resolve_mmproj(&package, model, Some(model)).is_err());
        let foreign = root.join("outside-mmproj.gguf");
        std::fs::write(&foreign, b"fixture").unwrap();
        assert!(resolve_mmproj(&package, model, foreign.to_str()).is_err());
        std::fs::remove_file(bf16).unwrap();
        assert!(resolve_mmproj(&package, model, Some(bf16)).is_err());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn ambiguous_projector_folders_require_explicit_selection() {
        let make = |path: &str| LlmModel {
            path: path.into(),
            name: "mmproj-F16.gguf".into(),
            size_gib: 1.0,
        };
        let package = LlmPackage {
            executables: vec![],
            models: vec![],
            projectors: vec![make("a/mmproj-F16.gguf"), make("b/mmproj-F16.gguf")],
        };
        assert_eq!(resolve_mmproj(&package, "model.gguf", None).unwrap(), "");
        assert_eq!(
            resolve_mmproj(&package, "b/model.gguf", None).unwrap(),
            "b/mmproj-F16.gguf"
        );
    }

    #[test]
    fn old_configs_default_to_cpu_and_pass_vision_to_server() {
        let mut config: LlmConfig =
            serde_json::from_value(json!({"root": "package", "model": "Qwen model.gguf"})).unwrap();
        assert_eq!(config.device, LlmDevice::Cpu);
        assert!(config.mmproj.is_none());
        let args = launch_args(&config, "mmproj F16.gguf");
        for expected in [
            ["-m", "Qwen model.gguf"],
            ["--mmproj", "mmproj F16.gguf"],
            ["--device", "none"],
            ["--gpu-layers", "0"],
            ["--fit", "off"],
            ["--image-max-tokens", "1024"],
        ] {
            assert!(args.windows(2).any(|w| w == expected));
        }
        for expected in ["--no-mmproj-offload", "--no-kv-offload", "--no-op-offload"] {
            assert!(args.iter().any(|a| a == expected));
        }
        config.device = LlmDevice::Gpu;
        let gpu = launch_args(&config, "mmproj.gguf");
        assert!(gpu.windows(2).any(|w| w == ["--fit", "on"]));
        assert!(gpu.windows(2).any(|w| w == ["--fit-target", "2048"]));
        assert!(gpu.iter().any(|a| a == "--no-mmproj-offload"));
        assert!(!gpu.iter().any(|a| a == "--device"));
        for flags in [&args, &gpu] {
            assert!(flags.windows(2).any(|w| w == ["--ubatch-size", "128"]));
            assert!(flags.windows(2).any(|w| w == ["--reasoning", "off"]));
            let threads: usize = flags[flags.iter().position(|a| a == "--threads").unwrap() + 1].parse().unwrap();
            assert!((1..=8).contains(&threads));
        }
        assert!(!launch_args(&config, "").iter().any(|a| a == "--mmproj"));
        assert_eq!(serde_json::to_value(config).unwrap()["device"], "gpu");
    }

    #[test]
    fn runtime_failures_keep_the_cause_without_treating_warnings_as_errors() {
        assert!(runtime_error(&["warning: unused tensor, ignoring".into(), "server ready".into()]).is_none());
        let error = runtime_error(&["CUDA error: out of memory".into(), "server exited".into()]).unwrap();
        assert!(error.contains("显存不足"));
        assert!(error.contains("CUDA error: out of memory"));
        assert!(runtime_error(&["CUDA error: no kernel image is available".into()]).unwrap().contains("驱动"));
        assert!(runtime_error(&["Vulkan error: VK_ERROR_DEVICE_LOST".into()]).unwrap().contains("驱动"));
        assert!(runtime_error(&["HIP error: invalid device function".into()]).unwrap().contains("驱动"));
    }

    #[test]
    fn vulkan_runtime_is_selected_separately_without_copying_weights() {
        let root = std::env::temp_dir().join(format!("canvas-vulkan-{}", uuid::Uuid::new_v4()));
        let cuda_dir = root.join("cuda");
        let vk_dir = root.join("vulkan");
        for dir in [&cuda_dir, &vk_dir] {
            std::fs::create_dir_all(dir).unwrap();
            std::fs::write(dir.join("llama-server.exe"), b"fixture").unwrap();
        }
        std::fs::write(cuda_dir.join("ggml-cuda.dll"), b"fixture").unwrap();
        std::fs::write(vk_dir.join("ggml-vulkan.dll"), b"fixture").unwrap();
        std::fs::write(root.join("model.gguf"), b"fixture").unwrap();
        let package = inspect(&std::fs::canonicalize(&root).unwrap()).unwrap();
        let vk = std::fs::canonicalize(vk_dir.join("llama-server.exe")).unwrap();
        let cuda = std::fs::canonicalize(cuda_dir.join("llama-server.exe")).unwrap();
        assert_eq!(resolve_executable(&package, None, LlmDevice::Vulkan).unwrap(), vk);
        assert_eq!(resolve_executable(&package, None, LlmDevice::Gpu).unwrap(), cuda);
        assert!(resolve_executable(&package, cuda.to_str(), LlmDevice::Vulkan).is_err());
        let weights_only = LlmPackage { executables: vec![], ..package };
        assert_eq!(resolve_executable(&weights_only, vk.to_str(), LlmDevice::Vulkan).unwrap(), vk);
        assert!(resolve_executable(&weights_only, None, LlmDevice::Vulkan).is_err());
        let config: LlmConfig = serde_json::from_value(json!({"root":"weights", "model":"model.gguf", "device":"vulkan", "executable":vk})).unwrap();
        let args = launch_args(&config, "mmproj.gguf");
        assert!(args.windows(2).any(|w| w == ["--fit-target", "2048"]));
        assert!(args.contains(&"--no-mmproj-offload".into()));
        assert!(!args.windows(2).any(|w| w == ["--gpu-layers", "0"]));
        assert_eq!(select_gpu_device("ggml_vulkan: Found 1 device\nAvailable devices:\n  Vulkan0: AMD Radeon RX 9070 XT (16384 MiB, 12000 MiB free)", LlmDevice::Vulkan).unwrap(), "Vulkan0");
        assert!(select_gpu_device("Available devices:\n CUDA0: NVIDIA", LlmDevice::Vulkan).is_err());
        assert!(select_gpu_device("CPU: Ryzen", LlmDevice::Vulkan).is_err());
        assert_eq!(select_gpu_device("CUDA0: NVIDIA", LlmDevice::Gpu).unwrap(), "CUDA0");
        assert_eq!(select_gpu_device("Vulkan0: AMD Radeon Graphics (32768 MiB, 28000 MiB free)\nVulkan1: AMD Radeon RX 9070 XT (16384 MiB, 12000 MiB free)", LlmDevice::Vulkan).unwrap(), "Vulkan1");
        assert!(root.starts_with(std::env::temp_dir()));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn service_lifecycle_and_stop_flags_are_independent() {
        let state = LocalModelsState::default();
        let _comfy_loading = state.lifecycle.try_lock().unwrap();
        let _llm_loading = state.llm_lifecycle.try_lock().unwrap();
        state.llm_stop_requested.store(true, Ordering::SeqCst);
        assert!(!state.stop_requested.load(Ordering::SeqCst));
    }
}

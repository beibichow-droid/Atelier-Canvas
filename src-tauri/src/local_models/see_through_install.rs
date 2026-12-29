//! See-through uses the same verified, resumable downloader as image upscale.
use super::*;
use image_upscale_install::{Asset, InstallState, Progress, fetch, unpack};

fn manifest() -> HashMap<String, Asset> {
    serde_json::from_str(include_str!("see_through_manifest.json")).expect("embedded See-through manifest")
}
pub fn cache_root() -> Result<PathBuf, String> {
    crate::local_asset_download::active_cache_root().map(|p| p.join("local-models/see-through"))
        .ok_or_else(|| "请先在设置中选择本地缓存目录，See-through 将下载到该目录。".into())
}
pub fn resolve_package() -> Result<ComfyConfig, String> {
    let root = cache_root()?;
    let mut config = std::fs::read(root.join("runtime.json")).ok()
        .and_then(|b| serde_json::from_slice::<ComfyConfig>(&b).ok()).unwrap_or_default();
    config.root = root.to_string_lossy().into_owned();
    Ok(config)
}
fn selected_files(assets: &HashMap<String, Asset>, nf4: bool) -> Vec<(&String, &Asset)> {
    let repos = see_through::model_repos(nf4);
    let mut files: Vec<_> = assets.iter().filter(|(path, _)| repos.iter().any(|repo| path.starts_with(&format!("{repo}/")))).collect();
    files.sort_by(|a, b| a.0.cmp(b.0));
    files
}
pub fn cached_models(root: &Path) -> Vec<String> {
    let assets = manifest();
    [false, true].into_iter().filter(|&nf4| {
        root.join(if nf4 { ".ready-nf4" } else { ".ready-bf16" }).is_file()
            && selected_files(&assets, nf4).iter().all(|(path, asset)| std::fs::metadata(root.join("ComfyUI/models/SeeThrough").join(path)).is_ok_and(|m| m.len() == asset.size))
    }).map(|nf4| if nf4 { "nf4" } else { "bf16" }.into()).collect()
}

pub fn cache_env(cmd: &mut tokio::process::Command, root: &Path) {
    cmd.env("PYTHONDONTWRITEBYTECODE", "1");
    for (key, folder) in [("HF_HOME", "huggingface"), ("HF_HUB_CACHE", "huggingface/hub"), ("HUGGINGFACE_HUB_CACHE", "huggingface/hub"),
        ("TRANSFORMERS_CACHE", "huggingface/transformers"), ("TORCH_HOME", "torch"), ("TORCH_EXTENSIONS_DIR", "torch/extensions"), ("PIP_CACHE_DIR", "pip"),
        ("TMP", "temp"), ("TEMP", "temp"), ("MPLCONFIGDIR", "matplotlib"), ("XDG_CACHE_HOME", "xdg")] {
        cmd.env(key, root.join("cache").join(folder));
    }
}
fn check_cancelled(install: &InstallState) -> Result<(), String> {
    if install.cancelled.load(Ordering::SeqCst) { Err("已停止下载，已完成文件和续传数据保留在当前缓存。".into()) } else { Ok(()) }
}
async fn dependencies(root: &Path, python: &Path, nf4: bool, install: &InstallState) -> Result<(), String> {
    let mode = if nf4 { "nf4" } else { "bf16" };
    let marker = root.join(format!(".dependencies-{mode}"));
    let identity = format!("{}\n{}\n{}", python.display(), manifest()["plugin"].sha256, include_str!("see_through_setup.py"));
    if std::fs::read_to_string(&marker).ok().as_deref() == Some(identity.as_str()) { return Ok(()); }
    install.report("installing", "准备 See-through 依赖（保留已有 Python 和 GPU 设置）", 0, 0);
    let script = root.join("setup.py");
    tokio::fs::write(&script, include_str!("see_through_setup.py")).await.map_err(|e| e.to_string())?;
    let log_path = root.join("dependency-install.log");
    let log = std::fs::File::create(&log_path).map_err(|e| e.to_string())?;
    let mut cmd = command(python);
    cache_env(&mut cmd, root);
    let mut child = cmd.current_dir(root).args(["-X", "utf8", "-u", "-s"]).arg(script).arg(root).arg(mode)
        .stdout(log.try_clone().map_err(|e| e.to_string())?).stderr(log).spawn().map_err(|e| e.to_string())?;
    loop {
        if install.cancelled.load(Ordering::SeqCst) {
            if let Some(pid) = child.id() { let _ = command("taskkill.exe").args(["/PID", &pid.to_string(), "/T", "/F"]).output().await; }
            let _ = child.kill().await; let _ = child.wait().await;
            return check_cancelled(install);
        }
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            if !status.success() {
                let log = tokio::fs::read_to_string(&log_path).await.unwrap_or_default();
                return Err(format!("See-through 依赖安装失败：{}", log.chars().rev().take(2000).collect::<String>().chars().rev().collect::<String>()));
            }
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    check_cancelled(install)?;
    tokio::fs::write(marker, identity).await.map_err(|e| e.to_string())
}

async fn prepare(root: &Path, sources: &[ComfyConfig], state: &LocalModelsState, options: &see_through::Options) -> Result<(), String> {
    see_through::graph(&["input.png".into()], options, 42, "check")?;
    let install = &state.see_through_install;
    let assets = manifest();
    let runtime_assets = image_upscale_install::manifest();
    tokio::fs::create_dir_all(root).await.map_err(|e| e.to_string())?;
    for folder in ["huggingface", "torch", "pip", "temp", "matplotlib", "xdg"] {
        tokio::fs::create_dir_all(root.join("cache").join(folder)).await.map_err(|e| e.to_string())?;
    }
    let mut config = std::fs::read(root.join("runtime.json")).ok().and_then(|b| serde_json::from_slice::<ComfyConfig>(&b).ok()).unwrap_or_default();
    config.root = root.to_string_lossy().into_owned();
    let mut candidates = vec![config.clone()]; candidates.extend_from_slice(sources);
    let mut selected = None;
    for candidate in candidates {
        check_cancelled(install)?;
        if let Ok(runtime) = compute::runtime(state, &candidate, true).await {
            if runtime.hardware.error.is_none() { selected = Some((candidate, runtime)); break; }
        }
    }
    let h = if let Some((_, runtime)) = &selected { runtime.hardware.clone() } else { hardware().await };
    check_hardware(&h)?;
    if options.low_vram && h.backend != ComputeBackend::Cuda { return Err("NF4 需要 NVIDIA CUDA，请选择 See-through 原版 bf16。".into()); }
    let files = selected_files(&assets, options.low_vram);
    let needed: u64 = files.iter().filter(|(p, a)| !std::fs::metadata(root.join("ComfyUI/models/SeeThrough").join(p)).is_ok_and(|m| m.len() == a.size)).map(|(_, a)| a.size).sum();
    let canonical = std::fs::canonicalize(root).map_err(|e| e.to_string())?;
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let available = disks.iter().filter(|d| std::fs::canonicalize(d.mount_point()).is_ok_and(|p| canonical.starts_with(p))).map(|d| d.available_space()).max().ok_or("无法读取缓存磁盘空间")?;
    if available < needed + if selected.is_some() { 3 * 1024_u64.pow(3) } else { 15 * 1024_u64.pow(3) } { return Err("缓存磁盘空间不足，请为模型、依赖和运行环境预留足够空间。".into()); }
    let downloads = root.join("downloads");
    if let Some((candidate, runtime)) = selected {
        config.backend = candidate.backend; config.python = runtime.python.to_string_lossy().into_owned();
    } else {
        config.backend = h.backend;
        unpack(&runtime_assets[if h.backend == ComputeBackend::Rocm { "portable-amd" } else { "portable" }], root, &downloads, 1, install).await?;
        config.python = root.join("python_embeded/python.exe").to_string_lossy().into_owned();
    }
    check_cancelled(install)?;
    let runtime = compute::runtime(state, &config, true).await?;
    check_hardware(&runtime.hardware)?;
    // ComfyUI and dependencies are owned by this cache; configured runtimes are read-only sources.
    unpack(&runtime_assets["comfy"], &root.join("ComfyUI"), &downloads, 1, install).await?;
    unpack(&assets["plugin"], &root.join("ComfyUI/custom_nodes").join(see_through::PLUGIN), &downloads, 1, install).await?;
    see_through::prepare_runtime(root)?;
    dependencies(root, &runtime.python, options.low_vram, install).await?;
    for (path, asset) in files {
        check_cancelled(install)?;
        let target = root.join("ComfyUI/models/SeeThrough").join(path);
        tokio::select! {
            result = fetch(asset, &target, install) => result?,
            _ = async { while !install.cancelled.load(Ordering::SeqCst) { tokio::time::sleep(Duration::from_millis(100)).await; } } => { check_cancelled(install)?; }
        }
    }
    check_cancelled(install)?;
    if cache_root()? != root { return Err("缓存目录已切换，已下载文件保留在原目录，请在当前目录重新准备。".into()); }
    let temp = root.join("runtime.tmp");
    tokio::fs::write(&temp, serde_json::to_vec(&config).map_err(|e| e.to_string())?).await.map_err(|e| e.to_string())?;
    tokio::fs::rename(temp, root.join("runtime.json")).await.map_err(|e| e.to_string())?;
    tokio::fs::write(root.join(if options.low_vram { ".ready-nf4" } else { ".ready-bf16" }), assets["plugin"].sha256.as_bytes()).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn see_through_install(app: tauri::AppHandle, state: tauri::State<'_, LocalModelsState>, options: see_through::Options) -> Result<String, String> {
    let install = &state.see_through_install;
    let _lock = install.lock.try_lock().map_err(|_| "See-through 正在下载")?;
    let _gpu = state.generation.try_lock().map_err(|_| "请等待当前本地任务完成后再准备模型")?;
    let root = cache_root()?;
    install.cancelled.store(false, Ordering::SeqCst);
    install.progress.lock().map_err(|e| e.to_string())?.root = root.to_string_lossy().into_owned();
    install.report("checking", "检查用户缓存中的 See-through 模型", 0, 0);
    let mut sources: Vec<_> = directories(&app)?.into_iter().collect(); sources.sort_by(|a, b| a.0.cmp(&b.0));
    let mut sources: Vec<_> = sources.into_iter().map(|(_, c)| c).collect();
    if let Ok(c) = image_upscale_install::resolve_package() { sources.push(c); }
    if state.runtime.lock().map_err(|e| e.to_string())?.root == root { terminate(&state.runtime).await?; }
    let result = prepare(&root, &sources, &state, &options).await;
    match &result { Ok(_) => install.report("ready", "See-through 已就绪", 0, 0), Err(e) => install.report(if install.cancelled.load(Ordering::SeqCst) { "cancelled" } else { "failed" }, e, 0, 0) }
    result.map(|_| root.to_string_lossy().into_owned())
}
#[tauri::command]
pub fn see_through_install_status(state: tauri::State<'_, LocalModelsState>) -> Result<Progress, String> { Ok(state.see_through_install.progress.lock().map_err(|e| e.to_string())?.clone()) }
#[tauri::command]
pub fn see_through_install_cancel(state: tauri::State<'_, LocalModelsState>) { state.see_through_install.cancelled.store(true, Ordering::SeqCst); }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn models_are_pinned_and_resolve_under_the_owned_cache() {
        let assets = manifest();
        for nf4 in [false, true] {
            let files = selected_files(&assets, nf4);
            assert!(files.len() > 20);
            for (path, a) in files {
                assert!(!path.contains("..") && !Path::new(path).is_absolute());
                assert!(a.url.starts_with("https://huggingface.co/") && !a.url.contains("/main/"));
                assert!(a.size > 0 && a.sha256.len() == 64);
                assert!(!a.file.contains(['/', '\\']));
            }
            for repo in see_through::model_repos(nf4) { assert!(assets.contains_key(&format!("{repo}/model_index.json"))); }
        }
        assert!(!assets["plugin"].url.contains("/master"));
        assert!(cached_models(Path::new("missing-test-root")).is_empty());
    }
    #[test]
    fn model_caches_override_inherited_user_profile_locations() {
        let root = Path::new("X:/chosen-cache/local-models/see-through");
        let mut cmd = command("python.exe"); cache_env(&mut cmd, root);
        let env: HashMap<_, _> = cmd.as_std().get_envs().map(|(key, value)| (key.to_string_lossy().into_owned(), PathBuf::from(value.unwrap()))).collect();
        for key in ["HF_HOME", "HF_HUB_CACHE", "HUGGINGFACE_HUB_CACHE", "TRANSFORMERS_CACHE", "TORCH_HOME", "PIP_CACHE_DIR", "TEMP", "TMP", "XDG_CACHE_HOME"] {
            assert!(env[key].starts_with(root));
        }
    }
    #[tokio::test]
    #[ignore = "Downloads one pinned small configuration file to a disposable test cache"]
    async fn real_small_download_reports_bytes_and_resumes() {
        let root = PathBuf::from(std::env::var("ATELIER_SEETHROUGH_TEST_ROOT").unwrap());
        tokio::fs::create_dir_all(&root).await.unwrap();
        let assets = manifest();
        let a = &assets["layerdifforg/seethroughv0.0.2_layerdiff3d/model_index.json"];
        let path = root.join("model_index.json");
        let state = InstallState::default();
        fetch(a, &path, &state).await.unwrap();
        assert!(image_wash_install::verified(&path, a.size, &a.sha256).await.unwrap());
        let bytes = tokio::fs::read(&path).await.unwrap();
        tokio::fs::write(path.with_extension("part"), &bytes[..32]).await.unwrap();
        tokio::fs::remove_file(&path).await.unwrap();
        state.cancelled.store(true, Ordering::SeqCst);
        assert!(fetch(a, &path, &state).await.is_err());
        assert_eq!(std::fs::metadata(path.with_extension("part")).unwrap().len(), 32);
        state.cancelled.store(false, Ordering::SeqCst);
        fetch(a, &path, &state).await.unwrap();
        let p = state.progress.lock().unwrap();
        assert_eq!((p.received_bytes, p.total_bytes), (a.size, a.size));
        assert_eq!(std::fs::read(&path).unwrap(), bytes);
        println!("SEE_THROUGH_DOWNLOAD_OK {} bytes; resume + cancel + sha256", a.size);
    }
}

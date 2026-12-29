//! First-use setup for the toolbox. Reuse registered runtimes before installing a private copy.
use super::*;
use super::image_upscale_install::{Asset, fetch};
pub use super::image_upscale_install::{InstallState, Progress as InstallProgress};
use sha2::{Digest, Sha256};
use tokio::io::AsyncReadExt;

pub const PROVIDER_ID: &str = "atelier-image-wash";
const DEPTH_FILE: &str = "runtime/frame_guidance/DepthAnythingV2/model/depth_anything_v2_vits.pth";
const DEPTH_SHA: &str = "715fade13be8f229f8a70cc02066f656f2423a59effd0579197bbf57860e1378";
const DEPTH_URL: &str = "https://huggingface.co/depth-anything/Depth-Anything-V2-Small/resolve/main/depth_anything_v2_vits.pth";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Bundle {
    archive: String,
    url: Option<String>,
    sha256: String,
    size_bytes: u64,
    unpacked_bytes: u64,
}

fn private_config_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("image-wash-package.json"))
}

pub fn cache_root() -> Result<PathBuf, String> {
    crate::local_asset_download::active_cache_root().map(|p| p.join("local-models/image-wash"))
        .ok_or_else(|| "请先在设置中选择本地缓存目录，增强组件会下载到该目录。".into())
}

fn depth_only_missing(config: &ComfyConfig) -> bool {
    let missing = package_check_for(config, true).1;
    missing.is_empty() || missing == [format!("ComfyUI/custom_nodes/{}/{DEPTH_FILE}", image_wash::PLUGIN)]
}

pub fn resolve_package(app: &tauri::AppHandle) -> Result<ComfyConfig, String> {
    let mut registered = directories(app)?;
    // An explicit selection also exposes a moved/deleted path instead of silently using another model.
    if let Some(config) = registered.remove(PROVIDER_ID) { return Ok(config); }
    let mut candidates: Vec<_> = registered.into_iter().collect();
    candidates.sort_by(|a, b| a.0.cmp(&b.0));
    let mut configs: Vec<ComfyConfig> = candidates.into_iter().map(|(_, c)| c).collect();
    if let Ok(bytes) = std::fs::read(private_config_path(app)?) {
        if let Ok(config) = serde_json::from_slice::<ComfyConfig>(&bytes) { configs.insert(0, config); }
    }
    if let Ok(root) = cache_root() {
        if let Ok(bytes) = std::fs::read(root.join("runtime.json")) {
            if let Ok(mut config) = serde_json::from_slice::<ComfyConfig>(&bytes) {
                config.root = root.join("runtime").to_string_lossy().into_owned();
                configs.insert(0, config);
            }
        }
    }
    configs.iter().find(|c| package_check_for(c, true).1.is_empty()).cloned()
        .or_else(|| configs.into_iter().find(depth_only_missing))
        .ok_or_else(|| "首次处理时会自动安装本地增强组件。".into())
}

fn validate_bundle(bundle: &Bundle) -> Result<(), String> {
    if bundle.archive.is_empty() || !bundle.archive.ends_with(".zip")
        || bundle.archive.contains(['/', '\\', ':']) || bundle.archive.contains("..")
        || bundle.sha256.len() != 64 || !bundle.sha256.bytes().all(|c| c.is_ascii_hexdigit())
        || bundle.size_bytes == 0 || bundle.unpacked_bytes == 0 {
        return Err("图片增强安装清单无效".into());
    }
    if let Some(url) = bundle.url.as_ref().filter(|s| !s.is_empty()) {
        let url = reqwest::Url::parse(url).map_err(|_| "图片增强下载地址无效")?;
        if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
            return Err("图片增强下载地址必须为 HTTPS".into());
        }
    }
    Ok(())
}

fn bundle_source(app: &tauri::AppHandle) -> Result<(Bundle, Option<PathBuf>), String> {
    let resource = app.path().resource_dir().map_err(|e| e.to_string())?.join("image-wash");
    let mut roots = vec![resource];
    if let Ok(exe) = std::env::current_exe() { if let Some(parent) = exe.parent() { roots.push(parent.join("image-wash")); } }
    #[cfg(debug_assertions)]
    roots.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/image-wash"));
    bundle_from_roots(&roots, include_str!("../../resources/image-wash/manifest.json"))
}

fn bundle_from_roots(roots: &[PathBuf], embedded: &str) -> Result<(Bundle, Option<PathBuf>), String> {
    let mut online = None;
    for root in roots {
        let path = root.join("manifest.json");
        if !path.is_file() { continue; }
        let bundle: Bundle = serde_json::from_slice(&std::fs::read(path).map_err(|e| e.to_string())?)
            .map_err(|e| format!("图片增强安装清单无效：{e}"))?;
        validate_bundle(&bundle)?;
        let archive = root.join(&bundle.archive);
        if archive.is_file() { return Ok((bundle, Some(archive))); }
        if online.is_none() && bundle.url.as_ref().is_some_and(|s| !s.is_empty()) { online = Some(bundle); }
    }
    if let Some(bundle) = online { return Ok((bundle, None)); }
    // A portable EXE can download on a new PC without any resource folders.
    let bundle: Bundle = serde_json::from_str(embedded).map_err(|e| format!("图片增强安装清单无效：{e}"))?;
    validate_bundle(&bundle)?;
    let archive = roots.iter().map(|r| r.join(&bundle.archive)).find(|p| p.is_file());
    if archive.is_none() && bundle.url.as_ref().map_or(true, |s| s.is_empty()) {
        return Err("此版本尚未配置增强组件下载地址，请联系发布者提供支持在线下载的新版。".into());
    }
    Ok((bundle, archive))
}

pub(super) async fn verified(path: &Path, size: u64, hash: &str) -> Result<bool, String> {
    let Ok(mut file) = tokio::fs::File::open(path).await else { return Ok(false) };
    if file.metadata().await.map_err(|e| e.to_string())?.len() != size { return Ok(false); }
    let mut hasher = Sha256::new();
    let mut buffer = vec![0; 1024 * 1024];
    loop {
        let count = file.read(&mut buffer).await.map_err(|e| e.to_string())?;
        if count == 0 { break; }
        hasher.update(&buffer[..count]);
    }
    Ok(hex::encode(hasher.finalize()).eq_ignore_ascii_case(hash))
}

async fn download(url: &str, path: &Path, size: u64, hash: &str, state: &InstallState) -> Result<(), String> {
    let asset = Asset { file: path.file_name().ok_or("下载路径无效")?.to_string_lossy().into_owned(),
        url: url.into(), size, sha256: hash.into() };
    fetch(&asset, path, state).await
}

async fn extract(archive: &Path, target: &Path, expected_bytes: u64, state: &InstallState) -> Result<(), String> {
    state.report("extracting", "正在安装本地增强组件", 0, expected_bytes);
    let mut child = command("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", include_str!("image_wash_extract.ps1")])
        .env("ATELIER_WASH_ARCHIVE", archive).env("ATELIER_WASH_TARGET", target)
        .env("ATELIER_WASH_BYTES", expected_bytes.to_string())
        .stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped())
        .spawn().map_err(|e| format!("无法启动组件安装：{e}"))?;
    let stderr = child.stderr.take().ok_or("无法读取安装日志")?;
    let mut errors = BufReader::new(stderr).lines();
    let mut lines = BufReader::new(child.stdout.take().ok_or("无法读取安装进度")?).lines();
    let mut error = String::new();
    let mut errors_open = true;
    loop {
        tokio::select! {
            line = lines.next_line() => match line.map_err(|e| e.to_string())? {
                Some(line) => { if let Some(n) = line.strip_prefix("WASH_BYTES=").and_then(|n| n.parse::<u64>().ok()) {
                    state.report("extracting", "正在安装本地增强组件", n, expected_bytes);
                } },
                None => break,
            },
            line = errors.next_line(), if errors_open => { if let Ok(Some(line)) = line { if error.len() < 4000 { error.push_str(&line); error.push('\n'); } } else { errors_open = false; } },
        }
    }
    let status = child.wait().await.map_err(|e| e.to_string())?;
    while let Ok(Some(line)) = errors.next_line().await { if error.len() < 4000 { error.push_str(&line); } }
    if !status.success() { return Err(format!("组件安装失败：{error}")); }
    Ok(())
}

async fn prepare(app: &tauri::AppHandle, state: &LocalModelsState, provider_id: &str) -> Result<String, String> {
    let install = &state.wash_install;
    image_wash::check_hardware(&hardware().await)?;
    let candidate = if provider_id == PROVIDER_ID { resolve_package(app).ok() }
        else { directories(app)?.remove(provider_id).filter(depth_only_missing) };
    let config = if let Some(config) = candidate {
        install.report("checking", "正在检查已有本地增强组件", 0, 0);
        if !depth_only_missing(&config) {
            return Err(format!("本地增强模型目录不完整，请重新选择解压后的模型文件夹：{}", config.root));
        }
        config
    } else {
        let (bundle, offline) = bundle_source(app)?;
        let parent = cache_root()?;
        tokio::fs::create_dir_all(&parent).await.map_err(|e| e.to_string())?;
        let disk = sysinfo::Disks::new_with_refreshed_list();
        let canonical = std::fs::canonicalize(&parent).map_err(|e| e.to_string())?;
        let available = disk.iter().filter(|d| std::fs::canonicalize(d.mount_point()).is_ok_and(|p| canonical.starts_with(p)))
            .map(|d| d.available_space()).max().ok_or("无法读取安装磁盘空间")?;
        let needed = bundle.unpacked_bytes.saturating_add((bundle.unpacked_bytes / 10).max(2 * 1024 * 1024 * 1024))
            .saturating_add(if offline.is_none() { bundle.size_bytes } else { 0 });
        if available < needed { return Err(format!("组件安装空间不足，需要 {:.1} GB，可用 {:.1} GB", needed as f64 / 1073741824.0, available as f64 / 1073741824.0)); }
        let target = parent.join("runtime");
        install.progress.lock().map_err(|e| e.to_string())?.root = target.to_string_lossy().into_owned();
        // Extraction rechecks the exact volume and expanded size before writing.
        let archive = if let Some(path) = offline {
            install.report("checking", "正在校验离线安装包", 0, bundle.size_bytes);
            if !verified(&path, bundle.size_bytes, &bundle.sha256).await? { return Err("离线安装包校验失败，请重新获取完整安装包".into()); }
            path
        } else {
            let path = parent.join("downloads").join(&bundle.archive);
            download(bundle.url.as_deref().ok_or("缺少下载地址")?, &path, bundle.size_bytes, &bundle.sha256, install).await?;
            path
        };
        extract(&archive, &target, bundle.unpacked_bytes, install).await?;
        if cache_root()? != parent { return Err("缓存目录已切换，已下载组件保留在原目录，请重新准备。".into()); }
        ComfyConfig { root: target.to_string_lossy().into_owned(), backend: ComputeBackend::Cuda, ..Default::default() }
    };
    let depth = Path::new(&config.root).join(format!("ComfyUI/custom_nodes/{}/{DEPTH_FILE}", image_wash::PLUGIN));
    if !depth.is_file() { download(DEPTH_URL, &depth, 99_218_434, DEPTH_SHA, install).await?; }
    install.report("checking", "正在检测 GPU 与运行环境", 0, 0);
    let missing = package_check_for(&config, true).1;
    if !missing.is_empty() { return Err(format!("图片增强组件不完整：{}", missing.join("、"))); }
    image_wash::check_hardware(&compute::runtime(state, &config, true).await?.hardware)?;
    install.report("checking", "正在启动并验证本地增强服务", 0, 0);
    start(state, config.clone(), None, "image-wash").await?;
    if let Ok(root) = cache_root() {
        if Path::new(&config.root) == root.join("runtime") {
            let tmp = root.join("runtime.tmp");
            tokio::fs::write(&tmp, serde_json::to_vec(&config).map_err(|e| e.to_string())?).await.map_err(|e| e.to_string())?;
            tokio::fs::rename(tmp, root.join("runtime.json")).await.map_err(|e| e.to_string())?;
        }
    }
    let path = private_config_path(app)?;
    let tmp = path.with_extension("tmp");
    tokio::fs::write(&tmp, serde_json::to_vec(&config).map_err(|e| e.to_string())?).await.map_err(|e| e.to_string())?;
    tokio::fs::rename(tmp, path).await.map_err(|e| e.to_string())?;
    install.progress.lock().map_err(|e| e.to_string())?.root = config.root;
    Ok(PROVIDER_ID.into())
}

#[tauri::command]
pub async fn image_wash_install(app: tauri::AppHandle, state: tauri::State<'_, LocalModelsState>, provider_id: Option<String>) -> Result<String, String> {
    let install = &state.wash_install;
    let _guard = install.lock.try_lock().map_err(|_| "本地增强组件正在安装")?;
    let _gpu = state.generation.try_lock().map_err(|_| "请等待当前本地生成完成后再安装组件")?;
    let previous_session = state.runtime.lock().map_err(|e| e.to_string())?.session.clone();
    install.cancelled.store(false, Ordering::SeqCst);
    install.report("checking", "正在准备本地增强组件", 0, 0);
    let result = tokio::select! {
        result = prepare(&app, &state, provider_id.as_deref().unwrap_or(PROVIDER_ID)) => result,
        _ = async { loop { tokio::time::sleep(Duration::from_millis(100)).await; if install.cancelled.load(Ordering::SeqCst) { break; } } } => Err("已停止组件安装，可再次处理以重试".into()),
    };
    if install.cancelled.load(Ordering::SeqCst) {
        let started_here = state.runtime.lock().map_err(|e| e.to_string())?.session != previous_session;
        if started_here { terminate(&state.runtime).await?; }
    }
    match &result {
        Ok(_) => install.report("ready", "本地增强已就绪", 0, 0),
        Err(error) => install.report(if install.cancelled.load(Ordering::SeqCst) { "cancelled" } else { "failed" }, error, 0, 0),
    }
    result
}

#[tauri::command]
pub fn image_wash_install_status(state: tauri::State<'_, LocalModelsState>) -> Result<InstallProgress, String> {
    Ok(state.wash_install.progress.lock().map_err(|e| e.to_string())?.clone())
}

#[tauri::command]
pub fn image_wash_install_cancel(state: tauri::State<'_, LocalModelsState>) {
    state.wash_install.cancelled.store(true, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    #[ignore = "Requires two real enhancement packages and an NVIDIA GPU; uses isolated app settings"]
    fn native_directory_selection_persists_without_flux_and_preserves_valid_settings() {
        let root = std::fs::canonicalize(std::env::var("CANVAS_LOCAL_MODEL_PACKAGE").unwrap()).unwrap();
        let previous = std::fs::canonicalize(std::env::var("ATELIER_WASH_PREVIOUS_ROOT").unwrap()).unwrap();
        assert_ne!(root, previous);
        assert!(!root.join("ComfyUI/models/diffusion_models/flux-2-klein-9b-Q4_K_M.gguf").is_file());
        let mut context = tauri::generate_context!();
        context.config_mut().identifier = format!("com.qiaodoumayi.wash-path-smoke.{}", uuid::Uuid::new_v4().simple());
        let app = tauri::Builder::default().any_thread().manage(LocalModelsState::default()).build(context).unwrap();
        let handle = app.handle();
        let saved = settings_path(handle).unwrap();
        let legacy = private_config_path(handle).unwrap();
        std::fs::write(&legacy, serde_json::to_vec(&ComfyConfig { root: previous.to_string_lossy().into_owned(), ..Default::default() }).unwrap()).unwrap();
        tauri::async_runtime::block_on(local_models_configure(handle.clone(), app.state(), PROVIDER_ID.into(), root.to_string_lossy().into_owned(), Some(ComputeBackend::Cuda), None, Some("image-wash".into()))).unwrap();
        assert_eq!(PathBuf::from(&resolve_package(handle).unwrap().root), root);
        assert_eq!(PathBuf::from(&directories(handle).unwrap()[PROVIDER_ID].root), root);
        let bytes = std::fs::read(&saved).unwrap();
        let invalid = saved.parent().unwrap().join("not-a-model");
        std::fs::create_dir(&invalid).unwrap();
        let error = tauri::async_runtime::block_on(local_models_configure(handle.clone(), app.state(), PROVIDER_ID.into(), invalid.to_string_lossy().into_owned(), Some(ComputeBackend::Cuda), None, Some("image-wash".into()))).unwrap_err();
        assert!(error.contains("模型包不完整"));
        assert_eq!(std::fs::read(&saved).unwrap(), bytes);
        assert_eq!(PathBuf::from(&resolve_package(handle).unwrap().root), root);
        for path in [saved.clone(), legacy] { std::fs::remove_file(path).unwrap(); }
        std::fs::remove_dir(invalid).unwrap();
        std::fs::remove_dir(saved.parent().unwrap()).unwrap();
        println!("WASH_PATH_OK dedicated package accepted; explicit path beats legacy; disk settings reloaded; invalid path preserves settings");
    }

    #[test]
    fn portable_download_uses_embedded_manifest_and_sidecar_override() {
        let manifest = |url: Option<&str>, archive: &str| json!({
            "archive": archive, "url": url, "sha256": "a".repeat(64), "sizeBytes": 10, "unpackedBytes": 20,
        }).to_string();
        let embedded = manifest(Some("https://example.com/embedded.zip"), "embedded.zip");
        let (bundle, offline) = bundle_from_roots(&[], &embedded).unwrap();
        assert_eq!(bundle.url.as_deref(), Some("https://example.com/embedded.zip"));
        assert!(offline.is_none());
        assert!(bundle_from_roots(&[], &manifest(None, "missing.zip")).err().unwrap().contains("下载地址"));

        let root = std::env::temp_dir().join(format!("wash-source-{}", uuid::Uuid::new_v4()));
        let resource = root.join("resources");
        let sidecar = root.join("sidecar");
        std::fs::create_dir_all(&resource).unwrap();
        std::fs::create_dir(&sidecar).unwrap();
        std::fs::write(resource.join("manifest.json"), manifest(None, "old.zip")).unwrap();
        std::fs::write(sidecar.join("manifest.json"), manifest(Some("https://example.com/new.zip"), "new.zip")).unwrap();
        let roots = [resource.clone(), sidecar.clone()];
        let (bundle, offline) = bundle_from_roots(&roots, &embedded).unwrap();
        assert_eq!(bundle.archive, "new.zip");
        assert!(offline.is_none());
        std::fs::write(sidecar.join("new.zip"), b"offline").unwrap();
        let (bundle, offline) = bundle_from_roots(&roots, &embedded).unwrap();
        assert_eq!(bundle.archive, "new.zip");
        assert_eq!(offline.unwrap(), sidecar.join("new.zip"));
        for path in [resource.join("manifest.json"), sidecar.join("manifest.json"), sidecar.join("new.zip")] { std::fs::remove_file(path).unwrap(); }
        for path in [resource, sidecar, root] { std::fs::remove_dir(path).unwrap(); }
    }

    #[tokio::test]
    #[ignore = "Downloads the official 99 MB depth checkpoint and verifies its release hash"]
    async fn depth_download_smoke() {
        let target = PathBuf::from(std::env::var("ATELIER_WASH_DOWNLOAD_TEST_ROOT").expect("test download directory"));
        let path = target.join("depth_anything_v2_vits.pth");
        let state = InstallState::default();
        download(DEPTH_URL, &path, 99_218_434, DEPTH_SHA, &state).await.unwrap();
        assert!(verified(&path, 99_218_434, DEPTH_SHA).await.unwrap());
        println!("WASH_DOWNLOAD_OK bytes=99218434 hash={DEPTH_SHA}");
    }

    #[tokio::test]
    #[ignore = "Extracts a local release bundle and starts its GPU runtime"]
    async fn install_bundle_smoke() {
        let source = PathBuf::from(std::env::var("ATELIER_WASH_TEST_BUNDLE").expect("bundle directory"));
        let target = PathBuf::from(std::env::var("ATELIER_WASH_TEST_TARGET").expect("empty test directory"));
        let bundle: Bundle = serde_json::from_slice(&std::fs::read(source.join("manifest.json")).unwrap()).unwrap();
        validate_bundle(&bundle).unwrap();
        let archive = source.join(&bundle.archive);
        assert!(verified(&archive, bundle.size_bytes, &bundle.sha256).await.unwrap());
        let state = LocalModelsState::default();
        extract(&archive, &target, bundle.unpacked_bytes, &state.wash_install).await.unwrap();
        let config = ComfyConfig { root: target.to_string_lossy().into_owned(), backend: ComputeBackend::Cuda, ..Default::default() };
        assert!(package_check_for(&config, true).1.is_empty());
        assert!(!target.join("ComfyUI/models/diffusion_models").exists());
        let result = start(&state, config, None, "image-wash").await;
        let logs = state.runtime.lock().unwrap().logs.join("\n");
        terminate(&state.runtime).await.unwrap();
        assert!(result.is_ok(), "{result:?}\n{logs}");
        println!("WASH_INSTALL_OK root={} unpacked_bytes={}", target.display(), bundle.unpacked_bytes);
    }

    #[test]
    fn bundle_rejects_unsafe_paths_and_untrusted_downloads() {
        let mut b = Bundle { archive: "wash.zip".into(), url: None, sha256: "a".repeat(64), size_bytes: 10, unpacked_bytes: 20 };
        assert!(validate_bundle(&b).is_ok());
        for name in ["../wash.zip", "C:\\wash.zip", "sub/wash.zip", "wash.exe"] { b.archive = name.into(); assert!(validate_bundle(&b).is_err()); }
        b.archive = "wash.zip".into();
        for url in ["http://host/file", "file:///file", "https://user:password@host/file"] { b.url = Some(url.into()); assert!(validate_bundle(&b).is_err()); }
    }

    #[tokio::test]
    async fn downloaded_file_must_match_size_and_hash() {
        let path = std::env::temp_dir().join(format!("wash-hash-{}", uuid::Uuid::new_v4()));
        tokio::fs::write(&path, b"data").await.unwrap();
        let hash = hex::encode(Sha256::digest(b"data"));
        assert!(verified(&path, 4, &hash).await.unwrap());
        assert!(!verified(&path, 5, &hash).await.unwrap());
        assert!(!verified(&path, 4, &"a".repeat(64)).await.unwrap());
        tokio::fs::remove_file(path).await.unwrap();
    }
}

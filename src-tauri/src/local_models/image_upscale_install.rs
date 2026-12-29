//! Pinned first-use downloads, isolated in the Canvas cache selected by the user.
use super::*;
use futures_util::StreamExt;
use tokio::io::AsyncWriteExt;
use image_wash_install::verified;

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress { pub(super) phase: String, pub(super) message: String, pub(super) received_bytes: u64, pub(super) total_bytes: u64, pub(super) root: String }
#[derive(Default)]
pub struct InstallState { pub(super) lock: AsyncMutex<()>, pub(super) cancelled: AtomicBool, pub(super) progress: Mutex<Progress> }
impl InstallState {
    pub(super) fn report(&self, phase: &str, message: &str, received: u64, total: u64) {
        if let Ok(mut p) = self.progress.lock() { p.phase = phase.into(); p.message = message.into(); p.received_bytes = received; p.total_bytes = total; }
    }
}
#[derive(Deserialize)]
pub(super) struct Asset { pub file: String, pub url: String, pub size: u64, pub sha256: String }
pub(super) fn manifest() -> HashMap<String, Asset> { serde_json::from_str(include_str!("upscale_manifest.json")).expect("embedded upscale manifest") }
pub fn cache_root() -> Result<PathBuf, String> {
    crate::local_asset_download::active_cache_root().map(|p| p.join("local-models/image-upscale"))
        .ok_or_else(|| "请先在设置中选择本地缓存目录，模型会下载到该目录。".into())
}
pub fn resolve_package() -> Result<ComfyConfig, String> {
    let root = cache_root()?;
    let mut config = std::fs::read(root.join("runtime.json")).ok().and_then(|b| serde_json::from_slice::<ComfyConfig>(&b).ok()).unwrap_or_default();
    config.root = root.to_string_lossy().into_owned();
    Ok(config)
}

pub(super) async fn fetch(asset: &Asset, path: &Path, state: &InstallState) -> Result<(), String> {
    let mut builder = reqwest::Client::builder().https_only(true).http1_only()
        .user_agent(concat!("Atelier/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(30)).timeout(Duration::from_secs(180));
    // reqwest 0.11 caches the system proxy for the whole process. Read the current
    // Windows setting when starting a download, including after the user enables it.
    #[cfg(windows)]
    if !["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"].iter()
        .any(|key| std::env::var(key).is_ok_and(|value| !value.trim().is_empty())) {
        builder = builder.no_proxy();
        if let Some(proxy) = crate::resolve_windows_system_proxy_url(&asset.url) {
            builder = builder.proxy(reqwest::Proxy::https(proxy).map_err(|e| e.to_string())?);
        }
    }
    let client = builder.build().map_err(|e| e.to_string())?;
    fetch_with_client(asset, path, state, &client).await
}

async fn fetch_with_client(asset: &Asset, path: &Path, state: &InstallState, client: &reqwest::Client) -> Result<(), String> {
    let mut last_error = String::new();
    for attempt in 0..4 {
        if state.cancelled.load(Ordering::SeqCst) { return Err("已停止下载，再次开始可继续下载".into()); }
        let result = tokio::select! {
            result = fetch_once(asset, path, state, client) => result,
            _ = async { while !state.cancelled.load(Ordering::SeqCst) { tokio::time::sleep(Duration::from_millis(100)).await; } } => return Err("已停止下载，再次开始可继续下载".into()),
        };
        match result {
            Ok(()) => return Ok(()),
            Err(error) => {
                let retryable = ["模型下载失败：", "模型下载中断：", "模型连接超时", "模型下载超时", "模型下载未完成"]
                    .iter().any(|prefix| error.starts_with(prefix));
                if state.cancelled.load(Ordering::SeqCst) { return Err("已停止下载，再次开始可继续下载".into()); }
                if !retryable { return Err(error); }
                last_error = error;
            }
        }
        if attempt < 3 {
            let received = tokio::fs::metadata(path.with_extension("part")).await.map(|m| m.len()).unwrap_or(0);
            state.report("downloading", &format!("{} 连接中断，正在重试（{}/3）", asset.file, attempt + 1), received, asset.size);
            // Keep the stop button responsive during backoff as well as HTTP requests.
            for _ in 0..(5 << attempt) {
                if state.cancelled.load(Ordering::SeqCst) { return Err("已停止下载，再次开始可继续下载".into()); }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
        }
    }
    let host = reqwest::Url::parse(&asset.url).ok().and_then(|url| url.host_str().map(str::to_owned)).unwrap_or_default();
    Err(format!("下载 {} 失败（{}）：{}。请确认这台电脑能访问下载源，或开启可访问该站点的系统代理后重试。已下载内容保留，可继续下载；离线文件可放入：{}", asset.file, host, last_error, path.display()))
}

async fn fetch_once(asset: &Asset, path: &Path, state: &InstallState, client: &reqwest::Client) -> Result<(), String> {
    state.report("checking", &format!("校验 {}", asset.file), 0, asset.size);
    if verified(path, asset.size, &asset.sha256).await? { return Ok(()); }
    tokio::fs::create_dir_all(path.parent().ok_or("下载目录无效")?).await.map_err(|e| e.to_string())?;
    let partial = path.with_extension("part");
    if verified(&partial, asset.size, &asset.sha256).await? { tokio::fs::rename(partial, path).await.map_err(|e| e.to_string())?; return Ok(()); }
    let offset = tokio::fs::metadata(&partial).await.map(|m| m.len()).unwrap_or(0);
    let mut received = if offset < asset.size { offset } else { 0 };
    let mut file = tokio::fs::OpenOptions::new().create(true).write(true).append(received > 0).truncate(received == 0).open(&partial).await.map_err(|e| e.to_string())?;
    let download: Result<(), String> = async {
    while received < asset.size {
        if state.cancelled.load(Ordering::SeqCst) { return Err("已停止下载，再次开始可继续下载".into()); }
        // Short range requests avoid expiring multi-GB CDN streams and preserve completed bytes.
        let end = (received + 8 * 1024 * 1024).min(asset.size) - 1;
        let mut request = client.get(&asset.url);
        // Only Hugging Face needs a cache-busting query for range requests.
        // Preserve publisher URLs, including signed storage links, byte for byte.
        if reqwest::Url::parse(&asset.url).ok().and_then(|url| url.host_str().map(str::to_owned)).as_deref() == Some("huggingface.co") {
            request = request.query(&[("download", "true"), ("atelier_offset", &received.to_string())]);
        }
        let request = request.header(reqwest::header::RANGE, format!("bytes={received}-{end}"));
        let response = tokio::time::timeout(Duration::from_secs(60), request.send()).await.map_err(|_| "模型连接超时，请重试")?
            .map_err(|e| format!("模型下载失败：{}", e.without_url()))?.error_for_status().map_err(|e| {
                let retryable = e.status().is_some_and(|s| s.is_server_error() || matches!(s.as_u16(), 408 | 429));
                format!("{}：{}", if retryable { "模型下载失败" } else { "模型下载地址不可用" }, e.without_url())
            })?;
        let expected = if response.status() == reqwest::StatusCode::PARTIAL_CONTENT {
            if response.headers().get(reqwest::header::CONTENT_RANGE).and_then(|h| h.to_str().ok()) != Some(format!("bytes {received}-{end}/{}", asset.size).as_str()) { return Err("服务器返回的续传位置不正确，请重试".into()); }
            end + 1
        } else {
            // Some small-file hosts ignore Range; restart only this file, then verify the hash.
            if received > 0 { file = tokio::fs::File::create(&partial).await.map_err(|e| e.to_string())?; received = 0; }
            asset.size
        };
        let mut stream = response.bytes_stream();
        state.report("downloading", &format!("下载 {}", asset.file), received, asset.size);
        while let Some(chunk) = tokio::time::timeout(Duration::from_secs(60), stream.next()).await.map_err(|_| "模型下载超时，再次开始可继续下载")? {
            if state.cancelled.load(Ordering::SeqCst) { return Err("已停止下载，再次开始可继续下载".into()); }
            let chunk = chunk.map_err(|e| format!("模型下载中断：{}", e.without_url()))?;
            received += chunk.len() as u64;
            if received > expected { return Err("模型大小与清单不符".into()); }
            file.write_all(&chunk).await.map_err(|e| e.to_string())?;
            state.report("downloading", &format!("下载 {}", asset.file), received, asset.size);
        }
        file.flush().await.map_err(|e| e.to_string())?;
        if received != expected { return Err("模型下载未完成，再次开始可继续下载".into()); }
    }
    Ok(())
    }.await;
    file.flush().await.map_err(|e| e.to_string())?; drop(file);
    download?;
    state.report("checking", &format!("校验 {}", asset.file), received, asset.size);
    if !verified(&partial, asset.size, &asset.sha256).await? {
        // Bad bytes cannot be resumed. Keep all other verified models intact.
        let _ = tokio::fs::remove_file(&partial).await;
        return Err(format!("{} 校验失败，请重新开始下载", asset.file));
    }
    tokio::fs::rename(partial, path).await.map_err(|e| e.to_string())?;
    Ok(())
}

pub(super) async fn unpack(asset: &Asset, target: &Path, downloads: &Path, strip: u8, state: &InstallState) -> Result<(), String> {
    let marker = target.join(format!(".atelier-{}", &asset.sha256[..12]));
    if marker.is_file() { return Ok(()); }
    let archive = downloads.join(&asset.file);
    fetch(asset, &archive, state).await?;
    if asset.file.ends_with(".7z") { fetch(&manifest()["7zr"], &downloads.join("7zr.exe"), state).await?; }
    state.report("extracting", &format!("安装 {}", asset.file), 0, 0);
    let mut child = command("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", include_str!("upscale_extract.ps1")])
        .env("ATELIER_UPSCALE_TARGET", target).env("ATELIER_UPSCALE_ARCHIVE", archive).env("ATELIER_UPSCALE_STRIP", strip.to_string())
        .env("ATELIER_UPSCALE_7ZR", downloads.join("7zr.exe"))
        .stdout(std::process::Stdio::null()).stderr(std::process::Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    // Own and stop the entire extractor tree before acknowledging cancellation on Windows.
    let mut errors = BufReader::new(child.stderr.take().ok_or("安装日志不可用")?).lines();
    let mut error = String::new();
    loop {
        tokio::select! {
            line = errors.next_line() => match line.map_err(|e| e.to_string())? { Some(line) => { if error.len() < 3000 { error.push_str(&line); } }, None => break },
            _ = tokio::time::sleep(Duration::from_millis(100)) => if state.cancelled.load(Ordering::SeqCst) {
                if let Some(pid) = child.id() { let _ = command("taskkill.exe").args(["/PID", &pid.to_string(), "/T", "/F"]).output().await; }
                let _ = child.kill().await; let _ = child.wait().await;
                return Err("已停止组件安装".into());
            }
        }
    }
    if !child.wait().await.map_err(|e| e.to_string())?.success() { return Err(format!("组件安装失败：{error}")); }
    tokio::fs::write(marker, asset.sha256.as_bytes()).await.map_err(|e| e.to_string())?;
    Ok(())
}

async fn prepare(root: &Path, sources: &[ComfyConfig], state: &LocalModelsState, options: &image_upscale::Options) -> Result<ComfyConfig, String> {
    options.validate()?;
    let install = &state.upscale_install;
    let assets = manifest();
    tokio::fs::create_dir_all(root).await.map_err(|e| e.to_string())?;
    let disk = sysinfo::Disks::new_with_refreshed_list();
    let canonical = std::fs::canonicalize(root).map_err(|e| e.to_string())?;
    let available = disk.iter().filter(|d| std::fs::canonicalize(d.mount_point()).is_ok_and(|p| canonical.starts_with(p))).map(|d| d.available_space()).max().ok_or("无法读取缓存磁盘空间")?;
    let mut config = std::fs::read(root.join("runtime.json")).ok().and_then(|b| serde_json::from_slice::<ComfyConfig>(&b).ok()).unwrap_or_default();
    config.root = root.to_string_lossy().into_owned();
    let h = image_upscale_gpu::detect(state, &config).await;
    let backend = image_upscale_gpu::backend_for(&h, options)?;
    let downloads = root.join("downloads");
    if backend == ComputeBackend::Vulkan {
        if available < 256 * 1024 * 1024 { return Err("Vulkan 组件需要至少 256MB 可用缓存空间。".into()); }
        let target = root.join("vulkan");
        if !image_upscale_gpu::ready(root) {
            let _ = tokio::fs::remove_file(target.join(format!(".atelier-{}", &assets["vulkan"].sha256[..12]))).await;
        }
        unpack(&assets["vulkan"], &target, &downloads, 0, install).await?;
        install.report("checking", "检测 AMD Vulkan 显卡", 0, 0);
        image_upscale_gpu::probe(root, true).await?;
        config.backend = backend; config.python.clear();
        save_runtime(root, &config, install).await?;
        return Ok(config);
    }
    let model_bytes: u64 = options.model_files().iter().filter(|f| !root.join("ComfyUI/models").join(f).is_file()).map(|f| assets[f].size).sum();
    let mut candidates = vec![config.clone()];
    if backend == ComputeBackend::Rocm { candidates.push(ComfyConfig { root: config.root.clone(), backend, python: root.join("runtimes/rocm/python_embeded/python.exe").to_string_lossy().into_owned() }); }
    candidates.extend_from_slice(sources);
    config.backend = backend; config.python.clear();
    for mut candidate in candidates {
        candidate.backend = backend;
        if let Ok(runtime) = compute::runtime(state, &candidate, true).await {
            if runtime.hardware.error.is_none() { config.python = runtime.python.to_string_lossy().into_owned(); break; }
        }
    }
    let needs_portable = config.python.is_empty();
    if available < model_bytes + if needs_portable { 12 * 1024_u64.pow(3) } else { 2 * 1024_u64.pow(3) } { return Err("缓存磁盘空间不足，请腾出模型大小加运行环境所需空间后重试（新环境约 12GB）。".into()); }
    if needs_portable {
        let (key, target) = if backend == ComputeBackend::Rocm { ("portable-amd", root.join("runtimes/rocm")) } else { ("portable", root.to_path_buf()) };
        install.report("checking", if backend == ComputeBackend::Rocm { "准备 AMD ROCm 运行环境" } else { "准备 NVIDIA CUDA 运行环境" }, 0, 0);
        unpack(&assets[key], &target, &downloads, 1, install).await?;
        config.python = target.join("python_embeded/python.exe").to_string_lossy().into_owned();
    }
    if backend == ComputeBackend::Rocm || !root.join(format!(".atelier-{}", &assets["portable"].sha256[..12])).is_file() {
        unpack(&assets["comfy"], &root.join("ComfyUI"), &downloads, 1, install).await?;
    }
    if install.cancelled.load(Ordering::SeqCst) { return Err("已停止组件安装".into()); }
    // Validate the driver before downloading multi-GB creative model weights.
    install.report("checking", "检测 GPU 运行环境", 0, 0);
    let runtime = compute::runtime(state, &config, true).await.map_err(|e| if backend == ComputeBackend::Rocm { format!("AMD ROCm 环境未能使用这张显卡，请更新驱动，或切换保真放大使用 Vulkan 兼容加速。{e}") } else { e })?;
    if backend == ComputeBackend::Rocm {
        install.report("checking", "检查 AMD GPU 运算支持", 0, 0);
        // Device enumeration alone does not prove the wheel contains kernels for this card.
        let mut probe = command(&runtime.python);
        probe.env_remove("CUDA_VISIBLE_DEVICES").env_remove("ROCR_VISIBLE_DEVICES").env("HIP_VISIBLE_DEVICES", &runtime.hardware.gpu_uuid)
            .args(["-I", "-c", "import torch; assert torch.version.hip; x=torch.ones((1,3,16,16),device='cuda',dtype=torch.float16); w=torch.ones((3,3,3,3),device='cuda',dtype=torch.float16); y=torch.nn.functional.conv2d(x,w); assert torch.isfinite(y).all().item(); torch.cuda.synchronize(); print('AMD_KERNEL_OK')"]);
        let result = tokio::time::timeout(Duration::from_secs(60), probe.output()).await.map_err(|_| "AMD GPU 运算检测超时，请切换保真放大使用 Vulkan。")?.map_err(|e| e.to_string())?;
        if !result.status.success() || !String::from_utf8_lossy(&result.stdout).contains("AMD_KERNEL_OK") {
            return Err(format!("当前 AMD 显卡或驱动不兼容此创意运行环境，请切换保真放大使用 Vulkan。{}", String::from_utf8_lossy(&result.stderr).chars().take(500).collect::<String>()));
        }
    }
    let custom = root.join("ComfyUI/custom_nodes");
    for (key, target, strip) in [("gguf", custom.join("ComfyUI-GGUF"), 1), ("ultimate", custom.join(image_upscale::TILE_PLUGIN), 1),
        ("ultimate-core", custom.join(format!("{}/repositories/ultimate_sd_upscale", image_upscale::TILE_PLUGIN)), 1), ("wheel", root.join("ComfyUI"), 0)] {
        unpack(&assets[key], &target, &downloads, strip, install).await?;
    }
    let node = custom.join(image_upscale::PLUGIN);
    tokio::fs::create_dir_all(&node).await.map_err(|e| e.to_string())?;
    tokio::fs::write(node.join("__init__.py"), include_str!("upscale_nodes.py")).await.map_err(|e| e.to_string())?;
    for file in options.model_files() {
        if install.cancelled.load(Ordering::SeqCst) { return Err("已停止组件安装".into()); }
        let asset = &assets[&file];
        let path = root.join("ComfyUI/models").join(&file);
        install.report("checking", &format!("检查 {}", asset.file), 0, asset.size);
        if verified(&path, asset.size, &asset.sha256).await? { continue; }
        // Existing packages are read-only sources. Every managed model ends up in this cache.
        let mut copied = false;
        for source in sources {
            let existing = Path::new(&source.root).join("ComfyUI/models").join(&file);
            if verified(&existing, asset.size, &asset.sha256).await? {
                tokio::fs::create_dir_all(path.parent().unwrap()).await.map_err(|e| e.to_string())?;
                install.report("copying", &format!("复用 {} 到当前缓存", asset.file), 0, asset.size);
                let temp = path.with_extension("part");
                tokio::fs::copy(existing, &temp).await.map_err(|e| e.to_string())?;
                if !verified(&temp, asset.size, &asset.sha256).await? { return Err("缓存模型复制校验失败".into()); }
                tokio::fs::rename(temp, &path).await.map_err(|e| e.to_string())?;
                copied = true; break;
            }
        }
        if !copied {
            tokio::select! {
                result = fetch(asset, &path, install) => result?,
                _ = async { while !install.cancelled.load(Ordering::SeqCst) { tokio::time::sleep(Duration::from_millis(100)).await; } } => return Err("已停止下载，再次开始可继续下载".into()),
            }
        }
    }
    if install.cancelled.load(Ordering::SeqCst) { return Err("已停止组件安装".into()); }
    save_runtime(root, &config, install).await?;
    Ok(config)
}

async fn save_runtime(root: &Path, config: &ComfyConfig, install: &InstallState) -> Result<(), String> {
    if install.cancelled.load(Ordering::SeqCst) { return Err("已停止准备，已下载组件保留在当前缓存。".into()); }
    let temp = root.join("runtime.tmp");
    tokio::fs::write(&temp, serde_json::to_vec(&config).map_err(|e| e.to_string())?).await.map_err(|e| e.to_string())?;
    tokio::fs::rename(temp, root.join("runtime.json")).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn image_upscale_install(app: tauri::AppHandle, state: tauri::State<'_, LocalModelsState>, options: image_upscale::Options) -> Result<String, String> {
    let install = &state.upscale_install;
    let _lock = install.lock.try_lock().map_err(|_| "放大组件正在安装")?;
    let _gpu = state.generation.try_lock().map_err(|_| "请等待当前本地生成完成后再准备模型")?;
    let root = cache_root()?;
    install.cancelled.store(false, Ordering::SeqCst);
    install.progress.lock().map_err(|e| e.to_string())?.root = root.to_string_lossy().into_owned();
    install.report("checking", "检查当前缓存中的模型", 0, 0);
    let mut sources: Vec<_> = directories(&app)?.into_iter().collect();
    sources.sort_by(|a, b| a.0.cmp(&b.0));
    let sources: Vec<_> = sources.into_iter().map(|(_, c)| c).collect();
    // Stop only our managed runtime before replacing its own node implementation.
    let node_changed = std::fs::read_to_string(root.join("ComfyUI/custom_nodes/AtelierUpscale/__init__.py")).ok().as_deref() != Some(include_str!("upscale_nodes.py"));
    let using_root = state.runtime.lock().map_err(|e| e.to_string())?.root == root;
    if node_changed && using_root { terminate(&state.runtime).await?; }
    let result = prepare(&root, &sources, &state, &options).await;
    let result = result.and_then(|_| { if cache_root()? != root { Err("缓存目录已切换，请在当前目录重新开始".into()) } else { Ok(root.to_string_lossy().into_owned()) } });
    match &result { Ok(_) => install.report("ready", "本地放大模型已就绪", 0, 0), Err(e) => install.report(if install.cancelled.load(Ordering::SeqCst) { "cancelled" } else { "failed" }, e, 0, 0) }
    result
}
#[tauri::command]
pub fn image_upscale_install_status(state: tauri::State<'_, LocalModelsState>) -> Result<Progress, String> { Ok(state.upscale_install.progress.lock().map_err(|e| e.to_string())?.clone()) }
#[tauri::command]
pub fn image_upscale_install_cancel(state: tauri::State<'_, LocalModelsState>) { state.upscale_install.cancelled.store(true, Ordering::SeqCst); }

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn download_retries_and_resumes_without_accepting_bad_files() {
        use sha2::{Digest, Sha256};
        use tokio::io::AsyncReadExt;
        let root = std::env::temp_dir().join(format!("atelier-upscale-download-{}", uuid::Uuid::new_v4()));
        tokio::fs::create_dir_all(&root).await.unwrap();
        let bytes = b"verified model bytes";
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            for attempt in 0..7 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut request = Vec::new();
                let mut byte = [0];
                while !request.ends_with(b"\r\n\r\n") { socket.read_exact(&mut byte).await.unwrap(); request.push(byte[0]); }
                let request = String::from_utf8(request).unwrap().to_lowercase();
                assert!(request.starts_with("get /model?token=keep%2bthis http/1.1\r\n"), "{request}");
                let start = if matches!(attempt, 2 | 4) { 5 } else { 0 };
                assert!(request.contains(&format!("range: bytes={start}-19\r\n")), "{request}");
                // First fail before a body, then drop the stream after five bytes.
                let response = match attempt {
                    0 => "HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_owned(),
                    3 => "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_owned(),
                    4 | 6 => format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", bytes.len()),
                    _ => { let start = if attempt == 2 { 5 } else { 0 }; format!("HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {}-{}/{}\r\nConnection: close\r\n\r\n", bytes.len() - start, start, bytes.len() - 1, bytes.len()) },
                };
                socket.write_all(response.as_bytes()).await.unwrap();
                if attempt == 1 { socket.write_all(&bytes[..5]).await.unwrap(); }
                if attempt == 2 { socket.write_all(&bytes[5..]).await.unwrap(); }
                if attempt == 4 { socket.write_all(bytes).await.unwrap(); }
                if attempt == 5 { socket.write_all(b"wrong model contents").await.unwrap(); }
                // The last request stalls until the user cancels.
                if attempt == 6 { tokio::time::sleep(Duration::from_secs(5)).await; }
                let _ = socket.shutdown().await;
            }
        });
        let asset = Asset { file: "model.bin".into(), url: format!("http://{address}/model?token=keep%2Bthis"), size: bytes.len() as u64, sha256: hex::encode(Sha256::digest(bytes)) };
        let client = reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(3)).build().unwrap();
        let state = Arc::new(InstallState::default());
        let path = root.join(&asset.file);
        fetch_with_client(&asset, &path, &state, &client).await.unwrap();
        assert_eq!(tokio::fs::read(&path).await.unwrap(), bytes);
        assert!(!path.with_extension("part").exists());
        assert!(fetch_with_client(&asset, &root.join("missing.bin"), &state, &client).await.unwrap_err().starts_with("模型下载地址不可用"));
        let restart = root.join("restart.bin");
        tokio::fs::write(restart.with_extension("part"), &bytes[..5]).await.unwrap();
        fetch_with_client(&asset, &restart, &state, &client).await.unwrap();
        assert_eq!(tokio::fs::read(restart).await.unwrap(), bytes);
        let bad = root.join("bad.bin");
        assert!(fetch_with_client(&asset, &bad, &state, &client).await.unwrap_err().contains("校验失败"));
        assert!(!bad.exists()); assert!(!bad.with_extension("part").exists());
        let cancel_state = state.clone();
        let cancel = tokio::spawn(async move { tokio::time::sleep(Duration::from_millis(300)).await; cancel_state.cancelled.store(true, Ordering::SeqCst); });
        let began = Instant::now();
        assert!(fetch_with_client(&asset, &root.join("cancel.bin"), &state, &client).await.unwrap_err().contains("已停止下载"));
        assert!(began.elapsed() < Duration::from_secs(2));
        cancel.await.unwrap();
        // The server can be stopped once cancellation is acknowledged.
        server.abort();
        tokio::fs::remove_dir_all(root).await.unwrap();
    }
    #[test]
    fn manifest_covers_every_model_and_pins_https_hashes() {
        let assets = manifest();
        for model in ["klein4b", "klein9b"] { for upscaler in ["general", "anime"] {
            let options = image_upscale::Options { model: model.into(), upscaler: upscaler.into(), ..Default::default() };
            for file in options.model_files() { assert!(assets.contains_key(&file)); }
        } }
        for a in assets.values() { assert!(a.url.starts_with("https://")); assert_eq!(a.sha256.len(), 64); assert!(!a.file.contains(['/', '\\'])); assert!(a.size > 0); }
    }

    #[tokio::test]
    #[ignore = "Installs the official Vulkan bundle and runs inference on an actual GPU"]
    async fn vulkan_gpu_smoke() {
        use image::GenericImageView;
        let root = PathBuf::from(std::env::var("ATELIER_UPSCALE_TEST_ROOT").unwrap());
        let output = PathBuf::from(std::env::var("ATELIER_UPSCALE_TEST_OUTPUT").unwrap());
        let input = std::fs::read(std::env::var("ATELIER_UPSCALE_TEST_IMAGE").unwrap()).unwrap();
        let assets = manifest(); let state = LocalModelsState::default();
        unpack(&assets["vulkan"], &root.join("vulkan"), &root.join("downloads"), 0, &state.upscale_install).await.unwrap();
        assert!(image_upscale_gpu::ready(&root));
        let h = image_upscale_gpu::probe(&root, false).await.unwrap();
        println!("VULKAN_DEVICE={}", h.gpu_name);
        let source = image::load_from_memory(&input).unwrap();
        for model in ["anime", "general"] {
            let request: GenerateRequest = serde_json::from_value(json!({"providerId": image_upscale::PROVIDER_ID, "requestId": uuid::Uuid::new_v4().to_string(), "prompt":"", "images":[format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(&input))], "ratio":"auto", "resolution":"2k", "model":"image-upscale", "imageUpscale":{"engine":"faithful", "scale":"2x", "upscaler":model}})).unwrap();
            let values = Mutex::new(Vec::new()); let started = Instant::now();
            let bytes = image_upscale_gpu::run(&state, &root, &request, Arc::new(AtomicBool::new(false)), &request.request_id, |value, message| { values.lock().unwrap().push(value); println!("{value}% {message}"); }).await.unwrap();
            assert_eq!(image::load_from_memory(&bytes).unwrap().dimensions(), (source.width() * 2, source.height() * 2));
            assert!(values.lock().unwrap().iter().any(|v| *v > 20 && *v < 94));
            assert!(state.runtime.lock().unwrap().child.is_none());
            assert!(!root.join("vulkan/jobs").join(&request.request_id).exists());
            std::fs::write(output.join(format!("vulkan-{model}.png")), bytes).unwrap();
            println!("VULKAN_OK model={model} seconds={:.2}", started.elapsed().as_secs_f32());
            let cancelled = Arc::new(AtomicBool::new(false)); let cancel = cancelled.clone();
            let error = image_upscale_gpu::run(&state, &root, &request, cancelled, &request.request_id, |value, _| { if value == 20 { cancel.store(true, Ordering::SeqCst); } }).await.unwrap_err();
            assert!(error.contains("取消"));
            assert!(state.runtime.lock().unwrap().child.is_none());
            assert!(!root.join("vulkan/jobs").join(&request.request_id).exists());
            println!("VULKAN_CANCEL_OK model={model}");
        }
    }

    #[tokio::test]
    #[ignore = "Downloads/resumes the official anime model with pinned SHA-256"]
    async fn download_resume_smoke() {
        let root = PathBuf::from(std::env::var("ATELIER_UPSCALE_TEST_ROOT").unwrap());
        tokio::fs::create_dir_all(&root).await.unwrap();
        let assets = manifest(); let asset = &assets["upscale_models/RealESRGAN_x4plus_anime_6B.pth"];
        let path = root.join("resume-anime.pth");
        let sample = reqwest::get(&asset.url).await.unwrap().bytes().await.unwrap();
        tokio::fs::write(path.with_extension("part"), &sample[..8192]).await.unwrap();
        fetch(asset, &path, &InstallState::default()).await.unwrap();
        assert!(verified(&path, asset.size, &asset.sha256).await.unwrap());
        println!("UPSCALE_RESUME_OK {}", path.display());
    }

    #[tokio::test]
    #[ignore = "Installs a pinned runtime into the specified test cache and runs real GPU inference"]
    async fn install_and_gpu_smoke() {
        let root = PathBuf::from(std::env::var("ATELIER_UPSCALE_TEST_ROOT").unwrap());
        let state = std::sync::Arc::new(LocalModelsState::default());
        let monitor_state = state.clone();
        let monitor = tokio::spawn(async move {
            let mut previous = String::new();
            loop {
                let p = monitor_state.upscale_install.progress.lock().unwrap().clone();
                let message = format!("{} {} {}%", p.phase, p.message, p.received_bytes * 100 / p.total_bytes.max(1));
                if message != previous { println!("UPSCALE_PREPARE {message}"); previous = message; }
                tokio::time::sleep(Duration::from_secs(2)).await;
            }
        });
        let source = std::env::var("ATELIER_UPSCALE_TEST_SOURCE").ok().map(|root| ComfyConfig { root, ..Default::default() }).into_iter().collect::<Vec<_>>();
        let faithful_only = std::env::var_os("ATELIER_UPSCALE_TEST_FAITHFUL_ONLY").is_some();
        let options = image_upscale::Options { engine: if faithful_only { "faithful" } else { "creative" }.into(), upscaler: "anime".into(), seed: 42, ..Default::default() };
        let config = prepare(&root, &source, &state, &options).await.unwrap();
        monitor.abort();
        if std::env::var_os("ATELIER_UPSCALE_TEST_INSTALL_ONLY").is_some() { println!("UPSCALE_INSTALL_OK {}", root.display()); return; }
        tokio::fs::create_dir_all(root.join("ComfyUI/input")).await.unwrap();
        let input = std::env::var("ATELIER_UPSCALE_TEST_IMAGE").unwrap();
        let input_dimensions = image::image_dimensions(&input).unwrap();
        let expected_dimensions = image_upscale::target(input_dimensions.0, input_dimensions.1, &options.scale).unwrap();
        tokio::fs::copy(input, root.join("ComfyUI/input/atelier-test.jpg")).await.unwrap();
        let result: Result<(), String> = async {
            let port = start(&state, config, None, "image-upscale").await?;
            println!("UPSCALE_GPU_PORT={port}");
            for engine in if faithful_only { &["faithful"][..] } else { &["faithful", "creative"][..] } {
                let task = uuid::Uuid::new_v4().to_string();
                let o = image_upscale::Options { engine: (*engine).into(), ..options.clone() };
                let mut graph = image_upscale::graph(&["atelier-test.jpg".into()], Some(&o), None)?;
                graph["save"]["inputs"]["filename_prefix"] = json!(format!("atelier-test/{engine}"));
                // Retain the unconstrained redraw only in this test to measure the protection step.
                if *engine == "creative" { graph["raw_test"] = node("SaveImage", json!({"images": ["redraw", 0], "filename_prefix": "atelier-test/raw"})); }
                let began = Instant::now();
                json_request(port, "/prompt", Some(json!({"prompt": graph, "prompt_id": task}))).await?;
                loop {
                    if began.elapsed() > Duration::from_secs(1800) { return Err("GPU test timed out".into()); }
                    let history = json_request(port, &format!("/history/{task}"), None).await?;
                    let record = &history[&task];
                    if record["status"]["status_str"] == "error" { return Err(record["status"]["messages"].to_string()); }
                    if record["status"]["completed"] == true {
                        let media = &record["outputs"]["save"]["images"][0];
                        let p = output_path(&root, media["filename"].as_str().ok_or("No output")?, media["subfolder"].as_str().unwrap_or(""))?;
                        let dimensions = image::image_dimensions(&p).map_err(|e| e.to_string())?;
                        if dimensions != expected_dimensions { return Err(format!("Wrong dimensions: {dimensions:?}, expected: {expected_dimensions:?}")); }
                        println!("UPSCALE_GPU_OK engine={engine} seconds={} output={} progress={:?}", began.elapsed().as_secs(), p.display(), state.runtime.lock().unwrap().upscale_progress);
                        break;
                    }
                    tokio::time::sleep(Duration::from_secs(2)).await;
                }
            }
            Ok(())
        }.await;
        let logs = state.runtime.lock().unwrap().logs.join("\n");
        std::fs::write(root.join("gpu-test.log"), &logs).unwrap();
        terminate(&state.runtime).await.unwrap();
        if let Err(error) = result { panic!("{error}\n{logs}"); }
    }
}

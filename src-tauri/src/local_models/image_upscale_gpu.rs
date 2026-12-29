//! AMD discovery and the small Vulkan super-resolution path for older Radeon cards.
use super::*;
use image::{DynamicImage, GenericImageView, ImageEncoder};

const EXE: &str = "vulkan/realesrgan-ncnn-vulkan.exe";
const FILES: &[&str] = &[EXE, "vulkan/vcomp140.dll", "vulkan/models/realesrgan-x4plus.bin", "vulkan/models/realesrgan-x4plus.param", "vulkan/models/realesrgan-x4plus-anime.bin", "vulkan/models/realesrgan-x4plus-anime.param"];
pub fn ready(root: &Path) -> bool { FILES.iter().all(|p| root.join(p).is_file()) }

fn bundled_rocm_candidate(name: &str) -> bool {
    let name = name.to_lowercase();
    // The pinned portable is ROCm 7.2.1 (gfx1100/1101/1200/1201 and Ryzen AI), not
    // ROCm 10's broader multiarch package. Installed runtimes are probed separately.
    ["rx ", "radeon pro w", "radeon ai pro r"].iter().any(|prefix| name.split(prefix).nth(1)
        .and_then(|s| s.chars().take_while(char::is_ascii_digit).collect::<String>().parse::<u32>().ok())
        .is_some_and(|n| (7700..8000).contains(&n) || (9000..10000).contains(&n))) || ["8060s", "8050s", "890m", "880m"].iter().any(|s| name.contains(s))
}
pub fn creative_supported(h: &Hardware) -> bool {
    matches!(h.backend, ComputeBackend::Cuda | ComputeBackend::Rocm) || bundled_rocm_candidate(&h.gpu_name) || h.gpu_name.to_lowercase().contains("nvidia")
}
pub fn backend_for(h: &Hardware, o: &image_upscale::Options) -> Result<ComputeBackend, String> {
    if let Some(error) = &h.error { return Err(error.clone()); }
    if h.backend == ComputeBackend::Cuda || h.gpu_name.to_lowercase().contains("nvidia") { return Ok(ComputeBackend::Cuda); }
    if !o.redraw() { return Ok(ComputeBackend::Vulkan); }
    if creative_supported(h) { return Ok(ComputeBackend::Rocm); }
    Err("这张 A 卡使用 Vulkan 兼容加速，请选择保真放大；创意放大需要兼容的 ROCm 显卡与驱动。".into())
}

pub async fn detect(state: &LocalModelsState, config: &ComfyConfig) -> Hardware {
    let root = Path::new(&config.root);
    if root.join("runtime.json").is_file() && config.backend != ComputeBackend::Vulkan {
        if let Ok(runtime) = compute::runtime(state, config, false).await {
            if runtime.hardware.error.is_none() { return runtime.hardware; }
        }
    }
    let nvidia = hardware().await;
    if nvidia.error.is_none() { return nvidia; }
    let script = "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); ConvertTo-Json -Compress -InputObject @(Get-CimInstance Win32_VideoController | Where-Object { $_.PNPDeviceID -like '*VEN_1002*' } | ForEach-Object { @{ gpuName=$_.Name; driver=$_.DriverVersion } })";
    let rows = match tokio::time::timeout(Duration::from_secs(15), command("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", script]).output()).await {
        Ok(Ok(out)) if out.status.success() => serde_json::from_slice::<Vec<Hardware>>(&out.stdout).unwrap_or_default(),
        _ => vec![],
    };
    if let Some(mut amd) = rows.into_iter().max_by_key(|h| (bundled_rocm_candidate(&h.gpu_name), h.gpu_name.contains(" RX "))) {
        if ready(root) {
            if let Ok(mut gpu) = probe(root, true).await { gpu.ram_gib = nvidia.ram_gib; return gpu; }
        }
        amd.backend = if bundled_rocm_candidate(&amd.gpu_name) { ComputeBackend::Rocm } else { ComputeBackend::Vulkan };
        amd.ram_gib = nvidia.ram_gib;
        // Win32_VideoController.AdapterRAM is a 32-bit value; don't report it as 8/16 GB VRAM.
        return amd;
    }
    Hardware { error: Some("未检测到可用的 NVIDIA / AMD 显卡，请安装显卡厂商驱动后重新检测。".into()), ..Default::default() }
}

fn vulkan_device(log: &str, amd_only: bool) -> Result<Hardware, String> {
    let mut devices = HashMap::new();
    for line in log.lines() {
        if let Some((device, _)) = line.strip_prefix('[').and_then(|s| s.split_once(']')) {
            if let Some((index, name)) = device.split_once(' ') {
                if let Ok(index) = index.parse::<u32>() { devices.insert(index, name.to_string()); }
            }
        }
    }
    let (index, name) = devices.into_iter().filter(|(_, name)| {
        let lower = name.to_lowercase();
        !["llvmpipe", "lavapipe", "swiftshader", "software", "microsoft"].iter().any(|s| lower.contains(s)) &&
            (!amd_only || lower.contains("amd") || lower.contains("radeon"))
    }).max_by_key(|(index, name)| (name.contains("Radeon RX") || name.contains("Radeon Pro"), name.contains("AMD") || name.contains("Radeon"), name.contains("NVIDIA"), std::cmp::Reverse(*index)))
        .ok_or("Vulkan 未识别到可用显卡，请更新 AMD 显卡驱动；不会自动改用 CPU 推理。")?;
    Ok(Hardware { backend: ComputeBackend::Vulkan, gpu_name: name, gpu_uuid: index.to_string(), ..Default::default() })
}
pub async fn probe(root: &Path, amd_only: bool) -> Result<Hardware, String> {
    // An invalid GPU id asks ncnn to enumerate devices, then exit before loading weights.
    let output = tokio::time::timeout(Duration::from_secs(20), command(root.join(EXE))
        .args(["-i", "__atelier_probe__.png", "-o", "__atelier_probe_out__.png", "-g", "999"]).current_dir(root.join("vulkan")).output())
        .await.map_err(|_| "Vulkan 显卡检测超时")?.map_err(|e| format!("Vulkan 运行环境无法启动：{e}"))?;
    vulkan_device(&String::from_utf8_lossy(&output.stderr), amd_only)
}

fn resized(image: &DynamicImage, width: u32, height: u32) -> Result<DynamicImage, String> {
    if image.dimensions() == (width, height) { return Ok(image.clone()); }
    let mut target = DynamicImage::new_rgba8(width, height);
    fast_image_resize::Resizer::new().resize(image, &mut target, &fast_image_resize::ResizeOptions::new()
        .resize_alg(fast_image_resize::ResizeAlg::Convolution(fast_image_resize::FilterType::Lanczos3))).map_err(|e| e.to_string())?;
    Ok(target)
}
fn finish(original: DynamicImage, output: &Path, o: &image_upscale::Options, cancelled: &AtomicBool) -> Result<Vec<u8>, String> {
    let (width, height) = image_upscale::target(original.width(), original.height(), &o.scale)?;
    let mut reader = image::ImageReader::open(output).map_err(|e| e.to_string())?;
    let mut limits = image::Limits::default(); limits.max_alloc = Some(1024 * 1024 * 1024); reader.limits(limits);
    let result = reader.decode().map_err(|e| format!("无法读取 Vulkan 放大结果：{e}"))?;
    if result.dimensions() != (original.width() * 4, original.height() * 4) { return Err("Vulkan 输出尺寸异常，请更新驱动后重试。".into()); }
    let original = resized(&original, width, height)?.into_rgba8();
    let mut result = resized(&DynamicImage::ImageRgba8(result.into_rgba8()), width, height)?.into_rgba8();
    let strength = o.strength * if o.optimization == "fidelity" { 0.75 } else { 1.0 };
    for (p, reference) in result.pixels_mut().zip(original.pixels()) {
        for c in 0..3 { p[c] = (reference[c] as f64 * (1.0 - strength) + p[c] as f64 * strength).round() as u8; }
        p[3] = reference[3];
    }
    if cancelled.load(Ordering::SeqCst) { return Err("已取消本地生成".into()); }
    let sharp = o.detail * 0.35 + if o.optimization == "deblur" { 0.15 } else { 0.0 };
    if sharp > 0.0 || o.optimization == "denoise" {
        let smooth = image::imageops::fast_blur(&result, 1.0);
        for (p, blur) in result.pixels_mut().zip(smooth.pixels()) {
            for c in 0..3 {
                let residual = p[c] as f64 - blur[c] as f64;
                p[c] = (p[c] as f64 + residual.clamp(-20.4, 20.4) * sharp - if o.optimization == "denoise" { residual.clamp(-5.1, 5.1) * 0.3 } else { 0.0 }).round().clamp(0.0, 255.0) as u8;
            }
        }
    }
    if cancelled.load(Ordering::SeqCst) { return Err("已取消本地生成".into()); }
    let mut bytes = Vec::new();
    image::codecs::png::PngEncoder::new_with_quality(&mut bytes, image::codecs::png::CompressionType::Fast, image::codecs::png::FilterType::Adaptive)
        .write_image(result.as_raw(), width, height, image::ExtendedColorType::Rgba8).map_err(|e| e.to_string())?;
    if bytes.len() > 100 * 1024 * 1024 { return Err("输出图片超过 100MiB".into()); }
    Ok(bytes)
}

pub async fn run(state: &LocalModelsState, root: &Path, request: &GenerateRequest, cancelled: Arc<AtomicBool>, id: &str, progress: impl Fn(u8, &str)) -> Result<Vec<u8>, String> {
    let o = request.image_upscale.clone().ok_or("缺少放大参数")?;
    o.validate()?;
    if o.redraw() { return Err("Vulkan 兼容模式仅支持保真放大，请关闭创意重绘。".into()); }
    if request.images.len() != 1 || request.mask.is_some() { return Err("图像放大需要一张完整图片".into()); }
    if !ready(root) { return Err("Vulkan 组件不完整，请重新开始以修复缓存。".into()); }
    let gpu = probe(root, false).await?;
    let (header, data) = request.images[0].split_once(',').ok_or("参考图必须为图片 Data URL")?;
    if !["data:image/png;base64", "data:image/jpeg;base64", "data:image/webp;base64"].contains(&header) || data.len() > 48 * 1024 * 1024 { return Err("请选择 36MiB 以内的 PNG、JPEG 或 WebP 图片".into()); }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| "参考图 Base64 无效")?;
    let dimensions = image::ImageReader::new(std::io::Cursor::new(&bytes)).with_guessed_format().map_err(|e| e.to_string())?.into_dimensions().map_err(|e| e.to_string())?;
    image_upscale::target(dimensions.0, dimensions.1, &o.scale)?;
    let directory = root.join("vulkan/jobs").join(id);
    tokio::fs::create_dir_all(&directory).await.map_err(|e| e.to_string())?;
    let input = directory.join("input.png"); let output = directory.join("output.png");
    let result = async {
        let file = input.clone();
        let original = tokio::task::spawn_blocking(move || -> Result<DynamicImage, String> {
            let original = DynamicImage::ImageRgba8(image::load_from_memory(&bytes).map_err(|e| e.to_string())?.into_rgba8());
            original.to_rgb8().save(&file).map_err(|e| e.to_string())?; Ok(original)
        }).await.map_err(|e| e.to_string())??;
        if cancelled.load(Ordering::SeqCst) { return Err("已取消本地生成".into()); }
        let _lifecycle = state.lifecycle.lock().await;
        terminate(&state.runtime).await?;
        let mut child = command(root.join(EXE)).arg("-i").arg(&input).arg("-o").arg(&output)
            .arg("-m").arg(root.join("vulkan/models")).args(["-n", if o.upscaler == "anime" { "realesrgan-x4plus-anime" } else { "realesrgan-x4plus" }, "-s", "4", "-g", &gpu.gpu_uuid, "-j", "1:1:1"])
            .current_dir(root.join("vulkan")).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::piped()).spawn().map_err(|e| format!("启动 Vulkan 失败：{e}"))?;
        let mut lines = BufReader::new(child.stderr.take().ok_or("Vulkan 日志不可用")?).lines();
        let mut ended = false; let started = Instant::now(); let mut last = 20;
        state.stop_requested.store(false, Ordering::SeqCst);
        *state.runtime.lock().map_err(|e| e.to_string())? = Runtime { root: root.into(), child: Some(child), session: id.into(), ready: true, logs: vec![format!("GPU：{} · Vulkan", gpu.gpu_name)], ..Default::default() };
        drop(_lifecycle);
        progress(20, &format!("{} · Vulkan 分块放大", gpu.gpu_name));
        loop {
            tokio::select! {
                line = lines.next_line(), if !ended => match line.map_err(|e| e.to_string())? {
                    Some(line) => {
                        if let Some(percent) = line.trim().strip_suffix('%').and_then(|s| s.parse::<f64>().ok()).filter(|p| p.is_finite() && (0.0..=100.0).contains(p)) {
                            let value = 20 + (percent * 0.70) as u8;
                            if value > last { last = value; progress(value, "Vulkan 正在放大细节…"); }
                        }
                        let mut r = state.runtime.lock().map_err(|e| e.to_string())?;
                        r.logs.push(line); if r.logs.len() > 80 { r.logs.remove(0); }
                    },
                    None => ended = true,
                },
                _ = tokio::time::sleep(Duration::from_millis(100)) => {
                    if cancelled.load(Ordering::SeqCst) || state.stop_requested.load(Ordering::SeqCst) {
                        terminate(&state.runtime).await?; return Err("已取消本地生成".into());
                    }
                    if started.elapsed() > Duration::from_secs(3600) { terminate(&state.runtime).await?; return Err("Vulkan 放大超时，请降低输出尺寸或更新驱动。".into()); }
                    let mut r = state.runtime.lock().map_err(|e| e.to_string())?;
                    let child = r.child.as_mut().ok_or("本地放大进程已停止")?;
                    if let Some(exit) = child.try_wait().map_err(|e| e.to_string())? {
                        r.child = None; r.ready = false;
                        if !exit.success() { return Err(format!("Vulkan 放大失败，请检查驱动或显存：{}", r.logs.iter().rev().take(8).cloned().collect::<Vec<_>>().join("\n"))); }
                        break;
                    }
                }
            }
        }
        progress(94, "正在对齐输出尺寸与透明通道…");
        let output = output.clone(); let cancellation = cancelled.clone();
        let bytes = tokio::task::spawn_blocking(move || finish(original, &output, &o, &cancellation)).await.map_err(|e| e.to_string())??;
        if cancelled.load(Ordering::SeqCst) { return Err("已取消本地生成".into()); }
        progress(97, "GPU 放大完成"); Ok(bytes)
    }.await;
    if result.is_err() { terminate(&state.runtime).await?; }
    for p in [&input, &output] { let _ = tokio::fs::remove_file(p).await; }
    let _ = tokio::fs::remove_dir(directory).await;
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn routes_radeon_generations_without_cpu_fallback() {
        for name in ["AMD Radeon RX 580", "Radeon RX Vega", "AMD Radeon RX 5700 XT", "AMD Radeon RX 6600", "AMD Radeon Pro W6800", "AMD Radeon RX 7600"] { assert!(!bundled_rocm_candidate(name)); }
        for name in ["AMD Radeon RX 7700", "AMD Radeon RX 7900 XTX", "AMD Radeon RX 9070 XT", "AMD Radeon Pro W7900"] { assert!(bundled_rocm_candidate(name)); }
        let h = Hardware { backend: ComputeBackend::Vulkan, gpu_name: "AMD Radeon RX 580".into(), ..Default::default() };
        assert!(backend_for(&h, &image_upscale::Options::default()).is_err());
        let o = image_upscale::Options { engine: "faithful".into(), ..Default::default() };
        assert_eq!(backend_for(&h, &o).unwrap(), ComputeBackend::Vulkan);
        let o = image_upscale::Options { creativity: -10, optimization: "repair".into(), ..Default::default() };
        assert_eq!(backend_for(&h, &o).unwrap(), ComputeBackend::Vulkan);
        let modern = Hardware { backend: ComputeBackend::Rocm, gpu_name: "AMD Radeon RX 9070 XT".into(), ..Default::default() };
        assert_eq!(backend_for(&modern, &image_upscale::Options::default()).unwrap(), ComputeBackend::Rocm);
        let log = "[0 Intel UHD] queueC=1\n[1 AMD Radeon RX 580] queueC=1\n[1 AMD Radeon RX 580] fp16=1\n[2 llvmpipe] queueC=1";
        assert_eq!(vulkan_device(log, true).unwrap().gpu_uuid, "1");
        assert_eq!(vulkan_device("[0 Intel UHD] queueC=1\n[1 AMD Radeon R9 390] queueC=1", false).unwrap().gpu_uuid, "1");
        assert!(vulkan_device("[0 llvmpipe] queueC=1", false).is_err());
        assert!(vulkan_device("[0 Intel UHD] queueC=1", true).is_err());
    }

    #[test]
    fn output_preserves_size_alpha_and_cancellation() {
        let output = std::env::temp_dir().join(format!("upscale-vulkan-{}.png", uuid::Uuid::new_v4()));
        let original = DynamicImage::ImageRgba8(image::RgbaImage::from_fn(8, 8, |x, _| image::Rgba([40, 80, 120, (x * 30) as u8])));
        image::RgbImage::from_pixel(32, 32, image::Rgb([90, 100, 130])).save(&output).unwrap();
        let o = image_upscale::Options { engine: "faithful".into(), scale: "1x".into(), strength: 0.0, ..Default::default() };
        let bytes = finish(original.clone(), &output, &o, &AtomicBool::new(false)).unwrap();
        assert_eq!(image::load_from_memory(&bytes).unwrap().into_rgba8(), original.to_rgba8());
        let o = image_upscale::Options { scale: "2x".into(), strength: 1.0, ..o };
        let result = image::load_from_memory(&finish(original.clone(), &output, &o, &AtomicBool::new(false)).unwrap()).unwrap();
        assert_eq!(result.dimensions(), (16, 16));
        assert_eq!(result.get_pixel(0, 0)[3], 0);
        assert!(finish(original, &output, &o, &AtomicBool::new(true)).unwrap_err().contains("取消"));
        std::fs::remove_file(output).unwrap();
    }
}

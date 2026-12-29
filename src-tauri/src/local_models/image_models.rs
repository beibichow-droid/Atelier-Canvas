//! Downloaded Qwen 2.1 / Turbo and MOSS adapters; share the existing GPU queue.
use super::*;

pub const IDS: &[&str] = &["qwen-image-2.1", "qwen-image-2.1-turbo", "moss-image"];
const TURBO_SIGMAS: &str = "1.0,0.978453,0.95418,0.926626,0.89508,0.845148,0.704534,0.414568,0.0";

#[derive(Clone, Serialize, Deserialize)]
pub struct Model {
    id: String,
    label: String,
    diffusion: String,
    encoder: String,
    vae: String,
    #[serde(default)]
    vision: Option<String>,
}

#[derive(Deserialize)]
struct Manifest { source: String, cli: String, models: Vec<Model> }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStatus { #[serde(flatten)] model: Model, missing_files: Vec<String> }

fn manifest(root: &Path) -> Result<Manifest, String> {
    let bytes = std::fs::read(root.join("canvas-image-models/manifest.json"))
        .map_err(|_| "请在本地模型设置中检测并关联 Qwen / MOSS 模型目录")?;
    serde_json::from_slice(&bytes).map_err(|e| format!("本地图片模型配置损坏：{e}"))
}

fn missing(root: &Path, manifest: &Manifest, model: &Model) -> Vec<String> {
    let mut files = vec![PathBuf::from(&model.diffusion), PathBuf::from(&model.encoder), PathBuf::from(&model.vae)];
    if let Some(vision) = &model.vision { files.push(vision.into()); }
    if model.id == "moss-image" {
        files.push(root.join("canvas-image-models/extra-model-paths.json"));
        for file in ["__init__.py", "nodes.py", "loaders.py", "model.py", "text_encoder.py", "hf.py"] {
            files.push(root.join("ComfyUI/custom_nodes/moss-image").join(file));
        }
    } else {
        files.push(manifest.cli.clone().into());
        for (role, file) in [("diffusion", Some(&model.diffusion)), ("encoder", Some(&model.encoder)), ("vae", Some(&model.vae)), ("vision", model.vision.as_ref())] {
            if let Some(file) = file { files.push(Path::new(&manifest.source).join(".canvas-local-models/weights").join(&model.id).join(alias_name(role, file))); }
        }
        if let Some(dir) = Path::new(&manifest.cli).parent() {
            for file in ["ggml.dll", "ggml-base.dll", "ggml-cuda.dll", "cudart64_12.dll", "cublas64_12.dll", "cublasLt64_12.dll"] { files.push(dir.join(file)); }
        }
    }
    files.into_iter().filter(|p| !p.is_file()).map(|p| p.to_string_lossy().into_owned()).collect()
}

pub fn status(root: &Path) -> (String, Vec<ModelStatus>, Option<String>) {
    if !root.join("canvas-image-models/manifest.json").exists() { return (String::new(), vec![], None); }
    match manifest(root) {
        Ok(m) => {
            let models = m.models.iter().map(|model| ModelStatus { model: model.clone(), missing_files: missing(root, &m, model) }).collect();
            (m.source, models, None)
        }
        Err(e) => (String::new(), vec![], Some(e)),
    }
}

fn selected(root: &Path, id: &str) -> Result<(Manifest, Model), String> {
    let m = manifest(root)?;
    let model = m.models.iter().find(|model| model.id == id).cloned().ok_or("此本地图片模型尚未关联")?;
    let files = missing(root, &m, &model);
    if !files.is_empty() { return Err(format!("{} 缺少：{}", model.label, files.join("、"))); }
    Ok((m, model))
}

pub fn validate(request: &GenerateRequest) -> Result<(), String> {
    if request.prompt.trim().is_empty() { return Err("请填写图片提示词".into()); }
    if request.model == "moss-image" && (!request.images.is_empty() || request.mask.is_some()) {
        return Err("MOSS Image 当前工作流仅支持文生图，请断开参考图；图片编辑请选择 Qwen Image 2.1 或 Turbo".into());
    }
    if request.images.len() > 10 { return Err("本地 Qwen 最多支持 10 张参考图".into()); }
    if request.mask.is_some() && request.images.is_empty() { return Err("蒙版编辑需要一张原图".into()); }
    dimensions(&request.ratio, &request.resolution, None)?;
    Ok(())
}

fn dimensions(ratio: &str, resolution: &str, original: Option<(u32, u32)>) -> Result<(u32, u32), String> {
    let long = match resolution { "1K" => 1024u32, "2K" => 2048, _ => return Err("本地图片模型支持 1K / 2K".into()) };
    let (w, h) = match ratio {
        "Auto" => original.unwrap_or((1, 1)), "1:1" => (1, 1), "16:9" => (16, 9), "9:16" => (9, 16),
        "4:3" => (4, 3), "3:4" => (3, 4), "3:2" => (3, 2), "2:3" => (2, 3), "21:9" => (21, 9),
        _ => return Err("本地图片模型不支持此比例".into()),
    };
    if w == 0 || h == 0 { return Err("原图尺寸无效".into()); }
    let round = |n: u32| (((long as f64 * n as f64 / w.max(h) as f64 / 32.0).round() as u32) * 32).max(32);
    Ok((round(w), round(h)))
}

pub fn moss_graph(root: &Path, request: &GenerateRequest, seed: u64) -> Result<Value, String> {
    validate(request)?;
    let (_, model) = selected(root, "moss-image")?;
    Ok(moss_graph_for(request, &model, seed)?)
}

fn moss_graph_for(request: &GenerateRequest, model: &Model, seed: u64) -> Result<Value, String> {
    let (width, height) = dimensions(&request.ratio, &request.resolution, None)?;
    let name = |path: &str| Path::new(path).file_name().unwrap_or_default().to_string_lossy().into_owned();
    Ok(json!({
        "model": node("MOSSImageUNETLoader", json!({"unet_name": name(&model.diffusion), "weight_dtype": "default"})),
        "clip": node("MOSSImageCLIPLoader", json!({"clip_name": name(&model.encoder), "device": "cpu"})),
        "vae": node("VAELoader", json!({"vae_name": name(&model.vae)})),
        "slg": node("SkipLayerGuidanceDiTSimple", json!({"model": ["model", 0], "double_layers": "", "single_layers": "22", "start_percent": 0.0, "end_percent": 0.5})),
        "positive": node("CLIPTextEncode", json!({"clip": ["clip", 0], "text": request.prompt})),
        "negative": node("CLIPTextEncode", json!({"clip": ["clip", 0], "text": ""})),
        "latent": node("EmptyFlux2LatentImage", json!({"width": width, "height": height, "batch_size": 1})),
        "sample": node("KSampler", json!({"model": ["slg", 0], "positive": ["positive", 0], "negative": ["negative", 0], "latent_image": ["latent", 0], "seed": seed, "steps": 25, "cfg": 2.5, "sampler_name": "er_sde", "scheduler": "simple", "denoise": 1.0})),
        "decode": node("VAEDecodeTiled", json!({"samples": ["sample", 0], "vae": ["vae", 0], "tile_size": 512, "overlap": 64, "temporal_size": 64, "temporal_overlap": 8})),
        "save": node("SaveImage", json!({"images": ["decode", 0], "filename_prefix": "canvas-local/moss"}))
    }))
}

fn alias_name(role: &str, path: &str) -> String {
    format!("{role}.{}", Path::new(path).extension().unwrap_or_default().to_string_lossy())
}

fn qwen_args(model: &Model, width: u32, height: u32, seed: u64, low: bool, free_vram_mib: u64) -> Vec<String> {
    let turbo = model.id == "qwen-image-2.1-turbo";
    let path = |role: &str, file: &str| format!("../../weights/{}/{}", model.id, alias_name(role, file));
    let mut args: Vec<String> = ["--diffusion-model", &path("diffusion", &model.diffusion), "--llm", &path("encoder", &model.encoder), "--vae", &path("vae", &model.vae),
        "--backend", "cuda0", "--diffusion-fa", "--vae-tiling", "--sampling-method", "euler",
        "--batched-cfg", "off", "--cfg-scale", if turbo { "1" } else { "6" }, "--steps", if turbo { "8" } else { "25" }].into_iter().map(str::to_owned).collect();
    for (key, value) in [("--width", width.to_string()), ("--height", height.to_string()), ("--seed", seed.to_string())] { args.extend([key.into(), value]); }
    if let Some(vision) = &model.vision { args.extend(["--llm_vision".into(), path("vision", vision)]); }
    if turbo {
        // WDDM's CUDA estimate can exclude other apps. Budget from nvidia-smi, leaving 512 MiB spare.
        let budget = format!("{:.2}", free_vram_mib.saturating_sub(512).max(512) as f64 / 1024.0);
        args.extend(["--sigmas".into(), TURBO_SIGMAS.into(), "--max-vram".into(), budget,
            "--mmap".into(), "--vae-tile-size".into(), "512".into()]);
    } else {
        // Retain the standard encoder's CPU weight path, with room for desktop VRAM fluctuations.
        let budget = format!("{:.2}", free_vram_mib.saturating_sub(1024).max(512) as f64 / 1024.0);
        args.extend(["--offload-to-cpu".into(), "--max-vram".into(), budget]);
    }
    if low { args.extend(["--model-args".into(), "qwen_image_2_1_prefix_cache=false".into()]); }
    // Prompt is written as UTF-8 separately, including multiline canvas prompts.
    args
}

fn decode_input(data: &str) -> Result<image::DynamicImage, String> {
    let (header, encoded) = data.split_once(',').ok_or("参考图必须为图片 Data URL")?;
    if !["data:image/png;base64", "data:image/jpeg;base64", "data:image/webp;base64"].contains(&header) || encoded.len() > 48 * 1024 * 1024 {
        return Err("参考图仅支持 36MiB 以内的 PNG、JPEG 或 WebP".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(encoded).map_err(|_| "参考图 Base64 无效")?;
    image::load_from_memory(&bytes).map_err(|e| format!("参考图无法解码：{e}"))
}

fn composite(original: &image::DynamicImage, mask: &image::DynamicImage, output: image::DynamicImage) -> image::RgbaImage {
    let (w, h) = (output.width(), output.height());
    let source = original.resize_exact(w, h, image::imageops::FilterType::Lanczos3).to_rgba8();
    let mask = mask.resize_exact(w, h, image::imageops::FilterType::Nearest).to_rgb8();
    let mut output = output.to_rgba8();
    for ((pixel, source), mask) in output.pixels_mut().zip(source.pixels()).zip(mask.pixels()) {
        let alpha = mask[0] as u32;
        for channel in 0..4 { pixel[channel] = ((pixel[channel] as u32 * alpha + source[channel] as u32 * (255 - alpha) + 127) / 255) as u8; }
    }
    output
}

pub async fn run_qwen(app: &tauri::AppHandle, state: &LocalModelsState, root: &Path, request: &GenerateRequest, cancelled: Arc<AtomicBool>, id: &str) -> Result<Value, String> {
    validate(request)?;
    let (manifest, model) = selected(root, &request.model)?;
    let h = hardware().await;
    check_hardware(&h)?;
    let directory = Path::new(&manifest.source).join(".canvas-local-models/jobs").join(id);
    tokio::fs::create_dir_all(&directory).await.map_err(|e| e.to_string())?;
    let output = directory.join("output.png");
    let saved_output = root.join("ComfyUI/output/canvas-local").join(format!("{id}.png"));
    let result = async {
        tokio::fs::create_dir_all(saved_output.parent().unwrap()).await.map_err(|e| e.to_string())?;
        let mut refs = vec![];
        let mut original = None;
        for (i, data) in request.images.iter().enumerate() {
            let image = decode_input(data)?;
            let path = directory.join(format!("reference-{i}.png"));
            image.to_rgb8().save(&path).map_err(|e| e.to_string())?;
            if i == 0 { original = Some(image); }
            refs.push(path);
        }
        let mask = request.mask.as_deref().map(decode_input).transpose()?;
        let (width, height) = dimensions(&request.ratio, &request.resolution, original.as_ref().map(|i| (i.width(), i.height())))?;
        let prompt_file = directory.join("prompt.txt");
        tokio::fs::write(&prompt_file, &request.prompt).await.map_err(|e| e.to_string())?;
        let mut cmd = command(&manifest.cli);
        cmd.current_dir(&directory)
            .args(qwen_args(&model, width, height, generation_seed(request), low_vram(&h), h.free_vram_mib))
            .args(["--prompt-file", "prompt.txt", "--output", "output.png"])
            .env("CUDA_VISIBLE_DEVICES", &h.gpu_uuid)
            .stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped());
        for path in &refs { cmd.arg("-r").arg(path.file_name().unwrap()); }
        // Qwen edits through reference conditioning. Composite the white mask
        // afterward; generic img2img would replace its reference-edit workflow.
        {
            let _lifecycle = state.lifecycle.lock().await;
            if cancelled.load(Ordering::SeqCst) { return Err("已取消本地生成".into()); }
            terminate(&state.runtime).await?;
            let mut child = cmd.spawn().map_err(|e| format!("启动本地 Qwen 失败：{e}"))?;
            let stdout = child.stdout.take(); let stderr = child.stderr.take();
            state.stop_requested.store(false, Ordering::SeqCst);
            *state.runtime.lock().map_err(|e| e.to_string())? = Runtime { root: root.into(), model: Some(request.model.clone()), child: Some(child), session: id.into(), ready: true, logs: vec![format!("{} · {} · {width}×{height}", model.label, h.gpu_name)], ..Default::default() };
            if let Some(stream) = stdout { read_log(stream, state.runtime.clone(), id.into()); }
            if let Some(stream) = stderr { read_log(stream, state.runtime.clone(), id.into()); }
        }
        emit_progress(app, &request.request_id, 25, "本地 Qwen 正在加载权重并生成图片");
        let started = Instant::now();
        loop {
            if cancelled.load(Ordering::SeqCst) || state.stop_requested.load(Ordering::SeqCst) { return Err("已取消本地生成".into()); }
            if started.elapsed() > Duration::from_secs(3600) { return Err("本地 Qwen 生成超时，请查看日志".into()); }
            {
                let mut r = state.runtime.lock().map_err(|e| e.to_string())?;
                let child = r.child.as_mut().ok_or("本地 Qwen 进程已停止")?;
                if let Some(exit) = child.try_wait().map_err(|e| e.to_string())? {
                    r.child = None; r.ready = false;
                    if !exit.success() {
                        let memory = r.logs.iter().any(|line| line.contains("cannot make enough memory") || line.contains("out of memory"));
                        return Err(format!("{}（{exit}）：{}", if memory { "本地 Qwen 显存不足，请减少参考图或选择 1K" } else { "本地 Qwen 生成失败" }, r.logs.iter().rev().take(8).cloned().collect::<Vec<_>>().join("\n")));
                    }
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
        emit_progress(app, &request.request_id, 95, "正在读取本地图片");
        if std::fs::metadata(&output).map_err(|e| format!("推理结束但没有输出图片：{e}"))?.len() > 100 * 1024 * 1024 { return Err("输出图片超过 100MiB".into()); }
        if let (Some(original), Some(mask)) = (&original, &mask) {
            let generated = image::open(&output).map_err(|e| e.to_string())?;
            composite(original, mask, generated).save(&output).map_err(|e| e.to_string())?;
        }
        let bytes = tokio::fs::read(&output).await.map_err(|e| e.to_string())?;
        tokio::fs::write(saved_output, &bytes).await.map_err(|e| e.to_string())?;
        Ok(json!({"data": [{"url": format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))}]}))
    }.await;
    if result.is_ok() { emit_progress(app, &request.request_id, 98, "生成完成，正在释放本地内存和显存"); }
    // Keep the shared GPU queue locked until the owned process has exited.
    let result = finish_generation(state, 0, id, result).await;
    let _ = tokio::fs::remove_dir_all(&directory).await;
    result
}

#[tauri::command]
pub async fn local_models_configure_images(app: tauri::AppHandle, state: tauri::State<'_, LocalModelsState>, provider_id: String, source_root: String) -> Result<Vec<ModelStatus>, String> {
    let _slot = state.generation.try_lock().map_err(|_| "请先完成本地任务，再关联图片模型")?;
    let _lifecycle = state.lifecycle.lock().await;
    if !state.jobs.lock().map_err(|e| e.to_string())?.is_empty() || runtime_active(&state.runtime)? { return Err("请先停止本地服务，再关联图片模型".into()); }
    let config = configured_package(&app, &provider_id)?;
    let python = compute::python_candidates(&config).into_iter().next().ok_or("找不到已关联的 Python 环境")?;
    let result = command(python).args(["-I", "-X", "utf8", "-c", include_str!("image_models_setup.py"), &source_root, &config.root]).output().await.map_err(|e| e.to_string())?;
    if !result.status.success() { return Err(format!("关联图片模型失败：{}", String::from_utf8_lossy(&result.stderr))); }
    let (_, models, error) = status(Path::new(&config.root));
    if let Some(error) = error { return Err(error); }
    Ok(models)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(model: &str) -> GenerateRequest {
        serde_json::from_value(json!({"providerId": "local", "requestId": "test", "model": model, "prompt": "red cup", "images": [], "ratio": "1:1", "resolution": "1K"})).unwrap()
    }

    fn model(id: &str) -> Model {
        Model { id: id.into(), label: id.into(), diffusion: "J:/模型/weights.gguf".into(), encoder: "J:/模型/encoder.safetensors".into(), vae: "J:/模型/vae.safetensors".into(), vision: None }
    }

    #[test]
    fn qwen_uses_ascii_paths_real_seed_and_turbo_schedule() {
        let standard = qwen_args(&model("qwen-image-2.1"), 1024, 576, 0, true, 4096);
        assert!(!standard.contains(&"--sigmas".into()));
        assert!(standard.windows(2).any(|v| v == ["--steps", "25"]));
        assert!(standard.windows(2).any(|v| v == ["--seed", "0"]));
        assert!(standard.iter().all(|v| v.is_ascii()));
        assert!(standard.contains(&"--diffusion-fa".into()));
        assert!(standard.contains(&"--offload-to-cpu".into()));
        assert!(!standard.contains(&"--mmap".into()));
        assert!(standard.windows(2).any(|v| v == ["--max-vram", "3.00"]));
        assert!(standard.windows(2).any(|v| v == ["--cfg-scale", "6"]));
        assert!(standard.contains(&"qwen_image_2_1_prefix_cache=false".into()));
        let mut turbo = model("qwen-image-2.1-turbo"); turbo.vision = Some("J:/模型/vision.gguf".into());
        let args = qwen_args(&turbo, 1024, 1024, 42, false, 8192);
        assert!(!args.contains(&"--offload-to-cpu".into()));
        assert!(args.contains(&"--mmap".into()));
        assert!(args.windows(2).any(|v| v == ["--vae-tile-size", "512"]));
        assert!(args.windows(2).any(|v| v == ["--max-vram", "7.50"]));
        assert!(args.windows(2).any(|v| v == ["--sigmas", TURBO_SIGMAS]));
        assert!(args.contains(&"../../weights/qwen-image-2.1-turbo/vision.gguf".into()));
        assert_eq!(dimensions("Auto", "2K", Some((900, 1600))).unwrap(), (1152, 2048));
        assert_eq!(dimensions("16:9", "1K", Some((100, 200))).unwrap(), (1024, 576));
        assert!(dimensions("4:5", "1K", None).is_err());
    }

    #[test]
    fn moss_workflow_and_reference_limits_match_downloaded_capabilities() {
        let mut moss = request("moss-image");
        let graph = moss_graph_for(&moss, &model("moss-image"), 42).unwrap();
        assert_eq!(graph["model"]["class_type"], "MOSSImageUNETLoader");
        assert_eq!(graph["sample"]["inputs"]["steps"], 25);
        assert_eq!(graph["sample"]["inputs"]["sampler_name"], "er_sde");
        moss.images.push("ref".into()); assert!(validate(&moss).unwrap_err().contains("文生图"));
        let mut qwen = request("qwen-image-2.1");
        qwen.images = vec!["ref".into(); 10]; assert!(validate(&qwen).is_ok());
        qwen.images.push("ref".into()); assert!(validate(&qwen).is_err());
        qwen.images.clear(); qwen.mask = Some("mask".into()); assert!(validate(&qwen).is_err());
    }

    #[test]
    fn mask_preserves_black_area_and_edits_white_area() {
        let original = image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(2, 1, image::Rgba([10, 20, 30, 180])));
        let mask = image::DynamicImage::ImageRgb8(image::RgbImage::from_fn(2, 1, |x, _| image::Rgb([if x == 0 {0} else {255}; 3])));
        let output = image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(2, 1, image::Rgba([90, 80, 70, 255])));
        let result = composite(&original, &mask, output);
        assert_eq!(result.get_pixel(0, 0).0, [10, 20, 30, 180]);
        assert_eq!(result.get_pixel(1, 0).0, [90, 80, 70, 255]);
        assert!(decode_input("https://example.com/image.png").is_err());
    }
}

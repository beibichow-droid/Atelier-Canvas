//! See-through through the existing managed ComfyUI queue. No separate server or credentials.
use super::*;

pub const PLUGIN: &str = "ComfyUI-See-through";
pub const PROVIDER_ID: &str = "atelier-see-through";

const UPSTREAM_LAYER_LOADER: &str = r#"        pipeline = KDiffusionStableDiffusionXLPipeline.from_pretrained(
            pretrained, trans_vae=trans_vae, unet=unet, scheduler=None, local_files_only=local_only)"#;
const LOCAL_LAYER_LOADER: &str = r#"        from diffusers import DPMSolverMultistepScheduler
        scheduler = DPMSolverMultistepScheduler.from_pretrained(
            pretrained, subfolder="scheduler", local_files_only=True,
            algorithm_type="sde-dpmsolver++", final_sigmas_type="zero")
        pipeline = KDiffusionStableDiffusionXLPipeline.from_pretrained(
            pretrained, trans_vae=trans_vae, unet=unet, scheduler=scheduler, local_files_only=local_only)"#;

/// The pinned plugin passes scheduler=None, which fetches a different remote SDXL
/// repository in the pipeline constructor even when all model files are cached.
pub fn repair_local_scheduler(root: &Path) -> Result<(), String> {
    let path = root.join("ComfyUI/custom_nodes").join(PLUGIN).join("nodes.py");
    let source = std::fs::read_to_string(&path).map_err(|e| format!("无法读取 See-through 插件：{e}"))?;
    let normalized = source.replace("\r\n", "\n");
    if normalized.contains(LOCAL_LAYER_LOADER) { return Ok(()); }
    if normalized.matches(UPSTREAM_LAYER_LOADER).count() != 1 {
        return Err("See-through 插件版本不匹配，无法应用本地调度器修复，请重新准备模型。".into());
    }
    let patched = normalized.replacen(UPSTREAM_LAYER_LOADER, LOCAL_LAYER_LOADER, 1);
    let patched = if source.contains("\r\n") { patched.replace('\n', "\r\n") } else { patched };
    std::fs::write(path, patched).map_err(|e| format!("无法修复 See-through 本地调度器：{e}"))
}

pub fn prepare_runtime(root: &Path) -> Result<(), String> {
    repair_local_scheduler(root)?;
    let dir = root.join("ComfyUI/custom_nodes").join(PLUGIN);
    std::fs::write(dir.join("atelier_runtime.py"), include_str!("see_through_runtime.py")).map_err(|e| e.to_string())?;
    let path = dir.join("nodes.py");
    let mut source = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let hook = "from .atelier_runtime import install as _atelier_install\n_atelier_install(globals())\n";
    if !source.replace("\r\n", "\n").contains(hook) {
        source.push('\n'); source.push_str(hook);
        std::fs::write(path, source).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn model_repos(low_vram: bool) -> [&'static str; 2] {
    if low_vram { ["24yearsold/seethroughv0.0.2_layerdiff3d_nf4", "24yearsold/seethroughv0.0.1_marigold_nf4"] }
    else { ["layerdifforg/seethroughv0.0.2_layerdiff3d", "layerdifforg/seethroughv0.0.1_marigold"] }
}

#[derive(Clone, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Options {
    resolution: u32,
    steps: u32,
    pub(super) low_vram: bool,
    split_sides: bool,
}

impl Default for Options {
    fn default() -> Self {
        Self { resolution: 512, steps: 30, low_vram: true, split_sides: true }
    }
}

pub fn missing_files(config: &ComfyConfig) -> Vec<String> {
    let root = Path::new(&config.root);
    ["ComfyUI/main.py", "ComfyUI/custom_nodes/ComfyUI-See-through/__init__.py",
        "ComfyUI/custom_nodes/ComfyUI-See-through/nodes.py",
        "ComfyUI/custom_nodes/ComfyUI-See-through/see-through/common/utils/cv.py"]
        .iter().filter(|file| !root.join(file).is_file()).map(|file| (*file).to_owned()).collect()
}

pub fn graph(images: &[String], options: &Options, seed: u64, prefix: &str) -> Result<Value, String> {
    if images.len() != 1 { return Err("角色分层需要一张原图".into()); }
    if ![512, 768, 1024, 1280].contains(&options.resolution) || !(1..=50).contains(&options.steps) {
        return Err("角色分层分辨率应为 512 / 768 / 1024 / 1280，步数为 1–50".into());
    }
    let quant = if options.low_vram { "nf4" } else { "none" };
    let [layer_model, depth_model] = model_repos(options.low_vram);
    Ok(json!({
        "source": node("LoadImage", json!({"image": images[0]})),
        "layer_model": node("SeeThrough_LoadLayerDiffModel", json!({
            "model": layer_model,
            "quant_mode": quant, "cache_tag_embeds": true, "group_offload": true, "auto_download": false
        })),
        "depth_model": node("SeeThrough_LoadDepthModel", json!({
            "model": depth_model,
            "quant_mode": quant, "cache_tag_embeds": true, "group_offload": true, "auto_download": false
        })),
        "layers": node("SeeThrough_GenerateLayers", json!({"image": ["source", 0], "layerdiff_model": ["layer_model", 0],
            "seed": seed % (u32::MAX as u64 + 1), "resolution": options.resolution, "num_inference_steps": options.steps})),
        "depth": node("SeeThrough_GenerateDepth", json!({"layers": ["layers", 0], "depth_model": ["depth_model", 0],
            "seed": seed % (u32::MAX as u64 + 1), "resolution_depth": 768.min(options.resolution)})),
        "parts": node("SeeThrough_PostProcess", json!({"layers_depth": ["depth", 0], "tblr_split": options.split_sides, "use_lama": false})),
        "save": node("SeeThrough_SavePSD", json!({"parts": ["parts", 0], "filename_prefix": prefix}))
    }))
}

pub fn validate(request: &GenerateRequest, hardware: &Hardware) -> Result<(), String> {
    let options = request.see_through.as_ref().ok_or("缺少角色分层参数")?;
    if request.mask.is_some() { return Err("角色分层不接受编辑蒙版".into()); }
    graph(&request.images, options, 42, "validate")?;
    check_hardware(hardware)?;
    if options.low_vram && hardware.backend != ComputeBackend::Cuda {
        return Err("See-through NF4 模式需 CUDA 与 bitsandbytes；其他运行环境请关闭低显存模式".into());
    }
    Ok(())
}

#[derive(Deserialize)]
struct Manifest { prefix: String, width: u32, height: u32, layers: Vec<Layer> }
#[derive(Deserialize)]
struct Layer { name: String, filename: String, left: i64, top: i64, right: i64, bottom: i64 }

fn validate_manifest(manifest: &Manifest, prefix: &str) -> Result<(), String> {
    if manifest.prefix != prefix || manifest.width == 0 || manifest.height == 0
        || manifest.width > 2048 || manifest.height > 2048 || manifest.layers.is_empty() || manifest.layers.len() > 96 {
        return Err("See-through 返回的图层清单无效".into());
    }
    for layer in &manifest.layers {
        if layer.name.trim().is_empty() || layer.left < 0 || layer.top < 0 || layer.right <= layer.left || layer.bottom <= layer.top
            || layer.right > manifest.width as i64 || layer.bottom > manifest.height as i64
            || !layer.filename.starts_with(&format!("{prefix}_")) || !layer.filename.ends_with(".png")
            || layer.filename.contains(['/', '\\']) {
            return Err("See-through 返回的图层范围或文件名无效".into());
        }
    }
    Ok(())
}

/// The upstream save node returns no UI images. Read only this prompt's unique manifest,
/// never its shared last-result log (which can refer to an unrelated task).
pub fn read_result(root: &Path, prefix: &str) -> Result<Value, String> {
    let mut manifests = std::fs::read_dir(root.join("ComfyUI/output")).map_err(|e| e.to_string())?
        .filter_map(Result::ok).filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            (name.starts_with(&format!("{prefix}_")) && name.ends_with("_layers.json")).then_some(name)
        });
    let name = manifests.next().ok_or("See-through 完成但没有本次任务的图层清单")?;
    if manifests.next().is_some() { return Err("本次任务存在多份图层清单，请检查输出目录".into()); }
    let path = output_path(root, &name, "")?;
    if std::fs::metadata(&path).map_err(|e| e.to_string())?.len() > 1024 * 1024 { return Err("图层清单过大".into()); }
    let manifest: Manifest = serde_json::from_slice(&std::fs::read(path).map_err(|e| e.to_string())?).map_err(|e| format!("图层清单无法读取：{e}"))?;
    validate_manifest(&manifest, prefix)?;
    let mut results = Vec::new();
    // Upstream writes back-to-front; the editor and PSD layer records use front-to-back.
    for layer in manifest.layers.iter().rev() {
        let path = output_path(root, &layer.filename, "")?;
        if std::fs::metadata(&path).map_err(|e| e.to_string())?.len() > 36 * 1024 * 1024 { return Err("单个图层超过 36MiB".into()); }
        let reader = image::ImageReader::open(&path).map_err(|e| e.to_string())?;
        let dimensions = reader.into_dimensions().map_err(|e| e.to_string())?;
        if dimensions != ((layer.right - layer.left) as u32, (layer.bottom - layer.top) as u32) {
            return Err("图层像素尺寸与清单范围不匹配".into());
        }
        let pixels = image::open(path).map_err(|e| e.to_string())?.to_rgba8();
        let mut canvas = image::RgbaImage::new(manifest.width, manifest.height);
        image::imageops::overlay(&mut canvas, &pixels, layer.left, layer.top);
        let mut encoded = std::io::Cursor::new(Vec::new());
        canvas.write_to(&mut encoded, image::ImageFormat::Png).map_err(|e| e.to_string())?;
        results.push(json!({"name": layer.name, "url": format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(encoded.into_inner()))}));
    }
    Ok(json!({"data": results, "width": manifest.width, "height": manifest.height}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn resolutions_remain_user_selected_on_eight_gib_and_larger_devices() {
        let mut request: GenerateRequest = serde_json::from_value(json!({"providerId":"local", "requestId":"test", "prompt":"", "images":["source.png"], "ratio":"1:1", "resolution":"1K", "model":"see-through", "seeThrough":{}})).unwrap();
        for memory in [8151, 8448, 12200, 24576] {
            let hardware = Hardware { backend: ComputeBackend::Cuda, vram_mib: memory, ram_gib: 96,
                driver: "610.88".into(), compute_capability: "12.0".into(), ..Default::default() };
            for resolution in [512, 768, 1024, 1280] {
                let options = request.see_through.as_mut().unwrap();
                options.resolution = resolution;
                assert_eq!(graph(&request.images, options, 42, "test").unwrap()["layers"]["inputs"]["resolution"], resolution);
                assert!(validate(&request, &hardware).is_ok());
            }
        }
    }
    #[test]
    fn scheduler_repair_handles_existing_cache_and_is_idempotent() {
        let root = std::env::temp_dir().join(format!("canvas-seethrough-scheduler-{}", uuid::Uuid::new_v4()));
        let dir = root.join("ComfyUI/custom_nodes").join(PLUGIN);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("nodes.py");
        for newline in ["\n", "\r\n"] {
            let source = format!("# before\ndef load():\n{UPSTREAM_LAYER_LOADER}\n# after\n").replace('\n', newline);
            std::fs::write(&path, &source).unwrap();
            repair_local_scheduler(&root).unwrap();
            let patched = std::fs::read_to_string(&path).unwrap();
            assert_eq!(patched, source.replace(&UPSTREAM_LAYER_LOADER.replace('\n', newline), &LOCAL_LAYER_LOADER.replace('\n', newline)));
            repair_local_scheduler(&root).unwrap();
            assert_eq!(std::fs::read_to_string(&path).unwrap(), patched);
            prepare_runtime(&root).unwrap();
            let ready = std::fs::read_to_string(&path).unwrap();
            prepare_runtime(&root).unwrap();
            assert_eq!(std::fs::read_to_string(&path).unwrap(), ready);
            assert_eq!(ready.matches("_atelier_install(globals())").count(), 1);
            assert_eq!(std::fs::read_to_string(dir.join("atelier_runtime.py")).unwrap(), include_str!("see_through_runtime.py"));
        }
        std::fs::write(&path, "# unsupported plugin").unwrap();
        assert!(repair_local_scheduler(&root).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "# unsupported plugin");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn graph_uses_dedicated_models_and_validates_inputs() {
        let graph = graph(&["source.png".into()], &Options::default(), u64::MAX, "job").unwrap();
        assert_eq!(graph["save"]["inputs"]["filename_prefix"], "job");
        assert_eq!(graph["layer_model"]["inputs"]["auto_download"], false);
        assert_eq!(graph["layer_model"]["inputs"]["quant_mode"], "nf4");
        assert_eq!(graph["depth"]["inputs"]["layers"], json!(["layers", 0]));
        assert!(super::graph(&[], &Options::default(), 42, "job").is_err());
        assert!(super::graph(&["source".into()], &Options { resolution: 9999, ..Options::default() }, 42, "job").is_err());
    }
    #[test]
    fn output_preserves_depth_order_alpha_and_offsets_and_rejects_other_jobs() {
        let root = std::env::temp_dir().join(format!("canvas-seethrough-{}", uuid::Uuid::new_v4()));
        let out = root.join("ComfyUI/output"); std::fs::create_dir_all(&out).unwrap();
        for name in ["job_back.png", "job_front.png"] { image::RgbaImage::from_pixel(1, 1, image::Rgba([10, 20, 30, 128])).save(out.join(name)).unwrap(); }
        let mut manifest = json!({"prefix":"job", "width":2, "height":2, "layers":[
            {"name":"back", "filename":"job_back.png", "left":0,"top":0,"right":1,"bottom":1},
            {"name":"front", "filename":"job_front.png", "left":1,"top":1,"right":2,"bottom":2}]});
        std::fs::write(out.join("job_1_layers.json"), manifest.to_string()).unwrap();
        let result = read_result(&root, "job").unwrap();
        assert_eq!(result["data"][0]["name"], "front");
        let png = base64::engine::general_purpose::STANDARD.decode(result["data"][0]["url"].as_str().unwrap().split(',').nth(1).unwrap()).unwrap();
        let pixels = image::load_from_memory(&png).unwrap().to_rgba8();
        assert_eq!(pixels.get_pixel(0, 0)[3], 0); assert_eq!(pixels.get_pixel(1, 1)[3], 128);
        assert!(read_result(&root, "other-job").is_err());
        manifest["layers"][0]["filename"] = json!("../job_back.png");
        assert!(validate_manifest(&serde_json::from_value(manifest).unwrap(), "job").is_err());
        std::fs::remove_dir_all(root).unwrap();
    }
}

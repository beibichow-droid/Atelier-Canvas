use super::{compute, node, ComfyConfig};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::Path;

pub const PROVIDER_ID: &str = "atelier-image-upscale";
pub const MODEL: &str = "RealESRGAN_x4plus.pth";
pub const ANIME_MODEL: &str = "RealESRGAN_x4plus_anime_6B.pth";
pub const TILE_PLUGIN: &str = "ComfyUI_UltimateSDUpscale";
pub const PLUGIN: &str = "AtelierUpscale";
pub const SIZES: &[&str] = &["1x", "2x", "3x", "4x", "1MP", "2MP", "4MP", "8MP", "16MP", "24MP", "32MP"];

#[derive(Clone, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Options {
    pub engine: String, pub model: String, pub upscaler: String,
    pub scale: String, pub style: String, pub optimization: String,
    pub strength: f64, pub detail: f64, pub creativity: i32, pub similarity: i32,
    pub structure: u32, pub fractal: i32, pub detail_repair: u32,
    pub tile: u32, pub prompt: String, pub seed: u64,
}
impl Default for Options {
    fn default() -> Self {
        Self { engine: "creative".into(), model: "klein4b".into(), upscaler: "general".into(), scale: "2x".into(), style: "adaptive".into(), optimization: "balanced".into(), strength: 1.0, detail: 0.0, creativity: 0, similarity: 4, structure: 2, fractal: 0, detail_repair: 1, tile: 512, prompt: String::new(), seed: 42 }
    }
}
impl Options {
    pub fn redraw(&self) -> bool { self.engine == "creative" && self.creativity > -10 && self.optimization != "poster" }
    pub fn validate(&self) -> Result<(), String> {
        if !["creative", "faithful"].contains(&self.engine.as_str()) || !["klein4b", "klein9b"].contains(&self.model.as_str()) ||
            !["general", "anime"].contains(&self.upscaler.as_str()) || !SIZES.contains(&self.scale.as_str()) ||
            !["adaptive", "realistic", "cartoon", "ink", "watercolor", "oil"].contains(&self.style.as_str()) ||
            !["denoise", "balanced", "deblur", "repair", "fidelity", "smart", "poster"].contains(&self.optimization.as_str()) ||
            !self.strength.is_finite() || !(0.0..=1.0).contains(&self.strength) || !self.detail.is_finite() || !(0.0..=1.0).contains(&self.detail) ||
            !(-10..=10).contains(&self.creativity) || !(-10..=10).contains(&self.similarity) || !(-5..=5).contains(&self.fractal) ||
            self.structure > 3 || self.detail_repair > 3 || ![512, 768, 1024].contains(&self.tile) || self.prompt.len() > 8000 || self.seed > u32::MAX as u64 {
            return Err("图像放大参数超出有效范围".into());
        }
        if self.engine == "faithful" && ["repair", "smart"].contains(&self.optimization.as_str()) { return Err("强力修复与智能修复需要选择创意放大".into()); }
        Ok(())
    }
    pub fn model_files(&self) -> Vec<String> {
        let mut files = vec![format!("upscale_models/{}", if self.upscaler == "anime" { ANIME_MODEL } else { MODEL })];
        if self.redraw() {
            files.extend(if self.model == "klein4b" {
                ["diffusion_models/flux-2-klein-4b-Q4_K_M.gguf", "text_encoders/Qwen3-4B-Q4_K_M.gguf", "vae/flux2-vae.safetensors"]
            } else {
                ["diffusion_models/flux-2-klein-9b-Q4_K_M.gguf", "text_encoders/qwen_3_8b_fp8mixed.safetensors", "vae/flux2-vae.safetensors"]
            }.into_iter().map(str::to_owned));
        }
        files
    }
}
pub fn creative_missing_files(config: &ComfyConfig) -> Vec<String> { selected_missing_files(config, &Options::default()) }
pub fn missing_files(config: &ComfyConfig) -> Vec<String> {
    let root = Path::new(&config.root);
    let mut missing: Vec<_> = ["ComfyUI/main.py".to_owned(), format!("ComfyUI/custom_nodes/{PLUGIN}/__init__.py")].into_iter().filter(|f| !root.join(f).is_file()).collect();
    if !compute::python_candidates(config).iter().any(|p| compute::validate_python(p).is_ok()) { missing.push("Python 运行环境（python.exe）".into()); }
    missing
}
pub fn selected_missing_files(config: &ComfyConfig, options: &Options) -> Vec<String> {
    options.model_files().into_iter().filter(|f| !Path::new(&config.root).join("ComfyUI/models").join(f).is_file()).collect()
}
pub fn target(width: u32, height: u32, scale: &str) -> Result<(u32, u32), String> {
    let pixels = width as u64 * height as u64;
    if width == 0 || height == 0 || pixels > 16 * 1024 * 1024 { return Err("原图需为有效图片，且不超过 16MP".into()); }
    if !SIZES.contains(&scale) { return Err("放大尺寸无效".into()); }
    let (w, h) = if scale.ends_with("MP") {
        let budget = scale.trim_end_matches("MP").parse::<u64>().unwrap() * 1024 * 1024;
        let aligned = |n: f64| ((n / 8.0).round() as u64 * 8).max(8);
        let (mut lo, mut hi) = (0.0, (budget as f64 / pixels as f64).sqrt() * 2.0);
        for _ in 0..40 { let mid = (lo + hi) / 2.0; if aligned(width as f64 * mid) * aligned(height as f64 * mid) <= budget { lo = mid; } else { hi = mid; } }
        (aligned(width as f64 * lo) as u32, aligned(height as f64 * lo) as u32)
    } else { let factor = scale.trim_end_matches('x').parse::<u32>().unwrap(); (width * factor, height * factor) };
    if w as u64 * h as u64 > 32 * 1024 * 1024 || w > 8192 || h > 8192 { return Err("当前档位超过 32MP 或单边 8192 像素，请选择较小的尺寸".into()); }
    Ok((w, h))
}
pub fn graph(images: &[String], options: Option<&Options>, mask: Option<&str>) -> Result<Value, String> {
    if images.len() != 1 || images[0].is_empty() || mask.is_some() { return Err("图像放大需要一张完整图片".into()); }
    let o = options.ok_or("缺少图像放大参数")?;
    o.validate()?;
    let resize = |image: Value| node("AtelierUpscaleResize", json!({"image": image, "reference": ["load", 0], "scale": o.scale}));
    let mut g = json!({
        "load": node("LoadImage", json!({"image": images[0]})),
        "model": node("UpscaleModelLoader", json!({"model_name": if o.upscaler == "anime" { ANIME_MODEL } else { MODEL }})),
        "upscale": node("AtelierUpscaleModel", json!({"upscale_model": ["model", 0], "image": ["load", 0]})),
        "size": resize(json!(["upscale", 0])), "original": resize(json!(["load", 0])),
        "blend": node("ImageBlend", json!({"image1": ["original", 0], "image2": ["size", 0], "blend_factor": if o.redraw() { 1.0 } else { o.strength * if o.optimization == "fidelity" { 0.75 } else { 1.0 } }, "blend_mode": "normal"})),
        "finish": node("AtelierDetailRestore", json!({"reference": ["blend", 0], "generated": ["blend", 0], "structure": 0, "detail_repair": 0, "detail": o.detail, "optimization": o.optimization})),
        "alpha": node("JoinImageWithAlpha", json!({"image": ["finish", 0], "alpha": ["load", 1]})),
        "save": node("SaveImage", json!({"images": ["alpha", 0], "filename_prefix": "canvas-local/upscale"}))
    });
    if o.redraw() {
        // Similarity constrains sampling, never the opacity of two displaced outlines.
        let base: f64 = match o.optimization.as_str() { "denoise" => 0.22, "deblur" => 0.34, "repair" => 0.45, "fidelity" => 0.12, "smart" => 0.36, _ => 0.28 };
        let denoise = (base + o.creativity as f64 * 0.018 - o.similarity as f64 * 0.010).clamp(0.08, 0.65);
        let tile = (o.tile as i32 - o.fractal * 64).clamp(320, 1024);
        let style = match o.style.as_str() { "realistic" => "Photorealistic materials and natural detail.", "cartoon" => "3D cartoon rendering, clean stylized shapes.", "ink" => "Chinese ink painting, ink washes and rice paper texture.", "watercolor" => "Watercolor painting, subtle pigment and paper texture.", "oil" => "Oil painting, restrained brushstroke texture.", _ => "Retain the source image's visual style." };
        g["creative_model"] = node("UnetLoaderGGUF", json!({"unet_name": if o.model == "klein4b" { "flux-2-klein-4b-Q4_K_M.gguf" } else { "flux-2-klein-9b-Q4_K_M.gguf" }}));
        g["clip"] = if o.model == "klein4b" { node("CLIPLoaderGGUF", json!({"clip_name": "Qwen3-4B-Q4_K_M.gguf", "type": "flux2"})) } else { node("CLIPLoader", json!({"clip_name": "qwen_3_8b_fp8mixed.safetensors", "type": "flux2", "device": "default"})) };
        g["vae"] = node("VAELoader", json!({"vae_name": "flux2-vae.safetensors"}));
        g["positive"] = node("CLIPTextEncode", json!({"text": format!("Enhance fine texture. Preserve the original composition, faces, silhouettes, lettering, colors and lighting. Do not move edges or add objects. {style} {}", o.prompt), "clip": ["clip", 0]}));
        g["negative"] = node("ConditioningZeroOut", json!({"conditioning": ["positive", 0]}));
        g["schedule"] = node("Flux2Scheduler", json!({"width": tile, "height": tile, "steps": (4.0 / denoise).round() as u32}));
        g["sigmas"] = node("SplitSigmasDenoise", json!({"sigmas": ["schedule", 0], "denoise": denoise}));
        g["sampler"] = node("KSamplerSelect", json!({"sampler_name": "euler"}));
        g["redraw"] = node("UltimateSDUpscaleCustomSample", json!({
            "image": ["blend", 0], "model": ["creative_model", 0], "positive": ["positive", 0], "negative": ["negative", 0], "vae": ["vae", 0],
            "upscale_by": 1.0, "seed": o.seed, "steps": 4, "cfg": 1.0, "sampler_name": "euler", "scheduler": "normal", "denoise": denoise,
            "mode_type": "Chess", "tile_width": tile, "tile_height": tile, "mask_blur": 16, "tile_padding": 64,
            "seam_fix_mode": "None", "seam_fix_denoise": denoise, "seam_fix_width": 64, "seam_fix_mask_blur": 16, "seam_fix_padding": 32,
            "force_uniform_tiles": true, "tiled_decode": true, "batch_size": 1, "custom_sampler": ["sampler", 0], "custom_sigmas": ["sigmas", 1]
        }));
        g["finish"]["inputs"]["generated"] = json!(["redraw", 0]);
        g["finish"]["inputs"]["structure"] = json!(o.structure);
        g["finish"]["inputs"]["detail_repair"] = json!(o.detail_repair);
    }
    Ok(g)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sizes_and_geometry_protection() {
        assert_eq!(target(1280, 720, "3x").unwrap(), (3840, 2160));
        assert_eq!(target(1280, 720, "16MP").unwrap(), (5456, 3072));
        assert_eq!(target(64, 64, "16MP").unwrap(), (4096, 4096));
        for scale in SIZES { let (w, h) = target(1280, 720, scale).unwrap(); assert!(w as u64 * h as u64 <= 32 * 1024 * 1024); }
        assert!(target(4096, 4096, "2x").is_err());
        let mut o = Options::default();
        let g = graph(&["source.png".into()], Some(&o), None).unwrap();
        assert!(g.get("creative_blend").is_none());
        assert_eq!(g["clip"]["class_type"], "CLIPLoaderGGUF");
        assert_eq!(g["finish"]["inputs"]["structure"], 2);
        o.similarity = 10;
        let constrained = graph(&["source.png".into()], Some(&o), None).unwrap();
        assert!(constrained["redraw"]["inputs"]["denoise"].as_f64().unwrap() < g["redraw"]["inputs"]["denoise"].as_f64().unwrap());
        o.optimization = "poster".into(); assert!(!o.redraw()); assert_eq!(o.model_files().len(), 1);
        assert!(graph(&["source.png".into()], Some(&o), None).unwrap().get("redraw").is_none());
        o.similarity = 30; assert!(o.validate().is_err());
    }
}

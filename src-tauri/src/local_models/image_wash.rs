use super::{command, node, ComputeBackend, Hardware};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use sha2::{Digest, Sha256};

pub const PLUGIN: &str = "TE-ComfyUI-DLSS5";
pub const FILES: &[&str] = &[
    "__init__.py", "nodes.py", "native_backend.py", "frame_guidance.py", "video_pipeline.py",
    "te_depth_anything_v2/__init__.py", "te_dlss5_native.dll",
    "runtime/dlssnr/nvngxruntime.dll", "runtime/dlssnr/nvngx_dlssnr.dll",
    "runtime/frame_guidance/DepthAnythingV2/model/depth_anything_v2_vits.pth",
];

#[derive(Deserialize)]
pub struct Options {
    pub style: String,
    pub intensity: f64,
}

// This bridge's runtimeDir parser cannot load DLLs through Chinese or verbatim paths.
// Give only the NGX runtime an ASCII junction; weights and plugin sources stay in place.
pub async fn runtime_dir(root: &Path) -> Result<PathBuf, String> {
    let source = std::fs::canonicalize(root.join(format!("ComfyUI/custom_nodes/{PLUGIN}/runtime/dlssnr")))
        .map_err(|e| format!("无法读取图片增强运行库：{e}"))?;
    let path = source.to_string_lossy();
    let target = if let Some(unc) = path.strip_prefix(r"\\?\UNC\") { format!(r"\\{unc}") }
        else { path.strip_prefix(r"\\?\").unwrap_or(&path).to_string() };
    if target.is_ascii() { return Ok(PathBuf::from(target)); }
    let hash = hex::encode(Sha256::digest(source.to_string_lossy().as_bytes()));
    let parent = std::env::temp_dir().join("atelier-image-wash");
    let alias = parent.join(format!("runtime-{}", &hash[..20]));
    if !alias.to_string_lossy().is_ascii() { return Err("图片增强需要不含中文的 Windows 临时目录，请将 TEMP / TMP 设为英文路径后重启".into()); }
    std::fs::create_dir_all(&parent).map_err(|e| e.to_string())?;
    if !alias.exists() {
        let result = command("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command",
            "$ErrorActionPreference='Stop'; New-Item -ItemType Junction -Path $env:ATELIER_WASH_ALIAS -Target $env:ATELIER_WASH_SOURCE | Out-Null"])
            .env("ATELIER_WASH_ALIAS", &alias).env("ATELIER_WASH_SOURCE", target).output().await.map_err(|e| e.to_string())?;
        if !result.status.success() { return Err("无法为图片增强运行库建立兼容路径，请检查临时目录权限".into()); }
    }
    if std::fs::canonicalize(&alias).map_err(|e| e.to_string())? != source {
        return Err("图片增强运行库兼容路径与当前模型包不一致".into());
    }
    Ok(alias)
}

pub fn check_hardware(h: &Hardware) -> Result<(), String> {
    if !cfg!(windows) || h.backend != ComputeBackend::Cuda || !h.gpu_name.to_lowercase().contains("nvidia") {
        return Err("质感增强需要 Windows 与 NVIDIA 显卡，当前增强插件不支持 AMD / CPU".into());
    }
    if let Some(error) = &h.error { return Err(error.clone()); }
    Ok(())
}

pub fn graph(images: &[String], options: Option<&Options>, mask: Option<&str>) -> Result<Value, String> {
    if images.len() != 1 || images[0].trim().is_empty() || mask.is_some() {
        return Err("质感增强每次需要一张完整图片".into());
    }
    let style = options.map_or("natural", |o| o.style.as_str());
    let intensity = options.map_or(0.5, |o| o.intensity);
    if !["natural", "default", "cinematic"].contains(&style) {
        return Err("质感风格无效".into());
    }
    if !intensity.is_finite() || !(0.0..=1.0).contains(&intensity) {
        return Err("增强强度需在 0 到 1 之间".into());
    }
    Ok(json!({
        "load": node("LoadImage", json!({"image": images[0]})),
        "enhance": node("TE_DLSS5_PictureEnhancer", json!({
            "image": ["load", 0], "style": style, "intensity": intensity,
            "local_tone": 1, "local_structure": 1, "guidance": "depth"
        })),
        "save": node("SaveImage", json!({"images": ["enhance", 0], "filename_prefix": "canvas-local/image-wash"}))
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::{package_check_for, ComfyConfig, LocalModelsState, start, json_request, output_path, terminate};
    #[test]
    fn same_resolution_graph_and_parameter_boundaries() {
        for style in ["natural", "default", "cinematic"] {
            for intensity in [0.0, 0.5, 1.0] {
                let g = graph(&["original.png".into()], Some(&Options { style: style.into(), intensity }), None).unwrap();
                assert_eq!(g.as_object().unwrap().len(), 3);
                assert_eq!(g["enhance"]["inputs"]["style"], style);
                assert_eq!(g["enhance"]["inputs"]["intensity"], intensity);
                assert_eq!(g["enhance"]["inputs"]["guidance"], "depth");
                assert_eq!(g["save"]["inputs"]["images"], json!(["enhance", 0]));
            }
        }
        assert!(graph(&[], None, None).is_err());
        assert!(graph(&["a".into(), "b".into()], None, None).is_err());
        assert!(graph(&["a".into()], None, Some("mask")).is_err());
        for intensity in [-0.01, 1.01, f64::NAN] {
            assert!(graph(&["a".into()], Some(&Options { style: "natural".into(), intensity }), None).is_err());
        }
        assert!(graph(&["a".into()], Some(&Options { style: "unknown".into(), intensity: 0.5 }), None).is_err());
        let amd = Hardware { backend: ComputeBackend::Rocm, gpu_name: "AMD".into(), ..Default::default() };
        assert!(check_hardware(&amd).is_err());
    }

    #[test]
    fn wash_preflight_does_not_require_flux_weights() {
        let root = std::env::temp_dir().join(format!("canvas-wash-check-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        let (_, missing) = package_check_for(&ComfyConfig { root: root.to_string_lossy().into_owned(), ..Default::default() }, true);
        assert!(missing.iter().any(|s| s.ends_with("te_dlss5_native.dll")));
        assert!(!missing.iter().any(|s| s.contains("flux") || s.contains("qwen")));
        std::fs::remove_dir(&root).unwrap();
    }

    #[tokio::test]
    #[ignore = "Requires CANVAS_LOCAL_MODEL_PACKAGE and runs real NVIDIA enhancement"]
    async fn image_wash_gpu_smoke() {
        use std::time::{Duration, Instant};
        let root = std::fs::canonicalize(std::env::var("CANVAS_LOCAL_MODEL_PACKAGE").unwrap()).unwrap();
        let state = LocalModelsState::default();
        let id = uuid::Uuid::new_v4().to_string();
        let filename = format!("canvas-wash-smoke-{id}.png");
        let source = root.join("ComfyUI/input").join(&filename);
        let original = image::RgbImage::from_fn(512, 384, |x, y| image::Rgb([(x / 2) as u8, (y * 2 / 3) as u8, if (x / 32 + y / 32) % 2 == 0 { 80 } else { 140 }]));
        original.save(&source).unwrap();
        let result: Result<(), String> = async {
            let port = start(&state, ComfyConfig { root: root.to_string_lossy().into_owned(), ..Default::default() }, None, "image-wash").await?;
            let mut graph = graph(&[filename], None, None)?;
            graph["save"]["inputs"]["filename_prefix"] = json!(format!("canvas-wash-smoke/{id}"));
            json_request(port, "/prompt", Some(json!({"prompt": graph, "prompt_id": id}))).await?;
            let began = Instant::now();
            loop {
                if began.elapsed() > Duration::from_secs(300) { return Err("图片增强测试超时".into()); }
                let history = json_request(port, &format!("/history/{id}"), None).await?;
                let record = &history[&id];
                if record["status"]["status_str"] == "error" { return Err(record["status"]["messages"].to_string()); }
                if record["status"]["completed"] == true {
                    let output = &record["outputs"]["save"]["images"][0];
                    let path = output_path(&root, output["filename"].as_str().ok_or("missing output")?, output["subfolder"].as_str().unwrap_or(""))?;
                    let decoded = image::open(&path).map_err(|e| e.to_string())?.into_rgb8();
                    if decoded.dimensions() != original.dimensions() { return Err("输出尺寸改变".into()); }
                    let changed = decoded.pixels().zip(original.pixels()).filter(|(a, b)| a != b).count();
                    if changed == 0 { return Err("输出像素未发生变化".into()); }
                    println!("IMAGE_WASH_GPU dimensions=512x384 changed_pixels={changed} output={} seconds={}", path.display(), began.elapsed().as_secs());
                    break;
                }
                tokio::time::sleep(Duration::from_secs(2)).await;
            }
            Ok(())
        }.await;
        let logs = state.runtime.lock().unwrap().logs.join("\n");
        terminate(&state.runtime).await.unwrap();
        let _ = std::fs::remove_file(source);
        if let Err(error) = result { panic!("{error}\n{logs}"); }
    }
}

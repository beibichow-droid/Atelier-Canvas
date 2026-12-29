//! Atelier selection-scoped generation: local snapshots and one undoable masked layer.
use photocraft_color::{ColorMode, PixelFormat, SampleType};
use photocraft_doc::{Document, Layer, LayerContent, LayerMask, Size};
use photocraft_geom::Rect;
use photocraft_raster::Surface;
use serde_json::{Value, json};
use crate::{CommandSpec, EngineError, Result, Session};

fn error(message: impl Into<String>) -> EngineError { EngineError::Other(message.into()) }

pub fn selection_bounds(s: &Session) -> Option<Rect> {
    let st = s.active()?;
    let mask = st.doc.selection.as_ref()?;
    let bounds = if mask.default_pixel().first().copied().unwrap_or(0.0) > 0.0 {
        st.doc.bounds()
    } else { mask.content_bounds().intersect(&st.doc.bounds()) };
    (!bounds.is_empty()).then_some(bounds)
}

pub fn crop_bounds(s: &Session) -> Result<Rect> {
    let b = selection_bounds(s).ok_or_else(|| error("请先创建有效选区"))?;
    let canvas = s.active().ok_or(EngineError::NoDocument)?.doc.bounds();
    let pad = (b.width().max(b.height()) / 4).max(32).min(i32::MAX as u32) as i32;
    let crop = Rect::new(b.x0.saturating_sub(pad), b.y0.saturating_sub(pad), b.x1.saturating_add(pad), b.y1.saturating_add(pad)).intersect(&canvas);
    // Bound the float compositor allocation on wasm before rendering or decoding.
    if crop.size().area() > 32 * 1024 * 1024 { return Err(error("填充范围超过 3200 万像素，请缩小选区")); }
    Ok(crop)
}

fn png(doc: &Document) -> Result<Vec<u8>> {
    photocraft_io::export(doc, "png", &Default::default()).map(|r| r.bytes).map_err(|e| error(e.to_string()))
}

pub fn snapshot(s: &Session) -> Result<(Value, Vec<u8>, Vec<u8>)> {
    let crop = crop_bounds(s)?;
    let st = s.active().ok_or(EngineError::NoDocument)?;
    if !matches!(st.doc.mode, ColorMode::Rgb | ColorMode::Grayscale | ColorMode::Cmyk | ColorMode::Lab) {
        return Err(error("请先将文档转换为 RGB、灰度、CMYK 或 Lab 模式"));
    }
    let selection = st.doc.selection.as_ref().ok_or_else(|| error("请先创建选区"))?;
    let size = Size::new(crop.width(), crop.height());
    let origin = Rect::from_xywh(0, 0, size.width, size.height);
    let composite = photocraft_compose::render(&st.doc, crop);
    let mut surface = Surface::new(PixelFormat::new(ColorMode::Rgb, SampleType::F32, true));
    surface.try_write_region(origin, composite.px.as_flattened()).map_err(|e| error(e.to_string()))?;
    let mut image = Document::new("Fill input", size, ColorMode::Rgb, SampleType::F32);
    image.icc_profile = Some(crate::color_cmds::composite_profile(&st.doc).to_bytes());
    image.layers.push(Layer::new("Composite", LayerContent::Raster(surface)));
    crate::color_cmds::convert_document(&mut image, photocraft_cms::builtin::srgb(), s.color.settings.intent(), s.color.settings.bpc)?;
    image.depth = SampleType::U8;
    if let Some(layer) = image.layers.first_mut().and_then(Layer::surface_mut) { *layer = layer.try_convert(PixelFormat::RGBA8).map_err(|e| error(e.to_string()))?; }
    let mut mask = Document::new("Fill selection", size, ColorMode::Grayscale, SampleType::U8);
    mask.layers.push(Layer::new("Selection", LayerContent::Raster(selection.translated(-crop.x0, -crop.y0, crop))));
    Ok((json!({"documentId":format!("{:?}", st.doc.id), "revision":st.revision,
        "crop":{"x":crop.x0,"y":crop.y0,"width":crop.width(),"height":crop.height()}}), png(&image)?, png(&mask)?))
}

pub fn apply(s: &mut Session, p: &Value, bytes: &[u8]) -> Result<Value> {
    let st = s.active().ok_or(EngineError::NoDocument)?;
    if p.get("documentId").and_then(Value::as_str) != Some(&format!("{:?}", st.doc.id))
        || p.get("revision").and_then(Value::as_u64) != Some(st.revision) {
        return Err(error("原文档或选区已改变，生成结果未写入；请恢复原文档后重试"));
    }
    let crop = crop_bounds(s)?;
    if bytes.is_empty() || bytes.len() > 128 * 1024 * 1024 { return Err(error("填充结果为空或过大")); }
    // Accept only the PNG our host normalized to the original crop geometry; check IHDR before decode.
    if bytes.get(..8) != Some(b"\x89PNG\r\n\x1a\n") { return Err(error("填充结果必须是 PNG")); }
    let dim = |start: usize| bytes.get(start..start + 4).and_then(|v| <[u8;4]>::try_from(v).ok()).map(u32::from_be_bytes);
    if dim(16) != Some(crop.width()) || dim(20) != Some(crop.height()) { return Err(error("填充结果尺寸与提交选区不一致")); }
    let mut imported = photocraft_io::import("fill.png", bytes).map_err(|e| error(e.to_string()))?.document;
    let dest = s.active().ok_or(EngineError::NoDocument)?;
    let mask = dest.doc.selection.clone().ok_or_else(|| error("选区已取消"))?;
    let target = dest.doc.pixel_format();
    if !matches!(target.mode, ColorMode::Rgb | ColorMode::Grayscale | ColorMode::Cmyk | ColorMode::Lab) {
        return Err(error("请先将文档转换为 RGB、灰度、CMYK 或 Lab 模式"));
    }
    let profile = crate::color_cmds::document_profile(&dest.doc);
    crate::color_cmds::convert_document(&mut imported, &profile, s.color.settings.intent(), s.color.settings.bpc)?;
    let surface = imported.layers.first().and_then(Layer::surface).ok_or_else(|| error("填充结果没有像素"))?
        .try_convert(PixelFormat::new(target.mode, target.sample, true)).map_err(|e| error(e.to_string()))?
        .translated(crop.x0, crop.y0, imported.bounds());
    let name = p.get("name").and_then(Value::as_str).unwrap_or("生成式填充").chars().take(120).collect::<String>();
    let id = s.edit("生成式填充", |doc, active| {
        let mut layer = Layer::new(name, LayerContent::Raster(surface));
        layer.mask = Some(LayerMask { surface: mask, ..LayerMask::hide_all() });
        let id = layer.id;
        doc.layers.push(layer);
        *active = Some(id);
        Ok(id)
    })?;
    Ok(json!({"layerId":id.0}))
}

pub fn specs() -> Vec<CommandSpec> {
    vec![CommandSpec { id:"atelier.applyFill", label:"Generative Fill", menu:&[], shortcut:None,
        params:r#"{"documentId":string,"revision":u64,"data":base64 PNG,"name":string?}"#,
        enabled:|s| selection_bounds(s).map(|_| ()).ok_or_else(|| "no selection".into()),
        run:|s,p| {
            if p.get("data").and_then(Value::as_str).is_none_or(|v| v.len() > 172 * 1024 * 1024) { return Err(error("缺少有效填充图片")); }
            let (bytes, _) = crate::cmd::preset_import_cmds::file_bytes(p, "atelier.applyFill", "PNG")?;
            apply(s, p, &bytes)
        }, journal:false }]
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn masked_fill_preserves_holes_feather_color_depth_and_history() {
        for (mode, depth) in [(ColorMode::Rgb, SampleType::U8), (ColorMode::Rgb, SampleType::U16), (ColorMode::Grayscale, SampleType::F32), (ColorMode::Cmyk, SampleType::U8), (ColorMode::Lab, SampleType::U16)] {
            let mut s = Session::new();
            let mut doc = Document::new("Test", Size::new(12,10), mode, depth);
            let mut base = Layer::raster("Original", PixelFormat::new(mode, depth, true));
            base.surface_mut().unwrap().write_pixel(0,0, &vec![0.4; mode.color_channels()+1]);
            doc.layers.push(base);
            let mut mask = Surface::new(PixelFormat::GRAY8);
            mask.write_pixel(2,2,&[1.0]); mask.write_pixel(3,2,&[0.5]); mask.write_pixel(5,4,&[1.0]);
            doc.selection = Some(mask);
            s.add_document(doc, None);
            let original = s.active().unwrap().doc.clone();
            let (meta, image, mask_png) = snapshot(&s).unwrap();
            assert!(!image.is_empty() && !mask_png.is_empty());
            let mut generated = photocraft_io::import("fill.png", &image).unwrap().document;
            generated.layers[0].surface_mut().unwrap().write_pixel(2,2,&[1.0,0.0,0.0,1.0]);
            let bytes = png(&generated).unwrap();
            apply(&mut s, &meta, &bytes).unwrap();
            let result = s.active().unwrap().doc.clone();
            assert_eq!(result.layers.len(),2); assert_eq!(result.layers[0],original.layers[0]);
            assert_eq!((result.mode,result.depth,result.size),(mode,depth,original.size));
            let m = result.layers[1].mask.as_ref().unwrap();
            assert_eq!(m.value(4,3),0.0); assert!((m.value(3,2)-0.5).abs()<0.01); assert_eq!(m.value(2,2),1.0);
            assert!(apply(&mut s,&meta,&bytes).is_err());
            s.undo(); assert_eq!(s.active().unwrap().doc.layers,original.layers);
            s.redo(); assert_eq!(s.active().unwrap().doc.layers,result.layers);
            for ext in ["pcraft","psd"] {
                let saved=photocraft_io::export(&result,ext,&Default::default()).unwrap();
                let back=photocraft_io::import(&format!("test.{ext}"),&saved.bytes).unwrap().document;
                assert_eq!(back.layers.len(),2); assert_eq!(back.layers[1].mask.as_ref().unwrap().value(4,3),0.0);
            }
        }
    }
    #[test]
    fn invalid_or_stale_fill_cannot_mutate_document() {
        let mut s=Session::new();
        assert!(snapshot(&s).is_err()); assert!(apply(&mut s,&json!({}),&[]).is_err());
        s.add_document(Document::new("Empty",Size::new(8,8),ColorMode::Rgb,SampleType::U8),None);
        assert!(snapshot(&s).is_err());
        let before=s.active().unwrap().doc.clone();
        assert!(s.execute("atelier.applyFill",json!({"data":false})).is_err());
        assert_eq!(s.active().unwrap().doc.layers,before.layers);
    }
}

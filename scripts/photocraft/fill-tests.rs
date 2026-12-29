use photocraft_color::{ColorMode, PixelFormat, SampleType};
use photocraft_doc::{Document, Layer, Size};
use photocraft_engine::{Session, atelier_fill};
use serde_json::json;

#[test]
fn native_selections_keep_exact_masks_and_crop_coordinates() {
    for shape in ["rectangle", "lasso", "add-subtract", "feather", "edge"] {
        let mut s = Session::new();
        let mut doc = Document::new(shape, Size::new(192, 144), ColorMode::Rgb, SampleType::U8);
        let mut base = Layer::raster("Original", PixelFormat::RGBA8);
        base.surface_mut().unwrap().fill_rect(doc.bounds(), &[0.2, 0.4, 0.6, 1.0]);
        doc.layers.push(base);
        s.add_document(doc, None);
        s.execute("select.rect", json!({"x":90,"y":60,"width":32,"height":24})).unwrap();
        match shape {
            "lasso" => { s.execute("select.lasso", json!({"points":[[90,60],[120,65],[100,85]]})).unwrap(); }
            "add-subtract" => {
                s.execute("select.rect", json!({"x":140,"y":100,"width":12,"height":12,"mode":"add"})).unwrap();
                s.execute("select.rect", json!({"x":100,"y":68,"width":8,"height":8,"mode":"subtract"})).unwrap();
            }
            "feather" => { s.execute("select.modify.feather", json!({"radius":3})).unwrap(); }
            "edge" => { s.execute("select.rect", json!({"x":-5,"y":-5,"width":32,"height":24})).unwrap(); }
            _ => {}
        }
        let original = s.active().unwrap().doc.clone();
        let crop = atelier_fill::crop_bounds(&s).unwrap();
        if shape != "edge" { assert!(crop.x0 > 0); }
        let (meta, image, mask) = atelier_fill::snapshot(&s).unwrap();
        let mut generated = photocraft_io::import("input.png", &image).unwrap().document;
        let exported_mask = photocraft_io::import("mask.png", &mask).unwrap().document;
        assert_eq!(generated.size, Size::new(crop.width(), crop.height()));
        assert_eq!(exported_mask.size, generated.size);
        for y in 0..crop.height() as i32 { for x in 0..crop.width() as i32 {
            generated.layers[0].surface_mut().unwrap().write_pixel(x,y,&[x as f32 / 255.0,y as f32 / 255.0,0.0,1.0]);
        }}
        let result = photocraft_io::export(&generated,"png",&Default::default()).unwrap();
        atelier_fill::apply(&mut s,&meta,&result.bytes).unwrap();
        let filled = &s.active().unwrap().doc;
        assert_eq!(filled.layers[0],original.layers[0]);
        assert_eq!(filled.selection,original.selection);
        let before = photocraft_compose::render(&original,original.bounds());
        let after = photocraft_compose::render(filled,filled.bounds());
        let layer = &filled.layers[1];
        let (mut selected, mut actual, mut expected) = ([0.0], [0.0;4], [0.0;4]);
        let mut changed = 0;
        for y in 0..144i32 { for x in 0..192i32 {
            original.selection.as_ref().unwrap().read_pixel(x,y,&mut selected);
            assert!((layer.mask.as_ref().unwrap().value(x,y)-selected[0]).abs()<0.000001);
            let i = (y*192+x) as usize;
            if selected[0] == 0.0 { assert_eq!(after.px[i],before.px[i],"{shape} outside {x},{y}"); }
            else {
                layer.surface().unwrap().read_pixel(x,y,&mut actual);
                generated.layers[0].surface().unwrap().read_pixel(x-crop.x0,y-crop.y0,&mut expected);
                for c in 0..4 { assert!((actual[c]-expected[c]).abs()<0.01,"{shape} offset {x},{y}"); }
                changed += usize::from(after.px[i] != before.px[i]);
            }
        }}
        assert!(changed > 10);
        let layers = filled.layers.clone();
        s.undo(); assert_eq!(s.active().unwrap().doc.layers,original.layers);
        s.redo(); assert_eq!(s.active().unwrap().doc.layers,layers);
    }
}

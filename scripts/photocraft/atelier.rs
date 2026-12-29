//! Atelier's local, same-origin editor bridge. Upstream: PhotoCraft v0.20.2.
use std::cell::RefCell;
use photocraft_ui_egui::{PhotocraftApp, theme};
use serde_json::{Value, json};
use wasm_bindgen::prelude::*;

struct Request { id: u32, action: String, payload: Value, bytes: Vec<u8> }
thread_local! {
    static QUEUE: RefCell<Vec<Request>> = const { RefCell::new(Vec::new()) };
    static CONTEXT: RefCell<Option<egui::Context>> = const { RefCell::new(None) };
    static PALETTE: RefCell<Value> = const { RefCell::new(Value::Null) };
    static FILL: RefCell<Option<Value>> = const { RefCell::new(None) };
    static SELECTION: RefCell<Option<(String, u64, Value)>> = const { RefCell::new(None) };
}

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = window, js_name = atelierReply)]
    fn reply(id: u32, ok: bool, metadata: &str, image: &[u8], project: &[u8]);
    #[wasm_bindgen(catch, js_namespace = window, js_name = atelierDownload)]
    pub fn download(filename: &str, mime: &str, bytes: &[u8]) -> Result<bool, JsValue>;
}

#[wasm_bindgen]
pub fn atelier_request(id: u32, action: &str, payload: &str, bytes: &[u8]) -> Result<(), JsValue> {
    if bytes.len() > 256 * 1024 * 1024 { return Err(JsValue::from_str("文件超过 256 MB，请拆分后导入")); }
    let payload = serde_json::from_str(payload).map_err(|e| JsValue::from_str(&e.to_string()))?;
    QUEUE.with_borrow_mut(|queue| {
        if queue.len() >= 8 { return Err(JsValue::from_str("编辑器繁忙，请稍后再试")); }
        queue.push(Request { id, action: action.into(), payload, bytes: bytes.to_vec() });
        Ok(())
    })?;
    CONTEXT.with_borrow(|ctx| { if let Some(ctx) = ctx { ctx.request_repaint(); } });
    Ok(())
}

pub fn ready(ctx: egui::Context) {
    CONTEXT.with_borrow_mut(|current| *current = Some(ctx));
    reply(0, true, "{\"ready\":true}", &[], &[]);
}

pub fn process(app: &mut PhotocraftApp, ctx: &egui::Context) {
    // The host renders this row from the engine's menu catalogue.
    app.ui.panels.menu_bar = false;
    let queue = QUEUE.with_borrow_mut(std::mem::take);
    for request in queue {
        match run(app, ctx, &request) {
            Ok((metadata, image, project)) => reply(request.id, true, &metadata.to_string(), &image, &project),
            Err(error) => reply(request.id, false, &json!({"error": error}).to_string(), &[], &[]),
        }
    }
}

pub fn apply_palette(ctx: &egui::Context) {
    PALETTE.with_borrow(|palette| {
        if palette.is_null() { return; }
        let mut tokens = theme::Tokens::get(ctx);
        macro_rules! color { ($($key:ident),*) => { $(if let Some(value) = palette.get(stringify!($key)).and_then(Value::as_str).and_then(parse_color) { tokens.$key = value; })* }; }
        color!(chrome, dock, card, canvas, field, card_border, text, text_dim, text_faint, icon, separator, hover, pressed, accent);
        // Keep the empty workspace serene and noise-free, matching macOS creative apps.
        tokens.canvas_dot = tokens.canvas;
        if palette.get("pressed").is_none() {
            tokens.pressed = tokens.hover;
        }
        // Subtle AppKit-inspired corner geometry and tonal hierarchy.
        let radius = palette.get("radius").and_then(Value::as_f64).filter(|n| n.is_finite()).unwrap_or(16.0).clamp(12.0, 24.0);
        tokens.radius_sm = 6.0;
        tokens.radius = 8.0;
        tokens.radius_lg = 12.0;
        // The unsaved-changes prompt and primary dialog actions stay crisp and high-contrast.
        tokens.primary_bg = tokens.text;
        tokens.primary_text = tokens.chrome;
        tokens.accent_soft = tokens.hover;
        tokens.accent_border = tokens.text.gamma_multiply(0.18);
        tokens.accent_text = tokens.text;
        // Blend panel tab strips seamlessly into inspector cards instead of boxing headers.
        tokens.tab_strip = tokens.card;
        tokens.field_border = tokens.card_border;
        tokens.row_selected = tokens.hover;
        tokens.histogram_bg = tokens.canvas;
        tokens.shadow = egui::Color32::TRANSPARENT;
        let window_radius = egui::CornerRadius::same(radius.round() as u8);
        let control_radius = egui::CornerRadius::same(6);
        ctx.global_style_mut(|style| {
            let v = &mut style.visuals;
            v.panel_fill = tokens.chrome;
            v.window_fill = tokens.card;
            v.window_stroke = egui::Stroke::new(1.0, tokens.card_border);
            v.window_corner_radius = window_radius;
            v.menu_corner_radius = egui::CornerRadius::same(10);
            v.extreme_bg_color = tokens.field;
            v.faint_bg_color = tokens.card;
            // Let selected/pressed controls use their contrasting foreground.
            v.override_text_color = None;
            v.widgets.noninteractive.fg_stroke = egui::Stroke::new(1.0, tokens.text);
            v.window_shadow = egui::Shadow::NONE;
            v.popup_shadow = egui::Shadow::NONE;
            v.selection.bg_fill = tokens.text;
            v.selection.stroke = egui::Stroke::new(1.0, tokens.chrome);
            v.widgets.noninteractive.corner_radius = control_radius;
            v.widgets.inactive.corner_radius = control_radius;
            v.widgets.hovered.corner_radius = control_radius;
            v.widgets.active.corner_radius = control_radius;
            v.widgets.open.corner_radius = control_radius;
            v.widgets.inactive.bg_fill = tokens.field;
            v.widgets.inactive.weak_bg_fill = tokens.field;
            v.widgets.inactive.fg_stroke = egui::Stroke::new(1.0, tokens.text);
            v.widgets.inactive.bg_stroke = egui::Stroke::new(0.5, tokens.card_border);
            v.widgets.hovered.bg_fill = tokens.hover;
            v.widgets.hovered.weak_bg_fill = tokens.hover;
            v.widgets.hovered.fg_stroke = egui::Stroke::new(1.0, tokens.text);
            v.widgets.hovered.bg_stroke = egui::Stroke::new(0.5, tokens.card_border);
            // Primary actions are a crisp high-contrast fill matching Atelier.
            v.widgets.active.bg_fill = tokens.text;
            v.widgets.active.weak_bg_fill = tokens.text;
            v.widgets.active.fg_stroke = egui::Stroke::new(1.0, tokens.chrome);
            v.widgets.active.bg_stroke = egui::Stroke::NONE;
            v.widgets.open.bg_fill = tokens.text;
            v.widgets.open.weak_bg_fill = tokens.text;
            v.widgets.open.fg_stroke = egui::Stroke::new(1.0, tokens.chrome);
            style.spacing.item_spacing = egui::vec2(8.0, 6.0);
            style.spacing.button_padding = egui::vec2(10.0, 4.0);
        });
        ctx.data_mut(|data| data.insert_temp(egui::Id::unique("photocraft-theme"), tokens));
    });
}

fn parse_color(value: &str) -> Option<egui::Color32> {
    let hex = value.strip_prefix('#')?;
    let number = u32::from_str_radix(hex, 16).ok()?;
    match hex.len() {
        6 => Some(egui::Color32::from_rgb((number >> 16) as u8, (number >> 8) as u8, number as u8)),
        8 => Some(egui::Color32::from_rgba_unmultiplied((number >> 24) as u8, (number >> 16) as u8, (number >> 8) as u8, number as u8)),
        _ => None,
    }
}

type Output = (Value, Vec<u8>, Vec<u8>);
fn menu_tree(app: &PhotocraftApp) -> Value {
    use photocraft_ui_egui::{i18n, menus};
    use menus::native_menu::Node;
    fn nodes(items: &[Node], lang: i18n::Lang) -> Vec<Value> {
        items.iter().filter_map(|node| Some(match node {
            Node::Separator => json!({"separator":true}),
            Node::Item(item) => json!({"id":item.id, "label": if item.id.starts_with("window.document.") { item.label.clone() } else { i18n::tr_id(lang, &item.id, &item.label).to_string() }, "shortcut":item.shortcut, "enabled":item.enabled, "checked":item.checked}),
            Node::Submenu { label, children, .. } => json!({"label":i18n::tr(lang, label), "children":nodes(children, lang)}),
            Node::Standard(_) => return None,
        })).collect()
    }
    let lang = i18n::current();
    let bar = menus::native_menu::from_items(&menus::TOP_MENUS, &menus::menu_items(app));
    json!(bar.menus.iter().map(|menu| json!({"id":menu.title, "label":i18n::tr(lang, &menu.title), "children":nodes(&menu.children, lang)})).collect::<Vec<_>>())
}

fn run(app: &mut PhotocraftApp, ctx: &egui::Context, request: &Request) -> Result<Output, String> {
    let mut image = Vec::new();
    let mut project = Vec::new();
    let mut warnings = Vec::new();
    if FILL.with_borrow(|fill| fill.is_some()) && !matches!(request.action.as_str(), "status" | "fillFinish" | "applyFill" | "theme") {
        return Err("正在生成填充，请等待完成".into());
    }
    match request.action.as_str() {
        "fillSnapshot" => {
            if app.ui.transform.is_some() || ctx.input(|i| i.pointer.any_down()) { return Err("请先完成选区调整，再生成填充".into()); }
            let (mut meta, image, mask) = photocraft_engine::atelier_fill::snapshot(&app.session).map_err(|e| e.to_string())?;
            meta["fillToken"] = json!(request.id);
            meta["hasDocument"] = json!(true);
            FILL.with_borrow_mut(|fill| *fill = Some(meta.clone()));
            // For this action the second binary slot carries the selection PNG, not a project.
            return Ok((meta, image, mask));
        }
        "applyFill" => {
            let meta = FILL.with_borrow(|fill| fill.clone()).ok_or("填充快照已失效")?;
            if request.payload.get("fillToken") != meta.get("fillToken") { return Err("填充快照已失效".into()); }
            let mut params = meta;
            params["name"] = request.payload.get("name").cloned().unwrap_or(json!("生成式填充"));
            photocraft_engine::atelier_fill::apply(&mut app.session, &params, &request.bytes).map_err(|e| e.to_string())?;
            FILL.with_borrow_mut(|fill| *fill = None);
            ctx.request_repaint();
        }
        "fillFinish" => {
            FILL.with_borrow_mut(|fill| {
                if fill.as_ref().and_then(|v| v.get("fillToken")) == request.payload.get("fillToken") { *fill = None; }
            });
        }
        "menus" => return Ok((json!({"menus":menu_tree(app)}), image, project)),
        "command" => {
            let id = request.payload.get("id").and_then(Value::as_str).ok_or("缺少菜单命令")?;
            let item = photocraft_ui_egui::menus::menu_items(app).into_iter().find(|item| item.id == id).ok_or("未知菜单命令")?;
            if !item.enabled { return Err("当前文档暂不可用此操作".into()); }
            photocraft_ui_egui::menus::invoke(app, ctx, id, request.payload.get("params").cloned().unwrap_or(json!({})))?;
        }
        "font" => {
            let mut fonts = ctx.fonts(|fonts| fonts.definitions().clone());
            fonts.font_data.insert("Atelier CJK".into(), egui::FontData::from_owned(request.bytes.clone()).into());
            for family in fonts.families.values_mut() {
                if !family.iter().any(|name| name == "Atelier CJK") { family.push("Atelier CJK".into()); }
            }
            ctx.set_fonts(fonts);
            photocraft_ui_egui::served_fonts::install(app, ctx, vec![("Noto Sans SC".into(), request.bytes.clone())]);
        }
        "open" => {
            let name = request.payload.get("name").and_then(Value::as_str).ok_or("缺少文件名")?;
            if request.bytes.is_empty() { return Err("图片文件为空".into()); }
            warnings = app.open_automation_bytes(name, &request.bytes)?;
        }
        "snapshot" | "psd" => {
            let state = app.session.active().ok_or("请先打开图片或新建文档")?;
            let result = photocraft_io::export(&state.doc, if request.action == "psd" { "export.psd" } else { "export.png" }, &Default::default())
                .map_err(|e| e.to_string())?;
            image = result.bytes;
            warnings = result.warnings;
            if request.action == "snapshot" {
                // A bare extension preserves the user's document name inside the native bundle.
                project = photocraft_io::export(&state.doc, "pcraft", &Default::default()).map_err(|e| e.to_string())?.bytes;
            }
        }
        "saved" => {
            // An asynchronous host save may finish after another document/revision became active.
            if let Some(state) = app.session.active_mut()
                && request.payload.get("documentId").and_then(Value::as_str) == Some(&format!("{:?}", state.doc.id))
                && request.payload.get("revision").and_then(Value::as_u64) == Some(state.revision)
            { state.saved_revision = state.revision; }
        }
        "theme" => {
            let dark = request.payload.get("dark").and_then(Value::as_bool).unwrap_or(true);
            app.set_theme(ctx, if dark { theme::ThemeKind::Pro } else { theme::ThemeKind::ProLight });
            let language = request.payload.get("language").and_then(Value::as_str).unwrap_or("zh-hans");
            app.run("prefs.set", json!({"path":"interface.language", "value":language}))?;
            PALETTE.with_borrow_mut(|palette| *palette = request.payload.get("tokens").cloned().unwrap_or(Value::Null));
        }
        "new" | "undo" | "redo" => {
            let command = match request.action.as_str() { "new" => "file.new", "undo" => "edit.undo", _ => "edit.redo" };
            // A native edit may exhaust history between the host's status read and click.
            if request.action == "new" || photocraft_ui_egui::menus::is_enabled(app, command) {
                photocraft_ui_egui::menus::invoke(app, ctx, command, json!({}))?;
            }
        }
        "status" => {}
        _ => return Err("不支持的编辑操作".into()),
    }
    let state = app.session.active();
    let mut metadata = state.map_or_else(|| json!({"hasDocument":false}), |s| json!({
        "hasDocument":true, "name":s.doc.name, "width":s.doc.size.width, "height":s.doc.size.height,
        "documentId":format!("{:?}", s.doc.id), "revision":s.revision,
        "dirty":s.revision != s.saved_revision, "layers":s.doc.layers.len(), "warnings":warnings, "zoom":app.current_zoom(),
    }));
    metadata["canUndo"] = json!(photocraft_ui_egui::menus::is_enabled(app, "edit.undo"));
    metadata["canRedo"] = json!(photocraft_ui_egui::menus::is_enabled(app, "edit.redo"));
    metadata["uiStatus"] = json!(app.ui.status);
    metadata["selection"] = selection_status(app, ctx, &request.payload);
    Ok((metadata, image, project))
}

fn selection_status(app: &PhotocraftApp, ctx: &egui::Context, payload: &Value) -> Value {
    let Some(st) = app.session.active() else { return Value::Null };
    let key = format!("{:?}", st.doc.id);
    let bounds = SELECTION.with_borrow_mut(|cache| {
        if cache.as_ref().is_none_or(|(id, revision, _)| id != &key || *revision != st.revision) {
            let b = photocraft_engine::atelier_fill::selection_bounds(&app.session)
                .map(|b| json!([b.x0,b.y0,b.x1,b.y1])).unwrap_or(Value::Null);
            *cache = Some((key, st.revision, b));
        }
        cache.as_ref().map(|(_,_,b)| b.clone()).unwrap_or(Value::Null)
    });
    if bounds.is_null() { return Value::Null; }
    let Some(xf) = photocraft_ui_egui::canvas::ViewXform::active(app) else { return Value::Null };
    let read = |i| bounds.get(i).and_then(Value::as_i64).unwrap_or(0) as f32;
    let points = [xf.to_screen(read(0),read(1)),xf.to_screen(read(2),read(1)),xf.to_screen(read(0),read(3)),xf.to_screen(read(2),read(3))];
    let rect = egui::Rect::from_points(&points);
    let ratio = payload.get("pixelRatio").and_then(Value::as_f64).filter(|n| n.is_finite() && *n > 0.0).unwrap_or(1.0) as f32;
    let scale = ctx.pixels_per_point() / ratio;
    let coords = |r: egui::Rect| json!({"x":r.min.x*scale,"y":r.min.y*scale,"width":r.width()*scale,"height":r.height()*scale});
    json!({"bounds":bounds,"screen":coords(rect),"viewport":coords(xf.rect),
        "editing":app.ui.transform.is_some() || ctx.input(|i| i.pointer.any_down()) || !app.ui.dialogs.is_empty()})
}

// node scripts/photocraft/build.mjs <PhotoCraft v0.20.2 checkout> <wasm-bindgen 0.2.129 executable>
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { patchWebAdapter, patchReadbackContexts } from './web-compat.mjs';
const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(process.argv[2] || '.');
const bindgen = process.argv[3] || 'wasm-bindgen';
const revision = '7c12f647150f8e7b2e07718f7993b1fcaa57fefe';
if (execFileSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' }).trim() !== revision) throw new Error('Requires PhotoCraft v0.20.2 at the pinned commit');
if (!execFileSync(bindgen, ['--version'], { encoding: 'utf8' }).includes('0.2.129')) throw new Error('Requires wasm-bindgen 0.2.129');
// Upstream v0.18+ ships multi-layer Free Transform and its own brush tip pipeline, so the
// v0.17 interaction patch (kept in interaction.patch for reference) is no longer applied.
const exportPatch = resolve(here, 'export-ui.diff');
try {
    execFileSync('git', ['apply', '--reverse', '--check', exportPatch], { cwd: source, stdio: 'pipe' });
} catch {
    execFileSync('git', ['apply', '--check', exportPatch], { cwd: source, stdio: 'inherit' });
    execFileSync('git', ['apply', exportPatch], { cwd: source, stdio: 'inherit' });
}
function findAnchor(text, anchor) {
    if (text.includes(anchor)) return anchor;
    const crlf = anchor.replaceAll('\n', '\r\n');
    if (text.includes(crlf)) return crlf;
    return null;
}
function insert(file, anchor, replacement, marker) {
    const path = resolve(source, file), text = readFileSync(path, 'utf8');
    if (text.includes(marker)) return;
    const found = findAnchor(text, anchor);
    if (!found) throw new Error(`Missing build patch anchor: ${file} (${anchor.slice(0, 60)})`);
    const eol = found.includes('\r\n') ? '\r\n' : '\n';
    writeFileSync(path, text.replace(found, replacement.replaceAll('\n', eol)));
}
function replaceAny(file, anchors, replacement, marker) {
    const path = resolve(source, file), text = readFileSync(path, 'utf8');
    if (text.includes(marker)) return;
    for (const candidate of anchors) {
        const found = findAnchor(text, candidate);
        if (found) {
            const eol = found.includes('\r\n') ? '\r\n' : '\n';
            writeFileSync(path, text.replace(found, replacement.replaceAll('\n', eol)));
            return;
        }
    }
    throw new Error(`Missing build patch anchor: ${file} (${anchors[0].slice(0, 60)})`);
}
insert('crates/ui-egui/src/panels/title_bar.rs', 'ctx.send_viewport_cmd(egui::ViewportCommand::Title(want));', '#[cfg(not(target_arch = "wasm32"))] // Atelier web host owns its title\n        ctx.send_viewport_cmd(egui::ViewportCommand::Title(want));', 'Atelier web host owns its title');
insert('crates/ui-egui/src/panels/chrome_ui.rs', 'egui::Button::selectable(on, *label)', 'egui::Button::selectable(on, tl!(*label))', 'egui::Button::selectable(on, tl!(*label))');
const bridgePath = resolve(source, 'apps/photocraft-web/src/atelier.rs');
const bridgeSource = readFileSync(resolve(here, 'atelier.rs'), 'utf8');
if (!existsSync(bridgePath) || readFileSync(bridgePath, 'utf8') !== bridgeSource) writeFileSync(bridgePath, bridgeSource);
const fillPath = resolve(source, 'crates/engine/src/atelier_fill.rs');
const fillSource = readFileSync(resolve(here, 'fill.rs'), 'utf8');
if (!existsSync(fillPath) || readFileSync(fillPath, 'utf8') !== fillSource) writeFileSync(fillPath, fillSource);
copyFileSync(resolve(here, 'fill-tests.rs'), resolve(source, 'crates/engine/tests/atelier_fill.rs'));
insert('crates/engine/src/lib.rs', 'pub mod adjust_params;', 'pub mod adjust_params;\npub mod atelier_fill;', 'pub mod atelier_fill;');
insert('crates/engine/src/cmd.rs', '    v.extend(crate::layer_style::specs());', '    v.extend(crate::atelier_fill::specs());\n    v.extend(crate::layer_style::specs());', 'crate::atelier_fill::specs()');
insert('apps/photocraft-web/src/main.rs', 'mod web;', 'mod web;\n#[cfg(target_arch = "wasm32")]\nmod atelier;', 'mod atelier;');
insert('apps/photocraft-web/Cargo.toml', '[dependencies]', '[dependencies]\nserde_json = { workspace = true }', '[dependencies]\nserde_json');
insert('apps/photocraft-web/src/web.rs', 'guard_unload(unsaved.clone());', 'guard_unload(unsaved.clone());\n                    crate::atelier::ready(cc.egui_ctx.clone());', 'crate::atelier::ready');
insert('apps/photocraft-web/src/web.rs', 'self.app.logic_frame(ctx, frame);', 'crate::atelier::process(&mut self.app, ctx);\n        self.app.logic_frame(ctx, frame);\n        crate::atelier::apply_palette(ctx);', 'crate::atelier::process');
insert('apps/photocraft-web/src/web.rs', '    let parts = js_sys::Array::of1(&js_sys::Uint8Array::from(bytes));',
    '    if crate::atelier::download(&name, mime_for(&name), bytes).map_err(js)? { return Ok(()); }\n    let parts = js_sys::Array::of1(&js_sys::Uint8Array::from(bytes));', 'crate::atelier::download');
insert('apps/photocraft-web/src/web.rs',
    'load_prefs: Some(Box::new(|| local_storage()?.get_item(PREFS_KEY).ok().flatten())),',
    'load_prefs: Some(Box::new(|| local_storage()?.get_item(PREFS_KEY).ok().flatten().filter(|s| !s.trim().is_empty()))), // Atelier ignore empty prefs',
    'Atelier ignore empty prefs');
const startPath = resolve(source, 'crates/ui-egui/src/canvas/start_screen.rs');
const startOriginal = execFileSync('git', ['show', 'HEAD:crates/ui-egui/src/canvas/start_screen.rs'], { cwd: source, encoding: 'utf8' });
const startSource = startOriginal.replace('pub(super) fn start_screen(app: &mut PhotocraftApp, ui: &mut egui::Ui) {', 'pub(super) fn start_screen(app: &mut PhotocraftApp, ui: &mut egui::Ui) {\n    if cfg!(target_arch = "wasm32") { atelier_start_screen(app, ui); return; }') + readFileSync(resolve(here, 'start-screen.rs'), 'utf8');
if (readFileSync(startPath, 'utf8') !== startSource) writeFileSync(startPath, startSource);
insert('crates/ui-egui/src/canvas/wheel_nav.rs', 'let f = NOTCH.powf(dy / notch);', 'let f = if cfg!(target_arch = "wasm32") { (dy * 0.001).exp() } else { NOTCH.powf(dy / notch) }; // Atelier wheel sensitivity', 'Atelier wheel sensitivity');
insert('crates/ui-egui/src/widgets/panel.rs', 'let v = &mut ui.style_mut().visuals;', `let v = &mut ui.style_mut().visuals;
    if cfg!(target_arch = "wasm32") {
        // Atelier secondary lists use the same neutral hover and no shadow.
        v.widgets.hovered.weak_bg_fill = t.hover;
        v.widgets.hovered.bg_fill = t.hover;
        v.widgets.hovered.fg_stroke = Stroke::new(1.0, t.text);
        v.popup_shadow = egui::Shadow::NONE;
        return;
    }`, 'Atelier secondary lists');
insert('crates/ui-egui/src/widgets/panel.rs',
    'if pro { egui::Margin::same(8) } else { egui::Margin { left: 8, right: 8, top: 6, bottom: 10 } }',
    'if cfg!(target_arch = "wasm32") { egui::Margin::symmetric(10, 8) } else if pro { egui::Margin::same(8) } else { egui::Margin { left: 8, right: 8, top: 6, bottom: 10 } } // Atelier airy panel margin',
    'Atelier airy panel margin');
const chromePath = resolve(source, 'crates/ui-egui/src/atelier_chrome.rs');
const chromeSource = readFileSync(resolve(here, 'atelier-chrome.rs'), 'utf8');
if (!existsSync(chromePath) || readFileSync(chromePath, 'utf8') !== chromeSource) writeFileSync(chromePath, chromeSource);
insert('crates/ui-egui/src/lib.rs', 'mod canvas;', 'mod canvas;\nmod atelier_chrome;', 'mod atelier_chrome;');
insert('crates/ui-egui/src/panels/color.rs', 'let w = ui.available_width();', 'let w = (ui.available_width() - if cfg!(target_arch = "wasm32") { 8.0 } else { 0.0 }).max(0.0); // Atelier hue marker gutter', 'Atelier hue marker gutter');
insert('crates/ui-egui/src/panels/color.rs',
    '    p.rect_filled(bgr, 2.0, c32(app.session.tools.background));\n    p.rect_stroke(bgr, 2.0, Stroke::new(1.0, t.field_border), StrokeKind::Outside);\n    if bg_active {\n        p.rect_stroke(bgr.expand(2.0), 2.0, frame, StrokeKind::Outside);\n    }\n    p.rect_filled(fgr, 2.0, c32(app.session.tools.foreground));\n    p.rect_stroke(fgr, 2.0, Stroke::new(1.0, Color32::from_gray(210)), StrokeKind::Outside);\n    if !bg_active {\n        p.rect_stroke(fgr.expand(2.0), 2.0, frame, StrokeKind::Outside);\n    }',
    '    let chip_r = if cfg!(target_arch = "wasm32") { 5.0 } else { 2.0 }; // Atelier macOS swatch radius\n    p.rect_filled(bgr, chip_r, c32(app.session.tools.background));\n    p.rect_stroke(bgr, chip_r, Stroke::new(1.0, t.field_border), StrokeKind::Outside);\n    if bg_active {\n        p.rect_stroke(bgr.expand(2.0), chip_r + 1.0, frame, StrokeKind::Outside);\n    }\n    p.rect_filled(fgr, chip_r, c32(app.session.tools.foreground));\n    p.rect_stroke(fgr, chip_r, Stroke::new(1.0, t.text.gamma_multiply(0.5)), StrokeKind::Outside);\n    if !bg_active {\n        p.rect_stroke(fgr.expand(2.0), chip_r + 1.0, frame, StrokeKind::Outside);\n    }',
    'Atelier macOS swatch radius');
insert('crates/ui-egui/src/panels/color.rs',
    '        ui.painter().rect_stroke(field, 0.0, Stroke::new(1.0, t.separator), StrokeKind::Outside);',
    '        if !cfg!(target_arch = "wasm32") { ui.painter().rect_stroke(field, 0.0, Stroke::new(1.0, t.separator), StrokeKind::Outside); } // Atelier rounded SV field',
    'Atelier rounded SV field');
insert('crates/ui-egui/src/panels/color.rs',
    '        painter.circle_stroke(knob, 6.5, Stroke::new(1.0, Color32::from_black_alpha(160)));',
    '        painter.circle_stroke(knob, 6.5, Stroke::new(1.0, Color32::from_black_alpha(160)));\n        crate::atelier_chrome::mask_corners(ui, field, 6.0, t.card, Stroke::new(1.0, t.card_border)); // Atelier SV corner mask',
    'Atelier SV corner mask');
insert('crates/ui-egui/src/panels/color.rs',
    '        ui.painter().add(color_grid(strip, 24, |_, y| hsva_color32(strip_at(y))));',
    '        ui.painter().add(color_grid(strip, 24, |_, y| hsva_color32(strip_at(y))));\n        crate::atelier_chrome::mask_corners(ui, strip, 5.0, t.card, Stroke::new(1.0, t.card_border)); // Atelier strip corner mask',
    'Atelier strip corner mask');
insert('crates/ui-egui/src/panels/color.rs',
    '        let tri = vec![pos2(strip.right() + 1.0, y), pos2(strip.right() + 6.0, y - 4.0), pos2(strip.right() + 6.0, y + 4.0)];\n        ui.painter().add(egui::Shape::convex_polygon(tri, t.text, Stroke::NONE));',
    '        if cfg!(target_arch = "wasm32") {\n            let mark = Rect::from_center_size(pos2(strip.right() + 4.5, y), vec2(4.5, 6.0));\n            ui.painter().rect_filled(mark, 2.0, t.text);\n        } else {\n            let tri = vec![pos2(strip.right() + 1.0, y), pos2(strip.right() + 6.0, y - 4.0), pos2(strip.right() + 6.0, y + 4.0)];\n            ui.painter().add(egui::Shape::convex_polygon(tri, t.text, Stroke::NONE));\n        } // Atelier hue pill marker',
    'Atelier hue pill marker');
replaceAny('crates/ui-egui/src/panels/panel_docking.rs',
    ['style.min_pane = 0.0;\n    if cfg!(target_arch = "wasm32") { style.gap = 2.0; } // Atelier compact dock', 'style.min_pane = 0.0;'],
    'style.min_pane = 0.0;\n    if cfg!(target_arch = "wasm32") { style.gap = 6.0; } // Atelier macOS dock gap',
    'Atelier macOS dock gap');
replaceAny('crates/ui-egui/src/panels/panel_docking.rs',
    ['style.tab_height = if t.pro { 28.0 } else { 40.0 };'],
    'style.tab_height = if cfg!(target_arch = "wasm32") { 32.0 } else if t.pro { 28.0 } else { 40.0 }; // Atelier macOS tab height',
    'Atelier macOS tab height');
insert('crates/ui-egui/src/panels/panel_docking.rs', 'pub(crate) fn show(app: &mut PhotocraftApp, ui: &mut egui::Ui) {', `pub(crate) fn show(app: &mut PhotocraftApp, ui: &mut egui::Ui) {
    // Atelier: hidden iframes and minimized WebView2 windows have no drawable dock space.
    // Wait for a valid viewport before changing or validating the existing workspace.
    let viewport = ui.available_rect_before_wrap();
    if !viewport.is_finite() || viewport.width() <= 0.0 || viewport.height() <= 0.0 { return; }
`, 'Atelier: hidden iframes');
insert('crates/ui-egui/src/panels/panel_docking.rs', 'if let Some(error) = output.error.take() {', 'crate::atelier_chrome::dock(ui, area);\n    if let Some(error) = output.error.take() {', 'crate::atelier_chrome::dock');
replaceAny('crates/ui-egui/src/panels/dock.rs',
    [
        'let (rw, rb) = if cfg!(target_arch = "wasm32") { (32.0, 28.0) } else if t.pro { (36.0, 28.0) } else { (44.0, 32.0) }; // Atelier compact rail',
        'let (rw, rb) = if t.pro { (36.0, 28.0) } else { (44.0, 32.0) };',
    ],
    'let (rw, rb) = if cfg!(target_arch = "wasm32") { (36.0, 28.0) } else if t.pro { (36.0, 28.0) } else { (44.0, 32.0) }; // Atelier macOS rail',
    'Atelier macOS rail');
insert('crates/ui-egui/src/panels/dock.rs',
    '.inner_margin(egui::Margin::symmetric(if cfg!(target_arch = "wasm32") { 2 } else { 4 }, 8))',
    '.inner_margin(egui::Margin::symmetric(4, 8))',
    '.inner_margin(egui::Margin::symmetric(4, 8))');
insert('crates/ui-egui/src/panels/dock.rs',
    'ui.painter().line_segment([pos2(x, r.top() - 8.0), pos2(x, r.bottom() + 8.0)], Stroke::new(1.0, t.separator));',
    'if !cfg!(target_arch = "wasm32") { ui.painter().line_segment([pos2(x, r.top() - 8.0), pos2(x, r.bottom() + 8.0)], Stroke::new(1.0, t.separator)); } // Atelier borderless rail',
    'Atelier borderless rail');
insert('crates/ui-egui/src/panels/toolbar.rs',
    'let (w1, bx, m) = if t.pro { (40.0, 30.0, 5i8) } else { (50.0, 36.0, 7i8) };',
    'let (w1, bx, m) = if cfg!(target_arch = "wasm32") { (44.0, 30.0, 7i8) } else if t.pro { (40.0, 30.0, 5i8) } else { (50.0, 36.0, 7i8) }; // Atelier macOS toolbar',
    'Atelier macOS toolbar');
insert('crates/ui-egui/src/panels/toolbar.rs',
    'ui.spacing_mut().item_spacing = vec2(2.0, 3.0);',
    'ui.spacing_mut().item_spacing = if cfg!(target_arch = "wasm32") { vec2(2.0, 4.0) } else { vec2(2.0, 3.0) }; // Atelier toolbar spacing',
    'Atelier toolbar spacing');
insert('crates/ui-egui/src/panels/options_bar.rs',
    '(true, false) => 36.0,\n        (true, true) => 30.0,',
    '(true, false) => if cfg!(target_arch = "wasm32") { 40.0 } else { 36.0 }, // Atelier macOS options bar\n        (true, true) => if cfg!(target_arch = "wasm32") { 32.0 } else { 30.0 },',
    'Atelier macOS options bar');
insert('crates/ui-egui/src/panels/status_bar.rs',
    'if t.pro { (24.0, 18.0) } else { (30.0, 22.0) }',
    'if cfg!(target_arch = "wasm32") { (28.0, 20.0) } else if t.pro { (24.0, 18.0) } else { (30.0, 22.0) } // Atelier macOS status bar',
    'Atelier macOS status bar');
insert('crates/ui-egui/src/canvas/tabs.rs', '    documents(app, ui);', `    let atelier_rect = ui.available_rect_before_wrap();
    documents(app, ui);
    crate::atelier_chrome::frame(ui, atelier_rect, 12.0, Stroke::NONE);`, 'let atelier_rect');
insert('crates/ui-egui/src/canvas/tabs.rs', 'ui.painter().rect_stroke(cell, 0, stroke, egui::StrokeKind::Inside);', `if cfg!(target_arch = "wasm32") {
                crate::atelier_chrome::frame(ui, cell, 10.0, Stroke::new(1.0, t.text.gamma_multiply(if d == active_doc { 0.42 } else { 0.18 })));
            } else { ui.painter().rect_stroke(cell, 0, stroke, egui::StrokeKind::Inside); }`, 'frame(ui, cell');
insert('crates/ui-egui/src/canvas.rs', 'finish_canvas_view(app, ui, &mut view, &tail);', `finish_canvas_view(app, ui, &mut view, &tail);
    if cfg!(target_arch = "wasm32") {
        let inset = if app.ui.view.shows_scrollbars() { crate::scrollbars::THICKNESS } else { 0.0 };
        let surface = Rect::from_min_max(rect.min, rect.max - egui::vec2(inset, inset));
        crate::atelier_chrome::frame(ui, surface, 12.0, Stroke::NONE);
    }`, 'frame(ui, surface');
// Apply to both open-document and loading tabs, without changing their interactions.
// Keep the web canvas scrollbars inside its rounded surface, with transparent tracks.
insert('crates/ui-egui/src/canvas.rs',
    'let inset = if app.ui.view.shows_scrollbars() { crate::scrollbars::THICKNESS } else { 0.0 };',
    'let inset = 0.0; // Atelier overlay scrollbar surface', 'Atelier overlay scrollbar surface');
insert('crates/ui-egui/src/canvas/scrollbars.rs',
    'let (hr, vr) = bar_rects(rect, ex.is_some(), ey.is_some());',
    'let bar_area = if cfg!(target_arch = "wasm32") { rect.shrink(4.0) } else { rect }; // Atelier inset scrollbar hit areas\n    let (hr, vr) = bar_rects(bar_area, ex.is_some(), ey.is_some());', 'Atelier inset scrollbar hit areas');
insert('crates/ui-egui/src/canvas/scrollbars.rs',
    'if let (Some(r), Some(_)) = (hr, vr) {',
    'if let (Some(r), Some(_)) = (hr, vr)\n        && !cfg!(target_arch = "wasm32") { // Atelier transparent scrollbar corner', 'Atelier transparent scrollbar corner');
insert('crates/ui-egui/src/canvas/scrollbars.rs',
    'painter.rect_filled(bar, 0.0, t.chrome);',
    'if !cfg!(target_arch = "wasm32") { painter.rect_filled(bar, 0.0, t.chrome); } // Atelier transparent scrollbar track', 'Atelier transparent scrollbar track');
insert('crates/ui-egui/src/canvas/scrollbars.rs',
    'painter.line_segment(edge, egui::Stroke::new(1.0, t.separator));',
    'if !cfg!(target_arch = "wasm32") { painter.line_segment(edge, egui::Stroke::new(1.0, t.separator)); } // Atelier borderless scrollbar', 'Atelier borderless scrollbar');
const tabsPath = resolve(source, 'crates/ui-egui/src/canvas/tabs.rs');
let tabsSource = readFileSync(tabsPath, 'utf8');
const tabSeparator = 'ui.painter().line_segment([r.right_top(), r.right_bottom()], Stroke::new(1.0, t.separator));';
if (!tabsSource.includes('atelier_chrome::tab')) {
    if (!tabsSource.includes(tabSeparator)) throw new Error('Missing document tab chrome anchor');
    tabsSource = tabsSource.replaceAll(tabSeparator, `if cfg!(target_arch = "wasm32") { crate::atelier_chrome::tab(ui, r, sel); } else { ${tabSeparator} }`);
    writeFileSync(tabsPath, tabsSource);
}
// Modern browsers/WebView2 support SIMD; vectorise the large soft-brush pixel loops.
execFileSync('cargo', ['build', '--locked', '-p', 'photocraft-web', '--target', 'wasm32-unknown-unknown', '--profile', 'wasm-release', '--config', 'target.wasm32-unknown-unknown.rustflags=["-C", "target-feature=+simd128"]'], { cwd: source, stdio: 'inherit' });
const output = resolve(here, '../../public/photocraft');
mkdirSync(resolve(output, 'engine'), { recursive: true });
execFileSync(bindgen, [resolve(source, 'target/wasm32-unknown-unknown/wasm-release/photocraft-web.wasm'), '--target', 'web', '--no-typescript', '--out-dir', resolve(output, 'engine'), '--out-name', 'photocraft_web'], { stdio: 'inherit' });
const wasm = readFileSync(resolve(output, 'engine/photocraft_web_bg.wasm'));
const glue = resolve(output, 'engine/photocraft_web.js');
writeFileSync(glue, patchReadbackContexts(patchWebAdapter(readFileSync(glue, 'utf8'))));
for (const name of ['LICENSE-MIT', 'LICENSE-APACHE', 'NOTICE', 'ATTRIBUTION.md']) copyFileSync(resolve(source, name), resolve(output, name));
writeFileSync(resolve(output, 'ATTRIBUTION.md'), readFileSync(resolve(output, 'ATTRIBUTION.md'), 'utf8') + '\n## Atelier additions\n\n| Path | Title | Author | Source | License |\n|---|---|---|---|---|\n| `fonts/NotoSansSC.ttf` | Noto Sans SC | The Noto Project Authors | https://github.com/google/fonts/tree/main/ofl/notosanssc | SIL Open Font License 1.1, `fonts/OFL.txt` |\n\nThe bundled web shell is modified with a local Atelier import/export and theme bridge; see `version.json` and `scripts/photocraft/atelier.rs` in the host source tree.\n');
for (const name of ['assets/fonts/OFL-Inter.txt', 'assets/fonts/OFL-JetBrainsMono.txt', 'assets/icons/LICENSE-lucide.txt', 'assets/icons/LICENSE-noun-magnetic-lasso.txt', 'assets/icons/LICENSE-symmetry-axes.txt', 'assets/app-icon/LICENSE.txt', 'assets/dict/LICENSE-SCOWL.txt', 'crates/algo/data/LICENSE-libfacedetection.txt', 'crates/ui-egui/src/LICENSE-solarized.txt', 'crates/ui-egui/src/i18n/LICENSE-translations.txt']) {
    mkdirSync(dirname(resolve(output, name)), { recursive: true });
    copyFileSync(resolve(source, name), resolve(output, name));
}
writeFileSync(resolve(output, 'version.json'), JSON.stringify({ version: '0.20.2', revision, wasmBindgen: '0.2.129', wasmSha256: createHash('sha256').update(wasm).digest('hex'), fontSha256: createHash('sha256').update(readFileSync(resolve(output, 'fonts/NotoSansSC.ttf'))).digest('hex'), modifications: 'Atelier local import, selection-scoped generative fill, snapshot, PSD export, palette and Chinese font bridge' }, null, 2) + '\n');

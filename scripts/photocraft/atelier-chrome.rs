//! Atelier chrome for the embedded editor; document pixels and hit regions stay unchanged.
use egui::{Color32, Rect, Stroke, Ui};

pub(crate) fn modal<T>(modal: egui::Modal, ctx: &egui::Context, contents: impl FnOnce(&mut Ui) -> T) -> egui::ModalResponse<T> {
    let modal = if cfg!(target_arch = "wasm32") {
        modal.frame(egui::Frame::popup(&ctx.global_style()).inner_margin(20))
    } else { modal };
    modal.show(ctx, |ui| {
        if cfg!(target_arch = "wasm32") {
            ui.spacing_mut().item_spacing = egui::vec2(12.0, 10.0);
        }
        contents(ui)
    })
}

pub(crate) fn mask_corners(ui: &Ui, rect: Rect, radius: f32, color: Color32, stroke: Stroke) {
    if !cfg!(target_arch = "wasm32") || !rect.is_finite() || !rect.is_positive() { return; }
    let radius = radius.min(rect.width() / 2.0).min(rect.height() / 2.0);
    // egui clips to rectangles. Cover only the four corner wedges with the surrounding surface.
    let mut mesh = egui::Mesh::default();
    for (corner, sign) in [(rect.left_top(), egui::vec2(1.0, 1.0)), (rect.right_top(), egui::vec2(-1.0, 1.0)),
        (rect.right_bottom(), egui::vec2(-1.0, -1.0)), (rect.left_bottom(), egui::vec2(1.0, -1.0))] {
        let start = mesh.vertices.len() as u32;
        mesh.colored_vertex(corner, color);
        for step in 0..=14 {
            let angle = step as f32 * std::f32::consts::FRAC_PI_2 / 14.0;
            mesh.colored_vertex(corner + egui::vec2(sign.x * radius * (1.0 - angle.cos()), sign.y * radius * (1.0 - angle.sin())), color);
            if step > 0 { mesh.add_triangle(start, start + step, start + step + 1); }
        }
    }
    ui.painter().add(egui::Shape::mesh(mesh));
    if stroke.width > 0.0 && stroke.color != Color32::TRANSPARENT {
        ui.painter().rect_stroke(rect, radius, stroke, egui::StrokeKind::Inside);
    }
}

pub(crate) fn frame(ui: &Ui, rect: Rect, radius: f32, stroke: Stroke) {
    if !cfg!(target_arch = "wasm32") || !rect.is_finite() || !rect.is_positive() { return; }
    let color = crate::theme::Tokens::get(ui.ctx()).chrome;
    mask_corners(ui, rect, radius, color, stroke);
}

pub(crate) fn dock(ui: &Ui, area: egui::Id) {
    use craft_ui::docking::{Divider, DockArea, Hit};
    if !cfg!(target_arch = "wasm32") { return; }
    let hits = DockArea::<String>::hit_rects(ui.ctx(), area);
    for (hit, bar) in &hits {
        let Hit::ColumnBar(panel) = hit else { continue };
        let button = hits.iter().find(|(h, _)| h == &Hit::Collapse(panel.clone()));
        let divider = hits.iter().find(|(h, _)| h == &Hit::Divider(Divider::Column(panel.clone())));
        if let (Some((_, button)), Some((_, divider))) = (button, divider) {
            let bar = bar.union(*button);
            let rect = Rect::from_min_max(egui::pos2(bar.left(), bar.top()), egui::pos2(bar.right(), divider.bottom()));
            let t = crate::theme::Tokens::get(ui.ctx());
            // Replace square column edges and full-height resize highlight with one calm rounded macOS card.
            ui.painter().rect_filled(*divider, 0.0, t.chrome);
            ui.painter().rect_stroke(rect, 0.0, Stroke::new(2.0, t.chrome), egui::StrokeKind::Inside);
            frame(ui, rect, 12.0, Stroke::new(1.0, t.card_border));
            if ui.rect_contains_pointer(divider.expand(3.0)) {
                let center = divider.center();
                let half = 22.0_f32.min(rect.height() / 4.0);
                let pill = Rect::from_center_size(center, egui::vec2(3.0, half * 2.0));
                ui.painter().rect_filled(pill, 1.5, t.text_faint);
            }
        }
    }
}

pub(crate) fn tab(ui: &Ui, rect: Rect, selected: bool) {
    let t = crate::theme::Tokens::get(ui.ctx());
    let rect = rect.shrink2(egui::vec2(2.0, 2.0));
    if selected {
        ui.painter().rect_filled(rect, 7.0, t.card);
        ui.painter().rect_stroke(rect, 7.0, Stroke::new(1.0, t.text.gamma_multiply(0.16)), egui::StrokeKind::Inside);
    } else if ui.rect_contains_pointer(rect) {
        ui.painter().rect_filled(rect, 7.0, t.hover);
    }
}

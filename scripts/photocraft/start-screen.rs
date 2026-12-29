
// Atelier minimalist macOS-inspired empty canvas with New/Open actions.
fn atelier_start_screen(app: &mut PhotocraftApp, ui: &mut egui::Ui) {
    let t = crate::theme::Tokens::get(ui.ctx());
    let area = ui.available_rect_before_wrap();
    paint_dots(ui, area, app.session.prefs().interface.show_canvas_dots);
    open_on_double_click(app, ui, area);
    let zh = crate::i18n::current().code().starts_with("zh");
    let heading = if zh { "新建或打开文档" } else { "Create or open a document" };
    let hint = if zh { "拖入图片或 PSD 即可开始编辑" } else { "Drop an image or PSD to begin" };
    let button_w = 142.0_f32.min((area.width() - 32.0).max(40.0));
    let horizontal = area.width() >= button_w * 2.0 + 10.0;
    let buttons_w = if horizontal { button_w * 2.0 + 10.0 } else { button_w };
    let buttons_h = if horizontal { 36.0 } else { 82.0 };
    let compact = area.height() < 220.0;
    let card_h = if compact { buttons_h } else { 52.0 + 16.0 + 22.0 + 6.0 + 18.0 + 22.0 + buttons_h };
    let card = Rect::from_center_size(area.center(), egui::vec2(buttons_w.max(260.0).min(area.width() - 16.0), card_h));
    ui.scope_builder(egui::UiBuilder::new().max_rect(card), |ui| {
        ui.vertical_centered(|ui| {
            if !compact {
                let (badge, _) = ui.allocate_exact_size(egui::vec2(52.0, 52.0), Sense::hover());
                ui.painter().rect_filled(badge, 14.0, t.chrome);
                ui.painter().rect_stroke(badge, 14.0, egui::Stroke::new(1.0, t.card_border), egui::StrokeKind::Inside);
                crate::icons::paint(ui, badge, "layers", 22.0, t.text_dim);
                ui.add_space(16.0);
                ui.label(egui::RichText::new(heading).font(crate::theme::medium(15.0)).color(t.text));
                ui.add_space(6.0);
                ui.label(egui::RichText::new(hint).size(12.0).color(t.text_faint));
                ui.add_space(22.0);
            }
            ui.allocate_ui_with_layout(
                egui::vec2(buttons_w, buttons_h),
                if horizontal { egui::Layout::left_to_right(egui::Align::Center) } else { egui::Layout::top_down(egui::Align::Center) },
                |ui| {
                    ui.spacing_mut().item_spacing = egui::vec2(10.0, 10.0);
                    for (label, command, primary) in [("New document…", "file.new", true), ("Open…", "file.open", false)] {
                        let text = egui::RichText::new(format!("{}  {}", if primary { "+" } else { "↗" }, crate::i18n::tr(crate::i18n::current(), label)))
                            .font(crate::theme::medium(12.5))
                            .color(if primary { t.chrome } else { t.text });
                        let button = egui::Button::new(text)
                            .min_size(egui::vec2(button_w, 36.0))
                            .corner_radius(8)
                            .fill(if primary { t.text } else { t.field })
                            .stroke(if primary { egui::Stroke::NONE } else { egui::Stroke::new(0.5, t.card_border) });
                        if ui.add(button).clicked() {
                            let ctx = ui.ctx().clone();
                            if let Err(error) = crate::menus::invoke(app, &ctx, command, serde_json::json!({})) {
                                app.ui.status = error;
                                app.ui.status_error = true;
                            }
                        }
                    }
                },
            );
        });
    });
}

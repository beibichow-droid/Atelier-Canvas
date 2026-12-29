use serde::{Deserialize, Serialize};
use std::{collections::HashMap, sync::Mutex};
#[cfg(windows)]
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
#[cfg(windows)]
use tauri::{
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder,
};
use tauri::{Emitter, Manager, WebviewWindow};

#[cfg(windows)]
#[link(name = "user32")]
extern "system" {
    fn GetForegroundWindow() -> *mut core::ffi::c_void;
    fn SetForegroundWindow(hwnd: *mut core::ffi::c_void) -> i32;
}

const PANEL: &str = "system-tray";

#[derive(Clone, Default, Deserialize, Serialize)]
pub struct TraySnapshot {
    items: Vec<TrayItem>,
    theme: HashMap<String, String>,
}

#[derive(Clone, Deserialize, Serialize)]
pub struct TrayItem {
    kind: String,
    id: String,
    title: String,
    busy: bool,
}

fn show_main_window(window: &WebviewWindow) -> tauri::Result<()> {
    window.show()?;
    if window.is_minimized()? {
        window.unminimize()?;
    }
    window.set_focus()
}

#[cfg(windows)]
pub fn single_instance_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_single_instance::init(|app, _, _| {
        let _ = dismiss_system_tray(app.clone());
        if let Some(window) = app.get_webview_window("main") {
            if let Err(error) = show_main_window(&window) {
                log::warn!("[lifecycle] 恢复已有窗口失败: {error}");
            }
        }
    })
}

#[tauri::command]
pub fn system_tray_available(app: tauri::AppHandle) -> bool {
    #[cfg(windows)]
    return app.tray_by_id("atelier-main").is_some();
    #[cfg(not(windows))]
    {
        let _ = app;
        false
    }
}

#[tauri::command]
pub fn hide_to_system_tray(app: tauri::AppHandle) -> Result<bool, String> {
    if !system_tray_available(app.clone()) {
        return Ok(false);
    }
    let window = app.get_webview_window("main").ok_or("画布窗口不可用")?;
    window.hide().map_err(|error| error.to_string())?;
    Ok(true)
}

#[tauri::command]
pub fn sync_system_tray(
    app: tauri::AppHandle,
    snapshot: TraySnapshot,
    state: tauri::State<Mutex<TraySnapshot>>,
) -> Result<(), String> {
    *state.lock().map_err(|error| error.to_string())? = snapshot.clone();
    app.emit_to(PANEL, "atelier-tray-update", snapshot)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn system_tray_snapshot(
    state: tauri::State<Mutex<TraySnapshot>>,
) -> Result<TraySnapshot, String> {
    Ok(state.lock().map_err(|error| error.to_string())?.clone())
}

#[tauri::command]
pub fn dismiss_system_tray(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(panel) = app.get_webview_window(PANEL) {
        panel.hide().map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn system_tray_action(
    app: tauri::AppHandle,
    kind: String,
    id: Option<String>,
    state: tauri::State<Mutex<TraySnapshot>>,
) -> Result<(), String> {
    let window = app.get_webview_window("main").ok_or("画布窗口不可用")?;
    if !matches!(kind.as_str(), "show" | "hide" | "quit") {
        let state = state.lock().map_err(|error| error.to_string())?;
        if !state
            .items
            .iter()
            .any(|item| item.kind == kind && Some(&item.id) == id.as_ref())
        {
            return Err("该条目已更新，请重新打开托盘".into());
        }
    }
    dismiss_system_tray(app.clone())?;
    if kind == "hide" {
        return window.hide().map_err(|error| error.to_string());
    }
    show_main_window(&window).map_err(|error| error.to_string())?;
    match kind.as_str() {
        "show" => Ok(()),
        // 独立退出事件不会走「关闭即隐藏」分支，仍由现有保存/确认流程决定是否退出。
        "quit" => window
            .emit("atelier-tray-quit", ())
            .map_err(|error| error.to_string()),
        _ => window
            .emit(
                "atelier-tray-open",
                serde_json::json!({ "kind": kind, "id": id }),
            )
            .map_err(|error| error.to_string()),
    }
}

/// 托盘菜单的显示过程。窗口失焦事件在 Windows 上来自 WebView2，
/// 第一次显示时控制器会先报一次失焦，不能把它当成「点到了外面」。
#[cfg(windows)]
struct PopupGate {
    show_id: AtomicU64,
    presenting: AtomicBool,
    reclaimed_for: AtomicU64,
}

#[cfg(windows)]
impl Default for PopupGate {
    fn default() -> Self {
        Self {
            show_id: AtomicU64::new(0),
            presenting: AtomicBool::new(false),
            reclaimed_for: AtomicU64::new(0),
        }
    }
}

#[cfg(windows)]
fn panel_lock() -> std::sync::MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|error| error.into_inner())
}

/// 只有菜单已经显示、这次打开已经结束、并且窗口确实不在前台时才收起。
#[cfg(windows)]
fn should_hide_popup(visible: bool, presenting: bool, foreground: bool) -> bool {
    visible && !presenting && !foreground
}

#[cfg(windows)]
fn is_panel_foreground(panel: &WebviewWindow) -> bool {
    let Ok(hwnd) = panel.hwnd() else {
        return false;
    };
    unsafe { GetForegroundWindow() == hwnd.0 }
}

#[cfg(windows)]
fn claim_foreground(panel: &WebviewWindow) {
    if let Ok(hwnd) = panel.hwnd() {
        unsafe {
            SetForegroundWindow(hwnd.0);
        }
    }
}

#[cfg(windows)]
fn reveal_panel(panel: &WebviewWindow) -> tauri::Result<()> {
    panel.show()?;
    claim_foreground(panel);
    panel.set_focus()?;
    // Windows 的失焦来自 WebView2。网页拿回焦点后，点到外面才会再收到下一次失焦。
    panel.as_ref().set_focus()?;
    Ok(())
}

#[cfg(windows)]
fn panel_position(anchor: (f64, f64), size: (i32, i32), area: (i32, i32, i32, i32)) -> (i32, i32) {
    let (left, top, width, height) = area;
    let x = (anchor.0 as i32 - size.0 / 2).clamp(left, left + (width - size.0).max(0));
    let above = anchor.1 as i32 - size.1 - 8;
    let y = if above >= top {
        above
    } else {
        anchor.1 as i32 + 8
    };
    (x, y.clamp(top, top + (height - size.1).max(0)))
}

#[cfg(windows)]
fn create_panel(app: &tauri::AppHandle) -> tauri::Result<WebviewWindow> {
    let panel = WebviewWindowBuilder::new(app, PANEL, WebviewUrl::App("system-tray.html".into()))
        .title("Atelier 托盘")
        .inner_size(320.0, 475.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .visible(false)
        .focused(false)
        .disable_drag_drop_handler()
        // 与 main 共用 WebView2 用户目录时，环境选项必须一致，否则创建控制器会卡住。
        .scroll_bar_style(tauri::webview::ScrollBarStyle::FluentOverlay)
        .build()?;
    let popup = panel.clone();
    panel.on_window_event(move |event| match event {
        tauri::WindowEvent::Focused(false) => {
            let visible = popup.is_visible().unwrap_or(false);
            let gate = popup.state::<PopupGate>();
            let presenting = gate.presenting.load(Ordering::SeqCst);
            let foreground = is_panel_foreground(&popup);
            if !should_hide_popup(visible, presenting, foreground) {
                // 第一次显示时 WebView2 会在窗口仍处前台的情况下报失焦。
                // 把焦点还给页面，菜单留在屏幕上；真正点到外面时前台已经不是本窗口。
                if visible && !presenting && foreground {
                    let show_id = gate.show_id.load(Ordering::SeqCst);
                    if gate.reclaimed_for.swap(show_id, Ordering::SeqCst) != show_id {
                        let _ = popup.set_focus();
                        let _ = popup.as_ref().set_focus();
                    }
                }
                return;
            }
            let _ = popup.hide();
        }
        tauri::WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = popup.hide();
        }
        _ => {}
    });
    Ok(panel)
}

#[cfg(windows)]
fn ensure_panel(app: &tauri::AppHandle) -> tauri::Result<WebviewWindow> {
    if let Some(panel) = app.get_webview_window(PANEL) {
        return Ok(panel);
    }
    create_panel(app)
}

#[cfg(windows)]
fn show_panel(app: &tauri::AppHandle, position: PhysicalPosition<f64>) -> tauri::Result<()> {
    let _guard = panel_lock();
    let panel = ensure_panel(app)?;
    let count: usize = {
        let state = app.state::<Mutex<TraySnapshot>>();
        let state = state.lock().unwrap();
        ["project", "chat", "harness"]
            .iter()
            .map(|kind| {
                state
                    .items
                    .iter()
                    .filter(|item| &item.kind == kind)
                    .count()
                    .max(1)
            })
            .sum()
    };
    if let Some(monitor) = panel.monitor_from_point(position.x, position.y)? {
        let area = monitor.work_area();
        let scale = monitor.scale_factor();
        let width = ((320.0 * scale) as u32).min(area.size.width);
        let height = (((217.0 + count as f64 * 32.0) * scale) as u32)
            .min(area.size.height.saturating_sub(16));
        let (x, y) = panel_position(
            (position.x, position.y),
            (width as i32, height as i32),
            (
                area.position.x,
                area.position.y,
                area.size.width as i32,
                area.size.height as i32,
            ),
        );
        panel.set_position(PhysicalPosition::new(x, y))?;
        panel.set_size(PhysicalSize::new(width, height))?;
    }
    let gate = app.state::<PopupGate>();
    gate.show_id.fetch_add(1, Ordering::SeqCst);
    gate.presenting.store(true, Ordering::SeqCst);
    let revealed: tauri::Result<()> = (|| {
        reveal_panel(&panel)?;
        if !panel.is_visible().unwrap_or(false) {
            reveal_panel(&panel)?;
        }
        Ok(())
    })();
    gate.presenting.store(false, Ordering::SeqCst);
    revealed?;
    panel.emit("atelier-tray-shown", ())?;
    Ok(())
}

#[cfg(windows)]
pub fn setup(app: &tauri::App) -> tauri::Result<()> {
    app.manage(Mutex::new(TraySnapshot::default()));
    app.manage(PopupGate::default());
    let mut tray = TrayIconBuilder::with_id("atelier-main")
        .tooltip("Atelier · 画布")
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            let app = tray.app_handle();
            let result = match event {
                TrayIconEvent::Click {
                    button: MouseButton::Right,
                    button_state: MouseButtonState::Up,
                    position,
                    ..
                } => {
                    // WebView2 创建窗口不能阻塞托盘回调所在的事件线程。
                    // 创建放在启动时完成；这里排队而不是丢掉点击，避免第一次右键被吞掉。
                    let app = app.clone();
                    tauri::async_runtime::spawn_blocking(move || {
                        if let Err(error) = show_panel(&app, position) {
                            log::warn!("[system_tray] 打开菜单失败: {error}");
                        }
                    });
                    Ok(())
                }
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
                | TrayIconEvent::DoubleClick {
                    button: MouseButton::Left,
                    ..
                } => {
                    let _ = dismiss_system_tray(app.clone());
                    app.get_webview_window("main")
                        .map_or(Ok(()), |window| show_main_window(&window))
                }
                _ => Ok(()),
            };
            if let Err(error) = result {
                log::warn!("[system_tray] 操作失败: {error}");
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    if let Some(window) = app.get_webview_window("main") {
        let main = window.clone();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if let Err(error) = main.hide() {
                    log::warn!("[system_tray] 隐藏窗口失败: {error}");
                }
            }
        });
    }
    // 第一次右键才创建窗口时，WebView2 的首次失焦会把菜单立刻关掉，看起来像要点两次。
    if let Err(error) = (|| {
        let _guard = panel_lock();
        ensure_panel(app.handle())
    })() {
        log::warn!("[system_tray] 预创建菜单失败: {error}");
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.set_focus();
    }
    Ok(())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    fn native_test_context() -> tauri::Context<tauri::Wry> {
        let mut context = tauri::generate_context!();
        context.config_mut().identifier = "com.qiaodoumayi.tray-smoke".into();
        context
    }

    // 由下面的原生测试作为第二进程启动，单实例插件必须在 setup 前退出它。
    #[test]
    #[ignore]
    fn native_relaunch_exits_before_setup() {
        tauri::Builder::default()
            .any_thread()
            .plugin(single_instance_plugin())
            .setup(|_| panic!("a second instance must not create windows, trays or services"))
            .build(native_test_context())
            .unwrap()
            .run_return(|_, _| {});
    }

    // 手动运行：powershell -File tests/system-tray-native.ps1（为测试程序嵌入 Windows manifest）。
    // 需要 Windows + WebView2；独立用户目录，不加载主画布的数据或后台服务。
    #[test]
    #[ignore]
    fn native_popup_keeps_windows_responsive() {
        use std::{
            sync::mpsc,
            thread,
            time::{Duration, Instant},
        };

        let (finished_tx, finished_rx) = mpsc::channel();
        thread::spawn(move || {
            if finished_rx.recv_timeout(Duration::from_secs(120)).is_err() {
                eprintln!("native tray test timed out: window event loop is blocked");
                std::process::exit(1);
            }
        });
        let (result_tx, result_rx) = mpsc::channel();
        let app = tauri::Builder::default()
            .any_thread()
            .plugin(single_instance_plugin())
            .invoke_handler(tauri::generate_handler![system_tray_snapshot, dismiss_system_tray, system_tray_action])
            .setup(move |app| {
                WebviewWindowBuilder::new(app, "main", WebviewUrl::External("about:blank".parse().unwrap()))
                    .title("Atelier tray regression test")
                    .decorations(false)
                    .disable_drag_drop_handler()
                    .scroll_bar_style(tauri::webview::ScrollBarStyle::FluentOverlay)
                    .build()?;
                setup(app)?;
                let app = app.handle().clone();
                thread::spawn(move || {
                    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        let main = app.get_webview_window("main").unwrap();
                        let view = app.get_webview("main").unwrap();
                        let relaunch = || {
                            std::process::Command::new(std::env::current_exe().unwrap())
                                .args(["system_tray::tests::native_relaunch_exits_before_setup", "--ignored", "--exact", "--nocapture"])
                                .spawn()
                                .unwrap()
                        };
                        for step in 0..3 {
                            eprintln!("native tray: opening popup, cycle {step}");
                            show_panel(&app, PhysicalPosition::new(900.0, 700.0)).unwrap();
                            let panel = app.get_webview_window(PANEL).unwrap();
                            assert!(panel.is_visible().unwrap());
                            let size = PhysicalSize::new(900 + step * 40, 650 + step * 30);
                            main.set_size(size).unwrap();
                            let deadline = Instant::now() + Duration::from_secs(3);
                            while view.size().unwrap() != size && Instant::now() < deadline {
                                thread::sleep(Duration::from_millis(20));
                            }
                            assert_eq!(view.size().unwrap(), size, "WebView must resize with window");
                            let position = PhysicalPosition::new(80 + step as i32 * 20, 80);
                            main.set_position(position).unwrap();
                            assert_eq!(main.outer_position().unwrap(), position);
                            main.set_focus().unwrap();
                            let deadline = Instant::now() + Duration::from_secs(3);
                            while panel.is_visible().unwrap() && Instant::now() < deadline {
                                thread::sleep(Duration::from_millis(20));
                            }
                            assert!(!panel.is_visible().unwrap(), "popup must dismiss when another window is activated");
                            show_panel(&app, PhysicalPosition::new(900.0, 700.0)).unwrap();
                            assert!(panel.is_visible().unwrap(), "popup must reopen after losing focus");
                            dismiss_system_tray(app.clone()).unwrap();
                            main.close().unwrap();
                            let deadline = Instant::now() + Duration::from_secs(3);
                            while main.is_visible().unwrap() && Instant::now() < deadline {
                                thread::sleep(Duration::from_millis(20));
                            }
                            assert!(!main.is_visible().unwrap(), "close must hide to tray");
                            assert!(system_tray_available(app.clone()));
                            let mut second = relaunch();
                            assert!(second.wait().unwrap().success(), "relaunch must exit before app setup");
                            assert!(main.is_visible().unwrap());
                            assert!(system_tray_available(app.clone()));
                            main.minimize().unwrap();
                            let deadline = Instant::now() + Duration::from_secs(3);
                            while !main.is_minimized().unwrap() && Instant::now() < deadline {
                                thread::sleep(Duration::from_millis(20));
                            }
                            assert!(main.is_minimized().unwrap());
                            let mut second = relaunch();
                            assert!(second.wait().unwrap().success());
                            assert!(main.is_visible().unwrap());
                            assert!(!main.is_minimized().unwrap(), "relaunch must restore a minimized window");
                        }
                        let mut launches: Vec<_> = (0..3).map(|_| relaunch()).collect();
                        for child in &mut launches {
                            assert!(child.wait().unwrap().success(), "concurrent relaunch must exit before app setup");
                        }
                        assert!(main.is_visible().unwrap());
                        assert_eq!(app.webview_windows().len(), 2, "only the original main window and tray panel may exist");
                        eprintln!("native tray: create, reopen, move, WebView resize, blur dismissal, close-to-tray, minimized/hidden/concurrent relaunch passed");
                    }));
                    result_tx.send(result).unwrap();
                    app.exit(0);
                });
                Ok(())
            })
            .build(native_test_context())
            .unwrap();
        app.run_return(|_, _| {});
        finished_tx.send(()).unwrap();
        if let Err(error) = result_rx.recv().unwrap() {
            std::panic::resume_unwind(error);
        }
    }

    #[test]
    fn first_show_keeps_popup_when_webview_reports_blur_while_it_is_in_front() {
        assert!(!should_hide_popup(false, false, false), "hidden window stays untouched");
        assert!(!should_hide_popup(true, true, false), "blur during the opening show is ignored");
        assert!(!should_hide_popup(true, false, true), "foreground webview blur does not dismiss");
        assert!(should_hide_popup(true, false, false), "clicking another window dismisses");
    }

    #[test]
    fn popup_stays_inside_work_area_on_all_taskbar_edges_and_scaled_monitors() {
        assert_eq!(
            panel_position((1900.0, 1060.0), (320, 500), (0, 0, 1920, 1040)),
            (1600, 540)
        );
        assert_eq!(
            panel_position((10.0, 20.0), (320, 500), (0, 40, 1920, 1040)),
            (0, 40)
        );
        assert_eq!(
            panel_position((-10.0, 1400.0), (480, 750), (-2560, 0, 2560, 1400)),
            (-480, 642)
        );
        assert_eq!(
            panel_position((10.0, 10.0), (320, 500), (0, 0, 300, 200)),
            (0, 0)
        );
    }
}

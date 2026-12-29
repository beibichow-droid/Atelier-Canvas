use std::cell::Cell;
use windows::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    UI::{
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{
            CopyIcon, DestroyCursor, GetCursor, LoadCursorW, SetCursor, HCURSOR, HICON, HTCAPTION,
            IDC_ARROW, WM_EXITSIZEMOVE, WM_NCDESTROY, WM_NCLBUTTONDOWN, WM_SETCURSOR,
        },
    },
};

const SUBCLASS_ID: usize = 0x51444d43;

#[derive(Default)]
struct DragCursor {
    original: Cell<HCURSOR>,
    cursor: Cell<HCURSOR>,
    dragging: Cell<bool>,
}

impl DragCursor {
    unsafe fn preserve(&self) {
        let current = GetCursor();
        // 原光标仍在显示时不重新 SetCursor，避免相同图像也发生硬件光标切换。
        if current != self.original.get() && current != self.cursor.get() {
            SetCursor(Some(self.cursor.get()));
        }
    }
}

impl Drop for DragCursor {
    fn drop(&mut self) {
        let cursor = self.cursor.get();
        if !cursor.is_invalid() {
            unsafe {
                if GetCursor() == cursor {
                    SetCursor(LoadCursorW(None, IDC_ARROW).ok());
                }
                let _ = DestroyCursor(cursor);
            }
        }
    }
}

// 必须在建窗的 UI 线程安装；不改 WebView 的 CSS，也不接管边框缩放或键盘移动。
pub fn install(hwnd: HWND) -> Result<(), &'static str> {
    let state = Box::into_raw(Box::<DragCursor>::default());
    if unsafe { SetWindowSubclass(hwnd, Some(cursor_proc), SUBCLASS_ID, state as usize) }.as_bool()
    {
        Ok(())
    } else {
        unsafe {
            drop(Box::from_raw(state));
        }
        Err("SetWindowSubclass failed")
    }
}

unsafe extern "system" fn cursor_proc(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    id: usize,
    data: usize,
) -> LRESULT {
    match message {
        // 自绘标题栏下，空格（Alt+空格）会触发系统窗口菜单；PS 插件需要空格作抓手键，这里吞掉。
        windows::Win32::UI::WindowsAndMessaging::WM_SYSCOMMAND
            if (wparam.0 & 0xFFF0) as u32 == windows::Win32::UI::WindowsAndMessaging::SC_KEYMENU
                && lparam.0 == 0x20 =>
        {
            return LRESULT(0);
        }
        WM_NCLBUTTONDOWN if wparam.0 == HTCAPTION as usize => {
            // Tauri 把标题栏拖动交给 Windows；在原生移动循环开始前保留 WebView 光标。
            // 拷贝资源，避免 WebView 在 mouseleave 时释放原光标；热点和缩放保持一致。
            let state = &*(data as *const DragCursor);
            let original = GetCursor();
            if !original.is_invalid() && original == state.cursor.get() {
                state.original.set(original);
                state.dragging.set(true);
            } else if let Ok(copy) = CopyIcon(HICON(original.0)) {
                let previous = state.cursor.replace(HCURSOR(copy.0));
                state.original.set(original);
                state.dragging.set(true);
                if !previous.is_invalid() {
                    let _ = DestroyCursor(previous);
                }
            }
        }
        WM_SETCURSOR => {
            let state = &*(data as *const DragCursor);
            if state.dragging.get() {
                state.preserve();
                return LRESULT(1);
            }
        }
        WM_EXITSIZEMOVE => {
            let state = &*(data as *const DragCursor);
            if state.dragging.replace(false) {
                state.preserve();
            }
        }
        WM_NCDESTROY => {
            let _ = RemoveWindowSubclass(hwnd, Some(cursor_proc), id);
            drop(Box::from_raw(data as *mut DragCursor));
        }
        _ => {}
    }
    DefSubclassProc(hwnd, message, wparam, lparam)
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::{
        core::w,
        Win32::{
            Graphics::Gdi::DeleteObject,
            UI::{
                Shell::GetWindowSubclass,
                WindowsAndMessaging::{
                    CreateCursor, CreateWindowExW, DestroyWindow, GetIconInfo, SendMessageW,
                    HTCLIENT, HTLEFT, ICONINFO, WS_OVERLAPPEDWINDOW,
                },
            },
        },
    };

    // 消费移动入口，验证真实 HWND 消息链而不进入需要手动操作的系统移动循环。
    unsafe extern "system" fn sink(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        id: usize,
        _: usize,
    ) -> LRESULT {
        if matches!(message, WM_NCLBUTTONDOWN | WM_EXITSIZEMOVE | WM_SETCURSOR) {
            return LRESULT(0);
        }
        if message == WM_NCDESTROY {
            let _ = RemoveWindowSubclass(hwnd, Some(sink), id);
        }
        DefSubclassProc(hwnd, message, wparam, lparam)
    }

    #[test]
    #[ignore = "run tests/window-drag-cursor-native.ps1 on Windows"]
    fn preserves_custom_cursor_only_during_caption_drag() {
        unsafe {
            let hwnd = CreateWindowExW(
                Default::default(),
                w!("STATIC"),
                w!("cursor regression"),
                WS_OVERLAPPEDWINDOW,
                0,
                0,
                100,
                100,
                None,
                None,
                None,
                None,
            )
            .unwrap();
            assert!(SetWindowSubclass(hwnd, Some(sink), 1, 0).as_bool());
            install(hwnd).unwrap();
            let mut data = 0;
            assert!(
                GetWindowSubclass(hwnd, Some(cursor_proc), SUBCLASS_ID, Some(&mut data)).as_bool()
            );
            let state = &*(data as *const DragCursor);
            let arrow = LoadCursorW(None, IDC_ARROW).unwrap();

            for _ in 0..3 {
                let custom = CreateCursor(
                    None,
                    3,
                    4,
                    32,
                    32,
                    [0xffu8; 128].as_ptr().cast(),
                    [0x55u8; 128].as_ptr().cast(),
                )
                .unwrap();
                SetCursor(Some(custom));
                SendMessageW(
                    hwnd,
                    WM_NCLBUTTONDOWN,
                    Some(WPARAM(HTCAPTION as usize)),
                    None,
                );
                let retained = state.cursor.get();
                assert!(state.dragging.get());
                assert!(!retained.is_invalid());
                assert_ne!(retained, custom, "must own a copy of the WebView cursor");
                SendMessageW(
                    hwnd,
                    WM_SETCURSOR,
                    Some(WPARAM(hwnd.0 as usize)),
                    Some(LPARAM(HTCLIENT as isize)),
                );
                assert_eq!(
                    GetCursor(),
                    custom,
                    "starting a drag must not swap the cursor handle"
                );
                SetCursor(Some(arrow));
                DestroyCursor(custom).unwrap(); // 模拟 WebView mouseleave 释放资源。
                for _ in 0..4 {
                    SetCursor(Some(arrow));
                    assert_eq!(
                        SendMessageW(
                            hwnd,
                            WM_SETCURSOR,
                            Some(WPARAM(hwnd.0 as usize)),
                            Some(LPARAM(HTCLIENT as isize))
                        ),
                        LRESULT(1)
                    );
                    assert_eq!(GetCursor(), retained);
                }
                let mut info = ICONINFO::default();
                GetIconInfo(HICON(retained.0), &mut info).unwrap();
                assert!(!info.fIcon.as_bool());
                assert_eq!((info.xHotspot, info.yHotspot), (3, 4));
                let _ = DeleteObject(info.hbmMask.into());
                if !info.hbmColor.is_invalid() {
                    let _ = DeleteObject(info.hbmColor.into());
                }
                SendMessageW(hwnd, WM_EXITSIZEMOVE, None, None);
                assert!(!state.dragging.get());
                SetCursor(Some(arrow));
                assert_eq!(
                    SendMessageW(
                        hwnd,
                        WM_SETCURSOR,
                        Some(WPARAM(hwnd.0 as usize)),
                        Some(LPARAM(HTCLIENT as isize))
                    ),
                    LRESULT(0)
                );
                assert_eq!(GetCursor(), arrow, "release must hand cursor control back");
                SetCursor(Some(retained));
                SendMessageW(
                    hwnd,
                    WM_NCLBUTTONDOWN,
                    Some(WPARAM(HTCAPTION as usize)),
                    None,
                );
                assert_eq!(
                    GetCursor(),
                    retained,
                    "repeat drag must not recreate the cursor"
                );
                assert_eq!(state.cursor.get(), retained);
                SendMessageW(hwnd, WM_EXITSIZEMOVE, None, None);
                SendMessageW(hwnd, WM_NCLBUTTONDOWN, Some(WPARAM(HTLEFT as usize)), None);
                assert!(!state.dragging.get(), "border resize must remain native");
                assert_eq!(state.cursor.get(), retained);
            }
            SetCursor(Some(state.cursor.get()));
            DestroyWindow(hwnd).unwrap();
            assert_eq!(
                GetCursor(),
                arrow,
                "destroy must release the retained cursor safely"
            );
        }
    }
}

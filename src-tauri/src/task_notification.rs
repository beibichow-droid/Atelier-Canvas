use serde::Deserialize;

#[derive(Deserialize)]
pub struct TaskCompletionNotice {
    title: String,
    body: String,
    detail: String,
}

#[cfg(windows)]
fn register_notification_identity(app: &tauri::AppHandle) -> Result<String, String> {
    use tauri::Manager;
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};

    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    std::fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    let icon = directory.join("notification-app-icon.png");
    let bytes = include_bytes!("../icons/128x128.png");
    if std::fs::read(&icon).ok().as_deref() != Some(bytes.as_slice()) {
        std::fs::write(&icon, bytes).map_err(|error| error.to_string())?;
    }
    let app_id = app.config().identifier.clone();
    // 显式登记本应用，开发态也无需借用 PowerShell 的通知身份。
    let (key, _) = RegKey::predef(HKEY_CURRENT_USER)
        .create_subkey(format!("Software\\Classes\\AppUserModelId\\{app_id}"))
        .map_err(|error| error.to_string())?;
    let name = app.config().product_name.as_deref().unwrap_or("桥豆麻衣酱");
    key.set_value("DisplayName", &name)
        .map_err(|error| error.to_string())?;
    key.set_value("IconUri", &icon.to_string_lossy().as_ref())
        .map_err(|error| error.to_string())?;
    Ok(app_id)
}

#[tauri::command]
pub fn show_task_completion_notification(
    app: tauri::AppHandle,
    notice: TaskCompletionNotice,
) -> Result<(), String> {
    if notice.title.trim().is_empty()
        || notice.title.chars().count() > 120
        || notice.body.chars().count() > 240
        || notice.detail.chars().count() > 180
    {
        return Err("通知内容长度无效".into());
    }
    #[cfg(windows)]
    {
        let app_id = register_notification_identity(&app)?;
        tauri_winrt_notification::Toast::new(&app_id)
            .title(&notice.title)
            .text1(&notice.body)
            .text2(&notice.detail)
            .show()
            .map_err(|error| error.to_string())
    }
    #[cfg(not(windows))]
    {
        use tauri_plugin_notification::NotificationExt;
        app.notification()
            .builder()
            .title(notice.title)
            .body(format!("{}\n{}", notice.body, notice.detail))
            .show()
            .map_err(|error| error.to_string())
    }
}

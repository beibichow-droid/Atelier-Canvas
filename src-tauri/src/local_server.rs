use std::process::{Child, Command};
use std::sync::Mutex;
use tauri::State;

pub struct LocalServerState {
    process: Mutex<Option<Child>>,
}

impl LocalServerState {
    pub fn new() -> Self {
        Self {
            process: Mutex::new(None),
        }
    }
}

#[tauri::command]
pub async fn start_local_server(
    state: State<'_, LocalServerState>,
    port: Option<u16>,
) -> Result<String, String> {
    let mut process_guard = state.process.lock().unwrap();

    // 检查是否已经在运行
    if let Some(ref mut child) = *process_guard {
        if let Ok(None) = child.try_wait() {
            return Ok("服务器已在运行".to_string());
        }
    }

    // 获取Python脚本路径
    // 在开发模式下，使用项目根目录
    // 在生产模式下，使用应用程序目录
    let server_script = if cfg!(debug_assertions) {
        // 开发模式：尝试多个可能的路径
        let cwd = std::env::current_dir().map_err(|e| format!("获取当前目录失败: {}", e))?;

        // 尝试路径1: cwd/src-tauri/resources/
        let path1 = cwd
            .join("src-tauri")
            .join("resources")
            .join("QiaoDoumayi-local-server.py");
        if path1.exists() {
            path1
        } else {
            // 尝试路径2: cwd/resources/ (如果当前目录已经是src-tauri)
            let path2 = cwd.join("resources").join("QiaoDoumayi-local-server.py");
            if path2.exists() {
                path2
            } else {
                // 尝试路径3: cwd/../resources/ (如果当前目录是src-tauri的子目录)
                let path3 = cwd
                    .parent()
                    .ok_or("无法获取父目录")?
                    .join("resources")
                    .join("QiaoDoumayi-local-server.py");
                if path3.exists() {
                    path3
                } else {
                    // 返回第一个路径用于错误提示
                    path1
                }
            }
        }
    } else {
        // 生产模式：从应用程序目录查找
        let app_dir = std::env::current_exe()
            .map_err(|e| format!("获取应用目录失败: {}", e))?
            .parent()
            .ok_or("无法获取父目录")?
            .to_path_buf();
        app_dir
            .join("resources")
            .join("QiaoDoumayi-local-server.py")
    };

    if !server_script.exists() {
        return Err(format!("找不到服务器脚本: {:?}", server_script));
    }

    log::info!("Starting local server from: {:?}", server_script);

    // 构建命令
    let port_str = port.unwrap_or(9528).to_string(); // 与阿里云代理 9527 错开

    // 在生产模式下，优先使用打包的exe文件
    let mut cmd = if !cfg!(debug_assertions) {
        // 生产模式：尝试使用exe文件
        let exe_path = if cfg!(debug_assertions) {
            let cwd = std::env::current_dir().map_err(|e| format!("获取当前目录失败: {}", e))?;
            cwd.join("src-tauri")
                .join("resources")
                .join("QiaoDoumayi-Server.exe")
        } else {
            let app_dir = std::env::current_exe()
                .map_err(|e| format!("获取应用目录失败: {}", e))?
                .parent()
                .ok_or("无法获取父目录")?
                .to_path_buf();
            app_dir.join("resources").join("QiaoDoumayi-Server.exe")
        };

        if exe_path.exists() {
            log::info!("Using packaged exe: {:?}", exe_path);
            Command::new(&exe_path)
        } else {
            log::info!("Exe not found, using Python script");
            let mut c = Command::new("python");
            c.arg(&server_script);
            c
        }
    } else {
        // 开发模式：使用Python脚本
        let mut c = Command::new("python");
        c.arg(&server_script);
        c
    };

    // 添加端口参数
    cmd.arg("--port").arg(&port_str);

    // 启动进程
    let child = cmd
        .spawn()
        .map_err(|e| format!("启动服务器失败: {}。请确保已安装Python。", e))?;

    *process_guard = Some(child);

    Ok(format!("本地接收器已启动，端口: {}", port_str))
}

#[tauri::command]
pub async fn stop_local_server(state: State<'_, LocalServerState>) -> Result<String, String> {
    let mut process_guard = state.process.lock().unwrap();

    if let Some(mut child) = process_guard.take() {
        child.kill().map_err(|e| format!("停止服务器失败: {}", e))?;
        Ok("本地接收器已停止".to_string())
    } else {
        Ok("服务器未运行".to_string())
    }
}

#[tauri::command]
pub async fn check_local_server_status(state: State<'_, LocalServerState>) -> Result<bool, String> {
    let mut process_guard = state.process.lock().unwrap();

    if let Some(ref mut child) = *process_guard {
        match child.try_wait() {
            Ok(None) => Ok(true), // 仍在运行
            Ok(Some(_)) => {
                *process_guard = None;
                Ok(false) // 已退出
            }
            Err(_) => Ok(false),
        }
    } else {
        Ok(false)
    }
}

#[tauri::command]
pub async fn ping_local_server(port: Option<u16>) -> Result<serde_json::Value, String> {
    let port = port.unwrap_or(9528); // 与阿里云代理 9527 错开
    let url = format!("http://127.0.0.1:{}/ping", port);

    let response = reqwest::get(&url)
        .await
        .map_err(|e| format!("请求失败: {}", e))?;

    if !response.status().is_success() {
        return Err(format!("HTTP错误: {}", response.status()));
    }

    let json: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("解析响应失败: {}", e))?;

    Ok(json)
}

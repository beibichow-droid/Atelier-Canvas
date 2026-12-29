//! Developer commands for the independent home workspace. Approval is handled by its tool loop.
use serde::Serialize;
use tauri::Emitter;
use std::{
    collections::HashMap,
    io::Read,
    path::Path,
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, OnceLock,
    },
    thread,
    time::{Duration, Instant},
};

type Cancellations = Mutex<HashMap<String, Arc<AtomicBool>>>;
static RUNNING: OnceLock<Cancellations> = OnceLock::new();
const OUTPUT_LIMIT: usize = 16000;
type OutputSink = Arc<dyn Fn(&'static str, String) + Send + Sync>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandResult {
    ok: bool,
    code: Option<i32>,
    timed_out: bool,
    cancelled: bool,
    stdout: String,
    stderr: String,
    duration_ms: u64,
}

fn collect_output(mut pipe: impl Read + Send + 'static, stream: &'static str, output: Option<OutputSink>) -> thread::JoinHandle<String> {
    thread::spawn(move || {
        let mut tail = Vec::new();
        let mut chunk = [0u8; 4096];
        loop {
            match pipe.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    tail.extend_from_slice(&chunk[..n]);
                    if tail.len() > OUTPUT_LIMIT {
                        tail.drain(..tail.len() - OUTPUT_LIMIT);
                    }
                    if let Some(ref emit) = output {
                        let start = tail.iter().position(|b| b & 0xc0 != 0x80).unwrap_or(tail.len());
                        let bytes = &tail[start..];
                        let end = std::str::from_utf8(bytes).err().map(|e| e.valid_up_to()).unwrap_or(bytes.len());
                        emit(stream, String::from_utf8_lossy(&bytes[..end]).into_owned());
                    }
                }
            }
        }
        // Truncating a UTF-8 stream can leave a partial character at its start.
        while tail.first().is_some_and(|b| b & 0xc0 == 0x80) {
            tail.remove(0);
        }
        String::from_utf8_lossy(&tail).into_owned()
    })
}

fn stop(pid: u32) {
    #[cfg(windows)]
    crate::qdm_cli::kill_tree(pid);
    #[cfg(unix)]
    {
        let _ = Command::new("kill")
            .args(["-KILL", "--", &format!("-{pid}")])
            .status();
    }
}

fn run(
    command: String,
    cwd: String,
    timeout_ms: u64,
    cancelled: Arc<AtomicBool>,
    output: Option<OutputSink>,
) -> Result<CommandResult, String> {
    let start = Instant::now();
    if cancelled.load(Ordering::SeqCst) {
        return Ok(CommandResult {
            ok: false,
            code: None,
            timed_out: false,
            cancelled: true,
            stdout: String::new(),
            stderr: String::new(),
            duration_ms: 0,
        });
    }
    #[cfg(windows)]
    let mut shell = {
        use std::os::windows::process::CommandExt;
        let windows = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
        let shell_path = which::which("pwsh").unwrap_or_else(|_|
            Path::new(&windows).join("System32/WindowsPowerShell/v1.0/powershell.exe"));
        let mut shell = Command::new(shell_path);
        shell.creation_flags(0x0800_0000);
        shell.args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command"]);
        shell.arg(format!(r#"$ErrorActionPreference="Stop"
trap {{ Write-Error -ErrorRecord $_ -ErrorAction Continue; exit 1 }}
# Before PowerShell 7.2, redirected native stderr incorrectly obeys Stop.
# Keep cmdlet/engine errors fatal while letting native exit codes decide success.
if ($PSVersionTable.PSVersion -lt [version]'7.2') {{
    $ErrorActionPreference="Continue"
    $PSDefaultParameterValues['*:ErrorAction']="Stop"
}}
$PSNativeCommandUseErrorActionPreference=$false
[Console]::OutputEncoding=[Text.UTF8Encoding]::new()
$global:LASTEXITCODE=0
& {{
{command}
}}
if (!$? -and $LASTEXITCODE -eq 0 -and ($Error.Count -eq 0 -or $Error[0].FullyQualifiedErrorId -notlike 'NativeCommandError*')) {{ exit 1 }}
exit $LASTEXITCODE"#));
        shell
    };
    #[cfg(not(windows))]
    let mut shell = {
        use std::os::unix::process::CommandExt;
        let mut shell = Command::new("/bin/sh");
        shell.args(["-c", &command]);
        shell.process_group(0);
        shell
    };
    let mut child = shell
        .current_dir(cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("命令启动失败: {e}"))?;
    let stdout = collect_output(child.stdout.take().ok_or("无法读取 stdout")?, "stdout", output.clone());
    let stderr = collect_output(child.stderr.take().ok_or("无法读取 stderr")?, "stderr", output);
    let mut timed_out = false;
    let status = loop {
        if cancelled.load(Ordering::SeqCst) || start.elapsed() >= Duration::from_millis(timeout_ms)
        {
            timed_out = !cancelled.load(Ordering::SeqCst);
            stop(child.id());
            let _ = child.kill();
            break child.wait();
        }
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => thread::sleep(Duration::from_millis(40)),
            Err(error) => {
                stop(child.id());
                let _ = child.kill();
                break Err(error);
            }
        }
    }
    .map_err(|e| format!("等待命令失败: {e}"))?;
    // A descendant can inherit pipes after the shell exits. Never block indefinitely joining it.
    let drain_deadline = Instant::now() + Duration::from_millis(500);
    while !(stdout.is_finished() && stderr.is_finished()) && Instant::now() < drain_deadline {
        thread::sleep(Duration::from_millis(10));
    }
    if !(stdout.is_finished() && stderr.is_finished()) {
        stop(child.id());
    }
    let stdout = if stdout.is_finished() {
        stdout.join().unwrap_or_default()
    } else {
        "子进程未关闭输出管道，输出不可用".into()
    };
    let stderr = if stderr.is_finished() {
        stderr.join().unwrap_or_default()
    } else {
        "子进程未关闭输出管道，输出不可用".into()
    };
    let was_cancelled = cancelled.load(Ordering::SeqCst);
    Ok(CommandResult {
        ok: status.success() && !timed_out && !was_cancelled,
        code: status.code(),
        timed_out,
        cancelled: was_cancelled,
        stdout,
        stderr,
        duration_ms: start.elapsed().as_millis() as u64,
    })
}

#[tauri::command]
pub async fn run_local_skill_command(
    window: tauri::Window,
    request_id: String,
    command: String,
    cwd: String,
    timeout_ms: Option<u64>,
    stream_output: Option<bool>,
) -> Result<CommandResult, String> {
    if request_id.is_empty()
        || request_id.len() > 100
        || !request_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        || command.trim().is_empty()
        || command.len() > 64000
        || command.contains('\0')
    {
        return Err("无效命令或 ID".into());
    }
    if !Path::new(&cwd).is_absolute() || !Path::new(&cwd).is_dir() {
        return Err("命令目录不存在或不是绝对路径".into());
    }
    let cancellations = RUNNING.get_or_init(|| Mutex::new(HashMap::new()));
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut map = cancellations.lock().map_err(|e| e.to_string())?;
        if map.contains_key(&request_id) {
            return Err("重复命令 ID".into());
        }
        map.insert(request_id.clone(), cancel.clone());
    }
    let output: Option<OutputSink> = if stream_output.unwrap_or(false) {
        let event = format!("local-skill-command-{request_id}");
        Some(Arc::new(move |stream, text| { let _ = window.emit(&event, serde_json::json!({ "stream": stream, "text": text })); }))
    } else { None };
    let result = tauri::async_runtime::spawn_blocking(move || {
        run(
            command,
            cwd,
            timeout_ms.unwrap_or(120000).clamp(1000, 600000),
            cancel,
            output,
        )
    })
    .await;
    cancellations
        .lock()
        .map_err(|e| e.to_string())?
        .remove(&request_id);
    result.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn cancel_local_skill_command(request_id: String) -> Result<bool, String> {
    let map = RUNNING
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .map_err(|e| e.to_string())?;
    if let Some(cancel) = map.get(&request_id) {
        cancel.store(true, Ordering::SeqCst);
        return Ok(true);
    }
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn redirected_native_stderr_uses_exit_code() {
        let execute = |command: &str| run(command.into(), std::env::temp_dir().to_string_lossy().into_owned(),
            10000, Arc::new(AtomicBool::new(false)), None).unwrap();
        for suffix in ["2>&1", "2>&1 | Out-String", "2>$null"] {
            let result = execute(&format!("& $env:ComSpec /d /c \"echo native-diagnostic 1>&2 & exit /b 0\" {suffix}; Write-Output 'after-native'"));
            assert!(result.ok, "{suffix}: {}", result.stderr);
            assert_eq!(result.code, Some(0));
            assert!(result.stdout.contains("after-native"));
        }
        let failure = execute("& $env:ComSpec /d /c \"echo native-error 1>&2 & exit /b 7\" 2>&1; Write-Output 'after-native'");
        assert!(!failure.ok);
        assert_eq!(failure.code, Some(7));
        let failure = execute("Write-Error 'real-powershell-error'; Write-Output 'must-not-run'");
        assert!(!failure.ok);
        assert!(failure.stderr.contains("real-powershell-error"));
        assert!(!failure.stdout.contains("must-not-run"));
        let failure = execute("$null.NoSuchMethod(); Write-Output 'must-not-run'");
        assert!(!failure.ok);
        assert!(!failure.stdout.contains("must-not-run"));
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "requires installed Chrome; renders a real local PNG"]
    fn chrome_screenshot_stderr_is_success() {
        let browser = Path::new(&std::env::var("ProgramFiles").unwrap()).join("Google/Chrome/Application/chrome.exe");
        assert!(browser.is_file(), "Chrome is required");
        let directory = std::env::temp_dir().join(format!("harness-chrome-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&directory).unwrap();
        let png = directory.join("preview.png");
        let profile = directory.join("profile");
        let result = run(format!("& '{}' --headless=new --disable-gpu --no-first-run --user-data-dir='{}' --screenshot='{}' --window-size=320,200 about:blank 2>&1 | Out-String; Write-Output 'after-screenshot'",
            browser.display(), profile.display(), png.display()), directory.to_string_lossy().into_owned(),
            30000, Arc::new(AtomicBool::new(false)), None).unwrap();
        let bytes = std::fs::read(&png).unwrap();
        assert!(bytes.starts_with(b"\x89PNG\r\n\x1a\n"));
        assert!(result.ok, "exit {:?}: {}", result.code, result.stderr);
        assert!(result.stdout.contains("after-screenshot"));
        assert!(format!("{}{}", result.stdout, result.stderr).contains("bytes written to file"));
        // Chrome may briefly retain its profile after exiting.
        let _ = std::fs::remove_dir_all(directory);
    }

    #[test]
    fn native_developer_command_smoke() {
        let cwd = std::env::temp_dir().to_string_lossy().to_string();
        let execute = |command: &str, timeout| {
            run(
                command.into(),
                cwd.clone(),
                timeout,
                Arc::new(AtomicBool::new(false)),
                None,
            )
            .unwrap()
        };
        let result = execute(
            if cfg!(windows) {
                "Write-Output '编码验证'"
            } else {
                "printf '编码验证'"
            },
            10000,
        );
        assert!(result.ok, "{}", result.stderr);
        assert!(result.stdout.contains("编码验证"));
        let failure = execute("exit 7", 10000);
        assert!(!failure.ok);
        assert_eq!(failure.code, Some(7));
        let sleep = if cfg!(windows) {
            "Start-Sleep -Seconds 20"
        } else {
            "sleep 20"
        };
        assert!(execute(sleep, 1000).timed_out);
        let cancel = Arc::new(AtomicBool::new(false));
        let flag = cancel.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(500));
            flag.store(true, Ordering::SeqCst);
        });
        let cancelled = run(sleep.into(), cwd, 10000, cancel, None).unwrap();
        assert!(cancelled.cancelled);
        assert!(!cancelled.ok);
    }

    #[test]
    fn output_arrives_before_process_exit() {
        let (send, receive) = std::sync::mpsc::channel();
        let command = if cfg!(windows) { "Write-Output 'first'; Start-Sleep -Seconds 1; Write-Output 'second'" } else { "echo first; sleep 1; echo second" };
        let worker = thread::spawn(move || run(command.into(), std::env::temp_dir().to_string_lossy().into_owned(), 10000,
            Arc::new(AtomicBool::new(false)), Some(Arc::new(move |_, text| { let _ = send.send(text); }))).unwrap());
        assert!(receive.recv_timeout(Duration::from_secs(8)).unwrap().contains("first"));
        assert!(!worker.is_finished());
        let result = worker.join().unwrap();
        assert!(result.ok);
        assert!(result.stdout.contains("second"));
    }
}

//! Persistent bash per Harness conversation (`win_bash` tool), modeled on dsh-win-bash.
//! Each call is written to a temp script and sourced with stdin from /dev/null, framed by
//! nonce markers so cwd, exports and functions survive between calls of the same conversation.
use serde::Serialize;
use std::{
    collections::HashMap,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, OnceLock,
    },
    thread,
    time::{Duration, Instant},
};

const STDOUT_LIMIT: usize = 16000;
const STDERR_LIMIT: usize = 8000;
/// Bytes kept while looking for the end marker; older output is dropped and reported as truncated.
const WATCH_LIMIT: usize = 4 * 1024 * 1024;
const IDLE_LIMIT: Duration = Duration::from_secs(30 * 60);
const MAX_SHELLS: usize = 8;

type Buffer = Arc<Mutex<Vec<u8>>>;

struct Shell {
    child: Child,
    stdin: ChildStdin,
    stdout: Buffer,
    stderr: Buffer,
    temp: PathBuf,
    last_used: Instant,
}

type Shells = Mutex<HashMap<String, Arc<Mutex<Shell>>>>;
static SHELLS: OnceLock<Shells> = OnceLock::new();
static CANCELS: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();

fn shells() -> &'static Shells {
    SHELLS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn cancels() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    CANCELS.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WinBashResult {
    ok: bool,
    code: Option<i32>,
    timed_out: bool,
    cancelled: bool,
    stdout: String,
    stderr: String,
    stdout_truncated: bool,
    stderr_truncated: bool,
    /// True when this call started a new shell (first call, or the previous one exited).
    fresh_shell: bool,
    /// True when the shell is gone after this call; the next call starts in the workspace root.
    shell_reset: bool,
    duration_ms: u64,
}

/// Git for Windows bash. Never System32\bash.exe, which is the WSL launcher.
fn find_bash() -> Result<PathBuf, String> {
    #[cfg(windows)]
    {
        let mut candidates = Vec::new();
        if let Ok(git) = which::which("git") {
            // <Git>\cmd\git.exe or <Git>\bin\git.exe or <Git>\mingw64\bin\git.exe
            for ancestor in git.ancestors().skip(1).take(3) {
                candidates.push(ancestor.join("bin").join("bash.exe"));
            }
        }
        for root in ["ProgramFiles", "ProgramW6432", "ProgramFiles(x86)", "LOCALAPPDATA"] {
            if let Ok(base) = std::env::var(root) {
                candidates.push(Path::new(&base).join("Git").join("bin").join("bash.exe"));
                candidates.push(Path::new(&base).join("Programs").join("Git").join("bin").join("bash.exe"));
            }
        }
        candidates
            .into_iter()
            .find(|path| path.is_file())
            .ok_or_else(|| "未找到 Git for Windows 的 bash.exe。请安装 Git for Windows，或改用 run_command（PowerShell）。".to_string())
    }
    #[cfg(not(windows))]
    {
        ["/bin/bash", "/usr/bin/bash", "/usr/local/bin/bash", "/opt/homebrew/bin/bash"]
            .iter()
            .map(PathBuf::from)
            .find(|path| path.is_file())
            .ok_or_else(|| "未找到 bash".to_string())
    }
}

fn pump(mut pipe: impl Read + Send + 'static, buffer: Buffer) {
    thread::spawn(move || {
        let mut chunk = [0u8; 8192];
        loop {
            match pipe.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    if let Ok(mut buffer) = buffer.lock() {
                        buffer.extend_from_slice(&chunk[..n]);
                    }
                }
            }
        }
    });
}

fn spawn_shell(cwd: &str) -> Result<Shell, String> {
    let bash = find_bash()?;
    let temp = std::env::temp_dir().join(format!("qdm-win-bash-{}", uuid::Uuid::new_v4().simple()));
    std::fs::create_dir_all(&temp).map_err(|e| format!("无法创建 bash 临时目录: {e}"))?;
    let mut command = Command::new(&bash);
    command
        .args(["--noprofile", "--norc", "-s"])
        .current_dir(cwd)
        .env("LANG", "C.UTF-8")
        .env("LC_ALL", "C.UTF-8")
        .env("PYTHONIOENCODING", "utf-8")
        .env("TERM", "dumb")
        .env("NO_COLOR", "1")
        .env("GIT_PAGER", "cat")
        .env("PAGER", "cat")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
        // MSYS otherwise starts in $HOME for login-like shells and rewrites PATH order.
        command.env("CHERE_INVOKING", "1").env("MSYS", "winsymlinks:nativestrict");
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let mut child = command.spawn().map_err(|e| format!("bash 启动失败（{}）: {e}", bash.display()))?;
    let stdin = child.stdin.take().ok_or("无法写入 bash stdin")?;
    let stdout: Buffer = Arc::new(Mutex::new(Vec::new()));
    let stderr: Buffer = Arc::new(Mutex::new(Vec::new()));
    pump(child.stdout.take().ok_or("无法读取 bash stdout")?, stdout.clone());
    pump(child.stderr.take().ok_or("无法读取 bash stderr")?, stderr.clone());
    Ok(Shell { child, stdin, stdout, stderr, temp, last_used: Instant::now() })
}

fn kill(shell: &mut Shell) {
    #[cfg(windows)]
    crate::qdm_cli::kill_tree(shell.child.id());
    #[cfg(unix)]
    {
        let _ = Command::new("kill").args(["-KILL", "--", &format!("-{}", shell.child.id())]).status();
    }
    let _ = shell.child.kill();
    let _ = shell.child.wait();
    let _ = std::fs::remove_dir_all(&shell.temp);
}

fn drop_shell(session_id: &str) {
    let removed = shells().lock().ok().and_then(|mut map| map.remove(session_id));
    if let Some(shell) = removed {
        if let Ok(mut shell) = shell.lock() {
            kill(&mut shell);
        }
    }
}

/// Stops shells idle past the limit, and the least recently used ones past the count limit.
fn reap(except: &str) {
    let mut idle: Vec<(String, Instant)> = Vec::new();
    if let Ok(map) = shells().lock() {
        for (id, shell) in map.iter() {
            if id == except {
                continue;
            }
            // A shell whose lock is held is running a command; leave it alone.
            if let Ok(shell) = shell.try_lock() {
                idle.push((id.clone(), shell.last_used));
            }
        }
    }
    idle.sort_by_key(|(_, used)| *used);
    let excess = (idle.len() + 1).saturating_sub(MAX_SHELLS);
    for (index, (id, used)) in idle.iter().enumerate() {
        if index < excess || used.elapsed() > IDLE_LIMIT {
            drop_shell(id);
        }
    }
}

/// Converts a Windows path to the form bash accepts inside single quotes.
fn bash_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/").replace('\'', "'\\''")
}

fn find(haystack: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    if from >= haystack.len() || needle.is_empty() {
        return None;
    }
    haystack[from..].windows(needle.len()).position(|w| w == needle).map(|i| i + from)
}

/// Keeps the tail of a byte stream as UTF-8 text without splitting a character.
fn tail_text(bytes: &[u8], limit: usize) -> (String, bool) {
    if bytes.len() <= limit {
        return (String::from_utf8_lossy(bytes).into_owned(), false);
    }
    let mut start = bytes.len() - limit;
    while start < bytes.len() && bytes[start] & 0xc0 == 0x80 {
        start += 1;
    }
    (String::from_utf8_lossy(&bytes[start..]).into_owned(), true)
}

/// Removes ANSI escape sequences so the model reads plain text.
fn strip_ansi(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\u{1b}' {
            if c != '\r' || chars.peek() == Some(&'\n') {
                out.push(c);
            } else {
                out.push('\n');
            }
            continue;
        }
        match chars.next() {
            Some('[') => {
                for c in chars.by_ref() {
                    if ('@'..='~').contains(&c) {
                        break;
                    }
                }
            }
            Some(']') => {
                while let Some(c) = chars.next() {
                    if c == '\u{7}' || (c == '\u{1b}' && chars.next_if_eq(&'\\').is_some()) {
                        break;
                    }
                }
            }
            _ => {}
        }
    }
    out.replace("\r\n", "\n")
}

fn result(
    start: Instant,
    code: Option<i32>,
    timed_out: bool,
    cancelled: bool,
    stdout: &[u8],
    lost_head: bool,
    stderr: &[u8],
    fresh_shell: bool,
    shell_reset: bool,
    note: Option<&str>,
) -> WinBashResult {
    let (stdout, cut_out) = tail_text(stdout, STDOUT_LIMIT);
    let (mut stderr, cut_err) = tail_text(stderr, STDERR_LIMIT);
    if let Some(note) = note {
        if !stderr.is_empty() && !stderr.ends_with('\n') {
            stderr.push('\n');
        }
        stderr.push_str(note);
    }
    WinBashResult {
        ok: code == Some(0) && !timed_out && !cancelled,
        code,
        timed_out,
        cancelled,
        stdout: strip_ansi(&stdout),
        stderr: strip_ansi(&stderr),
        stdout_truncated: cut_out || lost_head,
        stderr_truncated: cut_err,
        fresh_shell,
        shell_reset,
        duration_ms: start.elapsed().as_millis() as u64,
    }
}

fn run(session_id: &str, command: &str, cwd: &str, timeout_ms: u64, cancelled: Arc<AtomicBool>) -> Result<WinBashResult, String> {
    let start = Instant::now();
    reap(session_id);
    let (entry, fresh_shell) = {
        let mut map = shells().lock().map_err(|e| e.to_string())?;
        // try_lock: a shell busy with another call of this conversation is alive; never block the map.
        let alive = map.get(session_id).map(|shell| shell.try_lock().map(|mut shell| shell.child.try_wait().ok().flatten().is_none()).unwrap_or(true));
        if alive == Some(false) {
            if let Some(dead) = map.remove(session_id) {
                if let Ok(mut dead) = dead.lock() {
                    kill(&mut dead);
                }
            }
        }
        match map.get(session_id) {
            Some(shell) => (shell.clone(), false),
            None => {
                let shell = Arc::new(Mutex::new(spawn_shell(cwd)?));
                map.insert(session_id.to_string(), shell.clone());
                (shell, true)
            }
        }
    };
    let mut shell = entry.lock().map_err(|e| e.to_string())?;
    shell.last_used = Instant::now();
    let nonce = uuid::Uuid::new_v4().simple().to_string();
    let begin = format!("__QDM_WIN_BASH_{nonce}__BEGIN");
    let end = format!("__QDM_WIN_BASH_{nonce}__END");
    let script = shell.temp.join(format!("{nonce}.sh"));
    std::fs::write(&script, command).map_err(|e| format!("无法写入命令脚本: {e}"))?;
    if let Ok(mut buffer) = shell.stdout.lock() {
        buffer.clear();
    }
    if let Ok(mut buffer) = shell.stderr.lock() {
        buffer.clear();
    }
    // stdin is /dev/null so a command that reads input cannot consume the next frame.
    let frame = format!(
        "printf '\\n%s\\n' '{begin}'\n. '{path}' </dev/null\n__qdm_status=$?\nrm -f '{path}'\nprintf '\\n%s%d\\n' '{end}' \"$__qdm_status\"\n",
        path = bash_path(&script),
    );
    if let Err(error) = shell.stdin.write_all(frame.as_bytes()).and_then(|_| shell.stdin.flush()) {
        kill(&mut shell);
        drop(shell);
        shells().lock().map_err(|e| e.to_string())?.remove(session_id);
        return Err(format!("bash 已退出，无法写入命令: {error}"));
    }
    let deadline = start + Duration::from_millis(timeout_ms);
    let (begin, end) = (begin.into_bytes(), end.into_bytes());
    let mut lost_head = false;
    let mut body_start: Option<usize> = None;
    loop {
        let finished = {
            let mut out = shell.stdout.lock().map_err(|e| e.to_string())?;
            if body_start.is_none() {
                body_start = find(&out, &begin, 0).map(|i| {
                    let mut at = i + begin.len();
                    if out.get(at) == Some(&b'\n') {
                        at += 1;
                    }
                    at
                });
            }
            let mut found = None;
            if let Some(from) = body_start {
                if let Some(at) = find(&out, &end, from) {
                    let digits: Vec<u8> = out[at + end.len()..].iter().take_while(|b| b.is_ascii_digit()).copied().collect();
                    if !digits.is_empty() && out.get(at + end.len() + digits.len()).is_some_and(|b| *b == b'\n' || *b == b'\r') {
                        let mut body_end = at;
                        if body_end > from && out[body_end - 1] == b'\n' {
                            body_end -= 1;
                        }
                        let code = String::from_utf8_lossy(&digits).parse::<i32>().ok();
                        found = Some((out[from..body_end].to_vec(), code));
                        out.clear();
                    }
                }
            }
            if found.is_none() && out.len() > WATCH_LIMIT {
                // Keep the tail; the marker search restarts from the retained window.
                let keep = out.len() - STDOUT_LIMIT * 4;
                out.drain(..keep);
                if body_start.is_some() {
                    body_start = Some(0);
                }
                lost_head = true;
            }
            found
        };
        if let Some((stdout, code)) = finished {
            // stderr can trail stdout by a moment.
            thread::sleep(Duration::from_millis(30));
            let stderr = shell.stderr.lock().map(|mut e| std::mem::take(&mut *e)).unwrap_or_default();
            shell.last_used = Instant::now();
            return Ok(result(start, code, false, false, &stdout, lost_head, &stderr, fresh_shell, false, None));
        }
        let exited = shell.child.try_wait().ok().flatten();
        let stop = cancelled.load(Ordering::SeqCst);
        let late = Instant::now() >= deadline;
        if exited.is_some() || stop || late {
            if exited.is_some() {
                // Let the pump threads deliver what the process wrote before exiting.
                thread::sleep(Duration::from_millis(100));
            }
            let partial = shell.stdout.lock().map(|o| {
                let from = body_start.unwrap_or(0).min(o.len());
                o[from..].to_vec()
            }).unwrap_or_default();
            let stderr = shell.stderr.lock().map(|e| e.clone()).unwrap_or_default();
            let note = if let Some(status) = exited {
                format!("[命令结束了持久 bash 进程（exit {}）；下次 win_bash 会在工作区根目录启动新 shell，之前的目录和变量已丢失]", status.code().map(|c| c.to_string()).unwrap_or_else(|| "?".into()))
            } else if stop {
                "[已取消；持久 bash 已停止，下次 win_bash 会启动新 shell]".to_string()
            } else {
                format!("[超时 {timeout_ms}ms；持久 bash 已停止，下次 win_bash 会启动新 shell。长期服务请用 start_process]")
            };
            let code = exited.and_then(|status| status.code());
            kill(&mut shell);
            drop(shell);
            if let Ok(mut map) = shells().lock() {
                if map.get(session_id).is_some_and(|current| Arc::ptr_eq(current, &entry)) {
                    map.remove(session_id);
                }
            }
            return Ok(result(start, code, late && exited.is_none(), stop && exited.is_none(), &partial, lost_head, &stderr, fresh_shell, true, Some(&note)));
        }
        thread::sleep(Duration::from_millis(20));
    }
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 1000 && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_:.%".contains(c))
}

#[tauri::command]
pub async fn run_win_bash(request_id: String, session_id: String, command: String, cwd: String, timeout_ms: Option<u64>) -> Result<WinBashResult, String> {
    if !valid_id(&request_id) || !valid_id(&session_id) || command.trim().is_empty() || command.len() > 64000 || command.contains('\0') {
        return Err("无效命令或 ID".into());
    }
    if !Path::new(&cwd).is_absolute() || !Path::new(&cwd).is_dir() {
        return Err("命令目录不存在或不是绝对路径".into());
    }
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut map = cancels().lock().map_err(|e| e.to_string())?;
        if map.contains_key(&request_id) {
            return Err("重复命令 ID".into());
        }
        map.insert(request_id.clone(), cancel.clone());
    }
    let timeout = timeout_ms.unwrap_or(120_000).clamp(1000, 600_000);
    let outcome = tauri::async_runtime::spawn_blocking(move || run(&session_id, &command, &cwd, timeout, cancel)).await;
    cancels().lock().map_err(|e| e.to_string())?.remove(&request_id);
    outcome.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn cancel_win_bash(request_id: String) -> Result<bool, String> {
    let map = cancels().lock().map_err(|e| e.to_string())?;
    if let Some(cancel) = map.get(&request_id) {
        cancel.store(true, Ordering::SeqCst);
        return Ok(true);
    }
    Ok(false)
}

/// Stops a conversation's shell, e.g. when the conversation is deleted.
#[tauri::command]
pub fn close_win_bash(session_id: String) -> Result<bool, String> {
    let present = shells().lock().map_err(|e| e.to_string())?.contains_key(&session_id);
    drop_shell(&session_id);
    Ok(present)
}

pub fn shutdown() {
    let ids: Vec<String> = shells().lock().map(|map| map.keys().cloned().collect()).unwrap_or_default();
    for id in ids {
        drop_shell(&id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn exec(session: &str, command: &str, timeout: u64) -> WinBashResult {
        run(session, command, &std::env::temp_dir().to_string_lossy(), timeout, Arc::new(AtomicBool::new(false))).unwrap()
    }

    #[test]
    fn strips_terminal_escapes() {
        assert_eq!(strip_ansi("\u{1b}[31mred\u{1b}[0m\r\nok"), "red\nok");
        assert_eq!(strip_ansi("\u{1b}]0;title\u{7}text"), "text");
    }

    #[test]
    fn tail_keeps_whole_characters() {
        let (text, cut) = tail_text("编码验证".as_bytes(), 5);
        assert!(cut);
        assert_eq!(text, "证");
    }

    #[test]
    #[ignore = "needs Git for Windows bash or /bin/bash"]
    fn shell_state_persists_and_recovers() {
        let session = format!("test-{}", uuid::Uuid::new_v4().simple());
        let first = exec(&session, "export QDM_VALUE=kept; cd ..; mkfn() { echo \"fn:$1\"; }", 20000);
        assert!(first.ok && first.fresh_shell, "{}", first.stderr);
        let second = exec(&session, "echo \"$QDM_VALUE\"; mkfn x; pwd; printf '编码验证\\n'", 20000);
        assert!(second.ok && !second.fresh_shell, "{}", second.stderr);
        assert!(second.stdout.contains("kept") && second.stdout.contains("fn:x") && second.stdout.contains("编码验证"));
        // A syntax error fails this call only.
        let broken = exec(&session, "echo 'unterminated", 20000);
        assert!(!broken.ok);
        assert!(exec(&session, "echo \"$QDM_VALUE\"", 20000).stdout.contains("kept"));
        // A command reading stdin gets EOF instead of the next frame.
        assert_eq!(exec(&session, "cat; echo done", 20000).stdout.trim(), "done");
        let failed = exec(&session, "false", 20000);
        assert_eq!(failed.code, Some(1));
        let echo_marker = exec(&session, "echo __QDM_WIN_BASH_fake__END0", 20000);
        assert!(echo_marker.stdout.contains("fake"));
        let timeout = exec(&session, "sleep 20", 1500);
        assert!(timeout.timed_out && timeout.shell_reset);
        let after = exec(&session, "echo \"[$QDM_VALUE]\"", 20000);
        assert!(after.fresh_shell && after.stdout.contains("[]"));
        let exited = exec(&session, "exit 3", 20000);
        assert_eq!(exited.code, Some(3));
        assert!(exited.shell_reset);
        drop_shell(&session);
    }
}

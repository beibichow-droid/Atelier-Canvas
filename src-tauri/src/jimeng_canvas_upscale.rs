//! CLI execution and read-only result recovery for dreamina-canvas tasks.
use crate::jimeng_cli::{configure_hidden_tokio_command, ensure_output_dir, find_in_path, JimengCliError};
use serde_json::{json, Value};
use std::{path::PathBuf, process::Stdio, time::Duration};
use tokio::process::Command;
use uuid::Uuid;

pub const TASK_PREFIX: &str = "canvas-upscale:";
pub const VIDEO_TASK_PREFIX: &str = "canvas-video-upscale:";

fn executable() -> Result<String, JimengCliError> {
    if let Some(path) = find_in_path(&["dreamina-canvas.exe", "dreamina-canvas"]) { return Ok(path); }
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"));
    if let Some(home) = home {
        for directory in ["bin", ".local/bin"] {
            for name in ["dreamina-canvas.exe", "dreamina-canvas"] {
                let path = PathBuf::from(&home).join(directory).join(name);
                if path.is_file() { return Ok(path.to_string_lossy().into_owned()); }
            }
        }
    }
    Err(JimengCliError::bad_request("未安装即梦画布 CLI，请在 PowerShell 执行：irm https://jimeng.jianying.com/canvas-cli/install.ps1 | iex"))
}

pub(super) async fn run(args: Vec<String>, seconds: u64) -> Result<Value, JimengCliError> {
    let mut command = Command::new(executable()?);
    command.args(["--format=json", "--non-interactive", "--profile=default", "--region=cn"])
        .args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    configure_hidden_tokio_command(&mut command);
    let output = tokio::time::timeout(Duration::from_secs(seconds), command.output()).await
        .map_err(|_| JimengCliError::timeout("画布 CLI 请求超时"))?
        .map_err(|e| JimengCliError::gateway(format!("画布 CLI 启动失败：{e}")))?;
    parse_output(&output.stdout, &output.stderr)
}

fn parse_output(stdout: &[u8], stderr: &[u8]) -> Result<Value, JimengCliError> {
    // The official CLI writes failed JSON envelopes to stderr, including confirmation requests.
    serde_json::from_slice(stdout).or_else(|_| serde_json::from_slice(stderr))
        .map_err(|_| JimengCliError::gateway("画布 CLI 未返回有效 JSON，请检查版本和登录状态"))
}

fn is_auth_required(raw: &Value) -> bool {
    raw.pointer("/error/class").and_then(Value::as_str) == Some("auth_required")
        || matches!(raw.pointer("/error/code").and_then(Value::as_u64), Some(3 | 10001 | 40013))
}

fn format_diagnostics(raw: &Value) -> String {
    let Some(items) = raw.pointer("/error/diagnostics").and_then(Value::as_array) else {
        return String::new();
    };
    let parts: Vec<String> = items.iter().filter_map(|item| {
        let detail = item["detail"].as_str().map(str::trim).filter(|s| !s.is_empty())?;
        match item["suggestion"].as_str().map(str::trim).filter(|s| !s.is_empty()) {
            Some(suggestion) => Some(format!("{detail}（建议：{suggestion}）")),
            None => Some(detail.to_string()),
        }
    }).collect();
    if parts.is_empty() { String::new() } else { format!("：{}", parts.join("；")) }
}

fn format_trace_ids(raw: &Value) -> String {
    let mut parts = Vec::new();
    if let Some(id) = raw.pointer("/meta/invocationId").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
        parts.push(format!("排查编号：{id}"));
    }
    if let Some(id) = raw.pointer("/meta/requestId").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
        parts.push(format!("官方查询编号：{id}"));
    }
    if parts.is_empty() { String::new() } else { format!("\n{}", parts.join(" · ")) }
}

pub(super) fn data(raw: &Value) -> Result<Value, JimengCliError> {
    if raw["ok"] == true { return Ok(raw["data"].clone()); }
    if is_auth_required(raw) {
        return Err(JimengCliError::bad_request(format!(
            "即梦画布 CLI 未登录或授权过期，请在设置的即梦 CLI 中完成画布授权{}",
            format_trace_ids(raw)
        )));
    }
    let base = raw.pointer("/error/message").and_then(Value::as_str).unwrap_or("画布 CLI 请求失败");
    let code_suffix = raw.pointer("/error/code").and_then(Value::as_u64)
        .map(|code| format!("（官方错误码：{code}）")).unwrap_or_default();
    Err(JimengCliError::gateway(format!("{base}{code_suffix}{}{}", format_diagnostics(raw), format_trace_ids(raw))))
}

fn pending(id: &str, kind: &str, result: &Value) -> Value {
    let state = result["state"].as_str().unwrap_or("pending");
    let mut message = if result["awaitingConfirmation"].is_object() {
        "等待积分确认".to_string()
    } else {
        match state {
            "queued" | "queuing" => "云端排队中",
            "running" | "processing" | "generating" => "云端生成中",
            "success" | "succeeded" => "生成已完成，等待结果资源就绪",
            _ => "任务已提交，等待云端处理",
        }.to_string()
    };
    if let Some(resources) = result["resources"].as_array().filter(|items| items.len() > 1) {
        let completed = resources.iter().filter(|r| matches!(r["state"].as_str(), Some("success" | "succeeded"))).count();
        message.push_str(&format!(" · 已完成 {completed}/{} 项", resources.len()));
    }
    json!({"status":"pending", "jimeng_pending":true, "submit_id":id, "kind":kind, "state":state, "message":message})
}

fn audio_extension(head: &[u8]) -> Option<&'static str> {
    if head.len() >= 12 && &head[0..4] == b"RIFF" && &head[8..12] == b"WAVE" { return Some("wav"); }
    if head.starts_with(b"fLaC") { return Some("flac"); }
    if head.starts_with(b"OggS") { return Some("ogg"); }
    if head.len() >= 8 && &head[4..8] == b"ftyp" { return Some("m4a"); }
    if head.starts_with(b"ID3") || (head.len() >= 2 && head[0] == 0xFF && head[1] & 0xE0 == 0xE0) { return Some("mp3"); }
    None
}

pub(super) fn task_parts(id: &str) -> Result<(Uuid, Uuid), JimengCliError> {
    let (project, submit) = id.strip_prefix(TASK_PREFIX).or_else(|| id.strip_prefix(VIDEO_TASK_PREFIX)).and_then(|s| s.split_once(':'))
        .ok_or_else(|| JimengCliError::bad_request("无效的超清任务 ID"))?;
    Ok((Uuid::parse_str(project).map_err(|_| JimengCliError::bad_request("无效的画布 ID"))?,
        Uuid::parse_str(submit).map_err(|_| JimengCliError::bad_request("无效的提交 ID"))?))
}

fn resource_ids(result: &Value) -> Result<Option<Vec<Uuid>>, JimengCliError> {
    let resources = result["resources"].as_array();
    let failed = |v: &Value| matches!(v["state"].as_str(), Some("failed" | "canceled" | "cancelled" | "rejected"));
    if failed(result) || resources.is_some_and(|items| items.iter().any(failed)) {
        let error = result.get("submissionError")
            .or_else(|| resources.and_then(|items| items.iter().find(|item| failed(item))))
            .unwrap_or(result);
        let detail = error["message"].as_str().filter(|s| !s.trim().is_empty())
            .or_else(|| error.pointer("/validation/detail").and_then(Value::as_str));
        let mut message = detail.map(|s| format!("即梦任务失败：{s}"))
            .unwrap_or_else(|| "即梦任务失败或已取消".into());
        if let Some(code) = error.get("serviceCode").filter(|v| !v.is_null()) {
            message.push_str(&format!("（官方错误码：{code}）"));
        }
        return Err(JimengCliError::gateway(message));
    }
    // Never accept source images, an empty resource set, or nonterminal resources.
    if !matches!(result["state"].as_str(), Some("success" | "succeeded")) { return Ok(None); }
    let Some(resources) = resources.filter(|items| !items.is_empty()) else { return Ok(None); };
    if !resources.iter().all(|r| matches!(r["state"].as_str(), Some("success" | "succeeded"))) { return Ok(None); }
    resources.iter().map(|r| Uuid::parse_str(r["resourceId"].as_str().unwrap_or_default())
        .map_err(|_| JimengCliError::gateway("超清结果资源 ID 无效"))).collect::<Result<Vec<_>, _>>().map(Some)
}

pub async fn query(id: &str) -> Result<Value, JimengCliError> {
    let (project, submit) = task_parts(id)?;
    query_operation(id, project, submit, if id.starts_with(VIDEO_TASK_PREFIX) { "video" } else { "image" }).await
}

pub(super) async fn query_operation(id: &str, project: Uuid, submit: Uuid, kind: &str) -> Result<Value, JimengCliError> {
    let project_arg = format!("--project-id={project}");
    let raw = run(vec!["operation".into(), "status".into(), submit.to_string(), project_arg.clone()], 45).await?;
    let result = data(&raw)?;
    let resources = match resource_ids(&result) {
        Ok(Some(resources)) => resources,
        Ok(None) => return Ok(pending(id, kind, &result)),
        Err(e) => {
            let invocation_id = raw.pointer("/meta/invocationId").and_then(Value::as_str).filter(|s| !s.trim().is_empty());
            let request_id = raw.pointer("/meta/requestId").and_then(Value::as_str).filter(|s| !s.trim().is_empty());
            let trace = format_trace_ids(&raw);
            let message = format!("{}{trace}", e.message);
            return Ok(json!({"status":"failed", "submit_id":id, "kind":kind, "error":message, "invocation_id":invocation_id, "request_id":request_id}));
        },
    };
    let directory = ensure_output_dir().map_err(|e| JimengCliError::gateway(e.to_string()))?;
    let mut urls = Vec::new();
    for resource in resources {
        // Unique download names avoid concurrent history refreshes overwriting partial files.
        let mut filename = format!("canvas_result_{}.{}", Uuid::new_v4(), match kind { "video" => "mp4", "audio" => "mp3", "model3d" => "glb", _ => "png" });
        let path = directory.join(&filename);
        let downloaded = run(vec!["resource".into(), "download".into(), resource.to_string(), project_arg.clone(),
            format!("--output={}", path.to_string_lossy())], 180).await.and_then(|raw| data(&raw));
        let valid_file = tokio::fs::metadata(&path).await.is_ok_and(|m| m.len() > 0);
        if downloaded.is_err() || !valid_file {
            let _ = tokio::fs::remove_file(&path).await;
            return Err(downloaded.err().unwrap_or_else(|| JimengCliError::gateway("即梦结果下载为空，请刷新原任务重试")));
        }
        if kind == "model3d" {
            let mut header = [0u8; 12];
            let read = std::fs::File::open(&path).and_then(|mut f| std::io::Read::read_exact(&mut f, &mut header));
            if read.is_err() || &header[..4] != b"glTF" || u32::from_le_bytes(header[8..].try_into().unwrap()) as u64 != tokio::fs::metadata(&path).await.map_or(0, |m| m.len()) {
                let _ = tokio::fs::remove_file(&path).await;
                return Err(JimengCliError::gateway("下载结果不是完整的 GLB 模型，请刷新原任务重试"));
            }
        }
        if kind == "image" {
            let format = image::ImageReader::open(&path).ok().and_then(|r| r.with_guessed_format().ok()).and_then(|r| r.format());
            let extension = match format {
                Some(image::ImageFormat::Png) => "png",
                Some(image::ImageFormat::Jpeg) => "jpg",
                Some(image::ImageFormat::WebP) => "webp",
                _ => {
                    let _ = tokio::fs::remove_file(&path).await;
                    return Err(JimengCliError::gateway("下载结果不是受支持的图片，请刷新原任务重试"));
                }
            };
            if extension != "png" {
                filename = path.with_extension(extension).file_name().unwrap().to_string_lossy().into_owned();
                tokio::fs::rename(&path, directory.join(&filename)).await.map_err(|e| JimengCliError::gateway(e.to_string()))?;
            }
        }
        if kind == "audio" {
            let mut head = [0u8; 12];
            let read = std::fs::File::open(&path).and_then(|mut f| std::io::Read::read(&mut f, &mut head)).unwrap_or(0);
            if let Some(extension) = audio_extension(&head[..read]).filter(|e| *e != "mp3") {
                filename = path.with_extension(extension).file_name().unwrap().to_string_lossy().into_owned();
                tokio::fs::rename(&path, directory.join(&filename)).await.map_err(|e| JimengCliError::gateway(e.to_string()))?;
            }
        }
        urls.push(format!("/output/{filename}"));
    }
    Ok(json!({"status":"succeeded", "submit_id":id, "kind":kind, "urls":urls}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pending_status_reports_official_stage_and_resource_counts_without_fake_percentages() {
        let value = pending("original", "video", &json!({"state":"running", "resources":[{"state":"success"},{"state":"pending"}]}));
        assert_eq!(value["message"], "云端生成中 · 已完成 1/2 项");
        assert_eq!(value["submit_id"], "original");
        assert_eq!(value["kind"], "video");
        assert!(value.get("progress").is_none());
        assert_eq!(pending("original", "image", &json!({"state":"queued"}))["message"], "云端排队中");
        assert_eq!(pending("original", "image", &json!({"state":"pending","awaitingConfirmation":{"totalMaxCredits":8}}))["message"], "等待积分确认");
    }

    #[test]
    fn reads_official_error_envelopes_from_stderr_without_losing_confirmation() {
        let rejected = br#"{"schemaVersion":"1","ok":false,"error":{"code":"cli.invalid_command","class":"invalid_input","message":"Invalid command input."}}"#;
        assert_eq!(data(&parse_output(b"", rejected).unwrap()).unwrap_err().message, "Invalid command input.");
        let confirmation = br#"{"ok":false,"error":{"class":"confirmation_required"},"creditConfirmation":{"minimumCreditCeiling":8}}"#;
        assert_eq!(parse_output(b"", confirmation).unwrap()["creditConfirmation"]["minimumCreditCeiling"], 8);
        assert_eq!(parse_output(br#"{"ok":true,"data":{"version":"1.0.1"}}"#, b"warning").unwrap()["ok"], true);
        assert!(parse_output(b"", b"not json").is_err());
    }

    #[test]
    fn v2_error_envelopes_detect_auth_and_surface_diagnostics_and_invocation_id() {
        let auth = json!({"schemaVersion":"2","ok":false,"error":{"code":10001,"message":"The access token has expired."},"meta":{"invocationId":"inv-auth"}});
        let auth_err = data(&auth).unwrap_err();
        assert_eq!(auth_err.status, 400);
        assert!(auth_err.message.contains("未登录或授权过期"));
        assert!(auth_err.message.contains("inv-auth"));
        let failed = json!({"schemaVersion":"2","ok":false,
            "error":{"code":20053,"message":"Reference image aspect ratio does not meet model requirements.",
                "diagnostics":[{"detail":"Image is 10:1","suggestion":"Crop closer to 16:9"}]},
            "meta":{"invocationId":"inv-123","requestId":"req-456"}});
        let err = data(&failed).unwrap_err();
        assert!(err.message.contains("官方错误码：20053"));
        assert!(err.message.contains("Image is 10:1"));
        assert!(err.message.contains("建议：Crop closer to 16:9"));
        assert!(err.message.contains("排查编号：inv-123"));
        assert!(err.message.contains("官方查询编号：req-456"));
    }

    #[test]
    fn reports_service_failure_even_when_submission_was_accepted_and_resource_is_pending() {
        // Actual V8.2 CLI response: accepted submission does not imply a successful generation.
        let result = json!({"state":"failed", "resources":[{"resourceId":Uuid::new_v4(), "state":"pending"}],
            "submission":{"state":"completed", "resubmittable":false, "adviceCode":"submission_accepted"},
            "submissionError":{"serviceCode":2, "message":"invalid request", "retryable":false, "requiredAction":"none"}});
        let error = resource_ids(&result).unwrap_err();
        assert_eq!(error.message, "即梦任务失败：invalid request（官方错误码：2）");
        let canceled = resource_ids(&json!({"state":"canceled"})).unwrap_err();
        assert_eq!(canceled.message, "即梦任务失败或已取消");
        let resource_error = resource_ids(&json!({"state":"succeeded", "resources":[{"state":"failed", "serviceCode":7}]})).unwrap_err();
        assert!(resource_error.message.contains("官方错误码：7"));
    }

    #[test]
    fn queries_require_terminal_output_resources() {
        let resource = Uuid::new_v4();
        assert!(resource_ids(&json!({"state":"succeeded","resources":[]})).unwrap().is_none());
        assert!(resource_ids(&json!({"state":"running","resources":[{"state":"succeeded","resourceId":resource}]})).unwrap().is_none());
        assert!(resource_ids(&json!({"state":"failed"})).is_err());
        assert_eq!(resource_ids(&json!({"state":"succeeded","resources":[{"state":"succeeded","resourceId":resource}]})).unwrap(), Some(vec![resource]));
        assert!(task_parts("canvas-upscale:../bad:invalid").is_err());
        let project = Uuid::new_v4(); let submit = Uuid::new_v4();
        assert_eq!(task_parts(&format!("{TASK_PREFIX}{project}:{submit}")).unwrap(), (project, submit));
    }
}

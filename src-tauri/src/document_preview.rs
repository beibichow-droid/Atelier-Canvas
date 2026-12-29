//! Local, read-only Office -> PDF conversion. Never accepts a caller-supplied command/path.
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{path::PathBuf, process::Stdio, sync::OnceLock, time::Duration};
use tokio::{process::Command, sync::Semaphore};

const MAX_INPUT: usize = 20 * 1024 * 1024;
static CONVERSION: OnceLock<Semaphore> = OnceLock::new();

fn office_executable() -> Option<PathBuf> {
    let mut paths = Vec::new();
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        paths.push(PathBuf::from(local).join("QiaodoumayiAtelier/document-engine/LibreOffice/program/soffice.com"));
    }
    for key in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(root) = std::env::var_os(key) {
            paths.push(PathBuf::from(root).join("LibreOffice/program/soffice.com"));
        }
    }
    paths.extend(["/Applications/LibreOffice.app/Contents/MacOS/soffice", "/usr/bin/libreoffice"].map(PathBuf::from));
    paths.into_iter().find(|path| path.is_file())
}

#[tauri::command]
pub async fn convert_document_preview(extension: String, data: String) -> Result<String, String> {
    if !matches!(extension.as_str(), "docx" | "dotx" | "docm" | "dotm") || data.len() > MAX_INPUT * 4 / 3 + 4 {
        return Err("文档格式或大小不受支持（最大 20MB）".into());
    }
    let bytes = STANDARD.decode(data).map_err(|_| "文档数据无效")?;
    if bytes.len() > MAX_INPUT || !bytes.starts_with(b"PK") { return Err("文档数据无效".into()); }
    let exe = office_executable().ok_or("DOCUMENT_ENGINE_UNAVAILABLE")?;
    // A single renderer keeps large documents from starting multiple Office processes.
    let _permit = CONVERSION.get_or_init(|| Semaphore::new(1)).acquire().await.map_err(|e| e.to_string())?;
    let root = std::env::temp_dir().join(format!("qiaodoumayi-document-{}", uuid::Uuid::new_v4()));
    let result = convert_in_directory(&root, exe, &extension, &bytes).await;
    // Only this invocation's UUID directory is removed; the source document is never modified.
    let _ = tokio::fs::remove_dir_all(&root).await;
    result
}

async fn convert_in_directory(root: &PathBuf, exe: PathBuf, extension: &str, bytes: &[u8]) -> Result<String, String> {
    let profile = root.join("profile");
    tokio::fs::create_dir_all(profile.join("user")).await.map_err(|e| e.to_string())?;
    tokio::fs::write(profile.join("user/registrymodifications.xcu"), r#"<?xml version="1.0" encoding="UTF-8"?><oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item></oor:items>"#).await.map_err(|e| e.to_string())?;
    let input = root.join(format!("source.{extension}"));
    tokio::fs::write(&input, bytes).await.map_err(|e| e.to_string())?;
    let profile_url = tauri::Url::from_directory_path(&profile).map_err(|_| "无法创建文档排版环境")?;
    let mut command = Command::new(exe);
    command.arg(format!("-env:UserInstallation={profile_url}"))
        .args(["--headless", "--nologo", "--nodefault", "--nofirststartwizard", "--norestore", "--convert-to", "pdf:writer_pdf_Export", "--outdir"])
        .arg(root).arg(&input).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    let mut child = command.spawn().map_err(|e| format!("无法启动文档排版引擎：{e}"))?;
    let status = match tokio::time::timeout(Duration::from_secs(60), child.wait()).await {
        Ok(status) => status.map_err(|e| e.to_string())?,
        Err(_) => {
            #[cfg(windows)]
            if let Some(pid) = child.id() {
                let killer = PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into())).join("System32/taskkill.exe");
                let _ = Command::new(killer).args(["/PID", &pid.to_string(), "/T", "/F"])
                    .creation_flags(0x08000000).stdout(Stdio::null()).stderr(Stdio::null()).status().await;
            }
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Err("文档排版超过 60 秒，请使用快速预览或缩小文件后重试".into());
        }
    };
    let output = root.join("source.pdf");
    if !status.success() { return Err("文档排版失败，请确认文件没有加密或损坏".into()); }
    let meta = tokio::fs::metadata(&output).await.map_err(|_| "无法生成文档页面，请确认文件没有加密或损坏")?;
    if meta.len() > 64 * 1024 * 1024 { return Err("生成的文档页面超过 64MB，请拆分文件后重试".into()); }
    let pdf = tokio::fs::read(output).await.map_err(|e| e.to_string())?;
    if !pdf.starts_with(b"%PDF-") { return Err("文档排版结果无效".into()); }
    Ok(STANDARD.encode(pdf))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn rejects_commands_paths_and_invalid_binary() {
        assert!(convert_document_preview("../docx".into(), "UEs=".into()).await.is_err());
        assert!(convert_document_preview("docx".into(), "not-a-document".into()).await.is_err());
    }

    #[tokio::test]
    #[ignore = "Requires the installed local engine and scripts/check-document-engine.mjs fixture"]
    async fn converts_actual_office_document() {
        let fixture = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/document-preview.docx");
        let bytes = std::fs::read(fixture).unwrap();
        let result = convert_document_preview("docx".into(), STANDARD.encode(bytes)).await.unwrap();
        assert!(STANDARD.decode(result).unwrap().starts_with(b"%PDF-"));
    }
}

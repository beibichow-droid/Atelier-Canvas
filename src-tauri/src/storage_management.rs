//! 存储设置的只读盘点与逐文件清理；不递归删除目录或修改项目记录。
use rusqlite::{types::ValueRef, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashSet,
    fs,
    path::{Component, Path, PathBuf},
    time::UNIX_EPOCH,
};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageFile {
    pub path: String,
    pub size: u64,
    pub modified: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalInventory {
    files: Vec<StorageFile>,
    references: HashSet<String>,
    complete: bool,
    warnings: Vec<String>,
}

fn tokens(raw: &str, out: &mut HashSet<String>) {
    if raw.starts_with("data:") || raw.starts_with("blob:") {
        return;
    }
    let raw = raw
        .strip_prefix("content_ref:")
        .or_else(|| raw.strip_prefix("local-asset://"))
        .or_else(|| raw.strip_prefix("local-asset:"))
        .unwrap_or(raw);
    let decoded = urlencoding::decode(raw).unwrap_or_else(|_| raw.into());
    let clean = decoded
        .split(['?', '#'])
        .next()
        .unwrap_or("")
        .replace('\\', "/")
        .to_lowercase();
    if clean.len() > 8192
        || !(clean.contains('/')
            || clean.contains('.')
            || ((6..=160).contains(&clean.len())
                && clean
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'))
            || [
                "asset_", "local_", "history_", "preview_", "thumb_", "pm_", "node_",
            ]
            .iter()
            .any(|p| clean.starts_with(p)))
    {
        return;
    }
    out.insert(clean.clone());
    let name = clean.rsplit('/').next().unwrap_or("");
    if !name.is_empty() {
        out.insert(name.to_string());
        if let Some((stem, _)) = name.rsplit_once('.') {
            out.insert(stem.to_string());
            let stem = stem
                .strip_prefix("preview_")
                .or_else(|| stem.strip_prefix("thumb_"))
                .unwrap_or(stem);
            static VARIANT: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
            let original = VARIANT
                .get_or_init(|| {
                    regex::Regex::new(r"(-list|_thumbnail|_preview)(?:_\d+)?$")
                        .expect("static thumbnail pattern")
                })
                .replace(stem, "");
            out.insert(original.into_owned());
        }
    }
}

fn collect_references(value: &Value, out: &mut HashSet<String>) {
    match value {
        Value::String(s) => {
            if s.starts_with(['{', '[']) {
                if let Ok(nested) = serde_json::from_str::<Value>(s) {
                    collect_references(&nested, out);
                    return;
                }
            }
            tokens(s, out);
            // Markdown / HTML 中的附件地址同样是有效引用。
            if !s.starts_with("data:") && (s.contains("http") || s.contains("local-asset:")) {
                for part in s.split(|c: char| {
                    c.is_whitespace() || ['"', '\'', '(', ')', '<', '>'].contains(&c)
                }) {
                    if part.contains("://") {
                        tokens(part, out);
                    }
                }
            }
        }
        Value::Array(items) => {
            for item in items {
                collect_references(item, out);
            }
        }
        Value::Object(items) => {
            for (key, item) in items {
                let k = key.to_lowercase();
                if !["secret", "token", "apikey", "accesskey", "password"]
                    .iter()
                    .any(|s| k.contains(s))
                {
                    collect_references(item, out);
                }
            }
        }
        _ => (),
    }
}

fn read_database(path: &Path, references: &mut HashSet<String>) -> Result<(), String> {
    let connection = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| e.to_string())?;
    connection
        .busy_timeout(std::time::Duration::from_secs(3))
        .map_err(|e| e.to_string())?;
    let mut statement = connection
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
        .map_err(|e| e.to_string())?;
    let tables = statement
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    for table in tables {
        if table.contains("fts")
            || table.contains("deleted")
            || table == "meta"
            || table == "oss_upload_dedup"
        {
            continue;
        }
        let query = format!("SELECT * FROM \"{}\"", table.replace('"', "\"\""));
        let mut statement = connection.prepare(&query).map_err(|e| e.to_string())?;
        let count = statement.column_count();
        let mut rows = statement.query([]).map_err(|e| e.to_string())?;
        while let Some(row) = rows.next().map_err(|e| e.to_string())? {
            for i in 0..count {
                if let Ok(ValueRef::Text(bytes)) = row.get_ref(i) {
                    let text = std::str::from_utf8(bytes).map_err(|e| e.to_string())?;
                    match serde_json::from_str::<Value>(text) {
                        Ok(value) => collect_references(&value, references),
                        Err(_) => tokens(text, references),
                    }
                }
            }
        }
    }
    Ok(())
}

fn inventory(root: &Path) -> Result<LocalInventory, String> {
    inventory_with_mode(root, false)
}

fn inventory_with_mode(root: &Path, references_only: bool) -> Result<LocalInventory, String> {
    let root = root
        .canonicalize()
        .map_err(|_| "缓存目录不可用，请重新连接目录。".to_string())?;
    if root.parent().is_none() || !root.is_dir() {
        return Err("请选择有效的资源缓存子目录。".into());
    }
    let mut result = LocalInventory {
        files: Vec::new(),
        references: HashSet::new(),
        complete: true,
        warnings: Vec::new(),
    };
    let mut directories = vec![root.clone()];
    while let Some(directory) = directories.pop() {
        let entries = fs::read_dir(directory).map_err(|e| format!("目录读取失败：{e}"))?;
        for entry in entries {
            let entry = entry.map_err(|e| format!("文件读取失败：{e}"))?;
            let path = entry.path();
            if references_only && entry.file_type().map_err(|e| e.to_string())?.is_file() {
                let extension = path.extension().and_then(|v| v.to_str()).unwrap_or("");
                if !["json", "sqlite", "db"].iter().any(|value| extension.eq_ignore_ascii_case(value)) {
                    continue;
                }
            }
            let metadata =
                fs::symlink_metadata(&path).map_err(|e| format!("文件状态读取失败：{e}"))?;
            if metadata.file_type().is_symlink()
                || !path
                    .canonicalize()
                    .map_err(|e| e.to_string())?
                    .starts_with(&root)
            {
                result.complete = false;
                if result.warnings.len() < 8 {
                    result
                        .warnings
                        .push("发现目录链接，已保留相关文件；引用核对尚未完成。".into());
                }
                continue;
            }
            if metadata.is_dir() {
                directories.push(path);
                continue;
            }
            if !metadata.is_file() {
                continue;
            }
            let relative = path
                .strip_prefix(&root)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            if !references_only { result.files.push(StorageFile {
                path: relative.clone(),
                size: metadata.len(),
                modified: metadata
                    .modified()
                    .ok()
                    .and_then(|m| m.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0),
            }); }
            let lower = relative.to_lowercase();
            // 资源位置索引不是使用关系；把它当引用会使所有废弃缓存永远不可清理。
            let name = lower.rsplit('/').next().unwrap_or("");
            let index = lower == "manifest.json"
                || lower == "manifest.sqlite"
                || [
                    "oss_upload_dedup.json",
                    "oss-upload-dedup.json",
                    "upload_dedup.json",
                    "upload-dedup.json",
                    "deleted_ids.json",
                    "deleted_urls.json",
                ]
                .contains(&name);
            if index {
                continue;
            }
            let read = if lower.ends_with(".json") {
                if metadata.len() > 64 * 1024 * 1024 {
                    Err("记录过大，未完成引用核对".into())
                } else {
                    fs::read(&path)
                        .map_err(|e| e.to_string())
                        .and_then(|bytes| {
                            serde_json::from_slice::<Value>(&bytes).map_err(|e| e.to_string())
                        })
                        .and_then(|value| {
                            collect_references(&value, &mut result.references);
                            if name == "projects-index.json" {
                                let projects = value
                                    .get("projects")
                                    .and_then(Value::as_array)
                                    .ok_or("项目索引格式无法核对")?;
                                for project in projects {
                                    let id = project
                                        .get("id")
                                        .and_then(Value::as_str)
                                        .ok_or("项目索引无法核对")?;
                                    if id.is_empty()
                                        || id.contains(['/', '\\'])
                                        || id == "."
                                        || id == ".."
                                        || !path
                                            .parent()
                                            .unwrap()
                                            .join(id)
                                            .join("payload.json")
                                            .is_file()
                                    {
                                        return Err("项目内容缺失，未完成引用核对".into());
                                    }
                                }
                            } else if name == "meta.json"
                                && value.get("id").and_then(Value::as_str).is_some()
                                && value.get("nodeCount").and_then(Value::as_u64).is_some()
                                && !path.parent().unwrap().join("payload.json").is_file()
                            {
                                return Err("项目内容缺失，未完成引用核对".into());
                            }
                            Ok(())
                        })
                }
            } else if lower.ends_with(".sqlite") || lower.ends_with(".db") {
                read_database(&path, &mut result.references)
            } else {
                Ok(())
            };
            if read.is_err() {
                result.complete = false;
                if result.warnings.len() < 8 {
                    result
                        .warnings
                        .push(format!("未能完整读取记录：{relative}"));
                }
            }
        }
    }
    Ok(result)
}

#[tauri::command]
pub async fn storage_scan_local(
    path: String,
    references_only: Option<bool>,
) -> Result<LocalInventory, String> {
    tauri::async_runtime::spawn_blocking(move || {
        inventory_with_mode(Path::new(&path), references_only.unwrap_or(false))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Deserialize)]
pub struct DeleteLocalFile {
    #[serde(flatten)]
    file: StorageFile,
    #[serde(default)]
    aliases: Vec<String>,
}

fn checked_file(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let relative = Path::new(relative);
    if !relative
        .components()
        .all(|c| matches!(c, Component::Normal(_)))
    {
        return Err("文件路径无效，已停止清理。".into());
    }
    let mut path = root.to_path_buf();
    for part in relative.components() {
        path.push(part);
        let metadata = fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
        if metadata.file_type().is_symlink() {
            return Err("目录链接不能用于清理。".into());
        }
    }
    let resolved = path.canonicalize().map_err(|e| e.to_string())?;
    if !resolved.starts_with(root) || !resolved.is_file() {
        return Err("文件已离开当前资源目录，已停止清理。".into());
    }
    Ok(resolved)
}

fn delete_files(
    path: &Path,
    files: Vec<DeleteLocalFile>,
    extra_references: Vec<String>,
) -> Result<Vec<String>, String> {
    if files.len() > 500 {
        return Err("每次最多清理 500 个文件，请分批选择。".into());
    }
    let root = path.canonicalize().map_err(|e| e.to_string())?;
    let mut scan = inventory(&root)?;
    if !scan.complete {
        return Err("引用核对未完成，请先解决扫描提示后重新扫描。".into());
    }
    for reference in extra_references {
        tokens(&reference, &mut scan.references);
    }
    let mut checked = Vec::new();
    for selected in files {
        let name = selected.file.path.replace('\\', "/");
        let folder = name.split('/').next().unwrap_or("");
        if !["thumbnails", "images", "videos", "audio"].contains(&folder) {
            return Err("项目、原始导入和记录文件不能从缓存清理入口删除。".into());
        }
        let current = scan
            .files
            .iter()
            .find(|f| f.path == name)
            .ok_or("文件已变化，请重新扫描。")?;
        if current.size != selected.file.size || current.modified != selected.file.modified {
            return Err("文件已更新，请重新扫描后再选择。".into());
        }
        if current.modified == 0
            || current.modified.saturating_add(3_600_000)
                > chrono::Utc::now().timestamp_millis() as u64
        {
            return Err("最近写入的文件暂不参与清理。".into());
        }
        let mut aliases = HashSet::new();
        tokens(&name, &mut aliases);
        for alias in selected.aliases {
            tokens(&alias, &mut aliases);
        }
        if !aliases.is_disjoint(&scan.references) {
            return Err("所选文件仍被项目或记录使用，已停止清理。".into());
        }
        checked.push((name.clone(), checked_file(&root, &name)?));
    }
    // 全批次校验通过后才逐文件删除；没有递归删除操作。
    let mut deleted = Vec::new();
    for (name, path) in checked {
        match fs::remove_file(path) {
            Ok(()) => deleted.push(name),
            Err(_) => break,
        }
    }
    Ok(deleted)
}

#[tauri::command]
pub async fn storage_delete_local(
    path: String,
    files: Vec<DeleteLocalFile>,
    extra_references: Vec<String>,
) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        delete_files(Path::new(&path), files, extra_references)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudStorageArgs {
    provider: String,
    endpoint: String,
    bucket: String,
    access_key_id: String,
    access_key_secret: String,
    #[serde(default)]
    prefix: String,
    #[serde(default)]
    marker: String,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct CloudFile {
    key: String,
    size: u64,
    modified: u64,
    etag: String,
}

#[derive(Serialize)]
pub struct CloudPage {
    items: Vec<CloudFile>,
    marker: String,
    complete: bool,
}

fn xml_value(body: &str, tag: &str) -> String {
    body.split_once(&format!("<{tag}>"))
        .and_then(|(_, tail)| tail.split_once(&format!("</{tag}>")))
        .map(|(value, _)| super::oss_xml_unescape(value))
        .unwrap_or_default()
}

fn encode_storage_preview(bytes: Vec<u8>) -> Result<String, String> {
    use base64::Engine;
    // 已有小封面直接复用编码字节，避免每次下载后再解码、转 PNG。
    if bytes.len() <= 1024 * 1024 {
        if let Ok(format) = image::guess_format(&bytes) {
            let mime = match format {
                image::ImageFormat::Png => Some("image/png"),
                image::ImageFormat::Jpeg => Some("image/jpeg"),
                image::ImageFormat::WebP => Some("image/webp"),
                _ => None,
            };
            if let Some(mime) = mime {
                if let Ok((width, height)) =
                    image::ImageReader::with_format(std::io::Cursor::new(&bytes), format)
                        .into_dimensions()
                {
                    if width > 0 && height > 0 && width <= 512 && height <= 512 {
                        return Ok(format!(
                            "data:{mime};base64,{}",
                            base64::engine::general_purpose::STANDARD.encode(bytes)
                        ));
                    }
                }
            }
        }
    }
    let mut reader = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| "无法识别图片格式。".to_string())?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(16384);
    limits.max_image_height = Some(16384);
    limits.max_alloc = Some(160 * 1024 * 1024);
    reader.limits(limits);
    let image = reader
        .decode()
        .map_err(|_| "图片格式或尺寸不支持预览，原文件已保留。".to_string())?;
    let mut output = std::io::Cursor::new(Vec::new());
    image
        .thumbnail(512, 512)
        .write_to(&mut output, image::ImageFormat::Png)
        .map_err(|_| "图片预览生成失败。".to_string())?;
    Ok(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(output.into_inner())
    ))
}

async fn read_storage_image_preview(request: reqwest::RequestBuilder) -> Result<String, String> {
    let mut response = request
        .timeout(std::time::Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| "预览读取失败，请稍后重试。".to_string())?;
    if !response.status().is_success() {
        return Err(format!(
            "预览读取失败（{}），请检查对象读取权限。",
            response.status().as_u16()
        ));
    }
    const MAX_BYTES: usize = 32 * 1024 * 1024;
    if response.content_length().unwrap_or(0) > MAX_BYTES as u64 {
        return Err("文件较大，暂不自动生成预览，原文件已保留。".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "预览读取中断，请稍后重试。".to_string())?
    {
        if bytes.len().saturating_add(chunk.len()) > MAX_BYTES {
            return Err("文件较大，暂不自动生成预览，原文件已保留。".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    tauri::async_runtime::spawn_blocking(move || encode_storage_preview(bytes))
        .await
        .map_err(|_| "图片预览生成失败。".to_string())?
}

fn qiniu_storage_poster_url(
    domain: &str,
    key: &str,
    access_key: &str,
    secret: &str,
) -> Result<String, String> {
    let expires = chrono::Utc::now().timestamp() + 1800;
    // 截帧参数必须在 token 之前并参与完整 URL 签名；不上传或改写原对象。
    let unsigned = format!(
        "{}?vframe/jpg/offset/0.5/w/512&e={expires}",
        super::qiniu_public_url(domain, key)
    );
    let signature = super::qiniu_hmac_sha1_sign_bytes(secret, &unsigned)?;
    Ok(format!(
        "{unsigned}&token={}:{}",
        access_key.trim(),
        super::qiniu_urlsafe_base64_encode(&signature)
    ))
}

async fn storage_video_poster(source: &str) -> Result<String, String> {
    let ffmpeg = super::local_asset_download::find_ffmpeg_executable()
        .ok_or("暂无可用的视频封面，仍可点击播放预览。")?;
    let mut command = tokio::process::Command::new(ffmpeg);
    command
        .kill_on_drop(true)
        .args([
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-rw_timeout",
            "10000000",
            "-ss",
            "0.5",
            "-i",
            source,
            "-frames:v",
            "1",
            "-vf",
            "scale=512:512:force_original_aspect_ratio=decrease",
            "-threads",
            "1",
            "-f",
            "image2pipe",
            "-c:v",
            "mjpeg",
            "pipe:1",
        ])
        .stderr(std::process::Stdio::null());
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    let output = tokio::time::timeout(std::time::Duration::from_secs(25), command.output())
        .await
        .map_err(|_| "视频封面读取超时，请稍后重试。")?
        .map_err(|_| "无法读取视频封面。")?;
    if !output.status.success() || output.stdout.is_empty() {
        return Err("视频封面生成失败，仍可点击播放预览。".into());
    }
    encode_storage_preview(output.stdout)
}

#[tauri::command]
pub async fn storage_local_preview(path: String, file: StorageFile) -> Result<String, String> {
    let root = Path::new(&path)
        .canonicalize()
        .map_err(|_| "缓存目录不可用。")?;
    let checked = checked_file(&root, &file.path)?;
    let extension = file
        .path
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    if ["mp4", "webm", "mov", "m4v", "mkv"].contains(&extension.as_str()) {
        return storage_video_poster(&checked.to_string_lossy()).await;
    }
    if ![
        "png", "jpg", "jpeg", "webp", "gif", "bmp", "avif", "tif", "tiff", "ico",
    ]
    .contains(&extension.as_str())
    {
        return Err("此文件不支持图片预览。".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        if fs::metadata(&checked)
            .map_err(|_| "预览文件不可用。")?
            .len()
            > 32 * 1024 * 1024
        {
            return Err("图片较大，暂不自动生成预览。".into());
        }
        encode_storage_preview(fs::read(checked).map_err(|_| "图片预览读取失败。")?)
    })
    .await
    .map_err(|_| "图片预览读取失败。".to_string())?
}

/// 只读访问：封面仅返回小图，原文件按需签发预览或下载地址。
#[tauri::command]
pub async fn storage_cloud_preview(
    args: CloudStorageArgs,
    key: String,
    domain: Option<String>,
    poster: Option<bool>,
    original: Option<bool>,
) -> Result<String, String> {
    let original = original.unwrap_or(false);
    let extension = key.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    let image = [
        "png", "jpg", "jpeg", "webp", "gif", "bmp", "avif", "tif", "tiff", "ico",
    ]
    .contains(&extension.as_str());
    let media = [
        "mp4", "webm", "mov", "m4v", "mkv", "mp3", "wav", "ogg", "m4a", "aac", "flac",
    ]
    .contains(&extension.as_str());
    if (!original && !image && !media)
        || key.is_empty()
        || key.starts_with('/')
        || key.split('/').any(|part| part == "." || part == "..")
    {
        return Err("此文件不支持媒体预览。".into());
    }
    if args.bucket.trim().is_empty()
        || args.access_key_id.trim().is_empty()
        || args.access_key_secret.trim().is_empty()
    {
        return Err("云存档配置不完整，请先配置存储空间与密钥。".into());
    }
    let bucket = args.bucket.trim();
    let encoded_key = key
        .split('/')
        .map(urlencoding::encode)
        .collect::<Vec<_>>()
        .join("/");
    let date = chrono::Utc::now()
        .format("%a, %d %b %Y %H:%M:%S GMT")
        .to_string();
    let (url, authorization) = if args.provider == "qiniu" {
        if media || original {
            let domain = domain.unwrap_or_default();
            if domain.trim().is_empty() {
                return Err("请先在图床设置中填写七牛云媒体访问域名。".into());
            }
            let source = super::qiniu_signed_download_url(
                &domain,
                &key,
                &args.access_key_id,
                &args.access_key_secret,
            )?;
            if !original && poster.unwrap_or(false)
                && ["mp4", "webm", "mov", "m4v", "mkv"].contains(&extension.as_str())
            {
                let frame = qiniu_storage_poster_url(
                    &domain,
                    &key,
                    &args.access_key_id,
                    &args.access_key_secret,
                )?;
                if let Ok(preview) =
                    read_storage_image_preview(super::http_clients::shared().get(frame)).await
                {
                    return Ok(preview);
                }
                return storage_video_poster(&source).await;
            }
            return Ok(source);
        }
        let signature = super::qiniu_aws_v2_signature(
            &args.access_key_secret,
            &format!("GET\n\n\n{date}\n/{bucket}/{key}"),
        )?;
        (
            format!(
                "https://s3.{}.qiniucs.com/{bucket}/{encoded_key}",
                super::qiniu_s3_region_id(&args.endpoint)
            ),
            format!("AWS {}:{signature}", args.access_key_id.trim()),
        )
    } else if args.provider == "aliyun-oss" {
        let endpoint = super::oss_normalize_endpoint(&args.endpoint, bucket);
        let url = format!("https://{bucket}.{endpoint}/{encoded_key}");
        if media || original {
            let expires = chrono::Utc::now().timestamp() + 1800;
            let signature = super::oss_hmac_sha1_sign(
                args.access_key_secret.trim(),
                &format!("GET\n\n\n{expires}\n/{bucket}/{key}"),
            )?;
            let source = format!(
                "{url}?OSSAccessKeyId={}&Expires={expires}&Signature={}",
                urlencoding::encode(args.access_key_id.trim()),
                urlencoding::encode(&signature)
            );
            if !original && poster.unwrap_or(false)
                && ["mp4", "webm", "mov", "m4v", "mkv"].contains(&extension.as_str())
            {
                return storage_video_poster(&source).await;
            }
            return Ok(source);
        }
        let auth = super::oss_v1_authorization(
            "GET",
            "",
            &date,
            bucket,
            &key,
            &args.access_key_secret,
            &args.access_key_id,
        )?;
        (url, auth)
    } else {
        return Err("当前云存档管理支持七牛云和阿里云。".into());
    };
    read_storage_image_preview(
        super::http_clients::shared()
            .get(url)
            .header("Date", date)
            .header("Authorization", authorization),
    )
    .await
}

#[tauri::command]
pub async fn storage_cloud_page(args: CloudStorageArgs) -> Result<CloudPage, String> {
    let bucket = args.bucket.trim();
    if bucket.is_empty()
        || args.access_key_id.trim().is_empty()
        || args.access_key_secret.trim().is_empty()
    {
        return Err("云存档配置不完整，请先配置存储空间与密钥。".into());
    }
    let qiniu = args.provider == "qiniu";
    let (url, authorization, date) = if qiniu {
        let mut path = format!(
            "/list?bucket={}&prefix={}&limit=1000",
            urlencoding::encode(bucket),
            urlencoding::encode(&args.prefix)
        );
        if !args.marker.is_empty() {
            path.push_str(&format!("&marker={}", urlencoding::encode(&args.marker)));
        }
        let auth = super::qiniu_qbox_authorization(
            args.access_key_id.trim(),
            args.access_key_secret.trim(),
            &path,
            "",
        )?;
        (
            format!("{}{}", super::qiniu_rsf_host(&args.endpoint), path),
            auth,
            String::new(),
        )
    } else if args.provider == "aliyun-oss" {
        let date = chrono::Utc::now()
            .format("%a, %d %b %Y %H:%M:%S GMT")
            .to_string();
        let endpoint = super::oss_normalize_endpoint(&args.endpoint, bucket);
        let query = super::oss_build_list_objects_v2_query(&args.prefix, 1000, "", &args.marker);
        let auth = super::oss_v1_authorization_list_bucket(
            &date,
            bucket,
            "",
            &args.access_key_secret,
            &args.access_key_id,
        )?;
        (format!("https://{bucket}.{endpoint}/?{query}"), auth, date)
    } else {
        return Err("当前云存档管理支持七牛云和阿里云，请在图床设置中选择。".into());
    };
    let mut request = super::http_clients::shared()
        .get(url)
        .header("Authorization", authorization)
        .timeout(std::time::Duration::from_secs(60));
    if !date.is_empty() {
        request = request.header("Date", date);
    }
    let response = request
        .send()
        .await
        .map_err(|_| "云端扫描连接失败，请稍后重试。".to_string())?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!(
            "云端扫描失败（{}），请检查当前密钥的列举权限和存储区域。",
            status.as_u16()
        ));
    }
    let body = response
        .text()
        .await
        .map_err(|_| "云端扫描响应读取失败。".to_string())?;
    let mut items = Vec::new();
    let marker;
    let complete;
    if qiniu {
        let value: Value =
            serde_json::from_str(&body).map_err(|_| "七牛云列表解析失败。".to_string())?;
        marker = value
            .get("marker")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        complete = marker.is_empty();
        if let Some(rows) = value.get("items").and_then(Value::as_array) {
            for item in rows {
                items.push(CloudFile {
                    key: item
                        .get("key")
                        .and_then(Value::as_str)
                        .ok_or("七牛云文件名称缺失。")?
                        .into(),
                    size: item
                        .get("fsize")
                        .and_then(Value::as_u64)
                        .ok_or("七牛云文件大小缺失。")?,
                    modified: item
                        .get("putTime")
                        .and_then(Value::as_u64)
                        .ok_or("七牛云上传时间缺失。")?
                        / 10_000,
                    etag: item
                        .get("hash")
                        .and_then(Value::as_str)
                        .ok_or("七牛云文件校验信息缺失。")?
                        .into(),
                });
            }
        }
    } else {
        let expression =
            regex::Regex::new(r"(?s)<Contents>(.*?)</Contents>").map_err(|e| e.to_string())?;
        for captures in expression.captures_iter(&body) {
            let content = &captures[1];
            items.push(CloudFile {
                key: xml_value(content, "Key"),
                size: xml_value(content, "Size")
                    .parse()
                    .map_err(|_| "云端文件大小解析失败。")?,
                modified: chrono::DateTime::parse_from_rfc3339(&xml_value(content, "LastModified"))
                    .map_err(|_| "云端修改时间解析失败。")?
                    .timestamp_millis() as u64,
                etag: xml_value(content, "ETag").trim_matches('"').into(),
            });
        }
        complete = xml_value(&body, "IsTruncated").trim() == "false";
        marker = if complete {
            String::new()
        } else {
            xml_value(&body, "NextMarker")
        };
    }
    if !complete && (marker.is_empty() || marker == args.marker) {
        return Err("云端分页未完整返回，已停止扫描；不会允许清理。".into());
    }
    if items.iter().any(|item| !item.key.starts_with(&args.prefix)) {
        return Err("云端列表范围不一致，已停止扫描。".into());
    }
    Ok(CloudPage {
        items,
        marker,
        complete,
    })
}

fn validate_cloud_delete(
    args: &CloudStorageArgs,
    file: &CloudFile,
    legacy_media_checked: bool,
    protected_prefixes: &[String],
) -> Result<(), String> {
    let prefix = args.prefix.trim().trim_matches('/');
    let in_scope = if prefix.is_empty() {
        ["images/", "videos/", "audio/", "thumbnails/"]
            .iter()
            .any(|folder| file.key.starts_with(folder))
    } else {
        file.key.starts_with(&format!("{prefix}/"))
    };
    let extension = file
        .key
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    let media = [
        "png", "jpg", "jpeg", "webp", "gif", "bmp", "avif", "tif", "tiff", "ico", "mp4", "webm",
        "mov", "m4v", "mkv", "mp3", "wav", "ogg", "m4a", "aac", "flac",
    ]
    .contains(&extension.as_str());
    let reviewed_legacy = args.provider == "qiniu" && legacy_media_checked && media;
    if !in_scope && !reviewed_legacy {
        return Err("文件不属于本次画布素材目录，已停止删除。".into());
    }
    if !media
        || file.key.starts_with('/')
        || file.key.contains('\\')
        || protected_prefixes.iter().any(|prefix| {
            !prefix.is_empty()
                && file
                    .key
                    .starts_with(&format!("{}/", prefix.trim_end_matches('/')))
        })
        || file.key.split('/').any(|part| {
            [
                "project management",
                "projects",
                "assets",
                "history",
                "chat",
                "conversations",
                "local-skill",
                "local",
                "",
                ".",
                "..",
            ]
            .contains(&part.to_ascii_lowercase().as_str())
        })
        || (!reviewed_legacy
            && !file
                .key
                .split('/')
                .any(|part| ["images", "videos", "audio", "thumbnails"].contains(&part)))
    {
        return Err("此文件属于项目、记录或未识别目录，已保留。".into());
    }
    if file.modified == 0
        || file.modified.saturating_add(3_600_000) > chrono::Utc::now().timestamp_millis() as u64
    {
        return Err("最近上传的文件暂不参与清理。".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn storage_delete_cloud(
    args: CloudStorageArgs,
    file: CloudFile,
    legacy_media_checked: Option<bool>,
    protected_prefixes: Option<Vec<String>>,
) -> Result<(), String> {
    // 旧目录媒体必须先经前端全量引用复查；原生侧继续保护项目目录并复核对象版本。
    validate_cloud_delete(
        &args,
        &file,
        legacy_media_checked.unwrap_or(false),
        &protected_prefixes.unwrap_or_default(),
    )?;
    let mut check_args = args.clone();
    check_args.prefix = file.key.clone();
    check_args.marker.clear();
    let page = storage_cloud_page(check_args).await?;
    let current = page
        .items
        .iter()
        .find(|item| item.key == file.key)
        .ok_or("云端文件已变化，请重新扫描。")?;
    if current.size != file.size || current.modified != file.modified || current.etag != file.etag {
        return Err("云端文件已更新，已停止删除，请重新扫描。".into());
    }
    if args.provider == "qiniu" {
        super::qiniu_delete_object(super::QiniuDeleteObjectArgs {
            region: args.endpoint,
            bucket: args.bucket,
            object_key: file.key,
            access_key_id: args.access_key_id,
            access_key_secret: args.access_key_secret,
        })
        .await
    } else {
        super::oss_delete_object(super::OssDeleteObjectArgs {
            endpoint: args.endpoint,
            bucket: args.bucket,
            object_key: file.key,
            access_key_id: args.access_key_id,
            access_key_secret: args.access_key_secret,
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(windows)]
    #[test]
    #[ignore = "Requires the Vite dev server and Windows WebView2"]
    fn native_storage_commands_cross_real_webview_permissions() {
        use std::{
            sync::{mpsc, Mutex},
            thread,
            time::Duration,
        };
        use tauri::{Listener, WebviewUrl, WebviewWindowBuilder};

        let root = std::env::temp_dir().join(format!("storage-ipc-{}", uuid::Uuid::new_v4()));
        let inventory_root = root.join("inventory");
        fs::create_dir_all(&inventory_root).unwrap();
        fs::write(inventory_root.join("sentinel.json"), b"{}").unwrap();
        let mut url =
            tauri::Url::parse("http://localhost:5173/tests/browser/storage-native-ipc.html")
                .unwrap();
        url.query_pairs_mut()
            .append_pair("path", inventory_root.to_str().unwrap());
        let (finished_tx, finished_rx) = mpsc::channel();
        thread::spawn(move || {
            if finished_rx.recv_timeout(Duration::from_secs(45)).is_err() {
                eprintln!("storage IPC test timed out before the WebView reported its result");
                std::process::exit(1);
            }
        });
        let mut context = tauri::generate_context!();
        context.config_mut().identifier = "com.qiaodoumayi.storage-ipc-test".into();
        let (result_tx, result_rx) = mpsc::channel();
        let app = tauri::Builder::default()
            .any_thread()
            .manage(crate::oss_index_db::OssIndexDbState(Mutex::new(None)))
            .invoke_handler(tauri::generate_handler![
                storage_scan_local,
                storage_delete_local,
                storage_cloud_page,
                storage_cloud_preview,
                storage_local_preview,
                storage_delete_cloud,
                crate::oss_index_db::oss_index_db_dedup_delete
            ])
            .setup(move |app| {
                let handle = app.handle().clone();
                app.listen("storage-ipc-result", move |event| {
                    let _ = result_tx.send(event.payload().to_string());
                    handle.exit(0);
                });
                WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                    .title("存储管理桌面权限测试")
                    .visible(false)
                    .data_directory(root.join("webview"))
                    .disable_drag_drop_handler()
                    .scroll_bar_style(tauri::webview::ScrollBarStyle::FluentOverlay)
                    .build()?;
                Ok(())
            })
            .build(context)
            .unwrap();
        app.run_return(|_, _| {});
        finished_tx.send(()).unwrap();
        let report: Value =
            serde_json::from_str(&result_rx.recv_timeout(Duration::from_secs(1)).unwrap()).unwrap();
        eprintln!("real WebView storage IPC: {report}");
        assert_eq!(report["ok"], true, "{report}");
        assert_eq!(report["checks"].as_array().unwrap().len(), 7);
        assert_eq!(
            fs::read(inventory_root.join("sentinel.json")).unwrap(),
            b"{}"
        );
        fs::remove_file(inventory_root.join("sentinel.json")).unwrap();
        fs::remove_dir(inventory_root).unwrap();
    }

    #[tokio::test]
    async fn cloud_delete_rejects_neighbor_prefixes_and_project_assets_before_network_access() {
        let args = CloudStorageArgs {
            provider: "qiniu".into(),
            endpoint: "z0".into(),
            bucket: "fixture".into(),
            access_key_id: "fixture".into(),
            access_key_secret: "fixture".into(),
            prefix: "canvas-materials".into(),
            marker: String::new(),
        };
        for key in [
            "canvas-materials-old/images/file.png",
            "canvas-materials/projects/p/assets/file.png",
        ] {
            let file = CloudFile {
                key: key.into(),
                size: 1,
                modified: 1,
                etag: "fixture".into(),
            };
            assert!(storage_delete_cloud(args.clone(), file, None, None)
                .await
                .is_err());
        }
    }

    #[test]
    fn legacy_cleanup_requires_review_and_preserves_projects_records_and_new_uploads() {
        let args = CloudStorageArgs {
            provider: "qiniu".into(),
            endpoint: "z0".into(),
            bucket: "fixture".into(),
            access_key_id: "fixture".into(),
            access_key_secret: "fixture".into(),
            prefix: "canvas-materials".into(),
            marker: String::new(),
        };
        let file = |key: &str| CloudFile {
            key: key.into(),
            size: 1,
            modified: 1,
            etag: "fixture".into(),
        };
        assert!(validate_cloud_delete(&args, &file("seedance/unused.png"), false, &[]).is_err());
        assert!(validate_cloud_delete(&args, &file("seedance/unused.png"), true, &[]).is_ok());
        assert!(validate_cloud_delete(
            &args,
            &file("custom-projects/p/cover.png"),
            true,
            &["custom-projects/".into()]
        )
        .is_err());
        assert!(validate_cloud_delete(
            &args,
            &file("custom-projects-old/cover.png"),
            true,
            &["custom-projects/".into()]
        )
        .is_ok());
        for key in [
            "projects/p/cover.png",
            "PROJECTS/p/cover.PNG",
            "seedance/assets/original.png",
            "seedance/../used.png",
            "seedance/record.json",
            "seedance/unknown.bin",
            "seedance/history/reference.png",
            "local/original.png",
        ] {
            assert!(
                validate_cloud_delete(&args, &file(key), true, &[]).is_err(),
                "{key}"
            );
        }
        let mut recent = file("seedance/recent.png");
        recent.modified = chrono::Utc::now().timestamp_millis() as u64;
        assert!(validate_cloud_delete(&args, &recent, true, &[]).is_err());
        let mut aliyun = args.clone();
        aliyun.provider = "aliyun-oss".into();
        assert!(validate_cloud_delete(&aliyun, &file("seedance/unused.png"), true, &[]).is_err());
    }

    #[test]
    fn preview_is_small_and_preserves_transparency() {
        use base64::Engine;
        let source = image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(
            1024,
            512,
            image::Rgba([80, 110, 140, 80]),
        ));
        let mut bytes = std::io::Cursor::new(Vec::new());
        source
            .write_to(&mut bytes, image::ImageFormat::Png)
            .unwrap();
        let preview = encode_storage_preview(bytes.into_inner()).unwrap();
        let output = base64::engine::general_purpose::STANDARD
            .decode(preview.strip_prefix("data:image/png;base64,").unwrap())
            .unwrap();
        let image = image::load_from_memory(&output).unwrap();
        assert_eq!((image.width(), image.height()), (512, 256));
        assert_eq!(image.to_rgba8().get_pixel(0, 0)[3], 80);
        assert!(encode_storage_preview(b"broken image".to_vec()).is_err());
    }

    #[test]
    fn existing_small_previews_preserve_their_encoded_bytes() {
        use base64::Engine;
        let source = image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(
            512, 320, image::Rgba([80, 110, 140, 80]),
        ));
        for (format, mime) in [
            (image::ImageFormat::Png, "image/png"),
            (image::ImageFormat::WebP, "image/webp"),
        ] {
            let mut bytes = std::io::Cursor::new(Vec::new());
            source.write_to(&mut bytes, format).unwrap();
            let bytes = bytes.into_inner();
            let started = std::time::Instant::now();
            let preview = encode_storage_preview(bytes.clone()).unwrap();
            eprintln!("small {mime} preview: {:?}", started.elapsed());
            let decoded = base64::engine::general_purpose::STANDARD
                .decode(preview.strip_prefix(&format!("data:{mime};base64,")).unwrap()).unwrap();
            assert_eq!(decoded, bytes);
        }
    }

    #[test]
    fn qiniu_poster_signs_processing_parameters_and_preserves_original_key() {
        let url = qiniu_storage_poster_url("cdn.test", "videos/图.mp4", "fixture-ak", "fixture-sk")
            .unwrap();
        let (unsigned, token) = url.split_once("&token=").unwrap();
        assert!(unsigned.contains("?vframe/jpg/offset/0.5/w/512&e="));
        assert!(unsigned.contains("videos/%E5%9B%BE.mp4"));
        let signature = crate::qiniu_hmac_sha1_sign_bytes("fixture-sk", unsigned).unwrap();
        assert_eq!(
            token,
            format!(
                "fixture-ak:{}",
                crate::qiniu_urlsafe_base64_encode(&signature)
            )
        );
        assert!(!url.contains("fixture-sk"));
    }

    #[tokio::test]
    async fn original_urls_preserve_files_without_thumbnail_processing_or_network_reads() {
        for provider in ["qiniu", "aliyun-oss"] {
            let args = CloudStorageArgs {
                provider: provider.into(), endpoint: if provider == "qiniu" { "z0" } else { "oss-cn-hangzhou.aliyuncs.com" }.into(),
                bucket: "fixture".into(), access_key_id: "fixture-ak".into(), access_key_secret: "fixture-sk".into(),
                prefix: String::new(), marker: String::new(),
            };
            for key in ["images/原 图.png", "videos/clip.mp4", "projects/payload.json"] {
                let source = storage_cloud_preview(args.clone(), key.into(), Some("https://cdn.test".into()), Some(true), Some(true)).await.unwrap();
                let url = tauri::Url::parse(&source).unwrap();
                assert!(url.path().ends_with(&key.split('/').map(urlencoding::encode).collect::<Vec<_>>().join("/")));
                assert!(!source.contains("vframe"));
                assert!(!source.contains("fixture-sk"));
                assert!(url.query().is_some());
            }
            assert!(storage_cloud_preview(args, "../outside.png".into(), Some("https://cdn.test".into()), None, Some(true)).await.is_err());
        }
    }

    #[tokio::test]
    async fn local_preview_rejects_paths_outside_the_scanned_root() {
        let root = std::env::temp_dir().join(format!("storage-preview-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        assert!(storage_local_preview(
            root.to_string_lossy().into_owned(),
            StorageFile {
                path: "../outside.png".into(),
                size: 1,
                modified: 1
            }
        )
        .await
        .is_err());
        fs::remove_dir(root).unwrap();
    }

    #[test]
    fn reads_references_from_live_sqlite_wal_without_changing_records() {
        let root = std::env::temp_dir().join(format!("storage-safety-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        let db = root.join("history.sqlite");
        let connection = Connection::open(&db).unwrap();
        connection.execute_batch("PRAGMA journal_mode=WAL; CREATE TABLE history_items(payload TEXT); INSERT INTO history_items VALUES('{\"url\":\"https://cdn.test/images/used.png\"}');").unwrap();
        let scan = inventory(&root).unwrap();
        assert!(scan.complete);
        assert!(scan.references.contains("used.png"));
        assert_eq!(
            connection
                .query_row("SELECT COUNT(*) FROM history_items", [], |row| row
                    .get::<_, i64>(0))
                .unwrap(),
            1
        );
        drop(connection);
        fs::remove_file(db).unwrap();
        fs::remove_dir(root).unwrap();
    }

    #[test]
    fn reference_only_scan_reads_records_inside_media_folders_without_collecting_media_files() {
        let root = std::env::temp_dir().join(format!("storage-reference-speed-{}", uuid::Uuid::new_v4()));
        let images = root.join("images");
        fs::create_dir_all(&images).unwrap();
        for index in 0..500 { fs::write(images.join(format!("{index}.png")), b"fixture").unwrap(); }
        fs::write(images.join("project.json"), br#"{"url":"https://cdn.test/images/used.png"}"#).unwrap();
        let full = inventory(&root).unwrap();
        let fast = inventory_with_mode(&root, true).unwrap();
        assert!(fast.complete);
        assert!(fast.files.is_empty());
        assert_eq!(fast.references, full.references);
        assert!(fast.references.contains("used.png"));
        fs::write(images.join("broken.json"), b"broken").unwrap();
        assert!(!inventory_with_mode(&root, true).unwrap().complete);
        for entry in fs::read_dir(&images).unwrap() { fs::remove_file(entry.unwrap().path()).unwrap(); }
        fs::remove_dir(images).unwrap(); fs::remove_dir(root).unwrap();
    }

    #[test]
    #[ignore = "Read-only scan timing for an explicitly selected cache root"]
    fn measure_reference_scan() {
        let root = std::env::var("STORAGE_SCAN_BENCH_ROOT").expect("explicit cache root required");
        let started = std::time::Instant::now();
        let scan = inventory_with_mode(Path::new(&root), true).unwrap();
        eprintln!("read-only reference scan: elapsed={:?}, references={}, complete={}, warnings={}", started.elapsed(), scan.references.len(), scan.complete, scan.warnings.len());
    }
    #[test]
    fn references_include_nested_records_and_encoded_urls_without_credentials() {
        let mut refs = HashSet::new();
        collect_references(
            &serde_json::json!({"record":"{\"url\":\"https://cdn.test/images/%E5%9B%BE.png?token=private\"}", "secret":"private", "content":"![a](https://cdn.test/images/used.webp)"}),
            &mut refs,
        );
        assert!(refs.contains("图.png"));
        assert!(refs.contains("used"));
        assert!(!refs.iter().any(|s| s.contains("private")));
    }

    #[test]
    fn inactive_project_names_do_not_exclude_their_media_references() {
        let root = std::env::temp_dir().join(format!("storage-safety-{}", uuid::Uuid::new_v4()));
        let project = root.join("projects/upload_dedup-story");
        fs::create_dir_all(&project).unwrap();
        fs::write(
            project.join("payload.json"),
            br#"{"content":"https://cdn.test/seedance/used.png"}"#,
        )
        .unwrap();
        let scan = inventory(&root).unwrap();
        assert!(scan.complete);
        assert!(scan.references.contains("used.png"));
        fs::remove_file(project.join("payload.json")).unwrap();
        fs::remove_dir(project).unwrap();
        fs::remove_dir(root.join("projects")).unwrap();
        fs::remove_dir(root).unwrap();
    }

    #[test]
    fn missing_indexed_local_projects_block_reference_clearance() {
        let root = std::env::temp_dir().join(format!("storage-safety-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        fs::write(
            root.join("projects-index.json"),
            br#"{"projects":[{"id":"missing-project"}]}"#,
        )
        .unwrap();
        assert!(!inventory(&root).unwrap().complete);
        fs::remove_file(root.join("projects-index.json")).unwrap();
        fs::remove_dir(root).unwrap();
    }
    #[test]
    fn rejects_parent_paths_and_preserves_project_files() {
        let root = std::env::temp_dir().join(format!("storage-safety-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(root.join("project management")).unwrap();
        fs::write(root.join("project management/payload.json"), b"{}").unwrap();
        assert!(checked_file(&root, "../outside.png").is_err());
        let scan = inventory(&root).unwrap();
        let selected = scan.files[0].clone();
        assert!(delete_files(
            &root,
            vec![DeleteLocalFile {
                file: selected,
                aliases: vec![]
            }],
            vec![]
        )
        .is_err());
        assert!(root.join("project management/payload.json").exists());
        fs::remove_file(root.join("project management/payload.json")).unwrap();
        fs::remove_dir(root.join("project management")).unwrap();
        fs::remove_dir(root).unwrap();
    }

    #[test]
    fn rechecks_references_file_versions_and_incomplete_records_before_deleting() {
        let root = std::env::temp_dir().join(format!("storage-safety-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(root.join("images")).unwrap();
        let image = root.join("images/old.png");
        fs::write(&image, b"original").unwrap();
        fs::OpenOptions::new()
            .write(true)
            .open(&image)
            .unwrap()
            .set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(7200))
            .unwrap();
        let initial = inventory(&root)
            .unwrap()
            .files
            .into_iter()
            .find(|file| file.path == "images/old.png")
            .unwrap();
        let selected = || {
            vec![DeleteLocalFile {
                file: initial.clone(),
                aliases: vec!["asset_used".into()],
            }]
        };
        fs::write(
            root.join("project.json"),
            br#"{"url":"local-asset://asset_used"}"#,
        )
        .unwrap();
        assert!(delete_files(&root, selected(), vec![]).is_err());
        assert!(image.exists());
        fs::write(root.join("project.json"), b"broken record").unwrap();
        assert!(!inventory(&root).unwrap().complete);
        assert!(delete_files(&root, selected(), vec![]).is_err());
        fs::write(root.join("project.json"), b"{}").unwrap();
        let mut changed = initial.clone();
        changed.size += 1;
        assert!(delete_files(
            &root,
            vec![DeleteLocalFile {
                file: changed,
                aliases: vec![]
            }],
            vec![]
        )
        .is_err());
        assert!(image.exists());
        assert_eq!(
            delete_files(&root, selected(), vec![]).unwrap(),
            vec!["images/old.png"]
        );
        fs::remove_file(root.join("project.json")).unwrap();
        fs::remove_dir(root.join("images")).unwrap();
        fs::remove_dir(root).unwrap();
    }
}

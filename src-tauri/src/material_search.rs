//! Optional local visual search. Own index and process; never writes history or OSS assets.
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::{HashMap, HashSet}, io::Cursor, path::{Path, PathBuf}, process::Stdio, sync::Arc, time::{Duration, Instant}};
use tauri::{Manager, State};
use tokio::{io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines}, process::{Child, ChildStdin, ChildStdout, Command}, sync::Mutex};

const DIM: usize = 768;
const MODEL: &str = "embeddinggemma2-bfcd2987-vectors1-search-result-280";
const MAX_BYTES: usize = 8 * 1024 * 1024;
pub mod install;

#[derive(Default)]
pub struct MaterialSearchState(Arc<Mutex<Option<Worker>>>);
struct Worker {
    root: PathBuf,
    child: Child,
    input: ChildStdin,
    output: Lines<BufReader<ChildStdout>>,
    last_used: Instant,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Entry { pub id: String, pub fingerprint: String }
#[derive(Serialize)]
pub struct Status { ready: bool, root: String, entries: Vec<Entry> }
#[derive(Serialize)]
pub struct Hit { id: String, score: f32 }

fn directory(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let path = app.path().app_data_dir().map_err(|e| e.to_string())?.join("material-search");
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    Ok(path)
}
fn model_root() -> Result<PathBuf, String> {
    crate::local_asset_download::active_cache_root()
        .map(|root| root.join("local-models/material-search"))
        .ok_or_else(|| "请先在设置中选择本地缓存目录".to_string())
}
fn executable(root: &Path) -> PathBuf { root.join("runtime/helper/digup.exe") }
fn valid(root: &Path) -> bool {
    executable(root).is_file()
        && root.join("runtime/helper/llama.dll").is_file()
        && install::models_present(root)
}
fn scope(mode: &str) -> Result<String, String> {
    if mode != "oss" && mode != "local" { return Err("未知素材模式".into()); }
    let root = crate::local_asset_download::active_cache_root().unwrap_or_default();
    Ok(format!("{}|{}|{}", root.to_string_lossy(), mode, MODEL))
}
fn database(app: &tauri::AppHandle) -> Result<Connection, String> {
    let db = Connection::open(directory(app)?.join("index.sqlite")).map_err(|e| e.to_string())?;
    db.busy_timeout(Duration::from_secs(5)).map_err(|e| e.to_string())?;
    db.execute_batch("PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS embeddings(scope TEXT NOT NULL, id TEXT NOT NULL, fingerprint TEXT NOT NULL, vector BLOB NOT NULL, PRIMARY KEY(scope,id));").map_err(|e| e.to_string())?;
    Ok(db)
}

#[tauri::command]
pub fn material_search_status(app: tauri::AppHandle, mode: String) -> Result<Status, String> {
    let root = model_root()?;
    let db = database(&app)?;
    let mut statement = db.prepare("SELECT id,fingerprint FROM embeddings WHERE scope=?").map_err(|e| e.to_string())?;
    let entries = statement.query_map([scope(&mode)?], |r| Ok(Entry { id:r.get(0)?, fingerprint:r.get(1)? }))
        .map_err(|e| e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e| e.to_string())?;
    Ok(Status { ready: valid(&root), root:root.to_string_lossy().into_owned(), entries })
}

impl Worker {
    async fn read(&mut self) -> Result<Value, String> {
        let line = tokio::time::timeout(Duration::from_secs(90), self.output.next_line()).await
            .map_err(|_| "画面搜索模型响应超时".to_string())?.map_err(|e| e.to_string())?
            .ok_or_else(|| "画面搜索模型已退出，请重试".to_string())?;
        let result: Value = serde_json::from_str(&line).map_err(|e| e.to_string())?;
        if result.get("ok") == Some(&Value::Bool(false)) || result.get("ready") == Some(&Value::Bool(false)) {
            return Err(result["error"].as_str().unwrap_or("模型运行失败").into());
        }
        Ok(result)
    }
    async fn start(app: &tauri::AppHandle) -> Result<Self, String> {
        let root = model_root()?;
        Self::start_at(&root, &directory(app)?.join("worker.log")).await
    }
    async fn start_at(root: &Path, log: &Path) -> Result<Self, String> {
        if !valid(&root) { return Err("画面搜索模型尚未准备完成，请重试下载".into()); }
        let mut cmd = Command::new(executable(&root));
        cmd.arg("worker").env("DIGUP_MODELS", root.join("models"))
            .stdin(Stdio::piped()).stdout(Stdio::piped())
            .stderr(Stdio::from(std::fs::File::create(log).map_err(|e| e.to_string())?))
            .kill_on_drop(true);
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        let mut child = cmd.spawn().map_err(|e| format!("无法启动画面搜索模型：{e}"))?;
        let mut worker = Self {root: root.to_path_buf(), input:child.stdin.take().unwrap(), output:BufReader::new(child.stdout.take().unwrap()).lines(), child, last_used: Instant::now()};
        let info = worker.read().await?;
        if info["info"]["dim"].as_u64() != Some(DIM as u64)
            || info["info"]["revision"].as_str() != Some("bfcd298762cc34d0357ece5ebdd31791a3a374d8")
            || info["info"]["runtime"].as_str() != Some("llama.cpp-vectors1") {
            return Err("模型版本不匹配，请使用已验证的 DigUp 0.7.0-beta.1 模型包".into());
        }
        Ok(worker)
    }
    async fn embed(&mut self, op: &str, input: &str) -> Result<Vec<f32>, String> {
        let mut request = serde_json::to_vec(&json!({"op":op,"inputs":[input],"budget":280})).unwrap();
        request.push(b'\n');
        self.input.write_all(&request).await.map_err(|e| e.to_string())?;
        self.input.flush().await.map_err(|e| e.to_string())?;
        let response = self.read().await?;
        if let Some(error) = response["errors"][0].as_str() { return Err(error.into()); }
        let raw = STANDARD.decode(response["vectors"].as_str().unwrap_or("")).map_err(|e| e.to_string())?;
        normalize(&raw)
    }
}
fn normalize(raw: &[u8]) -> Result<Vec<f32>, String> {
    if raw.len() != DIM * 4 { return Err("模型向量维度不正确".into()); }
    let mut v: Vec<f32> = raw.chunks_exact(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect();
    let norm = v.iter().map(|x| x*x).sum::<f32>().sqrt();
    if !norm.is_finite() || norm <= 0.0 { return Err("模型返回了无效向量".into()); }
    for x in &mut v { *x /= norm; }
    Ok(v)
}
async fn embed(app: &tauri::AppHandle, state: &MaterialSearchState, op: &str, input: &str) -> Result<Vec<f32>, String> {
    let mut slot = state.0.lock().await;
    if slot.as_ref().is_some_and(|worker| Some(&worker.root) != model_root().ok().as_ref()) {
        if let Some(mut worker) = slot.take() { let _ = worker.child.kill().await; }
    }
    if slot.is_none() {
        *slot = Some(Worker::start(app).await?);
        let shared = state.0.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(30)).await;
                let mut slot = shared.lock().await;
                if slot.is_none() { break; }
                if slot.as_ref().unwrap().last_used.elapsed() >= Duration::from_secs(60) {
                    if let Some(mut worker) = slot.take() { let _ = worker.child.kill().await; }
                    break;
                }
            }
        });
    }
    let result = slot.as_mut().unwrap().embed(op,input).await;
    if let Some(worker) = slot.as_mut() { worker.last_used = Instant::now(); }
    if result.is_err() { *slot = None; }
    result
}

fn thumbnail_url(source: &str) -> bool {
    reqwest::Url::parse(source).is_ok_and(|url| {
        url.scheme() == "https" && url.username().is_empty() && url.password().is_none()
            && (url.path().contains("/thumbnails/")
                || url.query().is_some_and(|q| q.contains("image/resize") || q.contains("video/snapshot") || q.contains("imageView2") || q.contains("vframe/")))
    })
}
async fn thumbnail(source: &str) -> Result<Vec<u8>, String> {
    let bytes = if source.starts_with("data:image/") {
        if source.len() > MAX_BYTES * 2 { return Err("缩略图超过大小限制".into()); }
        STANDARD.decode(source.split_once(",").ok_or("无效缩略图")?.1).map_err(|e| e.to_string())?
    } else {
        if !thumbnail_url(source) { return Err("缺少可索引的小图；不会自动下载原图或视频".into()); }
        let client = reqwest::Client::builder().timeout(Duration::from_secs(30)).build().map_err(|e| e.to_string())?;
        let mut response = client.get(source).send().await.map_err(|_| "缩略图下载失败".to_string())?
            .error_for_status().map_err(|_| "缩略图暂不可用".to_string())?;
        if response.content_length().unwrap_or(0) > MAX_BYTES as u64 { return Err("缩略图超过大小限制".into()); }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| "缩略图读取失败".to_string())? {
            if bytes.len() + chunk.len() > MAX_BYTES { return Err("缩略图超过大小限制".into()); }
            bytes.extend_from_slice(&chunk);
        }
        bytes
    };
    if bytes.len() > MAX_BYTES { return Err("缩略图超过大小限制".into()); }
    tokio::task::spawn_blocking(move || {
        let mut reader = image::ImageReader::new(Cursor::new(bytes)).with_guessed_format().map_err(|e| e.to_string())?;
        let mut limits = image::Limits::default();
        limits.max_alloc = Some(128 * 1024 * 1024);
        reader.limits(limits);
        let img = reader.decode().map_err(|_| "无法解码缩略图".to_string())?.thumbnail(512,512).to_rgb8();
        let mut jpeg = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg,95).encode_image(&img).map_err(|e| e.to_string())?;
        Ok(jpeg)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn material_search_index(app: tauri::AppHandle, state: State<'_, MaterialSearchState>, mode: String, entry: Entry, source: String) -> Result<(), String> {
    let namespace = scope(&mode)?;
    let bytes = thumbnail(&source).await?;
    // A separate I/O lock protects the single temporary file across concurrent callers.
    static IO: Mutex<()> = Mutex::const_new(());
    let _guard = IO.lock().await;
    let path = directory(&app)?.join("index-input.jpg");
    tokio::fs::write(&path, bytes).await.map_err(|e| e.to_string())?;
    let result = embed(&app,&state,"image",&path.to_string_lossy()).await;
    let _ = tokio::fs::remove_file(path).await;
    let vector = result?;
    let bytes: Vec<u8> = vector.iter().flat_map(|x| x.to_le_bytes()).collect();
    database(&app)?.execute("INSERT INTO embeddings(scope,id,fingerprint,vector) VALUES(?,?,?,?) ON CONFLICT(scope,id) DO UPDATE SET fingerprint=excluded.fingerprint,vector=excluded.vector",
        params![namespace,entry.id,entry.fingerprint,bytes]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn material_search_prune(app: tauri::AppHandle, mode: String, entries: Vec<Entry>) -> Result<(), String> {
    let namespace = scope(&mode)?;
    let live: HashMap<_,_> = entries.into_iter().map(|x| (x.id,x.fingerprint)).collect();
    let mut db = database(&app)?;
    let tx = db.transaction().map_err(|e| e.to_string())?;
    let existing: Vec<(String,String)> = {
        let mut s = tx.prepare("SELECT id,fingerprint FROM embeddings WHERE scope=?").map_err(|e| e.to_string())?;
        let rows = s.query_map([&namespace],|r| Ok((r.get(0)?,r.get(1)?))).map_err(|e| e.to_string())?;
        rows.collect::<Result<_,_>>().map_err(|e| e.to_string())?
    };
    for (id,fingerprint) in existing {
        if live.get(&id) != Some(&fingerprint) {
            tx.execute("DELETE FROM embeddings WHERE scope=? AND id=?",params![namespace,id]).map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn material_search_query(app: tauri::AppHandle, state: State<'_, MaterialSearchState>, mode: String, query: String, entries: Vec<Entry>) -> Result<Vec<Hit>, String> {
    if query.trim().is_empty() { return Ok(vec![]); }
    if query.chars().count() > 500 { return Err("画面描述请控制在 500 字以内".into()); }
    let namespace = scope(&mode)?;
    let allowed: HashSet<_> = entries.into_iter().map(|x| (x.id,x.fingerprint)).collect();
    let q = embed(&app,&state,"text",&format!("task: search result | query: {}",query.trim())).await?;
    let db = database(&app)?;
    let mut s = db.prepare("SELECT id,fingerprint,vector FROM embeddings WHERE scope=?").map_err(|e| e.to_string())?;
    let rows = s.query_map([namespace],|r| Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,Vec<u8>>(2)?))).map_err(|e| e.to_string())?;
    let mut hits = Vec::new();
    for row in rows {
        let (id,fingerprint,bytes) = row.map_err(|e| e.to_string())?;
        if !allowed.contains(&(id.clone(),fingerprint)) { continue; }
        if let Ok(v) = normalize(&bytes) {
            hits.push(Hit { id, score:q.iter().zip(v).map(|(a,b)| a*b).sum() });
        }
    }
    hits.sort_by(|a,b| b.score.total_cmp(&a.score));
    Ok(hits)
}

#[tauri::command]
pub async fn material_search_release(state: State<'_, MaterialSearchState>) -> Result<(), String> {
    if let Some(mut worker) = state.0.lock().await.take() { let _ = worker.child.kill().await; }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn originals_and_video_are_not_downloaded() {
        assert!(!thumbnail_url("https://example.com/images/original.png"));
        assert!(!thumbnail_url("https://example.com/videos/original.mp4"));
        assert!(!thumbnail_url("file:///thumbnails/a.jpg"));
        assert!(thumbnail_url("https://example.com/thumbnails/cover.webp"));
        assert!(thumbnail_url("https://example.com/image.png?x-oss-process=image/resize,l_512"));
    }
    #[test]
    fn invalid_vectors_cannot_poison_ranking() {
        assert!(normalize(&[0;DIM*4]).is_err());
        assert!(normalize(&[0;3]).is_err());
        let bytes: Vec<u8> = [f32::NAN;DIM].iter().flat_map(|x| x.to_le_bytes()).collect();
        assert!(normalize(&bytes).is_err());
    }
    #[tokio::test]
    #[ignore = "requires the locally downloaded model and user-approved evaluation thumbnails"]
    async fn real_worker_chinese_cover_query() {
        let root = PathBuf::from(std::env::var("MATERIAL_SEARCH_TEST_PACKAGE").unwrap());
        let samples = PathBuf::from(std::env::var("MATERIAL_SEARCH_TEST_SAMPLES").unwrap());
        let mut worker = Worker::start_at(&root, &std::env::temp_dir().join("atelier-material-search-test.log")).await.unwrap();
        let mut vectors = Vec::new();
        for number in [15,33,39] {
            let path = samples.join(format!("{number:02}.jpg"));
            vectors.push(worker.embed("image", &path.to_string_lossy()).await.unwrap());
        }
        let query = worker.embed("text", "task: search result | query: 蓝色飞龙在天空展开黑色翅膀").await.unwrap();
        let scores: Vec<f32> = vectors.iter().map(|v| v.iter().zip(&query).map(|(a,b)| a*b).sum()).collect();
        assert!(scores[1] > scores[0] && scores[1] > scores[2], "{scores:?}");
        worker.child.kill().await.unwrap();
    }
}

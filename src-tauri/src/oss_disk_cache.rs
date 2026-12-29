//! 桌面端 OSS 本地磁盘 LRU 二级缓存（.oss-l2-cache/）
//!
//! - 与用户工程素材目录（images/videos）严格隔离，受定额（默认 1GB）LRU 自动淘汰控制；
//! - 按规范化 objectKey（剥离临时预签名参数，保留缩略图 LOD 参数）做 SHA-256 哈希寻址；
//! - 进程内维护轻量目录索引（stem -> ext / size / last_access_seq）：
//!   * lookup / lookup_batch 为 O(1) 纯内存查表，消除 Windows 写模式 touch mtime 与 9 次扩展名 stat；
//!   * 仅在 total_bytes > max_bytes 时触发防重入后台 LRU 淘汰，不再每 24 次写全目录扫描；
//! - fetch_to_disk 复用共享连接池 crate::http_clients::shared()，按 key 做 in-flight 去重，
//!   并使用 resp.chunk().await 流式写入临时文件后再原子发布，不将大文件整块驻留内存。

use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime};
use tokio::sync::Notify;

const L2_DIR_NAME: &str = ".oss-l2-cache";
const DEFAULT_MAX_BYTES: u64 = 1024 * 1024 * 1024; // 1 GB
const MAX_ENTRY_BYTES: u64 = 64 * 1024 * 1024; // 64 MB
const EVICT_TARGET_RATIO: f64 = 0.82;

#[derive(Clone, Debug)]
struct EntryMeta {
    ext: String,
    size: u64,
    last_access_seq: u64,
}

#[derive(Default)]
struct DirIndex {
    entries: HashMap<String, EntryMeta>,
    total_bytes: u64,
    seq: u64,
    evicting: bool,
}

static DIR_INDEXES: OnceLock<Mutex<HashMap<PathBuf, DirIndex>>> = OnceLock::new();
static INFLIGHT_FETCHES: OnceLock<Mutex<HashMap<PathBuf, Arc<Notify>>>> = OnceLock::new();

fn dir_indexes() -> &'static Mutex<HashMap<PathBuf, DirIndex>> {
    DIR_INDEXES.get_or_init(|| Mutex::new(HashMap::new()))
}

fn inflight_fetches() -> &'static Mutex<HashMap<PathBuf, Arc<Notify>>> {
    INFLIGHT_FETCHES.get_or_init(|| Mutex::new(HashMap::new()))
}

fn l2_dir_for(cache_root: &str) -> Result<PathBuf, String> {
    let trimmed = cache_root.trim();
    if trimmed.is_empty() {
        return Err("缓存根目录为空".into());
    }
    Ok(PathBuf::from(trimmed).join(L2_DIR_NAME))
}

fn hash_cache_key(cache_key: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(cache_key.as_bytes());
    let digest = hasher.finalize();
    // 取 24 hex chars (96 bit) 足够避免碰撞且保持短文件名
    hex::encode(&digest[..12])
}

fn sanitize_ext(ext: &str) -> String {
    let cleaned: String = ext
        .trim()
        .trim_start_matches('.')
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect::<String>()
        .to_ascii_lowercase();
    if cleaned.is_empty() {
        "bin".to_string()
    } else {
        cleaned
    }
}

fn entry_path(dir: &Path, stem: &str, ext: &str) -> PathBuf {
    dir.join(format!("{stem}.{ext}"))
}

fn scan_dir_to_index(dir: &Path) -> DirIndex {
    let mut idx = DirIndex::default();
    let Ok(read_dir) = fs::read_dir(dir) else {
        return idx;
    };
    let mut scanned: Vec<(String, String, u64, SystemTime)> = Vec::new();
    for item in read_dir.flatten() {
        let path = item.path();
        if !path.is_file() {
            continue;
        }
        let ext = match path.extension().and_then(|s| s.to_str()) {
            Some(e) if !e.eq_ignore_ascii_case("tmp") => sanitize_ext(e),
            _ => continue,
        };
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        if stem.is_empty() {
            continue;
        }
        if let Ok(meta) = item.metadata() {
            let len = meta.len();
            if len == 0 {
                continue;
            }
            let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            scanned.push((stem.to_string(), ext, len, modified));
        }
    }
    // 按 mtime 升序赋 seq，跨重启保留近似 LRU 顺序
    scanned.sort_by_key(|(_, _, _, mtime)| *mtime);
    for (stem, ext, size, _) in scanned {
        idx.seq = idx.seq.wrapping_add(1);
        let seq = idx.seq;
        if let Some(prev) = idx.entries.insert(
            stem,
            EntryMeta {
                ext,
                size,
                last_access_seq: seq,
            },
        ) {
            idx.total_bytes = idx.total_bytes.saturating_sub(prev.size);
        }
        idx.total_bytes = idx.total_bytes.saturating_add(size);
    }
    idx
}

async fn ensure_dir_loaded(dir: &Path) -> Result<(), String> {
    {
        let guard = dir_indexes()
            .lock()
            .map_err(|_| "L2 索引锁异常".to_string())?;
        if guard.contains_key(dir) {
            return Ok(());
        }
    }
    let dir_clone = dir.to_path_buf();
    let loaded = tauri::async_runtime::spawn_blocking(move || scan_dir_to_index(&dir_clone))
        .await
        .map_err(|e| format!("加载 L2 缓存索引失败: {e}"))?;
    let mut guard = dir_indexes()
        .lock()
        .map_err(|_| "L2 索引锁异常".to_string())?;
    // 并发首个加载竞争：保留先插入的索引（它可能已记录了更新的写入）
    guard.entry(dir.to_path_buf()).or_insert(loaded);
    Ok(())
}

fn lookup_in_loaded_index(dir: &Path, stem: &str) -> Option<PathBuf> {
    let mut guard = dir_indexes().lock().ok()?;
    let idx = guard.get_mut(dir)?;
    let next_seq = idx.seq.wrapping_add(1);
    let meta = idx.entries.get_mut(stem)?;
    idx.seq = next_seq;
    meta.last_access_seq = next_seq;
    Some(entry_path(dir, stem, &meta.ext))
}

fn lookup_batch_in_loaded_index(dir: &Path, stems: &[String]) -> Vec<Option<PathBuf>> {
    let Ok(mut guard) = dir_indexes().lock() else {
        return vec![None; stems.len()];
    };
    let Some(idx) = guard.get_mut(dir) else {
        return vec![None; stems.len()];
    };
    let mut out = Vec::with_capacity(stems.len());
    for stem in stems {
        if let Some(meta) = idx.entries.get_mut(stem) {
            idx.seq = idx.seq.wrapping_add(1);
            meta.last_access_seq = idx.seq;
            out.push(Some(entry_path(dir, stem, &meta.ext)));
        } else {
            out.push(None);
        }
    }
    out
}

fn invalidate_in_index(dir: &Path, stem: &str) -> Option<PathBuf> {
    let mut guard = dir_indexes().lock().ok()?;
    let idx = guard.get_mut(dir)?;
    let removed = idx.entries.remove(stem)?;
    idx.total_bytes = idx.total_bytes.saturating_sub(removed.size);
    Some(entry_path(dir, stem, &removed.ext))
}

/// 更新内存索引，并在超预算时原子挑选待删除条目（防重入单次后台淘汰）。
fn record_put_and_collect_evictions(
    dir: &Path,
    stem: String,
    ext: String,
    size: u64,
    max_bytes: u64,
) -> Vec<(String, PathBuf, u64)> {
    let Ok(mut guard) = dir_indexes().lock() else {
        return Vec::new();
    };
    let idx = guard.entry(dir.to_path_buf()).or_default();
    idx.seq = idx.seq.wrapping_add(1);
    let seq = idx.seq;
    if let Some(prev) = idx.entries.insert(
        stem.clone(),
        EntryMeta {
            ext: ext.clone(),
            size,
            last_access_seq: seq,
        },
    ) {
        idx.total_bytes = idx.total_bytes.saturating_sub(prev.size);
    }
    idx.total_bytes = idx.total_bytes.saturating_add(size);

    if idx.total_bytes <= max_bytes || idx.evicting {
        return Vec::new();
    }
    idx.evicting = true;
    let target_bytes = (max_bytes as f64 * EVICT_TARGET_RATIO) as u64;
    let mut candidates: Vec<(u64, String, String, u64)> = idx
        .entries
        .iter()
        .filter(|(k, _)| *k != &stem)
        .map(|(k, v)| (v.last_access_seq, k.clone(), v.ext.clone(), v.size))
        .collect();
    candidates.sort_by_key(|(last_seq, _, _, _)| *last_seq);

    let mut projected = idx.total_bytes;
    let mut victims = Vec::new();
    for (_, victim_stem, victim_ext, victim_size) in candidates {
        if projected <= target_bytes {
            break;
        }
        projected = projected.saturating_sub(victim_size);
        victims.push((victim_stem.clone(), entry_path(dir, &victim_stem, &victim_ext), victim_size));
    }
    // 先从索引移除选中项，避免并发淘汰或 lookup 命中正在删除的文件
    for (victim_stem, _, victim_size) in &victims {
        if idx.entries.remove(victim_stem).is_some() {
            idx.total_bytes = idx.total_bytes.saturating_sub(*victim_size);
        }
    }
    if victims.is_empty() {
        idx.evicting = false;
    }
    victims
}

fn finish_eviction(dir: &Path, victims: Vec<(String, PathBuf, u64)>) {
    if victims.is_empty() {
        return;
    }
    let dir_clone = dir.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        for (_, path, _) in victims {
            let _ = fs::remove_file(&path);
        }
        if let Ok(mut guard) = dir_indexes().lock() {
            if let Some(idx) = guard.get_mut(&dir_clone) {
                idx.evicting = false;
            }
        }
    });
}

fn publish_temp_file(temp: &Path, target: &Path) -> Result<(), String> {
    if let Err(first) = fs::rename(temp, target) {
        let _ = fs::remove_file(target);
        if let Err(second) = fs::rename(temp, target) {
            let _ = fs::remove_file(temp);
            return Err(format!("发布 OSS 二级缓存失败: {first}; {second}"));
        }
    }
    Ok(())
}

fn write_l2_bytes_atomic(dir: &Path, stem: &str, ext: &str, bytes: &[u8]) -> Result<(PathBuf, String, u64), String> {
    fs::create_dir_all(dir).map_err(|e| format!("创建 OSS 二级缓存目录失败: {e}"))?;
    let safe_ext = sanitize_ext(ext);
    let target = entry_path(dir, stem, &safe_ext);
    let temp = dir.join(format!("{stem}.{safe_ext}.{}.tmp", uuid::Uuid::new_v4().simple()));
    fs::write(&temp, bytes).map_err(|e| format!("写入 OSS 二级缓存失败: {e}"))?;
    publish_temp_file(&temp, &target)?;
    Ok((target, safe_ext, bytes.len() as u64))
}

struct InflightGuard {
    key: PathBuf,
    notify: Arc<Notify>,
}

impl Drop for InflightGuard {
    fn drop(&mut self) {
        if let Ok(mut guard) = inflight_fetches().lock() {
            guard.remove(&self.key);
        }
        self.notify.notify_waiters();
    }
}

enum FetchFlight {
    Leader(InflightGuard),
    Follower(Arc<Notify>),
}

fn acquire_fetch_flight(key: PathBuf) -> FetchFlight {
    let mut guard = inflight_fetches().lock().unwrap_or_else(|e| e.into_inner());
    if let Some(existing) = guard.get(&key) {
        return FetchFlight::Follower(Arc::clone(existing));
    }
    let notify = Arc::new(Notify::new());
    guard.insert(key.clone(), Arc::clone(&notify));
    FetchFlight::Leader(InflightGuard { key, notify })
}

#[tauri::command]
pub async fn oss_l2_cache_lookup(
    cache_root: String,
    cache_key: String,
) -> Result<Option<String>, String> {
    let dir = l2_dir_for(&cache_root)?;
    let stem = hash_cache_key(cache_key.trim());
    ensure_dir_loaded(&dir).await?;
    Ok(lookup_in_loaded_index(&dir, &stem).map(|p| p.to_string_lossy().to_string()))
}

/// 批量查 L2 磁盘缓存内存索引：一次 IPC 返回所有视口/换档节点的命中结果。
#[tauri::command]
pub async fn oss_l2_cache_lookup_batch(
    cache_root: String,
    cache_keys: Vec<String>,
) -> Result<Vec<Option<String>>, String> {
    if cache_keys.is_empty() {
        return Ok(Vec::new());
    }
    let dir = l2_dir_for(&cache_root)?;
    let stems: Vec<String> = cache_keys.iter().map(|k| hash_cache_key(k.trim())).collect();
    ensure_dir_loaded(&dir).await?;
    Ok(lookup_batch_in_loaded_index(&dir, &stems)
        .into_iter()
        .map(|opt| opt.map(|p| p.to_string_lossy().to_string()))
        .collect())
}

/// 当 WebView 加载 asset:// 失败（例如外部删掉了缓存文件）时，精确剔除索引条目。
#[tauri::command]
pub async fn oss_l2_cache_invalidate(
    cache_root: String,
    cache_key: String,
) -> Result<bool, String> {
    let dir = l2_dir_for(&cache_root)?;
    let stem = hash_cache_key(cache_key.trim());
    let removed = invalidate_in_index(&dir, &stem);
    if let Some(path) = removed {
        let _ = tauri::async_runtime::spawn_blocking(move || {
            let _ = fs::remove_file(&path);
        })
        .await;
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub async fn oss_l2_cache_put_bytes(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let header_str = |name: &str| -> Option<String> {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(|s| urlencoding::decode(s).map(|d| d.into_owned()).unwrap_or_else(|_| s.to_string()))
    };
    let cache_root = header_str("x-cache-root").ok_or_else(|| "缺少 x-cache-root".to_string())?;
    let cache_key = header_str("x-cache-key").ok_or_else(|| "缺少 x-cache-key".to_string())?;
    let ext = header_str("x-cache-ext").unwrap_or_else(|| "bin".to_string());
    let max_bytes = header_str("x-max-bytes")
        .and_then(|s| s.parse::<u64>().ok())
        .filter(|v| *v >= 32 * 1024 * 1024)
        .unwrap_or(DEFAULT_MAX_BYTES);

    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("期望二进制请求体".into());
    };
    if bytes.is_empty() || bytes.len() as u64 > MAX_ENTRY_BYTES {
        return Err("字节内容大小超出 L2 缓存允许范围".into());
    }
    let owned = bytes.to_vec();
    let dir = l2_dir_for(&cache_root)?;
    let stem = hash_cache_key(cache_key.trim());
    ensure_dir_loaded(&dir).await?;
    let dir_for_write = dir.clone();
    let stem_for_write = stem.clone();

    let (saved_path, safe_ext, written_len) = tauri::async_runtime::spawn_blocking(move || {
        write_l2_bytes_atomic(&dir_for_write, &stem_for_write, &ext, &owned)
    })
    .await
    .map_err(|e| format!("oss_l2_cache_put_bytes join: {e}"))??;

    let victims = record_put_and_collect_evictions(&dir, stem, safe_ext, written_len, max_bytes);
    finish_eviction(&dir, victims);
    Ok(saved_path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn oss_l2_cache_fetch_to_disk(
    cache_root: String,
    cache_key: String,
    url: String,
    ext: Option<String>,
    max_bytes: Option<u64>,
) -> Result<String, String> {
    let dir = l2_dir_for(&cache_root)?;
    let stem = hash_cache_key(cache_key.trim());
    let budget = max_bytes
        .filter(|v| *v >= 32 * 1024 * 1024)
        .unwrap_or(DEFAULT_MAX_BYTES);

    ensure_dir_loaded(&dir).await?;

    // 1) O(1) 内存索引快速命中
    if let Some(existing) = lookup_in_loaded_index(&dir, &stem) {
        return Ok(existing.to_string_lossy().to_string());
    }

    // 2) 同 key 并发下载去重（避免冷启动同图被重复请求）
    let flight_key = dir.join(&stem);
    let _leader_guard = match acquire_fetch_flight(flight_key) {
        FetchFlight::Leader(guard) => guard,
        FetchFlight::Follower(notify) => {
            notify.notified().await;
            if let Some(existing) = lookup_in_loaded_index(&dir, &stem) {
                return Ok(existing.to_string_lossy().to_string());
            }
            return Err("OSS 并发预热未能落盘".into());
        }
    };

    // 拿到 leader 锁后再确认一次（防竞态）
    if let Some(existing) = lookup_in_loaded_index(&dir, &stem) {
        return Ok(existing.to_string_lossy().to_string());
    }

    // 3) 复用进程级共享 reqwest 连接池（保留 HTTP/2 / TLS 会话复用 / Keep-Alive）
    let client = crate::http_clients::shared();
    let mut resp = client
        .get(url.trim())
        .timeout(Duration::from_secs(45))
        .send()
        .await
        .map_err(|e| format!("下载 OSS 资源失败: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("OSS 返回 HTTP {}", resp.status()));
    }

    if let Some(cl) = resp.content_length() {
        if cl == 0 || cl > MAX_ENTRY_BYTES {
            return Err("OSS 响应体大小超出 L2 缓存允许范围".into());
        }
    }

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    let resolved_ext = sanitize_ext(ext.as_deref().unwrap_or_else(|| {
        if content_type.contains("webp") {
            "webp"
        } else if content_type.contains("png") {
            "png"
        } else if content_type.contains("jpeg") || content_type.contains("jpg") {
            "jpg"
        } else if content_type.contains("gif") {
            "gif"
        } else if content_type.contains("mp4") {
            "mp4"
        } else {
            "webp"
        }
    }));

    let target = entry_path(&dir, &stem, &resolved_ext);
    let temp = dir.join(format!("{stem}.{resolved_ext}.{}.tmp", uuid::Uuid::new_v4().simple()));
    let dir_for_create = dir.clone();
    let temp_for_create = temp.clone();
    let mut file = tauri::async_runtime::spawn_blocking(move || {
        fs::create_dir_all(&dir_for_create).map_err(|e| format!("创建 OSS 二级缓存目录失败: {e}"))?;
        let raw = fs::File::create(&temp_for_create)
            .map_err(|e| format!("创建 OSS 二级缓存临时文件失败: {e}"))?;
        Ok::<fs::File, String>(raw)
    })
    .await
    .map_err(|e| format!("oss_l2_cache_fetch_to_disk create join: {e}"))??;

    // 4) 流式分块落盘：不将大响应体整块缓冲到内存中
    let mut written_len: u64 = 0;
    loop {
        match resp.chunk().await {
            Ok(Some(chunk)) => {
                if chunk.is_empty() {
                    continue;
                }
                written_len = written_len.saturating_add(chunk.len() as u64);
                if written_len > MAX_ENTRY_BYTES {
                    let temp_rm = temp.clone();
                    let _ = tauri::async_runtime::spawn_blocking(move || {
                        drop(file);
                        let _ = fs::remove_file(&temp_rm);
                    })
                    .await;
                    return Err("OSS 响应体大小超出 L2 缓存允许范围".into());
                }
                let (returned_file, write_res) = tauri::async_runtime::spawn_blocking(move || {
                    let r = file.write_all(&chunk);
                    (file, r)
                })
                .await
                .map_err(|e| format!("oss_l2_cache_fetch_to_disk write join: {e}"))?;
                file = returned_file;
                if let Err(e) = write_res {
                    let temp_rm = temp.clone();
                    let _ = tauri::async_runtime::spawn_blocking(move || {
                        drop(file);
                        let _ = fs::remove_file(&temp_rm);
                    })
                    .await;
                    return Err(format!("写入 OSS 二级缓存失败: {e}"));
                }
            }
            Ok(None) => break,
            Err(e) => {
                let temp_rm = temp.clone();
                let _ = tauri::async_runtime::spawn_blocking(move || {
                    drop(file);
                    let _ = fs::remove_file(&temp_rm);
                })
                .await;
                return Err(format!("读取 OSS 响应体失败: {e}"));
            }
        }
    }

    if written_len == 0 {
        let temp_rm = temp.clone();
        let _ = tauri::async_runtime::spawn_blocking(move || {
            drop(file);
            let _ = fs::remove_file(&temp_rm);
        })
        .await;
        return Err("OSS 响应体为空".into());
    }

    let temp_for_pub = temp.clone();
    let target_for_pub = target.clone();
    tauri::async_runtime::spawn_blocking(move || {
        file.flush().map_err(|e| format!("刷新 OSS 二级缓存失败: {e}"))?;
        drop(file);
        publish_temp_file(&temp_for_pub, &target_for_pub)
    })
    .await
    .map_err(|e| format!("oss_l2_cache_fetch_to_disk publish join: {e}"))??;

    let victims = record_put_and_collect_evictions(&dir, stem, resolved_ext, written_len, budget);
    finish_eviction(&dir, victims);
    Ok(target.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_l2_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("oss_l2_test_{}_{}", name, uuid::Uuid::new_v4().simple()));
        let _ = fs::create_dir_all(&dir);
        dir
    }

    #[test]
    fn index_scan_lookup_and_invalidate_work() {
        let dir = temp_l2_dir("scan");
        let stem = hash_cache_key("https://example.com/thumbnails/a.webp?x-oss-process=image/resize,l_256");
        let file = entry_path(&dir, &stem, "webp");
        fs::write(&file, b"hello").unwrap();
        // 忽略 .tmp
        fs::write(dir.join("abc.webp.123.tmp"), b"temp").unwrap();

        let loaded = scan_dir_to_index(&dir);
        assert_eq!(loaded.entries.len(), 1);
        assert_eq!(loaded.total_bytes, 5);
        {
            let mut guard = dir_indexes().lock().unwrap();
            guard.insert(dir.clone(), loaded);
        }

        let hits = lookup_batch_in_loaded_index(&dir, &[stem.clone(), "missing".into()]);
        assert_eq!(hits[0].as_ref(), Some(&file));
        assert!(hits[1].is_none());

        assert!(invalidate_in_index(&dir, &stem).is_some());
        assert!(lookup_in_loaded_index(&dir, &stem).is_none());

        let _ = dir_indexes().lock().unwrap().remove(&dir);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn lru_eviction_picks_oldest_accessed_without_evicting_new_entry() {
        let dir = temp_l2_dir("evict");
        let victims_init = record_put_and_collect_evictions(&dir, "old".into(), "webp".into(), 60, 100);
        assert!(victims_init.is_empty());
        let _ = record_put_and_collect_evictions(&dir, "mid".into(), "webp".into(), 30, 100);
        // 访问 old，使 mid 变成最旧
        let _ = lookup_in_loaded_index(&dir, "old");
        let victims = record_put_and_collect_evictions(&dir, "new".into(), "webp".into(), 30, 100);
        assert_eq!(victims.len(), 2);
        assert_eq!(victims[0].0, "mid");
        assert_eq!(victims[1].0, "old");

        let _ = dir_indexes().lock().unwrap().remove(&dir);
        let _ = fs::remove_dir_all(&dir);
    }
}

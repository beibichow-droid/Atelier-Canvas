//! 本地缓存 manifest SQLite：assetId → 文件路径/元数据索引。
//! 媒体二进制仍落 images/videos/…；manifest.json 可双写兼容。

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, State};

pub struct ManifestDbState(pub Arc<Mutex<Option<ManifestDbInner>>>);

pub struct ManifestDbInner {
    conn: Connection,
    path: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestDbStatus {
    pub open: bool,
    pub path: Option<String>,
    pub asset_count: i64,
    pub deleted_count: i64,
    pub revision: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestSnapshot {
    pub version: String,
    pub revision: i64,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_asset_ids: Vec<String>,
    pub assets: Vec<ManifestAssetRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestAssetRow {
    pub id: String,
    pub file_name: String,
    pub mime_type: String,
    pub size: i64,
    pub cached_at: i64,
    pub remote_url: Option<String>,
    pub content_hash: Option<String>,
    pub payload: Value,
}

fn default_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("create app data dir: {e}"))?;
    Ok(dir.join("manifest.sqlite"))
}

fn resolve_db_path(app: &AppHandle, db_path: Option<String>) -> Result<PathBuf, String> {
    if let Some(raw) = db_path {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            let path = PathBuf::from(trimmed);
            if let Some(parent) = path.parent() {
                if !parent.as_os_str().is_empty() {
                    fs::create_dir_all(parent).map_err(|e| format!("create db parent: {e}"))?;
                }
            }
            return Ok(path);
        }
    }
    default_db_path(app)
}

fn init_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        PRAGMA busy_timeout = 8000;
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS meta (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS manifest_assets (
          id TEXT PRIMARY KEY NOT NULL,
          file_name TEXT NOT NULL,
          mime_type TEXT NOT NULL DEFAULT '',
          size INTEGER NOT NULL DEFAULT 0,
          cached_at INTEGER NOT NULL DEFAULT 0,
          remote_url TEXT,
          content_hash TEXT,
          payload TEXT NOT NULL,
          updated_at INTEGER NOT NULL DEFAULT 0
        );

        CREATE INDEX IF NOT EXISTS idx_manifest_file_name
          ON manifest_assets(file_name);
        CREATE INDEX IF NOT EXISTS idx_manifest_content_hash
          ON manifest_assets(content_hash);
        CREATE INDEX IF NOT EXISTS idx_manifest_remote_url
          ON manifest_assets(remote_url);

        CREATE TABLE IF NOT EXISTS manifest_deleted_ids (
          id TEXT PRIMARY KEY NOT NULL,
          deleted_at INTEGER NOT NULL DEFAULT 0
        );
        "#,
    )
    .map_err(|e| format!("init schema: {e}"))
}

fn now_ms() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn with_conn_arc<F, T>(db: &Arc<Mutex<Option<ManifestDbInner>>>, f: F) -> Result<T, String>
where
    F: FnOnce(&Connection) -> Result<T, String>,
{
    let guard = db.lock().map_err(|e| format!("db lock: {e}"))?;
    let inner = guard
        .as_ref()
        .ok_or_else(|| "manifest db not open".to_string())?;
    f(&inner.conn)
}

fn with_conn_mut_arc<F, T>(db: &Arc<Mutex<Option<ManifestDbInner>>>, f: F) -> Result<T, String>
where
    F: FnOnce(&mut ManifestDbInner) -> Result<T, String>,
{
    let mut guard = db.lock().map_err(|e| format!("db lock: {e}"))?;
    let inner = guard
        .as_mut()
        .ok_or_else(|| "manifest db not open".to_string())?;
    f(inner)
}

fn meta_get(conn: &Connection, key: &str) -> Result<Option<String>, String> {
    conn.query_row("SELECT value FROM meta WHERE key = ?1", params![key], |r| {
        r.get(0)
    })
    .optional()
    .map_err(|e| format!("get meta: {e}"))
}

fn meta_set(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO meta(key, value) VALUES(?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map_err(|e| format!("set meta: {e}"))?;
    Ok(())
}

fn status_of(conn: &Connection, path: &Path) -> Result<ManifestDbStatus, String> {
    let asset_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM manifest_assets", [], |r| r.get(0))
        .unwrap_or(0);
    let deleted_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM manifest_deleted_ids", [], |r| {
            r.get(0)
        })
        .unwrap_or(0);
    let revision = meta_get(conn, "revision")?
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(0);
    Ok(ManifestDbStatus {
        open: true,
        path: Some(path.to_string_lossy().to_string()),
        asset_count,
        deleted_count,
        revision,
    })
}

fn upsert_asset_row(conn: &Connection, row: &ManifestAssetRow) -> Result<(), String> {
    let id = row.id.trim();
    if id.is_empty() {
        return Ok(());
    }
    let file_name = row.file_name.trim();
    if file_name.is_empty() {
        return Ok(());
    }
    let payload = serde_json::to_string(&row.payload).map_err(|e| format!("payload json: {e}"))?;
    let ts = now_ms();
    conn.execute(
        r#"
        INSERT INTO manifest_assets(
          id, file_name, mime_type, size, cached_at, remote_url, content_hash, payload, updated_at
        ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
        ON CONFLICT(id) DO UPDATE SET
          file_name = excluded.file_name,
          mime_type = excluded.mime_type,
          size = excluded.size,
          cached_at = excluded.cached_at,
          remote_url = excluded.remote_url,
          content_hash = excluded.content_hash,
          payload = excluded.payload,
          updated_at = excluded.updated_at
        "#,
        params![
            id,
            file_name,
            row.mime_type.trim(),
            row.size.max(0),
            row.cached_at.max(0),
            row.remote_url
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
            row.content_hash
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
            payload,
            ts
        ],
    )
    .map_err(|e| format!("upsert asset: {e}"))?;
    // 恢复条目时清墓碑
    conn.execute(
        "DELETE FROM manifest_deleted_ids WHERE id = ?1",
        params![id],
    )
    .map_err(|e| format!("clear deleted: {e}"))?;
    Ok(())
}

#[tauri::command]
pub async fn manifest_db_open(
    app: AppHandle,
    state: State<'_, ManifestDbState>,
    db_path: Option<String>,
) -> Result<ManifestDbStatus, String> {
    let path = resolve_db_path(&app, db_path)?;
    let db = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = db.lock().map_err(|e| format!("db lock: {e}"))?;
        if let Some(inner) = guard.as_ref() {
            if inner.path == path {
                return status_of(&inner.conn, &path);
            }
        }
        let conn = Connection::open(&path).map_err(|e| format!("open sqlite: {e}"))?;
        conn.busy_timeout(std::time::Duration::from_millis(8000))
            .map_err(|e| format!("busy_timeout: {e}"))?;
        init_schema(&conn)?;
        let st = status_of(&conn, &path)?;
        *guard = Some(ManifestDbInner {
            conn,
            path: path.clone(),
        });
        log::info!(
            "[manifest_db] opened {} (assets={}, deleted={}, rev={})",
            path.display(),
            st.asset_count,
            st.deleted_count,
            st.revision
        );
        Ok(st)
    })
    .await
    .map_err(|e| format!("manifest_db_open join: {e}"))?
}

#[tauri::command]
pub async fn manifest_db_status(state: State<'_, ManifestDbState>) -> Result<ManifestDbStatus, String> {
    let db = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let guard = db.lock().map_err(|e| format!("db lock: {e}"))?;
        let inner = guard
            .as_ref()
            .ok_or_else(|| "manifest db not open".to_string())?;
        status_of(&inner.conn, &inner.path)
    })
    .await
    .map_err(|e| format!("manifest_db_status join: {e}"))?
}

#[tauri::command]
pub async fn manifest_db_get_meta(
    state: State<'_, ManifestDbState>,
    key: String,
) -> Result<Option<String>, String> {
    let db = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || with_conn_arc(&db, |conn| meta_get(conn, key.trim())))
        .await
        .map_err(|e| format!("manifest_db_get_meta join: {e}"))?
}

#[tauri::command]
pub async fn manifest_db_set_meta(
    state: State<'_, ManifestDbState>,
    key: String,
    value: String,
) -> Result<(), String> {
    let db = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        with_conn_arc(&db, |conn| meta_set(conn, key.trim(), &value))
    })
    .await
    .map_err(|e| format!("manifest_db_set_meta join: {e}"))?
}

#[tauri::command]
pub async fn manifest_db_upsert_assets(
    state: State<'_, ManifestDbState>,
    assets: Vec<ManifestAssetRow>,
) -> Result<i64, String> {
    let db = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        with_conn_mut_arc(&db, |inner| {
            let tx = inner
                .conn
                .unchecked_transaction()
                .map_err(|e| format!("begin tx: {e}"))?;
            let mut n = 0_i64;
            for row in &assets {
                upsert_asset_row(&tx, row)?;
                n += 1;
            }
            tx.commit().map_err(|e| format!("commit: {e}"))?;
            Ok(n)
        })
    })
    .await
    .map_err(|e| format!("manifest_db_upsert_assets join: {e}"))?
}

#[tauri::command]
pub async fn manifest_db_delete_ids(
    state: State<'_, ManifestDbState>,
    ids: Vec<String>,
) -> Result<i64, String> {
    let db = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        with_conn_mut_arc(&db, |inner| {
            let tx = inner
                .conn
                .unchecked_transaction()
                .map_err(|e| format!("begin tx: {e}"))?;
            let ts = now_ms();
            let mut n = 0_i64;
            for id in ids {
                let id = id.trim();
                if id.is_empty() {
                    continue;
                }
                tx.execute(
                    "INSERT INTO manifest_deleted_ids(id, deleted_at) VALUES(?1, ?2)
                     ON CONFLICT(id) DO UPDATE SET deleted_at = excluded.deleted_at",
                    params![id, ts],
                )
                .map_err(|e| format!("tombstone: {e}"))?;
                n += tx
                    .execute("DELETE FROM manifest_assets WHERE id = ?1", params![id])
                    .map_err(|e| format!("delete asset: {e}"))? as i64;
            }
            tx.commit().map_err(|e| format!("commit: {e}"))?;
            Ok(n)
        })
    })
    .await
    .map_err(|e| format!("manifest_db_delete_ids join: {e}"))?
}

/// 用完整快照对齐 SQLite（迁移 / flush 后权威同步）
#[tauri::command]
pub async fn manifest_db_apply_snapshot(
    state: State<'_, ManifestDbState>,
    snapshot: ManifestSnapshot,
) -> Result<i64, String> {
    let db = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        with_conn_mut_arc(&db, |inner| {
            let tx = inner
                .conn
                .unchecked_transaction()
                .map_err(|e| format!("begin tx: {e}"))?;

            let keep: HashSet<String> = snapshot
                .assets
                .iter()
                .map(|a| a.id.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect();

            // 预构建 HashSet 消除 O(N×M) 线性扫描
            let deleted_set: HashSet<&str> = snapshot
                .deleted_asset_ids
                .iter()
                .map(|d| d.trim())
                .filter(|s| !s.is_empty())
                .collect();

            // 先写墓碑
            let ts = now_ms();
            tx.execute("DELETE FROM manifest_deleted_ids", [])
                .map_err(|e| format!("clear deleted: {e}"))?;
            for id in &deleted_set {
                tx.execute(
                    "INSERT INTO manifest_deleted_ids(id, deleted_at) VALUES(?1, ?2)
                     ON CONFLICT(id) DO UPDATE SET deleted_at = excluded.deleted_at",
                    params![*id, ts],
                )
                .map_err(|e| format!("tombstone: {e}"))?;
            }

            // 删除不在快照中的资产行
            {
                let existing: Vec<String> = {
                    let mut stmt = tx
                        .prepare("SELECT id FROM manifest_assets")
                        .map_err(|e| format!("prepare: {e}"))?;
                    let rows = stmt
                        .query_map([], |r| r.get(0))
                        .map_err(|e| format!("query: {e}"))?;
                    rows.filter_map(|r| r.ok()).collect()
                };
                for id in existing {
                    if !keep.contains(&id) {
                        tx.execute("DELETE FROM manifest_assets WHERE id = ?1", params![id])
                            .map_err(|e| format!("prune: {e}"))?;
                    }
                }
            }

            let mut n = 0_i64;
            for row in &snapshot.assets {
                if deleted_set.contains(row.id.trim()) {
                    continue;
                }
                upsert_asset_row(&tx, row)?;
                n += 1;
            }

            meta_set(&tx, "version", snapshot.version.trim())?;
            meta_set(&tx, "revision", &snapshot.revision.to_string())?;
            meta_set(&tx, "created_at", snapshot.created_at.trim())?;
            meta_set(&tx, "updated_at", snapshot.updated_at.trim())?;

            tx.commit().map_err(|e| format!("commit: {e}"))?;
            Ok(n)
        })
    })
    .await
    .map_err(|e| format!("manifest_db_apply_snapshot join: {e}"))?
}

#[tauri::command]
pub async fn manifest_db_load_snapshot(
    state: State<'_, ManifestDbState>,
) -> Result<ManifestSnapshot, String> {
    let db = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        with_conn_arc(&db, |conn| {
            let version = meta_get(conn, "version")?.unwrap_or_else(|| "1.0".to_string());
            let revision = meta_get(conn, "revision")?
                .and_then(|s| s.parse::<i64>().ok())
                .unwrap_or(0);
            let created_at = meta_get(conn, "created_at")?.unwrap_or_default();
            let updated_at = meta_get(conn, "updated_at")?.unwrap_or_default();

            let mut del_stmt = conn
                .prepare("SELECT id FROM manifest_deleted_ids ORDER BY deleted_at ASC")
                .map_err(|e| format!("prepare deleted: {e}"))?;
            let deleted_asset_ids: Vec<String> = del_stmt
                .query_map([], |r| r.get(0))
                .map_err(|e| format!("query deleted: {e}"))?
                .filter_map(|r| r.ok())
                .collect();

            let mut stmt = conn
                .prepare(
                    "SELECT id, file_name, mime_type, size, cached_at, remote_url, content_hash, payload
                     FROM manifest_assets
                     ORDER BY cached_at DESC",
                )
                .map_err(|e| format!("prepare assets: {e}"))?;
            let rows = stmt
                .query_map([], |r| {
                    let payload_raw: String = r.get(7)?;
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, i64>(3)?,
                        r.get::<_, i64>(4)?,
                        r.get::<_, Option<String>>(5)?,
                        r.get::<_, Option<String>>(6)?,
                        payload_raw,
                    ))
                })
                .map_err(|e| format!("query assets: {e}"))?;

            let mut assets = Vec::new();
            for row in rows {
                let (id, file_name, mime_type, size, cached_at, remote_url, content_hash, payload_raw) =
                    row.map_err(|e| format!("row: {e}"))?;
                let payload = serde_json::from_str(&payload_raw).unwrap_or_else(|_| {
                    serde_json::json!({
                        "fileName": file_name,
                        "mimeType": mime_type,
                        "size": size,
                        "cachedAt": cached_at,
                        "remoteUrl": remote_url,
                        "contentHash": content_hash,
                    })
                });
                assets.push(ManifestAssetRow {
                    id,
                    file_name,
                    mime_type,
                    size,
                    cached_at,
                    remote_url,
                    content_hash,
                    payload,
                });
            }

            Ok(ManifestSnapshot {
                version,
                revision,
                created_at,
                updated_at,
                deleted_asset_ids,
                assets,
            })
        })
    })
    .await
    .map_err(|e| format!("manifest_db_load_snapshot join: {e}"))?
}

#[tauri::command]
pub async fn manifest_db_get_asset(
    state: State<'_, ManifestDbState>,
    id: String,
) -> Result<Option<Value>, String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Ok(None);
    }
    let db = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        with_conn_arc(&db, |conn| {
            let raw: Option<String> = conn
                .query_row(
                    "SELECT payload FROM manifest_assets WHERE id = ?1
                     AND id NOT IN (SELECT id FROM manifest_deleted_ids)",
                    params![id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| format!("get asset: {e}"))?;
            Ok(raw.and_then(|s| serde_json::from_str(&s).ok()))
        })
    })
    .await
    .map_err(|e| format!("manifest_db_get_asset join: {e}"))?
}

#[tauri::command]
pub async fn manifest_db_find_by_content_hash(
    state: State<'_, ManifestDbState>,
    content_hash: String,
) -> Result<Vec<ManifestAssetRow>, String> {
    let hash = content_hash.trim().to_string();
    if hash.is_empty() {
        return Ok(vec![]);
    }
    let db = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        with_conn_arc(&db, |conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT id, file_name, mime_type, size, cached_at, remote_url, content_hash, payload
                     FROM manifest_assets
                     WHERE content_hash = ?1
                       AND id NOT IN (SELECT id FROM manifest_deleted_ids)
                     LIMIT 20",
                )
                .map_err(|e| format!("prepare: {e}"))?;
            let rows = stmt
                .query_map(params![hash], |r| {
                    let payload_raw: String = r.get(7)?;
                    Ok(ManifestAssetRow {
                        id: r.get(0)?,
                        file_name: r.get(1)?,
                        mime_type: r.get(2)?,
                        size: r.get(3)?,
                        cached_at: r.get(4)?,
                        remote_url: r.get(5)?,
                        content_hash: r.get(6)?,
                        payload: serde_json::from_str(&payload_raw).unwrap_or(Value::Null),
                    })
                })
                .map_err(|e| format!("query: {e}"))?;
            let mut out = Vec::new();
            for row in rows {
                out.push(row.map_err(|e| format!("row: {e}"))?);
            }
            Ok(out)
        })
    })
    .await
    .map_err(|e| format!("manifest_db_find_by_content_hash join: {e}"))?
}

#[tauri::command]
pub async fn manifest_db_path_exists(path: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || Path::new(path.trim()).exists())
        .await
        .unwrap_or(false)
}

/// 批量判断路径是否存在，结果与输入一一对应。
/// 打开大项目时画布会同时为几百个素材做存在性检查；逐个 IPC 会在通道里排队，
/// 前端把同一时刻的检查合并成一次调用。磁盘 stat 放到阻塞线程池，不占 IPC 线程。
#[tauri::command]
pub async fn manifest_db_paths_exist(paths: Vec<String>) -> Result<Vec<bool>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        paths.iter().map(|p| Path::new(p.trim()).exists()).collect()
    })
    .await
    .map_err(|e| format!("批量检查路径失败: {e}"))
}

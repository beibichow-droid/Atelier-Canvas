//! OSS 索引 SQLite：上传去重指纹 + 素材库路径→URL。
//! 权威按行存储；前端可双写 LS JSON 兼容。

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

pub struct OssIndexDbState(pub Mutex<Option<OssIndexDbInner>>);

pub struct OssIndexDbInner {
    conn: Connection,
    path: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OssIndexDbStatus {
    pub open: bool,
    pub path: Option<String>,
    pub dedup_count: i64,
    pub material_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OssDedupEntry {
    pub fingerprint: String,
    pub remote_url: String,
    pub display_url: String,
    pub media_type: Option<String>,
    pub image_width: Option<i64>,
    pub image_height: Option<i64>,
    pub updated_at: i64,
    pub payload: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialOssEntry {
    pub path_key: String,
    pub remote_url: String,
    pub display_url: Option<String>,
    pub updated_at: i64,
    pub payload: Option<Value>,
}

fn default_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir: {e}"))?;
    let nested = dir.join("oss_index");
    fs::create_dir_all(&nested).map_err(|e| format!("create oss_index dir: {e}"))?;
    Ok(nested.join("oss_index.sqlite"))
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

        CREATE TABLE IF NOT EXISTS meta (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS oss_upload_dedup (
          scope TEXT NOT NULL,
          fingerprint TEXT NOT NULL,
          remote_url TEXT NOT NULL,
          display_url TEXT NOT NULL,
          media_type TEXT,
          image_width INTEGER,
          image_height INTEGER,
          payload TEXT,
          updated_at INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (scope, fingerprint)
        );

        CREATE INDEX IF NOT EXISTS idx_oss_dedup_display
          ON oss_upload_dedup(scope, display_url);
        CREATE INDEX IF NOT EXISTS idx_oss_dedup_updated
          ON oss_upload_dedup(scope, updated_at DESC);

        CREATE TABLE IF NOT EXISTS material_oss_index (
          kind TEXT NOT NULL,
          path_key TEXT NOT NULL,
          remote_url TEXT NOT NULL,
          display_url TEXT,
          payload TEXT,
          updated_at INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (kind, path_key)
        );

        CREATE INDEX IF NOT EXISTS idx_material_oss_display
          ON material_oss_index(kind, display_url);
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

fn with_conn<F, T>(state: &OssIndexDbState, f: F) -> Result<T, String>
where
    F: FnOnce(&Connection) -> Result<T, String>,
{
    let guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    let inner = guard
        .as_ref()
        .ok_or_else(|| "oss index db not open".to_string())?;
    f(&inner.conn)
}

fn with_conn_mut<F, T>(state: &OssIndexDbState, f: F) -> Result<T, String>
where
    F: FnOnce(&mut OssIndexDbInner) -> Result<T, String>,
{
    let mut guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    let inner = guard
        .as_mut()
        .ok_or_else(|| "oss index db not open".to_string())?;
    f(inner)
}

fn status_of(conn: &Connection, path: &Path) -> Result<OssIndexDbStatus, String> {
    let dedup_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM oss_upload_dedup", [], |r| r.get(0))
        .unwrap_or(0);
    let material_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM material_oss_index", [], |r| r.get(0))
        .unwrap_or(0);
    Ok(OssIndexDbStatus {
        open: true,
        path: Some(path.to_string_lossy().to_string()),
        dedup_count,
        material_count,
    })
}

fn normalize_kind(kind: &str) -> &'static str {
    match kind.trim() {
        "backup" => "backup",
        _ => "global",
    }
}

#[tauri::command]
pub fn oss_index_db_open(
    app: AppHandle,
    state: State<OssIndexDbState>,
    db_path: Option<String>,
) -> Result<OssIndexDbStatus, String> {
    let path = resolve_db_path(&app, db_path)?;
    let mut guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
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
    *guard = Some(OssIndexDbInner {
        conn,
        path: path.clone(),
    });
    log::info!(
        "[oss_index_db] opened {} (dedup={}, material={})",
        path.display(),
        st.dedup_count,
        st.material_count
    );
    Ok(st)
}

#[tauri::command]
pub fn oss_index_db_status(state: State<OssIndexDbState>) -> Result<OssIndexDbStatus, String> {
    let guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    let inner = guard
        .as_ref()
        .ok_or_else(|| "oss index db not open".to_string())?;
    status_of(&inner.conn, &inner.path)
}

#[tauri::command]
pub fn oss_index_db_get_meta(
    state: State<OssIndexDbState>,
    key: String,
) -> Result<Option<String>, String> {
    with_conn(&state, |conn| {
        conn.query_row(
            "SELECT value FROM meta WHERE key = ?1",
            params![key.trim()],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("get meta: {e}"))
    })
}

#[tauri::command]
pub fn oss_index_db_set_meta(
    state: State<OssIndexDbState>,
    key: String,
    value: String,
) -> Result<(), String> {
    with_conn(&state, |conn| {
        conn.execute(
            "INSERT INTO meta(key, value) VALUES(?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key.trim(), value],
        )
        .map_err(|e| format!("set meta: {e}"))?;
        Ok(())
    })
}

#[tauri::command]
pub fn oss_index_db_dedup_upsert(
    state: State<OssIndexDbState>,
    scope: String,
    entries: Vec<OssDedupEntry>,
) -> Result<i64, String> {
    let scope = scope.trim().to_string();
    if scope.is_empty() {
        return Ok(0);
    }
    with_conn_mut(&state, |inner| {
        let tx = inner
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("begin tx: {e}"))?;
        let mut n = 0_i64;
        for e in &entries {
            let fp = e.fingerprint.trim();
            let remote = e.remote_url.trim();
            let display = e.display_url.trim();
            if fp.is_empty() || remote.is_empty() || display.is_empty() {
                continue;
            }
            let updated = if e.updated_at > 0 {
                e.updated_at
            } else {
                now_ms()
            };
            let payload = e
                .payload
                .as_ref()
                .map(|v| serde_json::to_string(v).unwrap_or_else(|_| "{}".into()));
            tx.execute(
                r#"
                INSERT INTO oss_upload_dedup(
                  scope, fingerprint, remote_url, display_url, media_type,
                  image_width, image_height, payload, updated_at
                ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                ON CONFLICT(scope, fingerprint) DO UPDATE SET
                  remote_url = excluded.remote_url,
                  display_url = excluded.display_url,
                  media_type = excluded.media_type,
                  image_width = excluded.image_width,
                  image_height = excluded.image_height,
                  payload = excluded.payload,
                  updated_at = excluded.updated_at
                "#,
                params![
                    scope,
                    fp,
                    remote,
                    display,
                    e.media_type
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty()),
                    e.image_width,
                    e.image_height,
                    payload,
                    updated
                ],
            )
            .map_err(|e| format!("upsert dedup: {e}"))?;
            n += 1;
        }
        tx.commit().map_err(|e| format!("commit: {e}"))?;
        Ok(n)
    })
}

#[tauri::command]
pub fn oss_index_db_dedup_get(
    state: State<OssIndexDbState>,
    scope: String,
    fingerprint: String,
) -> Result<Option<OssDedupEntry>, String> {
    let scope = scope.trim().to_string();
    let fp = fingerprint.trim().to_string();
    if scope.is_empty() || fp.is_empty() {
        return Ok(None);
    }
    with_conn(&state, |conn| {
        conn.query_row(
            r#"
            SELECT fingerprint, remote_url, display_url, media_type,
                   image_width, image_height, updated_at, payload
            FROM oss_upload_dedup
            WHERE scope = ?1 AND fingerprint = ?2
            "#,
            params![scope, fp],
            |r| {
                let payload_raw: Option<String> = r.get(7)?;
                Ok(OssDedupEntry {
                    fingerprint: r.get(0)?,
                    remote_url: r.get(1)?,
                    display_url: r.get(2)?,
                    media_type: r.get(3)?,
                    image_width: r.get(4)?,
                    image_height: r.get(5)?,
                    updated_at: r.get(6)?,
                    payload: payload_raw.and_then(|s| serde_json::from_str(&s).ok()),
                })
            },
        )
        .optional()
        .map_err(|e| format!("get dedup: {e}"))
    })
}

#[tauri::command]
pub fn oss_index_db_dedup_lookup_by_display(
    state: State<OssIndexDbState>,
    scope: String,
    display_url: String,
) -> Result<Option<String>, String> {
    let scope = scope.trim().to_string();
    let display = display_url
        .trim()
        .split('?')
        .next()
        .unwrap_or("")
        .to_string();
    if scope.is_empty() || display.is_empty() {
        return Ok(None);
    }
    with_conn(&state, |conn| {
        conn.query_row(
            "SELECT remote_url FROM oss_upload_dedup
             WHERE scope = ?1 AND display_url = ?2
             LIMIT 1",
            params![scope, display],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("lookup display: {e}"))
    })
}

#[tauri::command]
pub fn oss_index_db_dedup_load_scope(
    state: State<OssIndexDbState>,
    scope: String,
) -> Result<Vec<OssDedupEntry>, String> {
    let scope = scope.trim().to_string();
    if scope.is_empty() {
        return Ok(vec![]);
    }
    with_conn(&state, |conn| {
        let mut stmt = conn
            .prepare(
                r#"
                SELECT fingerprint, remote_url, display_url, media_type,
                       image_width, image_height, updated_at, payload
                FROM oss_upload_dedup
                WHERE scope = ?1
                ORDER BY updated_at DESC
                "#,
            )
            .map_err(|e| format!("prepare: {e}"))?;
        let rows = stmt
            .query_map(params![scope], |r| {
                let payload_raw: Option<String> = r.get(7)?;
                Ok(OssDedupEntry {
                    fingerprint: r.get(0)?,
                    remote_url: r.get(1)?,
                    display_url: r.get(2)?,
                    media_type: r.get(3)?,
                    image_width: r.get(4)?,
                    image_height: r.get(5)?,
                    updated_at: r.get(6)?,
                    payload: payload_raw.and_then(|s| serde_json::from_str(&s).ok()),
                })
            })
            .map_err(|e| format!("query: {e}"))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| format!("row: {e}"))?);
        }
        Ok(out)
    })
}

#[tauri::command]
pub fn oss_index_db_dedup_delete(
    state: State<OssIndexDbState>,
    scope: String,
    fingerprints: Vec<String>,
) -> Result<(), String> {
    with_conn_mut(&state, |inner| {
        let tx = inner.conn.unchecked_transaction().map_err(|e| e.to_string())?;
        for fingerprint in fingerprints {
            tx.execute("DELETE FROM oss_upload_dedup WHERE scope=?1 AND fingerprint=?2", params![scope, fingerprint]).map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())
    })
}

#[tauri::command]
pub fn oss_index_db_material_upsert(
    state: State<OssIndexDbState>,
    kind: String,
    entries: Vec<MaterialOssEntry>,
) -> Result<i64, String> {
    let kind = normalize_kind(&kind).to_string();
    with_conn_mut(&state, |inner| {
        let tx = inner
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("begin tx: {e}"))?;
        let mut n = 0_i64;
        for e in &entries {
            let path = e.path_key.trim().replace('\\', "/");
            let remote = e.remote_url.trim();
            if path.is_empty() || remote.is_empty() {
                continue;
            }
            let updated = if e.updated_at > 0 {
                e.updated_at
            } else {
                now_ms()
            };
            let display = e
                .display_url
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let payload = e
                .payload
                .as_ref()
                .map(|v| serde_json::to_string(v).unwrap_or_else(|_| "{}".into()));
            tx.execute(
                r#"
                INSERT INTO material_oss_index(
                  kind, path_key, remote_url, display_url, payload, updated_at
                ) VALUES(?1, ?2, ?3, ?4, ?5, ?6)
                ON CONFLICT(kind, path_key) DO UPDATE SET
                  remote_url = excluded.remote_url,
                  display_url = COALESCE(excluded.display_url, material_oss_index.display_url),
                  payload = excluded.payload,
                  updated_at = excluded.updated_at
                "#,
                params![kind, path, remote, display, payload, updated],
            )
            .map_err(|e| format!("upsert material: {e}"))?;
            n += 1;
        }
        tx.commit().map_err(|e| format!("commit: {e}"))?;
        Ok(n)
    })
}

#[tauri::command]
pub fn oss_index_db_material_get(
    state: State<OssIndexDbState>,
    kind: String,
    path_key: String,
) -> Result<Option<MaterialOssEntry>, String> {
    let kind = normalize_kind(&kind).to_string();
    let path = path_key.trim().replace('\\', "/");
    if path.is_empty() {
        return Ok(None);
    }
    with_conn(&state, |conn| {
        // 精确命中
        let direct: Option<MaterialOssEntry> = conn
            .query_row(
                r#"
                SELECT path_key, remote_url, display_url, updated_at, payload
                FROM material_oss_index
                WHERE kind = ?1 AND path_key = ?2
                "#,
                params![kind, path],
                |r| {
                    let payload_raw: Option<String> = r.get(4)?;
                    Ok(MaterialOssEntry {
                        path_key: r.get(0)?,
                        remote_url: r.get(1)?,
                        display_url: r.get(2)?,
                        updated_at: r.get(3)?,
                        payload: payload_raw.and_then(|s| serde_json::from_str(&s).ok()),
                    })
                },
            )
            .optional()
            .map_err(|e| format!("get material: {e}"))?;
        if direct.is_some() {
            return Ok(direct);
        }
        // 大小写 / 规范化兜底（少量扫描）
        let mut stmt = conn
            .prepare(
                "SELECT path_key, remote_url, display_url, updated_at, payload
                 FROM material_oss_index WHERE kind = ?1",
            )
            .map_err(|e| format!("prepare: {e}"))?;
        let rows = stmt
            .query_map(params![kind], |r| {
                let payload_raw: Option<String> = r.get(4)?;
                Ok(MaterialOssEntry {
                    path_key: r.get(0)?,
                    remote_url: r.get(1)?,
                    display_url: r.get(2)?,
                    updated_at: r.get(3)?,
                    payload: payload_raw.and_then(|s| serde_json::from_str(&s).ok()),
                })
            })
            .map_err(|e| format!("query: {e}"))?;
        let path_l = path.to_lowercase();
        for row in rows {
            let e = row.map_err(|e| format!("row: {e}"))?;
            if e.path_key.replace('\\', "/").to_lowercase() == path_l {
                return Ok(Some(e));
            }
        }
        Ok(None)
    })
}

#[tauri::command]
pub fn oss_index_db_material_lookup_by_display(
    state: State<OssIndexDbState>,
    kind: String,
    display_url: String,
) -> Result<Option<String>, String> {
    let kind = normalize_kind(&kind).to_string();
    let display = display_url
        .trim()
        .split('?')
        .next()
        .unwrap_or("")
        .to_string();
    if display.is_empty() {
        return Ok(None);
    }
    with_conn(&state, |conn| {
        conn.query_row(
            "SELECT remote_url FROM material_oss_index
             WHERE kind = ?1 AND display_url = ?2
             LIMIT 1",
            params![kind, display],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("lookup display: {e}"))
    })
}

#[tauri::command]
pub fn oss_index_db_material_load_kind(
    state: State<OssIndexDbState>,
    kind: String,
) -> Result<Vec<MaterialOssEntry>, String> {
    let kind = normalize_kind(&kind).to_string();
    with_conn(&state, |conn| {
        let mut stmt = conn
            .prepare(
                r#"
                SELECT path_key, remote_url, display_url, updated_at, payload
                FROM material_oss_index
                WHERE kind = ?1
                ORDER BY updated_at DESC
                "#,
            )
            .map_err(|e| format!("prepare: {e}"))?;
        let rows = stmt
            .query_map(params![kind], |r| {
                let payload_raw: Option<String> = r.get(4)?;
                Ok(MaterialOssEntry {
                    path_key: r.get(0)?,
                    remote_url: r.get(1)?,
                    display_url: r.get(2)?,
                    updated_at: r.get(3)?,
                    payload: payload_raw.and_then(|s| serde_json::from_str(&s).ok()),
                })
            })
            .map_err(|e| format!("query: {e}"))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| format!("row: {e}"))?);
        }
        Ok(out)
    })
}

#[tauri::command]
pub fn oss_index_db_path_exists(path: String) -> bool {
    Path::new(path.trim()).exists()
}

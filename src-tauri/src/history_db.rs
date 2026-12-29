//! 生产历史 SQLite：元数据按行存储，按本地/OSS 模式分页查询。
//! 媒体二进制不进库，只存 JSON payload 与索引列。

use crate::text_preview::{is_truncated_preview, truncate_to_preview};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

pub struct HistoryDbState(pub Mutex<Option<HistoryDbInner>>);

pub struct HistoryDbInner {
    conn: Connection,
    path: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryDbStatus {
    pub open: bool,
    pub path: Option<String>,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryDbPageResult {
    pub items: Vec<Value>,
    pub total: i64,
    pub offset: i64,
    pub limit: i64,
    pub has_more: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryUpsertItem {
    pub id: String,
    pub payload: Value,
    /// 1 = 本地缓存模式列表可见
    pub is_local: i64,
    /// 1 = 全局 OSS 模式列表可见
    pub is_oss: i64,
    pub item_type: String,
    pub status: String,
    pub sort_ts: i64,
    pub model_name: Option<String>,
    pub prompt_preview: Option<String>,
    pub prompt_full: Option<String>,
    pub source_node_id: Option<String>,
    pub asset_id: Option<String>,
}

fn default_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir: {e}"))?;
    // 与缓存目录约定一致：history/ 子目录，不裸放在根下
    let history_dir = dir.join("history");
    fs::create_dir_all(&history_dir).map_err(|e| format!("create history dir: {e}"))?;
    let nested = history_dir.join("history.sqlite");
    let bare = dir.join("history.sqlite");
    if !nested.exists() && bare.exists() {
        if let Err(e) = fs::rename(&bare, &nested) {
            log::warn!("[history_db] migrate bare sqlite failed: {e}");
        } else {
            for suffix in ["-wal", "-shm"] {
                let from = dir.join(format!("history.sqlite{suffix}"));
                let to = history_dir.join(format!("history.sqlite{suffix}"));
                if from.exists() {
                    let _ = fs::rename(&from, &to);
                }
            }
            log::info!("[history_db] migrated bare history.sqlite → history/");
        }
    }
    Ok(nested)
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

        CREATE TABLE IF NOT EXISTS history_items (
          id TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL,
          is_local INTEGER NOT NULL DEFAULT 0,
          is_oss INTEGER NOT NULL DEFAULT 0,
          item_type TEXT NOT NULL DEFAULT 'image',
          status TEXT NOT NULL DEFAULT 'completed',
          sort_ts INTEGER NOT NULL DEFAULT 0,
          model_name TEXT,
          prompt_preview TEXT,
          source_node_id TEXT,
          asset_id TEXT,
          updated_at INTEGER NOT NULL DEFAULT 0
        );

        CREATE INDEX IF NOT EXISTS idx_history_local_ts
          ON history_items(is_local, sort_ts DESC);
        CREATE INDEX IF NOT EXISTS idx_history_oss_ts
          ON history_items(is_oss, sort_ts DESC);
        CREATE INDEX IF NOT EXISTS idx_history_type_ts
          ON history_items(item_type, sort_ts DESC);
        CREATE INDEX IF NOT EXISTS idx_history_source_node
          ON history_items(source_node_id);

        CREATE TABLE IF NOT EXISTS sketch_ui_sources (
          node_id TEXT PRIMARY KEY NOT NULL,
          title TEXT NOT NULL,
          layer_name TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS history_prompts (
          id TEXT PRIMARY KEY NOT NULL,
          prompt_full TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS history_deleted_ids (
          id TEXT PRIMARY KEY NOT NULL,
          deleted_at INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS history_deleted_urls (
          url TEXT PRIMARY KEY NOT NULL,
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

/// 转义 LIKE 通配符，避免用户搜索含 % / _ 时误匹配（配合 ESCAPE '\' 使用）。
fn escape_like(q: &str) -> String {
    q.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

fn prefer_full_prompt(a: Option<&str>, b: Option<&str>) -> Option<String> {
    let a = a.map(str::trim).filter(|s| !s.is_empty());
    let b = b.map(str::trim).filter(|s| !s.is_empty());
    match (a, b) {
        (None, None) => None,
        (Some(x), None) => Some(x.to_string()),
        (None, Some(y)) => Some(y.to_string()),
        (Some(x), Some(y)) => {
            let x_prev = is_truncated_preview(x);
            let y_prev = is_truncated_preview(y);
            if x_prev && !y_prev {
                Some(y.to_string())
            } else if y_prev && !x_prev {
                Some(x.to_string())
            } else if y.len() > x.len() {
                Some(y.to_string())
            } else {
                Some(x.to_string())
            }
        }
    }
}

fn merge_payload(incoming: &Value, existing: Option<&str>) -> Value {
    let Some(raw) = existing else {
        return incoming.clone();
    };
    let Ok(existing_val) = serde_json::from_str::<Value>(raw) else {
        return incoming.clone();
    };
    let mut out = existing_val.clone();
    if let (Some(base), Some(inc)) = (out.as_object_mut(), incoming.as_object()) {
        for (k, v) in inc {
            // 空字符串一律不覆盖已有非空字段（稀疏 UPSERT 不得抹掉磁盘正文，与 null/空数组同策略）
            if v.is_string()
                && v.as_str().map(|s| s.is_empty()).unwrap_or(false)
                && base
                    .get(k)
                    .and_then(|x| x.as_str())
                    .map(|s| !s.is_empty())
                    .unwrap_or(false)
            {
                continue;
            }
            if k == "prompt" {
                let merged =
                    prefer_full_prompt(v.as_str(), base.get("prompt").and_then(|x| x.as_str()));
                if let Some(p) = merged {
                    base.insert(k.clone(), Value::String(p));
                }
                continue;
            }
            if v.is_null() {
                continue;
            }
            if v.is_array() && v.as_array().map(|a| a.is_empty()).unwrap_or(false) {
                continue;
            }
            base.insert(k.clone(), v.clone());
        }
        if base.contains_key("geminiVideoReceipt") && inc.get("status").and_then(Value::as_str) == Some("completed") {
            base.remove("errorMsg");
        }
    } else {
        out = incoming.clone();
    }
    out
}

/// 当 `history/history.sqlite` 为空、但缓存根仍有旧版 `history.sqlite` 时，把旧库条目合并进来。
/// 同时清掉会挡住恢复的墓碑（空库上误写的 tombstone 会导致云端/本地都空白）。
fn import_items_from_legacy_sqlite(conn: &Connection, legacy: &Path) -> Result<i64, String> {
    if !legacy.exists() {
        return Ok(0);
    }
    let legacy_str = legacy.to_string_lossy().to_string();
    conn.execute("ATTACH DATABASE ?1 AS legacy_hist", params![legacy_str])
        .map_err(|e| format!("attach legacy: {e}"))?;

    let import_result = (|| {
        let legacy_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM legacy_hist.history_items", [], |r| {
                r.get(0)
            })
            .map_err(|e| format!("legacy count: {e}"))?;
        if legacy_count <= 0 {
            return Ok(0_i64);
        }

        // 空库上的墓碑会把恢复出来的 id 全部滤掉
        conn.execute(
            "DELETE FROM history_deleted_ids WHERE id IN (SELECT id FROM legacy_hist.history_items)",
            [],
        )
        .map_err(|e| format!("clear tombstones: {e}"))?;

        conn.execute(
            r#"
            INSERT OR REPLACE INTO history_items(
              id, payload, is_local, is_oss, item_type, status, sort_ts,
              model_name, prompt_preview, source_node_id, asset_id, updated_at
            )
            SELECT
              id, payload, is_local, is_oss, item_type, status, sort_ts,
              model_name, prompt_preview, source_node_id, asset_id, updated_at
            FROM legacy_hist.history_items
            "#,
            [],
        )
        .map_err(|e| format!("import items: {e}"))?;

        // prompts 表列为 prompt_full；旧库若结构不同则忽略
        let _ = conn.execute(
            r#"
            INSERT OR REPLACE INTO history_prompts(id, prompt_full)
            SELECT id, prompt_full FROM legacy_hist.history_prompts
            WHERE IFNULL(prompt_full, '') != ''
            "#,
            [],
        );

        let new_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM history_items", [], |r| r.get(0))
            .map_err(|e| format!("count after import: {e}"))?;
        Ok(new_count)
    })();

    let _ = conn.execute("DETACH DATABASE legacy_hist", []);
    import_result
}

fn try_recover_empty_db_from_legacy(conn: &Connection, current_path: &Path) -> Result<i64, String> {
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM history_items", [], |r| r.get(0))
        .unwrap_or(0);
    if count > 0 {
        return Ok(count);
    }

    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(parent) = current_path.parent() {
        // .../history/history.sqlite → .../history.sqlite
        if parent
            .file_name()
            .and_then(|s| s.to_str())
            .map(|s| s.eq_ignore_ascii_case("history"))
            .unwrap_or(false)
        {
            if let Some(cache_root) = parent.parent() {
                candidates.push(cache_root.join("history.sqlite"));
            }
        }
        candidates.push(parent.join("history.sqlite"));
    }

    for legacy in candidates {
        if legacy == current_path {
            continue;
        }
        match import_items_from_legacy_sqlite(conn, &legacy) {
            Ok(n) if n > 0 => {
                log::info!(
                    "[history_db] recovered {} items from legacy {}",
                    n,
                    legacy.display()
                );
                return Ok(n);
            }
            Ok(_) => {}
            Err(e) => {
                log::warn!(
                    "[history_db] recover from {} failed: {}",
                    legacy.display(),
                    e
                );
            }
        }
    }
    Ok(0)
}

fn with_conn<F, T>(state: &HistoryDbState, f: F) -> Result<T, String>
where
    F: FnOnce(&Connection) -> Result<T, String>,
{
    let guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    let inner = guard
        .as_ref()
        .ok_or_else(|| "history db not open".to_string())?;
    f(&inner.conn)
}

fn with_conn_mut<F, T>(state: &HistoryDbState, f: F) -> Result<T, String>
where
    F: FnOnce(&mut HistoryDbInner) -> Result<T, String>,
{
    let mut guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    let inner = guard
        .as_mut()
        .ok_or_else(|| "history db not open".to_string())?;
    f(inner)
}

#[tauri::command]
pub fn history_db_open(
    app: AppHandle,
    state: State<HistoryDbState>,
    db_path: Option<String>,
) -> Result<HistoryDbStatus, String> {
    let path = resolve_db_path(&app, db_path)?;
    let mut guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    if let Some(inner) = guard.as_mut() {
        if inner.path == path {
            let mut count: i64 = inner
                .conn
                .query_row("SELECT COUNT(*) FROM history_items", [], |r| r.get(0))
                .unwrap_or(0);
            if count <= 0 {
                count = try_recover_empty_db_from_legacy(&inner.conn, &path).unwrap_or(0);
            }
            return Ok(HistoryDbStatus {
                open: true,
                path: Some(path.to_string_lossy().to_string()),
                count,
            });
        }
    }
    let conn = Connection::open(&path).map_err(|e| format!("open sqlite: {e}"))?;
    conn.busy_timeout(std::time::Duration::from_millis(8000))
        .map_err(|e| format!("busy_timeout: {e}"))?;
    init_schema(&conn)?;
    let mut count: i64 = conn
        .query_row("SELECT COUNT(*) FROM history_items", [], |r| r.get(0))
        .unwrap_or(0);
    if count <= 0 {
        count = try_recover_empty_db_from_legacy(&conn, &path).unwrap_or(0);
    }
    *guard = Some(HistoryDbInner {
        conn,
        path: path.clone(),
    });
    log::info!("[history_db] opened {} (count={})", path.display(), count);
    Ok(HistoryDbStatus {
        open: true,
        path: Some(path.to_string_lossy().to_string()),
        count,
    })
}

#[tauri::command]
pub fn history_db_status(state: State<HistoryDbState>) -> Result<HistoryDbStatus, String> {
    let guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    match guard.as_ref() {
        None => Ok(HistoryDbStatus {
            open: false,
            path: None,
            count: 0,
        }),
        Some(inner) => {
            let count: i64 = inner
                .conn
                .query_row("SELECT COUNT(*) FROM history_items", [], |r| r.get(0))
                .unwrap_or(0);
            Ok(HistoryDbStatus {
                open: true,
                path: Some(inner.path.to_string_lossy().to_string()),
                count,
            })
        }
    }
}

#[tauri::command]
pub fn history_db_get_meta(
    state: State<HistoryDbState>,
    key: String,
) -> Result<Option<String>, String> {
    with_conn(&state, |conn| {
        conn.query_row("SELECT value FROM meta WHERE key = ?1", params![key], |r| {
            r.get(0)
        })
        .optional()
        .map_err(|e| format!("get meta: {e}"))
    })
}

#[tauri::command]
pub fn history_db_set_meta(
    state: State<HistoryDbState>,
    key: String,
    value: String,
) -> Result<(), String> {
    with_conn(&state, |conn| {
        conn.execute(
            "INSERT INTO meta(key, value) VALUES(?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )
        .map_err(|e| format!("set meta: {e}"))?;
        Ok(())
    })
}

fn upsert_one(conn: &Connection, item: &HistoryUpsertItem) -> Result<(), String> {
    let id = item.id.trim();
    if id.is_empty() {
        return Ok(());
    }
    let existing: Option<String> = conn
        .query_row(
            "SELECT payload FROM history_items WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("read existing: {e}"))?;

    let mut merged = merge_payload(&item.payload, existing.as_deref());
    if item.item_type == "image" {
        if let Some(node) = item
            .source_node_id
            .as_deref()
            .or_else(|| merged.get("sourceNodeId").and_then(Value::as_str))
            .filter(|n| n.starts_with("sketch-ui-"))
        {
            let owned: bool = conn
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM sketch_ui_sources WHERE node_id=?1)",
                    [node],
                    |row| row.get(0),
                )
                .map_err(|e| e.to_string())?;
            if owned {
                // A late snapshot after a scoped clear must not resurrect a deleted image.
                if conn
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM history_deleted_ids WHERE id=?1)",
                        [id],
                        |row| row.get::<_, bool>(0),
                    )
                    .map_err(|e| e.to_string())?
                {
                    return Ok(());
                }
                merged["studioTool"] = Value::from("sketch-ui-psd");
            }
        }
    }
    let payload = serde_json::to_string(&merged).map_err(|e| format!("serialize payload: {e}"))?;

    let existing_prompt: Option<String> = conn
        .query_row(
            "SELECT prompt_full FROM history_prompts WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("read prompt: {e}"))?
        .or_else(|| {
            merged
                .get("prompt")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
        });

    let prompt_full = prefer_full_prompt(
        item.prompt_full.as_deref(),
        prefer_full_prompt(
            merged.get("prompt").and_then(|v| v.as_str()),
            existing_prompt.as_deref(),
        )
        .as_deref(),
    );

    let prompt_preview = item
        .prompt_preview
        .clone()
        .or_else(|| prompt_full.as_deref().map(truncate_to_preview));

    let ts = now_ms();
    conn.execute(
        r#"
        INSERT INTO history_items(
          id, payload, is_local, is_oss, item_type, status, sort_ts,
          model_name, prompt_preview, source_node_id, asset_id, updated_at
        ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
        ON CONFLICT(id) DO UPDATE SET
          payload = excluded.payload,
          is_local = excluded.is_local,
          is_oss = excluded.is_oss,
          item_type = excluded.item_type,
          status = excluded.status,
          sort_ts = excluded.sort_ts,
          model_name = COALESCE(NULLIF(excluded.model_name, ''), history_items.model_name),
          prompt_preview = COALESCE(NULLIF(excluded.prompt_preview, ''), history_items.prompt_preview),
          source_node_id = COALESCE(NULLIF(excluded.source_node_id, ''), history_items.source_node_id),
          asset_id = COALESCE(NULLIF(excluded.asset_id, ''), history_items.asset_id),
          updated_at = excluded.updated_at
        "#,
        params![
            id,
            payload,
            item.is_local,
            item.is_oss,
            item.item_type,
            item.status,
            item.sort_ts,
            item.model_name,
            prompt_preview,
            item.source_node_id,
            item.asset_id,
            ts,
        ],
    )
    .map_err(|e| format!("upsert item: {e}"))?;

    if let Some(full) = prompt_full {
        if !is_truncated_preview(&full) {
            conn.execute(
                r#"
                INSERT INTO history_prompts(id, prompt_full) VALUES(?1, ?2)
                ON CONFLICT(id) DO UPDATE SET prompt_full = excluded.prompt_full
                "#,
                params![id, full],
            )
            .map_err(|e| format!("upsert prompt: {e}"))?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn history_db_upsert(
    state: State<HistoryDbState>,
    items: Vec<HistoryUpsertItem>,
) -> Result<i64, String> {
    with_conn_mut(&state, |inner| {
        let tx = inner
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("begin tx: {e}"))?;
        let mut n = 0i64;
        for item in &items {
            upsert_one(&tx, item)?;
            n += 1;
        }
        tx.commit().map_err(|e| format!("commit: {e}"))?;
        Ok(n)
    })
}

#[tauri::command]
pub fn history_db_query_page(
    state: State<HistoryDbState>,
    storage_mode: String,
    offset: i64,
    limit: i64,
    media_type: Option<String>,
    search: Option<String>,
    teaching_only: Option<bool>,
) -> Result<HistoryDbPageResult, String> {
    let mode = storage_mode.trim().to_ascii_lowercase();
    let mode_col = if mode == "oss" { "is_oss" } else { "is_local" };
    let offset = offset.max(0);
    let limit = limit.clamp(1, 500);
    let media = media_type
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| matches!(s.as_str(), "image" | "video" | "audio" | "3d"));
    let search = search
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    with_conn(&state, |conn| {
        let mut where_sql =
            format!("{mode_col} = 1 AND id NOT IN (SELECT id FROM history_deleted_ids)");
        where_sql.push_str(teaching_filter(teaching_only));
        if media.is_some() {
            where_sql.push_str(" AND item_type = ?1");
        }
        let search_like = search.as_ref().map(|q| format!("%{}%", escape_like(q)));
        if search_like.is_some() {
            let idx = if media.is_some() { 2 } else { 1 };
            where_sql.push_str(&format!(
                " AND (IFNULL(prompt_preview,'') LIKE ?{idx} ESCAPE '\\' OR IFNULL(model_name,'') LIKE ?{idx} ESCAPE '\\' OR id LIKE ?{idx} ESCAPE '\\')"
            ));
        }

        let count_sql = format!("SELECT COUNT(*) FROM history_items WHERE {where_sql}");
        let total: i64 = match (media.as_deref(), search_like.as_deref()) {
            (Some(t), Some(like)) => conn.query_row(&count_sql, params![t, like], |r| r.get(0)),
            (Some(t), None) => conn.query_row(&count_sql, params![t], |r| r.get(0)),
            (None, Some(like)) => conn.query_row(&count_sql, params![like], |r| r.get(0)),
            (None, None) => conn.query_row(&count_sql, [], |r| r.get(0)),
        }
        .map_err(|e| format!("count: {e}"))?;

        let list_sql = format!(
            "SELECT payload FROM history_items WHERE {where_sql} ORDER BY sort_ts DESC, updated_at DESC LIMIT ? OFFSET ?"
        );
        let mut list_stmt = conn
            .prepare(&list_sql)
            .map_err(|e| format!("prepare list: {e}"))?;

        fn collect_payload_rows(mut rows: rusqlite::Rows<'_>) -> Result<Vec<Value>, String> {
            let mut items = Vec::new();
            while let Some(row) = rows.next().map_err(|e| format!("row: {e}"))? {
                let raw: String = row.get(0).map_err(|e| format!("get payload: {e}"))?;
                if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                    items.push(v);
                }
            }
            Ok(items)
        }

        let items = match (media.as_deref(), search_like.as_deref()) {
            (Some(t), Some(like)) => collect_payload_rows(
                list_stmt
                    .query(params![t, like, limit, offset])
                    .map_err(|e| format!("query: {e}"))?,
            )?,
            (Some(t), None) => collect_payload_rows(
                list_stmt
                    .query(params![t, limit, offset])
                    .map_err(|e| format!("query: {e}"))?,
            )?,
            (None, Some(like)) => collect_payload_rows(
                list_stmt
                    .query(params![like, limit, offset])
                    .map_err(|e| format!("query: {e}"))?,
            )?,
            (None, None) => collect_payload_rows(
                list_stmt
                    .query(params![limit, offset])
                    .map_err(|e| format!("query: {e}"))?,
            )?,
        };

        Ok(HistoryDbPageResult {
            has_more: offset + (items.len() as i64) < total,
            items,
            total,
            offset,
            limit,
        })
    })
}

#[tauri::command]
pub fn history_db_get_by_id(
    state: State<HistoryDbState>,
    id: String,
) -> Result<Option<Value>, String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Ok(None);
    }
    with_conn(&state, |conn| {
        let raw: Option<String> = conn
            .query_row(
                "SELECT payload FROM history_items WHERE id = ?1
                 AND id NOT IN (SELECT id FROM history_deleted_ids)",
                params![id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("get by id: {e}"))?;
        Ok(raw.and_then(|s| serde_json::from_str(&s).ok()))
    })
}

#[tauri::command]
pub fn history_db_get_prompt(
    state: State<HistoryDbState>,
    id: String,
) -> Result<Option<String>, String> {
    let id = id.trim().to_string();
    if id.is_empty() {
        return Ok(None);
    }
    with_conn(&state, |conn| {
        let from_table: Option<String> = conn
            .query_row(
                "SELECT prompt_full FROM history_prompts WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("get prompt: {e}"))?;
        if let Some(p) = from_table {
            if !p.trim().is_empty() {
                return Ok(Some(p));
            }
        }
        let from_payload: Option<String> = conn
            .query_row(
                "SELECT json_extract(payload, '$.prompt') FROM history_items WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("get prompt from payload: {e}"))?;
        Ok(from_payload.filter(|s| !s.trim().is_empty()))
    })
}

fn delete_ids_in_transaction(tx: &Connection, ids: &[String]) -> Result<i64, String> {
    let ts = now_ms();
    let mut n = 0i64;
    for id in ids {
        let id = id.trim();
        if id.is_empty() {
            continue;
        }
        tx.execute(
            "INSERT INTO history_deleted_ids(id, deleted_at) VALUES(?1, ?2)
                 ON CONFLICT(id) DO UPDATE SET deleted_at = excluded.deleted_at",
            params![id, ts],
        )
        .map_err(|e| format!("tombstone id: {e}"))?;
        tx.execute("DELETE FROM history_items WHERE id = ?1", params![id])
            .map_err(|e| format!("delete item: {e}"))?;
        tx.execute("DELETE FROM history_prompts WHERE id = ?1", params![id])
            .map_err(|e| format!("delete prompt: {e}"))?;
        n += 1;
    }
    Ok(n)
}

#[tauri::command]
pub fn history_db_delete_ids(
    state: State<HistoryDbState>,
    ids: Vec<String>,
) -> Result<i64, String> {
    with_conn_mut(&state, |inner| {
        let tx = inner
            .conn
            .unchecked_transaction()
            .map_err(|e| e.to_string())?;
        let n = delete_ids_in_transaction(&tx, &ids)?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(n)
    })
}

#[tauri::command]
pub fn history_db_register_sketch_source(
    state: State<HistoryDbState>,
    node_id: String,
    title: String,
    layer_name: String,
) -> Result<(), String> {
    with_conn(&state, |conn| {
        conn.execute(
            "INSERT OR IGNORE INTO sketch_ui_sources(node_id,title,layer_name) VALUES(?1,?2,?3)",
            params![node_id, title, layer_name],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    })
}

// The same production row serves both the global history and the tool, across local and OSS storage.
const SKETCH_IMAGES: &str = " FROM sketch_ui_sources s JOIN history_items h ON h.source_node_id=s.node_id
    WHERE h.item_type='image' AND h.status='completed' AND h.id NOT IN (SELECT id FROM history_deleted_ids)";

fn sketch_page(
    conn: &Connection,
    offset: i64,
    limit: i64,
    teaching: Option<bool>,
) -> Result<HistoryDbPageResult, String> {
    let scope = format!("{SKETCH_IMAGES}{}", teaching_filter(teaching));
    let total = conn
        .query_row(&format!("SELECT COUNT(*){scope}"), [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let mut stmt = conn.prepare(&format!("SELECT h.payload,s.title,s.layer_name{scope} ORDER BY h.sort_ts DESC,h.id DESC LIMIT ?1 OFFSET ?2")).map_err(|e| e.to_string())?;
    let mut rows = stmt
        .query(params![limit, offset])
        .map_err(|e| e.to_string())?;
    let mut items = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let mut value: Value =
            serde_json::from_str(&row.get::<_, String>(0).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
        value["sketchTitle"] = Value::from(row.get::<_, String>(1).map_err(|e| e.to_string())?);
        value["sketchLayer"] = Value::from(row.get::<_, String>(2).map_err(|e| e.to_string())?);
        items.push(value);
    }
    Ok(HistoryDbPageResult {
        items,
        total,
        offset,
        limit,
        has_more: offset + limit < total,
    })
}

#[tauri::command]
pub fn history_db_sketch_page(
    state: State<HistoryDbState>,
    offset: i64,
    limit: i64,
    teaching_only: Option<bool>,
) -> Result<HistoryDbPageResult, String> {
    with_conn(&state, |conn| {
        sketch_page(conn, offset.max(0), limit.clamp(1, 100), teaching_only)
    })
}

fn clear_sketch_images(conn: &Connection, teaching: Option<bool>) -> Result<Vec<String>, String> {
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let mut stmt = tx
        .prepare(&format!(
            "SELECT h.id{SKETCH_IMAGES}{}",
            teaching_filter(teaching)
        ))
        .map_err(|e| e.to_string())?;
    let ids = stmt
        .query_map([], |r| r.get(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<String>, _>>()
        .map_err(|e| e.to_string())?;
    drop(stmt);
    delete_ids_in_transaction(&tx, &ids)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(ids)
}

#[tauri::command]
pub fn history_db_clear_sketch_images(
    state: State<HistoryDbState>,
    teaching_only: Option<bool>,
) -> Result<Vec<String>, String> {
    with_conn_mut(&state, |inner| {
        clear_sketch_images(&inner.conn, teaching_only)
    })
}

#[tauri::command]
pub fn history_db_add_deleted_urls(
    state: State<HistoryDbState>,
    urls: Vec<String>,
) -> Result<i64, String> {
    with_conn(&state, |conn| {
        let ts = now_ms();
        let mut n = 0i64;
        for url in urls {
            let url = url.trim();
            if url.is_empty() {
                continue;
            }
            conn.execute(
                "INSERT INTO history_deleted_urls(url, deleted_at) VALUES(?1, ?2)
                 ON CONFLICT(url) DO UPDATE SET deleted_at = excluded.deleted_at",
                params![url, ts],
            )
            .map_err(|e| format!("tombstone url: {e}"))?;
            n += 1;
        }
        Ok(n)
    })
}

/// 仅写 ID 墓碑，不删除 history_items（供 LS→SQL 迁移；用户删除仍走 history_db_delete_ids）
#[tauri::command]
pub fn history_db_add_deleted_ids(
    state: State<HistoryDbState>,
    ids: Vec<String>,
) -> Result<i64, String> {
    with_conn(&state, |conn| {
        let ts = now_ms();
        let mut n = 0i64;
        for id in ids {
            let id = id.trim();
            if id.is_empty() {
                continue;
            }
            conn.execute(
                "INSERT INTO history_deleted_ids(id, deleted_at) VALUES(?1, ?2)
                 ON CONFLICT(id) DO UPDATE SET deleted_at = excluded.deleted_at",
                params![id, ts],
            )
            .map_err(|e| format!("tombstone id: {e}"))?;
            n += 1;
        }
        Ok(n)
    })
}

#[tauri::command]
pub fn history_db_remove_deleted_ids(
    state: State<HistoryDbState>,
    ids: Vec<String>,
) -> Result<i64, String> {
    with_conn(&state, |conn| {
        let mut n = 0i64;
        for id in ids {
            let id = id.trim();
            if id.is_empty() {
                continue;
            }
            n += conn
                .execute("DELETE FROM history_deleted_ids WHERE id = ?1", params![id])
                .map_err(|e| format!("remove tombstone: {e}"))? as i64;
        }
        Ok(n)
    })
}

#[tauri::command]
pub fn history_db_remove_deleted_urls(
    state: State<HistoryDbState>,
    urls: Vec<String>,
) -> Result<i64, String> {
    with_conn(&state, |conn| {
        let mut n = 0i64;
        for url in urls {
            let url = url.trim();
            if url.is_empty() {
                continue;
            }
            n += conn
                .execute(
                    "DELETE FROM history_deleted_urls WHERE url = ?1",
                    params![url],
                )
                .map_err(|e| format!("remove url tombstone: {e}"))? as i64;
        }
        Ok(n)
    })
}

#[tauri::command]
pub fn history_db_list_deleted_ids(state: State<HistoryDbState>) -> Result<Vec<String>, String> {
    with_conn(&state, |conn| {
        let mut stmt = conn
            .prepare("SELECT id FROM history_deleted_ids ORDER BY deleted_at ASC")
            .map_err(|e| format!("prepare deleted ids: {e}"))?;
        let rows = stmt
            .query_map([], |r| r.get(0))
            .map_err(|e| format!("query deleted ids: {e}"))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| format!("row: {e}"))?);
        }
        Ok(out)
    })
}

#[tauri::command]
pub fn history_db_list_deleted_urls(state: State<HistoryDbState>) -> Result<Vec<String>, String> {
    with_conn(&state, |conn| {
        let mut stmt = conn
            .prepare("SELECT url FROM history_deleted_urls ORDER BY deleted_at ASC")
            .map_err(|e| format!("prepare deleted urls: {e}"))?;
        let rows = stmt
            .query_map([], |r| r.get(0))
            .map_err(|e| format!("query deleted urls: {e}"))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| format!("row: {e}"))?);
        }
        Ok(out)
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPromptUpsert {
    pub id: String,
    pub prompt_full: String,
}

/// 按 id 写入全文提示词（预览不覆盖全文）
#[tauri::command]
pub fn history_db_upsert_prompts(
    state: State<HistoryDbState>,
    prompts: Vec<HistoryPromptUpsert>,
) -> Result<i64, String> {
    with_conn_mut(&state, |inner| {
        let tx = inner
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("begin tx: {e}"))?;
        let mut n = 0i64;
        for p in &prompts {
            let id = p.id.trim();
            let full = p.prompt_full.trim();
            if id.is_empty() || full.is_empty() || is_truncated_preview(full) {
                continue;
            }
            let existing: Option<String> = tx
                .query_row(
                    "SELECT prompt_full FROM history_prompts WHERE id = ?1",
                    params![id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| format!("read prompt: {e}"))?;
            let merged = prefer_full_prompt(Some(full), existing.as_deref());
            if let Some(next) = merged {
                if is_truncated_preview(&next) {
                    continue;
                }
                tx.execute(
                    r#"
                    INSERT INTO history_prompts(id, prompt_full) VALUES(?1, ?2)
                    ON CONFLICT(id) DO UPDATE SET prompt_full = excluded.prompt_full
                    "#,
                    params![id, next],
                )
                .map_err(|e| format!("upsert prompt: {e}"))?;
                n += 1;
            }
        }
        tx.commit().map_err(|e| format!("commit: {e}"))?;
        Ok(n)
    })
}

#[tauri::command]
pub fn history_db_is_deleted_id(state: State<HistoryDbState>, id: String) -> Result<bool, String> {
    with_conn(&state, |conn| {
        let n: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM history_deleted_ids WHERE id = ?1",
                params![id.trim()],
                |r| r.get(0),
            )
            .map_err(|e| format!("is deleted: {e}"))?;
        Ok(n > 0)
    })
}

fn collect_history_payload_urls(payload: &Value) -> Vec<String> {
    let Some(obj) = payload.as_object() else {
        return Vec::new();
    };
    let mut out: Vec<String> = Vec::new();
    const KEYS: [&str; 9] = [
        "url",
        "originalUrl",
        "_ossRemoteUrl",
        "_ossThumbnailUrl",
        "thumbnailUrl",
        "videoPosterUrl",
        "localCacheUrl",
        "audioUrl",
        "mjOriginalUrl",
    ];
    for key in KEYS {
        if let Some(s) = obj.get(key).and_then(|v| v.as_str()) {
            let t = s.trim();
            if !t.is_empty() {
                out.push(t.to_string());
            }
        }
    }
    for key in ["mjImages", "mjThumbnails"] {
        if let Some(arr) = obj.get(key).and_then(|v| v.as_array()) {
            for v in arr {
                if let Some(s) = v.as_str() {
                    let t = s.trim();
                    if !t.is_empty() {
                        out.push(t.to_string());
                    }
                }
            }
        }
    }
    out
}

/// 清掉「库里仍有行」的误标 ID / URL 墓碑（关面板冷压缩、找回活条目后 LS URL 墓碑回流）
#[tauri::command]
pub fn history_db_reconcile_live_tombstones(state: State<HistoryDbState>) -> Result<i64, String> {
    with_conn(&state, |conn| {
        let mut n = conn
            .execute(
                "DELETE FROM history_deleted_ids
                 WHERE id IN (SELECT id FROM history_items)",
                [],
            )
            .map_err(|e| format!("reconcile tombstones: {e}"))? as i64;

        let mut stmt = conn
            .prepare("SELECT payload FROM history_items")
            .map_err(|e| format!("prepare live payloads: {e}"))?;
        let payloads = stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|e| format!("query live payloads: {e}"))?;
        let mut live_urls: std::collections::HashSet<String> = std::collections::HashSet::new();
        for row in payloads {
            let raw = row.map_err(|e| format!("payload row: {e}"))?;
            if let Ok(value) = serde_json::from_str::<Value>(&raw) {
                for u in collect_history_payload_urls(&value) {
                    live_urls.insert(u);
                }
            }
        }
        drop(stmt);
        for url in live_urls {
            n += conn
                .execute(
                    "DELETE FROM history_deleted_urls WHERE url = ?1",
                    params![url],
                )
                .map_err(|e| format!("reconcile url tombstones: {e}"))? as i64;
        }
        Ok(n)
    })
}

fn mode_column(storage_mode: &str) -> &'static str {
    if storage_mode.trim().eq_ignore_ascii_case("oss") {
        "is_oss"
    } else {
        "is_local"
    }
}

fn teaching_filter(teaching_only: Option<bool>) -> &'static str {
    if teaching_only.unwrap_or(false) { " AND json_extract(payload, '$.teaching') = 1" } else { "" }
}

/// 清空某一存储模式下的全部历史行（写墓碑后删除），返回被删 id。
#[tauri::command]
pub fn history_db_clear_storage_mode(
    state: State<HistoryDbState>,
    storage_mode: String,
    teaching_only: Option<bool>,
) -> Result<Vec<String>, String> {
    let col = mode_column(&storage_mode);
    with_conn_mut(&state, |inner| {
        let tx = inner
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("begin tx: {e}"))?;
        let teaching = teaching_filter(teaching_only);
        let sql = format!("SELECT id FROM history_items WHERE {col} = 1{teaching}");
        let mut stmt = tx.prepare(&sql).map_err(|e| format!("prepare: {e}"))?;
        let ids: Vec<String> = stmt
            .query_map([], |r| r.get(0))
            .map_err(|e| format!("query: {e}"))?
            .filter_map(|r| r.ok())
            .collect();
        drop(stmt);
        let ts = now_ms();
        for id in &ids {
            tx.execute(
                "INSERT INTO history_deleted_ids(id, deleted_at) VALUES(?1, ?2)
                 ON CONFLICT(id) DO UPDATE SET deleted_at = excluded.deleted_at",
                params![id, ts],
            )
            .map_err(|e| format!("tombstone: {e}"))?;
            tx.execute("DELETE FROM history_prompts WHERE id = ?1", params![id])
                .map_err(|e| format!("delete prompt: {e}"))?;
            tx.execute("DELETE FROM history_items WHERE id = ?1", params![id])
                .map_err(|e| format!("delete item: {e}"))?;
        }
        tx.commit().map_err(|e| format!("commit: {e}"))?;
        Ok(ids)
    })
}

fn failed_payload_has_result(payload: &str) -> bool {
    let Ok(value) = serde_json::from_str::<Value>(payload) else {
        return false;
    };
    let has = |key: &str| value.get(key).and_then(|v| v.as_str()).is_some_and(|s| !s.trim().is_empty());
    ["url", "thumbnailUrl", "_ossRemoteUrl", "audioUrl"].iter().any(|k| has(k))
        || value.get("mjImages").and_then(|v| v.as_array()).is_some_and(|a| {
            a.iter().any(|u| u.as_str().is_some_and(|s| !s.trim().is_empty()))
        })
}

/// 删除某一存储模式下 status=failed 且没有生成结果的条目，返回被删 id。
#[tauri::command]
pub fn history_db_delete_failed_by_mode(
    state: State<HistoryDbState>,
    storage_mode: String,
    teaching_only: Option<bool>,
) -> Result<Vec<String>, String> {
    let col = mode_column(&storage_mode);
    with_conn_mut(&state, |inner| {
        let tx = inner
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("begin tx: {e}"))?;
        let teaching = teaching_filter(teaching_only);
        let sql = format!("SELECT id, payload FROM history_items WHERE {col} = 1 AND status = 'failed'{teaching}");
        let mut stmt = tx.prepare(&sql).map_err(|e| format!("prepare: {e}"))?;
        // 已有结果的条目（MCP 自动重发后成功、状态未回写）保留，避免连同视频缓存一起删掉
        let ids: Vec<String> = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| format!("query: {e}"))?
            .filter_map(|r| r.ok())
            .filter(|(_, payload)| !failed_payload_has_result(payload))
            .map(|(id, _)| id)
            .collect();
        drop(stmt);
        let ts = now_ms();
        for id in &ids {
            tx.execute(
                "INSERT INTO history_deleted_ids(id, deleted_at) VALUES(?1, ?2)
                 ON CONFLICT(id) DO UPDATE SET deleted_at = excluded.deleted_at",
                params![id, ts],
            )
            .map_err(|e| format!("tombstone: {e}"))?;
            tx.execute("DELETE FROM history_prompts WHERE id = ?1", params![id])
                .map_err(|e| format!("delete prompt: {e}"))?;
            tx.execute("DELETE FROM history_items WHERE id = ?1", params![id])
                .map_err(|e| format!("delete item: {e}"))?;
        }
        tx.commit().map_err(|e| format!("commit: {e}"))?;
        Ok(ids)
    })
}

/// 供迁移：库为空或强制时由前端灌入 JSON 全量。
#[tauri::command]
pub fn history_db_path_exists(path: String) -> bool {
    Path::new(path.trim()).exists()
}

#[cfg(test)]
mod teaching_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn sketch_images_share_production_rows_and_clear_only_finished_images() {
        let dir = std::env::temp_dir().join(format!(
            "atelier-sketch-history-{}.sqlite",
            uuid::Uuid::new_v4()
        ));
        let conn = Connection::open(&dir).unwrap();
        init_schema(&conn).unwrap();
        let node = "sketch-ui-n";
        conn.execute(
            "INSERT INTO sketch_ui_sources VALUES(?1,'副本','按钮')",
            [node],
        )
        .unwrap();
        let write = |conn: &Connection,
                     id: &str,
                     node: &str,
                     status: &str,
                     local: bool,
                     teach: bool| {
            let item = serde_json::from_value(json!({"id": id, "payload": {"id": id, "url": "https://example.test/shared.png",
                    "type": "image", "sourceNodeId": node, "teaching": teach}, "promptFull": "独立图层", "sourceNodeId": node,
                    "isLocal": local as i64, "isOss": (!local) as i64, "itemType": "image", "status": status, "sortTs": 5})).unwrap();
            upsert_one(conn, &item).unwrap();
        };
        write(&conn, "v1", node, "completed", true, false);
        write(&conn, "v1", node, "completed", true, false);
        write(&conn, "v2", node, "completed", false, true);
        write(&conn, "pending", node, "generating", true, false);
        write(&conn, "failed", node, "failed", true, false);
        write(&conn, "unrelated", "other", "completed", false, false);
        drop(conn);
        let conn = Connection::open(&dir).unwrap();
        let page = sketch_page(&conn, 0, 1, None).unwrap();
        assert_eq!((page.total, page.has_more), (2, true));
        assert_eq!(page.items[0]["sketchLayer"], "按钮");
        assert_eq!(page.items[0]["studioTool"], "sketch-ui-psd");
        assert_ne!(
            page.items[0]["id"],
            sketch_page(&conn, 1, 1, None).unwrap().items[0]["id"]
        );
        assert_eq!(clear_sketch_images(&conn, Some(true)).unwrap(), vec!["v2"]);
        assert_eq!(clear_sketch_images(&conn, None).unwrap(), vec!["v1"]);
        write(&conn, "v1", node, "completed", true, false);
        assert_eq!(sketch_page(&conn, 0, 24, None).unwrap().total, 0);
        for table in ["history_items", "history_prompts"] {
            assert_eq!(
                conn.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r
                    .get::<_, i64>(0))
                    .unwrap(),
                3
            );
        }
        assert_eq!(
            conn.query_row("SELECT count(*) FROM history_deleted_urls", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            0
        );
        write(&conn, "pending", node, "completed", true, false);
        assert_eq!(sketch_page(&conn, 0, 24, None).unwrap().total, 1);
        drop(conn);
        std::fs::remove_file(dir).unwrap();
    }

    #[test]
    fn pixel_optimize_history_keeps_source_palette_and_grid_after_sparse_updates() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"draft": {"mode": "palette", "source": {"assetId": "pixel-input", "width": 1024, "height": 1024},
            "template": {"assetId": "palette-input", "width": 32, "height": 32}, "options": {"paletteColors": 16, "metric": "lab"}},
            "palette": [[40, 70, 100], [200, 170, 120]], "grid": {"columns": 32, "rows": 32, "automatic": true}});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "pixel-optimize-task", "payload": {"id": "pixel-optimize-task", "studioTool": "pixel-optimize", "pixelOptimize": recipe, "_assetId": "optimized-original"},
            "assetId": "optimized-original", "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "pixel-optimize-task", "thumbnailUrl": "asset://localhost/thumbnails/optimized.webp"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE id = 'pixel-optimize-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["studioTool"], "pixel-optimize");
        assert_eq!(stored["pixelOptimize"], recipe);
        assert_eq!(stored["_assetId"], "optimized-original");
        assert_eq!(stored["thumbnailUrl"], "asset://localhost/thumbnails/optimized.webp");
    }

    #[test]
    fn image_matte_history_keeps_inputs_and_options_after_sparse_updates() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"draft": {"mode": "dual", "inputs": {"white": {"assetId": "white-original", "width": 1024, "height": 1024},
            "black": {"assetId": "black-original", "width": 1024, "height": 1024}}, "options": {"opacity": 62, "erosion": 1}}});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "matte-task", "payload": {"id": "matte-task", "studioTool": "image-matte", "imageMatte": recipe, "_assetId": "transparent-original"},
            "assetId": "transparent-original", "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "matte-task", "thumbnailUrl": "asset://localhost/thumbnails/matte.webp"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE id = 'matte-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["studioTool"], "image-matte");
        assert_eq!(stored["imageMatte"], recipe);
        assert_eq!(stored["_assetId"], "transparent-original");
        assert_eq!(stored["thumbnailUrl"], "asset://localhost/thumbnails/matte.webp");
    }

    #[test]
    fn map_stitch_history_keeps_collision_origin_and_previous_map_after_sparse_updates() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"draft": {"direction": "left", "band": 128, "split": 4,
            "document": {"media": {"assetId": "expanded-map"}, "offsetX": -128, "offsetY": 0, "marks": [{"kind": "rect", "erase": false, "x": 140, "y": 20, "width": 32, "height": 48}]},
            "previous": {"media": {"assetId": "original-map"}, "offsetX": 0, "offsetY": 0}}, "operation": "向左扩展", "seam": 8.2});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "map-task", "payload": {"id": "map-task", "studioTool": "map-stitch", "mapStitch": recipe, "_assetId": "expanded-map"},
            "assetId": "expanded-map", "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "map-task", "thumbnailUrl": "asset://localhost/thumbnails/map.webp"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE is_local = 1 AND item_type = 'image' AND id = 'map-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["studioTool"], "map-stitch");
        assert_eq!(stored["mapStitch"], recipe);
        assert_eq!(stored["_assetId"], "expanded-map");
        assert_eq!(stored["thumbnailUrl"], "asset://localhost/thumbnails/map.webp");
    }

    #[test]
    fn layer_composer_history_keeps_inputs_masks_and_layer_assets_after_sparse_updates() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"draft": {"inputs": {"character": {"media": {"assetId": "character-original"}, "columns": 3, "rows": 3}},
            "edits": {"2": {"weapon": {"x": 14, "rotation": 45}, "marks": [{"kind": "rect", "x": 4, "y": 6, "width": 8, "height": 10}]}}},
            "layers": {"character": {"assetId": "base-layer"}, "weapon": {"assetId": "weapon-layer"}, "effect": {"assetId": "effect-layer"}, "occlusion": {"assetId": "occlusion-layer"}, "composite": {"assetId": "composite-layer"}}});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "composer-task", "payload": {"id": "composer-task", "studioTool": "layer-composer", "layerComposer": recipe, "_assetId": "composite-layer"},
            "assetId": "composite-layer", "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "composer-task", "thumbnailUrl": "asset://localhost/thumbnails/composer.webp"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE is_local = 1 AND item_type = 'image' AND id = 'composer-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["studioTool"], "layer-composer");
        assert_eq!(stored["layerComposer"], recipe);
        assert_eq!(stored["_assetId"], "composite-layer");
        assert_eq!(stored["thumbnailUrl"], "asset://localhost/thumbnails/composer.webp");
    }

    #[test]
    fn spine_lab_history_keeps_parts_rig_and_keys_after_sparse_updates() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"project": {"name": "Spine test", "width": 640, "height": 640,
            "parts": [{"id": "body", "parent": null, "pivotX": 0, "pivotY": 12, "media": {"assetId": "body-original"}},
                {"id": "arm", "parent": "body", "media": {"assetId": "arm-original"}}],
            "clips": [{"id": "wave", "enabled": true, "tracks": {"arm": [{"time": 0.5, "x": 2, "y": -3, "angle": -80}]}}]},
            "clipId": "wave", "time": 0.5, "animate": true});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "spine-task", "payload": {"id": "spine-task", "studioTool": "spine-lab", "spineLab": recipe, "_assetId": "spine-pose"},
            "assetId": "spine-pose", "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "spine-task", "thumbnailUrl": "asset://localhost/thumbnails/spine.webp"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE is_local = 1 AND item_type = 'image' AND id = 'spine-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["studioTool"], "spine-lab");
        assert_eq!(stored["spineLab"], recipe);
        assert_eq!(stored["_assetId"], "spine-pose");
    }

    #[test]
    fn image_process_history_keeps_source_options_and_steps_after_sparse_updates() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"draft": {"mode": "fine", "source": {"assetId": "input-original", "width": 1024, "height": 768},
            "options": {"left": 12, "width": 256, "height": 256, "stroke": 2}}, "steps": [{"label": "内描边", "width": 256, "height": 256}]});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "process-task", "payload": {"id": "process-task", "studioTool": "image-process", "imageProcess": recipe, "_assetId": "output-original"},
            "assetId": "output-original", "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "process-task", "thumbnailUrl": "asset://localhost/thumbnails/process.webp"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE is_local = 1 AND item_type = 'image' AND id = 'process-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["studioTool"], "image-process");
        assert_eq!(stored["imageProcess"], recipe);
        assert_eq!(stored["_assetId"], "output-original");
        assert_eq!(stored["thumbnailUrl"], "asset://localhost/thumbnails/process.webp");
    }

    #[test]
    fn pixel_character_history_keeps_both_variants_after_sparse_updates() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"draft": {"description": "蓝衣旅行者", "reference": {"assetId": "identity-original"}},
            "original": {"url": "", "assetId": "raw-original"}, "processed": {"url": "", "assetId": "transparent-original"},
            "originalWidth": 1024, "originalHeight": 1024});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "pixel-task", "payload": {"id": "pixel-task", "studioTool": "pixel-character", "pixelCharacter": recipe, "_assetId": "transparent-original"},
            "assetId": "transparent-original", "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "pixel-task", "thumbnailUrl": "asset://localhost/thumbnails/pixel.webp"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE id = 'pixel-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["studioTool"], "pixel-character");
        assert_eq!(stored["pixelCharacter"], recipe);
        assert_eq!(stored["_assetId"], "transparent-original");
        assert_eq!(stored["thumbnailUrl"], "asset://localhost/thumbnails/pixel.webp");
    }

    #[test]
    fn character_actions_history_payload_survives_sparse_updates() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"batchId": "actions-batch", "actionId": "motion-005", "draft": {"description": "旅行者", "reference": {"assetId": "identity-original"}},
            "columns": 5, "rows": 6, "frames": [[{"x": 0, "y": 0, "width": 128, "height": 128}]]});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "actions-task", "payload": {"id": "actions-task", "studioTool": "character-actions", "characterActions": recipe, "_assetId": "atlas-original"},
            "assetId": "atlas-original", "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "actions-task", "thumbnailUrl": "asset://localhost/thumbnails/actions.webp"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE is_local = 1 AND item_type = 'image' AND id = 'actions-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["studioTool"], "character-actions");
        assert_eq!(stored["characterActions"], recipe);
        assert_eq!(stored["_assetId"], "atlas-original");
        assert_eq!(stored["thumbnailUrl"], "asset://localhost/thumbnails/actions.webp");
    }

    #[test]
    fn eight_directions_history_payload_survives_sparse_updates() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"draft": {"cellSize": 512, "description": "蓝色旅行者"},
            "cells": {"front": {"url": "", "assetId": "front-original", "thumbnailUrl": "asset://localhost/thumbnails/front.webp"}}, "warnings": []});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "directions-task", "payload": {"id": "directions-task", "studioTool": "eight-directions", "eightDirections": recipe, "_assetId": "sheet-original"},
            "assetId": "sheet-original", "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "directions-task", "thumbnailUrl": "asset://localhost/thumbnails/sheet.webp"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE is_local = 1 AND item_type = 'image' AND id = 'directions-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["studioTool"], "eight-directions");
        assert_eq!(stored["eightDirections"], recipe);
        assert_eq!(stored["_assetId"], "sheet-original");
        assert_eq!(stored["thumbnailUrl"], "asset://localhost/thumbnails/sheet.webp");
    }

    #[test]
    fn scene_history_payload_survives_sparse_updates() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"batchId": "scene-batch", "draft": {"view": "terraria", "style": "pixel", "description": "森林矿洞"}});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "scene-task", "payload": {"id": "scene-task", "studioTool": "scene-generation", "sceneGeneration": recipe,
                "originalUrl": "https://example.test/images/original.png", "_assetId": "scene-task"},
            "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "scene-task", "originalUrl": "", "thumbnailUrl": "asset://localhost/thumbnails/preview_scene.webp"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE is_local = 1 AND item_type = 'image' AND id = 'scene-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["studioTool"], "scene-generation");
        assert_eq!(stored["sceneGeneration"], recipe);
        assert_eq!(stored["originalUrl"], "https://example.test/images/original.png");
        assert_eq!(stored["thumbnailUrl"], "asset://localhost/thumbnails/preview_scene.webp");
    }

    #[test]
    fn video_frames_history_keeps_video_raw_frames_and_selection_after_sparse_updates() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"draft": {"source": {"assetId": "source-video", "duration": 3}, "options": {"fps": 4, "alignment": "union", "gap": 2}},
            "selected": [0, 2], "frames": [{"index": 0, "time": 0, "media": {"assetId": "raw-frame"}, "preview": "asset://localhost/thumbnails/pose.png"}]});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "video-frames-task", "payload": {"id": "video-frames-task", "studioTool": "video-frames", "videoFrames": recipe, "_assetId": "atlas-original"},
            "assetId": "atlas-original", "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "video-frames-task", "thumbnailUrl": "asset://localhost/thumbnails/atlas.png"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE is_local = 1 AND id = 'video-frames-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["videoFrames"], recipe);
        assert_eq!(stored["studioTool"], "video-frames");
        assert_eq!(stored["_assetId"], "atlas-original");
        assert_eq!(stored["thumbnailUrl"], "asset://localhost/thumbnails/atlas.png");
    }

    #[test]
    fn free_sequence_history_keeps_originals_timing_and_post_settings_after_sparse_updates() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"draft": {"reference": {"assetId": "identity-original"}, "description": "跳跃后挥剑", "duration": 3, "post": {"every": 5, "colors": 64}},
            "raw": {"assetId": "raw-atlas"}, "original": {"assetId": "provider-original"}, "digest": "sha256",
            "cells": [{"sourceIndex": 0, "delayMs": 830, "previewAssetId": "frame-thumb"}, {"sourceIndex": 5, "delayMs": 840}]});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "free-sequence-task", "payload": {"id": "free-sequence-task", "studioTool": "free-sequence", "freeSequence": recipe, "_assetId": "processed-atlas"},
            "assetId": "processed-atlas", "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "free-sequence-task", "thumbnailUrl": "asset://localhost/thumbnails/sequence.png"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE is_local = 1 AND id = 'free-sequence-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["freeSequence"], recipe);
        assert_eq!(stored["studioTool"], "free-sequence");
        assert_eq!(stored["_assetId"], "processed-atlas");
        assert_eq!(stored["thumbnailUrl"], "asset://localhost/thumbnails/sequence.png");
    }

    #[test]
    fn starter_character_history_keeps_original_and_six_sizes_after_sparse_updates() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let original = json!({"assetId": "starter-original", "width": 1024, "height": 1024});
        let draft = json!({"reference": {"assetId": "starter-reference"}, "description": "森林信使", "matte": {"color": "#00ff00", "tolerance": 30, "holes": true}});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "starter-task", "payload": {"id": "starter-task", "studioTool": "starter-character", "starterCharacter": {"original": original, "draft": draft, "variants": [], "batchId": "batch-one", "draw": 2}, "_assetId": "starter-original"},
            "assetId": "starter-original", "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        let variants: Vec<Value> = [16, 24, 32, 48, 64, 96].iter().map(|size| json!({"size": size, "media": {"assetId": format!("size-{}", size), "width": size / 2, "height": size}})).collect();
        item.payload = json!({"id": "starter-task", "starterCharacter": {"original": original, "draft": draft, "variants": variants, "batchId": "batch-one", "draw": 2}, "_assetId": "size-64"});
        item.asset_id = Some("size-64".to_string());
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "starter-task", "thumbnailUrl": "asset://localhost/thumbnails/starter.png"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE is_local = 1 AND id = 'starter-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["starterCharacter"]["original"], original);
        assert_eq!(stored["starterCharacter"]["draft"], draft);
        assert_eq!(stored["starterCharacter"]["variants"], json!(variants));
        assert_eq!(stored["starterCharacter"]["draw"], 2);
        assert_eq!(stored["_assetId"], "size-64");
        assert_eq!(stored["studioTool"], "starter-character");
    }

    #[test]
    fn tile_adjust_history_keeps_map_sources_and_both_relation_mappings_after_sparse_updates() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"draft": {"title": "岛屿瓦片", "width": 2, "height": 2, "tileSize": 32, "relation": "blob", "wrap": true, "cells": [0, 1, -1, 0],
            "terrains": [{"name": "草地", "source": {"assetId": "tileset-original"}, "cellSize": 16, "margin": 1, "gap": 2,
                "mapping": {"blob": {"3": {"cell": 17, "turns": 1, "flipX": true}}, "wang": {"1": {"cell": 2, "flipY": true}}}}, {"name": "沙地", "color": "#c8a46a"}]}});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "tile-adjust-task", "payload": {"id": "tile-adjust-task", "studioTool": "tile-adjust", "tileAdjust": recipe, "_assetId": "tile-map-original"},
            "assetId": "tile-map-original", "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "tile-adjust-task", "thumbnailUrl": "asset://localhost/thumbnails/tile-map.png"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE is_local = 1 AND id = 'tile-adjust-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["tileAdjust"], recipe);
        assert_eq!(stored["studioTool"], "tile-adjust");
        assert_eq!(stored["_assetId"], "tile-map-original");
        assert_eq!(stored["thumbnailUrl"], "asset://localhost/thumbnails/tile-map.png");
    }

    #[test]
    fn sprite_sheet_adjust_history_keeps_source_pixels_selection_and_edits_after_sparse_update() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"draft": {"source": {"assetId": "sprite-source", "width": 128, "height": 96}, "columns": 4, "rows": 3,
            "selected": [0, 2, 7], "shifts": {"2": {"x": 1, "y": -2}}, "marks": [{"x": 4, "y": 5, "radius": 1, "color": [100, 200, 50, 255], "frames": [0, 2]}],
            "frameEdges": {"left": -2, "top": 0, "right": -2, "bottom": 0}, "sheetEdges": {"left": 1, "top": 1, "right": 1, "bottom": 1},
            "layout": "max", "outputColumns": 6, "delay": 120, "scale": 2, "loop": true}});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "sprite-adjust-task", "payload": {"id": "sprite-adjust-task", "studioTool": "sprite-sheet-adjust", "spriteSheetAdjust": recipe, "_assetId": "sprite-atlas-original"},
            "assetId": "sprite-atlas-original", "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "sprite-adjust-task", "thumbnailUrl": "asset://localhost/thumbnails/sprite-atlas.png"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE is_local = 1 AND id = 'sprite-adjust-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["spriteSheetAdjust"], recipe);
        assert_eq!(stored["studioTool"], "sprite-sheet-adjust");
        assert_eq!(stored["_assetId"], "sprite-atlas-original");
        assert_eq!(stored["thumbnailUrl"], "asset://localhost/thumbnails/sprite-atlas.png");
    }

    #[test]
    fn gif_merge_history_keeps_source_gif_order_delays_and_preview_assets_after_sparse_update() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"draft": {"sources": [{"id": "gif-source", "kind": "gif", "count": 3, "media": {"assetId": "original-gif", "width": 64, "height": 64}}],
            "frames": [{"id": "b", "sourceId": "gif-source", "index": 2, "width": 64, "height": 64, "delay": 170, "previewAssetId": "frame-2-preview"}, {"id": "a", "sourceId": "gif-source", "index": 0, "width": 64, "height": 64, "delay": 90, "previewAssetId": "frame-0-preview"}],
            "columns": 2, "timing": "original", "repeat": 4, "scale": 2, "format": "gif"}});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "gif-merge-task", "payload": {"id": "gif-merge-task", "studioTool": "gif-merge", "gifMerge": recipe, "_assetId": "merged-animation"},
            "assetId": "merged-animation", "isLocal": 1, "isOss": 0, "itemType": "image", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "gif-merge-task", "thumbnailUrl": "asset://localhost/thumbnails/merged.gif.png"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE is_local = 1 AND id = 'gif-merge-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["gifMerge"], recipe);
        assert_eq!(stored["studioTool"], "gif-merge");
        assert_eq!(stored["_assetId"], "merged-animation");
        assert_eq!(stored["thumbnailUrl"], "asset://localhost/thumbnails/merged.gif.png");
    }

    #[test]
    fn hd2d_model_history_keeps_original_bundle_options_stats_and_model_identity_after_sparse_update() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let recipe = json!({"version": 1, "draft": {"source": {"model": {"assetId": "source-glb", "name": "house.glb"},
            "originals": [{"assetId": "original-gltf", "name": "house.gltf"}, {"assetId": "original-bin", "name": "mesh.bin"}]},
            "working": {"assetId": "edited-glb", "url": "", "name": "house.glb", "bytes": 18000},
            "options": {"simplify": true, "keepRatio": 0.5, "walls": true, "quantize": true, "textureSize": 1024}},
            "before": {"triangles": 512, "bytes": 25000}, "after": {"triangles": 128, "bytes": 9000}, "warnings": ["rig preserved"]});
        let mut item: HistoryUpsertItem = serde_json::from_value(json!({
            "id": "hd2d-task", "payload": {"id": "hd2d-task", "type": "3d", "studioTool": "hd2d-optimize", "threeDFormat": "glb", "hd2dOptimize": recipe, "_assetId": "optimized-glb"},
            "assetId": "optimized-glb", "isLocal": 1, "isOss": 0, "itemType": "3d", "status": "completed", "sortTs": 1
        })).unwrap();
        upsert_one(&conn, &item).unwrap();
        item.payload = json!({"id": "hd2d-task", "thumbnailUrl": "asset://localhost/thumbnails/model.png"});
        upsert_one(&conn, &item).unwrap();
        let raw: String = conn.query_row("SELECT payload FROM history_items WHERE is_local = 1 AND item_type = '3d' AND id = 'hd2d-task'", [], |row| row.get(0)).unwrap();
        let stored: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(stored["hd2dOptimize"], recipe);
        assert_eq!(stored["studioTool"], "hd2d-optimize");
        assert_eq!(stored["threeDFormat"], "glb");
        assert_eq!(stored["_assetId"], "optimized-glb");
        assert_eq!(stored["thumbnailUrl"], "asset://localhost/thumbnails/model.png");
    }

    #[test]
    fn teaching_pagination_sparse_updates_and_scoped_deletion_keep_ordinary_history() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        for (id, time, teaching) in [("lesson-old", 10, true), ("ordinary", 30, false), ("lesson-new", 20, true)] {
            let item: HistoryUpsertItem = serde_json::from_value(json!({
                "id": id, "payload": {"id": id, "teaching": teaching}, "isLocal": 1, "isOss": 0,
                "itemType": "image", "status": "failed", "sortTs": time
            })).unwrap();
            upsert_one(&conn, &item).unwrap();
        }
        let query = format!("SELECT id FROM history_items WHERE is_local = 1{} ORDER BY sort_ts DESC LIMIT 1 OFFSET 1", teaching_filter(Some(true)));
        let second: String = conn.query_row(&query, [], |row| row.get(0)).unwrap();
        assert_eq!(second, "lesson-old");
        let sparse = merge_payload(&json!({"status": "completed"}), Some(r#"{"id":"lesson-new","teaching":true}"#));
        assert_eq!(sparse["teaching"], true);
        let delete = format!("DELETE FROM history_items WHERE is_local = 1{}", teaching_filter(Some(true)));
        assert_eq!(conn.execute(&delete, []).unwrap(), 2);
        let remaining: String = conn.query_row("SELECT id FROM history_items", [], |row| row.get(0)).unwrap();
        assert_eq!(remaining, "ordinary");
        assert_eq!(teaching_filter(None), "");
        assert_eq!(teaching_filter(Some(false)), "");
    }

    #[test]
    fn listing_suite_reopens_queued_and_submitted_slots() {
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let path = std::env::temp_dir().join(format!("atelier-listing-suite-{stamp}.sqlite"));
        let recipe = json!({"batchId":"suite-1","order":0,"phase":"submitted",
            "group":{"id":"sku-1","name":"camera","images":[{"assetId":"camera-front"}],"selling":"compact"},
            "slot":{"key":"detail/poster/1/1464:600","kind":"detail","sceneId":"poster","ratio":"1464:600"},
            "settings":{"platform":"amazon","country":"US","language":"en","model":"gpt-image-2","resolution":"2K"},
            "promptOverride":"one image"});
        {
            let conn = Connection::open(&path).unwrap();
            init_schema(&conn).unwrap();
            for (id, metadata, remote) in [("sent", recipe.clone(), "provider-123"), ("queued", json!({
                "batchId":"suite-1","order":1,"phase":"queued","group":{"id":"sku-2"},
                "slot":{"key":"detail/poster/1/600:450","ratio":"600:450"}
            }), "")] {
                let row: HistoryUpsertItem = serde_json::from_value(json!({"id":id,
                    "payload":{"id":id,"studioTool":"batch-suite","listingSuite":metadata,"remoteTaskId":remote,"status":"generating"},
                    "isLocal":1,"isOss":0,"itemType":"image","status":"generating","sortTs":1})).unwrap();
                upsert_one(&conn, &row).unwrap();
            }
            let sparse: HistoryUpsertItem = serde_json::from_value(json!({"id":"sent",
                "payload":{"id":"sent","progress":45},"isLocal":1,"isOss":0,"itemType":"image","status":"generating","sortTs":1})).unwrap();
            upsert_one(&conn, &sparse).unwrap();
        }
        {
            let conn = Connection::open(&path).unwrap();
            let read = |id: &str| -> Value {
                let raw: String = conn.query_row("SELECT payload FROM history_items WHERE id = ?1", [id], |row| row.get(0)).unwrap();
                serde_json::from_str(&raw).unwrap()
            };
            let sent = read("sent");
            assert_eq!(sent["listingSuite"], recipe);
            assert_eq!(sent["remoteTaskId"], "provider-123");
            assert_eq!(sent["progress"], 45);
            assert_eq!(sent["studioTool"], "batch-suite");
            assert_eq!(read("queued")["listingSuite"]["phase"], "queued");
        }
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn commerce_recipe_survives_sql_reopen_and_sparse_updates() {
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let path = std::env::temp_dir().join(format!("atelier-commerce-{stamp}.sqlite"));
        let recipe = json!({"batchId":"batch-1","referenceIndex":1,"requestRatio":"3:2","resolution":"2K","phase":"rendering",
            "analysis":{"key":"analysis-v1","modelName":"vision-model","createdAt":1,
                "blueprint":{"layout":"上文下图","product":"中间","lighting":"左侧柔光","palette":"灰白","typography":"大标题","text":"无文字"}},
            "draft":{"products":[{"assetId":"product-original"}],"references":[{"assetId":"ref-0"},{"assetId":"ref-1"}],
                "country":"US","language":"zh","imageType":"a_plus","ratio":"970:600","model":"gpt-image-2","chatModel":"vision-model","chatGroup":"selected-channel","requirement":"保留版式"}});
        {
            let conn = Connection::open(&path).unwrap();
            init_schema(&conn).unwrap();
            let row: HistoryUpsertItem = serde_json::from_value(json!({"id":"commerce-result",
                "payload":{"id":"commerce-result","studioTool":"product-clone","commerce":recipe,"remoteTaskId":"provider-123","status":"generating"},
                "isLocal":1,"isOss":0,"itemType":"image","status":"generating","sortTs":1})).unwrap();
            upsert_one(&conn, &row).unwrap();
            let patch: HistoryUpsertItem = serde_json::from_value(json!({"id":"commerce-result",
                "payload":{"id":"commerce-result","status":"completed","_assetId":"result-original"},
                "isLocal":1,"isOss":0,"itemType":"image","status":"completed","sortTs":1})).unwrap();
            upsert_one(&conn, &patch).unwrap();
        }
        {
            let conn = Connection::open(&path).unwrap();
            let raw: String = conn.query_row("SELECT payload FROM history_items WHERE id = 'commerce-result'", [], |row| row.get(0)).unwrap();
            let restored: Value = serde_json::from_str(&raw).unwrap();
            assert_eq!(restored["commerce"], recipe);
            assert_eq!(restored["remoteTaskId"], "provider-123");
            assert_eq!(restored["_assetId"], "result-original");
            assert_eq!(restored["studioTool"], "product-clone");
        }
        let _ = std::fs::remove_file(path);
    }
}

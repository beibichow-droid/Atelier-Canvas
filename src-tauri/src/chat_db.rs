//! Chat 会话 SQLite：会话索引 + 消息按行存储。
//! 媒体二进制不进库（继续走 assetStore / 本地缓存）；JSON 仍可双写兼容。

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
#[path = "chat_context_files.rs"]
mod context_files;

pub struct ChatDbState(pub Mutex<Option<ChatDbInner>>);

pub struct ChatDbInner {
    conn: Connection,
    path: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatDbStatus {
    pub open: bool,
    pub path: Option<String>,
    pub session_count: i64,
    pub message_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSessionIndexRow {
    pub id: String,
    pub title: String,
    pub mode: String,
    pub sort_ts: i64,
    pub message_count: i64,
    pub metadata: Option<Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessageUpsert {
    pub id: String,
    pub role: String,
    pub sort_ts: i64,
    pub payload: Value,
    pub content_preview: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSessionUpsert {
    pub id: String,
    pub title: String,
    pub mode: String,
    pub sort_ts: i64,
    /// true：用 messages 覆盖该会话全部消息（可为空数组表示清空）
    pub replace_messages: bool,
    pub messages: Vec<ChatMessageUpsert>,
    pub metadata: Option<Value>,
}

fn default_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir: {e}"))?;
    let chat_dir = dir.join("Chat");
    fs::create_dir_all(&chat_dir).map_err(|e| format!("create Chat dir: {e}"))?;
    Ok(chat_dir.join("chat.sqlite"))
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

        CREATE TABLE IF NOT EXISTS chat_sessions (
          id TEXT PRIMARY KEY NOT NULL,
          title TEXT NOT NULL DEFAULT '新对话',
          mode TEXT NOT NULL DEFAULT 'normal',
          sort_ts INTEGER NOT NULL DEFAULT 0,
          message_count INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL DEFAULT 0
        );

        CREATE INDEX IF NOT EXISTS idx_chat_sessions_sort
          ON chat_sessions(sort_ts DESC);

        CREATE TABLE IF NOT EXISTS chat_messages (
          id TEXT PRIMARY KEY NOT NULL,
          session_id TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'user',
          sort_ts INTEGER NOT NULL DEFAULT 0,
          payload TEXT NOT NULL,
          content_preview TEXT,
          updated_at INTEGER NOT NULL DEFAULT 0,
          FOREIGN KEY(session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_chat_messages_session_ts
          ON chat_messages(session_id, sort_ts ASC);
        CREATE TABLE IF NOT EXISTS chat_session_context (
          session_id TEXT PRIMARY KEY NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
          metadata TEXT,
          revision INTEGER NOT NULL DEFAULT 1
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

fn with_conn<F, T>(state: &ChatDbState, f: F) -> Result<T, String>
where
    F: FnOnce(&Connection) -> Result<T, String>,
{
    let guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    let inner = guard
        .as_ref()
        .ok_or_else(|| "chat db not open".to_string())?;
    f(&inner.conn)
}

fn with_conn_mut<F, T>(state: &ChatDbState, f: F) -> Result<T, String>
where
    F: FnOnce(&mut ChatDbInner) -> Result<T, String>,
{
    let mut guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    let inner = guard
        .as_mut()
        .ok_or_else(|| "chat db not open".to_string())?;
    f(inner)
}

fn status_of(conn: &Connection, path: &Path) -> Result<ChatDbStatus, String> {
    let session_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM chat_sessions", [], |r| r.get(0))
        .unwrap_or(0);
    let message_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM chat_messages", [], |r| r.get(0))
        .unwrap_or(0);
    Ok(ChatDbStatus {
        open: true,
        path: Some(path.to_string_lossy().to_string()),
        session_count,
        message_count,
    })
}

#[tauri::command]
pub fn chat_db_open(
    app: AppHandle,
    state: State<ChatDbState>,
    db_path: Option<String>,
) -> Result<ChatDbStatus, String> {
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
    *guard = Some(ChatDbInner {
        conn,
        path: path.clone(),
    });
    log::info!(
        "[chat_db] opened {} (sessions={}, messages={})",
        path.display(),
        st.session_count,
        st.message_count
    );
    Ok(st)
}

#[tauri::command]
pub fn chat_db_status(state: State<ChatDbState>) -> Result<ChatDbStatus, String> {
    let guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    let inner = guard
        .as_ref()
        .ok_or_else(|| "chat db not open".to_string())?;
    status_of(&inner.conn, &inner.path)
}

#[tauri::command]
pub fn chat_db_get_meta(state: State<ChatDbState>, key: String) -> Result<Option<String>, String> {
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
pub fn chat_db_set_meta(
    state: State<ChatDbState>,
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

fn upsert_one_session(conn: &Connection, item: &ChatSessionUpsert) -> Result<(), String> {
    let id = item.id.trim();
    if id.is_empty() {
        return Ok(());
    }
    let ts = now_ms();
    let title = if item.title.trim().is_empty() {
        "新对话"
    } else {
        item.title.trim()
    };
    let mode = match item.mode.trim() {
        "skill" => "skill",
        "agent" => "agent",
        "local-skill" => "local-skill",
        _ => "normal",
    };
    // 新建且未带 sort_ts 时用 now；更新时 sort_ts<=0 必须保留原值，
    // 否则空壳/无 timestamp 的 flush 会把全部会话刷成「刚刚」。
    let sort_ts_insert = if item.sort_ts > 0 { item.sort_ts } else { ts };
    let sort_ts_update = item.sort_ts;

    // 先确保会话行存在，再写消息（外键）
    conn.execute(
        r#"
        INSERT INTO chat_sessions(id, title, mode, sort_ts, message_count, updated_at)
        VALUES(?1, ?2, ?3, ?4, 0, ?5)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          mode = excluded.mode,
          sort_ts = CASE
            WHEN ?6 > 0 THEN ?6
            ELSE chat_sessions.sort_ts
          END,
          updated_at = excluded.updated_at
        "#,
        params![id, title, mode, sort_ts_insert, ts, sort_ts_update],
    )
    .map_err(|e| format!("upsert session: {e}"))?;
    let metadata = item.metadata.as_ref().map(serde_json::to_string).transpose()
        .map_err(|e| format!("session metadata: {e}"))?;
    conn.execute("INSERT INTO chat_session_context(session_id, metadata, revision) VALUES(?1, ?2, 1)
        ON CONFLICT(session_id) DO UPDATE SET
        metadata = COALESCE(excluded.metadata, chat_session_context.metadata),
        revision = chat_session_context.revision + 1", params![id, metadata])
        .map_err(|e| format!("upsert context: {e}"))?;

    if item.replace_messages {
        conn.execute(
            "DELETE FROM chat_messages WHERE session_id = ?1",
            params![id],
        )
        .map_err(|e| format!("clear messages: {e}"))?;
        for m in &item.messages {
            let mid = m.id.trim();
            if mid.is_empty() {
                continue;
            }
            let payload =
                serde_json::to_string(&m.payload).map_err(|e| format!("payload json: {e}"))?;
            let preview = m
                .content_preview
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(crate::text_preview::truncate_to_preview);
            let mts = if m.sort_ts > 0 { m.sort_ts } else { ts };
            conn.execute(
                r#"
                INSERT INTO chat_messages(id, session_id, role, sort_ts, payload, content_preview, updated_at)
                VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)
                ON CONFLICT(id) DO UPDATE SET
                  session_id = excluded.session_id,
                  role = excluded.role,
                  sort_ts = excluded.sort_ts,
                  payload = excluded.payload,
                  content_preview = excluded.content_preview,
                  updated_at = excluded.updated_at
                "#,
                params![mid, id, m.role.trim(), mts, payload, preview, ts],
            )
            .map_err(|e| format!("upsert message: {e}"))?;
        }
    }

    let msg_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM chat_messages WHERE session_id = ?1",
            params![id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    conn.execute(
        "UPDATE chat_sessions SET message_count = ?1, updated_at = ?2 WHERE id = ?3",
        params![msg_count, ts, id],
    )
    .map_err(|e| format!("update message_count: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn chat_db_upsert_sessions(
    state: State<ChatDbState>,
    sessions: Vec<ChatSessionUpsert>,
) -> Result<i64, String> {
    with_conn_mut(&state, |inner| {
        let tx = inner
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("begin tx: {e}"))?;
        let mut n = 0_i64;
        for s in &sessions {
            upsert_one_session(&tx, s)?;
            n += 1;
        }
        tx.commit().map_err(|e| format!("commit: {e}"))?;
        for session in &sessions {
            if session.replace_messages {
                context_files::load(&inner.conn, &inner.path, &session.id)?;
            }
        }
        Ok(n)
    })
}

/// 全量替换：迁移 JSON 时用（先清空再写入）
#[tauri::command]
pub fn chat_db_replace_all_sessions(
    state: State<ChatDbState>,
    mut sessions: Vec<ChatSessionUpsert>,
) -> Result<i64, String> {
    with_conn_mut(&state, |inner| {
        let tx = inner
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("begin tx: {e}"))?;
        tx.execute("DELETE FROM chat_messages", [])
            .map_err(|e| format!("clear messages: {e}"))?;
        tx.execute("DELETE FROM chat_sessions", [])
            .map_err(|e| format!("clear sessions: {e}"))?;
        let mut n = 0_i64;
        for s in &mut sessions {
            s.replace_messages = true;
            upsert_one_session(&tx, &s)?;
            n += 1;
        }
        tx.commit().map_err(|e| format!("commit: {e}"))?;
        for session in &sessions {
            context_files::load(&inner.conn, &inner.path, &session.id)?;
        }
        Ok(n)
    })
}

#[tauri::command]
pub fn chat_db_list_sessions(
    state: State<ChatDbState>,
) -> Result<Vec<ChatSessionIndexRow>, String> {
    with_conn(&state, |conn| {
        let mut stmt = conn
            .prepare(
                // 活动时间优先取消息 MAX(updated_at)：历史上 sort_ts 曾被空壳 flush 刷成 now，
                // 消息行的 updated_at 对未再改写的会话更能反映真实先后。
                r#"
                SELECT id, title, mode,
                  COALESCE(
                    (
                      SELECT MAX(m.updated_at)
                      FROM chat_messages m
                      WHERE m.session_id = chat_sessions.id
                        AND m.updated_at > 1000000000000
                    ),
                    sort_ts
                  ) AS activity_ts,
                  message_count,
                  (SELECT metadata FROM chat_session_context c WHERE c.session_id = chat_sessions.id)
                FROM chat_sessions
                ORDER BY activity_ts DESC
                "#,
            )
            .map_err(|e| format!("prepare list: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ChatSessionIndexRow {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    mode: r.get(2)?,
                    sort_ts: r.get(3)?,
                    message_count: r.get(4)?,
                    metadata: r.get::<_, Option<String>>(5)?.and_then(|raw| serde_json::from_str(&raw).ok()),
                })
            })
            .map_err(|e| format!("query list: {e}"))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| format!("row: {e}"))?);
        }
        Ok(out)
    })
}

#[tauri::command]
pub fn chat_db_get_session_messages(
    state: State<ChatDbState>,
    session_id: String,
    scope: Option<ChatSessionScope>,
    offset: i64,
    limit: i64,
) -> Result<Vec<Value>, String> {
    let sid = session_id.trim().to_string();
    if sid.is_empty() {
        return Ok(vec![]);
    }
    let offset = offset.max(0);
    let limit = limit.clamp(1, 2000);
    with_conn(&state, |conn| {
        validate_session_scope(conn, &sid, scope.as_ref())?;
        let mut stmt = conn
            .prepare(
                "SELECT payload FROM chat_messages
                 WHERE session_id = ?1
                 ORDER BY sort_ts ASC
                 LIMIT ?2 OFFSET ?3",
            )
            .map_err(|e| format!("prepare messages: {e}"))?;
        let rows = stmt
            .query_map(params![sid, limit, offset], |r| {
                let raw: String = r.get(0)?;
                Ok(raw)
            })
            .map_err(|e| format!("query messages: {e}"))?;
        let mut out = Vec::new();
        for row in rows {
            let raw = row.map_err(|e| format!("row: {e}"))?;
            if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                out.push(v);
            }
        }
        Ok(out)
    })
}

#[tauri::command]
pub fn chat_db_load_all_sessions(state: State<ChatDbState>) -> Result<Vec<Value>, String> {
    with_conn(&state, |conn| {
        let mut sess_stmt = conn
            .prepare("SELECT s.id, s.title, s.mode, c.metadata FROM chat_sessions s LEFT JOIN chat_session_context c ON c.session_id = s.id ORDER BY s.sort_ts DESC")
            .map_err(|e| format!("prepare sessions: {e}"))?;
        let sessions: Vec<(String, String, String, Option<String>)> = sess_stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .map_err(|e| format!("query sessions: {e}"))?
            .filter_map(|r| r.ok())
            .collect();

        let mut msg_stmt = conn
            .prepare(
                "SELECT payload FROM chat_messages
                 WHERE session_id = ?1
                 ORDER BY sort_ts ASC",
            )
            .map_err(|e| format!("prepare msgs: {e}"))?;

        let mut out = Vec::new();
        for (id, title, mode, metadata) in sessions {
            let mut messages = Vec::new();
            let rows = msg_stmt
                .query_map(params![id], |r| {
                    let raw: String = r.get(0)?;
                    Ok(raw)
                })
                .map_err(|e| format!("query msgs: {e}"))?;
            for row in rows {
                let raw = row.map_err(|e| format!("msg row: {e}"))?;
                if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                    messages.push(v);
                }
            }
            let mut session = metadata.and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                .filter(Value::is_object).unwrap_or_else(|| serde_json::json!({}));
            session["id"] = serde_json::json!(id);
            session["title"] = serde_json::json!(title);
            session["mode"] = serde_json::json!(mode);
            session["messages"] = serde_json::json!(messages);
            out.push(session);
        }
        Ok(out)
    })
}

#[tauri::command]
pub fn chat_db_delete_sessions(state: State<ChatDbState>, ids: Vec<String>) -> Result<i64, String> {
    let cleaned: Vec<String> = ids
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if cleaned.is_empty() {
        return Ok(0);
    }
    with_conn_mut(&state, |inner| {
        let tx = inner
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("begin tx: {e}"))?;
        let mut n = 0_i64;
        for id in &cleaned {
            tx.execute(
                "DELETE FROM chat_messages WHERE session_id = ?1",
                params![id],
            )
            .map_err(|e| format!("delete msgs: {e}"))?;
            let c = tx
                .execute("DELETE FROM chat_sessions WHERE id = ?1", params![id])
                .map_err(|e| format!("delete session: {e}"))?;
            n += c as i64;
        }
        tx.commit().map_err(|e| format!("commit: {e}"))?;
        for id in &cleaned { context_files::remove(&inner.path, id)?; }
        Ok(n)
    })
}

#[tauri::command]
pub fn chat_db_sync_session_ids(
    state: State<ChatDbState>,
    keep_ids: Vec<String>,
) -> Result<i64, String> {
    let keep: Vec<String> = keep_ids
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    with_conn_mut(&state, |inner| {
        let existing: Vec<String> = {
            let mut stmt = inner
                .conn
                .prepare("SELECT id FROM chat_sessions")
                .map_err(|e| format!("prepare: {e}"))?;
            let rows = stmt
                .query_map([], |r| r.get(0))
                .map_err(|e| format!("query: {e}"))?;
            let collected: Vec<String> = rows.filter_map(|r| r.ok()).collect();
            collected
        };
        let keep_set: std::collections::HashSet<&str> = keep.iter().map(|s| s.as_str()).collect();
        let to_delete: Vec<String> = existing
            .into_iter()
            .filter(|id| !keep_set.contains(id.as_str()))
            .collect();
        if to_delete.is_empty() {
            return Ok(0);
        }
        let tx = inner
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("begin tx: {e}"))?;
        let mut n = 0_i64;
        for id in &to_delete {
            tx.execute(
                "DELETE FROM chat_messages WHERE session_id = ?1",
                params![id],
            )
            .map_err(|e| format!("delete msgs: {e}"))?;
            n += tx
                .execute("DELETE FROM chat_sessions WHERE id = ?1", params![id])
                .map_err(|e| format!("delete session: {e}"))? as i64;
        }
        tx.commit().map_err(|e| format!("commit: {e}"))?;
        for id in &to_delete { context_files::remove(&inner.path, id)?; }
        Ok(n)
    })
}

#[tauri::command]
pub fn chat_db_path_exists(path: String) -> bool {
    Path::new(path.trim()).exists()
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSessionScope { project_id: Option<String> }

fn validate_session_scope(conn: &Connection, id: &str, scope: Option<&ChatSessionScope>) -> Result<(), String> {
    let Some(scope) = scope else { return Ok(()); }; // Export/maintenance APIs can read the full archive.
    let raw: Option<String> = conn.query_row("SELECT metadata FROM chat_session_context WHERE session_id = ?1", params![id], |row| row.get(0)).optional().map_err(|e| e.to_string())?.flatten();
    let stored: Option<Value> = raw.and_then(|raw| serde_json::from_str(&raw).ok());
    let project = stored.as_ref().and_then(|metadata| metadata.get("projectId")).and_then(Value::as_str);
    if project != scope.project_id.as_deref() { return Err("session belongs to another canvas".into()); }
    Ok(())
}

#[tauri::command]
pub fn chat_db_load_session_context(state: State<ChatDbState>, session_id: String, scope: Option<ChatSessionScope>) -> Result<Value, String> {
    with_conn_mut(&state, |inner| {
        validate_session_scope(&inner.conn, session_id.trim(), scope.as_ref())?;
        context_files::load(&inner.conn, &inner.path, session_id.trim())
    })
}

#[cfg(test)]
mod scope_tests {
    use super::*;
    #[test]
    fn context_scope_rejects_other_canvas_and_preserves_unassigned_archive() {
        let conn = Connection::open_in_memory().unwrap(); init_schema(&conn).unwrap();
        conn.execute("INSERT INTO chat_sessions(id,title,mode) VALUES ('owned','same','normal')", []).unwrap();
        conn.execute("INSERT INTO chat_session_context(session_id,metadata) VALUES ('owned',?1)", params![r#"{"projectId":"a"}"#]).unwrap();
        let a = ChatSessionScope { project_id: Some("a".into()) }; let b = ChatSessionScope { project_id: Some("b".into()) }; let legacy = ChatSessionScope { project_id: None };
        assert!(validate_session_scope(&conn, "owned", Some(&a)).is_ok());
        assert!(validate_session_scope(&conn, "owned", Some(&b)).is_err());
        assert!(validate_session_scope(&conn, "owned", Some(&legacy)).is_err());
        assert!(validate_session_scope(&conn, "owned", None).is_ok());
        assert!(validate_session_scope(&conn, "missing", Some(&a)).is_err());
    }
}

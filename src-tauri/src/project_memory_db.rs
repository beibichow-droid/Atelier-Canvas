//! 项目/个人记忆 SQLite。
//! 记忆正文以规范化 JSON 快照保存，使用记录独立按行存储，便于后续治理与审计。

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

pub struct ProjectMemoryDbState(pub Mutex<Option<ProjectMemoryDbInner>>);

pub struct ProjectMemoryDbInner {
    conn: Connection,
    path: PathBuf,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectMemoryDbStatus {
    pub open: bool,
    pub path: String,
    pub usage_count: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectMemoryUsageInput {
    pub id: String,
    pub memory_id: String,
    pub project_id: Option<String>,
    pub agent: String,
    pub run_id: Option<String>,
    pub query: Option<String>,
    pub used_at: i64,
}

fn default_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir: {e}"))?;
    let memory_dir = dir.join("Memory");
    fs::create_dir_all(&memory_dir).map_err(|e| format!("create Memory dir: {e}"))?;
    Ok(memory_dir.join("project-memory.sqlite"))
}

fn resolve_db_path(app: &AppHandle, db_path: Option<String>) -> Result<PathBuf, String> {
    if let Some(raw) = db_path {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            let path = PathBuf::from(trimmed);
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("create db parent: {e}"))?;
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

        CREATE TABLE IF NOT EXISTS project_memory_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          payload TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS project_memory_usage (
          id TEXT PRIMARY KEY NOT NULL,
          memory_id TEXT NOT NULL,
          project_id TEXT,
          agent TEXT NOT NULL,
          run_id TEXT,
          query_text TEXT,
          used_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_project_memory_usage_memory
          ON project_memory_usage(memory_id, used_at DESC);
        CREATE INDEX IF NOT EXISTS idx_project_memory_usage_run
          ON project_memory_usage(run_id, used_at DESC);
        "#,
    )
    .map_err(|e| format!("init project memory schema: {e}"))
}

fn with_conn<F, T>(state: &ProjectMemoryDbState, f: F) -> Result<T, String>
where
    F: FnOnce(&Connection) -> Result<T, String>,
{
    let guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    let inner = guard
        .as_ref()
        .ok_or_else(|| "project memory db not open".to_string())?;
    f(&inner.conn)
}

#[tauri::command]
pub fn project_memory_db_open(
    app: AppHandle,
    state: State<ProjectMemoryDbState>,
    db_path: Option<String>,
) -> Result<ProjectMemoryDbStatus, String> {
    let path = resolve_db_path(&app, db_path)?;
    let mut guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    if guard.as_ref().map(|inner| inner.path.as_path()) != Some(path.as_path()) {
        let conn =
            Connection::open(&path).map_err(|e| format!("open project memory sqlite: {e}"))?;
        conn.busy_timeout(std::time::Duration::from_millis(8000))
            .map_err(|e| format!("busy_timeout: {e}"))?;
        init_schema(&conn)?;
        *guard = Some(ProjectMemoryDbInner {
            conn,
            path: path.clone(),
        });
    }
    let usage_count = guard
        .as_ref()
        .and_then(|inner| {
            inner
                .conn
                .query_row("SELECT COUNT(*) FROM project_memory_usage", [], |row| {
                    row.get(0)
                })
                .ok()
        })
        .unwrap_or(0);
    Ok(ProjectMemoryDbStatus {
        open: true,
        path: path.to_string_lossy().to_string(),
        usage_count,
    })
}

#[tauri::command]
pub fn project_memory_db_get_state(
    state: State<ProjectMemoryDbState>,
) -> Result<Option<Value>, String> {
    with_conn(&state, |conn| {
        let payload: Option<String> = conn
            .query_row(
                "SELECT payload FROM project_memory_state WHERE id = 1",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("get project memory state: {e}"))?;
        payload
            .map(|raw| {
                serde_json::from_str(&raw).map_err(|e| format!("parse project memory state: {e}"))
            })
            .transpose()
    })
}

#[tauri::command]
pub fn project_memory_db_set_state(
    state: State<ProjectMemoryDbState>,
    payload: Value,
    updated_at: i64,
) -> Result<(), String> {
    let raw =
        serde_json::to_string(&payload).map_err(|e| format!("encode project memory state: {e}"))?;
    with_conn(&state, |conn| {
        conn.execute(
            "INSERT INTO project_memory_state(id, payload, updated_at) VALUES(1, ?1, ?2)
             ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at",
            params![raw, updated_at],
        ).map_err(|e| format!("set project memory state: {e}"))?;
        Ok(())
    })
}

#[tauri::command]
pub fn project_memory_db_record_usage(
    state: State<ProjectMemoryDbState>,
    items: Vec<ProjectMemoryUsageInput>,
) -> Result<(), String> {
    with_conn(&state, |conn| {
        let mut stmt = conn
            .prepare(
                "INSERT OR IGNORE INTO project_memory_usage
             (id, memory_id, project_id, agent, run_id, query_text, used_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            )
            .map_err(|e| format!("prepare project memory usage: {e}"))?;
        for item in items.into_iter().take(100) {
            if item.id.trim().is_empty() || item.memory_id.trim().is_empty() {
                continue;
            }
            stmt.execute(params![
                item.id,
                item.memory_id,
                item.project_id,
                item.agent,
                item.run_id,
                item.query,
                item.used_at,
            ])
            .map_err(|e| format!("record project memory usage: {e}"))?;
        }
        Ok(())
    })
}

//! 浏览器书签 SQLite。
//! 文件放在用户设置的缓存目录 Browser/bookmarks.sqlite。
//! 每个 scope 一行 JSON。有行就是这份目录的真源，空数组表示用户已经删光。

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

pub struct BrowserBookmarksDbState(pub Mutex<Option<BrowserBookmarksDbInner>>);

pub struct BrowserBookmarksDbInner {
    conn: Connection,
    path: PathBuf,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserBookmarksDbStatus {
    pub open: bool,
    pub path: String,
}

fn default_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir: {e}"))?;
    let browser_dir = dir.join("Browser");
    fs::create_dir_all(&browser_dir).map_err(|e| format!("create Browser dir: {e}"))?;
    Ok(browser_dir.join("bookmarks.sqlite"))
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

fn validate_scope(scope: &str) -> Result<&str, String> {
    let trimmed = scope.trim();
    if trimmed.is_empty() || trimmed.len() > 512 || trimmed.contains('\0') {
        return Err("invalid bookmark scope".into());
    }
    Ok(trimmed)
}

fn init_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        PRAGMA busy_timeout = 8000;
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;

        CREATE TABLE IF NOT EXISTS browser_bookmarks (
          scope TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
        "#,
    )
    .map_err(|e| format!("init browser bookmarks schema: {e}"))
}

fn open_connection(path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(path).map_err(|e| format!("open browser bookmarks sqlite: {e}"))?;
    conn.busy_timeout(std::time::Duration::from_millis(8000))
        .map_err(|e| format!("busy_timeout: {e}"))?;
    init_schema(&conn)?;
    Ok(conn)
}

fn read_payload(conn: &Connection, scope: &str) -> Result<Option<Value>, String> {
    let payload: Option<String> = conn
        .query_row(
            "SELECT payload FROM browser_bookmarks WHERE scope = ?1",
            params![scope],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("get browser bookmarks: {e}"))?;
    payload
        .map(|raw| serde_json::from_str(&raw).map_err(|e| format!("parse browser bookmarks: {e}")))
        .transpose()
}

fn write_payload(conn: &Connection, scope: &str, payload: &Value, updated_at: i64) -> Result<(), String> {
    if !payload.is_array() {
        return Err("bookmarks payload must be an array".into());
    }
    let raw = serde_json::to_string(payload).map_err(|e| format!("encode browser bookmarks: {e}"))?;
    conn.execute(
        "INSERT INTO browser_bookmarks(scope, payload, updated_at) VALUES(?1, ?2, ?3)
         ON CONFLICT(scope) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at",
        params![scope, raw, updated_at],
    )
    .map_err(|e| format!("set browser bookmarks: {e}"))?;
    Ok(())
}

fn with_conn<F, T>(state: &BrowserBookmarksDbState, f: F) -> Result<T, String>
where
    F: FnOnce(&Connection) -> Result<T, String>,
{
    let guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    let inner = guard
        .as_ref()
        .ok_or_else(|| "browser bookmarks db not open".to_string())?;
    f(&inner.conn)
}

#[tauri::command]
pub fn browser_bookmarks_db_open(
    app: AppHandle,
    state: State<BrowserBookmarksDbState>,
    db_path: Option<String>,
) -> Result<BrowserBookmarksDbStatus, String> {
    let path = resolve_db_path(&app, db_path)?;
    let mut guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    if guard.as_ref().map(|inner| inner.path.as_path()) != Some(path.as_path()) {
        let conn = open_connection(&path)?;
        *guard = Some(BrowserBookmarksDbInner {
            conn,
            path: path.clone(),
        });
    }
    Ok(BrowserBookmarksDbStatus {
        open: true,
        path: path.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub fn browser_bookmarks_db_get(
    state: State<BrowserBookmarksDbState>,
    scope: String,
) -> Result<Option<Value>, String> {
    let scope = validate_scope(&scope)?.to_string();
    with_conn(&state, |conn| read_payload(conn, &scope))
}

#[tauri::command]
pub fn browser_bookmarks_db_set(
    state: State<BrowserBookmarksDbState>,
    scope: String,
    payload: Value,
    updated_at: i64,
) -> Result<(), String> {
    let scope = validate_scope(&scope)?.to_string();
    with_conn(&state, |conn| write_payload(conn, &scope, &payload, updated_at))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bookmarks_follow_the_database_file_and_keep_an_empty_list() {
        let dir = std::env::temp_dir().join(format!("atelier-bookmarks-{}", uuid::Uuid::new_v4()));
        let first = dir.join("one").join("bookmarks.sqlite");
        let second = dir.join("two").join("bookmarks.sqlite");
        fs::create_dir_all(first.parent().unwrap()).unwrap();
        fs::create_dir_all(second.parent().unwrap()).unwrap();
        {
            let conn = open_connection(&first).unwrap();
            write_payload(&conn, "workspace-browser-bookmarks", &serde_json::json!([
                {"url": "https://zcool.com.cn/", "title": "站酷"}
            ]), 1).unwrap();
            write_payload(&conn, "workspace-browser-bookmarks", &serde_json::json!([]), 2).unwrap();
            assert_eq!(read_payload(&conn, "workspace-browser-bookmarks").unwrap(), Some(serde_json::json!([])));
            assert_eq!(read_payload(&conn, "missing").unwrap(), None);
        }
        let reopened = open_connection(&first).unwrap();
        assert_eq!(read_payload(&reopened, "workspace-browser-bookmarks").unwrap(), Some(serde_json::json!([])));
        let other = open_connection(&second).unwrap();
        assert_eq!(read_payload(&other, "workspace-browser-bookmarks").unwrap(), None);
        let _ = fs::remove_dir_all(dir);
    }
}

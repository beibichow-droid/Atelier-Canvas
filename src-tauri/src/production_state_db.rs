//! Production 桌面持久化。
//! Recipe、触发器、任务队列、历史和运行断点按域保存为 JSON 快照；
//! SQLite 是桌面端真源，前端 LocalStorage 仅用于首次迁移和写失败回退。

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{Map, Value};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

pub struct ProductionStateDbState(pub Mutex<Option<ProductionStateDbInner>>);

pub struct ProductionStateDbInner {
    conn: Connection,
    path: PathBuf,
}

const DOMAINS: [&str; 6] = [
    "recipes",
    "triggers",
    "job_queue",
    "history",
    "run_checkpoints",
    "pattern_tools",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionStateDbStatus {
    pub open: bool,
    pub path: String,
    pub migrated_domains: Vec<String>,
}

pub(crate) fn opened_path(state: &ProductionStateDbState) -> Result<PathBuf, String> {
    let guard = state.0.lock().map_err(|e| e.to_string())?;
    guard.as_ref().map(|db| db.path.clone()).ok_or_else(|| "生产数据库尚未打开".to_string())
}

fn validate_domain(domain: &str) -> Result<&str, String> {
    let trimmed = domain.trim();
    if DOMAINS.contains(&trimmed) {
        Ok(trimmed)
    } else {
        Err(format!("unsupported production state domain: {trimmed}"))
    }
}

fn default_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir: {e}"))?;
    let production_dir = dir.join("Production");
    fs::create_dir_all(&production_dir).map_err(|e| format!("create Production dir: {e}"))?;
    Ok(production_dir.join("production-state.sqlite"))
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

        CREATE TABLE IF NOT EXISTS production_state (
          domain TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS production_state_meta (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
        "#,
    )
    .map_err(|e| format!("init production state schema: {e}"))
}

fn with_conn<F, T>(state: &ProductionStateDbState, f: F) -> Result<T, String>
where
    F: FnOnce(&mut Connection) -> Result<T, String>,
{
    let mut guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    let inner = guard
        .as_mut()
        .ok_or_else(|| "production state db not open".to_string())?;
    f(&mut inner.conn)
}

fn migrated_domains(conn: &Connection) -> Result<Vec<String>, String> {
    let mut stmt = conn.prepare(
        "SELECT substr(key, 10) FROM production_state_meta WHERE key LIKE 'migrated:%' ORDER BY key",
    ).map_err(|e| format!("prepare production migration status: {e}"))?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|e| format!("query production migration status: {e}"))?;
    let mut result = Vec::new();
    for row in rows {
        let domain = row.map_err(|e| format!("read production migration status: {e}"))?;
        if DOMAINS.contains(&domain.as_str()) {
            result.push(domain);
        }
    }
    Ok(result)
}

#[tauri::command]
pub fn production_state_db_open(
    app: AppHandle,
    state: State<ProductionStateDbState>,
    db_path: Option<String>,
) -> Result<ProductionStateDbStatus, String> {
    let path = resolve_db_path(&app, db_path)?;
    let mut guard = state.0.lock().map_err(|e| format!("db lock: {e}"))?;
    if guard.as_ref().map(|inner| inner.path.as_path()) != Some(path.as_path()) {
        let conn =
            Connection::open(&path).map_err(|e| format!("open production state sqlite: {e}"))?;
        conn.busy_timeout(std::time::Duration::from_millis(8000))
            .map_err(|e| format!("busy_timeout: {e}"))?;
        init_schema(&conn)?;
        *guard = Some(ProductionStateDbInner {
            conn,
            path: path.clone(),
        });
    }
    let migrated = guard
        .as_ref()
        .map(|inner| migrated_domains(&inner.conn))
        .transpose()?
        .unwrap_or_default();
    Ok(ProductionStateDbStatus {
        open: true,
        path: path.to_string_lossy().to_string(),
        migrated_domains: migrated,
    })
}

#[tauri::command]
pub fn production_state_db_get(
    state: State<ProductionStateDbState>,
    domain: String,
) -> Result<Option<Value>, String> {
    let domain = validate_domain(&domain)?.to_string();
    with_conn(&state, |conn| {
        let payload: Option<String> = conn
            .query_row(
                "SELECT payload FROM production_state WHERE domain = ?1",
                params![domain],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("get production state: {e}"))?;
        payload
            .map(|raw| {
                serde_json::from_str(&raw).map_err(|e| format!("parse production state: {e}"))
            })
            .transpose()
    })
}

#[tauri::command]
pub fn production_state_db_get_all(state: State<ProductionStateDbState>) -> Result<Value, String> {
    with_conn(&state, |conn| {
        let mut result = Map::new();
        let mut stmt = conn
            .prepare("SELECT domain, payload FROM production_state ORDER BY domain")
            .map_err(|e| format!("prepare all production state: {e}"))?;
        let rows = stmt
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| format!("query all production state: {e}"))?;
        for row in rows {
            let (domain, raw) = row.map_err(|e| format!("read all production state: {e}"))?;
            if !DOMAINS.contains(&domain.as_str()) {
                continue;
            }
            let payload = serde_json::from_str(&raw)
                .map_err(|e| format!("parse production state for {domain}: {e}"))?;
            result.insert(domain, payload);
        }
        Ok(Value::Object(result))
    })
}

#[tauri::command]
pub fn production_state_db_set(
    state: State<ProductionStateDbState>,
    domain: String,
    payload: Value,
    updated_at: i64,
) -> Result<(), String> {
    let domain = validate_domain(&domain)?.to_string();
    let raw =
        serde_json::to_string(&payload).map_err(|e| format!("encode production state: {e}"))?;
    with_conn(&state, |conn| {
        let tx = conn
            .transaction()
            .map_err(|e| format!("begin production state transaction: {e}"))?;
        tx.execute(
            "INSERT INTO production_state(domain, payload, updated_at) VALUES(?1, ?2, ?3)
             ON CONFLICT(domain) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at",
            params![domain, raw, updated_at],
        ).map_err(|e| format!("set production state: {e}"))?;
        tx.execute(
            "INSERT INTO production_state_meta(key, value, updated_at) VALUES(?1, '1', ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            params![format!("migrated:{domain}"), updated_at],
        ).map_err(|e| format!("mark production state migrated: {e}"))?;
        tx.commit()
            .map_err(|e| format!("commit production state: {e}"))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unknown_domains() {
        assert!(validate_domain("history").is_ok());
        assert!(validate_domain("pattern_tools").is_ok());
        assert!(validate_domain("../../other").is_err());
    }

    #[test]
    fn pattern_edits_survive_sqlite_reopen() {
        let path = std::env::temp_dir().join(format!("atelier-pattern-test-{}.sqlite", uuid::Uuid::new_v4()));
        let payload = serde_json::json!({
            "version": 2,
            "tools": {
                "hud-lines": {"state": "{\"layers\":[]}", "updatedAt": 42},
                "polygon-grid": {"state": "{\"__cells\":{\"hexagon\":{\"$patternSet\":[\"0_0\"]}}}", "updatedAt": 43}
            }
        });
        {
            let conn = Connection::open(&path).unwrap();
            init_schema(&conn).unwrap();
            conn.execute("INSERT INTO production_state(domain,payload,updated_at) VALUES(?1,?2,?3)", params![validate_domain("pattern_tools").unwrap(), payload.to_string(), 43]).unwrap();
        }
        {
            let conn = Connection::open(&path).unwrap();
            init_schema(&conn).unwrap();
            let raw: String = conn.query_row("SELECT payload FROM production_state WHERE domain=?1", params!["pattern_tools"], |row| row.get(0)).unwrap();
            assert_eq!(serde_json::from_str::<Value>(&raw).unwrap(), payload);
        }
        let _ = fs::remove_file(&path);
        let _ = fs::remove_file(path.with_extension("sqlite-wal"));
        let _ = fs::remove_file(path.with_extension("sqlite-shm"));
    }

    #[test]
    fn schema_round_trip_survives_reopen() {
        let path = std::env::temp_dir().join(format!(
            "qdm-production-state-{}-{}.sqlite",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
        ));
        {
            let mut conn = Connection::open(&path).unwrap();
            init_schema(&conn).unwrap();
            let tx = conn.transaction().unwrap();
            tx.execute(
                "INSERT INTO production_state(domain, payload, updated_at) VALUES(?1, ?2, ?3)",
                params!["history", r#"[{"runId":"run-1"}]"#, 42],
            )
            .unwrap();
            tx.commit().unwrap();
        }
        {
            let conn = Connection::open(&path).unwrap();
            init_schema(&conn).unwrap();
            let raw: String = conn
                .query_row(
                    "SELECT payload FROM production_state WHERE domain = 'history'",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            let value: Value = serde_json::from_str(&raw).unwrap();
            assert_eq!(value[0]["runId"], "run-1");
        }
        let _ = fs::remove_file(&path);
        let _ = fs::remove_file(path.with_extension("sqlite-wal"));
        let _ = fs::remove_file(path.with_extension("sqlite-shm"));
    }
}

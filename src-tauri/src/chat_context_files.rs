//! Per-conversation readable context, next to the existing Chat database.
//! SQLite revisions prevent interrupted writes or stale files from replacing newer history.
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{fs, path::{Path, PathBuf}};

fn directory(db: &Path, id: &str) -> PathBuf {
    // Titles/IDs are untrusted filenames (including Windows reserved names and ../).
    db.parent().unwrap_or_else(|| Path::new(".")).join("contexts")
        .join(format!("{:x}", Sha256::digest(id.as_bytes())))
}

pub(super) fn load(conn: &Connection, db: &Path, id: &str) -> Result<Value, String> {
    let row: Option<(String, String, i64, Option<String>, i64)> = conn.query_row(
        "SELECT s.title, s.mode, s.updated_at, c.metadata, COALESCE(c.revision, 0)
         FROM chat_sessions s LEFT JOIN chat_session_context c ON c.session_id = s.id WHERE s.id = ?1",
        params![id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
    ).optional().map_err(|e| format!("read context index: {e}"))?;
    let Some((title, mode, updated, metadata, revision)) = row else { return Ok(Value::Null); };
    let dir = directory(db, id);
    let file = dir.join("session.json");
    if let Ok(raw) = fs::read(&file) {
        if let Ok(saved) = serde_json::from_slice::<Value>(&raw) {
            if saved["version"] == 1 && saved["revision"] == revision && saved["updatedAt"] == updated
                && saved["session"]["id"] == id && saved["session"]["messages"].is_array() {
                return Ok(json!({ "session": saved["session"], "directory": dir.to_string_lossy() }));
            }
        }
    }
    let mut stmt = conn.prepare("SELECT payload FROM chat_messages WHERE session_id = ?1 ORDER BY sort_ts ASC, rowid ASC")
        .map_err(|e| format!("prepare context: {e}"))?;
    let rows = stmt.query_map(params![id], |r| r.get::<_, String>(0)).map_err(|e| format!("read context: {e}"))?;
    let mut messages = Vec::new();
    for row in rows {
        let raw = row.map_err(|e| format!("read context message: {e}"))?;
        messages.push(serde_json::from_str::<Value>(&raw).map_err(|e| format!("decode context message: {e}"))?);
    }
    let mut session = metadata.and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
        .filter(Value::is_object).unwrap_or_else(|| json!({}));
    session["id"] = json!(id);
    session["title"] = json!(title);
    session["mode"] = json!(mode);
    session["messages"] = json!(messages);
    let mut markdown = format!("# {}\n\n会话 ID：{}\n模式：{}\n\n", title, id, mode);
    if let Some(log) = session["agentContextLog"].as_str() {
        markdown.push_str(&format!("## 会话记忆\n\n{}\n\n", log));
    }
    for message in &messages {
        let role = if message["role"] == "assistant" { "助手" } else { "用户" };
        markdown.push_str(&format!("## {}\n\n{}\n\n", role, message["content"].as_str().unwrap_or("")));
        if let Some(files) = message["files"].as_array() {
            for file in files { markdown.push_str(&format!("附件：{}（资源 ID：{}）\n\n",
                file["name"].as_str().unwrap_or(""), file["_assetId"].as_str().unwrap_or(""))); }
        }
    }
    let snapshot = json!({ "version": 1, "revision": revision, "updatedAt": updated, "session": session });
    let bytes = serde_json::to_vec_pretty(&snapshot).map_err(|e| format!("serialize context: {e}"))?;
    // Reuse the app's atomic replace/backup implementation; never write tokens one by one.
    crate::write_atomic_bytes(&dir.join("conversation.md"), markdown.as_bytes())?;
    crate::write_atomic_bytes(&file, &bytes)?;
    Ok(json!({ "session": session, "directory": dir.to_string_lossy() }))
}

pub(super) fn remove(db: &Path, id: &str) -> Result<(), String> {
    let dir = directory(db, id);
    // Remove only our files. Preserve any files a user added to the directory.
    for name in ["session.json", "session.json.bak", "session.json.tmp", "conversation.md", "conversation.md.bak", "conversation.md.tmp"] {
        match fs::remove_file(dir.join(name)) {
            Ok(()) => {},
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {},
            Err(e) => return Err(format!("remove context: {e}")),
        }
    }
    let _ = fs::remove_dir(dir);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chat_db::{init_schema, upsert_one_session, ChatSessionUpsert};
    #[test]
    fn context_isolated_round_trip_and_stale_cache_repair() {
        let root = std::env::temp_dir().join(format!("chat-context-test-{}", uuid::Uuid::new_v4()));
        let db = root.join("chat.sqlite");
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        for mode in ["normal", "skill", "agent", "local-skill"] {
            let item: ChatSessionUpsert = serde_json::from_value(json!({
                "id": mode, "title": "同名会话", "mode": mode, "sortTs": 1, "replaceMessages": true,
                "metadata": { "agentContextLog": format!("{} 独立记忆", mode), "projectId": "canvas-a" },
                "messages": [{ "id": format!("{}-message", mode), "role": "assistant", "sortTs": 1,
                    "payload": { "id": format!("{}-message", mode), "role": "assistant", "content": mode,
                        "codexChat": { "threadId": "thread", "turnId": "turn", "historyHash": "hash" } } }]
            })).unwrap();
            upsert_one_session(&conn, &item).unwrap();
            let first = load(&conn, &db, mode).unwrap();
            assert_eq!(first["session"]["mode"], mode);
            assert_eq!(first["session"]["agentContextLog"], format!("{} 独立记忆", mode));
            assert_eq!(first["session"]["messages"][0]["codexChat"]["threadId"], "thread");
            assert_eq!(first, load(&conn, &db, mode).unwrap());
            let shell: ChatSessionUpsert = serde_json::from_value(json!({
                "id": mode, "title": "重命名", "mode": mode, "sortTs": 0, "replaceMessages": false, "messages": []
            })).unwrap();
            upsert_one_session(&conn, &shell).unwrap();
            let renamed = load(&conn, &db, mode).unwrap();
            assert_eq!(renamed["session"]["messages"].as_array().unwrap().len(), 1);
            assert_eq!(renamed["session"]["title"], "重命名");
            assert_eq!(renamed["session"]["projectId"], "canvas-a");
            fs::write(directory(&db, mode).join("session.json"), "broken").unwrap();
            assert_eq!(renamed, load(&conn, &db, mode).unwrap());
            remove(&db, mode).unwrap();
            assert!(!directory(&db, mode).exists());
        }
        assert!(directory(&db, "../../escape").starts_with(root.join("contexts")));
        assert_ne!(directory(&db, "A"), directory(&db, "a"));
        assert_eq!(load(&conn, &db, "missing").unwrap(), Value::Null);
        let _ = fs::remove_dir(root.join("contexts"));
        let _ = fs::remove_dir(root);
    }
}

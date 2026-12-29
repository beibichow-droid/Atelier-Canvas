use crate::production_state_db::{opened_path, ProductionStateDbState};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::{
    error::Error,
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
};
use uuid::Uuid;

type Outcome<T> = Result<T, Box<dyn Error + Send + Sync>>;
static RENDER: Mutex<()> = Mutex::new(());
const SCRIPT: &str = include_str!("psd_workbench.jsx");

fn string<'a>(v: &'a Value, k: &str) -> Outcome<&'a str> {
    v[k].as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("缺少 {k}").into())
}

fn photoshop(job: Value) -> Outcome<Value> {
    let literal = job
        .to_string()
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029");
    let result =
        crate::photoshop_connector::run_photoshop_source(&SCRIPT.replace("__PSD_JOB__", &literal))?;
    Ok(serde_json::from_str(&result)?)
}

fn schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch("CREATE TABLE IF NOT EXISTS psd_documents (
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS psd_documents_owner ON psd_documents(owner);
    CREATE TABLE IF NOT EXISTS psd_edit_requests (
        doc TEXT NOT NULL, request TEXT NOT NULL, signature TEXT NOT NULL, token TEXT NOT NULL, status TEXT NOT NULL,
        PRIMARY KEY(doc,request)
    );
    CREATE TABLE IF NOT EXISTS psd_batch_assets (
        doc TEXT NOT NULL, spec TEXT NOT NULL, stage TEXT NOT NULL, PRIMARY KEY(doc,spec)
    );")
}

fn document(conn: &Connection, owner: &str, id: &str) -> Outcome<Value> {
    let raw: String = conn
        .query_row(
            "SELECT data FROM psd_documents WHERE owner=?1 AND id=?2",
            params![owner, id],
            |r| r.get(0),
        )
        .optional()?
        .ok_or("找不到当前画布的 PSD 文档")?;
    Ok(serde_json::from_str(&raw)?)
}

fn find_layer(nodes: &Value, id: i64) -> Option<&Value> {
    nodes.as_array()?.iter().find_map(|node| {
        if node["src"].as_i64() == Some(id) {
            Some(node)
        } else {
            find_layer(&node["children"], id)
        }
    })
}

// Record why each physical edit target is protected. Siblings of a locked layer remain independent.
fn index_mcp_locks(nodes: &Value, direct: &Value, inherited: bool, locks: &mut Value) -> bool {
    let mut any = false;
    for node in nodes.as_array().into_iter().flatten() {
        let key = node["src"].to_string();
        let locked = direct[&key] == "direct";
        let below = index_mcp_locks(&node["children"], direct, inherited || locked, locks);
        if locked || inherited || below {
            locks[&key] = json!(if locked { "direct" } else if inherited { "parent" } else { "child" });
        }
        any |= locked || below;
    }
    any
}

fn check_mcp_lock(doc: &Value, p: &Value) -> Outcome<()> {
    if p["manual"] != true && !doc["mcpLocks"][p["layerId"].to_string()].is_null() {
        return Err("此图层受 MCP 锁定保护，请选择其他图层，或由用户在 PSD 图层工坊解除锁定".into());
    }
    Ok(())
}

fn photoshop_eyes(doc: &Value, field: &str) -> Vec<Value> {
    doc[field].as_object().into_iter().flatten().filter_map(|(key, visible)| {
        let entry = &doc["layers"][key];
        let id = entry["folderId"].as_i64().or_else(|| entry["selectedId"].as_i64()).or_else(|| key.parse().ok())?;
        Some(json!({"id":id,"visible":visible}))
    }).collect()
}

fn set_eye(doc: &mut Value, key: &str, visible: bool) -> Outcome<()> {
    let id = key.parse::<i64>()?;
    let node = find_layer(&doc["plan"]["nodes"], id).ok_or("找不到原稿图层")?;
    if doc["visibility"][key].as_bool().unwrap_or(node["visible"] != false) != visible {
        if doc["pendingEyes"][key].is_boolean() {
            doc["pendingEyes"].as_object_mut().unwrap().remove(key);
        } else {
            doc["pendingEyes"][key] = json!(visible);
        }
        doc["visibility"][key] = json!(visible);
    }
    Ok(())
}

// Cache exact Photoshop composites for this materialized PSD, including masks and group effects.
fn eye_preview(doc: &mut Value, dir: &Path) -> Outcome<Value> {
    let eyes = photoshop_eyes(doc, "pendingEyes");
    if eyes.is_empty() { return Ok(Value::Null); }
    if let Some(hit) = doc["eyePreviews"].as_array().into_iter().flatten()
        .find(|v| v["eyes"] == doc["pendingEyes"] && dir.join(format!("{}.png", v["file"].as_str().unwrap_or(""))).is_file()) {
        return Ok(hit["file"].clone());
    }
    let file = Uuid::new_v4().to_string();
    let path = dir.join(format!("{file}.png"));
    let input = dir.join(format!("{}.psd", string(doc,"file")?));
    if let Err(error) = photoshop(json!({"action":"visibility","input":input,"preview":path,"eyes":eyes})) {
        let _ = fs::remove_file(path);
        return Err(error);
    }
    if !path.is_file() { return Err("Photoshop 未写出当前预览".into()); }
    let entry = json!({"eyes":doc["pendingEyes"],"file":file});
    if !doc["eyePreviews"].is_array() { doc["eyePreviews"] = json!([]); }
    let cache = doc["eyePreviews"].as_array_mut().unwrap();
    cache.push(entry);
    if cache.len() > 8 { cache.remove(0); }
    Ok(json!(file))
}

fn preview_files(doc: &Value) -> Vec<String> {
    doc["eyePreviews"].as_array().into_iter().flatten().filter_map(|v| v["file"].as_str())
        .chain(doc["previewFile"].as_str()).map(str::to_owned).collect()
}

fn discard_previews(dir: &Path, candidates: &[String], keep: &[String]) {
    for file in candidates {
        if !keep.contains(file) { let _ = fs::remove_file(dir.join(format!("{file}.png"))); }
    }
}

// Every rendered revision gets fresh filenames. SQLite only points at it after Photoshop closes both files.
fn run(db: PathBuf, owner: String, action: String, p: Value) -> Outcome<Value> {
    let mut conn = Connection::open(&db)?;
    conn.busy_timeout(std::time::Duration::from_secs(8))?;
    schema(&conn)?;
    let root = db.parent().ok_or("数据库目录不可用")?.join("psd-workbench");
    if action == "list" {
        let mut stmt = conn.prepare(
            "SELECT id,name,revision FROM psd_documents WHERE owner=?1 ORDER BY rowid DESC",
        )?;
        let rows = stmt.query_map([&owner], |r| Ok(json!({"id": r.get::<_,String>(0)?, "name": r.get::<_,String>(1)?, "revision": r.get::<_,i64>(2)?})))?;
        return Ok(Value::Array(rows.collect::<Result<Vec<_>, _>>()?));
    }
    if action == "delete" {
        let _guard = RENDER.lock().map_err(|e| e.to_string())?;
        let target_id = string(&p, "id")?;
        let doc = document(&conn, &owner, target_id)?;
        let dir = PathBuf::from(string(&doc, "dir")?);
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        tx.execute("DELETE FROM psd_edit_requests WHERE doc=?1", params![target_id])?;
        tx.execute("DELETE FROM psd_batch_assets WHERE doc=?1", params![target_id])?;
        tx.execute("DELETE FROM psd_documents WHERE owner=?1 AND id=?2", params![owner, target_id])?;
        tx.commit()?;
        let _ = fs::remove_dir_all(&dir);
        return Ok(json!({"deleted": true, "id": target_id}));
    }
    if action == "clear" {
        let _guard = RENDER.lock().map_err(|e| e.to_string())?;
        let keep_id = p["keepId"].as_str().filter(|s| !s.is_empty());
        let targets: Vec<(String, String)> = {
            let mut stmt = conn.prepare("SELECT id,data FROM psd_documents WHERE owner=?1")?;
            let rows = stmt.query_map([&owner], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
            rows.collect::<Result<Vec<_>, _>>()?
                .into_iter()
                .filter(|(doc_id, _)| keep_id != Some(doc_id.as_str()))
                .collect()
        };
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        for (doc_id, _) in &targets {
            tx.execute("DELETE FROM psd_edit_requests WHERE doc=?1", params![doc_id])?;
            tx.execute("DELETE FROM psd_batch_assets WHERE doc=?1", params![doc_id])?;
            tx.execute("DELETE FROM psd_documents WHERE owner=?1 AND id=?2", params![owner, doc_id])?;
        }
        tx.commit()?;
        for (_, raw) in &targets {
            if let Ok(parsed) = serde_json::from_str::<Value>(raw) {
                if let Some(dir) = parsed["dir"].as_str() {
                    let _ = fs::remove_dir_all(dir);
                }
            }
        }
        return Ok(json!({"deletedCount": targets.len()}));
    }
    if action == "import" {
        let path = Path::new(string(&p, "path")?);
        if !path.is_absolute()
            || !path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("psd"))
        {
            return Err("请选择 PSD 文件".into());
        }
        let id = Uuid::new_v4().to_string();
        let dir = root.join(&id);
        fs::create_dir_all(&dir)?;
        let imported = (|| -> Outcome<Value> {
            let input = dir.join("original.psd");
            fs::copy(path, &input)?;
            let _guard = RENDER.lock().map_err(|e| e.to_string())?;
            let plan = photoshop(
                json!({"action":"import","input":input,"preview":dir.join("original.png")}),
            )?;
            let name = path.file_name().ok_or("无文件名")?.to_string_lossy();
            let doc = json!({"id":id,"name":name,"dir":dir,"file":"original","revision":0,"plan":plan,"layers":{}});
            conn.execute(
                "INSERT INTO psd_documents VALUES (?1,?2,?3,0,?4)",
                params![id, owner, name, doc.to_string()],
            )?;
            Ok(doc)
        })();
        if imported.is_err() {
            let _ = fs::remove_dir_all(&dir);
        }
        return imported;
    }

    let id = string(&p, "id")?;
    // The stored record owns the directory; external IDs are never used to construct filesystem paths.
    let mut doc = document(&conn, &owner, id)?;
    let dir = PathBuf::from(string(&doc, "dir")?);
    if action == "get" {
        // Earlier imports stored effective visibility for descendants of closed folders.
        // Upgrade the original metadata once. Cached documents remain readable when Photoshop is unavailable.
        if doc["plan"]["intrinsicVisibility"] != true {
            let _guard = RENDER.lock().map_err(|e| e.to_string())?;
            doc = document(&conn, &owner, id)?;
            if doc["plan"]["intrinsicVisibility"] != true {
                if let Ok(plan) = photoshop(json!({"action":"import","input":dir.join("original.psd")})) {
                    conn.execute("UPDATE psd_documents SET data=json_set(data,'$.plan',json(?1)) WHERE id=?2 AND owner=?3",
                        params![plan.to_string(), id, owner])?;
                    doc = document(&conn, &owner, id)?;
                }
            }
        }
        return Ok(doc);
    }
    if action == "claim" {
        // Batch metadata and a rendered revision share the same document record.
        let _guard = if p["batch"].is_object() { Some(RENDER.lock().map_err(|e| e.to_string())?) } else { None };
        let req = string(&p, "requestId")?;
        let signature = string(&p, "signature")?;
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let generation = p["batch"].is_object();
        if let Some((prior, status)) = tx
            .query_row(
                "SELECT signature,status FROM psd_edit_requests WHERE doc=?1 AND request=?2",
                params![id, req],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )
            .optional()?
        {
            if prior != signature {
                return Err("requestId 已用于另一项 PSD 修改".into());
            }
            if status.starts_with('{') {
                return Ok(json!({"receipt":serde_json::from_str::<Value>(&status)?}));
            }
            if !generation {
                return Err(format!("此请求已登记（{status}），请核对文档后使用新的请求 ID").into());
            }
        }
        let current = document(&tx, &owner, id)?;
        if current["revision"] != p["revision"] {
            return Err("PSD 修订已变化，请刷新后再操作".into());
        }
        check_mcp_lock(&current, &p)?;
        let token = Uuid::new_v4().to_string();
        let mut claim = json!({"token":token});
        if generation {
            let mut batch = p["batch"].clone();
            let rows = batch["rows"].as_array().ok_or("缺少方案清单")?;
            let layer_id = p["layerId"].as_i64().ok_or("缺少图层 ID")?;
            let target = find_layer(&current["plan"]["nodes"], layer_id).ok_or("找不到目标图层")?;
            if target["editable"] != true || target["type"] == "text" || rows.is_empty() || rows.len() > 1000
                || rows.iter().any(|r| string(r,"label").is_err() || string(r,"prompt").is_err()) {
                return Err("请选择可编辑图片图层并提交 1–1000 行有效的方案".into());
            }
            let specs: Vec<_> = rows.iter().map(|r| json!([r["label"],r["prompt"]])).collect();
            let spec = json!([layer_id,batch["model"],batch["prefs"],specs]).to_string();
            tx.execute("INSERT OR IGNORE INTO psd_batch_assets VALUES (?1,?2,?3)",params![id,spec,token])?;
            let stage: String = tx.query_row("SELECT stage FROM psd_batch_assets WHERE doc=?1 AND spec=?2",params![id,spec],|r|r.get(0))?;
            let ready: Vec<_> = (0..rows.len()).filter(|i| dir.join(format!("{stage}-row-{i}.png")).is_file()).collect();
            batch["id"] = json!(stage);
            batch["layerId"] = json!(layer_id);
            batch["attempt"] = json!(token);
            tx.execute("UPDATE psd_documents SET data=json_set(data,'$.batch',json(?1)) WHERE id=?2",
                params![batch.to_string(),id])?;
            claim = json!({"token":token,"stage":stage,"ready":ready});
        }
        tx.execute(
            "INSERT INTO psd_edit_requests VALUES (?1,?2,?3,?4,'处理中')
             ON CONFLICT(doc,request) DO UPDATE SET token=excluded.token,status=excluded.status",
            params![id, req, signature, token],
        )?;
        tx.commit()?;
        return Ok(claim);
    }
    if action == "fail" {
        let token = Uuid::parse_str(string(&p, "token")?)?;
        let _ = fs::remove_file(dir.join(format!("{token}-input.png")));
        conn.execute("UPDATE psd_edit_requests SET status='未完成' WHERE doc=?1 AND token=?2 AND status='处理中'",params![id,string(&p,"token")?])?;
        return Ok(Value::Null);
    }
    // A user lock can invalidate a provider request or a Photoshop render before its revision commits.
    if action == "setMcpLock" {
        let revision = doc["revision"].as_i64().ok_or("PSD 修订损坏")?;
        if p["revision"].as_i64() != Some(revision) { return Err("PSD 修订已变化，请刷新后再操作".into()); }
        let layer = p["layerId"].as_i64().ok_or("缺少图层 ID")?;
        find_layer(&doc["plan"]["nodes"], layer).ok_or("找不到原稿图层")?;
        let locked = p["locked"].as_bool().ok_or("缺少锁定状态")?;
        let key = layer.to_string();
        if (doc["mcpLocks"][&key] == "direct") == locked { return Ok(doc); }
        doc["mcpLocks"][&key] = if locked { json!("direct") } else { Value::Null };
        let mut locks = json!({});
        index_mcp_locks(&doc["plan"]["nodes"], &doc["mcpLocks"], false, &mut locks);
        if conn.execute("UPDATE psd_documents SET revision=?1,data=json_set(data,'$.revision',?1,'$.mcpLocks',json(?2))
            WHERE owner=?3 AND id=?4 AND revision=?5", params![revision+1,locks.to_string(),owner,id,revision])? != 1 {
            return Err("PSD 修订冲突".into());
        }
        return document(&conn, &owner, id);
    }
    let _guard = if action == "warmEye" {
        match RENDER.try_lock() { Ok(guard) => guard, Err(_) => return Ok(Value::Null) }
    } else { RENDER.lock().map_err(|e| e.to_string())? };
    doc = document(&conn, &owner, id)?;
    let old_previews = preview_files(&doc);
    if action == "setEyes" || action == "warmEye" {
        if p["revision"] != doc["revision"] { return Err("PSD 修订已变化，请刷新后再操作".into()); }
        let changes = p["changes"].as_object().ok_or("缺少图层显隐状态")?;
        if changes.is_empty() { return Err("缺少图层显隐状态".into()); }
        for (key, value) in changes { set_eye(&mut doc, key, value.as_bool().ok_or("无效的图层显隐状态")?)?; }
        let preview = eye_preview(&mut doc, &dir)?;
        let written = if action == "warmEye" {
            // Speculative rendering must never change the working document's eyes or revision.
            conn.execute("UPDATE psd_documents SET data=json_set(data,'$.eyePreviews',json(?1)) WHERE id=?2 AND revision=?3",
                params![doc["eyePreviews"].to_string(),id,p["revision"].as_i64()])
        } else {
            let revision = doc["revision"].as_i64().ok_or("PSD 修订损坏")? + 1;
            doc["revision"] = json!(revision);
            doc["previewFile"] = preview;
            conn.execute("UPDATE psd_documents SET data=?1,revision=?2 WHERE id=?3 AND revision=?4",
                params![doc.to_string(),revision,id,p["revision"].as_i64()])
        };
        let new_previews = preview_files(&doc);
        if !matches!(written, Ok(1)) {
            discard_previews(&dir, &new_previews, &old_previews);
            written?;
            return Err("PSD 修订冲突".into());
        }
        discard_previews(&dir, &old_previews, &new_previews);
        return Ok(if action == "warmEye" { doc["eyePreviews"].clone() } else { doc });
    }
    if action == "batch" {
        if p["revision"] != doc["revision"] {
            return Err("PSD 修订已变化，请刷新后再操作".into());
        }
        let rows = p["rows"].as_array().ok_or("缺少方案表")?;
        if rows.is_empty() || rows.len() > 1000 {
            return Err("每批支持 1–1000 行方案".into());
        }
        let batch = json!({"id":Uuid::new_v4().to_string(),"layerId":p["layerId"],"model":p["model"],"prefs":p["prefs"],"rows":rows});
        if conn.execute("UPDATE psd_documents SET data=json_set(data,'$.batch',json(?1)) WHERE id=?2 AND revision=?3",
            params![batch.to_string(),id,p["revision"].as_i64()])? != 1 { return Err("PSD 修订冲突".into()); }
        return Ok(batch);
    }
    let previous = string(&doc, "file")?.to_owned();
    let input = dir.join(format!("{previous}.psd"));
    if action == "reveal" {
        let layer_id = p["layerId"].as_i64();
        let target_layer_id = p["targetLayerId"].as_i64().or(layer_id);
        let view_path = dir.join(format!("view-r{}-{}.psd", doc["revision"], Uuid::new_v4().simple()));
        // Best-effort cleanup of stale view-*.psd copies
        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                if entry.file_name().to_string_lossy().starts_with("view-") {
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
        fs::copy(&input, &view_path)?;
        let eyes = photoshop_eyes(&doc, "pendingEyes");
        photoshop(json!({
            "action": "reveal",
            "input": view_path,
            "targetLayerId": target_layer_id,
            "fallbackLayerId": layer_id,
            "eyes": if eyes.is_empty() { Value::Null } else { json!(eyes) },
        }))?;
        return Ok(json!({"opened": true}));
    }
    if action == "export" {
        let dest = Path::new(string(&p, "path")?);
        if !dest.is_absolute()
            || !dest
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("psd"))
        {
            return Err("请选择 .psd 输出路径".into());
        }
        let mut out = fs::File::create_new(dest)
            .map_err(|e| format!("无法创建 PSD 副本，请使用新的文件名：{e}"))?;
        let tmp = dir.join(format!("export-{}.psd", Uuid::new_v4()));
        let exported = (|| -> Outcome<()> {
            let eyes = photoshop_eyes(&doc, "pendingEyes");
            let source = if eyes.is_empty() { &input } else {
                photoshop(json!({"action":"visibility","input":input,"output":tmp,"eyes":eyes}))?;
                &tmp
            };
            io::copy(&mut fs::File::open(source)?, &mut out)?;
            Ok(out.sync_all()?)
        })();
        let _ = fs::remove_file(tmp);
        if let Err(e) = exported {
            drop(out);
            let _ = fs::remove_file(dest);
            return Err(e.into());
        }
        return Ok(json!({"revision":doc["revision"]}));
    }
    let layer_id = p["layerId"].as_i64().ok_or("缺少图层 ID")?;
    let node = find_layer(&doc["plan"]["nodes"], layer_id).ok_or("找不到原稿图层")?;
    if node["editable"] != true && !(action == "edit" && p["kind"] == "visibility") {
        return Err("请选择可编辑的图片或文字图层".into());
    }
    if action == "reference" {
        let path = dir.join(format!("reference-{layer_id}.png"));
        if !path.is_file() {
            let tmp = dir.join(format!("{}.png", Uuid::new_v4()));
            let made = photoshop(
                json!({"action":"reference","input":dir.join("original.psd"),"preview":tmp,"layerId":layer_id}),
            );
            if let Err(error) = made {
                let _ = fs::remove_file(tmp);
                return Err(error);
            }
            fs::rename(tmp, &path)?;
        }
        return Ok(json!(path));
    }
    if action != "edit" {
        return Err("无效的 PSD 操作".into());
    }
    check_mcp_lock(&doc, &p)?;
    let revision = doc["revision"].as_i64().ok_or("PSD 修订损坏")?;
    if Some(revision) != p["revision"].as_i64() {
        return Err("PSD 修订已变化，请刷新后再操作".into());
    }
    let token = Uuid::parse_str(string(&p, "token")?)?.to_string();
    let pending = conn.query_row(
        "SELECT count(*) FROM psd_edit_requests WHERE doc=?1 AND token=?2 AND status='处理中'",
        params![id, token],
        |r| r.get::<_, i64>(0),
    )?;
    if pending != 1 {
        return Err("无效的 PSD 请求凭据".into());
    }
    let output = dir.join(format!("{token}.psd"));
    let preview = dir.join(format!("{token}.png"));
    let asset = dir.join(format!("{token}-input.png"));
    let key = layer_id.to_string();
    let original_name = node["name"].clone();
    let kind = string(&p, "kind")?;
    let layer = &doc["layers"][&key];
    let selected_before = layer["selectedId"].as_i64().unwrap_or(layer_id);
    let mut job = json!({"action":kind,"input":input,"output":output,"preview":preview,"layerId":layer_id,
        "folderId":layer["folderId"],"previousSelectedId":selected_before,"bounds":node["bbox"],"label":p["label"],"asset":asset});
    let mut staged_files = Vec::new();
    match kind {
        "batchImages" => {
            let batch = &doc["batch"];
            if batch["attempt"] != token || batch["id"] != p["stage"] || batch["layerId"] != layer_id || node["type"] == "text" {
                return Err("当前批次已变化，已生成素材可用原清单继续".into());
            }
            let stage = Uuid::parse_str(string(batch,"id")?)?;
            let rows = batch["rows"].as_array().ok_or("缺少生成清单")?;
            let mut assets = Vec::with_capacity(rows.len());
            for (index,row) in rows.iter().enumerate() {
                let path = dir.join(format!("{stage}-row-{index}.png"));
                if !path.is_file() { return Err(format!("第 {} 行的图片尚未就绪",index+1).into()); }
                assets.push(json!({"label":row["label"],"asset":path}));
                staged_files.push(path);
            }
            job["assets"] = json!(assets);
        }
        "visibility" if p["visible"].is_boolean() => {}
        "text" if node["type"] == "text" && p["text"].is_string() => {
            job["text"] = p["text"].clone();
        }
        "image" if node["type"] != "text" && asset.is_file() => {}
        "select" => {
            let selected = p["selectedId"].as_i64().ok_or("缺少方案 ID")?;
            if layer.is_null()
                || (selected != layer_id
                    && !layer["variants"]
                        .as_array()
                        .is_some_and(|v| v.iter().any(|x| x["id"] == selected)))
            {
                return Err("方案不属于此图层".into());
            }
            job["selectedId"] = json!(selected);
        }
        _ => return Err("方案类型与图层不匹配，或缺少替换素材".into()),
    }
    if !p["batchId"].is_null()
        && (doc["batch"]["id"] != p["batchId"]
            || doc["batch"]["layerId"] != p["layerId"]
            || doc["batch"]["rows"][0]["prompt"] != p["prompt"]
            || doc["batch"]["rows"][0]["label"] != p["label"])
    {
        return Err("批量方案已变化，请刷新待生成行".into());
    }
    let saved = (|| -> Outcome<Value> {
        let selected;
        let mut applied = Vec::new();
        if kind == "visibility" {
            set_eye(&mut doc, &key, p["visible"].as_bool().unwrap())?;
            doc["previewFile"] = eye_preview(&mut doc, &dir)?;
            selected = selected_before;
        } else {
            job["eyes"] = json!(photoshop_eyes(&doc, "visibility"));
            let result = photoshop(job)?;
            if !output.is_file() || !preview.is_file() { return Err("Photoshop 未写出完整方案".into()); }
            selected = result["selectedId"].as_i64().ok_or("Photoshop 未返回图层 ID")?;
            doc["file"] = json!(token);
            doc["previewFile"] = Value::Null;
            doc["pendingEyes"] = Value::Null;
            doc["eyePreviews"] = Value::Null;
            let entry = &mut doc["layers"][&key];
            if entry.is_null() {
                *entry = json!({"folderId":result["folderId"],"variants":[]});
            }
            entry["selectedId"] = json!(selected);
            if kind == "batchImages" {
                let results = result["variants"].as_array().ok_or("Photoshop 未返回批量图层")?;
                if results.len() != staged_files.len() { return Err("Photoshop 图层回执不完整".into()); }
                for (row, variant) in doc["batch"]["rows"].as_array().unwrap().iter().zip(results) {
                    let id = variant["id"].as_i64().ok_or("缺少方案图层 ID")?;
                    let label = string(variant,"label")?;
                    applied.push(json!({"id":id,"label":label,"prompt":row["prompt"],"model":doc["batch"]["model"]}));
                }
                doc["layers"][&key]["variants"].as_array_mut().ok_or("方案记录损坏")?.extend(applied.iter().cloned());
                doc["batch"] = Value::Null;
            } else if kind != "select" {
                entry["variants"].as_array_mut().ok_or("方案记录损坏")?
                    .push(json!({"id":selected,"label":string(&result,"selectedName")?,
                    "text":p["text"],"prompt":p["prompt"],"model":p["model"]}));
            }
        }
        if !p["batchId"].is_null() {
            let remaining = doc["batch"]["rows"]
                .as_array_mut()
                .ok_or("找不到批量任务")?;
            remaining.remove(0);
            if remaining.is_empty() {
                doc["batch"] = Value::Null;
            }
        }
        doc["revision"] = json!(revision + 1);
        let active_name = doc["layers"][&key]["variants"].as_array()
            .and_then(|variants| variants.iter().find(|v| v["id"] == selected)).map(|v| &v["label"]).unwrap_or(&original_name);
        let mut receipt = json!({"id":id,"revision":revision+1,"layerId":layer_id,"layerName":original_name,"selectedId":selected,"selectedName":active_name});
        if !applied.is_empty() {
            receipt["variants"] = applied.iter().map(|v| json!({"id":v["id"],"label":v["label"]})).collect();
        }
        let tx = conn.transaction()?;
        if tx.execute(
            "UPDATE psd_documents SET revision=?1,data=?2 WHERE id=?3 AND revision=?4",
            params![revision + 1, doc.to_string(), id, revision],
        )? != 1
        {
            return Err("PSD 修订冲突".into());
        }
        tx.execute(
            "UPDATE psd_edit_requests SET status=?1 WHERE doc=?2 AND token=?3",
            params![receipt.to_string(), id, token],
        )?;
        if kind == "batchImages" {
            tx.execute("DELETE FROM psd_batch_assets WHERE doc=?1 AND stage=?2",params![id,string(&p,"stage")?])?;
        }
        tx.commit()?;
        Ok(receipt)
    })();
    let _ = fs::remove_file(asset);
    if saved.is_err() {
        discard_previews(&dir, &preview_files(&doc), &old_previews);
        let _ = fs::remove_file(output);
        let _ = fs::remove_file(preview);
    } else {
        for path in staged_files { let _ = fs::remove_file(path); }
        if kind != "visibility" && previous != "original" {
            let _ = fs::remove_file(input);
            let _ = fs::remove_file(dir.join(format!("{previous}.png")));
        }
        discard_previews(&dir, &old_previews, &preview_files(&doc));
    }
    saved
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nested_mcp_locks_leave_siblings_editable() {
        let nodes = json!([{"src":1,"children":[{"src":2,"children":[{"src":3}]},{"src":4}]}]);
        let mut locks = json!({});
        index_mcp_locks(&nodes,&json!({"2":"direct","3":"direct"}),false,&mut locks);
        assert_eq!(locks,json!({"1":"child","2":"direct","3":"direct"}));
        locks["3"] = Value::Null;
        let mut next = json!({});
        index_mcp_locks(&nodes,&locks,false,&mut next);
        assert_eq!(next,json!({"1":"child","2":"direct","3":"parent"}));
    }

    #[test]
    #[ignore = "requires Photoshop and a layered PSD at PSD_TEST_SOURCE"]
    fn eye_preview_roundtrip() -> Outcome<()> {
        let source = std::env::var("PSD_TEST_SOURCE")?;
        let folder = std::env::temp_dir().join(format!("atelier-eye-test-{}", Uuid::new_v4()));
        fs::create_dir(&folder)?;
        let db = folder.join("production-state.sqlite");
        let call = |action: &str, p| run(db.clone(), "test".into(), action.into(), p);
        let doc = call("import",json!({"path":source}))?;
        let id = &doc["id"];
        let node = doc["plan"]["nodes"].as_array().unwrap().iter().find(|n| n["visible"] == true).unwrap();
        let key = node["src"].to_string();
        let hide = json!({"id":id,"revision":0,"changes":{(key.clone()):false}});
        let start = std::time::Instant::now();
        let hidden = call("setEyes",hide.clone())?;
        let cold = start.elapsed();
        let hidden_file = string(&hidden,"previewFile")?;
        let png = Path::new(string(&doc,"dir")?).join(format!("{hidden_file}.png"));
        assert_ne!(fs::read(&png)?, fs::read(Path::new(string(&doc,"dir")?).join("original.png"))?);
        assert_eq!(hidden["visibility"][&key],false);
        assert!(call("setEyes",hide).is_err());
        let start = std::time::Instant::now();
        let shown = call("setEyes",json!({"id":id,"revision":1,"changes":{(key.clone()):true}}))?;
        let restored = start.elapsed();
        assert!(shown["previewFile"].is_null());
        let retry = json!({"id":id,"revision":2,"changes":{(key.clone()):false}});
        let entries = call("warmEye",retry.clone())?;
        assert_eq!(entries[0]["file"],hidden_file);
        let current = call("get",json!({"id":id}))?;
        assert_eq!(current["revision"],2);
        assert_eq!(current["visibility"][&key],true);
        let start = std::time::Instant::now();
        let again = call("setEyes",retry)?;
        eprintln!("eye preview for {}: first {:?}, restore {:?}, repeat {:?}",node["name"],cold,restored,start.elapsed());
        assert_eq!(again["previewFile"],hidden_file);
        assert_eq!(again["revision"],3);
        if let Some(child) = node["children"].as_array().and_then(|children| children.first()) {
            let child_key = child["src"].to_string();
            let changes = json!({(key.clone()):true,(child_key.clone()):child["visible"] != true});
            let request = json!({"id":id,"revision":3,"changes":changes});
            let warmed = call("warmEye",request.clone())?;
            let unchanged = call("get",json!({"id":id}))?;
            assert_eq!(unchanged["visibility"],again["visibility"]);
            assert_eq!(unchanged["previewFile"],again["previewFile"]);
            let applied = call("setEyes",request)?;
            assert_eq!(applied["previewFile"],warmed.as_array().unwrap().last().unwrap()["file"]);
            assert_eq!(applied["visibility"][&child_key],changes[&child_key]);
        }
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    #[ignore = "Requires Windows Photoshop and PSD_TEST_SOURCE from tools/psd-ui/test_workbench.ps1"]
    fn desktop_roundtrip() -> Outcome<()> {
        let source = std::env::var("PSD_TEST_SOURCE")?;
        let folder = std::env::temp_dir().join(format!("atelier-psd-sql-{}", Uuid::new_v4()));
        fs::create_dir(&folder)?;
        let db = folder.join("production-state.sqlite");
        let call = |action: &str, p: Value| run(db.clone(), "test-canvas".into(), action.into(), p);
        let doc = call("import", json!({"path":source}))?;
        let id = &doc["id"];
        let layer = doc["plan"]["nodes"]
            .as_array()
            .unwrap()
            .iter()
            .find(|n| n["name"] == "UI")
            .unwrap()["children"]
            .as_array()
            .unwrap()
            .iter()
            .find(|n| n["type"] == "image")
            .unwrap()["src"]
            .clone();
        assert!(run(
            db.clone(),
            "other-canvas".into(),
            "get".into(),
            json!({"id":id})
        )
        .is_err());
        let claim = json!({"id":id,"revision":0,"requestId":"row1","signature":"icon"});
        let token = call("claim", claim.clone())?["token"]
            .as_str()
            .unwrap()
            .to_owned();
        assert!(call("claim", claim.clone()).is_err());
        let queue = call(
            "batch",
            json!({"id":id,"revision":0,"layerId":layer,"model":"fixture","rows":[{"label":"方案一","prompt":"红色"}]}),
        )?;
        fs::copy(
            Path::new(&source).with_file_name("asset.png"),
            Path::new(string(&doc, "dir")?).join(format!("{token}-input.png")),
        )?;
        let receipt = call(
            "edit",
            json!({"id":id,"layerId":layer,"revision":0,"kind":"image","token":token,"label":"方案一","prompt":"红色","batchId":queue["id"]}),
        )?;
        assert_eq!(receipt["selectedName"],"方案一");
        assert_eq!(call("claim", claim.clone())?["receipt"], receipt);
        assert!(call(
            "claim",
            json!({"signature":"changed","requestId":"row1","id":id,"revision":0})
        )
        .is_err());
        assert!(call(
            "claim",
            json!({"signature":"new","requestId":"row2","id":id,"revision":0})
        )
        .is_err());
        let restored = call("get", json!({"id":id}))?;
        assert_eq!(restored["revision"], 1);
        assert!(restored["batch"].is_null());
        let output = folder.join("交付.psd");
        call("export", json!({"id":id,"path":output}))?;
        assert!(call("export", json!({"id":id,"path":output})).is_err());
        let exported = call("import", json!({"path":output}))?;
        assert_eq!(
            find_layer(
                &exported["plan"]["nodes"],
                receipt["selectedId"].as_i64().unwrap()
            )
            .unwrap()["name"],
            "方案一"
        );
        assert_eq!(
            find_layer(&exported["plan"]["nodes"], layer.as_i64().unwrap()).unwrap()["visible"],
            false
        );
        let set_eye = |revision: i64, visible: bool| -> Outcome<Value> {
            let claim = call("claim",json!({"id":id,"revision":revision,"requestId":format!("eye-{revision}"),"signature":visible.to_string()}))?;
            call("edit",json!({"id":id,"layerId":layer,"revision":revision,"kind":"visibility","visible":visible,"token":claim["token"]}))
        };
        set_eye(1,false)?;
        let hidden = call("get",json!({"id":id}))?;
        assert_eq!(hidden["file"], restored["file"]);
        assert!(hidden["previewFile"].is_string());
        let hidden_path = folder.join("hidden.psd");
        call("export",json!({"id":id,"path":hidden_path}))?;
        let hidden_copy = call("import",json!({"path":hidden_path}))?;
        let folder_id = hidden["layers"][layer.to_string()]["folderId"].as_i64().unwrap();
        assert_eq!(find_layer(&hidden_copy["plan"]["nodes"],folder_id).unwrap()["visible"],false);
        assert_eq!(find_layer(&hidden_copy["plan"]["nodes"],receipt["selectedId"].as_i64().unwrap()).unwrap()["visible"],true);
        set_eye(2,true)?;
        let shown = call("get",json!({"id":id}))?;
        assert!(shown["previewFile"].is_null());
        assert_eq!(shown["layers"],restored["layers"]);
        let in_flight = call("claim",json!({"id":id,"revision":3,"layerId":layer,"requestId":"in-flight","signature":"select"}))?;
        let protected = call("setMcpLock",json!({"id":id,"revision":3,"layerId":layer,"locked":true}))?;
        let key = layer.to_string();
        assert_eq!(protected["mcpLocks"][&key],"direct");
        assert_eq!(call("get",json!({"id":id}))?["mcpLocks"],protected["mcpLocks"]);
        let select = json!({"id":id,"revision":3,"layerId":layer,"kind":"select","selectedId":layer,"token":in_flight["token"]});
        assert!(call("edit",select.clone()).unwrap_err().to_string().contains("锁定"));
        let claim = json!({"id":id,"revision":4,"layerId":layer,"requestId":"restore-original","signature":"restore"});
        assert!(call("claim",claim.clone()).unwrap_err().to_string().contains("锁定"));
        let mut manual = claim;
        manual["manual"] = json!(true);
        let mut restore = select;
        restore["token"] = call("claim",manual)?["token"].clone();
        restore["manual"] = json!(true);
        restore["revision"] = json!(4);
        let restored_receipt = call("edit",restore)?;
        assert_eq!(restored_receipt["selectedName"],receipt["layerName"]);
        let path = folder.join("恢复原图.psd");
        call("export",json!({"id":id,"path":path}))?;
        let copy = call("import",json!({"path":path}))?;
        let original_id = layer.as_i64().unwrap();
        let original = find_layer(&copy["plan"]["nodes"],original_id).unwrap();
        assert_eq!(original["visible"],true);
        assert_eq!(original["name"],find_layer(&doc["plan"]["nodes"],original_id).unwrap()["name"]);
        let alternative = find_layer(&copy["plan"]["nodes"],receipt["selectedId"].as_i64().unwrap()).unwrap();
        assert_eq!(alternative["name"],"方案一");
        assert_eq!(alternative["visible"],false);
        let unlocked = call("setMcpLock",json!({"id":id,"revision":5,"layerId":layer,"locked":false}))?;
        assert_eq!(unlocked["mcpLocks"],json!({}));
        call("claim",json!({"id":id,"revision":6,"layerId":layer,"requestId":"after-unlock","signature":"edit"}))?;
        let rows = json!([{"label":"甲","prompt":"白"},{"label":"乙","prompt":"青"},{"label":"甲","prompt":"黑"}]);
        let mut batch_claim = json!({"id":id,"revision":6,"layerId":layer,"requestId":"batch","signature":"batch",
            "batch":{"model":"fixture","prefs":{"resolution":"4K"},"rows":rows}});
        let first = call("claim",batch_claim.clone())?;
        let stage = string(&first,"stage")?;
        let dir = Path::new(string(&doc,"dir")?);
        for i in 0..3 {
            fs::copy(Path::new(&source).with_file_name("asset.png"),dir.join(format!("{stage}-row-{i}.png")))?;
        }
        let mut apply = json!({"id":id,"layerId":layer,"revision":6,"kind":"batchImages","stage":stage,"token":first["token"]});
        call("setMcpLock",json!({"id":id,"revision":6,"layerId":layer,"locked":true}))?;
        assert!(call("edit",apply.clone()).is_err());
        call("fail",json!({"id":id,"token":first["token"]}))?;
        call("setMcpLock",json!({"id":id,"revision":7,"layerId":layer,"locked":false}))?;
        batch_claim["revision"] = json!(8); batch_claim["requestId"] = json!("resume-batch");
        let resumed = call("claim",batch_claim.clone())?;
        assert_eq!(resumed["stage"],stage);
        assert_eq!(resumed["ready"],json!([0,1,2]));
        apply["token"] = resumed["token"].clone(); apply["revision"] = json!(8);
        let batch_receipt = call("edit",apply)?;
        assert_eq!(batch_receipt["revision"],9);
        assert_eq!(call("claim",batch_claim)?["receipt"],batch_receipt);
        let final_psd = folder.join("批量方案.psd");
        call("export",json!({"id":id,"path":final_psd}))?;
        let reopened = call("import",json!({"path":final_psd}))?;
        let nodes = &reopened["plan"]["nodes"];
        assert_eq!(find_layer(nodes,original_id).unwrap()["visible"],false);
        for (i, variant) in batch_receipt["variants"].as_array().unwrap().iter().enumerate() {
            let node = find_layer(nodes,variant["id"].as_i64().unwrap()).unwrap();
            assert_eq!(node["name"],rows[i]["label"]);
            assert_eq!(node["visible"],i == 2);
            assert!(!dir.join(format!("{stage}-row-{i}.png")).exists());
        }
        assert_eq!(batch_receipt["variants"].as_array().unwrap().len(),3);
        fs::remove_dir_all(folder)?;
        Ok(())
    }
}

#[tauri::command]
pub async fn psd_workbench(
    state: tauri::State<'_, ProductionStateDbState>,
    owner: String,
    action: String,
    payload: Value,
) -> Result<Value, String> {
    let db = opened_path(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        run(db, owner, action, payload).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

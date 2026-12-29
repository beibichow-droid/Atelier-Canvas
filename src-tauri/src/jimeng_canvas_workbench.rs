//! Typed workbench actions for the official CLI. No shell or arbitrary CLI arguments.
use crate::jimeng_canvas_upscale::{run, data, query_operation};
use crate::jimeng_cli::{JimengCliError, TempReferences, prepare_ref_file, ensure_output_dir};
use serde_json::{json, Value};
use uuid::Uuid;

fn field<'a>(body: &'a Value, name: &str) -> Result<&'a str, JimengCliError> {
    body[name].as_str().filter(|v| !v.is_empty()).ok_or_else(|| JimengCliError::bad_request(format!("缺少 {name}")))
}
fn uuid_field(body: &Value, name: &str) -> Result<Uuid, JimengCliError> {
    Uuid::parse_str(field(body, name)?).map_err(|_| JimengCliError::bad_request("无效的项目或任务编号"))
}
fn node(body: &Value) -> Result<String, JimengCliError> {
    let n = field(body, "nodeId")?;
    if !n.starts_with("node_") || !n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return Err(JimengCliError::bad_request("无效的节点编号"));
    }
    Ok(format!("--node-id={n}"))
}
fn choice<'a>(body: &'a Value, key: &str, allowed: &[&str]) -> Result<&'a str, JimengCliError> {
    let value = field(body, key)?;
    if !allowed.contains(&value) { return Err(JimengCliError::bad_request(format!("不支持的 {key}"))); }
    Ok(value)
}
fn post_args(body: &Value) -> Result<Vec<String>, JimengCliError> {
    let action = field(body, "action")?;
    let command = match action {
        "cutout" => ["cutout", "image"], "upscale-video" => ["upscale", "video"],
        "interpolate" => ["interpolate", "video"], "promote" => ["promote", "video-sample"],
        _ => return Err(JimengCliError::bad_request("不支持的媒体操作")),
    };
    let mut args = vec!["node".into(), command[0].into(), command[1].into(),
        format!("--project-id={}", uuid_field(body, "projectId")?), node(body)?,
        format!("--submit-id={}", uuid_field(body, "submitId")?)];
    match action {
        "upscale-video" => args.push(format!("--resolution={}", choice(body, "resolution", &["2K", "4K"])?)),
        "promote" => args.push(format!("--resolution={}", choice(body, "resolution", &["480p", "720p", "1080p", "4K"])?)),
        "interpolate" => args.push(format!("--fps={}", choice(body, "fps", &["30", "60"])?)),
        _ => (),
    }
    if !body["creditCeiling"].is_null() {
        let ceiling = body["creditCeiling"].as_u64().ok_or_else(|| JimengCliError::bad_request("积分上限无效"))?;
        args.push(format!("--credit-ceiling={ceiling}"));
    }
    Ok(args)
}

const SAMPLE_MODELS: &[&str] = &["seedance_2.5_draft", "dreamina_kling_45_preview_draft"];

fn recreate_spec(model: &str) -> Result<(&'static [&'static str], &'static [&'static str], usize), JimengCliError> {
    match model {
        "dreamina_seedance_45_pro_recast" => Ok((&["object_swap", "motion_transfer", "creative_recast"], &["480p", "720p", "1080p"], 30)),
        "dreamina_wan_30_recast" => Ok((&["object_swap", "motion_transfer"], &["720p", "1080p"], 10)),
        _ => Err(JimengCliError::bad_request("不支持的视频复刻模型")),
    }
}

fn recreate_args(body: &Value) -> Result<Vec<String>, JimengCliError> {
    let model = field(body, "model")?;
    let (sub_modes, resolutions, max_refs) = recreate_spec(model)?;
    let sub_mode = choice(body, "subMode", sub_modes)?;
    let refs = body["refResourceIds"].as_array()
        .filter(|items| !items.is_empty() && items.len() <= max_refs)
        .ok_or_else(|| JimengCliError::bad_request(format!("请提供 1–{max_refs} 张参考图")))?;
    let mut seen = std::collections::HashSet::new();
    let mut args = vec!["node".into(), "recreate".into(), "video".into(),
        format!("--project-id={}", uuid_field(body, "projectId")?), node(body)?,
        format!("--submit-id={}", uuid_field(body, "submitId")?),
        format!("--model={model}"), format!("--sub-mode={sub_mode}")];
    if let Some(resolution) = body["resolution"].as_str().map(str::trim).filter(|s| !s.is_empty()) {
        let canonical = resolutions.iter().find(|r| r.eq_ignore_ascii_case(resolution))
            .ok_or_else(|| JimengCliError::bad_request("此视频复刻模型不支持所选分辨率"))?;
        args.push(format!("--resolution={canonical}"));
    }
    if let Some(prompt) = body["prompt"].as_str().map(str::trim).filter(|s| !s.is_empty()) {
        args.push(format!("--prompt={}", prompt.replace("{{", "\\{{")));
    }
    for item in refs {
        let id = Uuid::parse_str(item.as_str().unwrap_or_default())
            .map_err(|_| JimengCliError::bad_request("无效的复刻参考图资源编号"))?;
        if !seen.insert(id) {
            return Err(JimengCliError::bad_request("复刻参考图资源编号重复"));
        }
        args.push(format!("--ref=res:{id}"));
    }
    if !body["creditCeiling"].is_null() {
        let ceiling = body["creditCeiling"].as_u64().ok_or_else(|| JimengCliError::bad_request("积分上限无效"))?;
        args.push(format!("--credit-ceiling={ceiling}"));
    }
    Ok(args)
}

fn sample_source<'a>(detail: &'a Value, submit: &str) -> Option<&'a Value> {
    detail["nodes"].as_array()?.iter().find(|entry| {
        let source = &entry["node"];
        entry["result"] == "FOUND" && source["type"] == "video" && source["status"] == "success" &&
            source["generation"]["model"].as_str().is_some_and(|m| SAMPLE_MODELS.contains(&m)) && source["resources"].as_array()
                .is_some_and(|resources| resources.iter().any(|r| r["submitId"] == submit && r["status"] == "success"))
    })
}

pub async fn handle(body: Value) -> Result<Value, JimengCliError> {
    let action = field(&body, "action")?;
    if action == "cutout-project" {
        let project = crate::jimeng_canvas_generation::project().await?;
        return Ok(json!({"ok":true,"data":{"projectId":project}}));
    }
    if ["cutout", "upscale-video", "interpolate", "promote"].contains(&action) {
        // Return structured confirmation/errors unchanged; the UI retains submitId before dispatch.
        return run(post_args(&body)?, 180).await;
    }
    if action == "recreate" {
        return run(recreate_args(&body)?, 180).await;
    }
    if action == "projects" {
        let mut args = vec!["canvas".into(), "ls".into(), "--limit=100".into()];
        if let Some(cursor) = body["cursor"].as_str().filter(|s| !s.is_empty()) { args.push(format!("--cursor={cursor}")); }
        return run(args, 45).await;
    }
    if action == "catalog" { return run(vec!["director".into(), "catalog".into(), "--kind=builtin".into()], 45).await; }
    if action == "sample-model" {
        let model = match body["model"].as_str().filter(|s| !s.is_empty()) {
            Some(m) if SAMPLE_MODELS.contains(&m) => m,
            Some(_) => return Err(JimengCliError::bad_request("不支持的样片模型")),
            None => "seedance_2.5_draft",
        };
        return run(vec!["model".into(), model.into(), "--type=video".into()], 45).await;
    }
    let project = uuid_field(&body, "projectId")?;
    let project_arg = format!("--project-id={project}");
    if action == "recreate-inspect" {
        let model = field(&body, "model")?;
        recreate_spec(model)?;
        return run(vec!["node".into(), "recreate".into(), "video".into(), "inspect".into(),
            project_arg, node(&body)?, format!("--model={model}")], 45).await;
    }
    if action == "recreate-upload-ref" {
        let mut temps = TempReferences::default();
        let path = prepare_ref_file(field(&body, "file")?, "image", &mut temps).await?;
        let uploaded = data(&run(vec!["resource".into(), "upload".into(), project_arg,
            "--type=image".into(), format!("--file={}", path.to_string_lossy())], 180).await?)?;
        let resource = uuid_field(&uploaded, "resourceId")?;
        return Ok(json!({"ok":true,"data":{"resourceId":resource}}));
    }
    if action == "sample-source" {
        let submit = uuid_field(&body, "submitId")?.to_string();
        // Recover existing samples by their saved operation, never by title or video URL.
        for offset in (0..=1000).step_by(50) {
            let page = data(&run(vec!["node".into(), "ls".into(), project_arg.clone(), "--type=video".into(),
                "--status=success".into(), "--limit=50".into(), format!("--offset={offset}")], 45).await?)?;
            let items = page["items"].as_array().ok_or_else(|| JimengCliError::gateway("即梦节点列表无效"))?;
            if !items.is_empty() {
                let mut args = vec!["node".into(), "show".into(), project_arg.clone()];
                for item in items { args.push(node(item)?); }
                let detail = data(&run(args, 45).await?)?;
                if let Some(source) = sample_source(&detail, &submit) {
                    return Ok(json!({"ok":true,"data":{"nodes":[source]}}));
                }
            }
            if page["hasMore"] != true { break; }
        }
        return Err(JimengCliError::bad_request("未找到此任务的原始样片，样片可能已过期或被删除，请确认当前即梦账号"));
    }
    if action == "query" {
        let submit = uuid_field(&body, "submitId")?;
        let kind = choice(&body, "kind", &["image", "video"])?;
        let result = query_operation(&format!("canvas-generation:{kind}:{project}:{submit}"), project, submit, kind).await?;
        return Ok(json!({"ok":true,"data":result}));
    }
    if action == "nodes" {
        let offset = body["offset"].as_u64().unwrap_or(0);
        if offset > 1000 { return Err(JimengCliError::bad_request("已达到官方节点分页上限")); }
        return run(vec!["node".into(), "ls".into(), project_arg, "--limit=50".into(), format!("--offset={offset}")], 45).await;
    }
    if action == "show" { return run(vec!["node".into(), "show".into(), project_arg, node(&body)?], 45).await; }
    if action == "import" {
        let kind = choice(&body, "kind", &["image", "video"])?;
        let mut temps = TempReferences::default();
        let path = prepare_ref_file(field(&body, "file")?, kind, &mut temps).await?;
        let uploaded = data(&run(vec!["resource".into(), "upload".into(), project_arg.clone(),
            format!("--type={kind}"), format!("--file={}", path.to_string_lossy())], 180).await?)?;
        let resource = uuid_field(&uploaded, "resourceId")?;
        return run(vec!["node".into(), "create".into(), kind.into(), project_arg, node(&body)?,
            format!("--update-id={}", uuid_field(&body, "submitId")?),
            format!("--title={}", field(&body, "title")?), "--import-kind=local_upload".into(), format!("--resource-id={resource}")], 90).await;
    }
    let mut args = vec!["director".into()];
    match action {
        "director-recover" => { args.extend(["push".into(), project_arg.clone(), format!("--file={}", field(&body, "operationRef")?)]); }
        "director-create" => { args.extend(["create".into(), project_arg.clone(), format!("--title={}", field(&body, "title")?)]); }
        "director-show" => { args.extend(["show".into(), project_arg.clone(), node(&body)?]); }
        "director-apply" => {
            let commands = body["commands"].as_array().filter(|c| !c.is_empty() && c.len() <= 256)
                .ok_or_else(|| JimengCliError::bad_request("场景修改必须包含 1–256 个操作"))?;
            let allowed = ["object.add", "object.primitive", "object.preset", "object.set", "object.ground", "camera.add", "camera.delete", "camera.set", "camera.output", "storyboard.add",
                "workspace.select", "workspace.performance", "timeline.set", "keyframe.set", "camera.keyframe", "document.title", "environment.set"];
            if commands.iter().any(|c| !allowed.contains(&c["type"].as_str().unwrap_or_default())) {
                return Err(JimengCliError::bad_request("不支持的场景编辑操作"));
            }
            let path = ensure_output_dir().map_err(|e| JimengCliError::gateway(e.to_string()))?.join(format!("director_commands_{}.json", Uuid::new_v4()));
            tokio::fs::write(&path, serde_json::to_vec(commands).unwrap()).await.map_err(|e| JimengCliError::gateway(e.to_string()))?;
            let result = run(vec!["director".into(), "apply".into(), project_arg, node(&body)?, format!("--input={}", path.to_string_lossy())], 180).await;
            let _ = tokio::fs::remove_file(path).await;
            return result;
        }
        "director-preview" | "director-export" => {
            let preview = action == "director-preview";
            let kind = if preview { "image" } else { choice(&body, "kind", &["image", "video", "fbx"])? };
            args.extend([if preview {"preview".into()} else {"export".into()}, project_arg.clone(), node(&body)?]);
            if !preview { args.push(format!("--type={kind}")); }
            if kind == "fbx" { args.push(format!("--motion-id={}", field(&body, "motionId")?)); }
            else {
                args.push(format!("--workspace={}", choice(&body, "workspace", &["staging", "performance"])?));
                if body["storyboard"] == true { args.push("--storyboard".into()); }
                if kind == "image" { args.push(format!("--frame={}", body["frame"].as_u64().unwrap_or(0))); }
                args.push(format!("--long-edge={}", choice(&body, "longEdge", &["1280", "1920"])?));
            }
            let extension = match kind { "video" => "mp4", "fbx" => "fbx", _ => "png" };
            let path = ensure_output_dir().map_err(|e| JimengCliError::gateway(e.to_string()))?.join(format!("director_{}.{extension}", Uuid::new_v4()));
            args.push(format!("--output={}", path.to_string_lossy()));
            let mut result = run(args, 600).await?;
            if result["ok"] == true {
                if !tokio::fs::metadata(&path).await.is_ok_and(|m| m.len() > 0) { return Err(JimengCliError::gateway("导演台没有输出有效文件")); }
                result["data"]["mediaUrl"] = json!(format!("/output/{}", path.file_name().unwrap().to_string_lossy()));
            }
            return Ok(result);
        }
        _ => return Err(JimengCliError::bad_request("不支持的工作台操作")),
    }
    run(args, 180).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sample_recovery_matches_the_original_completed_video_operation() {
        let mut detail = json!({"nodes":[{"result":"FOUND","node":{"nodeId":"node_8xp76nf9js","type":"video",
            "status":"success","generation":{"model":"seedance_2.5_draft"},
            "resources":[{"submitId":"original","status":"success"}]}}]});
        assert_eq!(sample_source(&detail, "original").unwrap()["node"]["nodeId"], "node_8xp76nf9js");
        assert!(sample_source(&detail, "different").is_none());
        detail["nodes"][0]["node"]["generation"]["model"] = json!("seedance_2.5");
        assert!(sample_source(&detail, "original").is_none());
        detail["nodes"][0]["node"]["generation"]["model"] = json!("dreamina_kling_45_preview_draft");
        assert_eq!(sample_source(&detail, "original").unwrap()["node"]["nodeId"], "node_8xp76nf9js");
        detail["nodes"][0]["node"]["generation"]["model"] = json!("seedance_2.5_draft");
        detail["nodes"][0]["node"]["resources"][0]["status"] = json!("running");
        assert!(sample_source(&detail, "original").is_none());
    }
    #[test]
    fn cutout_uses_the_official_post_edit_command_with_stable_identity() {
        let project = Uuid::new_v4(); let submit = Uuid::new_v4();
        let args = post_args(&json!({"action":"cutout", "projectId":project, "nodeId":"node_abcdef1234", "submitId":submit})).unwrap();
        assert_eq!(args, vec!["node".to_string(), "cutout".into(), "image".into(), format!("--project-id={project}"),
            "--node-id=node_abcdef1234".into(), format!("--submit-id={submit}")]);
    }
    #[test]
    fn post_edit_keeps_identity_and_requires_explicit_credit_approval() {
        let mut b = json!({"action":"upscale-video","projectId":Uuid::new_v4().to_string(),"nodeId":"node_source","submitId":Uuid::new_v4().to_string(),"resolution":"4K"});
        let first = post_args(&b).unwrap();
        assert!(!first.iter().any(|s| s.starts_with("--credit")));
        b["creditCeiling"] = json!(8);
        let approved = post_args(&b).unwrap();
        assert_eq!(&approved[..first.len()], first);
        assert_eq!(approved.last().unwrap(), "--credit-ceiling=8");
        b["resolution"] = json!("8K"); assert!(post_args(&b).is_err());
        b["action"] = json!("cutout"); b["nodeId"] = json!("--run"); assert!(post_args(&b).is_err());
    }
    #[test]
    fn recreate_validates_models_sub_modes_resolutions_and_refs() {
        let project = Uuid::new_v4().to_string();
        let submit = Uuid::new_v4().to_string();
        let r1 = Uuid::new_v4().to_string();
        let r2 = Uuid::new_v4().to_string();
        let mut body = json!({
            "action": "recreate", "projectId": project, "nodeId": "node_src1234567", "submitId": submit,
            "model": "dreamina_seedance_45_pro_recast", "subMode": "creative_recast",
            "resolution": "1080P", "prompt": "替换 {{node:bad}}", "refResourceIds": [r1, r2]
        });
        let args = recreate_args(&body).unwrap();
        assert!(args.contains(&"--model=dreamina_seedance_45_pro_recast".into()));
        assert!(args.contains(&"--sub-mode=creative_recast".into()));
        assert!(args.contains(&"--resolution=1080p".into()));
        assert!(args.contains(&"--prompt=替换 \\{{node:bad}}".into()));
        assert!(args.contains(&format!("--ref=res:{r1}")));
        assert!(args.contains(&format!("--ref=res:{r2}")));
        assert!(!args.iter().any(|s| s.starts_with("--credit") || s == "--run"));
        body["creditCeiling"] = json!(20);
        assert_eq!(recreate_args(&body).unwrap().last().unwrap(), "--credit-ceiling=20");
        body["model"] = json!("dreamina_wan_30_recast");
        assert!(recreate_args(&body).is_err()); // creative_recast not supported on lite
        body["subMode"] = json!("object_swap");
        body["resolution"] = json!("480p");
        assert!(recreate_args(&body).is_err()); // 480p not supported on lite
        body["resolution"] = json!("720p");
        body["refResourceIds"] = json!([r1, r1]);
        assert!(recreate_args(&body).is_err()); // duplicate ref
        body["refResourceIds"] = json!([]);
        assert!(recreate_args(&body).is_err()); // empty refs
        body["refResourceIds"] = json!((0..11).map(|_| Uuid::new_v4().to_string()).collect::<Vec<_>>());
        assert!(recreate_args(&body).is_err()); // lite max 10
    }
}

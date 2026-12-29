//! All Jimeng generation uses the official dreamina-canvas CLI.
use crate::jimeng_canvas_upscale::{data, query_operation, run};
use crate::jimeng_cli::{GenerateImageRequest, GenerateVideoRequest, UpscaleImageRequest, JimengCliError, TempReferences, prepare_ref_file};
use serde_json::{json, Value};
use uuid::Uuid;

pub const TASK_PREFIX: &str = "canvas-generation:";
static CANVAS_CREATION: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
const CANVAS_NAME: &str = "桥豆麻衣 · CLI 生成";

fn catalog() -> Value {
    serde_json::from_str(include_str!("../../src/config/jimengCanvasModels.json")).expect("canvas model catalog")
}

fn model_name(model: &str, kind: &str) -> Result<String, JimengCliError> {
    let name = model.strip_prefix("canvas:").unwrap_or(model);
    let models = catalog();
    let item = models.as_array().unwrap().iter().find(|m| {
        (m["model"] == name || m["id"] == name) && m["type"].as_str().is_some_and(|t| t.eq_ignore_ascii_case(kind))
    }).ok_or_else(|| JimengCliError::bad_request("此型号未在官方画布 CLI 当前目录中提供，请重新选择即梦模型"))?;
    Ok(item["model"].as_str().unwrap().into())
}

// Resolve against the currently logged-in account each time; never reuse another account's canvas.
pub(super) async fn project() -> Result<Uuid, JimengCliError> {
    let _guard = CANVAS_CREATION.lock().await;
    let mut cursor = String::new();
    loop {
        let mut args = vec!["canvas".into(), "ls".into(), "--limit=100".into()];
        if !cursor.is_empty() { args.push(format!("--cursor={cursor}")); }
        let result = data(&run(args, 45).await?)?;
        if let Some(item) = result["items"].as_array().and_then(|items| items.iter().find(|item| item["name"] == CANVAS_NAME)) {
            return uuid(&item["projectId"]);
        }
        if result["hasMore"] != true { break; }
        let next = result["nextCursor"].as_str().unwrap_or_default();
        if next.is_empty() || next == cursor { return Err(JimengCliError::gateway("画布列表分页无效")); }
        cursor = next.into();
    }
    let id = Uuid::new_v4();
    data(&run(vec!["canvas".into(), "create".into(), CANVAS_NAME.into(), format!("--project-id={id}")], 45).await?)?;
    Ok(id)
}

fn uuid(value: &Value) -> Result<Uuid, JimengCliError> {
    Uuid::parse_str(value.as_str().unwrap_or_default()).map_err(|_| JimengCliError::bad_request("无效的画布或任务 ID"))
}

fn task_parts(id: &str) -> Result<(&str, Uuid, Uuid), JimengCliError> {
    let parts: Vec<_> = id.strip_prefix(TASK_PREFIX).unwrap_or_default().split(':').collect();
    if parts.len() != 3 || !["image", "video", "audio", "model3d"].contains(&parts[0]) { return Err(JimengCliError::bad_request("无效的画布生成任务 ID")); }
    Ok((parts[0], uuid(&json!(parts[1]))?, uuid(&json!(parts[2]))?))
}

fn pending(id: &str, kind: &str) -> Value {
    json!({"status":"pending", "jimeng_pending":true, "submit_id":id, "kind":kind})
}

pub async fn query(id: &str) -> Result<Value, JimengCliError> {
    let (kind, project, submit) = task_parts(id)?;
    query_operation(id, project, submit, kind).await
}

struct Plan {
    kind: &'static str,
    model: String,
    mode: &'static str,
    prompt: String,
    ratio: Option<String>,
    resolution: String,
    quality: Option<String>,
    background: Option<String>,
    duration: Option<u32>,
    refs: Vec<(String, &'static str)>,
}

fn validate(plan: &Plan, spec: &Value) -> Result<Vec<String>, JimengCliError> {
    let counts = ["image", "video", "audio"].map(|kind| plan.refs.iter().filter(|(_, k)| *k == kind).count());
    let candidates = spec["modes"].as_array().ok_or_else(|| JimengCliError::gateway("模型规格缺失"))?;
    let mode = candidates.iter().find(|mode| {
        if mode["name"] != plan.mode { return false; }
        let refs = &mode["references"];
        let total = plan.refs.len() as u64;
        if total < refs["min"].as_u64().unwrap_or(0) || total > refs["max"].as_u64().unwrap_or(0) { return false; }
        for (i, kind) in ["image", "video", "audio"].iter().enumerate() {
            let limits = refs["types"].as_array().and_then(|types| types.iter().find(|t| t["mediaType"] == *kind));
            let min = limits.and_then(|v| v["min"].as_u64()).unwrap_or(0);
            let max = limits.and_then(|v| v["max"].as_u64()).unwrap_or(0);
            if (counts[i] as u64) < min || (counts[i] as u64) > max { return false; }
        }
        refs["requireAnyOfTypes"].as_array().is_none_or(|types| types.iter().any(|t| plan.refs.iter().any(|(_, kind)| t == kind)))
    }).ok_or_else(|| JimengCliError::bad_request("当前模型不支持此生成方式或参考素材数量，请检查首尾帧和参考图/视频/音频"))?;
    let flags = mode["flags"].as_array().ok_or_else(|| JimengCliError::gateway("模型参数规格缺失"))?;
    let mut args = vec!["node".into(), "create".into(), plan.kind.into(), format!("--model={}", plan.model),
        format!("--mode={}", plan.mode), format!("--prompt={}", plan.prompt.replace("{{", "\\{{")), "--title=桥豆麻衣生成".into()];
    if let Some(flag) = flags.iter().find(|f| f["flag"] == "--count") {
        let count = flag["min"].as_u64().unwrap_or(1).max(1);
        if count > flag["max"].as_u64().unwrap_or(1) { return Err(JimengCliError::gateway("模型输出数量规格无效")); }
        args.push(format!("--count={count}"));
    }
    for (name, value) in [("--ratio", plan.ratio.as_deref()), ("--resolution", Some(plan.resolution.as_str()))] {
        let flag = flags.iter().find(|f| f["flag"] == name).ok_or_else(|| JimengCliError::gateway("模型参数规格缺失"))?;
        let Some(value) = value.filter(|v| !v.eq_ignore_ascii_case("auto") && !v.is_empty()) else {
            if flag["required"] == true { return Err(JimengCliError::bad_request(format!("此模型需要明确设置 {name}"))); }
            continue;
        };
        let canonical = flag["values"].as_array().and_then(|values| values.iter().filter_map(Value::as_str).find(|v| v.eq_ignore_ascii_case(value)))
            .ok_or_else(|| JimengCliError::bad_request(format!("此模型不支持 {name}={value}")))?;
        args.push(format!("{name}={canonical}"));
    }
    if let Some(quality) = &plan.quality {
        let supported = flags.iter().find(|f| f["flag"] == "--quality").and_then(|f| f["values"].as_array());
        if !supported.is_some_and(|values| values.iter().any(|v| v.as_str() == Some(quality.as_str()))) {
            return Err(JimengCliError::bad_request("此模型不支持所选画质"));
        }
        args.push(format!("--quality={quality}"));
    }
    if let Some(background) = plan.background.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        let supported = flags.iter().find(|f| f["flag"] == "--background").and_then(|f| f["values"].as_array())
            .ok_or_else(|| JimengCliError::bad_request("此模型不支持背景设置"))?;
        let canonical = supported.iter().filter_map(Value::as_str).find(|v| v.eq_ignore_ascii_case(background))
            .ok_or_else(|| JimengCliError::bad_request(format!("此模型不支持 --background={background}")))?;
        args.push(format!("--background={canonical}"));
    }
    if let Some(flag) = flags.iter().find(|f| f["flag"] == "--prompt") {
        let len = plan.prompt.encode_utf16().count() as u64;
        if len < flag["minLength"].as_u64().unwrap_or(0) || len > flag["maxLength"].as_u64().unwrap_or(u64::MAX) {
            return Err(JimengCliError::bad_request("提示词长度超出此模型的限制"));
        }
    }
    if let Some(duration) = plan.duration {
        let flag = flags.iter().find(|f| f["flag"] == "--duration").ok_or_else(|| JimengCliError::gateway("缺少时长规格"))?;
        if (duration as u64) < flag["min"].as_u64().unwrap_or(0) || (duration as u64) > flag["max"].as_u64().unwrap_or(0) {
            return Err(JimengCliError::bad_request("此模型不支持所选时长"));
        }
        args.push(format!("--duration={duration}"));
    }
    Ok(args)
}

fn apply_auto_image_ratio(plan: &mut Plan, spec: &Value, path: &std::path::Path) -> Result<(), JimengCliError> {
    let (width, height) = image::ImageReader::open(path)
        .and_then(|reader| reader.with_guessed_format())
        .map_err(|_| JimengCliError::bad_request("无法读取第一张参考图的尺寸"))?
        .into_dimensions().map_err(|_| JimengCliError::bad_request("无法读取第一张参考图的尺寸"))?;
    let ratio = width as f64 / height as f64;
    let values = spec["modes"].as_array().and_then(|modes| modes.iter().find(|m| m["name"] == plan.mode))
        .and_then(|mode| mode["flags"].as_array())
        .and_then(|flags| flags.iter().find(|f| f["flag"] == "--ratio"))
        .and_then(|flag| flag["values"].as_array())
        .ok_or_else(|| JimengCliError::gateway("模型比例规格缺失"))?;
    plan.ratio = values.iter().filter_map(Value::as_str).filter_map(|value| {
        let (w, h) = value.split_once(':')?;
        let (w, h) = (w.parse::<f64>().ok()?, h.parse::<f64>().ok()?);
        if w <= 0.0 || h <= 0.0 { return None; }
        Some((value, (ratio / (w / h)).ln().abs()))
    }).min_by(|a, b| a.1.total_cmp(&b.1)).map(|(value, _)| value.to_string());
    if plan.ratio.is_none() { return Err(JimengCliError::gateway("模型没有可用的图片比例")); }
    Ok(())
}

async fn generate(mut plan: Plan) -> Result<Value, JimengCliError> {
    let models = data(&run(vec!["model".into(), "ls".into(), format!("--type={}", plan.kind)], 45).await?)?;
    let spec = models["items"].as_array().and_then(|items| items.iter().find(|m| m["model"] == plan.model))
        .ok_or_else(|| JimengCliError::bad_request("当前账号的画布 CLI 未返回此模型，请刷新模型权限后重试"))?;
    let mut temps = TempReferences::default();
    let first_ref = if plan.kind == "image" && plan.ratio.as_deref().is_none_or(|v| v.is_empty() || v.eq_ignore_ascii_case("auto")) {
        if let Some((url, kind)) = plan.refs.first() {
            let path = prepare_ref_file(url, kind, &mut temps).await?;
            apply_auto_image_ratio(&mut plan, spec, &path)?;
            Some(path)
        } else { None }
    } else { None };
    let mut args = validate(&plan, spec)?;
    let output_count = args.iter().find_map(|arg| arg.strip_prefix("--count=").and_then(|n| n.parse::<u64>().ok())).unwrap_or(1);
    let project = project().await?;
    let project_arg = format!("--project-id={project}");
    args.push(project_arg.clone());
    for (index, (url, kind)) in plan.refs.iter().enumerate() {
        let path = if index == 0 && first_ref.is_some() { first_ref.as_ref().unwrap().clone() }
            else { prepare_ref_file(url, kind, &mut temps).await? };
        let uploaded = data(&run(vec!["resource".into(), "upload".into(), project_arg.clone(),
            format!("--file={}", path.to_string_lossy()), format!("--type={kind}")], 180).await?)?;
        args.push(format!("--ref=res:{}", uuid(&uploaded["resourceId"])?));
    }
    let saved = data(&run(args, 90).await?)?;
    let node = saved.pointer("/node/nodeId").and_then(Value::as_str).filter(|n| n.starts_with("node_"))
        .ok_or_else(|| JimengCliError::gateway("画布 CLI 未返回节点 ID"))?;
    quote_and_dispatch(plan.kind, node, project, output_count).await
}

async fn quote_and_dispatch(kind: &str, node: &str, project: Uuid, output_count: u64) -> Result<Value, JimengCliError> {
    let quote = data(&run(vec!["node".into(), "quote".into(), format!("--project-id={project}"), format!("--node-id={node}")], 45).await?)?;
    if quote["confirmable"] == false { return Err(JimengCliError::bad_request("当前任务无法报价或运行，请检查模型权限和参考素材")); }
    let id = format!("{TASK_PREFIX}{kind}:{project}:{}", Uuid::new_v4());
    // Only ask when the service itself requires a credit confirmation; fixed batches like V8.2 run directly otherwise.
    if quote["confirmationRequired"] == true {
        let ceiling = quote["totalMaxCredits"].as_u64().ok_or_else(|| JimengCliError::gateway("官方暂时无法确定积分报价，请稍后重试"))?;
        return Ok(json!({"status":"confirmation_required", "submit_id":id, "kind":kind,
            "node_id":node, "credit_ceiling":ceiling, "output_count":output_count}));
    }
    dispatch(&id, node, None).await
}

pub(super) const AUDIO_CATALOG: &str = include_str!("../../src/config/jimengCanvasAudioModels.json");

fn audio_model(model: &str) -> Result<(&str, &'static str), JimengCliError> {
    let name = model.strip_prefix("canvas:").unwrap_or(model);
    let models: Vec<Value> = serde_json::from_str(AUDIO_CATALOG).expect("canvas audio catalog");
    let item = models.iter().find(|item| item["model"] == name)
        .ok_or_else(|| JimengCliError::bad_request("此音频模型未在官方画布 CLI 当前目录中提供，请重新选择即梦音频模型"))?;
    Ok((name, if item["type"] == "Music" { "music" } else { "tts" }))
}

#[derive(serde::Deserialize)]
pub struct GenerateAudioRequest {
    pub prompt: String,
    pub model: String,
    pub scenario: Option<String>,
    pub voice_id: Option<String>,
    pub duration: Option<u32>,
    pub images: Option<Vec<String>>,
    pub audios: Option<Vec<String>>,
    pub videos: Option<Vec<String>>,
}

struct AudioPlan {
    model: String,
    mode: &'static str,
    prompt: String,
    scenario: Option<String>,
    voice: Option<String>,
    duration: Option<u32>,
    refs: Vec<(String, &'static str)>,
}

fn audio_args(plan: &AudioPlan, spec: &Value) -> Result<Vec<String>, JimengCliError> {
    let mode = spec["modes"].as_array().and_then(|modes| modes.iter().find(|m|
        m["name"] == plan.mode && m["scenario"].as_str() == plan.scenario.as_deref()))
        .ok_or_else(|| JimengCliError::bad_request("当前音频模型不支持此配音场景"))?;
    let refs = &mode["references"];
    let total = plan.refs.len() as u64;
    if total < refs["min"].as_u64().unwrap_or(0) || total > refs["max"].as_u64().unwrap_or(0) {
        return Err(JimengCliError::bad_request("参考素材数量超出此音频模型的限制"));
    }
    for kind in ["image", "video", "audio"] {
        let count = plan.refs.iter().filter(|(_, k)| *k == kind).count() as u64;
        let limits = refs["types"].as_array().and_then(|types| types.iter().find(|t| t["mediaType"] == kind));
        if count < limits.and_then(|v| v["min"].as_u64()).unwrap_or(0) || count > limits.and_then(|v| v["max"].as_u64()).unwrap_or(0) {
            return Err(JimengCliError::bad_request("参考素材类型或数量超出此音频模型的限制"));
        }
    }
    let groups = refs["mutuallyExclusiveTypeGroups"].as_array().into_iter().flatten().filter_map(Value::as_array);
    for exclusive in groups.chain(refs["mutuallyExclusiveTypes"].as_array()) {
        if exclusive.iter().filter(|t| plan.refs.iter().any(|(_, k)| *t == *k)).count() > 1 {
            return Err(JimengCliError::bad_request("全能配音的参考图不能与参考音频或视频同时使用"));
        }
    }
    let flags = mode["flags"].as_array().ok_or_else(|| JimengCliError::gateway("音频模型参数规格缺失"))?;
    if let Some(flag) = flags.iter().find(|f| f["flag"] == "--prompt") {
        let len = plan.prompt.encode_utf16().count() as u64;
        if len < flag["minLength"].as_u64().unwrap_or(0) || len > flag["maxLength"].as_u64().unwrap_or(u64::MAX) {
            return Err(JimengCliError::bad_request("文本长度超出此音频模型的限制"));
        }
    }
    let mut args = vec!["node".into(), "create".into(), "audio".into(), format!("--model={}", plan.model),
        format!("--mode={}", plan.mode), format!("--prompt={}", plan.prompt.replace("{{", "\\{{")), "--title=桥豆麻衣生成".into()];
    if let Some(scenario) = &plan.scenario { args.push(format!("--scenario={scenario}")); }
    let voice = plan.voice.as_deref().map(str::trim).filter(|v| !v.is_empty());
    let voice_flag = flags.iter().find(|f| f["flag"] == "--voice-id");
    if voice_flag.is_some_and(|f| f["required"] == true) && voice.is_none() {
        return Err(JimengCliError::bad_request("请先选择音色"));
    }
    if let Some(voice) = voice.filter(|_| voice_flag.is_some()) {
        args.push(format!("--voice-id={voice}"));
    }
    if plan.mode == "music" {
        let flag = flags.iter().find(|f| f["flag"] == "--duration").ok_or_else(|| JimengCliError::gateway("缺少音乐时长规格"))?;
        let duration = plan.duration.unwrap_or_else(|| flag["min"].as_u64().unwrap_or(30) as u32);
        if (duration as u64) < flag["min"].as_u64().unwrap_or(0) || (duration as u64) > flag["max"].as_u64().unwrap_or(0) {
            return Err(JimengCliError::bad_request(format!("音乐时长需在 {}–{} 秒之间",
                flag["min"].as_u64().unwrap_or(0), flag["max"].as_u64().unwrap_or(0))));
        }
        args.push(format!("--duration={duration}"));
    }
    Ok(args)
}

pub async fn generate_audio(req: GenerateAudioRequest) -> Result<Value, JimengCliError> {
    let (model, mode) = audio_model(&req.model)?;
    let mut refs: Vec<_> = req.images.unwrap_or_default().into_iter().map(|url| (url, "image")).collect();
    refs.extend(req.audios.unwrap_or_default().into_iter().map(|url| (url, "audio")));
    refs.extend(req.videos.unwrap_or_default().into_iter().map(|url| (url, "video")));
    let scenario = if matches!(model, "seed_audio_v1" | "seed_audio_v1_5") {
        Some(req.scenario.filter(|s| ["omni-dubbing", "text-reading"].contains(&s.as_str())).unwrap_or_else(|| "omni-dubbing".into()))
    } else { None };
    let plan = AudioPlan { model: model.into(), mode, prompt: req.prompt, scenario, voice: req.voice_id, duration: req.duration, refs };
    let models = data(&run(vec!["model".into(), "ls".into(), "--type=audio".into()], 45).await?)?;
    let spec = models["items"].as_array().and_then(|items| items.iter().find(|m| m["model"] == model))
        .ok_or_else(|| JimengCliError::bad_request("当前账号的画布 CLI 未返回此音频模型，请刷新模型权限后重试"))?;
    save_media("audio", audio_args(&plan, spec)?, &plan.refs).await
}

pub(super) const MODEL3D_CATALOG: &str = include_str!("../../src/config/jimengCanvas3DModels.json");

#[derive(serde::Deserialize)]
pub struct Generate3DRequest {
    model: String,
    prompt: String,
    images: Vec<String>,
    texture: String,
    quality: String,
    #[serde(default)]
    mode: Option<String>,
    #[serde(default)]
    smoothness: Option<String>,
    #[serde(default)]
    view_slots: Option<Vec<String>>,
    #[serde(default)]
    source_model_url: Option<String>,
}

fn model3d_mode(req: &Generate3DRequest) -> Result<&'static str, JimengCliError> {
    match req.mode.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some("add_texture") => Ok("add_texture"),
        Some("image_to_3d") => Ok("image_to_3d"),
        Some("text_to_3d") => Ok("text_to_3d"),
        Some(_) => Err(JimengCliError::bad_request("不支持的即梦 3D 模式")),
        None if req.images.is_empty() => Ok("text_to_3d"),
        None => Ok("image_to_3d"),
    }
}

fn model3d_args(req: &Generate3DRequest, spec: &Value) -> Result<Vec<String>, JimengCliError> {
    let mode = model3d_mode(req)?;
    let entry = spec["modes"].as_array().and_then(|modes| modes.iter().find(|m| m["name"] == mode))
        .ok_or_else(|| JimengCliError::bad_request(if mode == "add_texture" { "此即梦 3D 模型不支持添加纹理" } else { "此即梦 3D 模型需要参考图" }))?;
    let flag = |name: &str| entry["flags"].as_array().and_then(|flags| flags.iter().find(|f| f["flag"] == name));
    let mut args = vec!["node".into(), "create".into(), "model3d".into(), format!("--mode={mode}"),
        format!("--model={}", req.model), "--output-format=glb".into()];
    if mode == "add_texture" {
        if req.images.len() != 1 || req.source_model_url.as_deref().map(str::trim).is_none_or(|s| s.is_empty()) {
            return Err(JimengCliError::bad_request("添加纹理需要 1 张参考图和 1 个已有 GLB 模型"));
        }
        if !flag("--texture").and_then(|f| f["values"].as_array()).is_some_and(|v| v.iter().any(|x| x == req.texture.as_str())) {
            return Err(JimengCliError::bad_request("所选 3D 模型不支持此纹理"));
        }
        args.push(format!("--texture={}", req.texture));
        if !req.prompt.trim().is_empty() {
            return Err(JimengCliError::bad_request("添加纹理不支持输入提示词，请清空文字"));
        }
        return Ok(args);
    }
    if req.images.len() as u64 > entry["references"]["max"].as_u64().unwrap_or(0) {
        return Err(JimengCliError::bad_request("参考图数量超出此 3D 模型的限制"));
    }
    if mode == "image_to_3d" && req.images.is_empty() {
        return Err(JimengCliError::bad_request("图生 3D 需要至少 1 张参考图"));
    }
    for (name, value) in [("--texture", &req.texture), ("--quality", &req.quality)] {
        if !flag(name).and_then(|f| f["values"].as_array()).is_some_and(|v| v.iter().any(|x| x == value.as_str())) {
            return Err(JimengCliError::bad_request("所选 3D 模型不支持此纹理或质量"));
        }
        args.push(format!("{name}={value}"));
    }
    if let Some(smoothness) = req.smoothness.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let supported = flag("--smoothness").and_then(|f| f["values"].as_array())
            .ok_or_else(|| JimengCliError::bad_request("所选 3D 模型不支持表面平滑度设置"))?;
        let canonical = supported.iter().filter_map(Value::as_str).find(|v| v.eq_ignore_ascii_case(smoothness))
            .ok_or_else(|| JimengCliError::bad_request("所选 3D 模型不支持此表面平滑度"))?;
        args.push(format!("--smoothness={canonical}"));
    }
    if let Some(slots) = req.view_slots.as_deref().filter(|s| !s.is_empty()) {
        if mode != "image_to_3d" {
            return Err(JimengCliError::bad_request("仅图生 3D 支持指定视角槽位"));
        }
        if slots.len() != req.images.len() {
            return Err(JimengCliError::bad_request("视角槽位数量与参考图数量不一致"));
        }
        let spec_slots = entry["references"]["types"].as_array()
            .and_then(|types| types.iter().find(|t| t["mediaType"] == "image"))
            .and_then(|image| image["slots"].as_array())
            .ok_or_else(|| JimengCliError::bad_request("所选 3D 模型不支持多视角槽位"))?;
        let mut seen = std::collections::HashSet::new();
        for slot in slots {
            let key = slot.trim();
            if !spec_slots.iter().any(|s| s["key"].as_str() == Some(key)) {
                return Err(JimengCliError::bad_request(format!("不支持的视角槽位：{key}")));
            }
            if !seen.insert(key) {
                return Err(JimengCliError::bad_request(format!("视角槽位重复：{key}")));
            }
        }
        for required in spec_slots.iter().filter(|s| s["required"] == true) {
            if let Some(key) = required["key"].as_str() {
                if !seen.contains(key) {
                    return Err(JimengCliError::bad_request(format!("请指定必填视角槽位：{key}")));
                }
            }
        }
    }
    let prompt = req.prompt.trim();
    let len = prompt.encode_utf16().count() as u64;
    let prompt_flag = flag("--prompt");
    if len < prompt_flag.and_then(|f| f["minLength"].as_u64()).unwrap_or(0)
        || len > prompt_flag.and_then(|f| f["maxLength"].as_u64()).unwrap_or(0) {
        return Err(JimengCliError::bad_request("请检查 3D 提示词长度，图生 3D 请清空文字"));
    }
    if !prompt.is_empty() { args.push(format!("--prompt={}", prompt.replace("{{", "\\{{"))); }
    Ok(args)
}

pub async fn generate_3d(req: Generate3DRequest) -> Result<Value, JimengCliError> {
    let catalog: Vec<Value> = serde_json::from_str(MODEL3D_CATALOG).expect("canvas 3D catalog");
    if !catalog.iter().any(|m| m["model"] == req.model) { return Err(JimengCliError::bad_request("请选择即梦 3D 模型")); }
    let models = data(&run(vec!["model".into(), "ls".into(), "--type=model3d".into()], 45).await?)?;
    let spec = models["items"].as_array().and_then(|items| items.iter().find(|m| m["model"] == req.model))
        .ok_or_else(|| JimengCliError::bad_request("当前账号未提供此即梦 3D 模型"))?;
    let mode = model3d_mode(&req)?;
    let args = model3d_args(&req, spec)?;
    let mut refs: Vec<(String, &'static str)> = req.images.into_iter().map(|url| (url, "image")).collect();
    let view_slots = if mode == "image_to_3d" { req.view_slots.unwrap_or_default() } else { Vec::new() };
    if mode == "add_texture" {
        if let Some(model_url) = req.source_model_url.filter(|s| !s.trim().is_empty()) {
            refs.push((model_url, "model3d"));
        }
    }
    save_media_with_views("model3d", args, &refs, &view_slots).await
}

async fn save_media(media: &str, args: Vec<String>, refs: &[(String, &str)]) -> Result<Value, JimengCliError> {
    save_media_with_views(media, args, refs, &[]).await
}

async fn save_media_with_views(media: &str, mut args: Vec<String>, refs: &[(String, &str)], view_slots: &[String]) -> Result<Value, JimengCliError> {
    let project = project().await?;
    let project_arg = format!("--project-id={project}");
    args.push(project_arg.clone());
    let mut temps = TempReferences::default();
    for (index, (url, kind)) in refs.iter().enumerate() {
        let path = prepare_ref_file(url, kind, &mut temps).await?;
        let uploaded = data(&run(vec!["resource".into(), "upload".into(), project_arg.clone(),
            format!("--file={}", path.to_string_lossy()), format!("--type={kind}")], 180).await?)?;
        let resource_id = uuid(&uploaded["resourceId"])?;
        args.push(format!("--ref=res:{resource_id}"));
        if *kind == "image" {
            if let Some(slot) = view_slots.get(index).map(|s| s.trim()).filter(|s| !s.is_empty()) {
                args.push(format!("--view=res:{resource_id}={slot}"));
            }
        }
    }
    let saved = data(&run(args, 90).await?)?;
    let node = saved.pointer("/node/nodeId").and_then(Value::as_str).filter(|n| n.starts_with("node_"))
        .ok_or_else(|| JimengCliError::gateway("画布 CLI 未返回节点 ID"))?;
    quote_and_dispatch(media, node, project, 1).await
}

/// Public voice catalog for one audio model, all pages.
pub async fn voices(model: &str) -> Result<Value, JimengCliError> {
    let (model, _) = audio_model(model)?;
    let mut items = Vec::new();
    let mut offset = 0u64;
    for _ in 0..20 {
        let result = data(&run(vec!["voice".into(), "ls".into(), format!("--model={model}"), "--count=100".into(), format!("--offset={offset}")], 45).await?)?;
        let page = &result["models"][model];
        items.extend(page["items"].as_array().cloned().unwrap_or_default().into_iter().map(|v| json!({
            "voiceName": v["voiceName"], "voiceId": v["voiceId"], "tags": v.get("tags").cloned().unwrap_or(json!({})),
        })));
        let next = page["nextOffset"].as_u64().unwrap_or(0);
        if page["hasMore"] != true || next <= offset { break; }
        offset = next;
    }
    Ok(json!({"model": model, "voices": items}))
}

pub async fn generate_image(req: GenerateImageRequest) -> Result<Value, JimengCliError> {
    if req.force_size == Some(true) { return Err(JimengCliError::bad_request("画布 CLI 不支持自定义扩图尺寸，请在扩图工具中选择其他渠道的模型")); }
    let model = model_name(&req.model, "image")?;
    let refs: Vec<_> = req.reference_images.unwrap_or_default().into_iter().map(|url| (url, "image")).collect();
    generate(Plan { kind:"image", model, mode:if refs.is_empty() {"t2i"} else {"i2i"}, prompt:req.prompt,
        ratio:req.aspect_ratio, resolution:req.resolution.unwrap_or_else(|| "2K".into()), quality:req.quality, background:req.background, duration:None, refs }).await
}

pub async fn generate_video(req: GenerateVideoRequest) -> Result<Value, JimengCliError> {
    let model = model_name(&req.model, "video")?;
    let mut images = req.images.unwrap_or_default();
    let videos = req.videos.unwrap_or_default(); let audios = req.audios.unwrap_or_default();
    let frames = images.iter().any(|r| r.role.is_some());
    if frames {
        if images.iter().any(|r| !matches!(r.role.as_deref(), Some("first_frame" | "last_frame"))) ||
            images.iter().filter(|r| r.role.as_deref() == Some("first_frame")).count() != 1 || images.len() > 2 || !videos.is_empty() || !audios.is_empty() {
            return Err(JimengCliError::bad_request("首尾帧需要一张首帧和可选尾帧，不能混入其他参考素材"));
        }
        images.sort_by_key(|r| r.role.as_deref() == Some("last_frame"));
    }
    let mut refs: Vec<_> = images.into_iter().map(|r| (r.url, "image")).collect();
    refs.extend(videos.into_iter().map(|url| (url, "video")));
    refs.extend(audios.into_iter().map(|url| (url, "audio")));
    let frame_input = !refs.is_empty() && matches!(model.as_str(), "seedance_pro_fast" | "dreamina_kling_45_preview" | "dreamina_kling_45_preview_draft");
    let default_resolution = match model.as_str() {
        "seedance_2.5_draft" | "dreamina_kling_45_preview_draft" => "480P",
        "dreamina_kling_45_preview" => "1080P",
        _ => "720P",
    };
    generate(Plan { kind:"video", model, mode:if frames || frame_input {"first_last_frame"} else if refs.is_empty() {"t2v"} else {"m2v"}, prompt:req.prompt,
        ratio:req.aspect_ratio, resolution:req.resolution.unwrap_or_else(|| default_resolution.into()), quality:None, background:None, duration:Some(req.duration.unwrap_or(5)), refs }).await
}

async fn dispatch(id: &str, node: &str, token: Option<String>) -> Result<Value, JimengCliError> {
    let (kind, project, submit) = task_parts(id)?;
    let mut args = vec!["node".into(), "run".into(), format!("--project-id={project}"), format!("--node-id={node}"), format!("--submit-id={submit}")];
    if let Some(token) = token { args.push(format!("--credit-token={token}")); }
    // Once dispatch begins a transport error is ambiguous. Preserve the identity and query; never resubmit with a fresh ID.
    let raw = match run(args, 180).await { Ok(raw) => raw, Err(_) => return Ok(pending(id, kind)) };
    if let Some(ceiling) = confirmation_ceiling(&raw)? {
        return Ok(json!({"status":"confirmation_required", "submit_id":id, "kind":kind,
            "node_id":node, "credit_ceiling":ceiling}));
    }
    if raw["ok"] != true && (raw.get("partialData").is_some()
        || raw.pointer("/error/retryable") == Some(&Value::Bool(true))
        || matches!(raw.pointer("/error/code").and_then(Value::as_u64), Some(40008 | 40010 | 40011 | 40012 | 20089))) {
        return Ok(pending(id, kind));
    }
    let result = data(&raw)?;
    let item = result["items"].as_array().and_then(|items| items.iter().find(|item| item["submitId"] == submit.to_string()));
    if let Some(item) = item {
        if item["state"].as_str().is_some_and(|s| ["failed", "rejected", "canceled"].contains(&s.to_lowercase().as_str())) {
            return Err(JimengCliError::gateway(item.pointer("/error/message").and_then(Value::as_str).unwrap_or("画布生成提交失败")));
        }
    }
    Ok(pending(id, kind))
}

#[derive(serde::Deserialize)]
pub struct ConfirmRequest { pub submit_id: String, pub node_id: String, pub credit_ceiling: u64, pub resolution: Option<String>, pub model: Option<String> }

pub async fn confirm(req: ConfirmRequest) -> Result<Value, JimengCliError> {
    if !req.node_id.starts_with("node_") || !req.node_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return Err(JimengCliError::bad_request("无效的画布节点 ID"));
    }
    if req.submit_id.starts_with(crate::jimeng_canvas_upscale::TASK_PREFIX) || req.submit_id.starts_with(crate::jimeng_canvas_upscale::VIDEO_TASK_PREFIX) {
        return dispatch_upscale(&req.submit_id, &req.node_id, req.resolution.as_deref().unwrap_or_default(), req.model.as_deref(), Some(req.credit_ceiling)).await;
    }
    let (_, project, _) = task_parts(&req.submit_id)?;
    let approved = data(&run(vec!["node".into(), "confirm".into(), format!("--project-id={project}"),
        format!("--node-id={}", req.node_id), format!("--credit-ceiling={}", req.credit_ceiling)], 45).await?)?;
    let token = approved["creditConfirmationToken"].as_str().ok_or_else(|| JimengCliError::gateway("未返回积分确认凭据"))?;
    dispatch(&req.submit_id, &req.node_id, Some(token.into())).await
}

pub async fn upscale_image(req: UpscaleImageRequest) -> Result<Value, JimengCliError> {
    upscale(&req.image, &req.resolution, "image", None).await
}

#[derive(serde::Deserialize)]
pub struct UpscaleVideoRequest { pub video: String, pub resolution: String, pub model: Option<String> }

pub async fn upscale_video(req: UpscaleVideoRequest) -> Result<Value, JimengCliError> {
    upscale(&req.video, &req.resolution, "video", req.model.as_deref()).await
}

async fn upscale(source: &str, resolution: &str, kind: &str, model: Option<&str>) -> Result<Value, JimengCliError> {
    let resolution = resolution.to_uppercase();
    validate_upscale(kind, &resolution, model)?;
    let project = project().await?;
    let project_arg = format!("--project-id={project}");
    let mut temps = TempReferences::default();
    let path = prepare_ref_file(source, kind, &mut temps).await?;
    let uploaded = data(&run(vec!["resource".into(), "upload".into(), project_arg.clone(), format!("--type={kind}"),
        format!("--file={}", path.to_string_lossy())], 180).await?)?;
    let resource = uuid(&uploaded["resourceId"])?;
    let saved = data(&run(vec!["node".into(), "create".into(), kind.into(), project_arg,
        format!("--title={}", if kind == "video" { "桥豆麻衣超清原视频" } else { "桥豆麻衣超清原图" }), "--import-kind=local_upload".into(), format!("--resource-id={resource}")], 90).await?)?;
    let node = saved.pointer("/node/nodeId").and_then(Value::as_str)
        .ok_or_else(|| JimengCliError::gateway("画布 CLI 未返回原素材节点 ID"))?;
    let prefix = if kind == "video" { crate::jimeng_canvas_upscale::VIDEO_TASK_PREFIX } else { crate::jimeng_canvas_upscale::TASK_PREFIX };
    let id = format!("{prefix}{project}:{}", Uuid::new_v4());
    dispatch_upscale(&id, node, &resolution, model, None).await
}

fn validate_upscale(kind: &str, resolution: &str, model: Option<&str>) -> Result<(), JimengCliError> {
    let allowed: &[&str] = match (kind, model) {
        ("image", None) => &["2K", "4K", "8K"],
        ("video", None) => &["2K", "4K"],
        ("video", Some("video_upscale_mediakit_fast" | "video_upscale_mediakit_standard" |
            "video_upscale_mediakit_professional" | "video_upscale_mediakit_generative")) => &["1080P", "2K", "4K", "6K", "8K"],
        _ => return Err(JimengCliError::bad_request("不支持的即梦超清模型")),
    };
    if !allowed.contains(&resolution) { return Err(JimengCliError::bad_request("即梦超清模型不支持此分辨率")); }
    Ok(())
}

fn confirmation_ceiling(raw: &Value) -> Result<Option<u64>, JimengCliError> {
    if raw.pointer("/error/code").and_then(Value::as_u64) == Some(40018) ||
        raw.pointer("/error/class").and_then(Value::as_str) == Some("confirmation_required") ||
        raw.pointer("/error/code").and_then(Value::as_str).is_some_and(|s| s.ends_with("confirmation_required")) {
        return raw.pointer("/creditConfirmation/minimumCreditCeiling").and_then(Value::as_u64).map(Some)
            .ok_or_else(|| JimengCliError::gateway("官方未返回有效积分报价，请稍后重试"));
    }
    Ok(None)
}

fn upscale_response(raw: &Value, id: &str, node: &str, resolution: &str) -> Result<Value, JimengCliError> {
    let kind = if id.starts_with(crate::jimeng_canvas_upscale::VIDEO_TASK_PREFIX) { "video" } else { "image" };
    if let Some(ceiling) = confirmation_ceiling(raw)? {
        return Ok(json!({"status":"confirmation_required", "kind":kind, "submit_id":id,
            "node_id":node, "resolution":resolution, "credit_ceiling":ceiling}));
    }
    if raw["ok"] != true && raw.get("partialData").is_some() { return Ok(pending(id, kind)); }
    let result = data(raw)?;
    if let Some(item) = result["items"].as_array().and_then(|items| items.first()) {
        if item["state"].as_str().is_some_and(|s| ["failed", "rejected", "canceled"].contains(&s.to_lowercase().as_str())) {
            return Err(JimengCliError::gateway(item.pointer("/error/message").and_then(Value::as_str).unwrap_or("即梦超清提交失败")));
        }
    }
    Ok(pending(id, kind))
}

fn upscale_args(id: &str, node: &str, resolution: &str, model: Option<&str>, ceiling: Option<u64>) -> Result<Vec<String>, JimengCliError> {
    let kind = if id.starts_with(crate::jimeng_canvas_upscale::VIDEO_TASK_PREFIX) { "video" } else { "image" };
    validate_upscale(kind, resolution, model)?;
    let (project, submit) = crate::jimeng_canvas_upscale::task_parts(id)?;
    let mut args = vec!["node".into(), "upscale".into(), kind.into(), format!("--project-id={project}"),
        format!("--node-id={node}"), format!("--submit-id={submit}"), format!("--resolution={resolution}")];
    if kind == "image" { args.push("--mode=pro".into()); }
    if let Some(model) = model { args.push(format!("--model={model}")); }
    if let Some(ceiling) = ceiling { args.push(format!("--credit-ceiling={ceiling}")); }
    Ok(args)
}

async fn dispatch_upscale(id: &str, node: &str, resolution: &str, model: Option<&str>, ceiling: Option<u64>) -> Result<Value, JimengCliError> {
    let args = upscale_args(id, node, resolution, model, ceiling)?;
    let kind = if id.starts_with(crate::jimeng_canvas_upscale::VIDEO_TASK_PREFIX) { "video" } else { "image" };
    let raw = match run(args, 180).await { Ok(raw) => raw, Err(_) => return Ok(pending(id, kind)) };
    let mut result = upscale_response(&raw, id, node, resolution)?;
    if let Some(model) = model { result["model"] = json!(model); }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn video_upscale_uses_video_command_and_recovers_the_original_approved_operation() {
        let project = Uuid::new_v4(); let submit = Uuid::new_v4();
        let id = format!("{}{project}:{submit}", crate::jimeng_canvas_upscale::VIDEO_TASK_PREFIX);
        for resolution in ["2K", "4K"] {
            let args = upscale_args(&id, "node_source", resolution, None, None).unwrap();
            assert_eq!(args, vec!["node".to_string(), "upscale".into(), "video".into(), format!("--project-id={project}"),
                "--node-id=node_source".into(), format!("--submit-id={submit}"), format!("--resolution={resolution}")]);
            let approved = upscale_args(&id, "node_source", resolution, None, Some(12)).unwrap();
            assert_eq!(&approved[..args.len()], args);
            assert_eq!(approved.last().unwrap(), "--credit-ceiling=12");
        }
        assert!(upscale_args(&id, "node_source", "8K", None, None).is_err());
        let volc = Some("video_upscale_mediakit_fast");
        let args = upscale_args(&id, "node_source", "8K", volc, Some(12)).unwrap();
        assert!(args.contains(&"--model=video_upscale_mediakit_fast".into()));
        assert!(upscale_args(&id, "node_source", "4K", Some("unknown"), None).is_err());
        let quote = json!({"ok":false,"error":{"class":"confirmation_required"},"creditConfirmation":{"minimumCreditCeiling":12}});
        assert_eq!(upscale_response(&quote, &id, "node_source", "4K").unwrap(), json!({"status":"confirmation_required", "kind":"video",
            "submit_id":id,"node_id":"node_source","resolution":"4K","credit_ceiling":12}));
        assert_eq!(upscale_response(&json!({"ok":true,"data":{"items":[{"state":"ACCEPTED"}]}}), &id, "node_source", "4K").unwrap()["kind"], "video");
        assert_eq!(crate::jimeng_canvas_upscale::task_parts(&id).unwrap(), (project, submit));
    }

    #[test]
    fn supported_saved_models_keep_their_identity_on_canvas() {
        for item in catalog().as_array().unwrap() {
            let kind = item["type"].as_str().unwrap().to_lowercase();
            let model = item["model"].as_str().unwrap();
            assert_eq!(model_name(item["id"].as_str().unwrap(), &kind).unwrap(), model);
            assert_eq!(model_name(&format!("canvas:{model}"), &kind).unwrap(), model);
        }
        assert!(model_name("5.0", "image").is_err());
        assert!(model_name("seedance1.5pro", "video").is_err());
        for (id, model) in [("jimeng-cli-canvas-minimax-h3", "minimax_h3")] {
            assert!(model_name(id, "video").is_err());
            assert!(model_name(&format!("canvas:{model}"), "video").is_err());
        }
    }

    #[test]
    fn upscale_confirmation_preserves_source_submission_quality_and_exact_ceiling() {
        let id = format!("canvas-upscale:{}:{}", Uuid::new_v4(), Uuid::new_v4());
        let raw = json!({"ok":false, "error":{"code":40018},
            "creditConfirmation":{"minimumCreditCeiling":8}, "partialData":{"items":[{"sourceNodeId":"node_source"}]}});
        assert_eq!(upscale_response(&raw, &id, "node_source", "4K").unwrap(), json!({
            "status":"confirmation_required", "kind":"image", "submit_id":id,
            "node_id":"node_source", "resolution":"4K", "credit_ceiling":8}));
        assert!(confirmation_ceiling(&json!({"error":{"code":"cli.generation_confirmation_required"}})).is_err());
        assert!(upscale_response(&json!({"ok":true,"data":{"items":[{"state":"REJECTED","error":{"message":"not eligible"}}]}}),
            &id, "node_source", "4K").unwrap_err().message.contains("not eligible"));
        assert_eq!(upscale_response(&json!({"ok":true,"data":{"items":[{"state":"ACCEPTED"}]}}),
            &id, "node_source", "4K").unwrap()["submit_id"], id);
    }

    fn spec(kind: &str, count: u64, resolution: &str) -> Value {
        json!({"modes":[{"name": if kind == "image" {"i2i"} else {"m2v"},
            "flags":[{"flag":"--ratio","required":true,"values":["1:1"]},
                {"flag":"--resolution","required":true,"values":[resolution]},
                {"flag":"--duration","min":4,"max":30}, {"flag":"--prompt","minLength":0,"maxLength":2000}],
            "references":{"min":1,"max":count,"types":[{"mediaType":"image","min":0,"max":count}],"requireAnyOfTypes":["image"]}}]})
    }

    #[test]
    fn auto_image_ratio_uses_first_reference_and_live_supported_values() {
        let mut model = spec("image", 10, "1.5K");
        model["modes"][0]["flags"][0]["values"] = json!(["21:9", "16:9", "3:2", "4:3", "1:1", "3:4", "2:3", "9:16"]);
        let mut plan = Plan { kind:"image", model:"high_aes_general_v50_flash".into(), mode:"i2i", prompt:"test".into(),
            ratio:Some("Auto".into()), resolution:"1.5K".into(), quality:None, background:None, duration:None,
            refs:vec![("first.png".into(), "image"), ("second.png".into(), "image")] };
        let path = std::env::temp_dir().join(format!("jimeng-ratio-test-{}.png", Uuid::new_v4()));
        for (width, height, expected) in [(1600, 900, "16:9"), (900, 1600, "9:16"), (512, 512, "1:1"), (1500, 1000, "3:2")] {
            image::RgbImage::new(width, height).save(&path).unwrap();
            apply_auto_image_ratio(&mut plan, &model, &path).unwrap();
            assert!(validate(&plan, &model).unwrap().contains(&format!("--ratio={expected}")));
        }
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn validates_discovered_limits_without_truncating_references_or_switching_models() {
        let mut plan = Plan { kind:"image", model:"jm_image_model_yc_mj82".into(), mode:"i2i", prompt:"test {{literal}}".into(),
            ratio:Some("1:1".into()), resolution:"2k".into(), quality:None, background:None, duration:None,
            refs:(0..20).map(|i| (format!("{i}.png"), "image")).collect() };
        let args = validate(&plan, &spec("image", 20, "2K")).unwrap();
        assert!(args.contains(&"--model=jm_image_model_yc_mj82".into()));
        assert!(args.contains(&"--resolution=2K".into()));
        assert!(args.contains(&"--prompt=test \\{{literal}}".into()));
        assert!(!args.iter().any(|a| a == "--yes" || a == "--run"));
        plan.refs.push(("extra.png".into(), "image"));
        assert!(validate(&plan, &spec("image", 20, "2K")).is_err());
        plan.refs = vec![("ref.mp4".into(), "video")];
        assert!(validate(&plan, &spec("image", 20, "2K")).is_err());
        plan.refs = vec![("ref.png".into(), "image")];
        plan.ratio = Some("Auto".into());
        assert!(validate(&plan, &spec("image", 20, "2K")).is_err());
    }

    #[test]
    fn output_count_follows_each_modes_live_constraints() {
        for mode in ["i2i", "t2i"] {
            let plan = Plan { kind:"image", model:"jm_image_model_yc_mj82".into(), mode, prompt:"test".into(),
                ratio:Some("1:1".into()), resolution:"2K".into(), quality:None, background:None, duration:None,
                refs:if mode == "i2i" { vec![("ref.png".into(), "image")] } else { vec![] } };
            let mut model = spec("image", 20, "2K");
            model["modes"][0]["name"] = json!(mode);
            model["modes"][0]["references"]["min"] = json!(0);
            model["modes"][0]["references"].as_object_mut().unwrap().remove("requireAnyOfTypes");
            model["modes"][0]["flags"].as_array_mut().unwrap().push(json!({"flag":"--count","required":true,"min":4,"max":4}));
            assert!(validate(&plan, &model).unwrap().contains(&"--count=4".into()));
            model["modes"][0]["flags"].as_array_mut().unwrap().last_mut().unwrap()["min"] = json!(1);
            assert!(validate(&plan, &model).unwrap().contains(&"--count=1".into()));
            model["modes"][0]["flags"].as_array_mut().unwrap().last_mut().unwrap()["min"] = json!(5);
            assert!(validate(&plan, &model).is_err());
            model["modes"][0]["flags"].as_array_mut().unwrap().pop();
            assert!(!validate(&plan, &model).unwrap().iter().any(|arg| arg.starts_with("--count=")));
        }
    }

    #[test]
    fn resolution_and_duration_follow_flags_not_vip_entitlement_metadata() {
        let mut plan = Plan { kind:"video", model:"seedance_2.5".into(), mode:"m2v", prompt:"test".into(),
            ratio:Some("1:1".into()), resolution:"480P".into(), quality:None, background:None, duration:Some(30), refs:vec![("ref.png".into(), "image")] };
        let mut model = spec("video", 30, "480p");
        model["modes"][0]["vipResolutions"] = json!(["480p", "1080p"]);
        assert!(validate(&plan, &model).unwrap().contains(&"--resolution=480p".into()));
        plan.resolution = "1080P".into();
        assert!(validate(&plan, &model).is_err());
        plan.resolution = "480P".into(); plan.duration = Some(31);
        assert!(validate(&plan, &model).is_err());
    }

    #[test]
    fn single_frame_and_multimodal_reference_limits_are_distinct() {
        let mut model = spec("video", 9, "720P");
        let mut frame_mode = model["modes"][0].clone();
        frame_mode["name"] = json!("first_last_frame");
        frame_mode["references"] = json!({"min":1,"max":1,"types":[{"mediaType":"image","min":1,"max":1}]});
        model["modes"].as_array_mut().unwrap().push(frame_mode);
        let mut plan = Plan { kind:"video", model:"happyhorse_1.1".into(), mode:"first_last_frame", prompt:"test".into(),
            ratio:Some("1:1".into()), resolution:"720P".into(), quality:None, background:None, duration:Some(5), refs:vec![("first.png".into(), "image")] };
        assert!(validate(&plan, &model).unwrap().contains(&"--mode=first_last_frame".into()));
        plan.refs.push(("last.png".into(), "image"));
        assert!(validate(&plan, &model).is_err());
        plan.mode = "m2v";
        assert!(validate(&plan, &model).unwrap().contains(&"--mode=m2v".into()));
    }

    fn audio_spec() -> Value {
        json!({"modes":[
            {"scenario":"omni-dubbing","name":"tts","flags":[{"flag":"--scenario","required":true},{"flag":"--voice-id","required":false},{"flag":"--prompt","required":true,"minLength":1,"maxLength":3000}],
             "references":{"min":0,"max":3,"types":[{"mediaType":"image","min":0,"max":1},{"mediaType":"audio","min":0,"max":3}],"mutuallyExclusiveTypes":["image","audio"]}},
            {"scenario":"text-reading","name":"tts","flags":[{"flag":"--voice-id","required":true},{"flag":"--prompt","required":true,"minLength":1,"maxLength":3000}],
             "references":{"min":0,"max":1,"types":[{"mediaType":"audio","min":0,"max":1}]}},
            {"name":"music","flags":[{"flag":"--prompt","required":true,"minLength":1,"maxLength":4000},{"flag":"--duration","required":true,"min":30,"max":360}],
             "references":{"min":0,"max":0,"types":[]}}]})
    }

    #[test]
    fn audio_args_follow_discovered_scenarios_voices_and_limits() {
        let mut plan = AudioPlan { model:"seed_audio_v1".into(), mode:"tts", prompt:"雨声".into(), scenario:Some("omni-dubbing".into()),
            voice:Some("voice-123".into()), duration:None, refs:vec![("a.mp3".into(), "audio")] };
        let args = audio_args(&plan, &audio_spec()).unwrap();
        assert!(args.contains(&"--scenario=omni-dubbing".into()) && args.contains(&"--voice-id=voice-123".into()));
        plan.refs.push(("b.png".into(), "image"));
        assert!(audio_args(&plan, &audio_spec()).is_err());
        plan.refs.clear(); plan.scenario = Some("text-reading".into()); plan.voice = None;
        assert!(audio_args(&plan, &audio_spec()).is_err());
        plan.voice = Some("voice-456".into());
        assert!(audio_args(&plan, &audio_spec()).unwrap().contains(&"--voice-id=voice-456".into()));
        let mut music = AudioPlan { model:"seed_music_1.0".into(), mode:"music", prompt:"钢琴".into(), scenario:None, voice:None, duration:None, refs:vec![] };
        assert!(audio_args(&music, &audio_spec()).unwrap().contains(&"--duration=30".into()));
        music.duration = Some(400);
        assert!(audio_args(&music, &audio_spec()).is_err());
        assert!(audio_model("canvas:seed_music_1.0").is_ok() && audio_model("canvas:speech_v_v3").is_ok() && audio_model("canvas:speech_v_v4").is_ok() && audio_model("suno").is_err());
        let project = Uuid::new_v4(); let submit = Uuid::new_v4();
        assert_eq!(task_parts(&format!("{TASK_PREFIX}audio:{project}:{submit}")).unwrap().0, "audio");
    }

    #[test]
    fn image_background_validates_against_live_flag_values() {
        let mut model = spec("image", 10, "2K");
        let mut plan = Plan { kind:"image", model:"seedream_5.5".into(), mode:"i2i", prompt:"test".into(),
            ratio:Some("1:1".into()), resolution:"2K".into(), quality:None, background:Some("transparent".into()), duration:None,
            refs:vec![("ref.png".into(), "image")] };
        assert!(validate(&plan, &model).is_err());
        model["modes"][0]["flags"].as_array_mut().unwrap().push(json!({"flag":"--background","values":["auto","opaque","transparent"]}));
        assert!(validate(&plan, &model).unwrap().contains(&"--background=transparent".into()));
        plan.background = Some("invalid".into());
        assert!(validate(&plan, &model).is_err());
        plan.background = None;
        assert!(!validate(&plan, &model).unwrap().iter().any(|a| a.starts_with("--background=")));
    }

    #[test]
    fn model3d_checks_live_inputs_settings_and_identity() {
        let spec = json!({"modes":[
            {"name":"image_to_3d","references":{"max":6,"types":[{"mediaType":"image","min":1,"max":6,"slots":[
                {"key":"front","required":true},{"key":"back"},{"key":"left"},{"key":"right"},{"key":"top"},{"key":"bottom"}]}]},"flags":[
                {"flag":"--prompt","minLength":0,"maxLength":0},
                {"flag":"--texture","values":["standard","detailed"]},
                {"flag":"--quality","values":["medium","high"]},
                {"flag":"--smoothness","values":["smooth","micro"]}]},
            {"name":"add_texture","references":{"max":2},"flags":[
                {"flag":"--prompt","minLength":0,"maxLength":0},
                {"flag":"--texture","values":["standard","detailed"]}]}
        ]});
        let mut req = Generate3DRequest { model:"seed3d_3_0".into(), images:vec!["ref".into();6], prompt:String::new(),
            texture:"detailed".into(), quality:"high".into(), mode:None, smoothness:Some("micro".into()),
            view_slots:Some(vec!["front".into(),"back".into(),"left".into(),"right".into(),"top".into(),"bottom".into()]),
            source_model_url:None };
        let args = model3d_args(&req, &spec).unwrap();
        for flag in ["--mode=image_to_3d","--texture=detailed","--quality=high","--smoothness=micro","--output-format=glb"] {
            assert!(args.iter().any(|arg| arg == flag));
        }
        assert!(!args.iter().any(|a| a.starts_with("--prompt") || a.starts_with("--count")));
        req.smoothness = Some("invalid".into());
        assert!(model3d_args(&req, &spec).is_err());
        req.smoothness = None;
        req.view_slots = Some(vec!["back".into(),"left".into(),"right".into(),"top".into(),"bottom".into(),"top".into()]);
        assert!(model3d_args(&req, &spec).is_err());
        req.view_slots = Some(vec!["back".into(),"left".into(),"right".into(),"top".into(),"bottom".into()]);
        assert!(model3d_args(&req, &spec).is_err());
        req.view_slots = None;
        req.quality = "invalid".into();
        assert!(model3d_args(&req, &spec).is_err());
        req.quality = "high".into();
        req.images.push("extra".into());
        assert!(model3d_args(&req, &spec).is_err());
        req.images.clear();
        assert!(model3d_args(&req, &spec).is_err());
        let tex_req = Generate3DRequest { model:"seed3d_3_0".into(), images:vec!["ref.png".into()], prompt:String::new(),
            texture:"detailed".into(), quality:"medium".into(), mode:Some("add_texture".into()), smoothness:None,
            view_slots:None, source_model_url:Some("model.glb".into()) };
        let tex_args = model3d_args(&tex_req, &spec).unwrap();
        assert!(tex_args.contains(&"--mode=add_texture".into()) && tex_args.contains(&"--texture=detailed".into()));
        assert!(!tex_args.iter().any(|a| a.starts_with("--quality=") || a.starts_with("--smoothness=")));
        let id = format!("{TASK_PREFIX}model3d:{}:{}", Uuid::new_v4(), Uuid::new_v4());
        assert_eq!(task_parts(&id).unwrap().0, "model3d");
    }

    #[test]
    fn seed_audio_15_allows_voice_with_video_but_not_image_with_video() {
        let spec = json!({"modes":[{"name":"tts","scenario":"omni-dubbing","flags":[{"flag":"--prompt","maxLength":10000}],
            "references":{"max":7,"types":[{"mediaType":"image","max":1},{"mediaType":"audio","max":6},{"mediaType":"video","max":1}],
                "mutuallyExclusiveTypeGroups":[["image","audio"],["image","video"]]}}]});
        let mut plan = AudioPlan { model:"seed_audio_v1_5".into(), mode:"tts", scenario:Some("omni-dubbing".into()),
            prompt:"测试".into(), voice:None, duration:None, refs:vec![("a".into(),"audio"),("v".into(),"video")] };
        assert!(audio_args(&plan, &spec).is_ok());
        plan.refs[0] = ("i".into(),"image");
        assert!(audio_args(&plan, &spec).is_err());
    }

    #[test]
    fn task_identity_is_typed_and_never_reinterpreted_as_a_legacy_submit_id() {
        let project = Uuid::new_v4(); let submit = Uuid::new_v4();
        let id = format!("{TASK_PREFIX}video:{project}:{submit}");
        assert_eq!(task_parts(&id).unwrap(), ("video", project, submit));
        assert!(task_parts("canvas-generation:audio:bad:bad").is_err());
        assert!(task_parts(&format!("canvas-upscale:{project}:{submit}")).is_err());
        assert!(model_name("seedance2.5", "video").is_err());
        assert!(model_name("canvas:seedream_5.0_lite", "video").is_err());
        assert_eq!(model_name("canvas:seedream_5.0_lite", "image").unwrap(), "seedream_5.0_lite");
    }
}

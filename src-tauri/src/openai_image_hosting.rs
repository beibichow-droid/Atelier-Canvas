use super::{ProxyFetchArgs, ProxyFetchRawResponse};
use serde::Deserialize;
use serde_json::{json, Value};
use std::future::Future;
use base64::Engine;

#[derive(Deserialize)]
pub(crate) struct ImageHostUpload {
    command: String,
    args: Value,
}

fn official_image_request(args: &ProxyFetchArgs) -> bool {
    let Ok(url) = reqwest::Url::parse(&args.url) else { return false; };
    args.method.eq_ignore_ascii_case("POST") && url.origin().ascii_serialization() == "https://api.openai.com"
        && matches!(url.path().trim_end_matches('/'), "/v1/images/generations" | "/v1/images/edits")
}

async fn upload_image(command: &str, args: Value) -> Result<String, String> {
    // Reuse the existing host implementations, including their signing and HTTP error checks.
    let invalid = |e: serde_json::Error| format!("图床参数无效: {e}");
    match command {
        "oss_put_object" => super::oss_put_object(serde_json::from_value(args).map_err(invalid)?).await,
        "qiniu_put_object" => super::qiniu_put_object(serde_json::from_value(args).map_err(invalid)?).await,
        "s3_put_object" => super::s3_path::s3_put_object(serde_json::from_value(args).map_err(invalid)?).await,
        "cloudinary_upload" => super::cloudinary_upload(serde_json::from_value(args).map_err(invalid)?).await,
        _ => Err("不支持的图床".into()),
    }
}

async fn host_response<F, Fut>(raw: &mut ProxyFetchRawResponse, plan: &ImageHostUpload, mut upload: F)
where F: FnMut(String, Value) -> Fut, Fut: Future<Output = Result<String, String>> {
    if !(200..300).contains(&raw.status) { return; }
    let Ok(mut data) = serde_json::from_str::<Value>(&raw.body) else { return; };
    let format = data.get("output_format").and_then(Value::as_str).unwrap_or("png").to_owned();
    let Some(images) = data.get_mut("data").and_then(Value::as_array_mut) else { return; };
    // Drop the original response string before decoding/uploading individual images.
    raw.body.clear();
    raw.body.shrink_to_fit();
    for (index, item) in images.iter_mut().enumerate() {
        let Some(image) = item.as_object_mut() else { continue; };
        let Some(Value::String(encoded)) = image.remove("b64_json") else { continue; };
        if encoded.is_empty() { image.insert("b64_json".into(), json!(encoded)); continue; }
        let ext = if encoded.starts_with("/9j/") { "jpeg" }
            else if encoded.starts_with("R0lGOD") { "gif" }
            else if encoded.starts_with("UklGR") { "webp" }
            else if ["PHN2Z", "PD94bWwg", "77u/PHN2Z", "77u/PD94"].iter().any(|p| encoded.starts_with(p)) { "svg" }
            else { match format.as_str() { "jpeg" | "webp" | "gif" | "svg" => format.as_str(), _ => "png" } };
        let mime = if ext == "svg" { "image/svg+xml".into() } else { format!("image/{ext}") };
        let mut args = plan.args.clone();
        let key = args.get("object_key").and_then(Value::as_str).map(|s| {
            let stem = s.rsplit_once('.').map(|(stem, _)| stem).unwrap_or(s);
            format!("{stem}-{index}.{ext}")
        });
        if let Some(ref key) = key { args["object_key"] = json!(key); }
        args["content_type"] = json!(mime);
        args["body_base64"] = json!(encoded);
        match upload(plan.command.clone(), args).await {
            Ok(url) if url.starts_with("https://") || url.starts_with("http://") => {
                image.insert("url".into(), json!(url));
                if plan.command == "s3_put_object" { image.insert("hosting_object_key".into(), json!(key)); }
                // Reuse the native 512px encoder. Only URLs and dimensions enter the WebView.
                let source = encoded.clone();
                let thumb = tokio::task::spawn_blocking(move || {
                    let bytes = base64::engine::general_purpose::STANDARD.decode(source).map_err(|e| e.to_string())?;
                    super::encode_list_thumbnail_jpeg(&bytes, 512)
                }).await;
                if let Ok(Ok((bytes, width, height))) = thumb {
                    let mut thumb_args = plan.args.clone();
                    let thumb_key = key.as_ref().map(|key| {
                        let stem = key.rsplit_once('.').map(|(stem, _)| stem).unwrap_or(key);
                        format!("{}-list.jpg", stem.replacen("images/", "thumbnails/", 1))
                    });
                    if let Some(ref key) = thumb_key { thumb_args["object_key"] = json!(key); }
                    if let Some(folder) = thumb_args.get("folder").and_then(Value::as_str) {
                        thumb_args["folder"] = json!(folder.rsplit_once('/').map(|(root, _)| format!("{root}/thumbnails")).unwrap_or_else(|| "thumbnails".into()));
                    }
                    thumb_args["content_type"] = json!("image/jpeg");
                    thumb_args["body_base64"] = json!(base64::engine::general_purpose::STANDARD.encode(bytes));
                    thumb_args["cache_control"] = json!("public, max-age=31536000, immutable");
                    if let Ok(url) = upload(plan.command.clone(), thumb_args).await {
                        image.insert("hosting_thumbnail_url".into(), json!(url));
                        image.insert("hosting_width".into(), json!(width));
                        image.insert("hosting_height".into(), json!(height));
                        if plan.command == "s3_put_object" { image.insert("hosting_thumbnail_key".into(), json!(thumb_key)); }
                    }
                }
            }
            _ => {
                // Preserve the paid result for the existing local-cache/rehost path. Do not resubmit generation.
                log::warn!("[OpenAI image] native image-host transfer failed; preserving returned image {index}");
                image.insert("b64_json".into(), json!(encoded));
            }
        }
    }
    raw.body = data.to_string();
    raw.headers.retain(|key, _| !key.eq_ignore_ascii_case("content-length") && !key.eq_ignore_ascii_case("content-encoding"));
}

#[tauri::command]
pub(crate) async fn proxy_openai_image_to_host(args: ProxyFetchArgs, upload: ImageHostUpload) -> Result<ProxyFetchRawResponse, String> {
    if !official_image_request(&args) { return Err("仅支持 OpenAI 官方 Images POST 请求".into()); }
    if !matches!(upload.command.as_str(), "oss_put_object" | "qiniu_put_object" | "s3_put_object" | "cloudinary_upload")
        || !upload.args.is_object() { return Err("不支持的图床配置".into()); }
    let mut raw = super::proxy_fetch_raw(args).await?;
    host_response(&mut raw, &upload, |command, args| async move { upload_image(&command, args).await }).await;
    Ok(raw)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn native_hosting_uploads_original_and_small_thumbnail_without_returning_pixels() {
        let mut png = std::io::Cursor::new(Vec::new());
        image::DynamicImage::new_rgb8(64, 32).write_to(&mut png, image::ImageFormat::Png).unwrap();
        let encoded = base64::engine::general_purpose::STANDARD.encode(png.into_inner());
        let mut raw = ProxyFetchRawResponse { http_version: "HTTP/1.1".into(), status: 200, headers: Default::default(), final_url: None,
            body: json!({"data":[{"b64_json":encoded}]}).to_string() };
        let plan = ImageHostUpload { command: "oss_put_object".into(), args: json!({"object_key":"canvas/images/unique.png"}) };
        let mut calls = Vec::new();
        host_response(&mut raw, &plan, |_, args| {
            calls.push(args["object_key"].as_str().unwrap().to_owned());
            let url = format!("https://host.test/{}", args["object_key"].as_str().unwrap());
            async move { Ok(url) }
        }).await;
        assert_eq!(calls, ["canvas/images/unique-0.png", "canvas/thumbnails/unique-0-list.jpg"]);
        let result: Value = serde_json::from_str(&raw.body).unwrap();
        assert_eq!(result["data"][0]["hosting_width"], 64);
        assert_eq!(result["data"][0]["hosting_height"], 32);
        assert!(result["data"][0]["hosting_thumbnail_url"].as_str().unwrap().contains("/thumbnails/"));
        assert!(!raw.body.contains("b64_json"));
        assert!(!raw.body.contains(&encoded));
    }

    #[tokio::test]
    async fn native_hosting_removes_successful_base64_preserves_failed_images_and_metadata() {
        let mut raw = ProxyFetchRawResponse { http_version: "HTTP/1.1".into(), status: 200, headers: [("content-length".into(), "999".into())].into(), final_url: None,
            body: json!({ "usage": {"total_tokens": 12}, "data": [
                {"b64_json": "R0lGODfixture", "revised_prompt": "keep"}, {"b64_json": "keep-paid-result"} ] }).to_string() };
        let plan = ImageHostUpload { command: "oss_put_object".into(), args: json!({"object_key":"canvas/images/unique.png"}) };
        let mut calls = 0;
        host_response(&mut raw, &plan, |_, args| {
            calls += 1;
            let first = calls == 1;
            if first { assert_eq!(args["content_type"], "image/gif"); assert_eq!(args["object_key"], "canvas/images/unique-0.gif"); }
            async move { if first { Ok("https://host.test/canvas/images/unique-0.gif".into()) } else { Err("upload failed".into()) } }
        }).await;
        let value: Value = serde_json::from_str(&raw.body).unwrap();
        assert!(value["data"][0].get("b64_json").is_none());
        assert_eq!(value["data"][0]["revised_prompt"], "keep");
        assert_eq!(value["data"][1]["b64_json"], "keep-paid-result");
        assert_eq!(value["usage"]["total_tokens"], 12);
        assert_eq!(calls, 2);
        assert!(!raw.headers.contains_key("content-length"));
    }

    #[tokio::test]
    async fn native_hosting_does_not_upload_api_errors_or_url_results() {
        for (status, body) in [(429, r#"{"error":{"message":"quota"}}"#), (200, r#"{"data":[{"url":"https://host.test/image.png"}]}"#)] {
            let mut raw = ProxyFetchRawResponse { http_version: "HTTP/1.1".into(), status, headers: Default::default(), body: body.into(), final_url: None };
            let plan = ImageHostUpload { command: "oss_put_object".into(), args: json!({}) };
            host_response(&mut raw, &plan, |_, _| async { panic!("must not upload") }).await;
            assert_eq!(serde_json::from_str::<Value>(&raw.body).unwrap(), serde_json::from_str::<Value>(body).unwrap());
        }
    }

    #[test]
    fn native_hosting_accepts_only_official_image_posts() {
        for (url, method, expected) in [("https://api.openai.com/v1/images/edits", "POST", true),
            ("https://api.openai.com/v1/images/generations", "POST", true),
            ("https://api.openai.com.evil.test/v1/images/generations", "POST", false),
            ("https://api.openai.com/v1/responses", "POST", false),
            ("https://api.openai.com/v1/images/edits", "GET", false)] {
            let args = serde_json::from_value(json!({"url":url,"method":method,"headers":{}})).unwrap();
            assert_eq!(official_image_request(&args), expected);
        }
    }
}

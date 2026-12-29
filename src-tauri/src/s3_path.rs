//! POS / 其它 S3 兼容存储：AWS SigV4 + 路径式寻址（forcePathStyle）。
//! Region 由调用方传入，POS 必须是 `auto`。

use base64::Engine;
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};

type HmacSha256 = Hmac<Sha256>;

const EMPTY_PAYLOAD_HASH: &str = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

#[derive(serde::Deserialize)]
pub struct S3ObjectArgs {
    pub endpoint: String,
    pub bucket: String,
    pub object_key: String,
    pub access_key_id: String,
    pub access_key_secret: String,
    #[serde(default)]
    pub region: String,
    #[serde(default)]
    pub content_type: String,
    #[serde(default)]
    pub body_base64: String,
    #[serde(default)]
    pub cache_control: Option<String>,
}

#[derive(serde::Deserialize)]
pub struct S3ListArgs {
    pub endpoint: String,
    pub bucket: String,
    pub access_key_id: String,
    pub access_key_secret: String,
    #[serde(default)]
    pub region: String,
    #[serde(default)]
    pub prefix: String,
    #[serde(default)]
    pub delimiter: String,
    #[serde(default)]
    pub max_keys: u32,
}

#[derive(serde::Serialize)]
pub struct S3ListResult {
    pub keys: Vec<String>,
    pub prefixes: Vec<String>,
}

#[derive(serde::Serialize)]
pub struct S3GetResult {
    pub body_base64: String,
    pub content_type: String,
}

#[derive(serde::Deserialize)]
pub struct S3PutFromUrlArgs {
    pub endpoint: String,
    pub bucket: String,
    pub object_key: String,
    pub access_key_id: String,
    pub access_key_secret: String,
    pub source_url: String,
    #[serde(default)]
    pub region: String,
    #[serde(default)]
    pub content_type: Option<String>,
    #[serde(default)]
    pub cache_control: Option<String>,
}

pub fn normalize_endpoint(endpoint: &str) -> String {
    endpoint
        .trim()
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_end_matches('/')
        .to_string()
}

fn region_or_auto(region: &str) -> &str {
    let r = region.trim();
    if r.is_empty() { "auto" } else { r }
}

fn aws_encode(value: &str) -> String {
    let mut out = String::new();
    for &b in value.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn encode_path(value: &str) -> String {
    value
        .split('/')
        .filter(|seg| !seg.is_empty())
        .map(aws_encode)
        .collect::<Vec<_>>()
        .join("/")
}

fn sha256_hex(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> Vec<u8> {
    let mut mac = HmacSha256::new_from_slice(key).expect("hmac key");
    mac.update(data);
    mac.finalize().into_bytes().to_vec()
}

fn signing_key(secret: &str, date_stamp: &str, region: &str, service: &str) -> Vec<u8> {
    let k_date = hmac_sha256(format!("AWS4{secret}").as_bytes(), date_stamp.as_bytes());
    let k_region = hmac_sha256(&k_date, region.as_bytes());
    let k_service = hmac_sha256(&k_region, service.as_bytes());
    hmac_sha256(&k_service, b"aws4_request")
}

fn signature_hex(
    method: &str,
    canonical_uri: &str,
    canonical_query: &str,
    headers: &[(&str, &str)],
    payload_hash: &str,
    secret: &str,
    amz_date: &str,
    region: &str,
) -> String {
    let mut headers = headers.to_vec();
    headers.sort_by(|a, b| a.0.cmp(b.0));
    let canonical_headers = headers
        .iter()
        .map(|(name, value)| format!("{name}:{value}\n"))
        .collect::<String>();
    let signed = headers.iter().map(|(name, _)| *name).collect::<Vec<_>>().join(";");
    // CanonicalHeaders 每行已以 \n 结尾，这里再加一个 \n，签名头前面才有规范要求的空行。
    let canonical = format!(
        "{method}\n{canonical_uri}\n{canonical_query}\n{canonical_headers}\n{signed}\n{payload_hash}"
    );
    let date = &amz_date[..8];
    let scope = format!("{date}/{region}/s3/aws4_request");
    let string_to_sign = format!(
        "AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}",
        sha256_hex(canonical.as_bytes())
    );
    let key = signing_key(secret, date, region, "s3");
    hex::encode(hmac_sha256(&key, string_to_sign.as_bytes()))
}

fn authorization(
    method: &str,
    canonical_uri: &str,
    canonical_query: &str,
    headers: &[(&str, &str)],
    payload_hash: &str,
    access_key_id: &str,
    secret: &str,
    amz_date: &str,
    region: &str,
) -> String {
    let sig = signature_hex(
        method,
        canonical_uri,
        canonical_query,
        headers,
        payload_hash,
        secret,
        amz_date,
        region,
    );
    let mut names = headers.iter().map(|(name, _)| *name).collect::<Vec<_>>();
    names.sort();
    let date = &amz_date[..8];
    format!(
        "AWS4-HMAC-SHA256 Credential={}/{}/{}/s3/aws4_request, SignedHeaders={}, Signature={sig}",
        access_key_id.trim(),
        date,
        region,
        names.join(";")
    )
}

fn amz_now() -> (String, String) {
    let now = chrono::Utc::now();
    (
        now.format("%Y%m%dT%H%M%SZ").to_string(),
        now.format("%Y%m%d").to_string(),
    )
}

fn object_url(endpoint: &str, bucket: &str, object_key: &str) -> String {
    format!(
        "https://{}/{}/{}",
        endpoint,
        encode_path(bucket),
        encode_path(object_key)
    )
}

struct Target {
    endpoint: String,
    bucket: String,
    object_key: String,
    access_key_id: String,
    secret: String,
    region: String,
}

fn target_from(args: &S3ObjectArgs) -> Result<Target, String> {
    let endpoint = normalize_endpoint(&args.endpoint);
    let bucket = args.bucket.trim().to_string();
    let object_key = args.object_key.trim().trim_start_matches('/').to_string();
    if endpoint.is_empty() || bucket.is_empty() || object_key.is_empty() {
        return Err("POS 配置不完整（endpoint / bucket / object_key）".to_string());
    }
    if args.access_key_id.trim().is_empty() || args.access_key_secret.trim().is_empty() {
        return Err("POS 配置不完整（Access Key / Secret）".to_string());
    }
    Ok(Target {
        endpoint,
        bucket,
        object_key,
        access_key_id: args.access_key_id.trim().to_string(),
        secret: args.access_key_secret.trim().to_string(),
        region: region_or_auto(&args.region).to_string(),
    })
}

async fn signed_request(
    method: &str,
    url: &str,
    canonical_uri: &str,
    canonical_query: &str,
    host: &str,
    payload: Vec<u8>,
    payload_hash: &str,
    content_type: Option<&str>,
    cache_control: Option<&str>,
    target: &Target,
    timeout_secs: u64,
) -> Result<reqwest::Response, String> {
    let (amz, _) = amz_now();
    let mut headers: Vec<(&str, String)> = vec![
        ("host", host.to_string()),
        ("x-amz-content-sha256", payload_hash.to_string()),
        ("x-amz-date", amz.clone()),
    ];
    if let Some(ct) = content_type {
        headers.push(("content-type", ct.to_string()));
    }
    if let Some(cc) = cache_control {
        headers.push(("cache-control", cc.to_string()));
    }
    let header_refs: Vec<(&str, &str)> = headers.iter().map(|(k, v)| (*k, v.as_str())).collect();
    let auth = authorization(
        method,
        canonical_uri,
        canonical_query,
        &header_refs,
        payload_hash,
        &target.access_key_id,
        &target.secret,
        &amz,
        &target.region,
    );
    let client = crate::http_clients::shared();
    let mut req = client
        .request(method.parse().map_err(|e| format!("HTTP method: {e}"))?, url)
        .timeout(std::time::Duration::from_secs(timeout_secs))
        .header("x-amz-content-sha256", payload_hash)
        .header("x-amz-date", &amz)
        .header("Authorization", auth);
    if let Some(ct) = content_type {
        req = req.header("content-type", ct);
    }
    if let Some(cc) = cache_control {
        req = req.header("cache-control", cc);
    }
    if method != "GET" && method != "DELETE" {
        req = req.body(payload);
    }
    req.send().await.map_err(|e| format!("POS 请求失败: {e}"))
}

pub async fn put_bytes(
    args: &S3ObjectArgs,
    bytes: Vec<u8>,
) -> Result<String, String> {
    let target = target_from(args)?;
    let content_type = if args.content_type.trim().is_empty() {
        "application/octet-stream".to_string()
    } else {
        args.content_type.trim().to_string()
    };
    let cache_control = args
        .cache_control
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let payload_hash = sha256_hex(&bytes);
    let canonical_uri = format!("/{}/{}", encode_path(&target.bucket), encode_path(&target.object_key));
    let url = object_url(&target.endpoint, &target.bucket, &target.object_key);
    let resp = signed_request(
        "PUT",
        &url,
        &canonical_uri,
        "",
        &target.endpoint,
        bytes,
        &payload_hash,
        Some(&content_type),
        cache_control,
        &target,
        300,
    )
    .await?;
    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("POS 上传 HTTP {status}: {}", body.chars().take(400).collect::<String>()));
    }
    Ok(url)
}

#[tauri::command]
pub async fn s3_put_object(args: S3ObjectArgs) -> Result<String, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(args.body_base64.trim())
        .map_err(|e| format!("Base64 解码失败: {e}"))?;
    put_bytes(&args, bytes).await
}

#[derive(serde::Deserialize)]
struct S3PutMeta {
    endpoint: String,
    bucket: String,
    object_key: String,
    access_key_id: String,
    access_key_secret: String,
    #[serde(default)]
    region: String,
    content_type: String,
    #[serde(default)]
    cache_control: Option<String>,
}

#[tauri::command]
pub async fn s3_put_object_bytes(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let raw_meta = request
        .headers()
        .get("x-s3-args")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "缺少 x-s3-args 请求头".to_string())?;
    let decoded = urlencoding::decode(raw_meta).map_err(|e| format!("x-s3-args 解码失败: {e}"))?;
    let meta: S3PutMeta = serde_json::from_str(&decoded).map_err(|e| format!("x-s3-args 解析失败: {e}"))?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("期望二进制请求体".to_string());
    };
    put_bytes(
        &S3ObjectArgs {
            endpoint: meta.endpoint,
            bucket: meta.bucket,
            object_key: meta.object_key,
            access_key_id: meta.access_key_id,
            access_key_secret: meta.access_key_secret,
            region: meta.region,
            content_type: meta.content_type,
            body_base64: String::new(),
            cache_control: meta.cache_control,
        },
        bytes.clone(),
    )
    .await
}

#[tauri::command]
pub async fn s3_get_object(args: S3ObjectArgs) -> Result<S3GetResult, String> {
    let target = target_from(&args)?;
    let canonical_uri = format!("/{}/{}", encode_path(&target.bucket), encode_path(&target.object_key));
    let url = object_url(&target.endpoint, &target.bucket, &target.object_key);
    let resp = signed_request(
        "GET",
        &url,
        &canonical_uri,
        "",
        &target.endpoint,
        Vec::new(),
        EMPTY_PAYLOAD_HASH,
        None,
        None,
        &target,
        300,
    )
    .await?;
    let status = resp.status();
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();
    let bytes = resp.bytes().await.map_err(|e| format!("POS 下载读取失败: {e}"))?;
    if !status.is_success() {
        let text = String::from_utf8_lossy(&bytes);
        return Err(format!("POS 下载 HTTP {status}: {}", text.chars().take(400).collect::<String>()));
    }
    Ok(S3GetResult {
        body_base64: base64::engine::general_purpose::STANDARD.encode(bytes),
        content_type,
    })
}

#[tauri::command]
pub async fn s3_delete_object(args: S3ObjectArgs) -> Result<(), String> {
    let target = target_from(&args)?;
    let canonical_uri = format!("/{}/{}", encode_path(&target.bucket), encode_path(&target.object_key));
    let url = object_url(&target.endpoint, &target.bucket, &target.object_key);
    let resp = signed_request(
        "DELETE",
        &url,
        &canonical_uri,
        "",
        &target.endpoint,
        Vec::new(),
        EMPTY_PAYLOAD_HASH,
        None,
        None,
        &target,
        120,
    )
    .await?;
    let status = resp.status();
    if status.is_success() || status.as_u16() == 404 {
        return Ok(());
    }
    let body = resp.text().await.unwrap_or_default();
    Err(format!("POS 删除 HTTP {status}: {}", body.chars().take(400).collect::<String>()))
}

fn xml_texts(xml: &str, tag: &str) -> Vec<String> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let mut out = Vec::new();
    let mut rest = xml;
    while let Some(start) = rest.find(&open) {
        let after = &rest[start + open.len()..];
        if let Some(end) = after.find(&close) {
            out.push(after[..end].replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">"));
            rest = &after[end + close.len()..];
        } else {
            break;
        }
    }
    out
}

#[tauri::command]
pub async fn s3_list_objects(args: S3ListArgs) -> Result<S3ListResult, String> {
    let endpoint = normalize_endpoint(&args.endpoint);
    let bucket = args.bucket.trim().to_string();
    if endpoint.is_empty() || bucket.is_empty() {
        return Err("POS 配置不完整（endpoint / bucket）".to_string());
    }
    let target = Target {
        endpoint: endpoint.clone(),
        bucket: bucket.clone(),
        object_key: String::new(),
        access_key_id: args.access_key_id.trim().to_string(),
        secret: args.access_key_secret.trim().to_string(),
        region: region_or_auto(&args.region).to_string(),
    };
    if target.access_key_id.is_empty() || target.secret.is_empty() {
        return Err("POS 配置不完整（Access Key / Secret）".to_string());
    }
    let prefix = args.prefix.trim().trim_start_matches('/').to_string();
    let delimiter = args.delimiter.trim().to_string();
    let max_keys = args.max_keys.clamp(1, 1000);
    let mut keys = Vec::new();
    let mut prefixes = Vec::new();
    let mut token = String::new();
    for _ in 0..20 {
        let mut pairs: Vec<(String, String)> = vec![
            ("list-type".to_string(), "2".to_string()),
            ("max-keys".to_string(), max_keys.to_string()),
        ];
        if !prefix.is_empty() {
            pairs.push(("prefix".to_string(), prefix.clone()));
        }
        if !delimiter.is_empty() {
            pairs.push(("delimiter".to_string(), delimiter.clone()));
        }
        if !token.is_empty() {
            pairs.push(("continuation-token".to_string(), token.clone()));
        }
        pairs.sort_by(|a, b| a.0.cmp(&b.0));
        let query = pairs
            .iter()
            .map(|(k, v)| format!("{}={}", aws_encode(k), aws_encode(v)))
            .collect::<Vec<_>>()
            .join("&");
        let canonical_uri = format!("/{}", encode_path(&bucket));
        let url = format!("https://{endpoint}{canonical_uri}?{query}");
        let resp = signed_request(
            "GET",
            &url,
            &canonical_uri,
            &query,
            &endpoint,
            Vec::new(),
            EMPTY_PAYLOAD_HASH,
            None,
            None,
            &target,
            120,
        )
        .await?;
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        if !status.is_success() {
            return Err(format!("POS 列表 HTTP {status}: {}", body.chars().take(400).collect::<String>()));
        }
        keys.extend(xml_texts(&body, "Key"));
        for item in xml_texts(&body, "Prefix") {
            if item != prefix && item.len() > prefix.len() {
                prefixes.push(item);
            }
        }
        let truncated = body.contains("<IsTruncated>true</IsTruncated>");
        let next = xml_texts(&body, "NextContinuationToken").into_iter().next().unwrap_or_default();
        if !truncated || next.is_empty() || next == token {
            break;
        }
        token = next;
    }
    Ok(S3ListResult { keys, prefixes })
}

#[cfg(test)]
mod tests {
    use super::signature_hex;

    #[test]
    fn signature_matches_aws_sigv4_header_example() {
        let hash = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
        let sig = signature_hex(
            "GET",
            "/test.txt",
            "",
            &[
                ("host", "examplebucket.s3.amazonaws.com"),
                ("range", "bytes=0-9"),
                ("x-amz-content-sha256", hash),
                ("x-amz-date", "20130524T000000Z"),
            ],
            hash,
            "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
            "20130524T000000Z",
            "us-east-1",
        );
        assert_eq!(sig, "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
    }
}

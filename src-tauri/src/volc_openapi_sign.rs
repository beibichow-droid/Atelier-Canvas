//! 火山引擎 OpenAPI HMAC-SHA256 签名（与 @volcengine/openapi Signer 对齐）

use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};

type HmacSha256 = Hmac<Sha256>;

pub struct VolcCredentials {
    pub access_key: String,
    pub secret_key: String,
}

fn sha256_hex(data: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data.as_bytes());
    hex::encode(hasher.finalize())
}

fn hmac_sha256(key: &[u8], data: &str) -> Vec<u8> {
    let mut mac = HmacSha256::new_from_slice(key).expect("HMAC key");
    mac.update(data.as_bytes());
    mac.finalize().into_bytes().to_vec()
}

/// 与 @volcengine/openapi queryParamsToString 对齐
fn volc_uri_escape(s: &str) -> String {
    let mut out = String::new();
    for ch in s.chars() {
        if ch.is_ascii_alphanumeric() || ".~_-".contains(ch) {
            out.push(ch);
        } else if ch == '%' {
            out.push('%');
        } else {
            for b in ch.to_string().as_bytes() {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

fn query_params_to_string(params: &[(String, String)]) -> String {
    let mut pairs: Vec<String> = params
        .iter()
        .map(|(k, v)| format!("{}={}", volc_uri_escape(k), volc_uri_escape(v)))
        .collect();
    pairs.sort();
    pairs.join("&")
}

/// 与 @volcengine/openapi Signer 对齐：content-type 在 unsignableHeaders 中，不参与签名。
fn visual_signed_header_lines(
    host: &str,
    content_sha256: &str,
    datetime: &str,
) -> (String, &'static str) {
    let canonical_headers =
        format!("host:{host}\nx-content-sha256:{content_sha256}\nx-date:{datetime}");
    (canonical_headers, "host;x-content-sha256;x-date")
}

/// 签名 Visual API 请求，返回 (完整 URL, 请求头 map)
pub fn sign_visual_post(
    cred: &VolcCredentials,
    action: &str,
    body: &str,
) -> Result<(String, Vec<(String, String)>), String> {
    let datetime = chrono::Utc::now().format("%Y%m%dT%H%M%SZ").to_string();
    sign_visual_post_at(cred, action, body, &datetime)
}

fn sign_visual_post_at(
    cred: &VolcCredentials,
    action: &str,
    body: &str,
    datetime: &str,
) -> Result<(String, Vec<(String, String)>), String> {
    let date = datetime[..8].to_string();
    let region = "cn-north-1";
    let service = "cv";
    let host = "visual.volcengineapi.com";

    let params = vec![
        ("Action".to_string(), action.to_string()),
        ("Version".to_string(), "2022-08-31".to_string()),
    ];
    let query_string = query_params_to_string(&params);
    let content_sha256 = sha256_hex(body);
    let (canonical_headers, signed_headers) =
        visual_signed_header_lines(host, &content_sha256, &datetime);

    let canonical_request = format!(
        "POST\n/\n{query_string}\n{canonical_headers}\n\n{signed_headers}\n{content_sha256}"
    );

    let credential_scope = format!("{date}/{region}/{service}/request");
    let string_to_sign = format!(
        "HMAC-SHA256\n{datetime}\n{credential_scope}\n{}",
        sha256_hex(&canonical_request)
    );

    let k_date = hmac_sha256(cred.secret_key.as_bytes(), &date);
    let k_region = hmac_sha256(&k_date, region);
    let k_service = hmac_sha256(&k_region, service);
    let signing_key = hmac_sha256(&k_service, "request");
    let signature = hex::encode(hmac_sha256(&signing_key, &string_to_sign));

    let authorization = format!(
        "HMAC-SHA256 Credential={}/{}, SignedHeaders={}, Signature={}",
        cred.access_key, credential_scope, signed_headers, signature
    );

    let url = format!("https://{host}/?{query_string}");
    let headers = vec![
        ("Content-Type".to_string(), "application/json".to_string()),
        ("Host".to_string(), host.to_string()),
        ("X-Date".to_string(), datetime.to_string()),
        ("X-Content-Sha256".to_string(), content_sha256),
        ("Authorization".to_string(), authorization),
    ];

    Ok((url, headers))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sign_visual_post_matches_volcengine_openapi_signer() {
        let body = r#"{"req_key":"jimeng_i2i_seed3_tilesr_cvtob","binary_data_base64":["abc"],"resolution":"4k","scale":50}"#;
        let cred = VolcCredentials {
            access_key: "AKTESTKEY".to_string(),
            secret_key: "SKTESTSECRETKEY12345678901234567890".to_string(),
        };
        let (_, headers) =
            sign_visual_post_at(&cred, "CVSync2AsyncSubmitTask", body, "20260623T150000Z")
                .expect("sign");

        let sha = headers
            .iter()
            .find(|(k, _)| k == "X-Content-Sha256")
            .map(|(_, v)| v.as_str())
            .unwrap_or("");
        assert_eq!(
            sha,
            "182c3762ff5f69ae868f85071d6a42090497236ae666b6e8a9bf98953eaf3d85"
        );

        let auth = headers
            .iter()
            .find(|(k, _)| k == "Authorization")
            .map(|(_, v)| v.as_str())
            .unwrap_or("");
        assert!(auth.contains("SignedHeaders=host;x-content-sha256;x-date"));
        assert!(auth.ends_with(
            "Signature=c13ae57b8eb5538030cfc5af73e3cc8625d74f209f24ca52cb4b07fd389d4947"
        ));
    }
}

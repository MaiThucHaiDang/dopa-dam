//! The sync server as published on the project's page (app-config.json), so an installed agent learns it
//! without a new build. Only used when neither the environment nor the compiled-in config names a server.
//! The last good answer is cached in the data folder. Failures are silent: the agent works offline.

use base64::Engine;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::time::Duration;

pub const CONFIG_URL: &str = "https://maithuchaidang.github.io/dopa-dam/app-config.json";
const MAX_BYTES: usize = 64 * 1024;

#[derive(Clone, Debug, PartialEq)]
pub struct Remote {
    pub url: String,
    pub anon_key: String,
    pub google: bool,
}

/// Where to fetch from. None: fetching is off ("off", or a test run without its own address).
pub fn source_url() -> Option<String> {
    source_from(std::env::var("DOPADAM_REMOTE_CONFIG_URL").ok(), std::env::var_os("DOPADAM_DATA_DIR").is_some())
}

fn source_from(over: Option<String>, test_run: bool) -> Option<String> {
    match over.filter(|v| !v.is_empty()) {
        Some(v) if v == "off" => None,
        Some(v) => Some(v),
        None => (!test_run).then(|| CONFIG_URL.to_string()),
    }
}

/// A secret API key or a service_role JWT must never be used by an app.
fn looks_secret(key: &str) -> bool {
    if key.starts_with("sb_secret_") {
        return true;
    }
    let parts: Vec<&str> = key.split('.').collect();
    if parts.len() != 3 {
        return false;
    }
    base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(parts[1].trim_end_matches('='))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .is_some_and(|payload| payload["role"] == "service_role")
}

fn project_url(url: &str) -> bool {
    url.strip_prefix("https://")
        .and_then(|rest| rest.strip_suffix(".supabase.co"))
        .is_some_and(|name| !name.is_empty() && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
}

/// The same acceptance rules as ios/app-config.mjs. None: the text names no server this agent may use.
pub fn parse(text: &str) -> Option<Remote> {
    let json: Value = serde_json::from_str(text).ok()?;
    let url = json.get("supabaseUrl")?.as_str()?;
    let anon_key = json.get("supabaseAnonKey")?.as_str()?;
    if !project_url(url) || anon_key.is_empty() || looks_secret(anon_key) {
        return None;
    }
    Some(Remote {
        url: url.to_string(),
        anon_key: anon_key.to_string(),
        google: json.get("google").and_then(Value::as_bool).unwrap_or(false),
    })
}

fn cache_file(data_dir: &Path) -> PathBuf {
    data_dir.join("remote-config.json")
}

pub fn load(data_dir: &Path) -> Option<Remote> {
    parse(&std::fs::read_to_string(cache_file(data_dir)).ok()?)
}

/// Writes through a temporary file, so a crash never leaves half a file behind.
pub fn save(data_dir: &Path, text: &str) -> std::io::Result<()> {
    std::fs::create_dir_all(data_dir)?;
    let tmp = data_dir.join("remote-config.json.tmp");
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, cache_file(data_dir))
}

/// The published file, or None (no network, an error status, too large). Nothing identifying is sent.
pub async fn fetch(url: &str) -> Option<String> {
    let http = reqwest::Client::builder().timeout(Duration::from_secs(20)).build().ok()?;
    let mut res = http.get(url).send().await.ok()?;
    if !res.status().is_success() {
        return None;
    }
    let mut body = Vec::new();
    while let Some(chunk) = res.chunk().await.ok()? {
        if body.len() + chunk.len() > MAX_BYTES {
            return None;
        }
        body.extend_from_slice(&chunk);
    }
    String::from_utf8(body).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    fn config(url: &str, key: &str) -> String {
        serde_json::json!({"supabaseUrl": url, "supabaseAnonKey": key, "google": true}).to_string()
    }

    fn jwt(role: &str) -> String {
        let payload = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(format!(r#"{{"role":"{role}"}}"#));
        format!("eyJhbGciOiJIUzI1NiJ9.{payload}.signature")
    }

    #[test]
    fn accepts_a_project_with_a_public_key() {
        let remote = parse(&config("https://abc-123.supabase.co", &jwt("anon"))).unwrap();
        assert_eq!(remote.url, "https://abc-123.supabase.co");
        assert!(remote.google);
        let quiet = parse(r#"{"supabaseUrl":"https://a.supabase.co","supabaseAnonKey":"sb_publishable_x"}"#).unwrap();
        assert!(!quiet.google);
    }

    #[test]
    fn a_bad_address_or_a_secret_key_means_no_server() {
        for url in [
            "",
            "http://abc.supabase.co",
            "https://abc.supabase.co/",
            "https://abc.supabase.co.evil.com",
            "https://a.b.supabase.co",
            "https://.supabase.co",
            "https://evil.com",
        ] {
            assert_eq!(parse(&config(url, "key")), None, "{url}");
        }
        let url = "https://abc.supabase.co";
        assert_eq!(parse(&config(url, "")), None);
        assert_eq!(parse(&config(url, "sb_secret_abc")), None);
        assert_eq!(parse(&config(url, &jwt("service_role"))), None);
        assert_eq!(parse("{"), None);
        assert_eq!(parse("null"), None);
    }

    #[test]
    fn test_runs_stay_off_the_network() {
        assert_eq!(source_from(None, false).as_deref(), Some(CONFIG_URL));
        assert_eq!(source_from(None, true), None);
        assert_eq!(source_from(Some(String::new()), true), None);
        assert_eq!(source_from(Some("off".into()), false), None);
        assert_eq!(source_from(Some("http://127.0.0.1:1/c".into()), true).as_deref(), Some("http://127.0.0.1:1/c"));
    }

    #[test]
    fn the_cache_survives_a_restart() {
        let dir = std::env::temp_dir().join(format!("dopadam-remote-{}", uuid::Uuid::new_v4()));
        assert_eq!(load(&dir), None);
        save(&dir, &config("https://one.supabase.co", "k1")).unwrap();
        save(&dir, &config("https://two.supabase.co", "k2")).unwrap();
        assert_eq!(load(&dir).unwrap().url, "https://two.supabase.co");
        assert!(!dir.join("remote-config.json.tmp").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// Serves one HTTP answer on a local port and returns its address.
    async fn serve_once(status: &str, body: String) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/app-config.json", listener.local_addr().unwrap());
        let answer = format!("HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
        tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let _ = stream.read(&mut [0u8; 4096]).await;
            let _ = stream.write_all(answer.as_bytes()).await;
        });
        url
    }

    #[tokio::test]
    async fn fetches_only_a_successful_answer_of_bounded_size() {
        assert_eq!(fetch(&serve_once("200 OK", "{}".into()).await).await.as_deref(), Some("{}"));
        assert_eq!(fetch(&serve_once("404 Not Found", "{}".into()).await).await, None);
        assert_eq!(fetch(&serve_once("200 OK", "x".repeat(MAX_BYTES)).await).await.map(|s| s.len()), Some(MAX_BYTES));
        assert_eq!(fetch(&serve_once("200 OK", "x".repeat(MAX_BYTES + 1)).await).await, None);
    }
}

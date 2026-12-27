//! Supabase client (GoTrue auth + PostgREST) and the sync loop for one signed-in user.
//! See docs/thiet-ke-ky-thuat.md, section 5.

use crate::db::Store;
use crate::syncstore::TABLES;
use base64::Engine;
use chrono::{DateTime, Duration as ChronoDuration, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::sync::Mutex;

pub const PAGE: usize = 1000;
/// Pull again a little before the cursor: rows committed late with an earlier stamp are not missed.
const CURSOR_OVERLAP_MIN: i64 = 5;
pub const REDIRECT_URL: &str = "dopadam://auth-callback";

#[derive(Clone, Debug)]
pub struct Config {
    pub url: String,
    pub anon_key: String,
}

/// Where the link of a password e-mail leads (ios/public/reset.html).
pub const RESET_URL: &str = "https://maithuchaidang.github.io/dopa-dam/reset.html";

/// Runtime environment first (tests), then the values compiled in from config.local.json.
pub fn local_config() -> Option<Config> {
    let pick = |name: &str, built: &str| {
        std::env::var(name).ok().filter(|v| !v.is_empty()).unwrap_or_else(|| built.to_string())
    };
    let url = pick("DOPADAM_SUPABASE_URL", env!("DOPADAM_SUPABASE_URL")).trim_end_matches('/').to_string();
    let anon_key = pick("DOPADAM_SUPABASE_ANON_KEY", env!("DOPADAM_SUPABASE_ANON_KEY"));
    (!url.is_empty() && !anon_key.is_empty()).then_some(Config { url, anon_key })
}

/// `local_config`, else the server last published on the project's page (see remoteconfig).
pub fn config(data_dir: &std::path::Path) -> Option<Config> {
    local_config().or_else(|| crate::remoteconfig::load(data_dir).map(Config::from))
}

impl From<crate::remoteconfig::Remote> for Config {
    fn from(remote: crate::remoteconfig::Remote) -> Config {
        Config { url: remote.url, anon_key: remote.anon_key }
    }
}

/// What survives a restart: kept in Windows Credential Manager (small enough for its size limit).
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Stored {
    pub refresh_token: String,
    pub user_id: String,
    pub email: Option<String>,
}

#[derive(Clone, Debug)]
pub struct Session {
    pub access_token: String,
    pub expires_at: i64,
    pub stored: Stored,
}

#[derive(Debug)]
pub enum SyncError {
    Unauthorized,
    Other(String),
}

impl std::fmt::Display for SyncError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SyncError::Unauthorized => write!(f, "Phiên đăng nhập đã hết hạn, hãy đăng nhập lại."),
            SyncError::Other(m) => write!(f, "{m}"),
        }
    }
}

/// Why a token refresh failed. Only a rejection means the stored sign-in is dead.
#[derive(Debug, Clone, PartialEq)]
pub enum RefreshError {
    /// The server refused the refresh token.
    Rejected(String),
    /// Network trouble or a server error: the sign-in may still be good.
    Other(String),
}

impl RefreshError {
    pub fn is_rejected(&self) -> bool {
        matches!(self, RefreshError::Rejected(_))
    }
}

impl std::fmt::Display for RefreshError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            RefreshError::Rejected(m) | RefreshError::Other(m) => write!(f, "{m}"),
        }
    }
}

/// An authentication failure (bad or revoked token), not a rate limit or server error.
pub fn refresh_rejected(status: u16) -> bool {
    matches!(status, 400 | 401 | 403)
}

/// Turns GoTrue's English error messages into what the user sees.
pub fn friendly_auth_error(raw: &str) -> String {
    let lower = raw.to_lowercase();
    if lower.contains("invalid login credentials") {
        "Sai email hoặc mật khẩu.".into()
    } else if lower.contains("email not confirmed") {
        "Email chưa được xác nhận. Mở thư xác nhận rồi đăng nhập lại.".into()
    } else if lower.contains("already registered") || lower.contains("already been registered") {
        "Email này đã có tài khoản. Hãy đăng nhập.".into()
    } else if lower.contains("password") && (lower.contains("at least") || lower.contains("short")) {
        "Mật khẩu cần ít nhất 6 ký tự.".into()
    } else if lower.contains("rate limit") {
        "Gửi email quá nhiều lần, thử lại sau ít phút.".into()
    } else if raw.is_empty() {
        "Không kết nối được tới server.".into()
    } else {
        raw.to_string()
    }
}

pub fn pkce_challenge(verifier: &str) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

pub fn new_verifier() -> String {
    format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())
}

pub struct Api {
    http: reqwest::Client,
    cfg: Config,
}

fn error_text(body: &Value) -> String {
    ["error_description", "msg", "message", "error"]
        .iter()
        .find_map(|k| body.get(*k).and_then(Value::as_str))
        .unwrap_or("")
        .to_string()
}

impl Api {
    pub fn config(&self) -> &Config {
        &self.cfg
    }

    pub fn new(cfg: Config) -> Api {
        let http = reqwest::Client::builder().timeout(std::time::Duration::from_secs(20)).build().expect("http client");
        Api { http, cfg }
    }

    fn session_from(body: &Value, now: i64) -> Option<Session> {
        let access_token = body.get("access_token")?.as_str()?.to_string();
        let refresh_token = body.get("refresh_token")?.as_str()?.to_string();
        let expires_in = body.get("expires_in").and_then(Value::as_i64).unwrap_or(3600);
        let user = body.get("user")?;
        Some(Session {
            access_token,
            expires_at: now + expires_in * 1000,
            stored: Stored {
                refresh_token,
                user_id: user.get("id")?.as_str()?.to_string(),
                email: user.get("email").and_then(Value::as_str).map(String::from),
            },
        })
    }

    async fn auth_post(&self, path: &str, body: Value) -> Result<Value, String> {
        self.auth_post_status(path, body).await.map_err(|(_, msg)| msg)
    }

    /// Like `auth_post`, but an error also carries the HTTP status (None: no answer from the server).
    async fn auth_post_status(&self, path: &str, body: Value) -> Result<Value, (Option<u16>, String)> {
        let res = self
            .http
            .post(format!("{}/auth/v1/{path}", self.cfg.url))
            .header("apikey", &self.cfg.anon_key)
            .json(&body)
            .send()
            .await
            .map_err(|_| (None, friendly_auth_error("")))?;
        let ok = res.status().is_success();
        let status = res.status().as_u16();
        let json: Value = res.json().await.unwrap_or(Value::Null);
        if ok {
            Ok(json)
        } else {
            Err((Some(status), friendly_auth_error(&error_text(&json))))
        }
    }

    async fn token(&self, grant: &str, body: Value, now: i64) -> Result<Session, String> {
        let json = self.auth_post(&format!("token?grant_type={grant}"), body).await?;
        Self::session_from(&json, now).ok_or_else(|| "Server trả về phiên đăng nhập không hợp lệ.".into())
    }

    pub async fn sign_in(&self, email: &str, password: &str, now: i64) -> Result<Session, String> {
        self.token("password", json!({"email": email, "password": password}), now).await
    }

    /// Ok(None) means the account was created and waits for the confirmation email.
    pub async fn sign_up(&self, email: &str, password: &str, now: i64) -> Result<Option<Session>, String> {
        let json = self.auth_post("signup", json!({"email": email, "password": password})).await?;
        Ok(Self::session_from(&json, now))
    }

    /// Asks for the password e-mail. The server answers the same whether the account exists or not.
    pub async fn recover(&self, email: &str) -> Result<(), String> {
        let path = format!("recover?redirect_to={}", urlencode(RESET_URL));
        self.auth_post(&path, json!({"email": email})).await.map(|_| ())
    }

    pub async fn refresh(&self, refresh_token: &str, now: i64) -> Result<Session, RefreshError> {
        let json = self
            .auth_post_status("token?grant_type=refresh_token", json!({"refresh_token": refresh_token}))
            .await
            .map_err(|(status, msg)| match status {
                Some(s) if refresh_rejected(s) => RefreshError::Rejected(msg),
                _ => RefreshError::Other(msg),
            })?;
        Self::session_from(&json, now)
            .ok_or_else(|| RefreshError::Other("Server trả về phiên đăng nhập không hợp lệ.".into()))
    }

    pub async fn exchange_code(&self, code: &str, verifier: &str, now: i64) -> Result<Session, String> {
        self.token("pkce", json!({"auth_code": code, "code_verifier": verifier}), now).await
    }

    pub fn google_url(&self, challenge: &str) -> String {
        format!(
            "{}/auth/v1/authorize?provider=google&redirect_to={}&code_challenge={challenge}&code_challenge_method=s256",
            self.cfg.url,
            urlencode(REDIRECT_URL)
        )
    }

    fn rest(&self, method: reqwest::Method, path: &str, token: &str) -> reqwest::RequestBuilder {
        self.http
            .request(method, format!("{}/rest/v1/{path}", self.cfg.url))
            .header("apikey", &self.cfg.anon_key)
            .bearer_auth(token)
    }

    async fn check(res: reqwest::Response) -> Result<reqwest::Response, SyncError> {
        match res.status() {
            s if s.is_success() => Ok(res),
            reqwest::StatusCode::UNAUTHORIZED => Err(SyncError::Unauthorized),
            s => {
                let body: Value = res.json().await.unwrap_or(Value::Null);
                Err(SyncError::Other(format!("Server lỗi {}: {}", s.as_u16(), error_text(&body))))
            }
        }
    }

    pub async fn upsert(
        &self,
        table: &str,
        rows: &[Value],
        ignore_duplicates: bool,
        token: &str,
    ) -> Result<(), SyncError> {
        if rows.is_empty() {
            return Ok(());
        }
        let resolution = if ignore_duplicates { "ignore-duplicates" } else { "merge-duplicates" };
        let res = self
            .rest(reqwest::Method::POST, &format!("{table}?on_conflict=user_id,id"), token)
            .header("Prefer", format!("resolution={resolution},return=minimal"))
            .json(rows)
            .send()
            .await
            .map_err(|_| SyncError::Other("Không kết nối được tới server.".into()))?;
        Self::check(res).await.map(|_| ())
    }

    /// One page of a table: rows with `server_updated_at >= since`, oldest first (ties by id, so that
    /// `offset` paging inside a group of equal timestamps is stable), skipping `offset` rows.
    pub async fn pull(
        &self,
        table: &str,
        since: Option<&str>,
        offset: usize,
        limit: usize,
        token: &str,
    ) -> Result<Vec<Value>, SyncError> {
        let mut path = format!("{table}?select=*&order=server_updated_at.asc,id.asc&limit={limit}");
        if let Some(since) = since {
            path.push_str(&format!("&server_updated_at=gte.{}", urlencode(since)));
        }
        if offset > 0 {
            path.push_str(&format!("&offset={offset}"));
        }
        let res = self
            .rest(reqwest::Method::GET, &path, token)
            .send()
            .await
            .map_err(|_| SyncError::Other("Không kết nối được tới server.".into()))?;
        let res = Self::check(res).await?;
        res.json::<Vec<Value>>().await.map_err(|e| SyncError::Other(e.to_string()))
    }

    pub async fn rpc(&self, name: &str, token: &str) -> Result<(), SyncError> {
        let res = self
            .rest(reqwest::Method::POST, &format!("rpc/{name}"), token)
            .json(&json!({}))
            .send()
            .await
            .map_err(|_| SyncError::Other("Không kết nối được tới server.".into()))?;
        Self::check(res).await.map(|_| ())
    }
}

pub fn urlencode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn parse_ts(s: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(s).ok().map(|d| d.with_timezone(&Utc))
}

fn format_ts(d: DateTime<Utc>) -> String {
    d.to_rfc3339_opts(SecondsFormat::Micros, true)
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub pushed: usize,
    pub pulled: usize,
    pub changed: usize,
}

pub struct DeviceInfo {
    pub name: String,
    pub version: String,
}

fn lock(store: &Mutex<Store>) -> std::sync::MutexGuard<'_, Store> {
    store.lock().unwrap_or_else(|e| e.into_inner())
}

/// Where pages of rows come from (the server; a fake in tests).
trait PullSource {
    async fn page(&self, table: &str, since: Option<&str>, offset: usize, limit: usize) -> Result<Vec<Value>, SyncError>;
}

struct Remote<'a> {
    api: &'a Api,
    token: &'a str,
}

impl PullSource for Remote<'_> {
    async fn page(&self, table: &str, since: Option<&str>, offset: usize, limit: usize) -> Result<Vec<Value>, SyncError> {
        self.api.pull(table, since, offset, limit, self.token).await
    }
}

fn stamp(row: &Value) -> Option<DateTime<Utc>> {
    row.get("server_updated_at").and_then(Value::as_str).and_then(parse_ts)
}

/// Pulls one table. Pages are asked for with `server_updated_at >= since`, oldest first.
/// - A page that is not full ends the pull; the cursor is the newest `server_updated_at` seen.
/// - A full page whose first and last rows differ continues from the last row's stamp (the rows at
///   that stamp are read again, which is harmless: see `Store::apply_remote`).
/// - A full page of one single stamp keeps `since` and moves `offset` on, so a group of rows with
///   equal stamps larger than a page is still read to the end.
async fn pull_table<S: PullSource>(
    store: &Mutex<Store>,
    source: &S,
    table: &str,
    device_id: &str,
    page: usize,
    report: &mut Report,
) -> Result<(), SyncError> {
    let mut newest = lock(store).cursor(table).as_deref().and_then(parse_ts);
    let mut since = newest.map(|d| format_ts(d - ChronoDuration::minutes(CURSOR_OVERLAP_MIN)));
    let mut offset = 0;
    loop {
        let rows = source.page(table, since.as_deref(), offset, page).await?;
        {
            let s = lock(store);
            for row in &rows {
                if s.apply_remote(table, row, device_id) {
                    report.changed += 1;
                }
                if let Some(ts) = stamp(row) {
                    if newest.is_none_or(|n| ts > n) {
                        newest = Some(ts);
                    }
                }
            }
            if let Some(n) = newest {
                s.set_cursor(table, &format_ts(n));
            }
        }
        report.pulled += rows.len();
        if rows.len() < page {
            return Ok(());
        }
        match (rows.first().and_then(stamp), rows.last().and_then(stamp)) {
            (Some(first), Some(last)) if first != last => {
                since = Some(format_ts(last));
                offset = 0;
            }
            _ => offset += rows.len(),
        }
    }
}

/// One round: push local changes, record this device, pull everything newer than the cursors.
pub async fn sync_once(
    store: &Mutex<Store>,
    api: &Api,
    token: &str,
    device: &DeviceInfo,
    now: i64,
) -> Result<Report, SyncError> {
    let mut report = Report::default();
    let device_id = lock(store).device_id();
    for table in TABLES {
        let rows = lock(store).dirty_rows(table, &device_id, now);
        for chunk in rows.chunks(500) {
            api.upsert(table, chunk, table == "intercept_events", token).await?;
            lock(store).mark_clean(table, chunk);
            report.pushed += chunk.len();
        }
    }
    let me = json!({"id": device_id, "platform": crate::platform::DEVICE_PLATFORM, "name": device.name, "version": device.version,
        "last_seen": now, "updated_at": now});
    api.upsert("devices", &[me], false, token).await?;

    let remote = Remote { api, token };
    for table in TABLES {
        pull_table(store, &remote, table, &device_id, PAGE, &mut report).await?;
    }
    lock(store).kv_set("lastSync", &now.to_string());
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_challenge_matches_rfc7636_example() {
        // Example from RFC 7636, appendix B.
        assert_eq!(
            pkce_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
        assert_eq!(new_verifier().len(), 64);
    }

    #[test]
    fn url_encoding_and_timestamps() {
        assert_eq!(urlencode("dopadam://auth-callback"), "dopadam%3A%2F%2Fauth-callback");
        assert_eq!(urlencode("2026-10-12T05:00:00.123456Z"), "2026-10-12T05%3A00%3A00.123456Z");
        let t = parse_ts("2026-10-12T05:00:00.123456+00:00").unwrap();
        assert_eq!(format_ts(t), "2026-10-12T05:00:00.123456Z");
        assert_eq!(format_ts(t - ChronoDuration::minutes(5)), "2026-10-12T04:55:00.123456Z");
    }

    #[test]
    fn auth_errors_are_translated() {
        assert!(refresh_rejected(400) && refresh_rejected(401) && refresh_rejected(403));
        assert!(!refresh_rejected(429) && !refresh_rejected(500) && !refresh_rejected(503));
        assert!(RefreshError::Rejected("x".into()).is_rejected());
        assert!(!RefreshError::Other("x".into()).is_rejected());
        assert_eq!(friendly_auth_error("Invalid login credentials"), "Sai email hoặc mật khẩu.");
        assert_eq!(
            friendly_auth_error("Email not confirmed"),
            "Email chưa được xác nhận. Mở thư xác nhận rồi đăng nhập lại."
        );
        assert_eq!(friendly_auth_error("User already registered"), "Email này đã có tài khoản. Hãy đăng nhập.");
    }

    /// A server that keeps rows in memory and answers like PostgREST: `>= since`, oldest first,
    /// ties by id, `offset`, `limit`.
    struct FakeServer {
        rows: Vec<Value>,
        calls: Mutex<Vec<(Option<String>, usize)>>,
    }

    impl FakeServer {
        /// `stamps` are `server_updated_at` values, one row each.
        fn new(stamps: &[&str]) -> FakeServer {
            let rows = stamps
                .iter()
                .enumerate()
                .map(|(n, ts)| {
                    json!({"id": format!("exe:r{n:02}"), "kind": "exe", "pattern": format!("r{n:02}.exe"), "tag": "game",
                        "delay_seconds": null, "updated_at": 1_000 + n as i64, "deleted": false, "server_updated_at": ts})
                })
                .collect();
            FakeServer { rows, calls: Mutex::new(vec![]) }
        }
    }

    impl PullSource for FakeServer {
        async fn page(&self, _t: &str, since: Option<&str>, offset: usize, limit: usize) -> Result<Vec<Value>, SyncError> {
            self.calls.lock().unwrap().push((since.map(String::from), offset));
            let from = since.and_then(parse_ts);
            let mut rows: Vec<Value> =
                self.rows.iter().filter(|r| from.is_none_or(|f| stamp(r).unwrap() >= f)).cloned().collect();
            rows.sort_by_key(|r| (stamp(r).unwrap(), r["id"].as_str().unwrap().to_string()));
            Ok(rows.into_iter().skip(offset).take(limit).collect())
        }
    }

    async fn pull_all(store: &Mutex<Store>, server: &FakeServer, page: usize) -> Report {
        let mut report = Report::default();
        pull_table(store, server, "tag_rules", "dev", page, &mut report).await.unwrap();
        report
    }

    fn rule_count(store: &Mutex<Store>) -> usize {
        let n: i64 =
            lock(store).conn().query_row("SELECT COUNT(*) FROM tag_rules", [], |r| r.get(0)).unwrap();
        n as usize
    }

    #[tokio::test]
    async fn a_page_boundary_inside_equal_stamps_loses_no_rows() {
        let (a, b, c) = ("2026-10-12T05:00:00.000001Z", "2026-10-12T05:00:00.000002Z", "2026-10-12T05:00:00.000003Z");
        // Pages of 3: [a b b] ends inside the group of four b rows.
        let server = FakeServer::new(&[a, b, b, b, b, c]);
        let store = Mutex::new(Store::open_in_memory().unwrap());
        let report = pull_all(&store, &server, 3).await;
        assert_eq!(rule_count(&store), 6);
        assert_eq!(lock(&store).cursor("tag_rules").as_deref(), Some(c));
        assert_eq!(report.changed, 6);
        // [a b b] -> continue at b: [b b b] is one stamp, so offset 3 -> [c].
        let calls = server.calls.lock().unwrap().clone();
        assert_eq!(calls, vec![(None, 0), (Some(b.to_string()), 0), (Some(b.to_string()), 3)]);
    }

    #[tokio::test]
    async fn a_whole_page_of_equal_stamps_is_paged_with_offset() {
        let t = "2026-10-12T05:00:00.123456Z";
        let server = FakeServer::new(&[t; 7]);
        let store = Mutex::new(Store::open_in_memory().unwrap());
        let report = pull_all(&store, &server, 3).await;
        assert_eq!(rule_count(&store), 7);
        assert_eq!((report.pulled, report.changed), (7, 7));
        assert_eq!(lock(&store).cursor("tag_rules").as_deref(), Some(t));
        // A group that is an exact multiple of the page ends with an empty page.
        let server = FakeServer::new(&[t; 6]);
        let store = Mutex::new(Store::open_in_memory().unwrap());
        pull_all(&store, &server, 3).await;
        assert_eq!(rule_count(&store), 6);
    }

    #[tokio::test]
    async fn rereading_the_rows_at_the_cursor_changes_nothing_and_pushes_nothing() {
        // Hours apart, so the overlap before the cursor does not reach the older rows.
        let server = FakeServer::new(&["2026-10-12T01:00:00Z", "2026-10-12T03:00:00Z", "2026-10-12T05:00:00Z"]);
        let store = Mutex::new(Store::open_in_memory().unwrap());
        pull_all(&store, &server, 10).await;
        server.calls.lock().unwrap().clear();
        let again = pull_all(&store, &server, 10).await;
        assert_eq!((again.pulled, again.changed), (1, 0), "only the row at the cursor is read again");
        assert_eq!(server.calls.lock().unwrap()[0].0.as_deref(), Some("2026-10-12T04:55:00.000000Z"));
        assert!(lock(&store).dirty_rows("tag_rules", "dev", 0).is_empty());
        assert_eq!(lock(&store).cursor("tag_rules").as_deref(), Some("2026-10-12T05:00:00.000000Z"));
    }

    /// Full round trip against supabase/test/mock-server.mjs (real SQL + RLS in PGlite).
    /// Run with DOPADAM_MOCK_SUPABASE=http://127.0.0.1:<port> cargo test -- --ignored
    #[tokio::test]
    #[ignore]
    async fn round_trip_against_mock_supabase() {
        let url = std::env::var("DOPADAM_MOCK_SUPABASE").expect("DOPADAM_MOCK_SUPABASE");
        let api = Api::new(Config { url, anon_key: "anon".into() });
        let now = crate::core::now_ms();
        let email = format!("t{}@example.com", now);
        let session = match api.sign_up(&email, "secret123", now).await.unwrap() {
            Some(s) => s,
            None => api.sign_in(&email, "secret123", now).await.unwrap(),
        };
        let refreshed = api.refresh(&session.stored.refresh_token, now).await.unwrap();
        assert_eq!(refreshed.stored.user_id, session.stored.user_id);
        assert_eq!(api.sign_in(&email, "wrong-pass", now).await.unwrap_err(), "Sai email hoặc mật khẩu.");

        let device = DeviceInfo { name: "PC".into(), version: "0.1.0".into() };
        let pc = Mutex::new(Store::open_in_memory().unwrap());
        lock(&pc).ensure_defaults(now);
        lock(&pc).set_rule_tag("exe", "steam.exe", Some("game"), false, now).unwrap();
        lock(&pc).record_warning("ev1", "steam.exe", "game", now);
        lock(&pc).auto_exit("ev1", now + 1000);
        lock(&pc).add_usage("game", 600.0, now);
        let r = sync_once(&pc, &api, &session.access_token, &device, now + 2000).await.unwrap();
        assert!(r.pushed >= 6, "{r:?}");

        // A second device of the same user sees everything.
        let phone = Mutex::new(Store::open_in_memory().unwrap());
        let r2 = sync_once(&phone, &api, &session.access_token, &device, now + 3000).await.unwrap();
        assert!(r2.pulled >= 6, "{r2:?}");
        assert_eq!(lock(&phone).rule("exe", "steam.exe").unwrap().tag, "game");
        assert_eq!(lock(&phone).shown_since(now - 1000).len(), 1);
        assert!((lock(&phone).used_minutes(now) - 10.0).abs() < 1e-9);

        // Newest wins across devices.
        lock(&phone).set_rule_tag("exe", "steam.exe", Some("entertainment"), false, now + 4000).unwrap();
        sync_once(&phone, &api, &session.access_token, &device, now + 5000).await.unwrap();
        sync_once(&pc, &api, &session.access_token, &device, now + 6000).await.unwrap();
        assert_eq!(lock(&pc).rule("exe", "steam.exe").unwrap().tag, "entertainment");

        // Another user sees nothing of it.
        let other = api.sign_up(&format!("o{}@example.com", now), "secret123", now).await.unwrap().unwrap();
        assert!(api.pull("tag_rules", None, 0, PAGE, &other.access_token).await.unwrap().is_empty());

        api.rpc("delete_my_data", &session.access_token).await.unwrap();
        assert!(api.pull("tag_rules", None, 0, PAGE, &session.access_token).await.unwrap().is_empty());
        assert!(matches!(api.pull("tag_rules", None, 0, PAGE, "not-a-token").await, Err(SyncError::Unauthorized)));
    }

    fn mock_api() -> Api {
        let url = std::env::var("DOPADAM_MOCK_SUPABASE").expect("DOPADAM_MOCK_SUPABASE");
        Api::new(Config { url, anon_key: "anon".into() })
    }

    #[tokio::test]
    #[ignore]
    async fn a_deleted_account_cannot_sign_in_again() {
        let api = mock_api();
        let now = crate::core::now_ms();
        let email = format!("d{now}@example.com");
        let session = api.sign_up(&email, "secret123", now).await.unwrap().unwrap();
        api.recover(&email).await.unwrap();
        api.rpc("delete_my_account", &session.access_token).await.unwrap();
        assert_eq!(api.sign_in(&email, "secret123", now).await.unwrap_err(), "Sai email hoặc mật khẩu.");
        assert!(api.refresh(&session.stored.refresh_token, now).await.unwrap_err().is_rejected());
        assert!(matches!(api.rpc("delete_my_data", &session.access_token).await, Err(SyncError::Unauthorized)));
    }

    #[tokio::test]
    #[ignore]
    async fn google_pkce_exchange_through_the_mock_server() {
        let api = mock_api();
        let now = crate::core::now_ms();
        // The browser's part: open the authorize page and read where it is sent back to.
        let browser = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).build().unwrap();
        let authorize = |challenge: String| {
            let request = browser.get(api.google_url(&challenge));
            async move {
                let res = request.send().await.unwrap();
                assert_eq!(res.status().as_u16(), 302);
                let location = res.headers()["location"].to_str().unwrap().to_string();
                assert!(location.starts_with(REDIRECT_URL), "{location}");
                crate::syncrun::query_param(&location, "code").unwrap()
            }
        };
        let verifier = new_verifier();
        let code = authorize(pkce_challenge(&verifier)).await;
        assert!(api.exchange_code(&code, &new_verifier(), now).await.is_err(), "another verifier");
        let code = authorize(pkce_challenge(&verifier)).await;
        let session = api.exchange_code(&code, &verifier, now).await.unwrap();
        assert_eq!(session.stored.email.as_deref(), Some("google@example.com"));
        assert!(api.exchange_code(&code, &verifier, now).await.is_err(), "a code works once");
    }

    /// Paging with `gte` and `offset` against the real SQL: five rules read two at a time.
    #[tokio::test]
    #[ignore]
    async fn pages_through_the_mock_server() {
        let url = std::env::var("DOPADAM_MOCK_SUPABASE").expect("DOPADAM_MOCK_SUPABASE");
        let api = Api::new(Config { url, anon_key: "anon".into() });
        let now = crate::core::now_ms();
        let session = api.sign_up(&format!("p{now}@example.com"), "secret123", now).await.unwrap().unwrap();
        let rows: Vec<Value> = (0..5)
            .map(|n| json!({"id": format!("exe:p{n}.exe"), "kind": "exe", "pattern": format!("p{n}.exe"), "tag": "game",
                "updated_at": now + n, "deleted": false}))
            .collect();
        api.upsert("tag_rules", &rows, false, &session.access_token).await.unwrap();

        let store = Mutex::new(Store::open_in_memory().unwrap());
        let remote = Remote { api: &api, token: &session.access_token };
        let mut report = Report::default();
        pull_table(&store, &remote, "tag_rules", "dev", 2, &mut report).await.unwrap();
        assert_eq!(rule_count(&store), 5);
        assert_eq!(report.changed, 5);
        // A second pull reads the newest row again and changes nothing.
        let mut again = Report::default();
        pull_table(&store, &remote, "tag_rules", "dev", 2, &mut again).await.unwrap();
        assert_eq!(again.changed, 0);
        assert!(lock(&store).dirty_rows("tag_rules", "dev", now).is_empty());
        // `offset` and `gte` themselves.
        let all = api.pull("tag_rules", None, 0, 10, &session.access_token).await.unwrap();
        let from_third = api.pull("tag_rules", None, 2, 10, &session.access_token).await.unwrap();
        assert_eq!(from_third, all[2..].to_vec());
        let at = all[3]["server_updated_at"].as_str().unwrap();
        let ge = api.pull("tag_rules", Some(at), 0, 10, &session.access_token).await.unwrap();
        // The mock stamps rows to the millisecond, so on a fast machine several rows can share a stamp: `gte`
        // returns every row from the first one with a stamp >= `at`, in the same order as the full read.
        let expected: Vec<Value> = all.iter().filter(|r| r["server_updated_at"].as_str().unwrap() >= at).cloned().collect();
        assert_eq!(ge, expected);
        assert!(ge.len() >= 2 && ge.contains(&all[3]) && ge.contains(&all[4]));
    }
}

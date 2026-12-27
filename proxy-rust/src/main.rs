//! gpt-plan-proxy：MeowCode「GPT 套餐」插件的本地转发代理（Rust 版）。
//!
//! 提供 OpenAI 兼容端点：
//!   POST /v1/chat/completions   （MeowCode 宿主对 openai-* 协议走这个）
//!   POST /v1/responses          （原样转发 Codex Responses）
//!   GET  /v1/models
//!   GET  /__gptplan/version     （诊断：版本号 + 最近请求日志）
//!
//! 上游：https://chatgpt.com/backend-api/codex/responses（ChatGPT 套餐 OAuth，非 API Key）。
//! 协议细节参考 CC Switch（farion1231/cc-switch）的 Codex 适配实现：
//!   - 会话亲和头：session-id / thread-id / session_id / x-client-request-id / x-codex-window-id
//!   - Session ID 提取：session_id → x-session-id → session-id → thread-id → metadata.session_id
//!   - 上游请求体：不发送 tool_choice / parallel_tool_calls，空 tools 不发送
//!   - 稳定 prompt_cache_key（同一会话每轮不变），ChatGPT 后端前缀缓存才能命中
//!
//! 认证/设置从插件存储（gpt-plan.json）的 auth/settings 读取；401 或令牌临期时用 refresh_token 刷新并写回。

use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderMap, Method, Request};
use axum::response::Response;
use axum::Router;
use base64::Engine as _;
use bytes::Bytes;
use futures_util::StreamExt;
use serde_json::{json, Value};
use sha1::{Digest, Sha1};
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::mpsc;
use tokio_stream::wrappers::ReceiverStream;

const NATIVE_VERSION: i64 = 14;
const CODEX_BASE: &str = "https://chatgpt.com/backend-api/codex";
const AUTH_TOKEN_URL: &str = "https://auth.openai.com/oauth/token";
const CLIENT_ID: &str = "app_EMoamEEZ73f0CkXaXp7hrann";
const CLIENT_VERSION: &str = "1.0.0";
const DEFAULT_MODEL: &str = "gpt-6.3-astra";
const DEFAULT_EFFORT: &str = "medium";
const DEFAULT_SYSTEM: &str = "You are a helpful assistant. Answer in the same language as the user unless asked otherwise.";
const HEARTBEAT: Duration = Duration::from_secs(7);
const EFFORTS: [&str; 7] = ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"];
const EFFORT_NONE_OK: [&str; 7] = [
    "gpt-reserve",
    "gpt-6-sol",
    "gpt-6-luna",
    "gpt-5.6-sol",
    "gpt-5.6-terra",
    "gpt-5.6-luna",
    "codex-auto-review",
];

struct AppState {
    store_path: PathBuf,
    client: reqwest::Client,
    log: Mutex<VecDeque<Value>>,
    models_cache: Mutex<Option<(Instant, Vec<Value>)>>,
    refresh_block_until: Mutex<Option<Instant>>,
}

// ---------------------------------------------------------------- basic utils

fn now_secs() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}
fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = (if mp < 10 { mp + 3 } else { mp - 9 }) as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

fn iso_now() -> String {
    let d = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    let secs = d.as_secs() as i64;
    let ms = d.subsec_millis();
    let days = secs.div_euclid(86400);
    let rem = secs.rem_euclid(86400);
    let (y, mo, da) = civil_from_days(days);
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z",
        y, mo, da, rem / 3600, (rem % 3600) / 60, rem % 60, ms
    )
}

fn truncate_chars(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

fn default_store_path() -> PathBuf {
    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home).join(".meowcode").join("plugin-data").join("gpt-plan.json")
}

fn load_store(path: &Path) -> Value {
    fs::read_to_string(path).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok()).unwrap_or_else(|| json!({}))
}

fn save_store(path: &Path, store: &Value) {
    if let Ok(text) = serde_json::to_string_pretty(store) {
        let _ = fs::write(path, text);
    }
}

// ---------------------------------------------------------------- HTTP response helpers

fn json_response(status: u16, v: Value) -> Response {
    Response::builder()
        .status(status)
        .header("content-type", "application/json; charset=utf-8")
        .header("cache-control", "no-store")
        .body(Body::from(v.to_string()))
        .unwrap()
}

fn sse_response(rx: mpsc::Receiver<Result<Bytes, std::io::Error>>) -> Response {
    Response::builder()
        .status(200)
        .header("content-type", "text/event-stream; charset=utf-8")
        .header("cache-control", "no-cache")
        .header("connection", "keep-alive")
        .body(Body::from_stream(ReceiverStream::new(rx)))
        .unwrap()
}

fn upstream_error_message(text: &str, status: u16) -> String {
    let mut msg = if text.is_empty() { format!("HTTP {status}") } else { text.to_string() };
    if let Ok(j) = serde_json::from_str::<Value>(text) {
        let d_msg = match j.get("detail") {
            Some(Value::Object(o)) => o.get("message").and_then(|m| m.as_str().map(String::from)),
            Some(Value::String(s)) => Some(s.clone()),
            _ => None,
        };
        let e_msg = j.get("error").and_then(|e| e.get("message")).and_then(Value::as_str).map(String::from);
        let m_msg = j.get("message").and_then(Value::as_str).map(String::from);
        if let Some(s) = d_msg.or(e_msg).or(m_msg) {
            if !s.is_empty() {
                msg = s;
            }
        }
    }
    truncate_chars(&msg, 1000)
}

fn sse_error_event(msg: &str) -> String {
    format!(
        "data: {}\n\n",
        json!({
            "type": "error",
            "message": msg,
            "error": { "message": msg, "type": "upstream_error" }
        })
    )
}

// ---------------------------------------------------------------- settings / auth

fn get_settings(store: &Value) -> Value {
    let mut s = json!({ "model": DEFAULT_MODEL, "effort": DEFAULT_EFFORT, "system": DEFAULT_SYSTEM });
    if let Some(m) = store.get("settings").and_then(Value::as_object) {
        for k in ["model", "effort", "system"] {
            if let Some(v) = m.get(k) {
                if k == "system" && v.is_string() {
                    s[k] = v.clone();
                } else if k != "system" && v.is_string() {
                    s[k] = v.clone();
                }
            }
        }
    }
    let eff = s["effort"].as_str().unwrap_or(DEFAULT_EFFORT).to_lowercase();
    if !EFFORTS.contains(&eff.as_str()) {
        s["effort"] = json!(DEFAULT_EFFORT);
    }
    if s["model"].as_str().map(|x| x.trim().is_empty()).unwrap_or(true) {
        s["model"] = json!(DEFAULT_MODEL);
    }
    s
}

#[derive(Clone, Debug, Default)]
struct Auth {
    access_token: String,
    refresh_token: String,
    id_token: String,
    account_id: String,
    email: String,
    plan: String,
    source: String,
}

fn jwt_payload(token: &str) -> Option<Value> {
    let mut parts = token.split('.');
    parts.next()?;
    let p = parts.next()?;
    let raw = p.trim_end_matches('=');
    let data = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(raw).ok()?;
    serde_json::from_slice::<Value>(&data).ok()
}

fn is_expired(token: &str, skew: i64) -> bool {
    if token.is_empty() {
        return true;
    }
    match jwt_payload(token).and_then(|v| v.get("exp").and_then(Value::as_i64)) {
        Some(exp) => now_secs() + skew > exp,
        None => false,
    }
}

fn auth_from_tokens(at: &str, rt: &str, id: &str, account_hint: &str) -> Auth {
    let claims = if !id.is_empty() { jwt_payload(id) } else { None }
        .or_else(|| jwt_payload(at))
        .unwrap_or(Value::Null);
    let auth_claims = claims.get("https://api.openai.com/auth").cloned().unwrap_or(Value::Null);
    let account_id = if !account_hint.is_empty() {
        account_hint.to_string()
    } else {
        auth_claims
            .get("chatgpt_account_id")
            .and_then(Value::as_str)
            .or_else(|| claims.get("chatgpt_account_id").and_then(Value::as_str))
            .unwrap_or("")
            .to_string()
    };
    let email = claims
        .get("email")
        .and_then(Value::as_str)
        .or_else(|| auth_claims.get("email").and_then(Value::as_str))
        .unwrap_or("")
        .to_string();
    let plan = auth_claims
        .get("chatgpt_plan_type")
        .and_then(Value::as_str)
        .or_else(|| claims.get("chatgpt_plan_type").and_then(Value::as_str))
        .unwrap_or("")
        .to_string();
    Auth {
        access_token: at.to_string(),
        refresh_token: rt.to_string(),
        id_token: id.to_string(),
        account_id,
        email,
        plan,
        source: String::new(),
    }
}

fn auth_from_store(store: &Value) -> Option<Auth> {
    let a = store.get("auth")?;
    let at = a.get("access_token").and_then(Value::as_str).unwrap_or("").to_string();
    let rt = a.get("refresh_token").and_then(Value::as_str).unwrap_or("").to_string();
    if at.is_empty() && rt.is_empty() {
        return None;
    }
    Some(Auth {
        access_token: at,
        refresh_token: rt,
        id_token: a.get("id_token").and_then(Value::as_str).unwrap_or("").to_string(),
        account_id: a.get("account_id").and_then(Value::as_str).unwrap_or("").to_string(),
        email: a.get("email").and_then(Value::as_str).unwrap_or("").to_string(),
        plan: a.get("plan").and_then(Value::as_str).unwrap_or("").to_string(),
        source: a.get("source").and_then(Value::as_str).unwrap_or("").to_string(),
    })
}

fn write_auth_to_store(path: &Path, auth: &Auth) {
    let mut store = load_store(path);
    if !store.is_object() {
        store = json!({});
    }
    let mut a = store.get("auth").and_then(Value::as_object).cloned().unwrap_or_default();
    a.insert("access_token".into(), json!(auth.access_token));
    a.insert("refresh_token".into(), json!(auth.refresh_token));
    if !auth.id_token.is_empty() {
        a.insert("id_token".into(), json!(auth.id_token));
    }
    if !auth.account_id.is_empty() {
        a.insert("account_id".into(), json!(auth.account_id));
    }
    if !auth.email.is_empty() {
        a.insert("email".into(), json!(auth.email));
    }
    if !auth.plan.is_empty() {
        a.insert("plan".into(), json!(auth.plan));
    }
    let codex_path = a.get("codexPath").and_then(Value::as_str).unwrap_or("").to_string();
    let source = a.get("source").and_then(Value::as_str).unwrap_or("").to_string();
    a.insert("updatedAt".into(), json!(now_ms()));
    store["auth"] = Value::Object(a);
    save_store(path, &store);
    if source == "codex" && !codex_path.is_empty() {
        update_codex_auth_file(&codex_path, auth);
    }
}

fn update_codex_auth_file(codex_path: &str, auth: &Auth) {
    let mut base: Value = fs::read_to_string(codex_path)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .unwrap_or_else(|| json!({}));
    if !base.is_object() {
        base = json!({});
    }
    let mut tokens = base.get("tokens").and_then(Value::as_object).cloned().unwrap_or_default();
    if !auth.access_token.is_empty() {
        tokens.insert("access_token".into(), json!(auth.access_token));
    }
    if !auth.refresh_token.is_empty() {
        tokens.insert("refresh_token".into(), json!(auth.refresh_token));
    }
    if !auth.id_token.is_empty() {
        tokens.insert("id_token".into(), json!(auth.id_token));
    }
    if !auth.account_id.is_empty() {
        tokens.insert("account_id".into(), json!(auth.account_id));
    }
    base["tokens"] = Value::Object(tokens);
    base["last_refresh"] = json!(iso_now());
    let _ = fs::write(codex_path, serde_json::to_string_pretty(&base).unwrap_or_default());
}

async fn refresh_auth(state: &AppState, old: &Auth) -> Result<Auth, String> {
    if old.refresh_token.is_empty() {
        return Err("没有可用的刷新令牌，请重新登录".to_string());
    }
    let body = json!({
        "client_id": CLIENT_ID,
        "grant_type": "refresh_token",
        "refresh_token": old.refresh_token,
        "scope": "openid profile email"
    });
    let resp = state
        .client
        .post(AUTH_TOKEN_URL)
        .json(&body)
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|e| format!("刷新登录令牌网络错误：{e}"))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!(
            "刷新登录令牌失败 ({})：{}",
            status.as_u16(),
            truncate_chars(&text, 300)
        ));
    }
    let j: Value = serde_json::from_str(&text).map_err(|_| "刷新登录令牌响应不是 JSON".to_string())?;
    let at = j.get("access_token").and_then(Value::as_str).unwrap_or("").to_string();
    if at.is_empty() {
        return Err("刷新登录令牌的响应缺少 access_token".to_string());
    }
    let rt = j
        .get("refresh_token")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| old.refresh_token.clone());
    let id = j
        .get("id_token")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| old.id_token.clone());
    let mut next = auth_from_tokens(&at, &rt, &id, &old.account_id);
    if next.email.is_empty() {
        next.email = old.email.clone();
    }
    if next.plan.is_empty() {
        next.plan = old.plan.clone();
    }
    next.source = old.source.clone();
    write_auth_to_store(&state.store_path, &next);
    Ok(next)
}

async fn ensure_auth(state: &AppState) -> Result<Auth, String> {
    let store = load_store(&state.store_path);
    let auth = match auth_from_store(&store) {
        Some(a) => a,
        None => {
            return Err(
                "尚未登录 ChatGPT 套餐。请打开左侧「GPT 套餐」页面，点击「用 ChatGPT 账号登录」。"
                    .to_string(),
            )
        }
    };
    let expiring = auth.access_token.is_empty() || is_expired(&auth.access_token, 120);
    if expiring {
        if !auth.refresh_token.is_empty() {
            let blocked = state
                .refresh_block_until
                .lock()
                .ok()
                .and_then(|g| *g)
                .map(|t| t > Instant::now())
                .unwrap_or(false);
            if !blocked {
                match refresh_auth(state, &auth).await {
                    Ok(a) => return Ok(a),
                    Err(e) => {
                        if let Ok(mut g) = state.refresh_block_until.lock() {
                            *g = Some(Instant::now() + Duration::from_secs(60));
                        }
                        if auth.access_token.is_empty() {
                            return Err(format!("登录已过期，请在「GPT 套餐」页面重新登录。（{e}）"));
                        }
                    }
                }
            } else if auth.access_token.is_empty() {
                return Err("登录已过期，请在「GPT 套餐」页面重新登录。".to_string());
            }
        } else if auth.access_token.is_empty() {
            return Err("登录已过期，请在「GPT 套餐」页面重新登录。".to_string());
        }
    }
    Ok(auth)
}

// ---------------------------------------------------------------- session id (CC Switch style)

fn uuid_from_hex(h: &str) -> String {
    if h.len() < 32 {
        return "00000000-0000-4000-a000-000000000000".to_string();
    }
    format!("{}-{}-4{}-a{}-{}", &h[0..8], &h[8..12], &h[13..16], &h[17..20], &h[20..32])
}

fn sha1_hex(s: &str) -> String {
    let mut h = Sha1::new();
    h.update(s.as_bytes());
    let d = h.finalize();
    let mut out = String::with_capacity(40);
    for b in d {
        out.push_str(&format!("{:02x}", b));
    }
    out
}

fn chat_content_text(c: &Value) -> String {
    match c {
        Value::String(s) => s.clone(),
        Value::Array(parts) => {
            let mut v: Vec<String> = vec![];
            for p in parts {
                match p {
                    Value::String(s) => v.push(s.clone()),
                    Value::Object(_) => {
                        if let Some(t) = p.get("text").and_then(Value::as_str) {
                            v.push(t.to_string());
                        }
                    }
                    _ => {}
                }
            }
            v.join("\n")
        }
        Value::Object(_) => c.get("text").and_then(Value::as_str).unwrap_or("").to_string(),
        _ => String::new(),
    }
}

fn collapse_ws(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// 稳定会话亲和：按「模型 + 首条用户消息」派生（不能包含 system/developer 提示，宿主每轮都会改它们）。
fn stable_session_id(body: &Value, model: &str) -> String {
    let mut anchor = String::new();
    if let Some(msgs) = body.get("messages").and_then(Value::as_array) {
        if !msgs.is_empty() {
            for m in msgs {
                if m.get("role").and_then(Value::as_str) != Some("user") {
                    continue;
                }
                let c = m.get("content").cloned().unwrap_or(Value::Null);
                let text = if !c.is_null() { chat_content_text(&c) } else { m.get("text").and_then(Value::as_str).unwrap_or("").to_string() };
                let t = collapse_ws(&text);
                if !t.is_empty() {
                    anchor = truncate_chars(&t, 600);
                    break;
                }
            }
        }
    } else if let Some(items) = body.get("input").and_then(Value::as_array) {
        if !items.is_empty() {
            for it in items {
                if it.get("role").and_then(Value::as_str) != Some("user") {
                    continue;
                }
                let content = it.get("content").cloned().unwrap_or(Value::Null);
                let text = if content.is_array() { chat_content_text(&content) } else { it.get("text").and_then(Value::as_str).unwrap_or("").to_string() };
                let t = collapse_ws(&text);
                if !t.is_empty() {
                    anchor = truncate_chars(&t, 600);
                    break;
                }
            }
        }
    }
    let seed = format!("{}|{}", model, anchor);
    uuid_from_hex(&sha1_hex(&seed))
}

fn client_session_seed(headers: &HeaderMap, body: &Value) -> String {
    for name in ["session_id", "x-session-id", "session-id", "thread-id"] {
        if let Some(raw) = headers.get(name).and_then(|v| v.to_str().ok()) {
            let v = raw.trim();
            if v.len() > 20 {
                return format!("hdr:{}:{}", name, v);
            }
        }
    }
    if let Some(ms) = body.get("metadata").and_then(|m| m.get("session_id")).and_then(Value::as_str) {
        let v = ms.trim();
        if v.len() > 10 {
            return format!("meta:{}", v);
        }
    }
    String::new()
}

fn resolve_session_id(headers: &HeaderMap, body: &Value, model: &str) -> String {
    let seed = client_session_seed(headers, body);
    if seed.is_empty() {
        return stable_session_id(body, model);
    }
    uuid_from_hex(&sha1_hex(&format!("gpt-plan|{}", seed)))
}

// ---------------------------------------------------------------- reasoning effort

fn supported_efforts(model: &str) -> Vec<&'static str> {
    let mut v: Vec<&'static str> = vec!["low", "medium", "high", "xhigh", "max"];
    if EFFORT_NONE_OK.contains(&model) {
        v.insert(0, "none");
    }
    v
}

fn resolve_effort(raw: &str, model: &str) -> Option<String> {
    let e = raw.trim().to_lowercase();
    if e.is_empty() || matches!(e.as_str(), "off" | "none" | "disabled") {
        return None;
    }
    let list = supported_efforts(model);
    if list.contains(&e.as_str()) {
        return Some(e);
    }
    let alt = match e.as_str() {
        "minimal" => "low",
        "none" => "low",
        "off" => "high",
        "disabled" => "high",
        "xhigh" => "high",
        "max" => "xhigh",
        "ultra" => "xhigh",
        "persistent" => "xhigh",
        _ => "",
    };
    if !alt.is_empty() && list.contains(&alt) {
        return Some(alt.to_string());
    }
    Some("medium".to_string())
}

// ---------------------------------------------------------------- tools / messages

fn sanitize_tools(tools: Option<&Value>) -> Vec<Value> {
    let mut out = Vec::new();
    let arr = match tools.and_then(Value::as_array) {
        Some(a) => a,
        None => return out,
    };
    for t in arr {
        if !t.is_object() {
            continue;
        }
        let ty = t.get("type").and_then(Value::as_str).unwrap_or("");
        let fnobj = t.get("function");
        let tname = t.get("name").and_then(Value::as_str).filter(|s| !s.is_empty());
        let fname = fnobj.and_then(|f| f.get("name")).and_then(Value::as_str).filter(|s| !s.is_empty());
        let name = tname.or(fname).unwrap_or("");
        if ty == "function" && !name.is_empty() {
            let params = t
                .get("parameters")
                .filter(|v| v.is_object())
                .cloned()
                .or_else(|| fnobj.and_then(|f| f.get("parameters")).filter(|v| v.is_object()).cloned())
                .unwrap_or_else(|| json!({"type": "object", "properties": {}}));
            let desc = t
                .get("description")
                .and_then(Value::as_str)
                .or_else(|| fnobj.and_then(|f| f.get("description")).and_then(Value::as_str))
                .unwrap_or("")
                .to_string();
            out.push(json!({
                "type": "function",
                "name": name,
                "description": desc,
                "strict": false,
                "parameters": params
            }));
        } else if ty == "custom" && !name.is_empty() {
            let desc = t.get("description").and_then(Value::as_str).unwrap_or("").to_string();
            let format = t.get("format").filter(|v| v.is_object()).cloned().unwrap_or_else(|| json!({"type": "text"}));
            out.push(json!({
                "type": "custom",
                "name": name,
                "description": desc,
                "format": format
            }));
        }
    }
    out
}

fn chat_content_parts(c: &Value) -> Vec<Value> {
    let mut out = Vec::new();
    match c {
        Value::String(s) => {
            if !s.is_empty() {
                out.push(json!({"type": "input_text", "text": s}));
            }
        }
        Value::Array(parts) => {
            for p in parts {
                match p {
                    Value::String(s) => {
                        if !s.is_empty() {
                            out.push(json!({"type": "input_text", "text": s}));
                        }
                    }
                    Value::Object(_) => {
                        let ty = p.get("type").and_then(Value::as_str).unwrap_or("text");
                        if matches!(ty, "text" | "input_text" | "output_text") {
                            out.push(json!({"type": "input_text", "text": p.get("text").and_then(Value::as_str).unwrap_or("")}));
                        } else if matches!(ty, "image_url" | "input_image" | "image") {
                            let u = if let Some(iu) = p.get("image_url") {
                                match iu {
                                    Value::String(s) => s.clone(),
                                    Value::Object(_) => iu.get("url").and_then(Value::as_str).unwrap_or("").to_string(),
                                    _ => String::new(),
                                }
                            } else if let Some(s) = p.get("source").and_then(|s| s.get("url")).and_then(Value::as_str) {
                                s.to_string()
                            } else {
                                p.get("url").and_then(Value::as_str).unwrap_or("").to_string()
                            };
                            if !u.is_empty() {
                                out.push(json!({"type": "input_image", "image_url": u}));
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
        Value::Object(_) => {
            if let Some(t) = c.get("text").and_then(Value::as_str) {
                out.push(json!({"type": "input_text", "text": t}));
            }
        }
        _ => {}
    }
    out
}

fn tool_args_string(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) => "{}".to_string(),
        Some(Value::String(s)) => s.clone(),
        Some(other) => other.to_string(),
    }
}

fn build_responses_input(body: &Value, settings: &Value) -> (String, Vec<Value>) {
    let mut sys: Vec<String> = Vec::new();
    let mut input: Vec<Value> = Vec::new();
    if let Some(msgs) = body.get("messages").and_then(Value::as_array) {
        for m in msgs {
            if !m.is_object() {
                continue;
            }
            let role = m.get("role").and_then(Value::as_str).unwrap_or("user");
            let content = m.get("content").cloned().unwrap_or(Value::Null);
            if role == "system" || role == "developer" {
                let t = chat_content_text(&content);
                if !t.is_empty() {
                    sys.push(t);
                }
            } else if role == "user" {
                let parts = chat_content_parts(&content);
                if !parts.is_empty() {
                    input.push(json!({"type": "message", "role": "user", "content": parts}));
                }
            } else if role == "assistant" {
                let t = chat_content_text(&content);
                if !t.is_empty() {
                    input.push(json!({"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": t}]}));
                }
                if let Some(tcs) = m.get("tool_calls").and_then(Value::as_array) {
                    for tc in tcs {
                        let fnobj = tc.get("function");
                        let name = fnobj
                            .and_then(|f| f.get("name"))
                            .and_then(Value::as_str)
                            .or_else(|| tc.get("name").and_then(Value::as_str))
                            .unwrap_or("");
                        if name.is_empty() {
                            continue;
                        }
                        let call_id = tc
                            .get("id")
                            .or_else(|| tc.get("call_id"))
                            .and_then(Value::as_str)
                            .map(String::from)
                            .unwrap_or_else(|| format!("call_{}", input.len()));
                        let args = fnobj
                            .and_then(|f| f.get("arguments"))
                            .or_else(|| tc.get("arguments"))
                            .map(|v| tool_args_string(Some(v)))
                            .unwrap_or_else(|| "{}".to_string());
                        input.push(json!({"type": "function_call", "call_id": call_id, "name": name, "arguments": args}));
                    }
                }
            } else if role == "tool" || role == "function" {
                let cid = m
                    .get("tool_call_id")
                    .or_else(|| m.get("call_id"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                if cid.is_empty() {
                    continue;
                }
                input.push(json!({"type": "function_call_output", "call_id": cid, "output": chat_content_text(&content)}));
            }
        }
    }
    let sys_text = sys.join("\n\n").trim().to_string();
    let instructions = if !sys_text.is_empty() {
        sys_text
    } else {
        let s = settings["system"].as_str().unwrap_or("").trim().to_string();
        if !s.is_empty() { s } else { "You are a helpful assistant.".to_string() }
    };
    (instructions, input)
}

fn extract_output(obj: &Value) -> String {
    let mut out: Vec<String> = Vec::new();
    if let Some(arr) = obj.get("output").and_then(Value::as_array) {
        for item in arr {
            if item.get("type").and_then(Value::as_str) != Some("message") {
                continue;
            }
            if let Some(content) = item.get("content").and_then(Value::as_array) {
                for c in content {
                    let ty = c.get("type").and_then(Value::as_str).unwrap_or("");
                    if ty == "output_text" || ty == "text" {
                        if let Some(t) = c.get("text").and_then(Value::as_str) {
                            out.push(t.to_string());
                        }
                    }
                }
            }
        }
    }
    out.join("\n")
}

// ---------------------------------------------------------------- upstream

async fn open_upstream(state: &AppState, auth: &Auth, payload: &Value, sid: &str) -> Result<reqwest::Response, String> {
    let url = format!("{}/responses", CODEX_BASE);
    let body = payload.to_string();
    let mut last_err = String::new();
    for attempt in 0..3 {
        let mut rb = state
            .client
            .post(&url)
            .header("Authorization", format!("Bearer {}", auth.access_token))
            .header("originator", "codex_cli_rs")
            .header("accept", "text/event-stream")
            .header("content-type", "application/json")
            .header("session-id", sid)
            .header("thread-id", sid)
            .header("session_id", sid)
            .header("x-client-request-id", sid)
            .header("x-codex-window-id", format!("{}:0", sid))
            .body(body.clone());
        if !auth.account_id.is_empty() {
            rb = rb.header("chatgpt-account-id", &auth.account_id);
        }
        match rb.send().await {
            Ok(resp) => {
                let st = resp.status();
                if st.is_server_error() && attempt < 2 {
                    last_err = format!("upstream HTTP {}", st.as_u16());
                    tokio::time::sleep(Duration::from_millis(600)).await;
                    continue;
                }
                return Ok(resp);
            }
            Err(e) => {
                last_err = format!("上游连接失败：{e}");
                tokio::time::sleep(Duration::from_millis(600)).await;
            }
        }
    }
    Err(last_err)
}

// ---------------------------------------------------------------- chat completions conversion

struct Call {
    id: String,
    name: String,
    arguments: String,
}

struct ChatConv {
    text: String,
    reasoning: String,
    calls: Vec<Call>,
    call_by_item: HashMap<String, usize>,
    call_by_output: HashMap<u64, usize>,
    finish: Option<String>,
    usage: Value,
    failure: Option<String>,
}

fn chat_chunk(id: &str, created: i64, model: &str, delta: Value, finish_reason: Value) -> String {
    format!(
        "data: {}\n\n",
        json!({
            "id": id, "object": "chat.completion.chunk", "created": created, "model": model,
            "choices": [{"index": 0, "delta": delta, "finish_reason": finish_reason}]
        })
    )
}

impl ChatConv {
    fn new() -> Self {
        ChatConv {
            text: String::new(),
            reasoning: String::new(),
            calls: Vec::new(),
            call_by_item: HashMap::new(),
            call_by_output: HashMap::new(),
            finish: None,
            usage: json!({"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}),
            failure: None,
        }
    }

    fn handle(&mut self, evt: &Value, id: &str, created: i64, model: &str, out: &mut Vec<String>) {
        let ty = evt.get("type").and_then(Value::as_str).unwrap_or("");
        match ty {
            "response.output_item.added" => {
                let it = evt.get("item").cloned().unwrap_or(Value::Null);
                if it.get("type").and_then(Value::as_str) == Some("function_call") {
                    let idx = self.calls.len();
                    let call_id = it
                        .get("call_id")
                        .and_then(Value::as_str)
                        .filter(|s| !s.is_empty())
                        .or_else(|| it.get("id").and_then(Value::as_str))
                        .map(String::from)
                        .unwrap_or_else(|| format!("call_{}", idx));
                    let name = it.get("name").and_then(Value::as_str).unwrap_or("").to_string();
                    self.calls.push(Call { id: call_id.clone(), name: name.clone(), arguments: String::new() });
                    if let Some(s) = it.get("id").and_then(Value::as_str) {
                        self.call_by_item.insert(s.to_string(), idx);
                    }
                    if let Some(s) = it.get("call_id").and_then(Value::as_str) {
                        self.call_by_item.insert(s.to_string(), idx);
                    }
                    if let Some(oi) = evt.get("output_index").and_then(Value::as_u64) {
                        self.call_by_output.insert(oi, idx);
                    }
                    out.push(chat_chunk(
                        id,
                        created,
                        model,
                        json!({"tool_calls": [{"index": idx, "id": call_id, "type": "function", "function": {"name": name, "arguments": ""}}]}),
                        Value::Null,
                    ));
                }
            }
            "response.output_text.delta" => {
                if let Some(d) = evt.get("delta").and_then(Value::as_str) {
                    self.text.push_str(d);
                    if !d.is_empty() {
                        out.push(chat_chunk(id, created, model, json!({"content": d}), Value::Null));
                    }
                }
            }
            "response.reasoning_summary_text.delta" | "response.reasoning_text.delta" | "response.reasoning.delta" => {
                if let Some(d) = evt.get("delta").and_then(Value::as_str) {
                    self.reasoning.push_str(d);
                    if !d.is_empty() {
                        out.push(chat_chunk(id, created, model, json!({"reasoning_content": d}), Value::Null));
                    }
                }
            }
            "response.function_call_arguments.delta" => {
                let mut idx = evt.get("item_id").and_then(Value::as_str).and_then(|s| self.call_by_item.get(s).copied());
                if idx.is_none() {
                    idx = evt.get("output_index").and_then(Value::as_u64).and_then(|o| self.call_by_output.get(&o).copied());
                }
                if let Some(i) = idx {
                    let d = evt.get("delta").and_then(Value::as_str).unwrap_or("");
                    if i < self.calls.len() {
                        self.calls[i].arguments.push_str(d);
                    }
                    if !d.is_empty() {
                        out.push(chat_chunk(id, created, model, json!({"tool_calls": [{"index": i, "function": {"arguments": d}}]}), Value::Null));
                    }
                }
            }
            "response.output_item.done" => {
                let it = evt.get("item").cloned().unwrap_or(Value::Null);
                let itty = it.get("type").and_then(Value::as_str).unwrap_or("");
                if itty == "function_call" {
                    let mut idx = it
                        .get("id")
                        .and_then(Value::as_str)
                        .and_then(|s| self.call_by_item.get(s).copied())
                        .or_else(|| it.get("call_id").and_then(Value::as_str).and_then(|s| self.call_by_item.get(s).copied()))
                        .or_else(|| evt.get("output_index").and_then(Value::as_u64).and_then(|o| self.call_by_output.get(&o).copied()));
                    if idx.is_none() {
                        let i = self.calls.len();
                        let call_id = it
                            .get("call_id")
                            .and_then(Value::as_str)
                            .filter(|s| !s.is_empty())
                            .or_else(|| it.get("id").and_then(Value::as_str))
                            .map(String::from)
                            .unwrap_or_else(|| format!("call_{}", i));
                        let name = it.get("name").and_then(Value::as_str).unwrap_or("").to_string();
                        self.calls.push(Call { id: call_id, name, arguments: String::new() });
                        if let Some(s) = it.get("id").and_then(Value::as_str) {
                            self.call_by_item.insert(s.to_string(), i);
                        }
                        if let Some(s) = it.get("call_id").and_then(Value::as_str) {
                            self.call_by_item.insert(s.to_string(), i);
                        }
                        idx = Some(i);
                    }
                    if let Some(i) = idx {
                        let full = it.get("arguments").and_then(Value::as_str).unwrap_or("").to_string();
                        let cur = self.calls[i].arguments.clone();
                        let mut suffix: Option<String> = None;
                        if full.len() > cur.len() && full.starts_with(&cur) {
                            suffix = Some(full[cur.len()..].to_string());
                            self.calls[i].arguments = full;
                        } else if cur.is_empty() && !full.is_empty() {
                            self.calls[i].arguments = full.clone();
                            suffix = Some(full);
                        }
                        if let Some(sfx) = suffix {
                            if !sfx.is_empty() {
                                out.push(chat_chunk(id, created, model, json!({"tool_calls": [{"index": i, "function": {"arguments": sfx}}]}), Value::Null));
                            }
                        }
                    }
                } else if itty == "message" && self.text.is_empty() {
                    let piece = extract_output(&json!({"output": [it]}));
                    if !piece.is_empty() {
                        self.text = piece.clone();
                        out.push(chat_chunk(id, created, model, json!({"content": piece}), Value::Null));
                    }
                }
            }
            "response.completed" | "response.incomplete" => {
                let r = evt.get("response").cloned().unwrap_or(Value::Null);
                if let Some(u) = r.get("usage") {
                    let prompt = u.get("input_tokens").and_then(Value::as_i64).unwrap_or(0);
                    let completion = u.get("output_tokens").and_then(Value::as_i64).unwrap_or(0);
                    let total = u.get("total_tokens").and_then(Value::as_i64).unwrap_or(prompt + completion);
                    let cached = u
                        .get("input_tokens_details")
                        .and_then(|d| d.get("cached_tokens"))
                        .and_then(Value::as_i64)
                        .or_else(|| u.get("prompt_tokens_details").and_then(|d| d.get("cached_tokens")).and_then(Value::as_i64))
                        .or_else(|| u.get("cached_tokens").and_then(Value::as_i64));
                    let mut usage = json!({"prompt_tokens": prompt, "completion_tokens": completion, "total_tokens": total});
                    if let Some(c) = cached {
                        if c > 0 {
                            usage["prompt_tokens_details"] = json!({"cached_tokens": c});
                        }
                    }
                    self.usage = usage;
                }
                if self.text.is_empty() && self.calls.is_empty() {
                    let full = extract_output(&r);
                    if !full.is_empty() {
                        self.text = full.clone();
                        out.push(chat_chunk(id, created, model, json!({"content": full}), Value::Null));
                    }
                }
                self.finish = Some(
                    if !self.calls.is_empty() {
                        "tool_calls".to_string()
                    } else if ty == "response.incomplete" {
                        "length".to_string()
                    } else {
                        "stop".to_string()
                    },
                );
            }
            "response.failed" => {
                let e = evt.get("response").and_then(|r| r.get("error")).cloned().unwrap_or(Value::Null);
                let msg = e
                    .get("message")
                    .and_then(Value::as_str)
                    .or_else(|| e.get("code").and_then(Value::as_str))
                    .unwrap_or("response.failed");
                self.failure = Some(msg.to_string());
            }
            "error" => {
                let msg = evt
                    .get("message")
                    .and_then(Value::as_str)
                    .or_else(|| evt.get("error").and_then(|e| e.get("message")).and_then(Value::as_str))
                    .unwrap_or("stream error");
                self.failure = Some(msg.to_string());
            }
            _ => {}
        }
    }

    fn finish_reason(&self) -> String {
        match &self.finish {
            Some(f) if !f.is_empty() => f.clone(),
            _ => if self.calls.is_empty() { "stop".to_string() } else { "tool_calls".to_string() },
        }
    }

    fn finish_chunk(&self, id: &str, created: i64, model: &str) -> String {
        format!(
            "data: {}\n\n",
            json!({
                "id": id, "object": "chat.completion.chunk", "created": created, "model": model,
                "choices": [{"index": 0, "delta": {}, "finish_reason": self.finish_reason()}],
                "usage": self.usage
            })
        )
    }

    fn json_body(&self, id: &str, created: i64, model: &str) -> Value {
        let mut msg = serde_json::Map::new();
        msg.insert("role".to_string(), json!("assistant"));
        msg.insert(
            "content".to_string(),
            if self.text.is_empty() { Value::Null } else { json!(self.text) },
        );
        if !self.reasoning.is_empty() {
            msg.insert("reasoning_content".to_string(), json!(self.reasoning));
        }
        if !self.calls.is_empty() {
            let tcs: Vec<Value> = self
                .calls
                .iter()
                .map(|c| {
                    json!({
                        "id": c.id,
                        "type": "function",
                        "function": {
                            "name": c.name,
                            "arguments": if c.arguments.is_empty() { "{}".to_string() } else { c.arguments.clone() }
                        }
                    })
                })
                .collect();
            msg.insert("tool_calls".to_string(), Value::Array(tcs));
        }
        json!({
            "id": id, "object": "chat.completion", "created": created, "model": model,
            "choices": [{"index": 0, "message": Value::Object(msg), "finish_reason": self.finish_reason()}],
            "usage": self.usage
        })
    }
}

fn feed_conv_from_text(conv: &mut ChatConv, text: &str, id: &str, created: i64, model: &str, mut out: Option<&mut Vec<String>>) {
    for line in text.lines() {
        let l = line.trim();
        if let Some(rest) = l.strip_prefix("data:") {
            let d = rest.trim();
            if d.is_empty() || d == "[DONE]" {
                continue;
            }
            if let Ok(evt) = serde_json::from_str::<Value>(d) {
                match out {
                    Some(ref mut v) => conv.handle(&evt, id, created, model, v),
                    None => {
                        let mut sink = Vec::new();
                        conv.handle(&evt, id, created, model, &mut sink);
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------- logs

fn record_log(state: &AppState, mut entry: Value, start: Instant, status: u16, upstream: Option<u16>, err: Option<&str>) {
    entry["status"] = json!(status);
    entry["ms"] = json!(start.elapsed().as_millis() as u64);
    if let Some(u) = upstream {
        entry["upstream"] = json!(u);
    }
    if let Some(e) = err {
        entry["err"] = json!(truncate_chars(e, 300));
    }
    if let Ok(mut g) = state.log.lock() {
        if g.len() >= 25 {
            g.pop_front();
        }
        g.push_back(entry);
    }
}

// ---------------------------------------------------------------- fallback models

fn fallback_models() -> Vec<Value> {
    let eff_full = json!(["low", "medium", "high", "xhigh", "max", "ultra"]);
    let eff_max = json!(["low", "medium", "high", "xhigh", "max"]);
    let eff_all = json!(["low", "medium", "high", "xhigh", "max", "ultra", "persistent"]);
    vec![
        json!({"id": "gpt-6.3-astra", "label": "GPT-6.3-Astra", "efforts": eff_all, "hidden": false}),
        json!({"id": "gpt-6.2-astra", "label": "GPT-6.2-Astra", "efforts": eff_full, "hidden": false}),
        json!({"id": "gpt-6.2-sol", "label": "GPT-6.2-Sol", "efforts": eff_full, "hidden": false}),
        json!({"id": "gpt-6.1-terra", "label": "GPT-6.1 Terra", "efforts": eff_full, "hidden": false}),
        json!({"id": "gpt-6.1-sol", "label": "GPT-6.1-Sol", "efforts": eff_full, "hidden": false}),
        json!({"id": "gpt-6-astra", "label": "GPT-6-Astra", "efforts": eff_full, "hidden": false}),
        json!({"id": "gpt-6-sol", "label": "GPT-6-Sol", "efforts": eff_full, "hidden": false}),
        json!({"id": "gpt-6-luna", "label": "GPT-6-Luna", "efforts": eff_max, "hidden": false}),
        json!({"id": "gpt-5.6-luna", "label": "GPT-5.6-Luna", "efforts": eff_max, "hidden": false}),
        json!({"id": "gpt-5.6-sol", "label": "GPT-5.6-Sol", "efforts": eff_full, "hidden": true}),
        json!({"id": "gpt-5.6-terra", "label": "GPT-5.6-Terra", "efforts": eff_full, "hidden": true}),
        json!({"id": "gpt-reserve", "label": "GPT-Reserve", "efforts": eff_max, "hidden": true}),
        json!({"id": "codex-auto-review", "label": "Codex Auto Review", "efforts": eff_max, "hidden": true}),
    ]
}

async fn fetch_models_upstream(state: &AppState) -> Vec<Value> {
    let fallback = fallback_models();
    let auth = match ensure_auth(state).await {
        Ok(a) => a,
        Err(_) => return fallback,
    };
    let url = format!("{}/models?client_version={}", CODEX_BASE, CLIENT_VERSION);
    let mut rb = state
        .client
        .get(&url)
        .header("Authorization", format!("Bearer {}", auth.access_token))
        .header("originator", "codex_cli_rs")
        .header("accept", "application/json");
    if !auth.account_id.is_empty() {
        rb = rb.header("chatgpt-account-id", &auth.account_id);
    }
    let resp = match rb.timeout(Duration::from_secs(15)).send().await {
        Ok(r) => r,
        Err(_) => return fallback,
    };
    if !resp.status().is_success() {
        return fallback;
    }
    let text = resp.text().await.unwrap_or_default();
    let j: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    let arr = j
        .get("models")
        .and_then(Value::as_array)
        .or_else(|| j.get("data").and_then(Value::as_array))
        .cloned()
        .unwrap_or_default();
    let mut mapped: Vec<(i64, Value)> = Vec::new();
    for (idx, m) in arr.iter().enumerate() {
        let id = m
            .get("slug")
            .or_else(|| m.get("id"))
            .or_else(|| m.get("model"))
            .or_else(|| m.get("name"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        if id.is_empty() {
            continue;
        }
        let label = m
            .get("display_name")
            .or_else(|| m.get("displayName"))
            .and_then(Value::as_str)
            .unwrap_or(&id)
            .to_string();
        let levels = m
            .get("supported_reasoning_levels")
            .or_else(|| m.get("supported_reasoning_efforts"))
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let mut efforts: Vec<String> = Vec::new();
        for l in levels {
            match l {
                Value::String(s) => efforts.push(s),
                Value::Object(_) => {
                    if let Some(e) = l.get("effort").or_else(|| l.get("level")).and_then(Value::as_str) {
                        efforts.push(e.to_string());
                    }
                }
                _ => {}
            }
        }
        if efforts.is_empty() {
            efforts = EFFORTS.iter().map(|s| s.to_string()).collect();
        }
        let hidden = match m.get("visibility") {
            Some(v) if !v.is_null() => v.as_str().map(|s| s != "list").unwrap_or(true),
            _ => m.get("hidden").and_then(Value::as_bool).unwrap_or(false),
        };
        let priority = m.get("priority").and_then(Value::as_i64).unwrap_or(1000 + idx as i64);
        mapped.push((priority, json!({"id": id, "label": label, "efforts": efforts, "hidden": hidden})));
    }
    if mapped.is_empty() {
        return fallback;
    }
    mapped.sort_by_key(|(p, _)| *p);
    mapped.into_iter().map(|(_, v)| v).collect()
}

async fn fetch_models(state: &AppState) -> Vec<Value> {
    if let Ok(g) = state.models_cache.lock() {
        if let Some((at, list)) = g.as_ref() {
            if at.elapsed() < Duration::from_secs(300) {
                return list.clone();
            }
        }
    }
    let list = fetch_models_upstream(state).await;
    if let Ok(mut g) = state.models_cache.lock() {
        *g = Some((Instant::now(), list.clone()));
    }
    list
}

// ---------------------------------------------------------------- handlers

fn first_nonempty<'a>(vals: Vec<Option<&'a str>>) -> &'a str {
    vals.into_iter().flatten().find(|s| !s.is_empty()).unwrap_or("")
}

async fn handle_chat(state: Arc<AppState>, headers: HeaderMap, body_bytes: Bytes, mut entry: Value, start: Instant) -> Response {
    let body: Value = serde_json::from_slice(&body_bytes).unwrap_or(Value::Null);
    if !body.is_object() {
        record_log(&state, entry, start, 400, None, Some("invalid JSON body"));
        return json_response(400, json!({"error": {"message": "invalid JSON body", "type": "invalid_request_error"}}));
    }
    let store = load_store(&state.store_path);
    let settings = get_settings(&store);
    let model = body
        .get("model")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| settings["model"].as_str().unwrap_or(DEFAULT_MODEL).to_string());
    let raw_effort = first_nonempty(vec![
        body.get("reasoning_effort").and_then(Value::as_str),
        body.get("reasoningEffort").and_then(Value::as_str),
        body.get("reasoning").and_then(|r| r.get("effort")).and_then(Value::as_str),
        settings.get("effort").and_then(Value::as_str),
    ]);
    let effort = resolve_effort(raw_effort, &model);
    let (instructions, input) = build_responses_input(&body, &settings);
    let sid = resolve_session_id(&headers, &body, &model);
    let tools = sanitize_tools(body.get("tools"));
    let mut payload = json!({
        "model": model, "instructions": instructions, "input": input,
        "store": false, "stream": true, "include": ["reasoning.encrypted_content"], "prompt_cache_key": sid
    });
    if !tools.is_empty() {
        payload["tools"] = Value::Array(tools);
    }
    if let Some(e) = &effort {
        payload["reasoning"] = json!({"effort": e, "summary": "auto"});
    }
    let max_out = body
        .get("max_completion_tokens")
        .and_then(Value::as_i64)
        .or_else(|| body.get("max_tokens").and_then(Value::as_i64))
        .unwrap_or(0);
    if max_out > 0 {
        payload["max_output_tokens"] = json!(max_out);
    }
    let stream = body.get("stream").and_then(Value::as_bool).unwrap_or(false);
    let created = now_secs();
    let sid_nodash = sid.replace('-', "");
    let id = format!("chatcmpl-{}", truncate_chars(&sid_nodash, 24));
    entry["model"] = json!(model);
    entry["stream"] = json!(stream);
    entry["sid"] = json!(truncate_chars(&sid, 8));
    if let Some(msgs) = body.get("messages").and_then(Value::as_array) {
        entry["msgCount"] = json!(msgs.len());
    }
    entry["bodyBytes"] = json!(body_bytes.len());

    if stream {
        let (tx, rx) = mpsc::channel::<Result<Bytes, std::io::Error>>(256);
        let st = state.clone();
        let entry2 = entry.clone();
        tokio::spawn(async move {
            let mut upstream_status: Option<u16> = None;
            let mut failure: Option<String> = None;
            let mut conv = ChatConv::new();
            let _ = tx
                .send(Ok(Bytes::from(chat_chunk(&id, created, &model, json!({"role": "assistant"}), Value::Null))))
                .await;
            match ensure_auth(&st).await {
                Err(e) => failure = Some(e),
                Ok(auth) => match open_upstream(&st, &auth, &payload, &sid).await {
                    Err(e) => failure = Some(e),
                    Ok(up) => {
                        let status = up.status();
                        upstream_status = Some(status.as_u16());
                        if !status.is_success() {
                            let txt = up.text().await.unwrap_or_default();
                            failure = Some(upstream_error_message(&txt, status.as_u16()));
                        } else {
                            let mut stream = Box::pin(up.bytes_stream());
                            let mut buf = String::new();
                            let mut hb = tokio::time::interval(HEARTBEAT);
                            hb.tick().await;
                            loop {
                                tokio::select! {
                                    _ = hb.tick() => {
                                        let _ = tx.send(Ok(Bytes::from(chat_chunk(&id, created, &model, json!({}), Value::Null)))).await;
                                    }
                                    chunk = stream.next() => {
                                        match chunk {
                                            None => break,
                                            Some(Err(e)) => { failure = Some(format!("upstream stream error: {e}")); break; }
                                            Some(Ok(bytes)) => {
                                                buf.push_str(&String::from_utf8_lossy(&bytes));
                                                let mut out: Vec<String> = Vec::new();
                                                while let Some(pos) = buf.find('\n') {
                                                    let line: String = buf.drain(..=pos).collect();
                                                    let line_t = line.trim();
                                                    if let Some(rest) = line_t.strip_prefix("data:") {
                                                        let d = rest.trim();
                                                        if !d.is_empty() && d != "[DONE]" {
                                                            if let Ok(evt) = serde_json::from_str::<Value>(d) {
                                                                conv.handle(&evt, &id, created, &model, &mut out);
                                                            }
                                                        }
                                                    }
                                                }
                                                for s in out {
                                                    let _ = tx.send(Ok(Bytes::from(s))).await;
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                },
            }
            let mut err: Option<String> = None;
            match failure {
                Some(msg) => {
                    err = Some(msg.clone());
                    let _ = tx
                        .send(Ok(Bytes::from(format!("data: {}\n\n", json!({"error": {"message": msg, "type": "upstream_error"}})))))
                        .await;
                    let _ = tx.send(Ok(Bytes::from("data: [DONE]\n\n"))).await;
                }
                None => {
                    let _ = tx.send(Ok(Bytes::from(conv.finish_chunk(&id, created, &model)))).await;
                    let _ = tx.send(Ok(Bytes::from("data: [DONE]\n\n"))).await;
                }
            }
            drop(tx);
            record_log(&st, entry2, start, 200, upstream_status, err.as_deref());
        });
        return sse_response(rx);
    }

    // non-stream
    let auth = match ensure_auth(&state).await {
        Ok(a) => a,
        Err(e) => {
            record_log(&state, entry, start, 502, None, Some(&e));
            return json_response(502, json!({"error": {"message": e, "type": "upstream_error"}}));
        }
    };
    let up = match open_upstream(&state, &auth, &payload, &sid).await {
        Ok(u) => u,
        Err(e) => {
            record_log(&state, entry, start, 502, None, Some(&e));
            return json_response(502, json!({"error": {"message": e, "type": "upstream_error"}}));
        }
    };
    let status = up.status().as_u16();
    if !up.status().is_success() {
        let txt = up.text().await.unwrap_or_default();
        let msg = upstream_error_message(&txt, status);
        record_log(&state, entry, start, status, Some(status), Some(&msg));
        return json_response(status, json!({"error": {"message": msg, "type": "upstream_error"}}));
    }
    let text = up.text().await.unwrap_or_default();
    let mut conv = ChatConv::new();
    feed_conv_from_text(&mut conv, &text, &id, created, &model, None);
    if let Some(msg) = conv.failure.clone() {
        record_log(&state, entry, start, 502, Some(status), Some(&msg));
        return json_response(502, json!({"error": {"message": msg, "type": "upstream_error"}}));
    }
    let j = conv.json_body(&id, created, &model);
    record_log(&state, entry, start, 200, Some(status), None);
    json_response(200, j)
}

async fn handle_responses(state: Arc<AppState>, headers: HeaderMap, body_bytes: Bytes, mut entry: Value, start: Instant) -> Response {
    let body: Value = serde_json::from_slice(&body_bytes).unwrap_or(Value::Null);
    if !body.is_object() {
        record_log(&state, entry, start, 400, None, Some("invalid JSON body"));
        return json_response(400, json!({"error": {"message": "invalid JSON body", "type": "invalid_request_error"}}));
    }
    let store = load_store(&state.store_path);
    let settings = get_settings(&store);
    let model = body
        .get("model")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| settings["model"].as_str().unwrap_or(DEFAULT_MODEL).to_string());
    let raw_effort = first_nonempty(vec![
        body.get("reasoning").and_then(|r| r.get("effort")).and_then(Value::as_str),
        body.get("reasoning_effort").and_then(Value::as_str),
        body.get("reasoningEffort").and_then(Value::as_str),
        settings.get("effort").and_then(Value::as_str),
    ]);
    let effort = resolve_effort(raw_effort, &model);
    let instr_body = body.get("instructions").and_then(Value::as_str).map(|s| s.trim()).filter(|s| !s.is_empty()).map(String::from);
    let instructions = match instr_body {
        Some(s) => s,
        None => {
            let s = settings["system"].as_str().unwrap_or("").trim().to_string();
            if s.is_empty() { "You are a helpful assistant.".to_string() } else { s }
        }
    };
    let tools = sanitize_tools(body.get("tools"));
    let stream = body.get("stream").and_then(Value::as_bool).unwrap_or(false);
    let mut input: Vec<Value> = body.get("input").and_then(Value::as_array).cloned().unwrap_or_default();
    if input.is_empty() {
        if let Some(s) = body.get("input").and_then(Value::as_str) {
            if !s.is_empty() {
                input = vec![json!({"type": "message", "role": "user", "content": [{"type": "input_text", "text": s}]})];
            }
        }
    }
    let sid = resolve_session_id(&headers, &body, &model);
    let mut payload = json!({
        "model": model, "instructions": instructions, "input": input,
        "store": false, "stream": true, "include": ["reasoning.encrypted_content"], "prompt_cache_key": sid
    });
    if !tools.is_empty() {
        payload["tools"] = Value::Array(tools);
    }
    if let Some(e) = &effort {
        payload["reasoning"] = json!({"effort": e, "summary": "auto"});
    }
    let max_out = body
        .get("max_output_tokens")
        .and_then(Value::as_i64)
        .or_else(|| body.get("max_tokens").and_then(Value::as_i64))
        .unwrap_or(0);
    if max_out > 0 {
        payload["max_output_tokens"] = json!(max_out);
    }
    entry["model"] = json!(model);
    entry["stream"] = json!(stream);
    entry["sid"] = json!(truncate_chars(&sid, 8));
    entry["bodyBytes"] = json!(body_bytes.len());

    if stream {
        let (tx, rx) = mpsc::channel::<Result<Bytes, std::io::Error>>(256);
        let st = state.clone();
        let entry2 = entry.clone();
        tokio::spawn(async move {
            let mut upstream_status: Option<u16> = None;
            let mut err: Option<String> = None;
            let mut hb = tokio::time::interval(HEARTBEAT);
            hb.tick().await;
            match ensure_auth(&st).await {
                Err(msg) => {
                    let _ = tx.send(Ok(Bytes::from(sse_error_event(&msg)))).await;
                    err = Some(msg);
                }
                Ok(auth) => match open_upstream(&st, &auth, &payload, &sid).await {
                    Err(msg) => {
                        let _ = tx.send(Ok(Bytes::from(sse_error_event(&msg)))).await;
                        err = Some(msg);
                    }
                    Ok(up) => {
                        let status = up.status();
                        upstream_status = Some(status.as_u16());
                        if !status.is_success() {
                            let txt = up.text().await.unwrap_or_default();
                            let msg = upstream_error_message(&txt, status.as_u16());
                            let _ = tx.send(Ok(Bytes::from(sse_error_event(&msg)))).await;
                            err = Some(msg);
                        } else {
                            let mut stream = Box::pin(up.bytes_stream());
                            loop {
                                tokio::select! {
                                    _ = hb.tick() => {
                                        let _ = tx.send(Ok(Bytes::from_static(b": keep-alive\n\n"))).await;
                                    }
                                    item = stream.next() => {
                                        match item {
                                            None => break,
                                            Some(Ok(b)) => {
                                                if tx.send(Ok(b)).await.is_err() { break; }
                                            }
                                            Some(Err(e)) => {
                                                let msg = format!("upstream stream error: {e}");
                                                let _ = tx.send(Ok(Bytes::from(sse_error_event(&msg)))).await;
                                                err = Some(msg);
                                                break;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                },
            }
            drop(tx);
            record_log(&st, entry2, start, 200, upstream_status, err.as_deref());
        });
        return sse_response(rx);
    }

    // non-stream
    let auth = match ensure_auth(&state).await {
        Ok(a) => a,
        Err(e) => {
            record_log(&state, entry, start, 502, None, Some(&e));
            return json_response(502, json!({"error": {"message": e, "type": "upstream_error"}}));
        }
    };
    let up = match open_upstream(&state, &auth, &payload, &sid).await {
        Ok(u) => u,
        Err(e) => {
            record_log(&state, entry, start, 502, None, Some(&e));
            return json_response(502, json!({"error": {"message": e, "type": "upstream_error"}}));
        }
    };
    let status = up.status().as_u16();
    if !up.status().is_success() {
        let txt = up.text().await.unwrap_or_default();
        let msg = upstream_error_message(&txt, status);
        record_log(&state, entry, start, status, Some(status), Some(&msg));
        return json_response(status, json!({"error": {"message": msg, "type": "upstream_error"}}));
    }
    let ctype = up
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();
    let text = up.text().await.unwrap_or_default();
    if ctype.contains("application/json") {
        match serde_json::from_str::<Value>(&text) {
            Ok(mut j) => {
                j["model"] = json!(model);
                record_log(&state, entry, start, 200, Some(status), None);
                return json_response(200, j);
            }
            Err(_) => {
                let msg = "无法解析 ChatGPT 返回的 JSON".to_string();
                record_log(&state, entry, start, 502, Some(status), Some(&msg));
                return json_response(502, json!({"error": {"message": msg, "type": "upstream_error"}}));
            }
        }
    }
    let mut completed: Option<Value> = None;
    let mut items: Vec<Value> = Vec::new();
    let mut delta_text = String::new();
    let mut failure: Option<String> = None;
    for line in text.lines() {
        let l = line.trim();
        if let Some(rest) = l.strip_prefix("data:") {
            let d = rest.trim();
            if d.is_empty() || d == "[DONE]" {
                continue;
            }
            let evt: Value = match serde_json::from_str(d) {
                Ok(v) => v,
                Err(_) => continue,
            };
            let ty = evt.get("type").and_then(Value::as_str).unwrap_or("");
            if ty == "response.output_item.done" {
                if let Some(it) = evt.get("item") {
                    items.push(it.clone());
                }
            } else if ty == "response.output_text.delta" {
                if let Some(d) = evt.get("delta").and_then(Value::as_str) {
                    delta_text.push_str(d);
                }
            } else if ty == "response.completed" || ty == "response.incomplete" {
                completed = evt.get("response").cloned();
            } else if ty == "response.failed" {
                let e = evt.get("response").and_then(|r| r.get("error")).cloned().unwrap_or(Value::Null);
                let msg = e
                    .get("message")
                    .and_then(Value::as_str)
                    .or_else(|| e.get("code").and_then(Value::as_str))
                    .unwrap_or("response.failed");
                failure = Some(msg.to_string());
            } else if ty == "error" {
                let msg = evt
                    .get("message")
                    .and_then(Value::as_str)
                    .or_else(|| evt.get("error").and_then(|e| e.get("message")).and_then(Value::as_str))
                    .unwrap_or("stream error");
                failure = Some(msg.to_string());
            }
        }
    }
    if let Some(msg) = failure {
        record_log(&state, entry, start, 502, Some(status), Some(&msg));
        return json_response(502, json!({"error": {"message": msg, "type": "upstream_error"}}));
    }
    let sid_nodash = sid.replace('-', "");
    let mut final_obj = match completed {
        Some(c) if c.is_object() => c,
        _ => json!({
            "id": format!("resp_{}", sid_nodash),
            "object": "response",
            "created_at": now_secs(),
            "status": "completed",
            "output": items,
            "usage": {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0}
        }),
    };
    let out_ok = final_obj.get("output").and_then(Value::as_array).map(|a| !a.is_empty()).unwrap_or(false);
    if !out_ok {
        if !items.is_empty() {
            final_obj["output"] = Value::Array(items);
        } else {
            final_obj["output"] = json!([{
                "id": format!("msg_{}", sid_nodash),
                "type": "message",
                "role": "assistant",
                "status": "completed",
                "content": [{"type": "output_text", "text": delta_text, "annotations": []}]
            }]);
        }
    }
    final_obj["model"] = json!(model);
    if !final_obj.get("object").map(|v| v.is_string()).unwrap_or(false) {
        final_obj["object"] = json!("response");
    }
    if !final_obj.get("status").map(|v| v.is_string()).unwrap_or(false) {
        final_obj["status"] = json!("completed");
    }
    record_log(&state, entry, start, 200, Some(status), None);
    json_response(200, final_obj)
}

async fn handle(State(state): State<Arc<AppState>>, req: Request<Body>) -> Response {
    let start = Instant::now();
    let method = req.method().clone();
    let path = req.uri().path().to_string();
    let raw_url = req.uri().to_string();
    let headers = req.headers().clone();
    let body_bytes = axum::body::to_bytes(req.into_body(), usize::MAX).await.unwrap_or_default();
    let entry = json!({"t": iso_now(), "method": method.as_str(), "path": path, "rawUrl": raw_url});
    let lower = path.to_lowercase();
    if method == Method::GET && path == "/__gptplan/version" {
        let log: Vec<Value> = state.log.lock().map(|g| g.iter().cloned().collect()).unwrap_or_default();
        return json_response(200, json!({"version": NATIVE_VERSION, "log": log}));
    }
    if method == Method::GET && (lower == "/v1/models" || lower == "/models") {
        let ms = fetch_models(&state).await;
        let data: Vec<Value> = ms
            .iter()
            .map(|m| json!({"id": m.get("id").cloned().unwrap_or(Value::Null), "object": "model", "owned_by": "openai", "created": 0}))
            .collect();
        record_log(&state, entry, start, 200, None, None);
        return json_response(200, json!({"object": "list", "data": data}));
    }
    if method == Method::POST && lower.ends_with("/chat/completions") {
        return handle_chat(state, headers, body_bytes, entry, start).await;
    }
    if method == Method::POST && lower.ends_with("/responses") {
        return handle_responses(state, headers, body_bytes, entry, start).await;
    }
    let msg = format!("not found: {} {}", method, path);
    record_log(&state, entry, start, 404, None, None);
    json_response(404, json!({"error": {"message": msg, "type": "invalid_request_error"}}))
}

fn main() {
    // 由插件拉起时（GPT_PLAN_TIED_TO_PARENT=1）：父进程退出（stdin 管道关闭）就自动退出，避免残留进程
    if std::env::var("GPT_PLAN_TIED_TO_PARENT").ok().as_deref() == Some("1") {
        std::thread::spawn(|| {
            use std::io::Read;
            let mut buf = [0u8; 64];
            loop {
                match std::io::stdin().read(&mut buf) {
                    Ok(0) => std::process::exit(0),
                    Ok(_) => {}
                    Err(_) => std::process::exit(0),
                }
            }
        });
    }
    let port: u16 = std::env::var("GPT_PLAN_PORT")
        .ok()
        .and_then(|s| s.trim().parse::<u16>().ok())
        .filter(|p| *p > 0)
        .unwrap_or(18765);
    let store_path = std::env::var("GPT_PLAN_STORE")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(default_store_path);
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(30))
        .read_timeout(Duration::from_secs(300))
        .pool_max_idle_per_host(8)
        .build()
        .expect("build http client");
    let state = Arc::new(AppState {
        store_path,
        client,
        log: Mutex::new(VecDeque::new()),
        models_cache: Mutex::new(None),
        refresh_block_until: Mutex::new(None),
    });
    let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().expect("tokio runtime");
    rt.block_on(async move {
        let app = Router::new().fallback(handle).with_state(state);
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await.expect("bind 127.0.0.1");
        let _ = axum::serve(listener, app).await;
    });
}

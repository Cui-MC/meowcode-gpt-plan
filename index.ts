// @meowcode name: GPT 套餐接入
// @meowcode description: 用 ChatGPT 套餐（OAuth 登录，无需 API Key）把 GPT 接入 MeowCode：动态获取套餐内全部模型，在输入框「模型」区域提供 GPT 模型选择器，并内置 gpt_ask 工具、/gpt 命令与「GPT 套餐」配置页。
export default (api: any) => {
  const CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
  const AUTH_BASE = "https://auth.openai.com";
  const CODEX_BASE = "https://chatgpt.com/backend-api/codex";
  const CLIENT_VERSION = "1.0.0";
  const CALLBACK_PATH = "/auth/callback";
  const CALLBACK_PORTS = [1455, 1456, 1457, 1458, 1459, 1460];
  const LOGIN_TTL_MS = 10 * 60 * 1000;
  const EFFORTS = ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"];
  const FALLBACK_MODELS = [
    { id: "gpt-6.3-astra", label: "GPT-6.3-Astra", efforts: ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"] },
    { id: "gpt-6.2-astra", label: "GPT-6.2-Astra", efforts: ["low", "medium", "high", "xhigh", "max", "ultra"] },
    { id: "gpt-6.2-sol", label: "GPT-6.2-Sol", efforts: ["low", "medium", "high", "xhigh", "max", "ultra"] },
    { id: "gpt-6.1-terra", label: "GPT-6.1 Terra", efforts: ["low", "medium", "high", "xhigh", "max", "ultra"] },
    { id: "gpt-6.1-sol", label: "GPT-6.1-Sol", efforts: ["low", "medium", "high", "xhigh", "max", "ultra"] },
    { id: "gpt-6-astra", label: "GPT-6-Astra", efforts: ["low", "medium", "high", "xhigh", "max", "ultra"] },
    { id: "gpt-6-sol", label: "GPT-6-Sol", efforts: ["low", "medium", "high", "xhigh", "max", "ultra"] },
    { id: "gpt-6-luna", label: "GPT-6-Luna", efforts: ["low", "medium", "high", "xhigh", "max"] },
    { id: "gpt-5.6-luna", label: "GPT-5.6-Luna", efforts: ["low", "medium", "high", "xhigh", "max"] },
    { id: "gpt-5.6-sol", label: "GPT-5.6-Sol", efforts: ["low", "medium", "high", "xhigh", "max", "ultra"], hidden: true },
    { id: "gpt-5.6-terra", label: "GPT-5.6-Terra", efforts: ["low", "medium", "high", "xhigh", "max", "ultra"], hidden: true },
    { id: "gpt-reserve", label: "GPT-Reserve", efforts: ["low", "medium", "high", "xhigh", "max"], hidden: true },
    { id: "codex-auto-review", label: "Codex Auto Review", efforts: ["low", "medium", "high", "xhigh", "max"], hidden: true },
  ];
  const DEFAULT_SETTINGS = {
    model: "gpt-6.3-astra",
    effort: "medium",
    system: "You are a helpful assistant. Answer in the same language as the user unless asked otherwise.",
  };

  // ---------------------------------------------------------------- helpers

  function errMsg(e: any) {
    if (!e) return "未知错误";
    if (typeof e === "string") return e;
    return String(e.message || (e.error && e.error.message) || e);
  }

  async function loadNode(name: string) {
    try {
      const p: any = typeof process !== "undefined" ? process : null;
      if (p && typeof p.getBuiltinModule === "function") {
        const m = p.getBuiltinModule(name);
        if (m) return m;
      }
    } catch {}
    try {
      // @ts-ignore
      if (typeof require === "function") return require(name);
    } catch {}
    // @ts-ignore
    return await import(/* @vite-ignore */ name);
  }

  function b64url(input: any) {
    const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
    return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function randomId() {
    try {
      const c: any = (typeof process !== "undefined" && process.getBuiltinModule && process.getBuiltinModule("node:crypto")) || null;
      if (c && typeof c.randomUUID === "function") return c.randomUUID();
    } catch {}
    return "gpt-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
  }

  function decodeJwt(token: string) {
    try {
      const parts = String(token || "").split(".");
      if (parts.length < 2) return {};
      let s = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      while (s.length % 4) s += "=";
      const json = Buffer.from(s, "base64").toString("utf8");
      return JSON.parse(json);
    } catch {
      return {};
    }
  }

  async function httpText(url: string, opts?: any): Promise<{ status: number; text: string }> {
    const o = opts || {};
    const method = o.method || "GET";
    const headers = o.headers || {};
    const body = o.body;
    const timeoutMs = o.timeoutMs || 60000;
    if (typeof fetch === "function") {
      const ctl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => { try { ctl.abort(); } catch {} }, timeoutMs) : null;
      try {
        const res = await fetch(url, { method, headers, body, signal: ctl ? ctl.signal : undefined });
        const text = await res.text();
        return { status: res.status, text };
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    const u = new URL(url);
    const mod: any = await loadNode(u.protocol === "https:" ? "node:https" : "node:http");
    return await new Promise((resolve, reject) => {
      const req = mod.request(u, { method, headers }, (res: any) => {
        const chunks: any[] = [];
        res.on("data", (c: any) => chunks.push(typeof c === "string" ? Buffer.from(c) : c));
        res.on("end", () => resolve({ status: res.statusCode || 0, text: Buffer.concat(chunks).toString("utf8") }));
      });
      req.on("error", (e: any) => reject(e));
      req.setTimeout(timeoutMs, () => { try { req.destroy(new Error("请求超时")); } catch {} });
      if (body) req.write(body);
      req.end();
    });
  }

  // ---------------------------------------------------------------- storage

  async function storageGet(key: string) {
    try {
      const v = await api.storage.get(key);
      return v === undefined ? null : v;
    } catch {
      return null;
    }
  }
  async function storageSet(key: string, value: any) {
    await api.storage.set(key, value);
  }

  async function getSettings() {
    const raw = await storageGet("settings");
    const out: any = { ...DEFAULT_SETTINGS, ...(raw && typeof raw === "object" ? raw : {}) };
    if (!EFFORTS.includes(out.effort)) out.effort = DEFAULT_SETTINGS.effort;
    if (!out.model) out.model = DEFAULT_SETTINGS.model;
    return out;
  }

  function normalizeEffort(v: any) {
    const s = String(v || "").toLowerCase();
    return EFFORTS.includes(s) ? s : DEFAULT_SETTINGS.effort;
  }

  // ---------------------------------------------------------------- auth

  function extractAccountId(tokens: any, idToken?: string) {
    if (tokens && tokens.account_id) return String(tokens.account_id);
    const claims: any = decodeJwt(idToken || (tokens && tokens.id_token) || "");
    const authClaims: any = claims["https://api.openai.com/auth"] || {};
    return String(authClaims.chatgpt_account_id || claims.chatgpt_account_id || "");
  }

  async function buildAuth(tokens: any, source: string, codexPath?: string) {
    const t = tokens || {};
    const id = String(t.id_token || "");
    const access = String(t.access_token || "");
    const idClaims: any = decodeJwt(id || access);
    const authClaims: any = idClaims["https://api.openai.com/auth"] || {};
    return {
      access_token: access,
      refresh_token: String(t.refresh_token || ""),
      id_token: id,
      account_id: extractAccountId(t, id),
      email: String(idClaims.email || authClaims.email || ""),
      plan: String(authClaims.chatgpt_plan_type || idClaims.chatgpt_plan_type || ""),
      source,
      codexPath: codexPath || "",
      updatedAt: Date.now(),
    };
  }

  function isExpired(auth: any, skewSec: number) {
    if (!auth || !auth.access_token) return true;
    const claims: any = decodeJwt(auth.access_token);
    const exp = Number(claims.exp || 0);
    if (!exp) return false;
    return Date.now() / 1000 > exp - (skewSec || 0);
  }

  async function readCodexAuth() {
    try {
      const fs: any = await loadNode("node:fs");
      const path: any = await loadNode("node:path");
      const os: any = await loadNode("node:os");
      let home = "";
      try { home = os.homedir(); } catch {}
      if (!home && typeof process !== "undefined") home = process.env.USERPROFILE || process.env.HOME || "";
      if (!home) return null;
      const env: any = typeof process !== "undefined" ? process.env : {};
      const codexHome = env.CODEX_HOME || path.join(home, ".codex");
      const codexPath = path.join(codexHome, "auth.json");
      if (!fs.existsSync(codexPath)) return null;
      const raw = JSON.parse(fs.readFileSync(codexPath, "utf8"));
      const t = raw && raw.tokens ? raw.tokens : null;
      if (!t || (!t.access_token && !t.refresh_token)) return null;
      return { codexPath, raw, tokens: t };
    } catch {
      return null;
    }
  }

  async function writeCodexTokens(codexPath: string, patch: any) {
    try {
      const fs: any = await loadNode("node:fs");
      let base: any = {};
      try { base = JSON.parse(fs.readFileSync(codexPath, "utf8")) || {}; } catch { base = {}; }
      const tokens: any = { ...(base.tokens || {}) };
      for (const k of Object.keys(patch || {})) {
        if (patch[k] !== undefined && patch[k] !== null && patch[k] !== "") tokens[k] = patch[k];
      }
      const next = { ...base, tokens, last_refresh: new Date().toISOString() };
      fs.writeFileSync(codexPath, JSON.stringify(next, null, 2), "utf8");
    } catch {}
  }

  async function refreshAuth(auth: any) {
    if (!auth || !auth.refresh_token) throw new Error("没有可用的刷新令牌，请重新登录");
    const res = await httpText(AUTH_BASE + "/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        client_id: CLIENT_ID,
        grant_type: "refresh_token",
        refresh_token: auth.refresh_token,
        scope: "openid profile email",
      }),
      timeoutMs: 30000,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error("刷新登录令牌失败 (" + res.status + ")：" + String(res.text || "").slice(0, 300));
    }
    let j: any = {};
    try { j = JSON.parse(res.text); } catch {}
    if (!j.access_token) throw new Error("刷新登录令牌的响应缺少 access_token");
    const merged = {
      access_token: j.access_token,
      refresh_token: j.refresh_token || auth.refresh_token,
      id_token: j.id_token || auth.id_token || "",
      account_id: auth.account_id || "",
    };
    const next: any = await buildAuth(merged, auth.source || "plugin", auth.codexPath);
    next.email = next.email || auth.email || "";
    next.plan = next.plan || auth.plan || "";
    await storageSet("auth", next);
    if (next.source === "codex" && next.codexPath) {
      // keep Codex CLI's auth.json in sync so both share the rotated refresh token
      const patch: any = { access_token: next.access_token, refresh_token: next.refresh_token };
      if (next.id_token) patch.id_token = next.id_token;
      if (next.account_id) patch.account_id = next.account_id;
      await writeCodexTokens(next.codexPath, patch);
    }
    return next;
  }

  async function ensureAuth(opts?: { forceRefresh?: boolean }) {
    let auth: any = await storageGet("auth");
    if (!auth || (!auth.access_token && !auth.refresh_token)) {
      const c = await readCodexAuth();
      if (c) {
        auth = await buildAuth(c.tokens, "codex", c.codexPath);
        await storageSet("auth", auth);
      }
    }
    if (!auth || (!auth.access_token && !auth.refresh_token)) {
      const e: any = new Error("尚未登录 ChatGPT 套餐。请打开左侧「GPT 套餐」页面，点击「用 ChatGPT 账号登录」（或在终端运行 codex login 后点击「从 Codex CLI 导入」）。");
      e.code = "NO_AUTH";
      throw e;
    }
    const expiring = !auth.access_token || isExpired(auth, 120);
    if (expiring || (opts && opts.forceRefresh)) {
      if (auth.refresh_token) {
        try {
          auth = await refreshAuth(auth);
        } catch (e) {
          // Codex CLI may have refreshed the token in the meantime
          if (auth.source === "codex") {
            const c = await readCodexAuth();
            if (c && c.tokens && c.tokens.access_token && c.tokens.access_token !== auth.access_token && !isExpired(c.tokens, 120)) {
              auth = await buildAuth(c.tokens, "codex", c.codexPath);
              await storageSet("auth", auth);
              return auth;
            }
          }
          if (opts && opts.forceRefresh) throw e;
          if (!auth.access_token) {
            throw new Error("登录已过期，请在「GPT 套餐」页面重新登录。（" + errMsg(e) + "）");
          }
        }
      } else if (!auth.access_token) {
        throw new Error("登录已过期，请在「GPT 套餐」页面重新登录。");
      }
    }
    return auth;
  }

  // ---------------------------------------------------------------- models

  let modelsCache: any = { at: 0, list: null };

  function authHeaders(auth: any, sessionId?: string, sse?: boolean) {
    const h: Record<string, string> = {
      Authorization: "Bearer " + (auth.access_token || ""),
      originator: "codex_cli_rs",
      accept: sse ? "text/event-stream" : "application/json",
      "content-type": "application/json",
    };
    if (auth.account_id) h["chatgpt-account-id"] = String(auth.account_id);
    // 对齐参考实现（dsh-codex-gpt）：稳定会话亲和，不用每请求随机 UUID
    if (sessionId) {
      h["session-id"] = sessionId;
      h["thread-id"] = sessionId;
    }
    return h;
  }

  async function fetchModels() {
    let list: any[] = FALLBACK_MODELS;
    try {
      const auth: any = await ensureAuth();
      const res = await httpText(CODEX_BASE + "/models?client_version=" + encodeURIComponent(CLIENT_VERSION), {
        headers: authHeaders(auth, undefined, false),
        timeoutMs: 15000,
      });
      if (res.status >= 200 && res.status < 300) {
        const j = JSON.parse(res.text);
        const arr = Array.isArray(j.models) ? j.models : Array.isArray(j.data) ? j.data : [];
        const mapped = arr
          .map((m: any, idx: number) => {
            const id = String(m.slug || m.id || m.model || m.name || "");
            const label = String(m.display_name || m.displayName || id);
            const levels = m.supported_reasoning_levels || m.supported_reasoning_efforts || [];
            const efforts = levels.map((l: any) => (typeof l === "string" ? l : l && (l.effort || l.level))).filter(Boolean);
            const hidden = m.visibility !== undefined && m.visibility !== null ? String(m.visibility) !== "list" : m.hidden === true;
            const priority = typeof m.priority === "number" ? m.priority : 1000 + idx;
            return { id, label, efforts: efforts.length ? efforts : EFFORTS, hidden, priority };
          })
          .filter((m: any) => m.id)
          .sort((a: any, b: any) => a.priority - b.priority)
          .map((m: any) => ({ id: m.id, label: m.label, efforts: m.efforts, hidden: m.hidden }));
        if (mapped.length) list = mapped;
      }
    } catch {}
    return list;
  }

  async function getModelsCached(force?: boolean) {
    if (!force && modelsCache.list && Date.now() - modelsCache.at < 5 * 60 * 1000) return modelsCache.list;
    const list = await fetchModels();
    modelsCache = { at: Date.now(), list };
    return list;
  }

  // ---------------------------------------------------------------- chat

  function extractOutput(obj: any) {
    let out = "";
    const arr = obj && obj.output;
    if (Array.isArray(arr)) {
      for (const item of arr) {
        if (!item || item.type !== "message") continue;
        const content = Array.isArray(item.content) ? item.content : [];
        for (const c of content) {
          if (c && (c.type === "output_text" || c.type === "text") && typeof c.text === "string") {
            out += (out ? "\n" : "") + c.text;
          }
        }
      }
    }
    return out;
  }

  function parseResponse(text: string) {
    const raw = String(text || "");
    let delta = "";
    let itemText = "";
    let completedText = "";
    let usage: any = null;
    let failure = "";
    let sawEvent = false;
    for (const line of raw.split(/\r?\n/)) {
      const t = line.trim();
      if (!t.startsWith("data:")) continue;
      const data = t.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      let evt: any;
      try { evt = JSON.parse(data); } catch { continue; }
      sawEvent = true;
      const type = String(evt.type || "");
      if (type === "response.output_text.delta") {
        delta += String(evt.delta || "");
      } else if (type === "response.output_item.done") {
        const it = evt.item;
        if (it && it.type === "message") {
          let piece = "";
          for (const c of Array.isArray(it.content) ? it.content : []) {
            if (c && typeof c.text === "string" && (c.type === "output_text" || c.type === "text")) piece += c.text;
          }
          if (piece) itemText += (itemText ? "\n" : "") + piece;
        }
      } else if (type === "response.completed") {
        const r = evt.response || {};
        usage = r.usage || usage;
        const full = extractOutput(r);
        if (full) completedText = full;
      } else if (type === "response.incomplete") {
        const r = evt.response || {};
        const full = extractOutput(r);
        if (full) completedText = full;
        if (!full && !delta) failure = "响应未完成：" + ((r.incomplete_details && r.incomplete_details.reason) || "incomplete");
      } else if (type === "response.failed") {
        const err: any = (evt.response && evt.response.error) || {};
        failure = err.message || err.code || "response.failed";
      } else if (type === "error") {
        failure = evt.message || (evt.error && evt.error.message) || "stream error";
      }
    }
    if (failure) throw new Error(failure);
    if (sawEvent) {
      const out = completedText || itemText || delta;
      if (!out) throw new Error("ChatGPT 返回了空内容");
      return { text: out, usage };
    }
    let parsed: any = null;
    try { parsed = JSON.parse(raw); } catch {}
    if (parsed) {
      const out = extractOutput(parsed) || parsed.output_text || parsed.text || "";
      if (out) return { text: String(out), usage: parsed.usage || null };
      const d = parsed.detail;
      const msg = (d && typeof d === "object" ? d.message : d) || (parsed.error && parsed.error.message) || parsed.message || "";
      if (msg) throw new Error(String(msg));
    }
    throw new Error("无法解析 ChatGPT 响应：" + raw.slice(0, 300));
  }

  async function requestCodex(auth: any, payload: any, sessionId: string) {
    if (!auth.account_id) throw new Error("缺少 ChatGPT 账号 ID（account_id），请重新登录");
    const res = await httpText(CODEX_BASE + "/responses", {
      method: "POST",
      headers: authHeaders(auth, sessionId, true),
      body: JSON.stringify({ ...payload, prompt_cache_key: payload.prompt_cache_key || sessionId }),
      timeoutMs: 240000,
    });
    if (res.status < 200 || res.status >= 300) {
      let detail = res.text || "";
      try {
        const j = JSON.parse(res.text);
        const d = j.detail;
        detail = (d && typeof d === "object" ? d.message : d) || (j.error && j.error.message) || j.message || detail;
      } catch {}
      const e: any = new Error("ChatGPT 接口返回 " + res.status + "：" + String(detail || "").slice(0, 500));
      e.status = res.status;
      throw e;
    }
    return parseResponse(res.text);
  }

  function toInput(history: any, prompt: string) {
    const input: any[] = [];
    if (Array.isArray(history)) {
      for (const h of history) {
        if (!h) continue;
        const role = h.role === "assistant" ? "assistant" : "user";
        const text = String(h.text !== undefined ? h.text : h.content !== undefined ? h.content : "");
        if (!text) continue;
        input.push({ type: "message", role, content: [{ type: role === "assistant" ? "output_text" : "input_text", text }] });
      }
    }
    input.push({ type: "message", role: "user", content: [{ type: "input_text", text: prompt }] });
    return input;
  }

  async function chat(args: any) {
    const a = args && typeof args === "object" ? args : {};
    const prompt = String(a.prompt === undefined || a.prompt === null ? "" : a.prompt).trim();
    if (!prompt) throw new Error("prompt 不能为空");
    const settings = await getSettings();
    const model = String(a.model || settings.model || DEFAULT_SETTINGS.model).trim();
    let effort = normalizeEffort(a.effort || a.reasoning_effort || settings.effort);
    const instructions = String(a.system !== undefined && a.system !== null ? a.system : settings.system || "").trim() || "You are a helpful assistant.";
    const sessionId = randomId();
    let auth: any = await ensureAuth();
    try {
      const list: any[] = await getModelsCached();
      const info = list.find((m: any) => m.id === model);
      if (info && Array.isArray(info.efforts) && info.efforts.length && info.efforts.indexOf(effort) < 0) {
        effort = info.efforts.indexOf("medium") >= 0 ? "medium" : info.efforts[0];
      }
    } catch {}
    const payload: any = {
      model,
      instructions,
      input: toInput(a.history, prompt),
      reasoning: { effort, summary: "auto" },
      store: false,
      stream: true,
      include: ["reasoning.encrypted_content"],
      prompt_cache_key: sessionId,
    };
    try {
      const r = await requestCodex(auth, payload, sessionId);
      return { ok: true, text: r.text, usage: r.usage || null, model, effort };
    } catch (e: any) {
      if (e && (e.status === 401 || e.status === 403)) {
        const fresh: any = await ensureAuth({ forceRefresh: true });
        const r = await requestCodex(fresh, payload, sessionId);
        return { ok: true, text: r.text, usage: r.usage || null, model, effort };
      }
      throw e;
    }
  }

  // ---------------------------------------------------------------- OAuth login

  let pendingLogin: any = null;

  function escapeHtml(s: string) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function sendHtml(res: any, title: string, body: string) {
    const html =
      "<!doctype html><html><head><meta charset='utf-8'><title>" + escapeHtml(title) + "</title>" +
      "<style>body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#111;color:#eee;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}" +
      ".box{max-width:460px;padding:26px 30px;border:1px solid #333;border-radius:14px;background:#1a1a1a;line-height:1.7}" +
      "h1{font-size:18px;margin:0 0 8px}p{margin:0;color:#aaa;font-size:14px;word-break:break-word}</style></head>" +
      "<body><div class='box'><h1>" + escapeHtml(title) + "</h1><p>" + escapeHtml(body) + "</p></div></body></html>";
    try {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(html);
    } catch {}
  }

  function closeLoginServer() {
    const login = pendingLogin;
    pendingLogin = null;
    if (login && login.server) {
      try { login.server.close(); } catch {}
      try { if (typeof login.server.closeAllConnections === "function") login.server.closeAllConnections(); } catch {}
    }
  }

  async function exchangeAndStore(login: any, code: string) {
    const res = await httpText(AUTH_BASE + "/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        client_id: CLIENT_ID,
        grant_type: "authorization_code",
        code,
        redirect_uri: login.redirectUri,
        code_verifier: login.verifier,
      }),
      timeoutMs: 30000,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error("换取登录令牌失败 (" + res.status + ")：" + String(res.text || "").slice(0, 300));
    }
    let j: any = {};
    try { j = JSON.parse(res.text); } catch {}
    if (!j.access_token) throw new Error("换取登录令牌的响应缺少 access_token");
    const auth: any = await buildAuth(j, "plugin");
    await storageSet("auth", auth);
    modelsCache = { at: 0, list: null };
    return auth;
  }

  async function startLogin() {
    closeLoginServer();
    const http: any = await loadNode("node:http");
    const crypto: any = await loadNode("node:crypto");
    const verifier = b64url(crypto.randomBytes(48));
    const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());
    const state = crypto.randomBytes(16).toString("hex");
    let port = 0;
    let server: any = null;
    let lastErr: any = null;
    for (const p of CALLBACK_PORTS) {
      try {
        server = await new Promise((resolve, reject) => {
          const s = http.createServer();
          s.once("error", (err: any) => reject(err));
          s.listen(p, "127.0.0.1", () => resolve(s));
        });
        port = p;
        break;
      } catch (e) {
        lastErr = e;
        server = null;
      }
    }
    if (!server) throw new Error("无法启动本地登录回调服务（端口 1455-1460 被占用）：" + errMsg(lastErr));
    const login: any = {
      verifier,
      state,
      port,
      redirectUri: "http://localhost:" + port + CALLBACK_PATH,
      createdAt: Date.now(),
      result: null,
      exchanging: false,
      server,
    };
    pendingLogin = login;
    server.on("request", async (req: any, res: any) => {
      try {
        const u = new URL(req.url || "/", "http://localhost:" + port);
        if (u.pathname !== CALLBACK_PATH) {
          res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
          res.end("Not found");
          return;
        }
        if (login.result && login.result.ok) {
          sendHtml(res, "登录已完成", "可以关闭此页面并回到 MeowCode。");
          return;
        }
        const err = u.searchParams.get("error") || "";
        const errDesc = u.searchParams.get("error_description") || "";
        const code = u.searchParams.get("code") || "";
        const st = u.searchParams.get("state") || "";
        if (err) {
          login.result = { ok: false, error: errDesc || err };
          sendHtml(res, "登录失败", errDesc || err);
          return;
        }
        if (!code) {
          login.result = { ok: false, error: "回调缺少授权码" };
          sendHtml(res, "登录失败", "回调中缺少授权码，请回到 MeowCode 重试。");
          return;
        }
        if (st && st !== login.state) {
          login.result = { ok: false, error: "state 不匹配，请回到 MeowCode 重新发起登录" };
          sendHtml(res, "登录失败", "登录状态校验失败，请回到 MeowCode 重新发起登录。");
          return;
        }
        if (login.exchanging) {
          sendHtml(res, "正在处理", "请稍候…");
          return;
        }
        login.exchanging = true;
        try {
          await exchangeAndStore(login, code);
          login.result = { ok: true };
          sendHtml(res, "登录成功", "已连接 ChatGPT 套餐，可以关闭此页面并回到 MeowCode。");
        } catch (e) {
          login.result = { ok: false, error: errMsg(e) };
          sendHtml(res, "登录失败", errMsg(e));
        } finally {
          login.exchanging = false;
        }
      } catch {
        try { res.writeHead(500); res.end("error"); } catch {}
      }
    });
    const query = new URLSearchParams({
      response_type: "code",
      client_id: CLIENT_ID,
      redirect_uri: login.redirectUri,
      scope: "openid profile email offline_access",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
      id_token_add_organizations: "true",
      codex_cli_simplified_flow: "true",
    })
      .toString()
      .replace(/\+/g, "%20");
    return { ok: true, url: AUTH_BASE + "/oauth/authorize?" + query, redirectUri: login.redirectUri, port };
  }

  function pollLogin() {
    const login = pendingLogin;
    if (!login) return { state: "idle" };
    if (login.result) {
      const r = login.result;
      closeLoginServer();
      return r.ok ? { state: "done" } : { state: "error", message: r.error || "登录失败" };
    }
    if (Date.now() - login.createdAt > LOGIN_TTL_MS) {
      closeLoginServer();
      return { state: "error", message: "登录超时，请重新点击登录" };
    }
    return { state: "pending" };
  }

  function parseCallback(input: string) {
    const s = String(input || "").trim();
    if (!s) return { code: "", state: "" };
    let code = "";
    let state = "";
    const qi = s.indexOf("?");
    const qs = qi >= 0 ? s.slice(qi + 1).split("#")[0] : s.indexOf("=") >= 0 ? s.split("#")[0] : "";
    if (qs) {
      for (const pair of qs.split("&")) {
        const eq = pair.indexOf("=");
        const k = decodeURIComponent(eq >= 0 ? pair.slice(0, eq) : pair);
        const v = decodeURIComponent((eq >= 0 ? pair.slice(eq + 1) : "").replace(/\+/g, " "));
        if (k === "code") code = v;
        if (k === "state") state = v;
      }
    }
    if (!code && s.indexOf("=") < 0) code = s;
    return { code, state };
  }

  async function manualLogin(callback: string) {
    const login = pendingLogin;
    if (!login) {
      return { ok: false, error: "请先点击「用 ChatGPT 账号登录」发起登录，再把浏览器地址栏里的回调地址粘贴到这里。" };
    }
    if (login.result && login.result.ok) return { ok: true };
    const parsed = parseCallback(callback);
    if (!parsed.code) return { ok: false, error: "没能从粘贴内容里识别出授权码（code）" };
    if (parsed.state && login.state && parsed.state !== login.state) {
      return { ok: false, error: "state 不匹配，请点击「取消」后重新发起登录" };
    }
    try {
      await exchangeAndStore(login, parsed.code);
      login.result = { ok: true };
      closeLoginServer();
      return { ok: true };
    } catch (e) {
      login.result = { ok: false, error: errMsg(e) };
      return { ok: false, error: errMsg(e) };
    }
  }

  // ---------------------------------------------------------------- status

  async function statusInfo() {
    const settings = await getSettings();
    let auth: any = null;
    let error = "";
    let expired = false;
    try {
      auth = await ensureAuth();
    } catch (e) {
      error = errMsg(e);
      const stored: any = await storageGet("auth");
      if (stored && (stored.access_token || stored.refresh_token)) {
        auth = stored;
        expired = true;
      } else {
        const c = await readCodexAuth();
        if (c) {
          try {
            auth = await buildAuth(c.tokens, "codex", c.codexPath);
            expired = true;
          } catch {}
        }
      }
    }
    const loggedIn = !!auth && !expired && !!auth.access_token;
    const models: any[] = await getModelsCached();
    // migrate stale saved model (e.g. old fallback gpt-5.1-codex no longer in catalog)
    if (models.length && !models.some((m: any) => m.id === settings.model)) {
      settings.model = models[0].id;
      try { await storageSet("settings", settings); } catch {}
    }
    return {
      loggedIn,
      expired,
      source: (auth && auth.source) || "",
      email: (auth && auth.email) || "",
      plan: (auth && auth.plan) || "",
      accountId: (auth && auth.account_id) || "",
      accessExpiresAt: auth && auth.access_token ? Number(decodeJwt(auth.access_token).exp || 0) * 1000 : 0,
      error,
      settings,
      efforts: EFFORTS,
      models,
    };
  }

  // ---------------------------------------------------------------- usage & reset credits (ChatGPT 订阅限额)

  const WHAM_BASE = "https://chatgpt.com/backend-api/wham";
  const PLAN_LABELS: any = { free: "Free", plus: "Plus", pro: "Pro", prolite: "Pro 100", promax: "Pro 200", promax_500: "Pro 500", team: "Team", business: "Business", enterprise: "Enterprise", edu: "Edu", go: "Go" };
  let usageCache: any = { at: 0, value: null };

  async function httpsRequest(url: string, opts: any): Promise<{ status: number; text: string }> {
    const u = new URL(url);
    const mod: any = await loadNode(u.protocol === "https:" ? "node:https" : "node:http");
    const o = opts || {};
    const headers: any = { ...(o.headers || {}) };
    const bodyStr = o.body ? String(o.body) : "";
    if (bodyStr) headers["content-length"] = Buffer.byteLength(bodyStr);
    return await new Promise((resolve, reject) => {
      const r = mod.request(u, { method: o.method || "GET", headers }, (resp: any) => {
        const chunks: any[] = [];
        resp.on("data", (c: any) => chunks.push(typeof c === "string" ? Buffer.from(c) : c));
        resp.on("end", () => resolve({ status: resp.statusCode || 0, text: Buffer.concat(chunks).toString("utf8") }));
        resp.on("error", reject);
      });
      r.on("error", reject);
      r.setTimeout(o.timeoutMs || 30000, () => { try { r.destroy(new Error("请求超时")); } catch {} });
      if (bodyStr) r.write(bodyStr);
      r.end();
    });
  }

  function whamHeaders(auth: any, withJson?: boolean) {
    const h: any = { Authorization: "Bearer " + (auth.access_token || ""), originator: "codex_cli_rs", Accept: "application/json" };
    if (auth.account_id) h["chatgpt-account-id"] = String(auth.account_id);
    if (withJson) h["Content-Type"] = "application/json";
    return h;
  }

  async function whamCall(method: string, urlPath: string, opts?: { auth?: any; body?: any; refreshOn401?: boolean }): Promise<{ json: any; status: number }> {
    const o = opts || {};
    let auth: any = o.auth || await ensureAuth();
    let res = await httpsRequest(WHAM_BASE + urlPath, { method, headers: whamHeaders(auth, !!o.body), body: o.body ? JSON.stringify(o.body) : "" });
    if (res.status === 401 && o.refreshOn401 !== false) {
      auth = await ensureAuth({ forceRefresh: true });
      res = await httpsRequest(WHAM_BASE + urlPath, { method, headers: whamHeaders(auth, !!o.body), body: o.body ? JSON.stringify(o.body) : "" });
    }
    let json: any = null;
    try { json = res.text ? JSON.parse(res.text) : null; } catch {}
    return { json, status: res.status };
  }

  function whamError(res: { json: any; status: number }) {
    const j = res.json || {};
    const msg = (j.error && (j.error.message || j.error.code)) || j.detail || j.message || ("HTTP " + res.status);
    return new Error("ChatGPT 用量接口返回 " + res.status + "：" + String(msg).slice(0, 300));
  }

  function windowLabel(seconds: any, fallback: string) {
    const v = Number(seconds);
    if (!Number.isFinite(v) || v <= 0) return fallback;
    if (Math.abs(v - 18000) <= 300) return "5 小时";
    if (Math.abs(v - 604800) <= 3600) return "每周";
    if (v < 86400) return Math.round(v / 3600) + " 小时";
    return Math.round(v / 86400) + " 天";
  }

  function jwtAuthClaims(token: string): any {
    const p: any = decodeJwt(token || "");
    return (p && p["https://api.openai.com/auth"]) || {};
  }

  function laterDate(a: any, b: any) {
    const ta = Date.parse(String(a || "")), tb = Date.parse(String(b || ""));
    if (!isFinite(ta)) return b || a || "";
    if (!isFinite(tb)) return a || "";
    return tb > ta ? b : a;
  }

  async function buildUsage(refresh?: boolean) {
    if (!refresh && usageCache.value && Date.now() - usageCache.at < 55000) return usageCache.value;
    let value: any;
    try {
      const auth: any = await ensureAuth();
      const res = await whamCall("GET", "/usage", { auth });
      if (res.status < 200 || res.status >= 300 || !res.json) throw whamError(res);
      const j = res.json;
      const rate = j.rate_limit && typeof j.rate_limit === "object" ? j.rate_limit : {};
      const windows: any[] = [];
      const pushWin = (id: string, fallback: string, w: any) => {
        if (!w || typeof w !== "object") return;
        const used = Number(w.used_percent);
        if (!isFinite(used)) return;
        windows.push({
          id,
          label: windowLabel(w.limit_window_seconds, fallback),
          usedPercent: Math.max(0, Math.min(100, Math.round(used))),
          resetAt: Number(w.reset_at) > 0 ? Number(w.reset_at) : 0,
          windowSeconds: isFinite(Number(w.limit_window_seconds)) ? Math.round(Number(w.limit_window_seconds)) : 0,
        });
      };
      pushWin("primary", "5 小时", rate.primary_window);
      pushWin("secondary", "每周", rate.secondary_window);
      const rc = j.rate_limit_reset_credits;
      const resetAvailable = rc && isFinite(Number(rc.available_count)) ? Math.max(0, Math.round(Number(rc.available_count))) : undefined;
      let resetList: any = { availableCount: resetAvailable === undefined ? 0 : resetAvailable, credits: [], error: "" };
      try {
        resetList = await buildResetList(auth);
      } catch (e) {
        resetList.error = errMsg(e);
      }
      const accessClaims = jwtAuthClaims(auth.access_token || "");
      const idClaims = jwtAuthClaims(auth.id_token || "");
      const pick = (k: string) => laterDate(accessClaims[k], idClaims[k]) || String(accessClaims[k] || idClaims[k] || "");
      const plan = String(j.plan_type || accessClaims.chatgpt_plan_type || auth.plan || "");
      value = {
        available: windows.length > 0,
        reason: windows.length ? "" : "no-rate-limit",
        email: String(j.email || auth.email || ""),
        plan,
        planLabel: PLAN_LABELS[plan.toLowerCase()] || plan || "未知",
        limitReached: rate.limit_reached === true,
        windows,
        credits: j.credits && typeof j.credits === "object" ? {
          hasCredits: j.credits.has_credits === true,
          unlimited: j.credits.unlimited === true,
          balance: Number(j.credits.balance),
        } : null,
        resetCredits: resetList.availableCount,
        resetList,
        subscription: {
          activeStart: pick("chatgpt_subscription_active_start"),
          activeUntil: pick("chatgpt_subscription_active_until"),
        },
        fetchedAt: Date.now(),
      };
    } catch (e) {
      value = { available: false, reason: "request-failed", error: errMsg(e), fetchedAt: Date.now() };
    }
    usageCache = { at: Date.now(), value };
    return value;
  }

  async function buildResetList(auth: any): Promise<{ availableCount: number; credits: any[]; error?: string }> {
    const res = await whamCall("GET", "/rate-limit-reset-credits", { auth });
    if (res.status < 200 || res.status >= 300 || !res.json) throw whamError(res);
    const j = res.json;
    const entries = Array.isArray(j.credits) ? j.credits : [];
    const credits = entries
      .filter((e: any) => e && typeof e === "object" && e.status === "available" && e.id)
      .map((e: any) => ({
        id: String(e.id),
        title: (typeof e.title === "string" && e.title.trim()) || (typeof e.description === "string" && e.description.trim()) || "限流重置卡",
        expiresAt: typeof e.expires_at === "string" ? e.expires_at : "",
      }))
      .sort((a: any, b: any) => String(a.expiresAt || "9999").localeCompare(String(b.expiresAt || "9999")));
    const cnt = Number(j.available_count);
    return { availableCount: isFinite(cnt) && cnt >= 0 ? Math.round(cnt) : credits.length, credits };
  }

  api.registerRpc("usage", async (args: any) => {
    try {
      return await buildUsage(!!(args && args.refresh));
    } catch (e) {
      return { available: false, reason: "request-failed", error: errMsg(e) };
    }
  });

  api.registerRpc("reset_consume", async (args: any) => {
    try {
      const a = args && typeof args === "object" ? args : {};
      const creditId = typeof a.creditId === "string" ? a.creditId : "";
      const body: any = { redeem_request_id: randomId() };
      if (creditId) body.credit_id = creditId;
      const res = await whamCall("POST", "/rate-limit-reset-credits/consume", { body });
      if (res.status < 200 || res.status >= 300 || !res.json) throw whamError(res);
      const j = res.json;
      usageCache = { at: 0, value: null };
      return {
        ok: true,
        code: typeof j.code === "string" ? j.code : "unknown",
        windowsReset: isFinite(Number(j.windows_reset)) ? Math.round(Number(j.windows_reset)) : 0,
        creditId: j.credit && typeof j.credit.id === "string" ? j.credit.id : "",
      };
    } catch (e) {
      return { ok: false, error: errMsg(e) };
    }
  });

  // ---------------------------------------------------------------- DeepSeek 余额（侧边栏用量用）

  let deepseekCache: any = { at: 0, key: "", value: null };

  function findDeepseekProvider(): { apiKey: string; origin: string; name: string } | null {
    try {
      const env: any = typeof process !== "undefined" ? process.env : {};
      let arr: any[] = [];
      try { arr = JSON.parse(env.MEOWCODE_PROVIDERS || "[]"); } catch {}
      for (const p of Array.isArray(arr) ? arr : []) {
        if (!p || !p.apiKey) continue;
        const base = String(p.baseUrl || "");
        if (p.templateId === "deepseek" || /deepseek/i.test(base) || /deepseek/i.test(String(p.name || ""))) {
          let origin = "https://api.deepseek.com";
          try { origin = new URL(base).origin; } catch {}
          return { apiKey: String(p.apiKey), origin, name: String(p.name || "DeepSeek") };
        }
      }
      if (env.DEEPSEEK_API_KEY) return { apiKey: String(env.DEEPSEEK_API_KEY), origin: "https://api.deepseek.com", name: "DeepSeek" };
    } catch {}
    return null;
  }

  function isPeakAt(nowMs: number) {
    const d = new Date(nowMs);
    const day = d.getUTCDay();
    if (day === 0 || day === 6) return false;
    const h = d.getUTCHours();
    return (h >= 1 && h < 4) || (h >= 6 && h < 10);
  }

  function peakState(nowMs: number) {
    const isPeak = isPeakAt(nowMs);
    const H = 3600 * 1000;
    let cursor = Math.floor(nowMs / H) * H + H;
    let nextChangeAt = 0;
    for (let i = 0; i < 24 * 10; i++) {
      if (isPeakAt(cursor) !== isPeak) { nextChangeAt = cursor; break; }
      cursor += H;
    }
    return {
      isPeak,
      label: isPeak ? "高峰时段（标准价）" : "空闲时段（半价）",
      nextChangeAt,
      nextLabel: isPeak ? "进入空闲时段（半价）" : "进入高峰时段（标准价）",
    };
  }

  async function buildDeepseekBalance(force?: boolean) {
    const prov = findDeepseekProvider();
    if (!prov) {
      return { available: false, error: "未找到 DeepSeek API Key（请在 MeowCode 设置里配置 DeepSeek 提供商）", peak: peakState(Date.now()) };
    }
    const keySig = prov.origin + "|" + prov.apiKey.slice(-6);
    if (!force && deepseekCache.value && deepseekCache.key === keySig && Date.now() - deepseekCache.at < 30000) return deepseekCache.value;
    let value: any;
    try {
      const res = await httpsRequest(prov.origin.replace(/\/+$/, "") + "/user/balance", {
        method: "GET",
        headers: { Authorization: "Bearer " + prov.apiKey, Accept: "application/json" },
        timeoutMs: 10000,
      });
      if (res.status < 200 || res.status >= 300) {
        let detail = res.text.slice(0, 200);
        try { const j = JSON.parse(res.text); detail = (j.error && j.error.message) || j.message || detail; } catch {}
        throw new Error("余额接口返回 " + res.status + "：" + detail);
      }
      const j = JSON.parse(res.text || "{}");
      const infos = Array.isArray(j.balance_infos) ? j.balance_infos : [];
      const pick = infos.find((i: any) => i && i.currency === "CNY") || infos[0];
      const num = (v: any) => { const n = Number(v); return isFinite(n) ? n : null; };
      value = {
        available: j.is_available !== false,
        currency: pick && typeof pick.currency === "string" ? pick.currency : "CNY",
        total: pick ? num(pick.total_balance) : null,
        granted: pick ? num(pick.granted_balance) : null,
        toppedUp: pick ? num(pick.topped_up_balance) : null,
        peak: peakState(Date.now()),
        fetchedAt: Date.now(),
      };
      if (value.total === null) value.error = "余额接口未返回金额";
    } catch (e) {
      value = { available: false, error: errMsg(e), peak: peakState(Date.now()), fetchedAt: Date.now() };
    }
    deepseekCache = { at: Date.now(), key: keySig, value };
    return value;
  }

  async function buildSidebarUsage(force?: boolean) {
    const [gpt, deepseek] = await Promise.all([
      buildUsage(!!force).catch((e) => ({ available: false, error: errMsg(e) })),
      buildDeepseekBalance(!!force).catch((e) => ({ available: false, error: errMsg(e), peak: peakState(Date.now()) })),
    ]);
    const gs: any = gpt && gpt.available ? {
      available: true,
      planLabel: gpt.planLabel || "",
      email: gpt.email || "",
      limitReached: !!gpt.limitReached,
      windows: gpt.windows || [],
      resetCredits: gpt.resetCredits,
      subscription: gpt.subscription || null,
    } : { available: false, error: (gpt && gpt.error) || "" };
    return { gpt: gs, deepseek, fetchedAt: Date.now() };
  }

  api.registerRpc("deepseek_balance", async (args: any) => {
    try {
      return await buildDeepseekBalance(!!(args && args.refresh));
    } catch (e) {
      return { available: false, error: errMsg(e), peak: peakState(Date.now()) };
    }
  });

  api.registerRpc("sidebar_usage", async (args: any) => {
    try {
      return await buildSidebarUsage(!!(args && args.refresh));
    } catch (e) {
      return { gpt: { available: false, error: errMsg(e) }, deepseek: { available: false, error: errMsg(e), peak: peakState(Date.now()) }, fetchedAt: Date.now() };
    }
  });

  // ---------------------------------------------------------------- RPC

  api.registerRpc("status", async () => {
    try {
      return await statusInfo();
    } catch (e) {
      return { loggedIn: false, expired: false, error: errMsg(e), settings: await getSettings(), efforts: EFFORTS, models: FALLBACK_MODELS };
    }
  });

  api.registerRpc("login_start", async () => {
    try {
      return await startLogin();
    } catch (e) {
      return { ok: false, error: errMsg(e) };
    }
  });

  api.registerRpc("login_poll", async () => {
    try {
      return pollLogin();
    } catch (e) {
      return { state: "error", message: errMsg(e) };
    }
  });

  api.registerRpc("login_manual", async (args: any) => {
    try {
      return await manualLogin(String((args && args.callback) || ""));
    } catch (e) {
      return { ok: false, error: errMsg(e) };
    }
  });

  api.registerRpc("login_cancel", async () => {
    closeLoginServer();
    return { ok: true };
  });

  api.registerRpc("import_codex", async () => {
    try {
      const c = await readCodexAuth();
      if (!c) {
        return { ok: false, error: "未找到 ~/.codex/auth.json。请先安装 Codex CLI 并用 ChatGPT 套餐账号执行 codex login，然后重试。" };
      }
      const auth: any = await buildAuth(c.tokens, "codex", c.codexPath);
      if (!auth.access_token && !auth.refresh_token) return { ok: false, error: "~/.codex/auth.json 中没有可用的登录令牌（可能只配置了 API Key）" };
      await storageSet("auth", auth);
      modelsCache = { at: 0, list: null };
      return { ok: true, email: auth.email, plan: auth.plan };
    } catch (e) {
      return { ok: false, error: errMsg(e) };
    }
  });

  api.registerRpc("logout", async () => {
    closeLoginServer();
    try { await api.storage.delete("auth"); } catch {}
    modelsCache = { at: 0, list: null };
    return { ok: true };
  });

  api.registerRpc("save_settings", async (args: any) => {
    try {
      const cur: any = await getSettings();
      const next: any = { ...cur };
      if (args && typeof args.model === "string" && args.model.trim()) next.model = args.model.trim();
      if (args && typeof args.effort === "string") next.effort = normalizeEffort(args.effort);
      if (args && typeof args.system === "string") next.system = args.system;
      await storageSet("settings", next);
      if (args && args.refresh_models) modelsCache = { at: 0, list: null };
      return { ok: true, settings: next };
    } catch (e) {
      return { ok: false, error: errMsg(e) };
    }
  });

  api.registerRpc("models", async (args: any) => {
    try {
      return { ok: true, models: await getModelsCached(!!(args && args.refresh)) };
    } catch (e) {
      return { ok: false, error: errMsg(e), models: FALLBACK_MODELS };
    }
  });

  api.registerRpc("chat", async (args: any) => {
    try {
      return await chat(args);
    } catch (e: any) {
      return { ok: false, error: errMsg(e), code: (e && e.code) || "" };
    }
  });

  // ---------------------------------------------------------------- native bridge (OpenAI Responses proxy)

  const NATIVE_PORT = Number((typeof process !== "undefined" && process.env && process.env.GPT_PLAN_PORT) || 0) || 18765;
  const NATIVE_VERSION = 12;
  const NATIVE_PREFIX = "magpie/gpt-plan/";
  const NATIVE_BASE = "http://127.0.0.1:" + NATIVE_PORT + "/v1";
  const NATIVE_GLOBAL_KEY = "__meowcode_gpt_plan_proxy__";

  async function magpieFilePath() {
    const path: any = await loadNode("node:path");
    const os: any = await loadNode("node:os");
    const env: any = typeof process !== "undefined" ? process.env : {};
    let appData = env.APPDATA || "";
    if (!appData) {
      try { appData = path.join(os.homedir(), "AppData", "Roaming"); } catch {}
    }
    return path.join(appData, "MeowCode", "agent", "magpie.json");
  }

  function nativeProviders(models: any[]) {
    return (models || []).filter((m: any) => m && m.id).map((m: any) => ({
      id: NATIVE_PREFIX + m.id,
      name: "GPT",
      displayName: m.label || m.id,
      baseUrl: NATIVE_BASE,
      model: m.id,
      protocol: "openai-responses",
      enabled: true,
      contextWindow: 272000,
      maxTokens: 64000,
      inputModalities: ["text", "image"],
    }));
  }

  function isOursProvider(p: any) {
    return !!(p && typeof p.id === "string" && p.id.indexOf(NATIVE_PREFIX) === 0);
  }

  function sendJson(res: any, status: number, obj: any) {
    try {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(obj));
    } catch {}
  }

  function readRequestBody(req: any): Promise<string> {
    return new Promise((resolve) => {
      const chunks: any[] = [];
      req.on("data", (c: any) => chunks.push(typeof c === "string" ? Buffer.from(c) : c));
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", () => resolve(""));
    });
  }

  function sanitizeNativeTools(tools: any) {
    const out: any[] = [];
    if (!Array.isArray(tools)) return out;
    for (const t of tools) {
      if (!t || typeof t !== "object") continue;
      const type = String(t.type || "");
      const fn = t.function && typeof t.function === "object" ? t.function : null;
      if (type === "function" && (t.name || (fn && fn.name))) {
        const name = String(t.name || (fn && fn.name) || "");
        if (!name) continue;
        const params = t.parameters || (fn && fn.parameters) || null;
        out.push({
          type: "function",
          name,
          description: String(t.description || (fn && fn.description) || ""),
          strict: false,
          parameters: params && typeof params === "object" ? params : { type: "object", properties: {} },
        });
      } else if (type === "custom" && t.name) {
        out.push({
          type: "custom",
          name: String(t.name),
          description: String(t.description || ""),
          format: t.format && typeof t.format === "object" ? t.format : { type: "text" },
        });
      }
    }
    return out;
  }

  // ChatGPT 套餐后端实测接受的推理强度：不同模型略有差异（none 只有部分模型接受）
  const EFFORT_NONE_OK = ["gpt-reserve", "gpt-6-sol", "gpt-6-luna", "gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna", "codex-auto-review"];
  function supportedEffortsFor(model: string) {
    const id = String(model || "");
    const list = ["low", "medium", "high", "xhigh", "max"];
    if (EFFORT_NONE_OK.indexOf(id) >= 0) list.unshift("none");
    return list;
  }
  function clampNativeEffort(effort: string, model: string) {
    const list = supportedEffortsFor(model);
    const e = String(effort || "").toLowerCase();
    if (list.indexOf(e) >= 0) return e;
    // 兼容参考实现（dsh-codex-gpt）：MAX → xhigh、Off → 不发送 reasoning；其余未知值落到后端支持的值
    const map: any = { minimal: "low", none: "low", off: "high", disabled: "high", xhigh: "high", max: "xhigh", ultra: "xhigh", persistent: "xhigh" };
    const alt = map[e] || "";
    if (alt && list.indexOf(alt) >= 0) return alt;
    return "medium";
  }
  /** 返回要发送的 reasoning effort；空 / off / none 表示不发送 reasoning（让后端用默认值）。 */
  function resolveNativeEffort(raw: string, model: string): string {
    const e = String(raw || "").toLowerCase().trim();
    if (!e || e === "off" || e === "none" || e === "disabled") return "";
    return clampNativeEffort(e, model);
  }
  /**
   * 稳定会话亲和：按「模型 + 第一条用户消息」派生 UUID 形状的会话 ID。
   * 绝不能包含 system/developer 提示（宿主每轮都会往里面注入 plan、记忆等动态内容），
   * 否则会话 ID 每轮都变，ChatGPT 后端的 prompt cache 永远命中不了，长上下文每轮重算 40 万 token。
   */
  function stableSessionId(body: any, model: string) {
    try {
      const crypto: any = typeof process !== "undefined" && process.getBuiltinModule ? process.getBuiltinModule("node:crypto") : null;
      if (!crypto || typeof crypto.createHash !== "function") return randomId();
      const anchorOfMessages = (msgs: any[]) => {
        for (const m of msgs) {
          if (!m || typeof m !== "object") continue;
          const role = String(m.role || "");
          if (role !== "user") continue;
          return chatContentText(m.content).replace(/\s+/g, " ").trim().slice(0, 600);
        }
        return "";
      };
      const anchorOfInput = (items: any[]) => {
        for (const it of items) {
          if (!it || typeof it !== "object") continue;
          if (String(it.role || "") === "user" && Array.isArray(it.content)) {
            const t = it.content.map((c: any) => (c && typeof c.text === "string" ? c.text : "")).join(" ").replace(/\s+/g, " ").trim();
            if (t) return t.slice(0, 600);
          }
        }
        return "";
      };
      let anchor = "";
      if (Array.isArray(body && body.messages) && body.messages.length) {
        anchor = anchorOfMessages(body.messages);
      } else if (Array.isArray(body && body.input) && body.input.length) {
        anchor = anchorOfMessages(body.input) || anchorOfInput(body.input);
      }
      const seed = String(model || "") + "|" + anchor;
      const h = crypto.createHash("sha1").update(seed).digest("hex");
      return h.slice(0, 8) + "-" + h.slice(8, 12) + "-4" + h.slice(13, 16) + "-a" + h.slice(17, 20) + "-" + h.slice(20, 32);
    } catch {
      return randomId();
    }
  }

  function describeNetErr(e: any) {
    const parts: string[] = [];
    let cur: any = e;
    for (let i = 0; i < 4 && cur; i++) {
      parts.push(String(cur.code || cur.name || "") + ":" + String(cur.message || ""));
      cur = cur.cause;
    }
    return parts.join(" <- ").slice(0, 400);
  }

  // 上游请求改用 node:https：fetch(undici) 的 10 秒连接超时在走本机 TUN 代理的网络里经常触发
  async function openUpstream(auth: any, payload: any, sessionId: string): Promise<{ status: number; stream: any }> {
    const u = new URL(CODEX_BASE + "/responses");
    const mod: any = await loadNode(u.protocol === "https:" ? "node:https" : "node:http");
    const bodyStr = JSON.stringify({ ...payload, prompt_cache_key: payload.prompt_cache_key || sessionId });
    const headers: any = { ...authHeaders(auth, sessionId, true), "content-length": Buffer.byteLength(bodyStr) };
    let lastErr: any = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const up: any = await new Promise((resolve, reject) => {
          const r = mod.request(u, { method: "POST", headers }, (resp: any) => {
            resolve({ status: resp.statusCode || 0, stream: resp });
          });
          r.on("error", (e: any) => reject(e));
          r.setTimeout(300000, () => { try { r.destroy(new Error("upstream timeout")); } catch {} });
          r.end(bodyStr);
        });
        if (up.status >= 500 && up.status !== 501 && attempt < 2) {
          try { up.stream.resume(); } catch {}
          lastErr = new Error("upstream HTTP " + up.status);
          await new Promise((rr) => setTimeout(rr, 600));
          continue;
        }
        return up;
      } catch (e) {
        lastErr = e;
        await new Promise((rr) => setTimeout(rr, 600));
      }
    }
    throw new Error("上游连接失败：" + describeNetErr(lastErr));
  }

  function readUpBody(stream: any): Promise<string> {
    return new Promise((resolve) => {
      const chunks: any[] = [];
      const dec = typeof TextDecoder === "function" ? new TextDecoder() : null;
      const parts: string[] = [];
      try {
        stream.on("data", (c: any) => {
          if (dec) parts.push(dec.decode(c, { stream: true }));
          else chunks.push(typeof c === "string" ? Buffer.from(c) : c);
        });
        const done = () => resolve(dec ? parts.join("") + dec.decode() : Buffer.concat(chunks).toString("utf8"));
        stream.on("end", done);
        stream.on("error", done);
        stream.on("close", done);
      } catch { resolve(dec ? parts.join("") : ""); }
    });
  }

  async function proxyResponses(req: any, res: any) {
    const raw = await readRequestBody(req);
    let body: any = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { sendJson(res, 400, { error: { message: "invalid JSON body", type: "invalid_request_error" } }); return; }
    try { Object.assign((req as any).__gpEntry || {}, summarizeReq("POST", "/responses", body)); } catch {}
    const settings = await getSettings();
    const model = String(body.model || settings.model || DEFAULT_SETTINGS.model);
    let info: any = null;
    let list: any[] = [];
    try { list = await getModelsCached(); info = list.find((m: any) => m.id === model) || null; } catch {}
    const rawEffort = String(body.reasoning && body.reasoning.effort ? body.reasoning.effort : (body.reasoning_effort || body.reasoningEffort || "") || settings.effort || "").toLowerCase();
    const effort = resolveNativeEffort(rawEffort, model);
    const instructions = String(body.instructions || settings.system || "").trim() || "You are a helpful assistant.";
    const tools = sanitizeNativeTools(body.tools);
    const stream = body.stream === true;
    // ChatGPT 套餐后端只接受数组形式的 input（字符串会被拒为 Input must be a list）
    let input: any = [];
    if (Array.isArray(body.input)) input = body.input;
    else if (typeof body.input === "string" && body.input) input = [{ type: "message", role: "user", content: [{ type: "input_text", text: body.input }] }];
    const sessionId = stableSessionId({ input }, model);
    // 请求体对齐参考实现（dsh-codex-gpt）：不发送 tool_choice / parallel_tool_calls，空 tools 不发
    const payload: any = { model, instructions, input, store: false, stream: true, include: ["reasoning.encrypted_content"], prompt_cache_key: sessionId };
    if (tools.length) payload.tools = tools;
    if (effort) payload.reasoning = { effort, summary: "auto" };
    const maxOut = Number(body.max_output_tokens || body.max_tokens || 0);
    if (Number.isFinite(maxOut) && maxOut > 0) payload.max_output_tokens = Math.trunc(maxOut);
    try { ((req as any).__gpEntry || {}).sid = sessionId.slice(0, 8); } catch {}

    // 流式请求：立即回响应头（SSE 注释心跳每 7 秒一次），避免宿主约 20 秒的「无响应」超时
    let closed = false;
    let heartbeat: any = null;
    let headersSent = false;
    const ensureHeaders = () => {
      if (headersSent) return;
      headersSent = true;
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache", "connection": "keep-alive" });
    };
    const stopHeartbeat = () => {
      if (heartbeat) { try { clearInterval(heartbeat); } catch {} heartbeat = null; }
    };
    if (stream) {
      ensureHeaders();
      heartbeat = setInterval(() => {
        if (closed) return;
        try { res.write(": keep-alive\n\n"); } catch {}
      }, 7000);
      try { if (typeof heartbeat.unref === "function") heartbeat.unref(); } catch {}
      try { res.on("close", () => { closed = true; stopHeartbeat(); }); } catch {}
    }

    let auth: any = await ensureAuth();
    let up: any = null;
    let upError = "";
    try {
      up = await openUpstream(auth, payload, sessionId);
      if (up.status === 401) {
        try { up.stream.resume(); } catch {}
        auth = await ensureAuth({ forceRefresh: true });
        up = await openUpstream(auth, payload, sessionId);
      }
    } catch (e) {
      upError = errMsg(e);
    }
    try { ((req as any).__gpEntry || {}).upstream = up && up.status; } catch {}
    if (upError || !up || up.status < 200 || up.status >= 300) {
      let msg = upError || ("HTTP " + (up && up.status));
      if (!upError && up) {
        const detail = await readUpBody(up.stream);
        msg = detail || msg;
        try {
          const j = JSON.parse(detail);
          const d = j.detail;
          msg = (d && typeof d === "object" ? d.message : d) || (j.error && j.error.message) || j.message || detail;
        } catch {}
      }
      stopHeartbeat();
      try { ((req as any).__gpEntry || {}).err = String(msg).slice(0, 300); } catch {}
      if (stream) {
        ensureHeaders();
        try { res.write("data: " + JSON.stringify({ type: "error", message: String(msg).slice(0, 1000), error: { message: String(msg).slice(0, 1000), type: "upstream_error" } }) + "\n\n"); } catch {}
        try { res.end(); } catch {}
        return;
      }
      sendJson(res, (up && up.status) || 502, { error: { message: String(msg).slice(0, 1000), type: "upstream_error" } });
      return;
    }

    if (stream) {
      const upStream = up.stream;
      try {
        res.on("close", () => {
          if (!res.writableEnded) { try { upStream.destroy(); } catch {} }
        });
      } catch {}
      await new Promise<void>((resolve) => {
        upStream.on("data", (chunk: any) => {
          if (closed) return;
          try { res.write(chunk); } catch { closed = true; }
        });
        const done = () => resolve();
        upStream.on("end", done);
        upStream.on("error", done);
        upStream.on("close", done);
      });
      stopHeartbeat();
      try { res.end(); } catch {}
      return;
    }

    const text = await readUpBody(up.stream);
    const events: any[] = [];
    for (const line of text.split(/\r?\n/)) {
      const t = line.trim();
      if (!t.startsWith("data:")) continue;
      const d = t.slice(5).trim();
      if (!d || d === "[DONE]") continue;
      try { events.push(JSON.parse(d)); } catch {}
    }
    let completed: any = null;
    const items: any[] = [];
    let deltaText = "";
    let failure = "";
    for (const evt of events) {
      const type = String(evt.type || "");
      if (type === "response.output_item.done" && evt.item) items.push(evt.item);
      else if (type === "response.output_text.delta") deltaText += String(evt.delta || "");
      else if (type === "response.completed" || type === "response.incomplete") completed = evt.response || completed;
      else if (type === "response.failed") { const err: any = (evt.response && evt.response.error) || {}; failure = err.message || "response.failed"; }
      else if (type === "error") failure = evt.message || (evt.error && evt.error.message) || "stream error";
    }
    if (failure) { sendJson(res, 502, { error: { message: failure, type: "upstream_error" } }); return; }
    const final: any = completed && typeof completed === "object" ? { ...completed } : {
      id: "resp_" + sessionId.replace(/-/g, ""),
      object: "response",
      created_at: Math.floor(Date.now() / 1000),
      status: "completed",
      output: items,
      usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
    };
    if (!Array.isArray(final.output) || !final.output.length) {
      final.output = items.length ? items : [{
        id: "msg_" + sessionId.replace(/-/g, ""),
        type: "message",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text: deltaText, annotations: [] }],
      }];
    }
    final.model = model;
    final.object = final.object || "response";
    final.status = final.status || "completed";
    sendJson(res, 200, final);
  }

  // ------- OpenAI Chat Completions 兼容层（MeowCode 宿主对 openai-* 协议会请求 {baseUrl}/chat/completions）

  function chatContentText(c: any): string {
    if (typeof c === "string") return c;
    if (Array.isArray(c)) {
      const parts: string[] = [];
      for (const p of c) {
        if (typeof p === "string") parts.push(p);
        else if (p && typeof p.text === "string") parts.push(p.text);
      }
      return parts.join("\n");
    }
    if (c && typeof c.text === "string") return c.text;
    return "";
  }

  function chatContentParts(c: any): any[] {
    const out: any[] = [];
    if (typeof c === "string") { if (c) out.push({ type: "input_text", text: c }); return out; }
    if (Array.isArray(c)) {
      for (const p of c) {
        if (typeof p === "string") { if (p) out.push({ type: "input_text", text: p }); continue; }
        if (!p || typeof p !== "object") continue;
        const t = String(p.type || "text");
        if (t === "text" || t === "input_text" || t === "output_text") out.push({ type: "input_text", text: String(p.text || "") });
        else if (t === "image_url" || t === "input_image" || t === "image") {
          const raw = p.image_url !== undefined ? p.image_url : (p.source && p.source.url) || p.url || "";
          const u = typeof raw === "string" ? raw : (raw && raw.url) || "";
          if (u) out.push({ type: "input_image", image_url: u });
        }
      }
    } else if (c && typeof c === "object" && typeof (c as any).text === "string") {
      out.push({ type: "input_text", text: (c as any).text });
    }
    return out;
  }

  function buildResponsesInput(body: any, settings: any) {
    const sys: string[] = [];
    const input: any[] = [];
    const msgs = Array.isArray(body.messages) ? body.messages : [];
    for (const m of msgs) {
      if (!m || typeof m !== "object") continue;
      const role = String(m.role || "user");
      if (role === "system" || role === "developer") {
        const t = chatContentText(m.content);
        if (t) sys.push(t);
      } else if (role === "user") {
        const parts = chatContentParts(m.content);
        if (parts.length) input.push({ type: "message", role: "user", content: parts });
      } else if (role === "assistant") {
        const t = chatContentText(m.content);
        if (t) input.push({ type: "message", role: "assistant", content: [{ type: "output_text", text: t }] });
        if (Array.isArray(m.tool_calls)) {
          for (const tc of m.tool_calls) {
            const fn = tc && tc.function ? tc.function : {};
            const name = String(fn.name || (tc && tc.name) || "");
            if (!name) continue;
            input.push({
              type: "function_call",
              call_id: String((tc && (tc.id || tc.call_id)) || ("call_" + input.length)),
              name,
              arguments: String(fn.arguments !== undefined ? fn.arguments : (tc && tc.arguments) !== undefined ? tc.arguments : "{}"),
            });
          }
        }
      } else if (role === "tool" || role === "function") {
        const cid = String(m.tool_call_id || m.call_id || "");
        if (!cid) continue;
        input.push({ type: "function_call_output", call_id: cid, output: chatContentText(m.content) });
      }
    }
    const instructions = sys.join("\n\n").trim() || String(settings.system || "").trim() || "You are a helpful assistant.";
    return { instructions, input };
  }

  async function proxyChatCompletions(req: any, res: any) {
    const raw = await readRequestBody(req);
    let body: any = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { sendJson(res, 400, { error: { message: "invalid JSON body", type: "invalid_request_error" } }); return; }
    try { Object.assign((req as any).__gpEntry || {}, summarizeReq("POST", "/chat/completions", body)); } catch {}
    const settings = await getSettings();
    const model = String(body.model || settings.model || DEFAULT_SETTINGS.model);
    const rawEffort = String((body.reasoning_effort || body.reasoningEffort || (body.reasoning && body.reasoning.effort) || settings.effort || "")).toLowerCase();
    const effort = resolveNativeEffort(rawEffort, model);
    const built = buildResponsesInput(body, settings);
    const sessionId = stableSessionId(body, model);
    const tools = sanitizeNativeTools(body.tools);
    // 请求体对齐参考实现（dsh-codex-gpt）：不发送 tool_choice / parallel_tool_calls，空 tools 不发
    const payload: any = { model, instructions: built.instructions, input: built.input, store: false, stream: true, include: ["reasoning.encrypted_content"], prompt_cache_key: sessionId };
    if (tools.length) payload.tools = tools;
    if (effort) payload.reasoning = { effort, summary: "auto" };
    const maxOut = Number(body.max_completion_tokens || body.max_tokens || 0);
    if (Number.isFinite(maxOut) && maxOut > 0) payload.max_output_tokens = Math.trunc(maxOut);
    try { ((req as any).__gpEntry || {}).sid = sessionId.slice(0, 8); } catch {}
    const stream = body.stream === true;
    const id = "chatcmpl-" + sessionId.replace(/-/g, "").slice(0, 24);
    const created = Math.floor(Date.now() / 1000);
    let text = "";
    let reasoning = "";
    const calls: any[] = [];
    const callByItem: any = new Map();
    const callByOutput: any = new Map();
    let finishReason = "";
    let usage: any = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
    let failure = "";
    let headersSent = false;
    let heartbeat: any = null;
    let closed = false;
    const ensureHeaders = () => {
      if (headersSent) return;
      headersSent = true;
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache", "connection": "close", "x-accel-buffering": "no" });
    };
    const writeChunk = (delta: any, finish: any, withUsage?: boolean) => {
      ensureHeaders();
      const chunk: any = { id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta, finish_reason: finish === undefined ? null : finish }] };
      if (withUsage) chunk.usage = usage;
      try { res.write("data: " + JSON.stringify(chunk) + "\n\n"); } catch {}
    };
    const stopHeartbeat = () => {
      if (heartbeat) { try { clearInterval(heartbeat); } catch {} heartbeat = null; }
    };

    // 宿主对提供商响应有约 20 秒超时；长上下文（1MB+）上游要 20–60 秒才回头。
    // 流式请求先立刻回响应头 + 角色块，再每 7 秒发一个空 delta 心跳，避免宿主判定「无响应」。
    if (stream) {
      writeChunk({ role: "assistant" }, null);
      heartbeat = setInterval(() => {
        if (closed) return;
        writeChunk({}, null);
      }, 7000);
      try { if (typeof heartbeat.unref === "function") heartbeat.unref(); } catch {}
      try {
        res.on("close", () => {
          closed = true;
          stopHeartbeat();
        });
      } catch {}
    }

    let auth: any = await ensureAuth();
    let up: any = null;
    let upError = "";
    try {
      up = await openUpstream(auth, payload, sessionId);
      if (up.status === 401) {
        try { up.stream.resume(); } catch {}
        auth = await ensureAuth({ forceRefresh: true });
        up = await openUpstream(auth, payload, sessionId);
      }
    } catch (e) {
      upError = errMsg(e);
    }
    try { ((req as any).__gpEntry || {}).upstream = up && up.status; } catch {}
    if (upError || !up || up.status < 200 || up.status >= 300) {
      let msg = upError || ("HTTP " + (up && up.status));
      if (!upError && up) {
        const detail = await readUpBody(up.stream);
        msg = detail || msg;
        try {
          const j = JSON.parse(detail);
          const d = j.detail;
          msg = (d && typeof d === "object" ? d.message : d) || (j.error && j.error.message) || j.message || detail;
        } catch {}
      }
      stopHeartbeat();
      try { ((req as any).__gpEntry || {}).err = String(msg).slice(0, 300); } catch {}
      if (stream) {
        ensureHeaders();
        try {
          res.write("data: " + JSON.stringify({ error: { message: String(msg).slice(0, 1000), type: "upstream_error" } }) + "\n\n");
          res.write("data: [DONE]\n\n");
        } catch {}
        try { res.end(); } catch {}
        return;
      }
      sendJson(res, (up && up.status) || 502, { error: { message: String(msg).slice(0, 1000), type: "upstream_error" } });
      return;
    }

    const handleEvt = (evt: any) => {
      const type = String(evt && evt.type || "");
      if (type === "response.output_item.added") {
        const it = evt.item || {};
        if (it.type === "function_call") {
          const idx = calls.length;
          const call = { id: String(it.call_id || it.id || ("call_" + idx)), name: String(it.name || ""), arguments: "" };
          calls.push(call);
          if (it.id) callByItem.set(String(it.id), idx);
          if (it.call_id) callByItem.set(String(it.call_id), idx);
          if (typeof evt.output_index === "number") callByOutput.set(evt.output_index, idx);
          if (stream) writeChunk({ tool_calls: [{ index: idx, id: call.id, type: "function", function: { name: call.name, arguments: "" } }] }, null);
        }
      } else if (type === "response.output_text.delta") {
        const d = String(evt.delta || "");
        text += d;
        if (stream && d) writeChunk({ content: d }, null);
      } else if (type === "response.reasoning_summary_text.delta" || type === "response.reasoning_text.delta" || type === "response.reasoning.delta") {
        const d = String(evt.delta || "");
        reasoning += d;
        if (stream && d) writeChunk({ reasoning_content: d }, null);
      } else if (type === "response.function_call_arguments.delta") {
        let idx: any = callByItem.get(String(evt.item_id || ""));
        if (idx === undefined && typeof evt.output_index === "number") idx = callByOutput.get(evt.output_index);
        const d = String(evt.delta || "");
        if (idx !== undefined && idx !== null) {
          calls[idx].arguments += d;
          if (stream && d) writeChunk({ tool_calls: [{ index: idx, function: { arguments: d } }] }, null);
        }
      } else if (type === "response.output_item.done") {
        const it = evt.item || {};
        if (it.type === "function_call") {
          let idx: any = callByItem.get(String(it.id || ""));
          if (idx === undefined) idx = callByItem.get(String(it.call_id || ""));
          if (idx === undefined && typeof evt.output_index === "number") idx = callByOutput.get(evt.output_index);
          if (idx === undefined) {
            idx = calls.length;
            calls.push({ id: String(it.call_id || it.id || ("call_" + idx)), name: String(it.name || ""), arguments: "" });
            if (it.id) callByItem.set(String(it.id), idx);
            if (it.call_id) callByItem.set(String(it.call_id), idx);
          }
          const c = calls[idx];
          const full = String(it.arguments || "");
          if (full.length > c.arguments.length && full.indexOf(c.arguments) === 0) {
            const suffix = full.slice(c.arguments.length);
            c.arguments = full;
            if (stream) writeChunk({ tool_calls: [{ index: idx, function: { arguments: suffix } }] }, null);
          } else if (!c.arguments && full) {
            c.arguments = full;
            if (stream) writeChunk({ tool_calls: [{ index: idx, function: { arguments: full } }] }, null);
          }
        } else if (it.type === "message" && !text) {
          const piece = extractOutput({ output: [it] });
          if (piece) { text = piece; if (stream) writeChunk({ content: piece }, null); }
        }
      } else if (type === "response.completed" || type === "response.incomplete") {
        const r = evt.response || {};
        if (r.usage) {
          const inTok = Number(r.usage.input_tokens || 0);
          const outTok = Number(r.usage.output_tokens || 0);
          const details = r.usage.input_tokens_details || r.usage.prompt_tokens_details || {};
          const cachedTok = Number(details.cached_tokens !== undefined ? details.cached_tokens : r.usage.cached_tokens);
          usage = {
            prompt_tokens: inTok,
            completion_tokens: outTok,
            total_tokens: Number(r.usage.total_tokens || (inTok + outTok)),
          };
          if (isFinite(cachedTok) && cachedTok > 0) {
            usage.prompt_tokens_details = { cached_tokens: cachedTok };
          }
        }
        if (!text && !calls.length) {
          const full = extractOutput(r);
          if (full) { text = full; if (stream) writeChunk({ content: full }, null); }
        }
        finishReason = calls.length ? "tool_calls" : (type === "response.incomplete" ? "length" : "stop");
      } else if (type === "response.failed") {
        const err: any = (evt.response && evt.response.error) || {};
        failure = String(err.message || err.code || "response.failed");
      } else if (type === "error") {
        failure = String(evt.message || (evt.error && evt.error.message) || "stream error");
      }
    };

    const upStream = up.stream;
    const decoder = new TextDecoder();
    let buf = "";
    try {
      res.on("close", () => { if (!res.writableEnded) { closed = true; try { upStream.destroy(); } catch {} } });
    } catch {}
    try {
      await new Promise<void>((resolve) => {
        upStream.on("data", (chunk: any) => {
          if (closed) return;
          try {
            buf += decoder.decode(chunk, { stream: true });
            let nl = buf.indexOf("\n");
            while (nl >= 0) {
              const line = buf.slice(0, nl).trim();
              buf = buf.slice(nl + 1);
              nl = buf.indexOf("\n");
              if (!line.startsWith("data:")) continue;
              const d = line.slice(5).trim();
              if (!d || d === "[DONE]") continue;
              try { handleEvt(JSON.parse(d)); } catch {}
            }
          } catch (e) {
            if (!failure) failure = errMsg(e);
          }
        });
        const done = () => resolve();
        upStream.on("end", done);
        upStream.on("error", (e: any) => { if (!failure) failure = describeNetErr(e) || "upstream stream error"; resolve(); });
        upStream.on("close", done);
      });
    } catch (e) {
      if (!failure) failure = errMsg(e);
    }
    stopHeartbeat();

    if (stream) {
      if (failure) {
        ensureHeaders();
        try { res.write("data: " + JSON.stringify({ error: { message: failure, type: "upstream_error" } }) + "\n\n"); } catch {}
      } else {
        ensureHeaders();
        try {
          res.write("data: " + JSON.stringify({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta: {}, finish_reason: finishReason || (calls.length ? "tool_calls" : "stop") }], usage }) + "\n\n");
          res.write("data: [DONE]\n\n");
        } catch {}
      }
      try { res.end(); } catch {}
      return;
    }

    if (failure) { sendJson(res, 502, { error: { message: failure, type: "upstream_error" } }); return; }
    const message: any = { role: "assistant", content: text ? text : null };
    if (reasoning) message.reasoning_content = reasoning;
    if (calls.length) {
      message.tool_calls = calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.arguments || "{}" } }));
    }
    sendJson(res, 200, {
      id,
      object: "chat.completion",
      created,
      model,
      choices: [{ index: 0, message, finish_reason: finishReason || (calls.length ? "tool_calls" : "stop") }],
      usage,
    });
  }

  // ------- diagnostics: keep a small ring buffer of recent proxy requests in plugin storage

  const netLog: any[] = [];
  let netLogTimer: any = null;
  function recordNet(entry: any) {
    try {
      netLog.push(entry);
      while (netLog.length > 25) netLog.shift();
      if (netLogTimer) return;
      netLogTimer = setTimeout(() => {
        netLogTimer = null;
        try { void api.storage.set("requests", netLog.slice()); } catch {}
      }, 250);
    } catch {}
  }
  function summarizeReq(method: string, urlPath: string, body: any) {
    const out: any = { t: new Date().toISOString(), method, path: urlPath };
    if (body && typeof body === "object") {
      out.model = body.model;
      out.stream = body.stream === true;
      out.keys = Object.keys(body).slice(0, 20);
      if (Array.isArray(body.input)) {
        out.inputCount = body.input.length;
        out.inputTypes = Array.from(new Set(body.input.map((x: any) => (x && x.type) || typeof x))).slice(0, 12);
      }
      if (Array.isArray(body.messages)) {
        out.msgCount = body.messages.length;
        out.roles = Array.from(new Set(body.messages.map((x: any) => x && x.role))).slice(0, 8);
      }
      if (Array.isArray(body.tools)) out.toolTypes = Array.from(new Set(body.tools.map((x: any) => x && (x.type || "function")).slice(0, 20)));
      if (body.reasoning && typeof body.reasoning === "object") out.reasoning = body.reasoning.effort;
      if (body.reasoning_effort) out.reasoning_effort = body.reasoning_effort;
      out.bodyBytes = JSON.stringify(body).length;
    }
    return out;
  }

  async function handleNativeRequest(req: any, res: any) {
    const urlPath = String(req.url || "/").split("?")[0];
    const startedAt = Date.now();
    const entry: any = { t: new Date().toISOString(), method: String(req.method || ""), path: urlPath, rawUrl: String(req.url || "") };
    let status = 0;
    try {
      const origWriteHead = res.writeHead.bind(res);
      res.writeHead = function (code: any, ...rest: any[]) {
        status = Number(code) || 0;
        return origWriteHead(code, ...rest);
      };
      res.on("close", () => {
        entry.status = status;
        entry.ms = Date.now() - startedAt;
        recordNet(Object.assign({}, entry));
      });
    } catch {}
    // stash entry so proxy handlers can add upstream details
    (req as any).__gpEntry = entry;
    try {
      if (req.method === "GET" && urlPath === "/__gptplan/version") {
        sendJson(res, 200, { version: NATIVE_VERSION, log: netLog.slice(-5) });
        return;
      }
      if (req.method === "GET" && (urlPath === "/v1/models" || urlPath === "/models")) {
        const ms: any[] = await getModelsCached();
        sendJson(res, 200, { object: "list", data: ms.map((m: any) => ({ id: m.id, object: "model", owned_by: "openai", created: 0 })) });
        return;
      }
      // 按后缀路由，兼容宿主可能拼出的 /v1/...、/v1/v1/...、带子路径等写法
      const lower = urlPath.toLowerCase().replace(/\/+$/, "");
      if (req.method === "POST" && lower.endsWith("/chat/completions")) {
        await proxyChatCompletions(req, res);
        return;
      }
      if (req.method === "POST" && lower.endsWith("/responses")) {
        await proxyResponses(req, res);
        return;
      }
      sendJson(res, 404, { error: { message: "not found: " + req.method + " " + urlPath, type: "invalid_request_error" } });
    } catch (e: any) {
      try { ((req as any).__gpEntry || {}).err = ("exception: " + errMsg(e)).slice(0, 300); } catch {}
      if (!res.headersSent) sendJson(res, 502, { error: { message: errMsg(e), type: "proxy_error" } });
      else { try { res.end(); } catch {} }
    }
  }

  async function ensureNativeProxy() {
    const g: any = typeof globalThis !== "undefined" ? globalThis : {};
    const http: any = await loadNode("node:http");
    const old = g[NATIVE_GLOBAL_KEY];
    // 热重载后代码版本变化：关掉旧监听并重建，保证新逻辑生效
    if (old && old.version === NATIVE_VERSION && old.server && old.server.listening) return old.server;
    if (old && old.server && typeof old.server.close === "function") {
      try { old.server.close(); } catch {}
      try { if (typeof old.server.closeAllConnections === "function") old.server.closeAllConnections(); } catch {}
    }
    const server = http.createServer((req: any, res: any) => { void handleNativeRequest(req, res); });
    let lastErr: any = null;
    for (let i = 0; i < 15; i++) {
      try {
        await new Promise((resolve, reject) => {
          const onErr = (e: any) => reject(e);
          server.once("error", onErr);
          server.listen(NATIVE_PORT, "127.0.0.1", () => { server.removeListener("error", onErr); resolve(null); });
        });
        lastErr = null;
        break;
      } catch (e: any) {
        lastErr = e;
        await new Promise((r) => setTimeout(r, 150));
      }
    }
    if (lastErr) throw new Error("无法启动本地 GPT 转发服务（127.0.0.1:" + NATIVE_PORT + "）：" + errMsg(lastErr));
    try { if (typeof server.unref === "function") server.unref(); } catch {}
    g[NATIVE_GLOBAL_KEY] = { server, version: NATIVE_VERSION };
    return server;
  }

  function isNativeProxyRunning() {
    try {
      const g: any = typeof globalThis !== "undefined" ? globalThis : {};
      const s = g[NATIVE_GLOBAL_KEY];
      return !!(s && s.server && s.server.listening);
    } catch { return false; }
  }

  async function nativeStatusInfo() {
    const fs: any = await loadNode("node:fs");
    const file = await magpieFilePath();
    let exists = false;
    let ours = 0;
    let others = 0;
    let providerId = "";
    try {
      if (fs.existsSync(file)) {
        exists = true;
        const raw = JSON.parse(fs.readFileSync(file, "utf8"));
        if (raw && Array.isArray(raw.providers)) {
          for (const p of raw.providers) { if (isOursProvider(p)) ours++; else others++; }
        }
        providerId = raw && raw.providerId ? String(raw.providerId) : "";
      }
    } catch {}
    const nat: any = (await storageGet("native")) || {};
    return {
      ok: true,
      enabled: !!nat.enabled,
      running: isNativeProxyRunning(),
      port: NATIVE_PORT,
      baseUrl: NATIVE_BASE,
      file,
      fileExists: exists,
      configured: ours,
      otherProviders: others,
      providerId,
      modelCount: (await getModelsCached()).length,
    };
  }

  api.registerRpc("native_status", async () => {
    try {
      return await nativeStatusInfo();
    } catch (e) {
      return { ok: false, error: errMsg(e) };
    }
  });

  api.registerRpc("native_apply", async () => {
    try {
      await ensureAuth();
      const models: any[] = await getModelsCached(true);
      if (!models.length) return { ok: false, error: "没有可用的 GPT 模型" };
      await ensureNativeProxy();
      const fs: any = await loadNode("node:fs");
      const path: any = await loadNode("node:path");
      const file = await magpieFilePath();
      const prevNat: any = (await storageGet("native")) || {};
      let raw: any = {};
      let existedBefore = false;
      try {
        existedBefore = fs.existsSync(file);
        if (existedBefore) raw = JSON.parse(fs.readFileSync(file, "utf8")) || {};
      } catch { raw = {}; }
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) raw = {};
      const prev = Array.isArray(raw.providers) ? raw.providers : [];
      const others = prev.filter((p: any) => !isOursProvider(p));
      const ours = nativeProviders(models);
      const next: any = { ...raw, providers: [...others, ...ours] };
      const otherIds = new Set(others.map((p: any) => p && p.id).filter(Boolean));
      if (typeof next.providerId !== "string" || !otherIds.has(next.providerId)) next.providerId = ours[0].id;
      try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch {}
      fs.writeFileSync(file, JSON.stringify(next, null, 2), "utf8");
      await storageSet("native", { enabled: true, createdFile: existedBefore ? !!prevNat.createdFile : true, updatedAt: Date.now() });
      return { ok: true, modelCount: models.length, status: await nativeStatusInfo() };
    } catch (e) {
      return { ok: false, error: errMsg(e) };
    }
  });

  api.registerRpc("native_remove", async () => {
    try {
      const fs: any = await loadNode("node:fs");
      const file = await magpieFilePath();
      const prevNat: any = (await storageGet("native")) || {};
      let raw: any = null;
      try { if (fs.existsSync(file)) raw = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        const prev = Array.isArray(raw.providers) ? raw.providers : [];
        const others = prev.filter((p: any) => !isOursProvider(p));
        if (others.length) {
          const next: any = { ...raw, providers: others };
          const ids = new Set(others.map((p: any) => p && p.id).filter(Boolean));
          if (!ids.has(next.providerId)) delete next.providerId;
          fs.writeFileSync(file, JSON.stringify(next, null, 2), "utf8");
        } else if (prevNat.createdFile) {
          try { fs.unlinkSync(file); } catch {}
        } else {
          const next: any = { ...raw, providers: [] };
          fs.writeFileSync(file, JSON.stringify(next, null, 2), "utf8");
        }
      }
      try { await api.storage.delete("native"); } catch {}
      const g: any = typeof globalThis !== "undefined" ? globalThis : {};
      const s = g[NATIVE_GLOBAL_KEY];
      if (s && s.server && typeof s.server.close === "function") {
        try { s.server.close(); } catch {}
        try { if (typeof s.server.closeAllConnections === "function") s.server.closeAllConnections(); } catch {}
      }
      g[NATIVE_GLOBAL_KEY] = null;
      return { ok: true, status: await nativeStatusInfo() };
    } catch (e) {
      return { ok: false, error: errMsg(e) };
    }
  });

  // start the local proxy on load whenever the native provider overlay is enabled
  void (async () => {
    try {
      const nat: any = await storageGet("native");
      if (nat && nat.enabled) await ensureNativeProxy();
    } catch (e) {
      try { if (api.logger && typeof api.logger.warn === "function") api.logger.warn("gpt-plan native proxy failed: " + errMsg(e)); } catch {}
    }
  })();

  // ---------------------------------------------------------------- tool

  api.registerTool({
    name: "gpt_ask",
    description:
      "使用用户自己的 ChatGPT 套餐账号（OAuth 登录，非 API Key）调用 GPT 模型。适合通用问答、写作、翻译、代码解释与评审、向 GPT 征求第二意见等；本地文件读写与命令执行仍由 MeowCode 自身完成。",
    parameters: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "发送给 GPT 的提示词" },
        model: { type: "string", description: "可选模型 ID（如当前套餐可用的 gpt-6.3-astra、gpt-6.1-sol 等）。留空使用插件设置中的默认模型。" },
        system: { type: "string", description: "可选系统提示词（instructions）" },
        reasoning_effort: { type: "string", description: "可选推理强度：" + EFFORTS.join(" / "), enum: EFFORTS },
        history: {
          type: "array",
          description: "可选多轮历史，按时间顺序排列，最后再附上本次 prompt",
          items: {
            type: "object",
            properties: {
              role: { type: "string", description: "user 或 assistant" },
              text: { type: "string", description: "该轮内容" },
            },
            required: ["role", "text"],
            additionalProperties: false,
          },
        },
      },
      required: ["prompt"],
      additionalProperties: false,
    },
    execute: async (input: any) => {
      try {
        const r: any = await chat({
          prompt: input && input.prompt,
          model: input && input.model,
          system: input && input.system,
          effort: input && input.reasoning_effort,
          history: input && input.history,
        });
        const u = r.usage || {};
        const tried = [];
        if (u.input_tokens !== undefined && u.input_tokens !== null) tried.push("输入 " + u.input_tokens + " tokens");
        if (u.output_tokens !== undefined && u.output_tokens !== null) tried.push("输出 " + u.output_tokens + " tokens");
        const footer = "\n\n[模型 " + r.model + " · 推理 " + r.effort + (tried.length ? " · " + tried.join(" · ") : "") + "]";
        return { ok: true, output: r.text + footer };
      } catch (e) {
        return { ok: false, output: "GPT 调用失败：" + errMsg(e) };
      }
    },
  });

  // ---------------------------------------------------------------- command

  api.registerCommand({
    name: "gpt",
    description: "GPT 套餐连接：/gpt 查看状态，/gpt models 查看全部可用模型，/gpt login 重新登录，/gpt logout 退出登录",
    run: async (arg: any) => {
      const text = typeof arg === "string" ? arg : String((arg && (arg.args !== undefined ? arg.args : arg.input !== undefined ? arg.input : arg.text !== undefined ? arg.text : "")) || "");
      const cmd = text.trim().toLowerCase();
      try {
        if (cmd === "logout" || cmd === "退出") {
          closeLoginServer();
          try { await api.storage.delete("auth"); } catch {}
          modelsCache = { at: 0, list: null };
          return "已退出 GPT 套餐登录（Codex CLI 的 auth.json 不受影响）。";
        }
        if (cmd === "models" || cmd === "模型") {
          const ms: any[] = await getModelsCached(true);
          return "当前套餐可用 GPT 模型（共 " + ms.length + " 个）：\n" + ms.map((m: any) => "- " + m.id + (m.label && m.label !== m.id ? "（" + m.label + "）" : "") + (m.hidden ? " [隐藏]" : "")).join("\n");
        }
        if (cmd === "login" || cmd === "登录") {
          const r: any = await startLogin();
          if (!r.ok) return "发起登录失败：" + r.error;
          return "请在浏览器打开以下地址完成 ChatGPT 套餐登录：\n" + r.url + "\n完成后在「GPT 套餐」页面确认登录状态。";
        }
        const s: any = await statusInfo();
        if (!s.loggedIn) {
          return (
            "GPT 套餐：未登录。" +
            (s.error ? "\n原因：" + s.error : "") +
            "\n请打开左侧「GPT 套餐」页面，点击「用 ChatGPT 账号登录」（使用 ChatGPT Plus/Pro 等套餐，不需要 API Key）。"
          );
        }
        return (
          "GPT 套餐：已登录\n" +
          "来源：" + (s.source === "codex" ? "Codex CLI" : "插件内登录") + "\n" +
          "账号：" + (s.email || "未知") + "\n" +
          "套餐：" + (s.plan || "未知") + "\n" +
          "默认模型：" + s.settings.model + "（推理强度 " + s.settings.effort + "）\n" +
          "可用模型：" + s.models.length + " 个\n" +
          "令牌有效期至：" + (s.accessExpiresAt ? new Date(s.accessExpiresAt).toLocaleString() : "未知")
        );
      } catch (e) {
        return "GPT 套餐命令出错：" + errMsg(e);
      }
    },
  });
};

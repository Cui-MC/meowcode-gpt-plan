return {
  apply(ctx) {
    const h = React.createElement;

    styles.insert(`
      .gptplan-wrap{display:flex;flex-direction:column;gap:14px;max-width:880px}
      .gptplan-card{background:var(--bg-panel,var(--card,var(--bg-elevated)));border:1px solid var(--border);border-radius:var(--radius-lg,12px);padding:16px 18px;display:flex;flex-direction:column;gap:12px}
      .gptplan-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
      .gptplan-title{font-size:14px;font-weight:600;color:var(--fg)}
      .gptplan-sub{font-size:12px;color:var(--fg-subtle);line-height:1.65}
      .gptplan-badge{display:inline-flex;align-items:center;gap:6px;padding:2px 10px;border-radius:999px;font-size:12px;border:1px solid var(--border);color:var(--fg-subtle)}
      .gptplan-badge--ok{color:#22c55e;border-color:rgba(34,197,94,.45);background:rgba(34,197,94,.08)}
      .gptplan-badge--bad{color:var(--danger);border-color:var(--danger);background:rgba(239,68,68,.08)}
      .gptplan-dot{width:7px;height:7px;border-radius:50%;background:currentColor;display:inline-block}
      .gptplan-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .gptplan-btn{appearance:none;border:1px solid var(--border);background:var(--bg-elevated);color:var(--fg);padding:6px 12px;border-radius:var(--radius-md,8px);font-size:13px;cursor:pointer;line-height:1.4;font-family:var(--font-sans)}
      .gptplan-btn:hover:not(:disabled){border-color:var(--accent)}
      .gptplan-btn:disabled{opacity:.55;cursor:default}
      .gptplan-btn--primary{background:var(--accent);border-color:var(--accent);color:#fff}
      .gptplan-btn--danger{color:var(--danger);border-color:var(--danger)}
      .gptplan-input,.gptplan-select,.gptplan-area{background:var(--bg);border:1px solid var(--border);color:var(--fg);border-radius:var(--radius-md,8px);padding:7px 10px;font-size:13px;font-family:var(--font-sans);outline:none;box-sizing:border-box}
      .gptplan-input:focus,.gptplan-select:focus,.gptplan-area:focus{border-color:var(--accent)}
      .gptplan-input{flex:1;min-width:180px}
      .gptplan-area{width:100%;min-height:96px;resize:vertical;line-height:1.6}
      .gptplan-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px}
      .gptplan-field{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--fg-subtle)}
      .gptplan-out{white-space:pre-wrap;word-break:break-word;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-md,8px);padding:10px 12px;font-size:13px;line-height:1.7;color:var(--fg);max-height:460px;overflow:auto}
      .gptplan-err{color:var(--danger);font-size:12px;white-space:pre-wrap;line-height:1.6}
      .gptplan-ok{color:#22c55e;font-size:12px;line-height:1.6;white-space:pre-wrap}
      .gptplan-kv{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;font-size:13px}
      .gptplan-k{color:var(--fg-subtle)}
      .gptplan-v{color:var(--fg);word-break:break-all}
      .gptplan-pick{position:relative;display:inline-flex;align-items:center}
      .gptplan-pickbtn{appearance:none;display:inline-flex;align-items:center;gap:6px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--fg);padding:4px 10px;border-radius:999px;font-size:12px;line-height:1.5;cursor:pointer;font-family:var(--font-sans);max-width:220px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .gptplan-pickbtn:hover:not(:disabled),.gptplan-pickbtn--open{border-color:var(--accent)}
      .gptplan-pickbtn:disabled{opacity:.6;cursor:default}
      .gptplan-pickdot{width:7px;height:7px;border-radius:50%;background:var(--fg-subtle);flex:0 0 auto}
      .gptplan-pickdot--on{background:#22c55e}
      .gptplan-pickmenu{position:absolute;right:0;bottom:calc(100% + 6px);z-index:60;min-width:250px;max-width:320px;max-height:340px;overflow:auto;background:var(--bg-elevated);border:1px solid var(--border);border-radius:var(--radius-md,10px);box-shadow:0 8px 24px rgba(0,0,0,.28);padding:4px;display:flex;flex-direction:column;gap:1px}
      .gptplan-pickitem{appearance:none;display:flex;flex-direction:column;align-items:flex-start;gap:1px;border:0;background:transparent;color:var(--fg);padding:6px 10px;border-radius:var(--radius-sm,6px);cursor:pointer;text-align:left;font-family:var(--font-sans)}
      .gptplan-pickitem:hover{background:var(--bg)}
      .gptplan-pickitem--active{background:var(--bg);box-shadow:inset 2px 0 0 var(--accent)}
      .gptplan-pickname{font-size:13px;line-height:1.35}
      .gptplan-pickid{font-size:11px;color:var(--fg-subtle);line-height:1.3}
      .gptplan-picksub{font-size:12px;color:var(--fg-subtle);padding:8px 10px}
      .gptplan-meter{display:flex;flex-direction:column;gap:6px}
      .gptplan-meterhead{display:flex;align-items:baseline;justify-content:space-between;gap:10px;font-size:13px}
      .gptplan-metername{color:var(--fg);font-weight:600}
      .gptplan-meterpct{color:var(--fg-subtle);font-size:12px}
      .gptplan-bar{height:8px;border-radius:999px;background:var(--bg);border:1px solid var(--border);overflow:hidden}
      .gptplan-barfill{height:100%;border-radius:999px;background:var(--accent);transition:width .3s ease}
      .gptplan-barfill--warn{background:#f59e0b}
      .gptplan-barfill--bad{background:var(--danger)}
      .gptplan-meterfoot{display:flex;justify-content:space-between;gap:10px;font-size:12px;color:var(--fg-subtle)}
      .gptplan-credit{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--border);border-radius:var(--radius-md,8px);background:var(--bg)}
      .gptplan-creditinfo{display:flex;flex-direction:column;gap:2px;min-width:0}
      .gptplan-credittitle{font-size:13px;color:var(--fg);font-weight:600}
      .gptplan-creditsub{font-size:12px;color:var(--fg-subtle)}
      .gptplan-btn--dangerfill{background:var(--danger);border-color:var(--danger);color:#fff}
      .gpsb-btn{appearance:none;display:flex;flex-direction:column;align-items:center;gap:2px;width:100%;padding:6px 2px;border:1px solid var(--border);border-radius:var(--radius-md,8px);background:var(--bg-elevated);color:var(--fg);cursor:pointer;font-family:var(--font-sans);line-height:1.25}
      .gpsb-btn:hover{border-color:var(--accent)}
      .gpsb-line{display:inline-flex;align-items:center;gap:3px;font-size:10px;white-space:nowrap;color:var(--fg-subtle)}
      .gpsb-line b{font-weight:600;color:var(--fg)}
      .gpsb-dot{width:6px;height:6px;border-radius:50%;background:var(--fg-subtle);flex:0 0 auto}
      .gpsb-dot--ok{background:#22c55e}
      .gpsb-dot--warn{background:#f59e0b}
      .gpsb-dot--bad{background:var(--danger)}
      .gpsb-panel{position:fixed;left:64px;bottom:52px;z-index:9999;width:320px;max-width:calc(100vw - 80px);max-height:min(520px,70vh);overflow:auto;background:var(--bg-elevated);border:1px solid var(--border);border-radius:var(--radius-lg,12px);box-shadow:0 10px 30px rgba(0,0,0,.32);padding:12px 14px;display:flex;flex-direction:column;gap:12px;pointer-events:auto;color:var(--fg);font-family:var(--font-sans)}
      .gpsb-panelhead{display:flex;align-items:center;justify-content:space-between;gap:8px}
      .gpsb-title{font-size:13px;font-weight:600;color:var(--fg)}
      .gpsb-close{appearance:none;border:0;background:transparent;color:var(--fg-subtle);cursor:pointer;font-size:14px;line-height:1;padding:2px 4px}
      .gpsb-close:hover{color:var(--fg)}
      .gpsb-sec{display:flex;flex-direction:column;gap:8px;padding-top:10px;border-top:1px solid var(--border)}
      .gpsb-sec:first-of-type{border-top:0;padding-top:0}
      .gpsb-sechead{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
      .gpsb-secname{font-size:12px;font-weight:600;color:var(--fg)}
      .gpsb-secmeta{font-size:11px;color:var(--fg-subtle)}
      .gpsb-meter{display:flex;flex-direction:column;gap:4px}
      .gpsb-meterhead{display:flex;justify-content:space-between;gap:8px;font-size:12px}
      .gpsb-mname{color:var(--fg)}
      .gpsb-mpct{color:var(--fg-subtle)}
      .gpsb-bar{height:7px;border-radius:999px;background:var(--bg);border:1px solid var(--border);overflow:hidden}
      .gpsb-barfill{height:100%;border-radius:999px;background:var(--accent);transition:width .3s ease}
      .gpsb-barfill--warn{background:#f59e0b}
      .gpsb-barfill--bad{background:var(--danger)}
      .gpsb-sub{font-size:11px;color:var(--fg-subtle);line-height:1.5}
      .gpsb-big{font-size:20px;font-weight:700;color:var(--fg);line-height:1.2}
      .gpsb-err{font-size:11px;color:var(--danger);line-height:1.5;white-space:pre-wrap}
      .gpsb-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
    `);

    function planLabel(plan) {
      var map = { plus: "ChatGPT Plus", pro: "ChatGPT Pro", team: "ChatGPT Team", business: "ChatGPT Business", enterprise: "ChatGPT Enterprise", edu: "ChatGPT Edu", free: "ChatGPT Free", go: "ChatGPT Go" };
      var k = String(plan || "").toLowerCase();
      if (!k) return "未知";
      return map[k] ? map[k] + "（" + k + "）" : String(plan);
    }
    function fmtTime(ms) {
      if (!ms) return "未知";
      var d = new Date(ms);
      var p = function (n) { return n < 10 ? "0" + n : "" + n; };
      return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
    }
    function sourceLabel(src) {
      if (src === "codex") return "Codex CLI 登录";
      if (src === "plugin") return "插件内浏览器登录";
      return "—";
    }
    function modelText(m) {
      return (m.label && m.label !== m.id ? m.label + " · " + m.id : m.id) + (m.hidden ? "（隐藏）" : "");
    }
    function pickEffort(efforts, cur) {
      if (efforts.indexOf(cur) >= 0) return cur;
      if (efforts.indexOf("medium") >= 0) return "medium";
      return efforts.length ? efforts[0] : cur;
    }

    function GptPlanPage() {
      const [st, setSt] = React.useState(null);
      const [models, setModels] = React.useState([]);
      const [form, setForm] = React.useState({ model: "gpt-6.3-astra", effort: "medium", system: "" });
      const [notice, setNotice] = React.useState({ kind: "", text: "" });
      const [login, setLogin] = React.useState(null);
      const [loginState, setLoginState] = React.useState("");
      const [manual, setManual] = React.useState("");
      const [prompt, setPrompt] = React.useState("");
      const [answer, setAnswer] = React.useState("");
      const [meta, setMeta] = React.useState("");
      const [asking, setAsking] = React.useState(false);
      const [busy, setBusy] = React.useState("");
      const [nat, setNat] = React.useState(null);
      const [natNotice, setNatNotice] = React.useState({ kind: "", text: "" });
      const [usage, setUsage] = React.useState(null);
      const [usageNotice, setUsageNotice] = React.useState({ kind: "", text: "" });
      const [usageBusy, setUsageBusy] = React.useState("");
      const [confirmCredit, setConfirmCredit] = React.useState("");
      const pollDispose = React.useRef(null);
      const usageTimer = React.useRef(null);
      const mounted = React.useRef(true);

      const say = function (kind, text) { setNotice({ kind: kind, text: text }); };
      const sayNat = function (kind, text) { setNatNotice({ kind: kind, text: text }); };
      const sayUsage = function (kind, text) { setUsageNotice({ kind: kind, text: text }); };

      const refreshUsage = async function (force) {
        try {
          const r = await ctx.rpc.call("usage", { refresh: !!force });
          if (mounted.current && r) setUsage(r);
        } catch (e) {}
      };

      const consumeCredit = async function (creditId) {
        setUsageBusy(creditId || "any");
        sayUsage("", "");
        try {
          const r = await ctx.rpc.call("reset_consume", { creditId: creditId || "" });
          if (r && r.ok) {
            let msg = "";
            if (r.code === "reset") msg = "已使用重置卡，限额窗口已重置" + (r.windowsReset ? "（" + r.windowsReset + " 个窗口）" : "") + "。";
            else if (r.code === "nothing_to_reset") msg = "当前没有需要重置的限额窗口，重置卡未消耗。";
            else if (r.code === "no_credit") msg = "没有可用的重置卡。";
            else if (r.code === "already_redeemed") msg = "这张重置卡已被使用过。";
            else msg = "已兑换重置卡（结果：" + r.code + "）。";
            sayUsage("ok", msg);
          } else {
            sayUsage("err", (r && r.error) || "兑换失败");
          }
          setConfirmCredit("");
          await refreshUsage(true);
        } catch (e) {
          sayUsage("err", "兑换失败：" + String((e && e.message) || e));
        } finally {
          if (mounted.current) setUsageBusy("");
        }
      };

      const refreshNative = async function () {
        try {
          const r = await ctx.rpc.call("native_status", {});
          if (mounted.current && r && r.ok !== false) setNat(r);
        } catch (e) {}
      };

      const applyNative = async function () {
        setBusy("native");
        sayNat("", "");
        try {
          const r = await ctx.rpc.call("native_apply", {});
          if (r && r.ok) {
            setNat(r.status || null);
            sayNat("ok", "已把 " + r.modelCount + " 个 GPT 模型写入 MeowCode 提供商覆盖层（" + ((r.status && r.status.file) || "") + "）。完全退出并重新打开 MeowCode 后，它们会出现在「模型」下拉里。");
          } else {
            sayNat("err", (r && r.error) || "写入失败");
          }
        } catch (e) {
          sayNat("err", "写入失败：" + String((e && e.message) || e));
        } finally {
          if (mounted.current) setBusy("");
        }
      };

      const removeNative = async function () {
        setBusy("native");
        sayNat("", "");
        try {
          const r = await ctx.rpc.call("native_remove", {});
          if (r && r.ok) {
            setNat(r.status || null);
            sayNat("ok", "已从「模型」下拉中移除 GPT 模型（重启 MeowCode 后生效）。");
          } else {
            sayNat("err", (r && r.error) || "移除失败");
          }
        } catch (e) {
          sayNat("err", "移除失败：" + String((e && e.message) || e));
        } finally {
          if (mounted.current) setBusy("");
        }
      };

      const stopPoll = function () {
        if (pollDispose.current) {
          try { pollDispose.current(); } catch (e) {}
          pollDispose.current = null;
        }
      };

      const refresh = async function () {
        try {
          const r = await ctx.rpc.call("status", {});
          if (!mounted.current || !r) return;
          setSt(r);
          if (Array.isArray(r.models)) setModels(r.models);
          if (r.settings) {
            setForm({
              model: r.settings.model || "gpt-6.3-astra",
              effort: r.settings.effort || "medium",
              system: typeof r.settings.system === "string" ? r.settings.system : "",
            });
          }
        } catch (e) {
          if (mounted.current) say("err", "读取状态失败：" + String((e && e.message) || e));
        }
      };

      React.useEffect(function () {
        mounted.current = true;
        refresh();
        refreshNative();
        refreshUsage(false);
        usageTimer.current = ctx.timers.setInterval(function () { refreshUsage(false); }, 60000);
        return function () {
          mounted.current = false;
          stopPoll();
          if (usageTimer.current) { try { usageTimer.current(); } catch (e) {} usageTimer.current = null; }
        };
      }, []);

      const startLogin = async function () {
        setBusy("login");
        say("", "");
        setLoginState("");
        try {
          const r = await ctx.rpc.call("login_start", {});
          if (!r || !r.ok) {
            say("err", (r && r.error) || "发起登录失败");
            return;
          }
          setLogin(r);
          setLoginState("pending");
          try {
            if (ctx.actions && typeof ctx.actions.openExternal === "function") ctx.actions.openExternal(r.url);
          } catch (e) {}
          stopPoll();
          let ticks = 0;
          pollDispose.current = ctx.timers.setInterval(async function () {
            ticks += 1;
            if (ticks > 400) { stopPoll(); return; }
            try {
              const p = await ctx.rpc.call("login_poll", {});
              if (!mounted.current) return;
              if (!p) return;
              if (p.state === "done") {
                stopPoll();
                setLoginState("done");
                setLogin(null);
                say("ok", "登录成功，已连接 ChatGPT 套餐。");
                refresh();
              } else if (p.state === "error") {
                stopPoll();
                setLoginState("error");
                say("err", p.message || "登录失败");
              } else if (p.state === "idle") {
                stopPoll();
                setLoginState("");
              }
            } catch (e) {}
          }, 1500);
        } catch (e) {
          say("err", "发起登录失败：" + String((e && e.message) || e));
        } finally {
          setBusy("");
        }
      };

      const finishManual = async function () {
        if (!manual.trim()) {
          say("err", "请先粘贴浏览器地址栏中的回调地址（或只粘贴 code）。");
          return;
        }
        setBusy("manual");
        try {
          const r = await ctx.rpc.call("login_manual", { callback: manual });
          if (r && r.ok) {
            stopPoll();
            setLoginState("done");
            setLogin(null);
            setManual("");
            say("ok", "登录成功，已连接 ChatGPT 套餐。");
            refresh();
          } else {
            say("err", (r && r.error) || "完成登录失败");
          }
        } catch (e) {
          say("err", "完成登录失败：" + String((e && e.message) || e));
        } finally {
          setBusy("");
        }
      };

      const cancelLogin = async function () {
        stopPoll();
        try { await ctx.rpc.call("login_cancel", {}); } catch (e) {}
        setLogin(null);
        setLoginState("");
        say("", "已取消本次登录。");
      };

      const importCodex = async function () {
        setBusy("import");
        try {
          const r = await ctx.rpc.call("import_codex", {});
          if (r && r.ok) {
            say("ok", "已从 Codex CLI 导入登录" + (r.email ? "：" + r.email : "") + "。");
            await refresh();
          } else {
            say("err", (r && r.error) || "导入失败");
          }
        } catch (e) {
          say("err", "导入失败：" + String((e && e.message) || e));
        } finally {
          setBusy("");
        }
      };

      const doLogout = async function () {
        setBusy("logout");
        try {
          await ctx.rpc.call("logout", {});
          stopPoll();
          setLogin(null);
          setLoginState("");
          setAnswer("");
          setMeta("");
          say("ok", "已断开插件内的 GPT 套餐登录。");
          await refresh();
        } catch (e) {
          say("err", "退出登录失败：" + String((e && e.message) || e));
        } finally {
          setBusy("");
        }
      };

      const save = async function () {
        setBusy("save");
        try {
          const r = await ctx.rpc.call("save_settings", { model: form.model, effort: form.effort, system: form.system });
          if (r && r.ok) {
            say("ok", "设置已保存。已选模型：" + form.model);
            await refresh();
          } else {
            say("err", (r && r.error) || "保存失败");
          }
        } catch (e) {
          say("err", "保存失败：" + String((e && e.message) || e));
        } finally {
          setBusy("");
        }
      };

      const reloadModels = async function () {
        setBusy("models");
        try {
          const r = await ctx.rpc.call("models", { refresh: true });
          if (r && Array.isArray(r.models)) setModels(r.models);
          say("ok", "已刷新模型列表（" + ((r && r.models && r.models.length) || 0) + " 个）。");
        } catch (e) {
          say("err", "刷新模型失败：" + String((e && e.message) || e));
        } finally {
          setBusy("");
        }
      };

      const ask = async function () {
        const text = prompt.trim();
        if (!text) {
          say("err", "请输入要发送给 GPT 的内容。");
          return;
        }
        setAsking(true);
        say("", "");
        setAnswer("");
        setMeta("");
        try {
          const r = await ctx.rpc.call("chat", { prompt: text, model: form.model, effort: form.effort });
          if (r && r.ok) {
            setAnswer(r.text || "");
            const u = r.usage || {};
            let m = "模型 " + (r.model || form.model) + " · 推理强度 " + (r.effort || form.effort);
            if (u.input_tokens !== undefined && u.input_tokens !== null) m += " · 输入 " + u.input_tokens + " tokens";
            if (u.output_tokens !== undefined && u.output_tokens !== null) m += " · 输出 " + u.output_tokens + " tokens";
            setMeta(m);
          } else {
            say("err", (r && r.error) || "调用失败");
          }
        } catch (e) {
          say("err", "调用失败：" + String((e && e.message) || e));
        } finally {
          setAsking(false);
        }
      };

      const loggedIn = !!(st && st.loggedIn);
      const globalEfforts = st && Array.isArray(st.efforts) && st.efforts.length ? st.efforts : ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"];
      const modelList = models.length
        ? models.slice()
        : [{ id: form.model || "gpt-6.3-astra", label: form.model || "gpt-6.3-astra" }];
      let curInfo = null;
      for (const m of modelList) { if (m.id === form.model) curInfo = m; }
      if (form.model && !curInfo) {
        modelList.unshift({ id: form.model, label: form.model || "当前" });
        curInfo = { id: form.model };
      }
      let effortOptions = globalEfforts;
      if (curInfo && Array.isArray(curInfo.efforts) && curInfo.efforts.length) effortOptions = curInfo.efforts;
      // keep current effort visible even if model does not list it
      if (effortOptions.indexOf(form.effort) < 0) {
        effortOptions = [form.effort].concat(effortOptions);
      }

      const onPickModel = function (nid) {
        let info = null;
        for (const m of modelList) { if (m.id === nid) info = m; }
        const effs = info && Array.isArray(info.efforts) && info.efforts.length ? info.efforts : globalEfforts;
        setForm({ model: nid, effort: pickEffort(effs, form.effort), system: form.system });
      };

      return h("div", { className: "gptplan-wrap" },
        h("div", { className: "gptplan-card" },
          h("div", { className: "gptplan-head" },
            h("div", { className: "gptplan-title" }, "GPT 套餐接入"),
            h("span", { className: "gptplan-badge " + (loggedIn ? "gptplan-badge--ok" : "gptplan-badge--bad") },
              h("span", { className: "gptplan-dot" }),
              loggedIn ? "已连接" : (st && st.expired ? "登录已过期" : "未登录")
            )
          ),
          h("div", { className: "gptplan-sub" },
            "使用 ChatGPT 套餐（Plus / Pro / Team 等）通过 OAuth 登录接入 GPT，不消耗 OpenAI API Key。登录后会自动获取该套餐可用的全部 GPT 模型；在输入框「模型」旁会出现 GPT 模型选择器，对话中的智能体也可以通过工具 gpt_ask 调用 GPT。"
          ),
          st && loggedIn ? h("div", { className: "gptplan-kv" },
            h("div", { className: "gptplan-k" }, "账号"),
            h("div", { className: "gptplan-v" }, st.email || "未知"),
            h("div", { className: "gptplan-k" }, "套餐"),
            h("div", { className: "gptplan-v" }, planLabel(st.plan)),
            h("div", { className: "gptplan-k" }, "登录方式"),
            h("div", { className: "gptplan-v" }, sourceLabel(st.source)),
            h("div", { className: "gptplan-k" }, "可用模型"),
            h("div", { className: "gptplan-v" }, modelList.length + " 个"),
            h("div", { className: "gptplan-k" }, "令牌有效期至"),
            h("div", { className: "gptplan-v" }, fmtTime(st.accessExpiresAt))
          ) : null,
          st && !loggedIn && st.error ? h("div", { className: "gptplan-err" }, st.error) : null,
          h("div", { className: "gptplan-row" },
            h("button", { className: "gptplan-btn gptplan-btn--primary", disabled: !!busy, onClick: startLogin },
              busy === "login" ? "正在准备登录…" : (loggedIn ? "重新登录 ChatGPT" : "用 ChatGPT 账号登录")
            ),
            h("button", { className: "gptplan-btn", disabled: !!busy, onClick: importCodex },
              busy === "import" ? "正在导入…" : "从 Codex CLI 导入"
            ),
            loggedIn ? h("button", { className: "gptplan-btn gptplan-btn--danger", disabled: !!busy, onClick: doLogout }, "退出登录") : null
          ),
          notice.text ? h("div", { className: notice.kind === "err" ? "gptplan-err" : "gptplan-ok" }, notice.text) : null,
          login ? h("div", { className: "gptplan-sub", style: { display: "flex", flexDirection: "column", gap: 6 } },
            h("div", null, "已打开浏览器登录页。如果浏览器没有自动打开，请手动复制下面的地址访问："),
            h("div", { className: "gptplan-out", style: { userSelect: "text", maxHeight: 110 } }, login.url),
            h("div", null, "登录完成后会自动回到这里。若浏览器提示无法访问 localhost:" + login.port + "，请复制浏览器地址栏里的完整回调地址（或只复制 code）粘贴到下方："),
            h("div", { className: "gptplan-row" },
              h("input", {
                className: "gptplan-input",
                placeholder: "http://localhost:" + login.port + "/auth/callback?code=...&state=...",
                value: manual,
                onChange: function (e) { setManual(e.target.value); },
              }),
              h("button", { className: "gptplan-btn", disabled: !!busy, onClick: finishManual }, busy === "manual" ? "处理中…" : "完成登录"),
              h("button", { className: "gptplan-btn", onClick: cancelLogin }, "取消")
            )
          ) : null
        ),

        h("div", { className: "gptplan-card" },
          h("div", { className: "gptplan-title" }, "默认设置"),
          h("div", { className: "gptplan-grid" },
            h("label", { className: "gptplan-field" }, "默认模型（套餐内全部模型）",
              h("div", { className: "gptplan-row" },
                h("select", {
                  className: "gptplan-select",
                  value: form.model,
                  onChange: function (e) { onPickModel(e.target.value); },
                }, modelList.map(function (m) {
                  return h("option", { key: m.id, value: m.id }, modelText(m));
                })),
                h("button", { className: "gptplan-btn", disabled: !!busy, onClick: reloadModels, title: "从 ChatGPT 重新拉取当前套餐可用的全部模型" },
                  busy === "models" ? "刷新中…" : "刷新列表"
                )
              )
            ),
            h("label", { className: "gptplan-field" }, "推理强度",
              h("select", {
                className: "gptplan-select",
                value: form.effort,
                onChange: function (e) { setForm({ model: form.model, effort: e.target.value, system: form.system }); },
              }, effortOptions.map(function (v) { return h("option", { key: v, value: v }, v); }))
            )
          ),
          h("label", { className: "gptplan-field" }, "系统提示词（instructions）",
            h("textarea", {
              className: "gptplan-area",
              style: { minHeight: 64 },
              value: form.system,
              placeholder: "留空使用默认系统提示词",
              onChange: function (e) { setForm({ model: form.model, effort: form.effort, system: e.target.value }); },
            })
          ),
          h("div", { className: "gptplan-row" },
            h("button", { className: "gptplan-btn gptplan-btn--primary", disabled: !!busy, onClick: save },
              busy === "save" ? "保存中…" : "保存设置"
            )
          )
        ),

        h("div", { className: "gptplan-card" },
          h("div", { className: "gptplan-head" },
            h("div", { className: "gptplan-title" }, "用量与限额"),
            h("span", { className: "gptplan-badge " + (usage && usage.available ? (usage.limitReached ? "gptplan-badge--bad" : "gptplan-badge--ok") : "") },
              h("span", { className: "gptplan-dot" }),
              usage ? (usage.available ? (usage.limitReached ? "已达限额" : (usage.planLabel || "已连接")) : "不可用") : "加载中"
            )
          ),
          !loggedIn ? h("div", { className: "gptplan-sub" }, "登录 ChatGPT 套餐后显示 5 小时 / 每周限额与重置卡。") : null,
          usage && usage.available ? h("div", { style: { display: "flex", flexDirection: "column", gap: 12 } },
            (usage.windows || []).map(function (w) {
              var used = Math.max(0, Math.min(100, Number(w.usedPercent) || 0));
              var left = 100 - used;
              var fillCls = "gptplan-barfill" + (left <= 10 ? " gptplan-barfill--bad" : left <= 30 ? " gptplan-barfill--warn" : "");
              return h("div", { key: w.id, className: "gptplan-meter" },
                h("div", { className: "gptplan-meterhead" },
                  h("span", { className: "gptplan-metername" }, w.label + "限额"),
                  h("span", { className: "gptplan-meterpct" }, "剩余 " + left + "% · 已用 " + used + "%")
                ),
                h("div", { className: "gptplan-bar" }, h("div", { className: fillCls, style: { width: left + "%" } })),
                h("div", { className: "gptplan-meterfoot" },
                  h("span", null, w.resetAt ? ("重置于 " + fmtTime(w.resetAt * 1000) + (w.resetAt * 1000 > Date.now() ? "（约 " + Math.max(1, Math.round((w.resetAt * 1000 - Date.now()) / 60000)) + " 分钟后）" : "")) : ""),
                  h("span", null, "")
                )
              );
            }),
            usage.subscription && usage.subscription.activeUntil ? h("div", { className: "gptplan-sub" },
              "订阅" + (usage.planLabel || "") + " · 到期日 " + fmtTime(Date.parse(usage.subscription.activeUntil) || 0) + (usage.email ? " · " + usage.email : "")
            ) : (usage.email ? h("div", { className: "gptplan-sub" }, "账号 " + usage.email) : null),
            usage.credits && usage.credits.unlimited ? h("div", { className: "gptplan-sub" }, "额外用量：不限量") : null,
            usage.credits && !usage.credits.unlimited && usage.credits.hasCredits ? h("div", { className: "gptplan-sub" }, "额外用量余额：" + (isFinite(usage.credits.balance) ? usage.credits.balance : usage.credits.balance)) : null
          ) : (usage && usage.error ? h("div", { className: "gptplan-err" }, usage.error) : (usage && usage.reason === "no-rate-limit" ? h("div", { className: "gptplan-sub" }, "接口没有返回限额窗口（可能是套餐类型不支持）。") : null)),

          loggedIn ? h("div", { style: { display: "flex", flexDirection: "column", gap: 10 } },
            h("div", { className: "gptplan-head" },
              h("div", { className: "gptplan-title", style: { fontSize: 13 } }, "🎟️ 重置额度（重置卡）"),
              h("span", { className: "gptplan-sub" },
                "可用 " + ((usage && isFinite(usage.resetCredits)) ? usage.resetCredits : 0) + " 张"
              )
            ),
            (function () {
              var list = usage && usage.resetList ? usage.resetList : null;
              if (!list) return h("div", { className: "gptplan-sub" }, "正在读取重置卡…");
              if (list.error) return h("div", { className: "gptplan-err" }, "读取重置卡失败：" + list.error);
              var credits = Array.isArray(list.credits) ? list.credits : [];
              if (!credits.length) {
                if (Number(list.availableCount) > 0) {
                  return h("div", { className: "gptplan-credit" },
                    h("div", { className: "gptplan-creditinfo" },
                      h("span", { className: "gptplan-credittitle" }, "可用的重置卡 " + list.availableCount + " 张"),
                      h("span", { className: "gptplan-creditsub" }, "接口未返回明卡明细，可直接兑换一张（会优先重置额度）")
                    ),
                    confirmCredit === "__any__"
                      ? h("div", { className: "gptplan-row" },
                          h("button", { className: "gptplan-btn gptplan-btn--dangerfill", disabled: !!usageBusy, onClick: function () { consumeCredit(""); } }, usageBusy ? "兑换中…" : "确认兑换"),
                          h("button", { className: "gptplan-btn", disabled: !!usageBusy, onClick: function () { setConfirmCredit(""); } }, "取消")
                        )
                      : h("button", { className: "gptplan-btn", disabled: !!usageBusy, onClick: function () { setConfirmCredit("__any__"); } }, "🎟️ 使用重置卡")
                  );
                }
                return h("div", { className: "gptplan-sub" }, "当前没有可用的重置卡。ChatGPT 有时会在活动或补偿时发放重置卡，有卡时这里会显示并可一键使用。");
              }
              return h("div", { style: { display: "flex", flexDirection: "column", gap: 8 } },
                credits.map(function (c) {
                  var confirming = confirmCredit === c.id;
                  return h("div", { key: c.id, className: "gptplan-credit" },
                    h("div", { className: "gptplan-creditinfo" },
                      h("span", { className: "gptplan-credittitle" }, "🎟️ " + c.title),
                      h("span", { className: "gptplan-creditsub" }, (c.expiresAt ? "有效期至 " + fmtTime(Date.parse(c.expiresAt) || 0) : "长期有效") + " · 兑换后立即重置限额窗口，不可撤销")
                    ),
                    confirming
                      ? h("div", { className: "gptplan-row" },
                          h("button", { className: "gptplan-btn gptplan-btn--dangerfill", disabled: !!usageBusy, onClick: function () { consumeCredit(c.id); } }, usageBusy ? "兑换中…" : "确认兑换"),
                          h("button", { className: "gptplan-btn", disabled: !!usageBusy, onClick: function () { setConfirmCredit(""); } }, "取消")
                        )
                      : h("button", { className: "gptplan-btn", disabled: !!usageBusy, onClick: function () { setConfirmCredit(c.id); } }, "🎟️ 使用")
                  );
                })
              );
            })()
          ) : null,

          usageNotice.text ? h("div", { className: usageNotice.kind === "err" ? "gptplan-err" : "gptplan-ok" }, usageNotice.text) : null,
          h("div", { className: "gptplan-sub" }, (usage && usage.fetchedAt ? "上次更新 " + fmtTime(usage.fetchedAt) + " · " : "") + "数据来自 ChatGPT 官方用量接口，每分钟自动刷新。"),
          h("div", { className: "gptplan-row" },
            h("button", { className: "gptplan-btn", disabled: !loggedIn || usageBusy === "refresh", onClick: function () { setUsageBusy("refresh"); refreshUsage(true).then(function () { if (mounted.current) setUsageBusy(""); }); } }, usageBusy === "refresh" ? "刷新中…" : "刷新用量")
          )
        ),

        h("div", { className: "gptplan-card" },
          h("div", { className: "gptplan-head" },
            h("div", { className: "gptplan-title" }, "在原生「模型」下拉中显示 GPT"),
            h("span", { className: "gptplan-badge " + (nat && nat.configured > 0 ? "gptplan-badge--ok" : "") },
              h("span", { className: "gptplan-dot" }),
              nat && nat.configured > 0 ? ("已写入 " + nat.configured + " 个模型") : "未写入"
            )
          ),
          h("div", { className: "gptplan-sub" },
            "插件在本机启动一个兼容 OpenAI Responses 协议的转发服务（仅监听 127.0.0.1:" + ((nat && nat.port) || 18765) + "，转发到你的 ChatGPT 套餐），并把套餐内全部 GPT 模型写入 MeowCode 的提供商覆盖层（magpie.json），这样它们会直接出现在输入框原生「模型」下拉中，对话、思考、工具调用都由 MeowCode 原生流程完成。需要完全退出并重新打开 MeowCode 后生效。"
          ),
          nat ? h("div", { className: "gptplan-kv" },
            h("div", { className: "gptplan-k" }, "转发服务"),
            h("div", { className: "gptplan-v" }, nat.running ? ("运行中 · " + nat.baseUrl) : "未运行（写入后启动）"),
            h("div", { className: "gptplan-k" }, "配置文件"),
            h("div", { className: "gptplan-v" }, (nat.file || "") + (nat.configured > 0 ? "（已写入）" : nat.fileExists ? "（存在，未写入 GPT 条目）" : "（不存在）")),
            nat.otherProviders > 0 ? h("div", { className: "gptplan-k" }, "其他提供商") : null,
            nat.otherProviders > 0 ? h("div", { className: "gptplan-v" }, nat.otherProviders + " 个（保留不动）") : null
          ) : null,
          h("div", { className: "gptplan-row" },
            h("button", { className: "gptplan-btn gptplan-btn--primary", disabled: !!busy || !loggedIn, onClick: applyNative, title: loggedIn ? "" : "请先登录 ChatGPT 套餐" },
              busy === "native" ? "处理中…" : (nat && nat.configured > 0 ? "重新写入 / 更新模型" : "显示到原生「模型」下拉")
            ),
            nat && nat.configured > 0 ? h("button", { className: "gptplan-btn gptplan-btn--danger", disabled: !!busy, onClick: removeNative }, "从下拉中移除") : null
          ),
          natNotice.text ? h("div", { className: natNotice.kind === "err" ? "gptplan-err" : "gptplan-ok" }, natNotice.text) : null
        ),

        h("div", { className: "gptplan-card" },
          h("div", { className: "gptplan-title" }, "测试对话"),
          h("div", { className: "gptplan-sub" },
            "直接通过你的 ChatGPT 套餐向 GPT 发一条消息，验证登录与模型是否可用。"
          ),
          h("textarea", {
            className: "gptplan-area",
            placeholder: "输入要发送给 GPT 的内容…",
            value: prompt,
            onChange: function (e) { setPrompt(e.target.value); },
          }),
          h("div", { className: "gptplan-row" },
            h("button", { className: "gptplan-btn gptplan-btn--primary", disabled: asking || !prompt.trim(), onClick: ask },
              asking ? "GPT 正在思考…" : "发送给 GPT（" + form.model + "）"
            ),
            h("button", { className: "gptplan-btn", disabled: asking || !answer, onClick: function () { setAnswer(""); setMeta(""); } }, "清空结果")
          ),
          answer ? h("div", { className: "gptplan-out" }, answer) : null,
          meta ? h("div", { className: "gptplan-sub" }, meta) : null
        )
      );
    }

    function SidebarUsage() {
      const [data, setData] = React.useState(null);
      const [open, setOpen] = React.useState(false);
      const [busy, setBusy] = React.useState(false);
      const mounted = React.useRef(true);

      const load = async function (force) {
        try {
          const r = await ctx.rpc.call("sidebar_usage", { refresh: !!force });
          if (mounted.current && r) setData(r);
        } catch (e) {}
      };

      React.useEffect(function () {
        mounted.current = true;
        load(false);
        const off = ctx.timers.setInterval(function () { load(false); }, 60000);
        return function () {
          mounted.current = false;
          try { off(); } catch (e) {}
        };
      }, []);

      const toggle = function () {
        const next = !open;
        setOpen(next);
        if (next) load(true);
      };

      const doRefresh = async function () {
        setBusy(true);
        await load(true);
        if (mounted.current) setBusy(false);
      };

      const gpt = data && data.gpt ? data.gpt : null;
      const ds = data && data.deepseek ? data.deepseek : null;
      const gptWin = gpt && gpt.available && Array.isArray(gpt.windows) && gpt.windows.length ? gpt.windows[0] : null;
      const gptLeft = gptWin ? Math.max(0, Math.min(100, 100 - Number(gptWin.usedPercent || 0))) : null;
      const gptDot = gptLeft === null ? "" : gptLeft <= 10 ? " gpsb-dot--bad" : gptLeft <= 30 ? " gpsb-dot--warn" : " gpsb-dot--ok";

      const fmtNum = function (v) {
        if (v === null || v === undefined || !isFinite(Number(v))) return "—";
        return (Math.round(Number(v) * 100) / 100).toFixed(2);
      };
      const fmtLeftTime = function (ms) {
        if (!ms || ms <= 0) return "";
        var m = Math.round(ms / 60000);
        if (m < 60) return "约 " + Math.max(1, m) + " 分钟后";
        var h = Math.floor(m / 60), r = m % 60;
        if (h < 24) return "约 " + h + " 小时" + (r ? " " + r + " 分钟" : "") + "后";
        var d = Math.floor(h / 24), hh = h % 24;
        return "约 " + d + " 天" + (hh ? " " + hh + " 小时" : "") + "后";
      };

      const dsLine = function () {
        if (!ds) return "读取中…";
        if (!ds.available) return "—";
        if (ds.total === null || ds.total === undefined) return "—";
        var sym = ds.currency === "CNY" ? "¥" : (ds.currency === "USD" ? "$" : (ds.currency ? ds.currency + " " : ""));
        return sym + fmtNum(ds.total);
      };

      const panel = open ? h("div", { className: "gpsb-panel", onClick: function (e) { e.stopPropagation(); } },
        h("div", { className: "gpsb-panelhead" },
          h("span", { className: "gpsb-title" }, "剩余用量"),
          h("div", { className: "gptplan-row", style: { gap: 6 } },
            h("button", { className: "gptplan-btn", style: { padding: "3px 8px", fontSize: 12 }, disabled: busy, onClick: doRefresh }, busy ? "刷新中…" : "刷新"),
            h("button", { className: "gptplan-btn", style: { padding: "3px 8px", fontSize: 12 }, onClick: function () { ctx.actions.openPage("gpt-plan"); setOpen(false); } }, "详情"),
            h("button", { className: "gpsb-close", title: "关闭", onClick: function () { setOpen(false); } }, "✕")
          )
        ),

        h("div", { className: "gpsb-sec" },
          h("div", { className: "gpsb-sechead" },
            h("span", { className: "gpsb-secname" }, "GPT（ChatGPT 套餐）"),
            h("span", { className: "gpsb-secmeta" }, gpt && gpt.available && gpt.planLabel ? gpt.planLabel : "")
          ),
          !gpt || !gpt.available
            ? h("div", { className: "gpsb-sub" }, gpt && gpt.error ? ("不可用：" + gpt.error) : "未登录或不可用")
            : h(React.Fragment, null,
                (gpt.windows || []).map(function (w) {
                  var used = Math.max(0, Math.min(100, Number(w.usedPercent) || 0));
                  var left = 100 - used;
                  var fillCls = "gpsb-barfill" + (left <= 10 ? " gpsb-barfill--bad" : left <= 30 ? " gpsb-barfill--warn" : "");
                  return h("div", { key: w.id, className: "gpsb-meter" },
                    h("div", { className: "gpsb-meterhead" },
                      h("span", { className: "gpsb-mname" }, w.label + "限额"),
                      h("span", { className: "gpsb-mpct" }, "剩余 " + left + "%")
                    ),
                    h("div", { className: "gpsb-bar" }, h("div", { className: fillCls, style: { width: left + "%" } })),
                    h("div", { className: "gpsb-sub" }, w.resetAt ? ("重置于 " + fmtTime(w.resetAt * 1000) + (w.resetAt * 1000 > Date.now() ? "（" + fmtLeftTime(w.resetAt * 1000 - Date.now()) + "）" : "")) : "")
                  );
                }),
                gpt.limitReached ? h("div", { className: "gpsb-err" }, "当前已达限额") : null,
                isFinite(Number(gpt.resetCredits)) ? h("div", { className: "gpsb-sub" }, "🎟️ 重置卡 " + gpt.resetCredits + " 张") : null
              )
        ),

        h("div", { className: "gpsb-sec" },
          h("div", { className: "gpsb-sechead" },
            h("span", { className: "gpsb-secname" }, "DeepSeek 余额"),
            h("span", { className: "gpsb-secmeta" }, ds && ds.peak ? ds.peak.label : "")
          ),
          h("div", { className: "gpsb-big" }, dsLine()),
          ds && ds.available && ds.peak
            ? h("div", { className: "gpsb-sub" }, ds.peak.nextChangeAt ? (fmtLeftTime(ds.peak.nextChangeAt - Date.now()) + ds.peak.nextLabel) : "")
            : null,
          ds && ds.available && (ds.granted || ds.toppedUp)
            ? h("div", { className: "gpsb-sub" }, "充值余额 " + fmtNum(ds.toppedUp) + " · 赠送余额 " + fmtNum(ds.granted))
            : null,
          ds && !ds.available && ds.error ? h("div", { className: "gpsb-err" }, ds.error) : null
        ),
        h("div", { className: "gpsb-sub" }, data && data.fetchedAt ? ("更新于 " + fmtTime(data.fetchedAt) + " · 每分钟自动刷新") : "")
      ) : null;

      return h(React.Fragment, null,
        h("button", {
          type: "button",
          className: "gpsb-btn",
          title: "点击查看剩余用量：GPT（5 小时 / 每周限额）与 DeepSeek 余额",
          onClick: toggle,
        },
          h("span", { className: "gpsb-line" },
            h("span", { className: "gpsb-dot" + gptDot }),
            h("b", null, gptLeft === null ? "GPT —" : "GPT " + gptLeft + "%")
          ),
          h("span", { className: "gpsb-line" },
            h("span", { className: "gpsb-dot" + (ds && ds.available ? " gpsb-dot--ok" : "") }),
            h("b", null, "DS " + dsLine())
          )
        ),
        panel
      );
    }

    const disposePage = ctx.pages.register(
      { id: "gpt-plan", title: "GPT 套餐", icon: "🤖", order: 30 },
      GptPlanPage
    );
    const disposeSidebar = ctx.slots.register(
      "rail.footer.actions",
      { id: "usage-widget", order: 10, title: "剩余用量" },
      SidebarUsage
    );
    return function () {
      try { disposeSidebar(); } catch (e) {}
      try { disposePage(); } catch (e) {}
    };
  },
};

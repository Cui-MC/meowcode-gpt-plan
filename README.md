# meowcode-gpt-plan

MeowCode 插件：用 **ChatGPT 套餐**（OAuth 登录，不需要 API Key）接入 GPT。

- 使用 OpenAI 官方 OAuth（与 Codex CLI 相同的授权与后端），额度走你的 ChatGPT 订阅（Plus / Pro / Team 等），不产生 OpenAI API 计费。
- 登录后自动获取套餐内**全部**可用模型（实时从账号模型目录拉取，不写死）。
- 把 GPT 模型直接放进 MeowCode 原生「模型」下拉，完整上下文、流式输出、工具调用、思考等级都由宿主原生流程处理。
- 提供「GPT 套餐」配置页、🎟️ 重置卡兑换，以及左下角侧边栏剩余用量小组件（GPT + DeepSeek）。

> 非官方社区插件，与 OpenAI、MeowCode 官方无隶属关系。依赖 ChatGPT 后端的若干非公开接口（`codex/responses`、`codex/models`、`wham/usage`、`wham/rate-limit-reset-credits`），这些接口若变更需要同步适配。

---

## 功能特性

### 1. GPT 以原生模型提供商的方式使用

- 插件在本机 `127.0.0.1:18765` 启动一个 **Rust 编写的**兼容 OpenAI 协议的本地转发代理（`proxy-rust/gpt-plan-proxy.exe`，提供 `/v1/chat/completions` 与 `/v1/responses`），把请求转发到 ChatGPT 套餐后端。
- 「GPT 套餐」页点击 **「显示到原生「模型」下拉」** 后，会把套餐内 13 个左右 GPT 模型写入 MeowCode 的提供商覆盖层（`agent/magpie.json`），完全退出并重新打开 MeowCode 后，原生模型下拉会出现 **GPT** 分组。
- 支持：流式输出（SSE）、系统提示、函数工具调用（含结果回传）、图片输入、思考等级（低 / 中 / 高 / xhigh / max 等，按各模型实测支持的档位自动映射）。
- 长上下文（1MB+）保护：流式请求先立即回响应头并每 7 秒发心跳（SSE 注释 / 空 delta），避免宿主约 20 秒无响应超时；上游请求走 `reqwest`（连接超时 30 秒、读超时 300 秒），服务端 5xx 与网络错误各重试最多 3 次。
- 协议细节参考 [CC Switch](https://github.com/farion1231/cc-switch)（Codex 适配实现）：会话亲和头 `session-id` / `thread-id` / `session_id` / `x-client-request-id` / `x-codex-window-id`；会话 ID 提取优先级 `session_id → x-session-id → session-id → thread-id → metadata.session_id`，否则按「模型 + 首条用户消息」派生稳定值（不含每轮都会变的 system 提示），保证 ChatGPT 后端前缀缓存命中。

### 2. 「GPT 套餐」页面（左侧 🤖 GPT 套餐）

- **登录/登出**：浏览器 OAuth 登录（本地回调 `localhost:1455`）、手动粘贴回调地址、从 Codex CLI 导入 `~/.codex/auth.json`。
- **默认设置**：默认模型、默认思考强度、系统提示词。
- **用量与限额**：5 小时限额 / 每周限额剩余进度条（剩余 ≤30% 橙色、≤10% 红色）、重置时间与倒计时、订阅套餐与到期日、额外用量余额。
- **🎟️ 重置额度（重置卡）**：显示可用重置卡与明细，二次确认后调用官方兑换接口，结果如实显示（已重置 / 无需重置 / 无可用卡 / 已使用）。
- **在原生「模型」下拉中显示 GPT**：写入/更新/移除提供商覆盖层。
- **测试对话**：直接向 GPT 发一条消息验证登录与模型是否可用。

### 3. 侧边栏左下角剩余用量

- 左侧导航栏底部（更新图标上方）小按钮：`● GPT 34%`（5 小时限额剩余）+ `● DS ¥12.34`（DeepSeek 余额）。
- 点击弹出面板：
  - **GPT**：5 小时 / 每周限额剩余进度条、重置时间与倒计时、是否触顶、🎟️ 重置卡张数、套餐名。
  - **DeepSeek**：实时余额（CNY）、高峰 / 空闲时段与切换倒计时、充值余额与赠送余额。DeepSeek 的 Key 取自 MeowCode 里配置的 DeepSeek 提供商。
- 面板内可「刷新」「详情」（跳转「GPT 套餐」页），每 60 秒自动刷新。

### 4. `gpt_ask` 工具与 `/gpt` 命令

- 对话中的智能体可以调用工具 `gpt_ask` 向 GPT 提问/评审/翻译等（参数：`prompt`、可选 `model`、`system`、`reasoning_effort`、`history`）。
- 斜杠命令：`/gpt` 查看状态，`/gpt models` 列出全部模型，`/gpt login` 重新登录，`/gpt logout` 退出登录。

---

## 安装

1. 在 MeowCode 中安装本插件（或把本仓库目录放到 `~/.meowcode/plugins/gpt-plan/`，目录名即插件 id）。
2. 插件目录结构：

```
gpt-plan/
├── plugin.json            # 插件清单（MeowCode 自动生成）
├── index.ts               # 后端：OAuth、模型、拉起 Rust 代理、用量、工具、命令
├── ui/client.js           # 前端：「GPT 套餐」页 + 侧边栏剩余用量组件
├── proxy-rust/            # Rust 本地转发代理
│   ├── Cargo.toml
│   ├── src/main.rs        # 代理实现（抄 CC Switch 的 Codex 协议细节）
│   └── gpt-plan-proxy.exe # 构建产物（目标 x86_64-pc-windows-gnu）
└── README.md
```

3. 修改 `index.ts` 后插件会自动热重载；修改 `ui/client.js` 后界面会立即生效；修改 `proxy-rust/src/main.rs` 后需重新构建代理（见下文「构建 Rust 代理」）。

---

## 登录

1. 左侧进入 **🤖 GPT 套餐**，点击 **「用 ChatGPT 账号登录」**。
2. 浏览器会打开 `auth.openai.com` 官方授权页，登录并同意授权。
3. 自动回调本机 `http://localhost:1455/auth/callback` 完成登录；若浏览器无法访问该地址，可复制地址栏里的完整回调地址（或只复制 `code`）粘贴到页面输入框。
4. 也可在终端用 Codex CLI 登录后，在页面点击 **「从 Codex CLI 导入」**，复用 `~/.codex/auth.json` 里的令牌。

说明：
- 需要当前网络出口位于 ChatGPT 支持的地区，否则授权页或换取令牌会返回 `unsupported_country_region_territory`。
- 登录凭证只保存在本机插件存储（`~/.meowcode/plugin-data/gpt-plan.json`）中。
- 令牌过期时自动使用 refresh_token 刷新；来源为 Codex CLI 时会同步回写 `auth.json`，两边共用同一份轮换令牌。

---

## 使用

### 方式 A：原生模型下拉直接对话

1. 「GPT 套餐」页点击 **「显示到原生「模型」下拉」**（已写入的显示「重新写入 / 更新模型」）。
2. **完全退出并重新打开 MeowCode**（宿主只在启动时读取覆盖层）。
3. 在输入框的「模型」下拉里选择 **GPT** 分组下的任意模型，正常对话即可；思考等级可在同一菜单里调整。

> 取消：页面点击 **「从下拉中移除」** 同样需要重启后生效。

### 方式 B：测试对话 / `gpt_ask`

- 在「GPT 套餐」页的「测试对话」里直接提问。
- 或让对话中的智能体调用 `gpt_ask` 工具。

### `/gpt` 命令

| 命令 | 说明 |
|---|---|
| `/gpt` | 查看登录状态、账号、套餐、默认模型、可用模型数与令牌有效期 |
| `/gpt models` | 列出当前套餐可用的全部 GPT 模型 |
| `/gpt login` | 重新发起浏览器登录并返回登录地址 |
| `/gpt logout` | 退出插件内的 GPT 套餐登录（不影响 Codex CLI） |

---

## 工作原理

```
MeowCode（原生模型下拉 / 会话）
        │  POST /v1/chat/completions 或 /v1/responses
        ▼
Rust 本地转发代理 127.0.0.1:18765（proxy-rust/gpt-plan-proxy.exe，由插件拉起）
        │  POST https://chatgpt.com/backend-api/codex/responses（reqwest，SSE）
        ▼
ChatGPT 套餐后端（OAuth Bearer + chatgpt-account-id）
```

- 提供商覆盖层：`%APPDATA%\MeowCode\agent\magpie.json`，写入 id 形如 `magpie/gpt-plan/<模型id>` 的条目，协议 `openai-responses`，`baseUrl` 指向本地转发服务；其他条目原样保留。
- 请求细节对齐 Codex 后端：`originator: codex_cli_rs`、稳定的 `session-id` / `thread-id`（按模型与对话前缀派生）、`prompt_cache_key`、`store: false`、`include: ["reasoning.encrypted_content"]`；`max_tokens` 映射为 `max_output_tokens`。
- 思考等级：`off` / 不传时不发送 `reasoning`；`max` → `xhigh`；其余按各模型支持的档位（low / medium / high / xhigh / max，部分模型接受 none）自动映射。
- 用量与重置卡：`GET /backend-api/wham/usage`、`GET /backend-api/wham/rate-limit-reset-credits`、`POST /backend-api/wham/rate-limit-reset-credits/consume`。

---

## 数据与文件

| 路径 | 说明 |
|---|---|
| `~/.meowcode/plugin-data/gpt-plan.json` | 插件存储：OAuth 令牌、默认设置、native 启用状态、最近代理请求日志 |
| `%APPDATA%\MeowCode\agent\magpie.json` | 提供商覆盖层（GPT 模型列表；由插件写入/移除） |
| `http://127.0.0.1:18765/__gptplan/version` | 本地代理诊断端点（版本号 + 最近请求日志） |
| `~/.codex/auth.json` | 可选：从 Codex CLI 导入登录 |

---

## 已知限制与注意事项

- **必须重启一次 MeowCode** 后 GPT 才能出现在原生模型下拉中（覆盖层只在启动时读取）。
- 转发服务随 MeowCode 运行，端口 `18765` 仅监听 `127.0.0.1`；需要 MeowCode 保持运行。
- 登录与接口受网络地区限制：网络出口不在 ChatGPT 支持地区时会返回 `unsupported_country_region_territory`。
- 重置卡兑换是**不可撤销**操作，会消耗重置卡；界面有二次确认。
- 思考等级可选档位由宿主对模型名的内置档案决定，代理层会把宿主发出的值映射为后端实测支持的值。
- DeepSeek 余额需要 MeowCode 中已配置带 API Key 的 DeepSeek 提供商；读不到时显示 `—` 和原因，不会显示成 0。
- 多轮超长上下文（1MB+）上游首字节可能需要 20–60 秒，期间代理会持续发心跳保持连接。

---

## 开发与排查

- 代理版本与最近请求日志：访问 `http://127.0.0.1:18765/__gptplan/version`。
- **构建 Rust 代理**（本机 `C:/Users/Cui/AppData/Local/Microsoft/WinGet/Packages/BrechtSanders.WinLibs.POSIX.UCRT_Microsoft.Winget.Source_8wekyb3d8bbwe/mingw64/bin/gcc.exe`）：

  ```bash
  cd proxy-rust
  export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=".../mingw64/bin/gcc.exe"
  export PATH=".../mingw64/bin:$PATH"
  cargo build --release
  cp target/release/gpt-plan-proxy.exe ./gpt-plan-proxy.exe
  ```

  代理版本号在 `proxy-rust/src/main.rs` 的 `NATIVE_VERSION` 与 `index.ts` 的 `NATIVE_PROXY_VERSION` 两处，需保持一致；不一致时插件会自动重启代理。
- 日志条目包含：时间、方法、路径、模型、是否流式、上游状态码、返回状态码、耗时、错误摘要。
- 常见问题：
  - **不响应**：先看代理日志是否收到请求、上游状态码与耗时；长上下文首字节慢属正常，心跳会保活。
  - **模型下拉没有 GPT**：确认已点击「显示到原生「模型」下拉」且已完全重启。
  - **登录失败**：`unsupported_country_region_territory` 表示当前网络出口地区不受支持。

---

## 许可

MIT

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/banner-light.svg" />
  <img alt="AGY Chrome Bridge" src="assets/banner-dark.svg" width="100%" />
</picture>

<br />
<br />

**让 Antigravity（AGY）直接操控你已登录的本机 Chrome —— 免重启、免调试端口、可视可控。**

<p>
  <a href="https://github.com/Xsw1m/agy-chrome-bridge/releases"><img src="https://img.shields.io/badge/version-v1.2.0-2563EB?style=flat-square" alt="Version" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-16A34A?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D18-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js >= 18" />
  <img src="https://img.shields.io/badge/chrome-Manifest%20V3-4285F4?style=flat-square&logo=googlechrome&logoColor=white" alt="Chrome MV3" />
  <img src="https://img.shields.io/badge/MCP-22%20Tools-6366F1?style=flat-square" alt="22 MCP Tools" />
  <img src="https://img.shields.io/badge/dependencies-zero-06B6D4?style=flat-square" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Linux-475569?style=flat-square" alt="macOS & Linux" />
</p>

<p>
  <a href="./README.md">English</a> &nbsp;·&nbsp; <strong>简体中文</strong>
</p>

<p>
  <a href="#动态演示">动态演示</a> &nbsp;·&nbsp;
  <a href="#为什么选择-agy-chrome-bridge">方案对比</a> &nbsp;·&nbsp;
  <a href="#核心能力">核心能力</a> &nbsp;·&nbsp;
  <a href="#架构一览">架构一览</a> &nbsp;·&nbsp;
  <a href="#快速开始">快速开始</a> &nbsp;·&nbsp;
  <a href="#22-个内置-mcp-工具">MCP 工具</a> &nbsp;·&nbsp;
  <a href="#安全与隐私模型">安全模型</a> &nbsp;·&nbsp;
  <a href="#常见问题">常见问题</a>
</p>

</div>

---

**AGY Chrome Bridge** 采用 **Chrome MV3 扩展 + Native Messaging + 鉴权 Unix Domain Socket + CDP（Chrome DevTools Protocol）** 架构，将 [Antigravity（AGY）](https://antigravity.google) 与你本机正在运行的 Chromium 浏览器无缝打通。

无需重启浏览器、无需附加 `--remote-debugging-port` 启动参数，天然复用本机 Chrome 已有的 Cookie、企业 SSO 与 2FA 登录态；同时通过彩色隔离标签组防止多会话撞车，并提供可随时一键中断的可视化接管 HUD。

---

## 动态演示

<div align="center">
  <img src="assets/demo.gif" alt="AGY Chrome Bridge 可视化 HUD 动态演示" width="100%" />
  <br />
  <sub>Closed Shadow DOM 实时 HUD：蓝色呼吸光框、虚拟小鼠标与点击涟漪、彩色隔离标签组（<code>AGY-a3f9</code> / <code>AGY:Work</code>）及底部一键 <strong>Stop Takeover</strong> 急停按钮。</sub>
</div>

---

## 为什么选择 AGY Chrome Bridge？

| 对比维度 | Headless Playwright / Puppeteer | `--remote-debugging-port` | **AGY Chrome Bridge** |
| :--- | :---: | :---: | :---: |
| 无需重启现有 Chrome | ❌ | ❌ | **✅ 零重启即连** |
| 复用真实 SSO / 2FA / Cookie | ❌ | ⚠️ 易失效 | **✅ 原生登录态** |
| 多 Agent 会话并发隔离 | ❌ | ❌ | **✅ 独立彩色标签组** |
| 可视化操作 HUD + 一键急停 | ❌ | ❌ | **✅ Closed Shadow DOM HUD** |
| Shadow DOM / 多层 `iframe` 穿透 | ⚠️ 需手写处理 | ⚠️ 需手写处理 | **✅ 自动生成 `@eN` 引用** |
| 零外部 npm 依赖 | ❌ | ❌ | **✅ 纯 Node.js ≥ 18 标准库** |
| 本机强鉴权通信 | ❌ | ❌ 暴露本地端口 | **✅ `0600` Socket + 32 字节密钥** |

---

## 核心能力

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🔐 真实登录态，零门槛复用</h3>
      基于 Chrome 官方 <strong>Native Messaging</strong> 通道直连，无需调试端口、无需新建空白 Profile，直接操作你已登录的内部系统、SaaS 后台与受 SSO/2FA 保护的网页应用。
    </td>
    <td width="50%" valign="top">
      <h3>🎯 可视化安全 HUD 与一键急停</h3>
      隔离运行于 <strong>Closed Shadow DOM</strong>（全屏 <code>pointer-events: none</code> 绝不遮挡网页）：四周蓝色呼吸光框、丝滑虚拟小鼠标、点击涟漪、目标高亮框、截屏自动隐身，底部悬浮红色 <strong>「停止接管」</strong> 按钮随时收回控制权。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧩 多会话并发隔离，互不撞车</h3>
      每个 AGY 对话进程自动分配唯一 <code>sessionId</code> 与专属彩色 Chrome 标签组（如 <code>AGY-a3f9</code>、<code>AGY:Work</code>），同标签页内置 CDP 串行锁，多对话并发操作互不串页。
    </td>
    <td width="50%" valign="top">
      <h3>🕳️ 复杂前端页面深度穿透</h3>
      <code>chrome_snapshot</code> 自动穿透 <strong>Open Shadow DOM</strong> 与多层同源 <code>&lt;iframe&gt;</code> 并换算顶层视口坐标；智能识别滑块（<code>role="slider"</code>）、<code>cursor: pointer</code> 自定义按钮、隐藏 <code>&lt;input type="file"&gt;</code> 与原生弹窗。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🛠️ 完整交互与 DevTools 能力</h3>
      提供 22 个标准 MCP 工具：支持点击、平滑拖拽、悬停菜单、React/Vue 表单填充、本地文件直传、长截图、Console/Network 响应体抓取，以及底层 <code>chrome_cdp_send</code> 逃生舱。
    </td>
    <td width="50%" valign="top">
      <h3>🪶 零外部依赖 · 100% 本地闭环</h3>
      纯 <strong>Node.js ≥ 18</strong> 标准库实现，零 <code>node_modules</code>。所有数据仅在本机流转，Unix Socket 限定当前用户（<code>0600</code>），每次调用均以恒定时间校验 32 字节随机 <code>.bridge-token</code>。
    </td>
  </tr>
</table>

---

## 架构一览

```mermaid
flowchart TB
    AGY["<b>Antigravity (AGY)</b><br/>22 个标准 MCP 工具 + 内置 Skill"]
    MCP["<b>mcp-server.mjs</b><br/>每个 AGY 对话分配独立 sessionId"]
    NH["<b>native-host.mjs</b><br/>Chrome Native Messaging（4 字节长度前缀帧）"]
    EXT["<b>AGY Chrome Bridge（MV3 扩展）</b><br/>chrome.debugger (CDP) · 隔离标签组 · Shadow DOM HUD"]
    TAB["<b>你已登录的本机浏览器标签页</b><br/>Chrome · Beta/Canary · Edge · Brave"]

    AGY -->|"stdio (MCP JSON-RPC)"| MCP
    MCP -->|"鉴权 Unix Socket (0600) + .bridge-token"| NH
    NH <-->|"stdin / stdout"| EXT
    EXT <-->|"CDP 串行锁 + 彩色标签组"| TAB

    style AGY fill:#1e3a8a,stroke:#3b82f6,color:#f8fafc
    style MCP fill:#1e293b,stroke:#475569,color:#f8fafc
    style NH fill:#1e293b,stroke:#475569,color:#f8fafc
    style EXT fill:#0f172a,stroke:#38bdf8,color:#f8fafc
    style TAB fill:#064e3b,stroke:#22c55e,color:#f8fafc
```

---

## 快速开始

> [!NOTE]
> **环境要求：** macOS 或 Linux、**Node.js ≥ 18**，以及 Chromium 内核浏览器（**Google Chrome**、Chrome Beta/Canary、Microsoft Edge 或 Brave）。

### 方式一：一键交给 AGY 自动安装（推荐）

> [!TIP]
> 直接把下面这段提示词复制发给你的 **Antigravity（AGY）**，它会自动完成克隆、密钥生成、Native Messaging 注册与校验：

```text
请帮我安装 AGY Chrome Bridge 插件，步骤如下：
1. 将仓库 https://github.com/Xsw1m/agy-chrome-bridge.git 克隆到 ~/.gemini/config/plugins/agy-chrome（如果目录已存在则拉取最新代码）；
2. 运行 bash ~/.gemini/config/plugins/agy-chrome/install.sh 完成本机 Token 生成、Chrome Native Messaging 注册和端到端测试；
3. 运行 agy plugin validate ~/.gemini/config/plugins/agy-chrome --strict 确认插件校验通过；
4. 完成后告诉我最后一步如何在 Chrome 的 chrome://extensions 加载扩展目录 ~/.gemini/config/plugins/agy-chrome/extension。
```

---

### 方式二：手动 2 步安装

#### 第 1 步：克隆并执行安装脚本

```bash
git clone https://github.com/Xsw1m/agy-chrome-bridge.git ~/.gemini/config/plugins/agy-chrome
bash ~/.gemini/config/plugins/agy-chrome/install.sh
```

脚本会自动完成：
- 生成本机专属 32 字节随机鉴权密钥 `.bridge-token`（`0600` 权限，不进入 Git）；
- 为本机已安装的 Chrome（及 Beta / Canary / Edge / Brave）注册 Native Messaging 清单；
- 运行 22 个 MCP 工具的端到端自检测试。

#### 第 2 步：在 Chrome 加载扩展（仅需 1 次）

1. 在本机 Chrome 地址栏打开 `chrome://extensions`
2. 开启右上角的 **「开发者模式」**
3. 点击左上角 **「加载已解压的扩展程序」**，选择目录：
   ```text
   ~/.gemini/config/plugins/agy-chrome/extension
   ```
4. 扩展图标亮起绿色 **`ON`** 徽标即表示连接成功！

#### 后续升级

```bash
cd ~/.gemini/config/plugins/agy-chrome && git pull && bash install.sh
```
然后在 `chrome://extensions` 中点击 **AGY Chrome Bridge** 卡片的 **刷新（`↻`）** 按钮即可。

---

## 实战示例 Prompt

安装完成后，你可以直接这样指挥 Antigravity：

- *「检查 AGY Chrome Bridge 连接状态，并列出我当前 Chrome 打开的所有标签页。」*
- *「在名为 `Work` 的隔离标签组里打开公司后台页面，读取待审批列表并帮我汇总要点。」*
- *「接管我已登录的业务后台标签页，上传本地文件 `/Users/me/report.pdf`，填写表单并在点提交前向我确认。」*
- *「帮我查看当前 localhost 页面的 Console 报错和失败的 `/api/*` 接口响应体。」*

---

## 22 个内置 MCP 工具

内置 3 大类共 **22 个标准 MCP 工具**，并配套 `agy-chrome` Skill 引导 Agent 高效协作：

| 类别 | 数量 | 工具列表 |
| :--- | :---: | :--- |
| **会话与标签页管理** | 6 | `chrome_status` · `chrome_list_tabs` · `chrome_open_tab` · `chrome_attach_tab` · `chrome_close_tab` · `chrome_close_session` |
| **页面感知与交互** | 12 | `chrome_snapshot` · `chrome_click` · `chrome_hover` · `chrome_drag` · `chrome_select` · `chrome_handle_dialog` · `chrome_fill` · `chrome_press_key` · `chrome_upload_file` · `chrome_scroll` · `chrome_wait` · `chrome_screenshot` |
| **DevTools / 底层 CDP** | 4 | `chrome_evaluate` · `chrome_console_logs` · `chrome_network_logs` · `chrome_cdp_send` |

<details>
<summary><strong>📖 展开查看 22 个工具完整说明</strong></summary>

#### 会话与标签页管理
| 工具名 | 功能说明 |
| :--- | :--- |
| `chrome_status` | 查看桥接状态、当前 `sessionId`、活跃 AGY 标签组、已附加标签页及待处理弹窗。 |
| `chrome_list_tabs` | 列出本机 Chrome 所有标签页，标注 `groupTitle`、`isMySession` 与 `pendingDialog`。 |
| `chrome_open_tab` | 在本会话隔离标签组中打开网页（支持自定义 `groupName`，默认后台打开不抢焦点）。 |
| `chrome_attach_tab` | 附加 CDP 调试器到已有登录标签页，可选将其移入本会话标签组。 |
| `chrome_close_tab` | 断开调试并关闭指定 `tabId` 的标签页。 |
| `chrome_close_session` | 仅关闭**当前会话**标签组内的页面，不影响个人标签页及其他并发 AGY 对话。 |

#### 页面感知与交互
| 工具名 | 功能说明 |
| :--- | :--- |
| `chrome_snapshot` | 生成结构化 `@e1, @e2, ...` 可交互元素快照，自动穿透 Open Shadow DOM 与同源 `iframe`，识别滑块、`cursor:pointer` 组件与隐藏 `<input type="file">`。 |
| `chrome_click` | 通过真实 CDP 鼠标事件点击（支持左/右/中键、单/双击），支持 `@ref`、CSS 选择器或 `(x, y)` 坐标。 |
| `chrome_hover` | 移动鼠标悬停到目标元素，触发悬停菜单、Tooltip 或隐藏操作栏。 |
| `chrome_drag` | 基于插值 CDP 鼠标事件的平滑拖拽，适配滑块、排序列表、看板与 Canvas。 |
| `chrome_select` | 按 `value` 或可见文本 `label` 选择原生 `<select>` 下拉选项。 |
| `chrome_handle_dialog` | 确认或取消阻塞页面的原生 `alert` / `confirm` / `prompt` / `beforeunload` 弹窗。 |
| `chrome_fill` | 向输入框、文本域或 `contenteditable` 填充文本（兼容 React/Vue，支持填充后自动回车提交）。 |
| `chrome_press_key` | 发送 CDP 键盘按键（`Enter`、`Escape`、`Tab`、方向键等），支持组合修饰键。 |
| `chrome_upload_file` | 通过 `DOM.setFileInputFiles` 直接上传一个或多个本地文件（兼容隐藏文件控件）。 |
| `chrome_scroll` | 向上、向下、置顶或置底滚动页面视口。 |
| `chrome_wait` | 等待 CSS 选择器（含 Shadow DOM / `iframe`）、可见文本、URL 子串或固定毫秒数。 |
| `chrome_screenshot` | 通过 CDP 截取视口或全页 PNG/JPEG（截图时自动隐藏 HUD，支持指定 `savePath` 保存）。 |

#### DevTools / 底层 CDP
| 工具名 | 功能说明 |
| :--- | :--- |
| `chrome_evaluate` | 通过 `Runtime.evaluate` 在页面上下文执行 JavaScript 表达式。 |
| `chrome_console_logs` | 读取附加调试器以来捕获的 Console 日志与未捕获异常。 |
| `chrome_network_logs` | 查看网络请求列表（支持 URL 过滤），或通过 `getBodyRequestId` 拉取响应体。 |
| `chrome_cdp_send` | 原生 Chrome DevTools Protocol 逃生舱，可直发任意 CDP 命令。 |

</details>

---

## 安全与隐私模型

| 防护层级 | 实现机制 |
| :--- | :--- |
| **100% 本地通信** | 所有指令与页面数据仅在本机 `Chrome ↔ Native Messaging ↔ Unix Socket ↔ AGY` 之间流转，不经过任何第三方中转服务器，无任何遥测。 |
| **文件系统权限隔离** | Socket 目录 `/tmp/agy-chrome-bridge-<uid>` 权限为 `0700`，Socket 文件 `bridge.sock` 权限为 `0600`，仅当前系统用户可访问。 |
| **本机随机密钥鉴权** | 每次本地调用均以恒定时间比对 32 字节随机 `.bridge-token`（`0600` 权限，已加入 `.gitignore`）。 |
| **扩展来源绑定** | Native Messaging Host 清单将 `allowed_origins` 严格锁定为本扩展固定 MV3 ID（`idbkkbcohbiajbgclohckpbaofelbboo`）。 |
| **随时人工接管中断** | 任意受控页面底部的红色 **「停止接管」** 按钮或扩展弹窗的 **「断开调试」** 按钮，均可立刻终止 CDP 会话。 |

---

## 项目结构

<details>
<summary><strong>📁 展开查看目录结构</strong></summary>

```text
agy-chrome-bridge/
├── extension/              # Chrome Manifest V3 扩展
│   ├── manifest.json       # MV3 清单（固定扩展 ID 公钥）
│   ├── background.js       # Service Worker：Native Messaging + CDP + 标签组隔离
│   ├── hud.js              # Closed Shadow DOM 可视化虚拟鼠标与急停胶囊
│   ├── popup.html / .js    # 状态弹窗、HUD 动效开关与一键断开
│   └── icons/              # 扩展图标（16 / 48 / 128）
├── server/                 # 纯 Node.js (>=18) 零依赖桥接服务
│   ├── mcp-server.mjs      # stdio MCP 服务端（暴露 22 个 Chrome 工具）
│   ├── native-host.mjs     # Chrome Native Messaging 宿主与 Unix Socket 服务
│   ├── bootstrap.mjs       # 自动生成 .bridge-token 并注册浏览器清单
│   └── *.sh                # 自动探测 Node 路径的启动脚本（支持 nvm/volta/fnm/homebrew）
├── skills/agy-chrome/      # 内置 Antigravity SKILL.md 协作规范
├── test/verify-bridge.mjs  # 22 个工具的端到端自动化验证脚本
├── assets/                 # 项目 Logo 与深/浅色自适应 README Banner
├── install.sh              # 一键安装与自检脚本
├── plugin.json             # Antigravity 插件元信息清单
└── mcp_config.json         # MCP 服务配置
```

</details>

---

## 常见问题

<details>
<summary><strong>每次调用不同工具都会弹窗问「始终允许」，怎么一次性全部放行？</strong></summary>

在 Antigravity 默认的 **Request Review** 或 **Auto** 权限预设下，MCP 工具默认按单个工具粒度在首次调用时询问。要一次性放行 `agy-chrome` 的全部 22 个工具，请打开 **设置 → 权限 → MCP 工具**，点击右上角 **添加**，选择 **允许** 并填入：

```text
agy-chrome_agy-chrome/*
```

<p>
  <img src="assets/mcp-allowlist-guide.png" alt="Antigravity MCP 工具批量放行配图：设置 -> 常规 -> 工具权限 -> MCP 工具 -> 允许 agy-chrome_agy-chrome/*" width="760" />
</p>

*（注意：在「MCP 工具」专属页里不需要外层 `mcp(...)` 包裹；如果通过策略表达式配置，则写作 `mcp(agy-chrome_agy-chrome/*)`。）*

> **进阶建议**：Antigravity 规则优先级为 **拒绝（Deny） > 询问（Ask） > 允许（Allow）**。如果你希望普通浏览/点击免弹窗，但对上传本地文件、执行页面 JS 或底层 CDP 仍保留确认弹窗，可在同一页追加以下条目并设为 **询问**：
> ```text
> agy-chrome_agy-chrome/chrome_upload_file
> agy-chrome_agy-chrome/chrome_evaluate
> agy-chrome_agy-chrome/chrome_cdp_send
> ```

</details>

<details>
<summary><strong>扩展图标没有显示绿色 <code>ON</code> 徽标怎么办？</strong></summary>

1. 确认已完整执行 `bash ~/.gemini/config/plugins/agy-chrome/install.sh` 且测试通过。
2. 点击 Chrome 工具栏上的 **AGY Chrome Bridge** 图标并点击 **「重新连接」**，或在 `chrome://extensions` 中刷新该扩展卡片。
3. 确认本机已安装 Node.js `>= 18`（启动脚本会自动查找 `PATH`、`nvm`、`volta`、`fnm` 与 Homebrew 路径）。

</details>

<details>
<summary><strong>可以关闭页面四周的蓝色边框和小鼠标动效吗？</strong></summary>

可以。点击 Chrome 工具栏的 **AGY Chrome Bridge** 扩展图标，在弹窗里一键关闭 HUD 动效即可。此外，调用 `chrome_screenshot` 截屏时 HUD 会自动隐身，不会污染截图画面。

</details>

<details>
<summary><strong>除了 Chrome，还支持 Edge 或 Brave 吗？</strong></summary>

支持。在 macOS 上，`bootstrap.mjs` 会自动检测并为 **Google Chrome**、**Chrome Beta**、**Chrome Canary**、**Microsoft Edge** 和 **Brave** 注册 Native Messaging 清单；在 Linux 上支持 **Chrome**、**Chromium** 与 **Edge**。

</details>

<details>
<summary><strong>多个 Antigravity 对话同时操作浏览器会互相干扰吗？</strong></summary>

不会。每个 MCP 服务进程都会分配独立的 `sessionId` 并创建专属彩色标签组，未指定 `tabId` 的操作只作用于当前会话自己的标签组，且同一标签页内置 CDP 串行锁。

</details>

---

## License

基于 [MIT License](./LICENSE) 开源。

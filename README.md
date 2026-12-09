<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/banner-light.svg" />
  <img alt="AGY Chrome Bridge" src="assets/banner-dark.svg" width="100%" />
</picture>

<br />
<br />

**Let Antigravity (AGY) operate your real, signed-in local Chrome — zero restart, zero debug port, full visual control.**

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
  <strong>English</strong> &nbsp;·&nbsp; <a href="./README_CN.md">简体中文</a>
</p>

<p>
  <a href="#live-hud-demo">Demo</a> &nbsp;·&nbsp;
  <a href="#why-agy-chrome-bridge">Why AGY Chrome</a> &nbsp;·&nbsp;
  <a href="#key-capabilities">Capabilities</a> &nbsp;·&nbsp;
  <a href="#architecture">Architecture</a> &nbsp;·&nbsp;
  <a href="#quick-start">Quick Start</a> &nbsp;·&nbsp;
  <a href="#mcp-tool-reference">22 MCP Tools</a> &nbsp;·&nbsp;
  <a href="#security-model">Security</a> &nbsp;·&nbsp;
  <a href="#faq">FAQ</a>
</p>

</div>

---

**AGY Chrome Bridge** connects [Antigravity (AGY)](https://antigravity.google) directly to your running local Chromium browser through a **Chrome MV3 Extension + Native Messaging + Authenticated Unix Domain Socket + Chrome DevTools Protocol (CDP)** pipeline.

Unlike headless browser bots or `--remote-debugging-port` hacks, it works inside the browser you are already signed into — reusing corporate SSO, 2FA sessions, cookies, and extensions — while keeping concurrent agent sessions cleanly isolated in colored Chrome Tab Groups with a real-time visual HUD and a one-click emergency stop.

---

## Live HUD Demo

<div align="center">
  <img src="assets/demo.gif" alt="AGY Chrome Bridge Live HUD Demo — Tab Group isolation, chrome_fill, chrome_upload_file, chrome_click, and emergency Stop HUD" width="100%" />
  <br />
  <sub>Real-time Closed Shadow DOM HUD: breathing border, virtual cursor &amp; click ripples, colored Tab Group isolation (<code>AGY-a3f9</code> / <code>AGY:Work</code>), and one-click <strong>Stop Takeover</strong>.</sub>
</div>

---

## Why AGY Chrome Bridge?

| Capability | Headless Playwright / Puppeteer | `--remote-debugging-port` | **AGY Chrome Bridge** |
| :--- | :---: | :---: | :---: |
| Works without restarting your Chrome | ❌ | ❌ | **✅ Zero restart** |
| Reuses existing SSO, 2FA & Cookies | ❌ | ⚠️ Fragile | **✅ Native session** |
| Multi-agent Tab Group isolation | ❌ | ❌ | **✅ Per-session colored groups** |
| Live visual HUD + emergency **Stop** button | ❌ | ❌ | **✅ Closed Shadow DOM HUD** |
| Shadow DOM & multi-layer `iframe` penetration | ⚠️ Manual | ⚠️ Manual | **✅ Automatic `@eN` refs** |
| Zero external npm dependencies | ❌ | ❌ | **✅ Pure Node.js ≥ 18** |
| Per-machine authenticated local IPC | ❌ | ❌ Open TCP port | **✅ `0600` Socket + 32B Token** |

---

## Key Capabilities

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🔐 Real Logins, Zero Friction</h3>
      Bridges through Chrome's official <strong>Native Messaging</strong> channel — no debugging flags, no separate profile, no re-authenticating behind corporate SSO, Okta, or 2FA portals.
    </td>
    <td width="50%" valign="top">
      <h3>🎯 Interactive Visual HUD &amp; Kill Switch</h3>
      Injected into an isolated <strong>Closed Shadow DOM</strong> (<code>pointer-events: none</code>): luminous breathing border, smooth virtual cursor, click ripples, target glow boxes, auto-hide during screenshots, and a floating red <strong>Stop</strong> button to reclaim control instantly.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧩 Multi-Session Tab Group Isolation</h3>
      Every Antigravity conversation receives a unique <code>sessionId</code> and its own colored Chrome Tab Group (e.g., <code>AGY-a3f9</code>, <code>AGY:Work</code>), plus a per-tab CDP execution lock — run parallel agents without tab collisions.
    </td>
    <td width="50%" valign="top">
      <h3>🕳️ Deep DOM &amp; Complex UI Penetration</h3>
      <code>chrome_snapshot</code> traverses <strong>Open Shadow DOM</strong> and nested same-origin <code>&lt;iframe&gt;</code>s with automatic top-viewport coordinate projection, detecting <code>role="slider"</code>, <code>cursor: pointer</code> controls, hidden <code>&lt;input type="file"&gt;</code>, and native JS dialogs.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🛠️ Full CDP &amp; DevTools Inspection</h3>
      22 purpose-built MCP tools covering clicks, smooth drags, hovers, React/Vue-safe inputs, local file uploads, full-page screenshots, live Console &amp; Network body inspection, plus a raw <code>chrome_cdp_send</code> escape hatch.
    </td>
    <td width="50%" valign="top">
      <h3>🪶 Zero Dependencies &amp; Local-Only Security</h3>
      Built exclusively with <strong>Node.js ≥ 18</strong> standard libraries — zero <code>node_modules</code>. All traffic stays strictly on-device over a <code>0600</code> Unix socket verified with constant-time 32-byte token comparison.
    </td>
  </tr>
</table>

---

## Architecture

```mermaid
flowchart TB
    AGY["<b>Antigravity (AGY)</b><br/>22 MCP Tools + Built-in Skill"]
    MCP["<b>mcp-server.mjs</b><br/>Isolated sessionId per conversation"]
    NH["<b>native-host.mjs</b><br/>Chrome Native Messaging (4-byte length-prefixed frames)"]
    EXT["<b>AGY Chrome Bridge (MV3 Extension)</b><br/>chrome.debugger (CDP) · Colored Tab Groups · Closed Shadow DOM HUD"]
    TAB["<b>Your Signed-In Local Browser Tabs</b><br/>Chrome · Chrome Beta/Canary · Edge · Brave"]

    AGY -->|"stdio (MCP JSON-RPC)"| MCP
    MCP -->|"Unix Socket (0600) + .bridge-token"| NH
    NH <-->|"stdin / stdout"| EXT
    EXT <-->|"CDP + Tab Group Isolation"| TAB

    style AGY fill:#1e3a8a,stroke:#3b82f6,color:#f8fafc
    style MCP fill:#1e293b,stroke:#475569,color:#f8fafc
    style NH fill:#1e293b,stroke:#475569,color:#f8fafc
    style EXT fill:#0f172a,stroke:#38bdf8,color:#f8fafc
    style TAB fill:#064e3b,stroke:#22c55e,color:#f8fafc
```

---

## Quick Start

> [!NOTE]
> **Requirements:** macOS or Linux, **Node.js ≥ 18**, and a Chromium-based browser (**Google Chrome**, Chrome Beta/Canary, Microsoft Edge, or Brave).

### Option 1: One-Prompt Install via Antigravity (Recommended)

> [!TIP]
> Copy and paste this prompt directly into **Antigravity (AGY)** — it will clone, bootstrap, verify, and validate the plugin automatically:

```text
Please install the AGY Chrome Bridge plugin for me:
1. Clone https://github.com/Xsw1m/agy-chrome-bridge.git into ~/.gemini/config/plugins/agy-chrome (or git pull if it already exists);
2. Run bash ~/.gemini/config/plugins/agy-chrome/install.sh to generate the local auth token, register Chrome Native Messaging, and pass the end-to-end verification tests;
3. Run agy plugin validate ~/.gemini/config/plugins/agy-chrome --strict to confirm the plugin passes validation;
4. Let me know once done so I can complete the final step of loading ~/.gemini/config/plugins/agy-chrome/extension in chrome://extensions.
```

---

### Option 2: Manual 2-Step Install

#### Step 1 — Clone & run the installer

```bash
git clone https://github.com/Xsw1m/agy-chrome-bridge.git ~/.gemini/config/plugins/agy-chrome
bash ~/.gemini/config/plugins/agy-chrome/install.sh
```

The installer automatically:
- Generates a per-machine 32-byte random `.bridge-token` (`0600` permissions, never committed to Git)
- Registers the Native Messaging host (`com.agy.chrome_bridge`) for Chrome (plus detected Beta / Canary / Edge / Brave installs)
- Runs the full 22-tool end-to-end bridge verification suite

#### Step 2 — Load the unpacked extension in Chrome (one-time)

1. Open `chrome://extensions` in your Chrome browser
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked** (top-left) and select:
   ```text
   ~/.gemini/config/plugins/agy-chrome/extension
   ```
4. Once the extension icon displays a green **`ON`** badge, you're live!

#### Upgrading

```bash
cd ~/.gemini/config/plugins/agy-chrome && git pull && bash install.sh
```
Then click the **Reload (`↻`)** icon on the **AGY Chrome Bridge** card in `chrome://extensions`.

---

## Try These Prompts in Antigravity

Once connected, just ask Antigravity naturally:

- *"Check my AGY Chrome Bridge status and list all currently open Chrome tabs."*
- *"Open our internal admin dashboard in a dedicated `Work` tab group, inspect the page, and summarize pending approvals."*
- *"Attach to my signed-in CRM tab, upload `/Users/me/report.pdf`, fill out the release notes, and wait for my confirmation before clicking Submit."*
- *"Inspect the Console errors and failed `/api/*` network response bodies on my current localhost tab."*

---

## MCP Tool Reference

AGY Chrome Bridge exposes **22 standard MCP tools** organized into 3 layers, paired with an included `agy-chrome` skill for optimal agent workflows:

| Category | Count | Tools |
| :--- | :---: | :--- |
| **Session & Tab Management** | 6 | `chrome_status` · `chrome_list_tabs` · `chrome_open_tab` · `chrome_attach_tab` · `chrome_close_tab` · `chrome_close_session` |
| **Perception & Interaction** | 12 | `chrome_snapshot` · `chrome_click` · `chrome_hover` · `chrome_drag` · `chrome_select` · `chrome_handle_dialog` · `chrome_fill` · `chrome_press_key` · `chrome_upload_file` · `chrome_scroll` · `chrome_wait` · `chrome_screenshot` |
| **DevTools & Raw CDP** | 4 | `chrome_evaluate` · `chrome_console_logs` · `chrome_network_logs` · `chrome_cdp_send` |

<details>
<summary><strong>📖 View full 22-tool specification</strong></summary>

#### Session & Tab Management
| Tool | Description |
| :--- | :--- |
| `chrome_status` | Inspect bridge connectivity, active `sessionId`, AGY Tab Groups, attached tabs, and pending JS dialogs. |
| `chrome_list_tabs` | List open Chrome tabs with `tabId`, `title`, `url`, `groupTitle`, `isMySession`, and dialog states. |
| `chrome_open_tab` | Open a URL in this session's isolated Tab Group (optional `groupName`, defaults to non-focus-stealing `active: false`). |
| `chrome_attach_tab` | Attach CDP debugger to an existing signed-in tab and optionally move it into this session's Tab Group. |
| `chrome_close_tab` | Detach debugger and close a specific tab by `tabId`. |
| `chrome_close_session` | Close all tabs belonging **only** to this session's Tab Group without touching personal tabs or other agents. |

#### Perception & Interaction
| Tool | Description |
| :--- | :--- |
| `chrome_snapshot` | Capture structured `@e1, @e2, ...` interactive DOM refs across Open Shadow DOM & same-origin `iframe`s, including sliders, `cursor:pointer` elements, and hidden `<input type="file">`. |
| `chrome_click` | Dispatch real CDP mouse clicks (left/right/middle, single/double) by `@ref`, CSS selector, or `(x, y)`. |
| `chrome_hover` | Move cursor over an element via CDP to open hover menus, tooltips, or reveal hidden controls. |
| `chrome_drag` | Smooth interpolated CDP drag-and-drop for sliders, sortable lists, Kanban boards, and canvas widgets. |
| `chrome_select` | Select an option in a native `<select>` element by `value` or visible `label`. |
| `chrome_handle_dialog` | Accept or dismiss blocking native `alert`, `confirm`, `prompt`, or `beforeunload` dialogs. |
| `chrome_fill` | Fill text into inputs, textareas, or `contenteditable` elements (React/Vue compatible, optional Enter submit). |
| `chrome_press_key` | Dispatch CDP keyboard events (`Enter`, `Escape`, `Tab`, arrows, etc.) with optional modifier bitmasks. |
| `chrome_upload_file` | Upload one or more local files directly via `DOM.setFileInputFiles` (works on hidden file inputs). |
| `chrome_scroll` | Scroll viewport `up`, `down`, `top`, or `bottom` by configurable pixel deltas. |
| `chrome_wait` | Wait for a CSS selector (including Shadow DOM / `iframe`s), visible text, URL substring, or fixed delay. |
| `chrome_screenshot` | Capture viewport or `fullPage` PNG/JPEG via CDP (HUD hides automatically during capture; supports `savePath`). |

#### DevTools & Raw CDP
| Tool | Description |
| :--- | :--- |
| `chrome_evaluate` | Execute JavaScript expressions inside the page context via `Runtime.evaluate`. |
| `chrome_console_logs` | Read console outputs and uncaught page exceptions captured since attach. |
| `chrome_network_logs` | Inspect captured network requests (with URL filtering) or fetch full response bodies via `getBodyRequestId`. |
| `chrome_cdp_send` | Raw Chrome DevTools Protocol escape hatch for invoking any CDP method directly. |

</details>

---

## Security Model

| Layer | Protection Mechanism |
| :--- | :--- |
| **100% Local Transport** | All traffic flows strictly inside your machine (`Chrome ↔ Native Messaging ↔ Unix Socket ↔ AGY`). Zero cloud relays, zero telemetry. |
| **Filesystem Isolation** | Socket directory `/tmp/agy-chrome-bridge-<uid>` is locked to `0700`; socket file `bridge.sock` is locked to `0600` (current OS user only). |
| **Per-Machine Token Auth** | Every IPC request verifies a 32-byte random `.bridge-token` (`0600`, excluded via `.gitignore`) using constant-time comparison. |
| **Extension Origin Pinning** | Native Messaging host manifest pins `allowed_origins` strictly to this extension's deterministic MV3 key ID (`idbkkbcohbiajbgclohckpbaofelbboo`). |
| **Human-in-the-Loop Kill Switch** | Click the floating red **Stop** button on any controlled page — or **Disconnect** in the extension popup — to immediately detach CDP. |

---

## Project Structure

<details>
<summary><strong>📁 Expand directory layout</strong></summary>

```text
agy-chrome-bridge/
├── extension/              # Chrome Manifest V3 extension
│   ├── manifest.json       # MV3 manifest with deterministic extension key
│   ├── background.js       # Service worker: Native Messaging + CDP + Tab Groups
│   ├── hud.js              # Isolated Closed Shadow DOM visual cursor & Stop HUD
│   ├── popup.html / .js    # Status popup, HUD animation toggle & disconnect control
│   └── icons/              # Extension icons (16 / 48 / 128)
├── server/                 # Pure Node.js (>=18) zero-dependency bridge
│   ├── mcp-server.mjs      # Stdio MCP server exposing 22 Chrome tools
│   ├── native-host.mjs     # Chrome Native Messaging host & Unix Socket server
│   ├── bootstrap.mjs       # Auto-generates .bridge-token & registers browser manifests
│   └── *.sh                # Node-resolving launcher wrappers (nvm/volta/fnm/homebrew)
├── skills/agy-chrome/      # Built-in Antigravity SKILL.md workflow instructions
├── test/verify-bridge.mjs  # End-to-end 22-tool verification harness
├── assets/                 # Logo & adaptive dark/light README banners
├── install.sh              # One-command installer & self-test script
├── plugin.json             # Antigravity plugin manifest
└── mcp_config.json         # MCP server configuration
```

</details>

---

## FAQ

<details>
<summary><strong>How do I approve all 22 MCP tools at once instead of clicking "Always Allow" for each tool?</strong></summary>

Under Antigravity's default **Request Review** or **Auto** permission presets, MCP tools prompt for approval individually on first use. To allow all 22 `agy-chrome` tools at once, open **Settings → General → Global Permissions → MCP Tools**, click **Add**, select **Allow**, and enter:

```text
agy-chrome_agy-chrome/*
```

<p>
  <img src="assets/mcp-allowlist-guide.png" alt="Antigravity MCP Tools allowlist guide: Settings -> General -> Tool Permissions -> MCP Tools -> Allow agy-chrome_agy-chrome/*" width="760" />
</p>

*(If editing raw policy rules rather than the **MCP Tools** sub-page, use the full resource syntax `mcp(agy-chrome_agy-chrome/*)`.)*

> **Tip:** Antigravity evaluates rules in **Deny > Ask > Allow** order. If you still want confirmation prompts for sensitive operations (such as uploading local files, evaluating JS, or sending raw CDP commands), add these entries set to **Ask** in the same **MCP Tools** list:
> ```text
> agy-chrome_agy-chrome/chrome_upload_file
> agy-chrome_agy-chrome/chrome_evaluate
> agy-chrome_agy-chrome/chrome_cdp_send
> ```

</details>

<details>
<summary><strong>Extension icon does not show the green <code>ON</code> badge?</strong></summary>

1. Verify `bash ~/.gemini/config/plugins/agy-chrome/install.sh` completed without errors.
2. Click the **AGY Chrome Bridge** extension icon in Chrome and click **重新连接 (Reconnect)**, or reload the extension card in `chrome://extensions`.
3. Ensure Node.js `>= 18` is installed (the launcher auto-detects `PATH`, `nvm`, `volta`, `fnm`, and Homebrew paths).

</details>

<details>
<summary><strong>Can I disable the glowing border and virtual cursor animations?</strong></summary>

Yes! Click the **AGY Chrome Bridge** extension icon in Chrome's toolbar to toggle visual HUD animations off at any time. The HUD also hides automatically whenever `chrome_screenshot` captures a page.

</details>

<details>
<summary><strong>Does it work with Edge, Brave, or Chrome Canary?</strong></summary>

Yes. On macOS, `bootstrap.mjs` automatically registers Native Messaging manifests for **Google Chrome**, **Chrome Beta**, **Chrome Canary**, **Microsoft Edge**, and **Brave** (whichever are installed). On Linux, it registers **Chrome**, **Chromium**, and **Edge**.

</details>

<details>
<summary><strong>Can multiple Antigravity conversations control Chrome at the same time?</strong></summary>

Yes. Each MCP server process gets a distinct `sessionId` and manages its own colored Chrome Tab Group. Calls without an explicit `tabId` operate strictly within that conversation's own group, and per-tab CDP locks prevent concurrent command races.

</details>

---

## License

Released under the [MIT License](./LICENSE).

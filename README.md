# AGY Chrome Bridge

**让 Antigravity（AGY）直接操控你已登录的本机 Google Chrome 浏览器。**

采用与现代桌面 Agent 同款的 **Chrome MV3 扩展 + Native Messaging + 鉴权 Unix Domain Socket + CDP（Chrome DevTools Protocol）** 架构：无需重启 Chrome、无需开启 `--remote-debugging-port`，天然复用你本机 Chrome 的 Cookie、SSO、2FA 登录态，并配有可视化小鼠标 HUD 与多会话独立标签组隔离。

---

## 核心功能亮点

- **免调试端口复用真实登录态**：通过 Chrome 官方 Native Messaging 机制桥接，直接操作你已登录的内部系统、SaaS 后台与网页应用。
- **可视化操作 HUD（带「停止接管」应急按钮）**：
  - 隔离在 Closed Shadow DOM 中，全屏 `pointer-events: none` 绝不遮挡网页点击；
  - 四周蓝色流光呼吸边框 + 常显半透明虚拟小鼠标（操作时高亮丝滑移动、点击涟漪、目标元素发光高亮框）；
  - 底部磨砂动作胶囊实时提示当前动作，点击红色 **「停止接管」** 随时立刻中断调试并收回控制权；
  - 截屏前自动隐身，扩展弹窗内可一键关闭动效。
- **多会话并发隔离，互不撞车**：每个 AGY 对话进程自动分配唯一 `sessionId` 和专属彩色 Chrome 标签组（如 `AGY-a3f9`、`AGY:Work`），并发操浏览器互不串页；同标签页内置 CDP 串行锁。
- **复杂页面穿透与高级交互**：
  - 穿透 **Open Shadow DOM** 与多层同源 **`iframe`**，自动换算顶层视口坐标；
  - 智能识别滑块（`role="slider"`）、`cursor: pointer` 自定义点击组件、隐藏 `<input type="file">`（支持直接上传本地文件）；
  - 支持 `hover` 悬停菜单、`drag` 平滑拖拽、`select` 下拉选择，以及自动捕获并处理浏览器原生 `alert / confirm / prompt` 弹窗。
- **零外部依赖、安全可控**：纯 Node.js（≥ 18）标准库实现；Unix Socket 仅当前用户可读写（`0600`），每次本地通信校验随机 32 字节本机 Token（`.bridge-token`，不进入 Git）。

---

## 架构一览

```text
Antigravity (AGY)
   │  stdio MCP（22 个标准工具 + 内置 Skill）
   ▼
mcp-server.mjs（每个 AGY 会话独立 sessionId）
   │  鉴权 Unix Domain Socket（0600 + 随机 .bridge-token）
   ▼
native-host.mjs（Chrome Native Messaging 4 字节长度前缀帧）
   │  stdin / stdout
   ▼
AGY Chrome Bridge 扩展（MV3：chrome.debugger / CDP + 独立 Tab Group + Shadow DOM HUD）
   │
   ▼
你已登录的本机 Chrome 标签页（支持 Chrome / Edge / Brave）
```

---

## 方式一：一键交给 AGY 自动安装（推荐）

直接把下面这段提示词复制发给你的 **Antigravity（AGY）**：

```text
请帮我安装 AGY Chrome Bridge 插件，步骤如下：
1. 将仓库 https://github.com/Xsw1m/agy-chrome-bridge.git 克隆到 ~/.gemini/config/plugins/agy-chrome（如果目录已存在则拉取最新代码）；
2. 运行 bash ~/.gemini/config/plugins/agy-chrome/install.sh 完成本机 Token 生成、Chrome Native Messaging 注册和端到端测试；
3. 运行 agy plugin validate ~/.gemini/config/plugins/agy-chrome --strict 确认插件校验通过；
4. 完成后告诉我最后一步如何在 Chrome 的 chrome://extensions 加载扩展目录 ~/.gemini/config/plugins/agy-chrome/extension。
```

AGY 跑完后，你只需在 Chrome 里点一次「加载已解压的扩展程序」即可！

---

## 方式二：手动 2 步安装

### 第 1 步：克隆并执行安装脚本

```bash
git clone https://github.com/Xsw1m/agy-chrome-bridge.git ~/.gemini/config/plugins/agy-chrome
bash ~/.gemini/config/plugins/agy-chrome/install.sh
```

脚本会自动完成：
- 生成本机专属随机鉴权密钥 `.bridge-token`（`0600` 权限）；
- 注册本机 Chrome（以及已安装的 Edge / Brave）Native Messaging 清单；
- 运行 22 个 MCP 工具的端到端自检测试。

### 第 2 步：在 Chrome 加载扩展（仅需做 1 次）

1. 在本机 Chrome 地址栏打开 `chrome://extensions`
2. 开启右上角的 **「开发者模式」**
3. 点击左上角 **「加载已解压的扩展程序」**，选择目录：
   ```text
   ~/.gemini/config/plugins/agy-chrome/extension
   ```
4. 扩展图标亮起绿色 **`ON`** 徽标即表示连接成功！

> **后续升级**：执行 `cd ~/.gemini/config/plugins/agy-chrome && git pull && bash install.sh`，然后在 `chrome://extensions` 里点一下 **AGY Chrome Bridge** 卡片的 **刷新（↻）** 按钮即可。

---

## 提供的 22 个 MCP 工具

| 类别 | 工具列表 |
| :--- | :--- |
| **会话与标签页** | `chrome_status`、`chrome_list_tabs`、`chrome_open_tab`、`chrome_attach_tab`、`chrome_close_tab`、`chrome_close_session` |
| **感知与交互** | `chrome_snapshot`、`chrome_click`、`chrome_hover`、`chrome_drag`、`chrome_select`、`chrome_handle_dialog`、`chrome_fill`、`chrome_press_key`、`chrome_upload_file`、`chrome_scroll`、`chrome_wait`、`chrome_screenshot` |
| **DevTools / CDP** | `chrome_evaluate`、`chrome_console_logs`、`chrome_network_logs`、`chrome_cdp_send` |

---

## 安全与隐私说明

- **100% 本地通信**：所有数据仅在本机 `Chrome ↔ Native Messaging ↔ Unix Socket ↔ AGY` 之间流转，不经过任何第三方中转服务器。
- **本机强鉴权**：Socket 目录 `0700`、Socket 文件 `0600`，且每次调用都以恒定时间比对本机随机生成的 `.bridge-token`。
- **随时中断**：页面底部悬浮胶囊提供 **「停止接管」** 按钮，扩展弹窗提供 **「断开调试」** 按钮，随时一键断开 CDP。

## License

MIT

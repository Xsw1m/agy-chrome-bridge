---
name: agy-chrome
description: Control the user's signed-in local Google Chrome browser directly through the AGY Chrome Bridge MCP server (Native Messaging + authenticated Unix Socket + CDP + per-session isolated Tab Groups + iframe/Shadow DOM penetration). Use when the user asks to operate inside their own local Chrome session, reuse existing SSO/cookies/2FA login state, upload local files to a signed-in web app, handle hover menus/drag/select/JS dialogs, or inspect live Console/Network/DOM in their running Chrome.
---

# AGY Chrome Bridge (v1.3)

This skill operates the user's real, signed-in local Google Chrome browser via the `agy-chrome` MCP server (Native Messaging + authenticated Unix Socket + CDP).

## Multi-Session Concurrency Isolation

- Every AGY conversation / MCP server process automatically receives a unique `sessionId` and its own colored **Chrome Tab Group** (`AGY-<id>`, or `AGY:<groupName>` when `groupName` is passed to `chrome_open_tab` / `chrome_attach_tab`).
- Omitting `tabId` targets ONLY this session's own Tab Group / last tab—never colliding with other concurrent AGY conversations.
- `chrome_list_tabs` reports `isMySession` and `groupTitle` for every tab; `chrome_close_session` cleans up ONLY this session's tabs.

## Standard Workflow

1. **Check connectivity & tabs**
   - Call `chrome_status` or `chrome_list_tabs` to check bridge connectivity, existing tabs, and any `pendingDialogs`.
   - If socket unavailable, ask the user to ensure Chrome is running and the unpacked extension at `~/.gemini/config/plugins/agy-chrome/extension` is loaded/reloaded in `chrome://extensions`.

2. **Open or attach a tab**
   - `chrome_open_tab`: opens URL in this session's isolated Tab Group (pass optional `groupName`, e.g. `"Work"`; defaults to `active: false` to avoid stealing focus).
   - `chrome_attach_tab`: binds an existing signed-in tab to this session (`moveToGroup: true` optionally moves it into this session's Tab Group).

3. **Snapshot -> Batch Act -> Re-snapshot**
   - `chrome_snapshot`: penetrates Open Shadow DOM and same-origin `<iframe>`s, returns `<select>` `options` (up to 30), sliders (`role="slider"` with `value`/`min`/`max`), custom `cursor:pointer` clickables, hidden `<input type="file">`, and cross-origin iframe bounding boxes. Pass `viewportOnly: true` on huge pages to reduce payload size.
   - **Batch known steps with `chrome_run_actions`**: once `chrome_snapshot` reveals multiple known steps (e.g. filling several form fields, selecting dropdowns, clicking submit, and waiting for confirmation), combine them into a single `chrome_run_actions` call (with per-step `expect` and optional final `includeSnapshot: true` or `includeScreenshot: true`) instead of calling tools one by one.
   - Single-step tools using `@eN` refs, CSS selectors, or `(x, y)` coordinates:
     - `chrome_click`, `chrome_hover`, `chrome_drag`, `chrome_select`, `chrome_fill`, `chrome_press_key` (supports `PageUp`/`PageDown`/`Home`/`End` and modifier arrays like `["Control", "Shift"]`), `chrome_upload_file`, `chrome_scroll` (CDP `mouseWheel` works on inner scrollable containers when `ref`/`selector`/`x,y` is passed), `chrome_wait`.
   - When clicking/hovering/dragging/scrolling by screenshot pixel coordinates on Retina displays, pass `imageWidth` and `imageHeight` from `chrome_screenshot`'s `imageDimensions` so coordinates auto-scale to CSS pixels.
   - If a native `alert`/`confirm`/`prompt` dialog opens (`blockedByDialog: true` or `pendingDialog`), resolve it immediately with `chrome_handle_dialog`.
   - Always re-run `chrome_snapshot` after navigation or major DOM changes because `@eN` refs refresh on each snapshot.

4. **Visual & DevTools Inspection**
   - `chrome_screenshot` (supports `savePath` + `fullPage`), `chrome_console_logs`, `chrome_network_logs` (supports `getBodyRequestId`), `chrome_evaluate`, and `chrome_cdp_send`.

## Safety Guidelines

- Avoid modifying or closing unrelated personal tabs or tabs owned by another AGY session (`inAgyGroup: true, isMySession: false`).
- Never submit destructive actions (payments, deletions, publishing, account security changes) without clear user intent.

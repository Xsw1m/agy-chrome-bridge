import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureBridgeSetup } from './bootstrap.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_DIR = path.resolve(__dirname, '..');
const TOKEN_PATH = path.join(PLUGIN_DIR, '.bridge-token');
const UID = typeof process.getuid === 'function' ? process.getuid() : 'user';
const SOCKET_DIR = process.env.AGY_CHROME_SOCKET_DIR || `/tmp/agy-chrome-bridge-${UID}`;
const SOCKET_PATH = process.env.AGY_CHROME_SOCKET_PATH || path.join(SOCKET_DIR, 'bridge.sock');

// Auto-bootstrap per-machine token and Chrome Native Messaging manifest on first run
try {
  ensureBridgeSetup({ silent: true });
} catch (_) {}

// Each MCP server instance (one per AGY conversation/client) gets its own isolated Tab Group session ID
const PROCESS_SESSION_ID = process.env.AGY_CHROME_SESSION_ID || crypto.randomBytes(3).toString('hex');

const SERVER_INFO = {
  name: 'agy-chrome',
  version: '1.3.0',
};

const SUPPORTED_PROTOCOLS = new Set(['2025-03-26', '2024-11-05']);

function getToken() {
  return fs.readFileSync(TOKEN_PATH, 'utf8').trim();
}

function callBridge(method, params = {}, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    let token;
    try {
      token = getToken();
    } catch (err) {
      reject(new Error(`Missing bridge auth token at ${TOKEN_PATH}: ${err.message}`));
      return;
    }

    const reqId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const socket = net.createConnection({ path: SOCKET_PATH });
    socket.setEncoding('utf8');

    let settled = false;
    let buf = '';
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(new Error(`Bridge call '${method}' timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    const finish = (err, data) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.end();
      if (err) reject(err);
      else resolve(data);
    };

    const enrichedParams = {
      ...params,
      _sessionId: params.sessionId || PROCESS_SESSION_ID,
    };

    socket.on('connect', () => {
      socket.write(JSON.stringify({ id: reqId, token, method, params: enrichedParams, timeoutMs }) + '\n');
    });

    socket.on('data', (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id === reqId || msg.id === null) {
            if (msg.ok) finish(null, msg.result);
            else finish(new Error(msg.error || 'Bridge returned an error'));
            return;
          }
        } catch (err) {
          finish(new Error(`Malformed bridge response: ${err.message}`));
          return;
        }
      }
    });

    socket.on('error', (err) => {
      if (err.code === 'ENOENT' || err.code === 'ECONNREFUSED') {
        finish(
          new Error(
            `AGY Chrome Bridge is not connected (socket ${SOCKET_PATH} unavailable). ` +
              `Ensure Google Chrome is open and the 'AGY Chrome Bridge' extension is loaded/reloaded from ` +
              `${path.join(PLUGIN_DIR, 'extension')} (or click "重新连接" in the extension popup).`
          )
        );
      } else {
        finish(err);
      }
    });

    socket.on('end', () => {
      if (!settled) {
        finish(new Error('Bridge socket closed before replying'));
      }
    });
  });
}

// --- MCP Tool Definitions (23 tools) ---

const TOOLS = [
  {
    name: 'chrome_status',
    description: 'Check connection status, current isolated sessionId, active AGY Tab Groups, attached tabs, and any pending JS dialogs.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'chrome_list_tabs',
    description: 'List all open tabs in local Chrome, showing tabId, title, url, groupTitle, isMySession (whether tab belongs to this session), and any pendingDialog.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'chrome_open_tab',
    description: 'Open a URL in a new tab inside this session\'s isolated Chrome Tab Group (default without stealing focus), or navigate an existing tabId.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'URL to open or navigate to.' },
        tabId: { type: 'number', description: 'Optional existing tabId to navigate instead of creating a new tab.' },
        active: { type: 'boolean', description: 'Focus the tab when opening (default false to avoid stealing focus).' },
        inGroup: { type: 'boolean', description: 'Place newly created tab in this session\'s isolated Tab Group (default true).' },
        groupName: { type: 'string', description: 'Optional short task label for the Tab Group title (e.g. "Work" -> "AGY:Work").' },
        waitForLoad: { type: 'boolean', description: 'Wait until tab finishes loading (default true).' },
      },
      required: ['url'],
    },
  },
  {
    name: 'chrome_attach_tab',
    description: 'Attach the CDP debugger to an existing signed-in Chrome tab and bind it to this session (optionally moving it into this session\'s Tab Group).',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number', description: 'Tab ID from chrome_list_tabs. Omit to target this session\'s active tab.' },
        moveToGroup: { type: 'boolean', description: 'Move the tab into this session\'s isolated Tab Group (default false).' },
        groupName: { type: 'string', description: 'Optional short task label for the Tab Group title.' },
        activate: { type: 'boolean', description: 'Bring the tab to foreground (default false).' },
      },
    },
  },
  {
    name: 'chrome_close_tab',
    description: 'Detach debugger and close a specific Chrome tab by tabId.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number', description: 'Tab ID to close.' },
      },
      required: ['tabId'],
    },
  },
  {
    name: 'chrome_close_session',
    description: 'Close all tabs belonging ONLY to this session\'s isolated Tab Group without affecting other concurrent AGY sessions or personal tabs.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'chrome_snapshot',
    description: 'Capture a structured interactive DOM snapshot (@e1, @e2, ...) penetrating Open Shadow DOM and same-origin iframes, including <select> options, sliders, cursor:pointer custom buttons, hidden <input type="file">, cross-origin iframe rects, and visible page text.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number', description: 'Target tabId. Omit to use this session\'s active tab.' },
        maxElements: { type: 'number', description: 'Max interactive elements to return (default 300).' },
        maxTextChars: { type: 'number', description: 'Max visible body text characters (default 4000).' },
        includeCursorPointer: { type: 'boolean', description: 'Include custom clickable div/span/li elements with cursor:pointer (default true).' },
        viewportOnly: { type: 'boolean', description: 'Only return elements currently inside the viewport (default false).' },
      },
    },
  },
  {
    name: 'chrome_click',
    description: 'Click an element (including inside Shadow DOM and same-origin iframes) via real CDP mouse events, by @ref, CSS selector, or (x, y) coordinates (with optional Retina imageWidth/imageHeight scaling).',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number' },
        ref: { type: 'string', description: 'Element ref from chrome_snapshot (e.g. "@e12").' },
        selector: { type: 'string', description: 'CSS selector fallback if ref is omitted.' },
        x: { type: 'number', description: 'Viewport X coordinate (or screenshot pixel X when imageWidth/imageHeight are provided).' },
        y: { type: 'number', description: 'Viewport Y coordinate (or screenshot pixel Y when imageWidth/imageHeight are provided).' },
        imageWidth: { type: 'number', description: 'Optional screenshot pixel width to auto-scale (x, y) into CSS viewport coordinates.' },
        imageHeight: { type: 'number', description: 'Optional screenshot pixel height to auto-scale (x, y) into CSS viewport coordinates.' },
        button: { type: 'string', enum: ['left', 'right', 'middle'], description: 'Mouse button (default left).' },
        clickCount: { type: 'number', description: '1 for click, 2 for double-click.' },
      },
    },
  },
  {
    name: 'chrome_hover',
    description: 'Move mouse pointer over an element (by @ref, selector, or x/y) via CDP to trigger hover menus, tooltips, or reveal hidden actions.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number' },
        ref: { type: 'string', description: 'Element ref from chrome_snapshot.' },
        selector: { type: 'string', description: 'CSS selector fallback.' },
        x: { type: 'number' },
        y: { type: 'number' },
        imageWidth: { type: 'number', description: 'Optional screenshot pixel width for coordinate scaling.' },
        imageHeight: { type: 'number', description: 'Optional screenshot pixel height for coordinate scaling.' },
      },
    },
  },
  {
    name: 'chrome_drag',
    description: 'Drag smoothly from a source element/point to a target element/point via interpolated CDP mouse events (works for sliders, sortable lists, Kanban boards, and canvas).',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number' },
        fromRef: { type: 'string' },
        fromSelector: { type: 'string' },
        fromX: { type: 'number' },
        fromY: { type: 'number' },
        toRef: { type: 'string' },
        toSelector: { type: 'string' },
        toX: { type: 'number' },
        toY: { type: 'number' },
        imageWidth: { type: 'number', description: 'Optional screenshot pixel width for coordinate scaling.' },
        imageHeight: { type: 'number', description: 'Optional screenshot pixel height for coordinate scaling.' },
        steps: { type: 'number', description: 'Number of intermediate move steps (default 10).' },
      },
    },
  },
  {
    name: 'chrome_select',
    description: 'Select an option in a native <select> element (including inside Shadow DOM / same-origin iframes) by option value or visible label.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number' },
        ref: { type: 'string' },
        selector: { type: 'string' },
        value: { type: 'string', description: 'Option value attribute to select.' },
        label: { type: 'string', description: 'Option visible text label to select.' },
      },
    },
  },
  {
    name: 'chrome_handle_dialog',
    description: 'Accept or dismiss a blocking native JavaScript dialog (alert / confirm / prompt / beforeunload) via CDP Page.handleJavaScriptDialog.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number' },
        accept: { type: 'boolean', description: 'True to accept/OK, false to cancel/dismiss (default true).' },
        promptText: { type: 'string', description: 'Optional text to enter when accepting a prompt() dialog.' },
      },
    },
  },
  {
    name: 'chrome_fill',
    description: 'Fill text into an input, textarea, or contenteditable element (React/Vue compatible, penetrates Shadow DOM & same-origin iframes).',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number' },
        ref: { type: 'string', description: 'Element ref from chrome_snapshot.' },
        selector: { type: 'string', description: 'CSS selector fallback.' },
        text: { type: 'string', description: 'Text to enter.' },
        clear: { type: 'boolean', description: 'Clear existing text before typing (default true).' },
        submit: { type: 'boolean', description: 'Press Enter after filling (default false).' },
      },
      required: ['text'],
    },
  },
  {
    name: 'chrome_press_key',
    description: 'Dispatch a keyboard key press (Enter, Escape, Tab, Backspace, Delete, PageUp, PageDown, Home, End, Space, Arrows, or single character) via CDP.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number' },
        key: { type: 'string', description: 'Key name (e.g. "Enter", "Escape", "PageDown", "ArrowLeft", "a").' },
        modifiers: {
          description: 'Modifier keys: array like ["Control", "Shift"] or CDP bitmask number (1=Alt, 2=Ctrl, 4=Meta, 8=Shift).',
        },
      },
      required: ['key'],
    },
  },
  {
    name: 'chrome_upload_file',
    description: 'Upload one or more local files into an <input type="file"> (works on hidden file inputs, Shadow DOM, and same-origin iframes) via CDP DOM.setFileInputFiles.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number' },
        ref: { type: 'string', description: 'Optional @ref of the <input type="file"> from chrome_snapshot.' },
        selector: { type: 'string', description: 'Optional CSS selector (defaults to first input[type="file"]).' },
        files: {
          type: 'array',
          items: { type: 'string' },
          description: 'Array of absolute local file paths to upload.',
        },
      },
      required: ['files'],
    },
  },
  {
    name: 'chrome_scroll',
    description: 'Scroll the page or an inner scrollable container (modals, sidebars, virtual lists) via CDP mouseWheel at a target @ref, selector, (x, y), or viewport center. Also supports direction "top" and "bottom".',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number' },
        direction: { type: 'string', enum: ['down', 'up', 'top', 'bottom'], description: 'Scroll direction (default down).' },
        amount: { type: 'number', description: 'Pixels to scroll for up/down (default 600).' },
        deltaX: { type: 'number', description: 'Explicit horizontal wheel delta in CSS pixels.' },
        deltaY: { type: 'number', description: 'Explicit vertical wheel delta in CSS pixels (positive scrolls down).' },
        ref: { type: 'string', description: 'Optional @ref of a scrollable container to scroll over.' },
        selector: { type: 'string', description: 'Optional CSS selector of a scrollable container.' },
        x: { type: 'number', description: 'Optional viewport X coordinate to dispatch mouseWheel.' },
        y: { type: 'number', description: 'Optional viewport Y coordinate to dispatch mouseWheel.' },
        imageWidth: { type: 'number', description: 'Optional screenshot pixel width for coordinate scaling.' },
        imageHeight: { type: 'number', description: 'Optional screenshot pixel height for coordinate scaling.' },
      },
    },
  },
  {
    name: 'chrome_run_actions',
    description: 'Execute a sequence of browser actions locally in one call without model round trips between steps (e.g. fill multiple form fields + select + click submit + wait). Supports per-step expect checks and optional final snapshot or screenshot.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number', description: 'Target tabId. Omit to use this session\'s active tab.' },
        actions: {
          type: 'array',
          description: 'Ordered steps to execute sequentially.',
          items: {
            type: 'object',
            properties: {
              action: {
                type: 'string',
                enum: ['click', 'fill', 'hover', 'drag', 'select', 'press_key', 'scroll', 'wait', 'navigate', 'handle_dialog'],
              },
              params: { type: 'object', description: 'Parameters matching the corresponding chrome_<action> tool.' },
              waitMs: { type: 'number', description: 'Optional fixed delay in ms after this step.' },
              expect: {
                type: 'object',
                description: 'Optional condition to wait for after this step: { selector?, text?, urlContains?, timeoutMs? }.',
                properties: {
                  selector: { type: 'string' },
                  text: { type: 'string' },
                  urlContains: { type: 'string' },
                  timeoutMs: { type: 'number' },
                },
              },
            },
            required: ['action'],
          },
        },
        stopOnError: { type: 'boolean', description: 'Stop immediately on the first failed step (default true).' },
        includeSnapshot: { type: 'boolean', description: 'Include a fresh chrome_snapshot after the sequence completes (default false).' },
        includeScreenshot: { type: 'boolean', description: 'Include a final screenshot image after the sequence completes (default false).' },
      },
      required: ['actions'],
    },
  },
  {
    name: 'chrome_wait',
    description: 'Wait for a CSS selector (including Shadow DOM / same-origin iframes), visible text, URL substring, or fixed milliseconds.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number' },
        ms: { type: 'number', description: 'Fixed milliseconds to wait (max 30000).' },
        selector: { type: 'string', description: 'Wait until CSS selector matches.' },
        text: { type: 'string', description: 'Wait until visible body text contains this string.' },
        urlContains: { type: 'string', description: 'Wait until tab URL contains this substring.' },
        timeoutMs: { type: 'number', description: 'Timeout for condition waits (default 15000).' },
      },
    },
  },
  {
    name: 'chrome_screenshot',
    description: 'Take a screenshot of the target Chrome tab via CDP. Optionally saves to savePath and returns the image.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number' },
        format: { type: 'string', enum: ['png', 'jpeg'], description: 'Image format (default png).' },
        quality: { type: 'number', description: 'JPEG quality 0-100 (default 85).' },
        fullPage: { type: 'boolean', description: 'Capture beyond viewport (default false).' },
        savePath: { type: 'string', description: 'Optional absolute file path to save the screenshot.' },
      },
    },
  },
  {
    name: 'chrome_evaluate',
    description: 'Evaluate a JavaScript expression in the page context via CDP Runtime.evaluate.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number' },
        expression: { type: 'string', description: 'JavaScript expression to evaluate.' },
      },
      required: ['expression'],
    },
  },
  {
    name: 'chrome_console_logs',
    description: 'Read console messages and uncaught exceptions captured in the tab since debugger attached.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number' },
        limit: { type: 'number', description: 'Max recent log entries (default 50).' },
      },
    },
  },
  {
    name: 'chrome_network_logs',
    description: 'Inspect network requests captured in the tab, or fetch a specific response body by getBodyRequestId.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number' },
        urlContains: { type: 'string', description: 'Optional substring filter on request URL.' },
        limit: { type: 'number', description: 'Max recent requests (default 50).' },
        getBodyRequestId: { type: 'string', description: 'Fetch response body for a specific requestId.' },
      },
    },
  },
  {
    name: 'chrome_cdp_send',
    description: 'Raw Chrome DevTools Protocol escape hatch: send any CDP command (e.g. Page.reload, DOM.getOuterHTML, CSS.getComputedStyleForNode) to the tab.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'number' },
        method: { type: 'string', description: 'CDP method name (e.g. "Page.reload").' },
        cdpParams: { type: 'object', description: 'CDP command parameters object.' },
      },
      required: ['method'],
    },
  },
];

const TOOL_TO_BRIDGE_METHOD = {
  chrome_status: 'status',
  chrome_list_tabs: 'list_tabs',
  chrome_open_tab: 'open_tab',
  chrome_attach_tab: 'attach_tab',
  chrome_close_tab: 'close_tab',
  chrome_close_session: 'close_session',
  chrome_snapshot: 'snapshot',
  chrome_click: 'click',
  chrome_hover: 'hover',
  chrome_drag: 'drag',
  chrome_select: 'select',
  chrome_handle_dialog: 'handle_dialog',
  chrome_fill: 'fill',
  chrome_press_key: 'press_key',
  chrome_upload_file: 'upload_file',
  chrome_scroll: 'scroll',
  chrome_run_actions: 'run_actions',
  chrome_wait: 'wait',
  chrome_screenshot: 'screenshot',
  chrome_evaluate: 'evaluate',
  chrome_console_logs: 'console_logs',
  chrome_network_logs: 'network_logs',
  chrome_cdp_send: 'cdp_send',
};

// --- MCP JSON-RPC 2.0 over stdio ---

function sendJsonRpc(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handleRequest(req) {
  const { id, method, params } = req;
  if (id === undefined || id === null) return;

  try {
    if (method === 'initialize') {
      const requestedVersion = params?.protocolVersion;
      const protocolVersion = SUPPORTED_PROTOCOLS.has(requestedVersion) ? requestedVersion : '2024-11-05';
      sendJsonRpc({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      });
      return;
    }

    if (method === 'ping') {
      sendJsonRpc({ jsonrpc: '2.0', id, result: {} });
      return;
    }

    if (method === 'tools/list') {
      sendJsonRpc({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const args = params?.arguments || {};
      const bridgeMethod = TOOL_TO_BRIDGE_METHOD[toolName];

      if (!bridgeMethod) {
        sendJsonRpc({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: `Unknown tool: ${toolName}` }],
            isError: true,
          },
        });
        return;
      }

      try {
        const result = await callBridge(bridgeMethod, args);

        if (toolName === 'chrome_screenshot' && result?.base64) {
          const content = [];
          const meta = {
            tabId: result.tabId,
            format: result.format,
            ...(result.viewport ? { viewport: result.viewport } : {}),
            ...(result.imageDimensions ? { imageDimensions: result.imageDimensions } : {}),
          };
          if (args.savePath) {
            fs.mkdirSync(path.dirname(args.savePath), { recursive: true });
            fs.writeFileSync(args.savePath, Buffer.from(result.base64, 'base64'));
            content.push({
              type: 'text',
              text: JSON.stringify({ ...meta, savedTo: args.savePath }),
            });
          } else {
            content.push({
              type: 'text',
              text: JSON.stringify({ ...meta, bytes: Math.floor((result.base64.length * 3) / 4) }),
            });
          }
          content.push({
            type: 'image',
            data: result.base64,
            mimeType: result.mimeType || 'image/png',
          });
          sendJsonRpc({ jsonrpc: '2.0', id, result: { content } });
          return;
        }

        if (toolName === 'chrome_run_actions' && result?._screenshot?.base64) {
          const { _screenshot, ...rest } = result;
          const content = [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  ...rest,
                  screenshot: {
                    format: _screenshot.format,
                    ...(_screenshot.viewport ? { viewport: _screenshot.viewport } : {}),
                    ...(_screenshot.imageDimensions ? { imageDimensions: _screenshot.imageDimensions } : {}),
                  },
                },
                null,
                2
              ),
            },
            {
              type: 'image',
              data: _screenshot.base64,
              mimeType: _screenshot.mimeType || 'image/jpeg',
            },
          ];
          sendJsonRpc({ jsonrpc: '2.0', id, result: { content } });
          return;
        }

        sendJsonRpc({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          },
        });
      } catch (err) {
        sendJsonRpc({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: err?.message || String(err) }],
            isError: true,
          },
        });
      }
      return;
    }

    sendJsonRpc({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  } catch (err) {
    sendJsonRpc({
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err?.message || String(err) },
    });
  }
}

let inBuf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  inBuf += chunk;
  let idx;
  while ((idx = inBuf.indexOf('\n')) !== -1) {
    const line = inBuf.slice(0, idx).trim();
    inBuf = inBuf.slice(idx + 1);
    if (!line) continue;
    try {
      const req = JSON.parse(line);
      handleRequest(req);
    } catch (err) {
      process.stderr.write(`[agy-chrome] Invalid JSON-RPC input: ${err.message}\n`);
    }
  }
});

process.stdin.on('end', () => process.exit(0));

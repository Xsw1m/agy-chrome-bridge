import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_DIR = path.resolve(__dirname, '..');
const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-chrome-test-'));
const TEST_SOCK = path.join(TEST_DIR, 'bridge.sock');

function encodeNative(obj) {
  const json = Buffer.from(JSON.stringify(obj), 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32LE(json.length, 0);
  return Buffer.concat([len, json]);
}

// 1. Validate extension manifest key -> deterministic ID & version 1.3.0
const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, 'extension/manifest.json'), 'utf8'));
assert.equal(manifest.version, '1.3.0');
assert.ok(Array.isArray(manifest.content_scripts) && manifest.content_scripts[0].js.includes('hud.js'));
const der = Buffer.from(manifest.key, 'base64');
const hex32 = crypto.createHash('sha256').update(der).digest('hex').slice(0, 32);
const computedExtId = Array.from(hex32)
  .map((c) => String.fromCharCode('a'.charCodeAt(0) + parseInt(c, 16)))
  .join('');
assert.equal(computedExtId, 'idbkkbcohbiajbgclohckpbaofelbboo', 'Extension ID mismatch');

// 2. Spawn native-host.sh with minimal Chrome-like PATH to verify auto-discovery
const hostProc = spawn(path.join(PLUGIN_DIR, 'server/native-host.sh'), [], {
  env: {
    HOME: os.homedir(),
    PATH: '/usr/bin:/bin',
    AGY_CHROME_SOCKET_DIR: TEST_DIR,
    AGY_CHROME_SOCKET_PATH: TEST_SOCK,
  },
  stdio: ['pipe', 'pipe', 'pipe'],
});

const seenSessionIds = new Set();
let hostOutBuf = Buffer.alloc(0);
hostProc.stdout.on('data', (chunk) => {
  hostOutBuf = Buffer.concat([hostOutBuf, chunk]);
  while (hostOutBuf.length >= 4) {
    const n = hostOutBuf.readUInt32LE(0);
    if (hostOutBuf.length < 4 + n) break;
    const msg = JSON.parse(hostOutBuf.subarray(4, 4 + n).toString('utf8'));
    hostOutBuf = hostOutBuf.subarray(4 + n);
    if (msg.type === 'pong') continue;
    if (msg.params?._sessionId) seenSessionIds.add(msg.params._sessionId);

    if (msg.method === 'status') {
      hostProc.stdin.write(
        encodeNative({ id: msg.id, ok: true, result: { connected: true, sessionId: msg.params._sessionId, tabCount: 3 } })
      );
    } else if (msg.method === 'screenshot') {
      const tinyPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
      hostProc.stdin.write(
        encodeNative({
          id: msg.id,
          ok: true,
          result: {
            tabId: 42,
            format: 'png',
            mimeType: 'image/png',
            viewport: { width: 1280, height: 800, dpr: 2 },
            imageDimensions: { width: 2560, height: 1600 },
            base64: tinyPng,
          },
        })
      );
    } else if (msg.method === 'run_actions') {
      const tinyPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
      hostProc.stdin.write(
        encodeNative({
          id: msg.id,
          ok: true,
          result: {
            tabId: 42,
            completed: true,
            executed: msg.params.actions?.length || 0,
            failedIndex: null,
            steps: (msg.params.actions || []).map((a, i) => ({ index: i, action: a.action, ok: true })),
            ...(msg.params.includeScreenshot
              ? { _screenshot: { format: 'png', mimeType: 'image/png', base64: tinyPng } }
              : {}),
          },
        })
      );
    } else {
      hostProc.stdin.write(
        encodeNative({
          id: msg.id,
          ok: true,
          result: { echoedMethod: msg.method, sessionId: msg.params._sessionId, params: msg.params },
        })
      );
    }
  }
});

hostProc.stdin.write(encodeNative({ type: 'hello', version: '1.3.0', extId: computedExtId }));

for (let i = 0; i < 40 && !fs.existsSync(TEST_SOCK); i++) {
  await new Promise((r) => setTimeout(r, 50));
}
assert.ok(fs.existsSync(TEST_SOCK), 'Native host Unix socket did not appear under minimal PATH');

// 3. Verify unauthorized token rejection
const unauthResp = await new Promise((resolve, reject) => {
  const s = net.createConnection({ path: TEST_SOCK });
  let out = '';
  s.setEncoding('utf8');
  s.on('connect', () => s.write(JSON.stringify({ id: 'bad', token: 'wrong-token', method: 'status' }) + '\n'));
  s.on('data', (d) => (out += d));
  s.on('end', () => resolve(JSON.parse(out.trim())));
  s.on('error', reject);
});
assert.equal(unauthResp.ok, false);
assert.match(unauthResp.error, /Unauthorized/i);

// 4. Spawn TWO concurrent MCP clients to verify automatic distinct sessionIds & parallel routing
function spawnMcp() {
  const proc = spawn(process.execPath, [path.join(PLUGIN_DIR, 'server/mcp-server.mjs')], {
    env: { ...process.env, AGY_CHROME_SOCKET_DIR: TEST_DIR, AGY_CHROME_SOCKET_PATH: TEST_SOCK },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const pending = new Map();
  let buf = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      const r = pending.get(msg.id);
      if (r) {
        pending.delete(msg.id);
        r(msg);
      }
    }
  });
  const rpc = (id, method, params = {}) =>
    new Promise((resolve) => {
      pending.set(id, resolve);
      proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  return { proc, rpc };
}

const clientA = spawnMcp();
const clientB = spawnMcp();

const initA = await clientA.rpc(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'A', version: '1' } });
assert.equal(initA.result.serverInfo.version, '1.3.0');
await clientB.rpc(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'B', version: '1' } });

const tools = await clientA.rpc(2, 'tools/list');
const names = new Set(tools.result.tools.map((t) => t.name));
assert.equal(tools.result.tools.length, 23, 'Expected 23 MCP tools in v1.3.0');
for (const reqTool of ['chrome_hover', 'chrome_drag', 'chrome_select', 'chrome_handle_dialog', 'chrome_close_session', 'chrome_run_actions']) {
  assert.ok(names.has(reqTool), `Missing tool: ${reqTool}`);
}

// Parallel calls from both concurrent sessions
const [stA, stB, hoverA, dragB, selectA, dialogB, closeSessA] = await Promise.all([
  clientA.rpc(3, 'tools/call', { name: 'chrome_status', arguments: {} }),
  clientB.rpc(3, 'tools/call', { name: 'chrome_status', arguments: {} }),
  clientA.rpc(4, 'tools/call', { name: 'chrome_hover', arguments: { ref: '@e5' } }),
  clientB.rpc(4, 'tools/call', { name: 'chrome_drag', arguments: { fromX: 10, fromY: 10, toX: 100, toY: 10 } }),
  clientA.rpc(5, 'tools/call', { name: 'chrome_select', arguments: { ref: '@e9', label: 'Opt 2' } }),
  clientB.rpc(5, 'tools/call', { name: 'chrome_handle_dialog', arguments: { accept: true } }),
  clientA.rpc(6, 'tools/call', { name: 'chrome_close_session', arguments: {} }),
]);

const parsedA = JSON.parse(stA.result.content[0].text);
const parsedB = JSON.parse(stB.result.content[0].text);
assert.ok(parsedA.sessionId && parsedB.sessionId, 'Both clients must have sessionIds');
assert.notEqual(parsedA.sessionId, parsedB.sessionId, 'Concurrent sessions must receive distinct sessionIds');
assert.equal(seenSessionIds.size, 2, 'Bridge must observe 2 distinct isolated sessions');
assert.equal(JSON.parse(hoverA.result.content[0].text).echoedMethod, 'hover');
assert.equal(JSON.parse(dragB.result.content[0].text).echoedMethod, 'drag');
assert.equal(JSON.parse(selectA.result.content[0].text).echoedMethod, 'select');
assert.equal(JSON.parse(dialogB.result.content[0].text).echoedMethod, 'handle_dialog');
assert.equal(JSON.parse(closeSessA.result.content[0].text).echoedMethod, 'close_session');

const shotPath = path.join(TEST_DIR, 'shot.png');
const shotRes = await clientA.rpc(7, 'tools/call', { name: 'chrome_screenshot', arguments: { savePath: shotPath } });
assert.ok(fs.existsSync(shotPath) && fs.statSync(shotPath).size > 0);
const shotMeta = JSON.parse(shotRes.result.content[0].text);
assert.equal(shotMeta.imageDimensions.width, 2560);
assert.equal(shotMeta.viewport.dpr, 2);
assert.equal(shotRes.result.content[1].type, 'image');

// Verify chrome_run_actions with final screenshot + press_key modifiers array + scroll deltaY
const [batchRes, keyRes, scrollRes] = await Promise.all([
  clientA.rpc(8, 'tools/call', {
    name: 'chrome_run_actions',
    arguments: {
      actions: [
        { action: 'fill', params: { ref: '@e1', text: 'hello' } },
        { action: 'click', params: { ref: '@e2' } },
      ],
      includeScreenshot: true,
    },
  }),
  clientA.rpc(9, 'tools/call', {
    name: 'chrome_press_key',
    arguments: { key: 'PageDown', modifiers: ['Control', 'Shift'] },
  }),
  clientA.rpc(10, 'tools/call', {
    name: 'chrome_scroll',
    arguments: { ref: '@e3', deltaY: 400 },
  }),
]);
const batchParsed = JSON.parse(batchRes.result.content[0].text);
assert.equal(batchParsed.completed, true);
assert.equal(batchParsed.executed, 2);
assert.equal(batchRes.result.content[1].type, 'image');
assert.equal(JSON.parse(keyRes.result.content[0].text).echoedMethod, 'press_key');
assert.equal(JSON.parse(scrollRes.result.content[0].text).echoedMethod, 'scroll');

clientA.proc.stdin.end();
clientB.proc.stdin.end();
hostProc.stdin.end();
await new Promise((r) => setTimeout(r, 150));
fs.rmSync(TEST_DIR, { recursive: true, force: true });

console.log(
  `ALL v1.3.0 E2E TESTS PASSED (23 tools, chrome_run_actions, Retina screenshot metadata, HUD content script, 2 concurrent sessions [${parsedA.sessionId} vs ${parsedB.sessionId}], minimal PATH node auto-detect, auth check)`
);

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
const LOG_PATH = path.join(SOCKET_DIR, 'native-host.log');

try {
  ensureBridgeSetup({ silent: true });
} catch (_) {}

fs.mkdirSync(SOCKET_DIR, { recursive: true, mode: 0o700 });
try { fs.chmodSync(SOCKET_DIR, 0o700); } catch (_) {}

function log(msg) {
  try {
    fs.appendFileSync(LOG_PATH, `[${new Date().toISOString()}] ${msg}\n`);
  } catch (_) {}
}

function readAuthToken() {
  try {
    return fs.readFileSync(TOKEN_PATH, 'utf8').trim();
  } catch (err) {
    log(`Failed to read token at ${TOKEN_PATH}: ${err.message}`);
    return '';
  }
}

const EXPECTED_TOKEN = readAuthToken();

function timingSafeMatch(provided, expected) {
  if (!expected || typeof provided !== 'string') return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// --- Chrome Native Messaging Framing (4-byte LE length + UTF-8 JSON) ---

function writeNativeMessage(obj) {
  const json = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(json.length, 0);
  process.stdout.write(Buffer.concat([header, json]));
}

let stdinBuf = Buffer.alloc(0);
let nextBridgeId = 1;
// bridgeId -> { socket, clientReqId, timer }
const pending = new Map();

function handleExtensionMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'hello') {
    log(`Extension connected: version=${msg.version} extId=${msg.extId}`);
    writeNativeMessage({ type: 'pong', ts: Date.now() });
    return;
  }
  if (msg.type === 'ping') {
    writeNativeMessage({ type: 'pong', ts: Date.now() });
    return;
  }

  const entry = pending.get(msg.id);
  if (!entry) return;
  pending.delete(msg.id);
  clearTimeout(entry.timer);

  if (!entry.socket.destroyed) {
    entry.socket.write(
      JSON.stringify({
        id: entry.clientReqId,
        ok: Boolean(msg.ok),
        result: msg.result,
        error: msg.error,
      }) + '\n'
    );
  }
}

process.stdin.on('data', (chunk) => {
  stdinBuf = Buffer.concat([stdinBuf, chunk]);
  while (stdinBuf.length >= 4) {
    const msgLen = stdinBuf.readUInt32LE(0);
    if (msgLen === 0 || msgLen > 64 * 1024 * 1024) {
      log(`Invalid native message length: ${msgLen}`);
      shutdown(1);
      return;
    }
    if (stdinBuf.length < 4 + msgLen) break;
    const payload = stdinBuf.subarray(4, 4 + msgLen).toString('utf8');
    stdinBuf = stdinBuf.subarray(4 + msgLen);
    try {
      handleExtensionMessage(JSON.parse(payload));
    } catch (err) {
      log(`Malformed JSON from extension: ${err.message}`);
    }
  }
});

process.stdin.on('end', () => {
  log('Chrome closed native messaging stdin; exiting.');
  shutdown(0);
});

// --- Local Unix Domain Socket Server for AGY MCP Clients ---

try {
  if (fs.existsSync(SOCKET_PATH)) fs.unlinkSync(SOCKET_PATH);
} catch (err) {
  log(`Could not unlink stale socket: ${err.message}`);
}

const server = net.createServer((socket) => {
  let lineBuf = '';
  socket.setEncoding('utf8');

  socket.on('data', (chunk) => {
    lineBuf += chunk;
    let idx;
    while ((idx = lineBuf.indexOf('\n')) !== -1) {
      const line = lineBuf.slice(0, idx).trim();
      lineBuf = lineBuf.slice(idx + 1);
      if (!line) continue;

      let req;
      try {
        req = JSON.parse(line);
      } catch (err) {
        socket.write(JSON.stringify({ id: null, ok: false, error: `Invalid JSON: ${err.message}` }) + '\n');
        continue;
      }

      if (!timingSafeMatch(req.token, EXPECTED_TOKEN)) {
        socket.write(JSON.stringify({ id: req.id ?? null, ok: false, error: 'Unauthorized bridge token' }) + '\n');
        socket.end();
        return;
      }

      const bridgeId = nextBridgeId++;
      const timeoutMs = Math.min(Number(req.timeoutMs || 60000), 120000);
      const timer = setTimeout(() => {
        pending.delete(bridgeId);
        if (!socket.destroyed) {
          socket.write(
            JSON.stringify({
              id: req.id,
              ok: false,
              error: `Chrome extension timed out after ${timeoutMs}ms on method '${req.method}'`,
            }) + '\n'
          );
        }
      }, timeoutMs);

      pending.set(bridgeId, { socket, clientReqId: req.id, timer });
      try {
        writeNativeMessage({ id: bridgeId, method: req.method, params: req.params || {} });
      } catch (err) {
        clearTimeout(timer);
        pending.delete(bridgeId);
        socket.write(JSON.stringify({ id: req.id, ok: false, error: `Failed to write to Chrome: ${err.message}` }) + '\n');
      }
    }
  });

  socket.on('error', () => {});
});

server.on('error', (err) => {
  log(`Unix socket server error: ${err.message}`);
  shutdown(1);
});

server.listen(SOCKET_PATH, () => {
  try { fs.chmodSync(SOCKET_PATH, 0o600); } catch (_) {}
  log(`Native host listening on ${SOCKET_PATH} (pid=${process.pid})`);
});

let exiting = false;
function shutdown(code) {
  if (exiting) return;
  exiting = true;
  for (const [, entry] of pending) {
    clearTimeout(entry.timer);
    if (!entry.socket.destroyed) {
      entry.socket.write(JSON.stringify({ id: entry.clientReqId, ok: false, error: 'Native host shutting down' }) + '\n');
      entry.socket.end();
    }
  }
  pending.clear();
  try { server.close(); } catch (_) {}
  try { if (fs.existsSync(SOCKET_PATH)) fs.unlinkSync(SOCKET_PATH); } catch (_) {}
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

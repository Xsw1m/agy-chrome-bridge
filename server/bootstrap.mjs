import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PLUGIN_DIR = path.resolve(__dirname, '..');
export const TOKEN_PATH = path.join(PLUGIN_DIR, '.bridge-token');
export const NATIVE_HOST_NAME = 'com.agy.chrome_bridge';
export const EXTENSION_ID = 'idbkkbcohbiajbgclohckpbaofelbboo';

export function getNativeMessagingDirs() {
  const home = os.homedir();
  const dirs = [];
  if (process.platform === 'darwin') {
    dirs.push(path.join(home, 'Library/Application Support/Google/Chrome/NativeMessagingHosts'));
    // Also register for Chrome Beta / Canary / Edge / Brave if already installed on the machine
    for (const extra of [
      'Library/Application Support/Google/Chrome Beta/NativeMessagingHosts',
      'Library/Application Support/Google/Chrome Canary/NativeMessagingHosts',
      'Library/Application Support/Microsoft Edge/NativeMessagingHosts',
      'Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts',
    ]) {
      const full = path.join(home, extra);
      if (fs.existsSync(path.dirname(full))) dirs.push(full);
    }
  } else if (process.platform === 'linux') {
    dirs.push(path.join(home, '.config/google-chrome/NativeMessagingHosts'));
    for (const extra of ['.config/chromium/NativeMessagingHosts', '.config/microsoft-edge/NativeMessagingHosts']) {
      const full = path.join(home, extra);
      if (fs.existsSync(path.dirname(full))) dirs.push(full);
    }
  }
  return dirs;
}

export function ensureBridgeSetup({ silent = true } = {}) {
  // 1. Ensure per-machine random auth token (mode 0600)
  let createdToken = false;
  if (!fs.existsSync(TOKEN_PATH) || !fs.readFileSync(TOKEN_PATH, 'utf8').trim()) {
    const token = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(TOKEN_PATH, token + '\n', { mode: 0o600 });
    try { fs.chmodSync(TOKEN_PATH, 0o600); } catch (_) {}
    createdToken = true;
  }

  // 2. Ensure launcher scripts are executable
  for (const script of ['native-host.sh', 'mcp-server.sh']) {
    const p = path.join(PLUGIN_DIR, 'server', script);
    if (fs.existsSync(p)) {
      try { fs.chmodSync(p, 0o755); } catch (_) {}
    }
  }

  // 3. Register / update Chrome Native Messaging Host manifest(s)
  const hostPath = path.join(PLUGIN_DIR, 'server', 'native-host.sh');
  const manifestObj = {
    name: NATIVE_HOST_NAME,
    description: 'AGY Chrome Bridge Native Messaging Host',
    path: hostPath,
    type: 'stdio',
    allowed_origins: [`chrome-extension://${EXTENSION_ID}/`],
  };
  const desired = JSON.stringify(manifestObj, null, 2) + '\n';
  const registeredPaths = [];

  for (const dir of getNativeMessagingDirs()) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const manifestPath = path.join(dir, `${NATIVE_HOST_NAME}.json`);
      const current = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, 'utf8') : '';
      if (current !== desired) {
        fs.writeFileSync(manifestPath, desired, { mode: 0o644 });
      }
      registeredPaths.push(manifestPath);
    } catch (err) {
      if (!silent) process.stderr.write(`[agy-chrome] Warning: could not write ${dir}: ${err.message}\n`);
    }
  }

  return { pluginDir: PLUGIN_DIR, tokenPath: TOKEN_PATH, createdToken, hostPath, registeredPaths };
}

// Allow running directly: node server/bootstrap.mjs
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = ensureBridgeSetup({ silent: false });
  console.log(JSON.stringify(res, null, 2));
}

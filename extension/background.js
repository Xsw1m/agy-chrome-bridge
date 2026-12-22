const NATIVE_HOST_NAME = 'com.agy.chrome_bridge';
const GROUP_PREFIX = 'AGY';
const GROUP_COLORS = ['blue', 'purple', 'cyan', 'green', 'orange', 'pink', 'yellow', 'red'];
const MAX_LOGS = 200;

let nativePort = null;
let connected = false;
let lastError = null;
let reconnectDelayMs = 500;
let reconnectTimer = null;
let hudEnabled = true;

// tabId -> { consoleLogs: [], networkOrder: [], networkMap: Map, pendingDialog: obj|null }
const attachedTabs = new Map();
// tabId -> Promise tail for serializing CDP actions per tab
const tabLocks = new Map();
// tabId set where user clicked "停止接管" in the HUD
const userStoppedTabs = new Set();
// sessionId -> { groupId, title, color, lastTabId } (persisted in chrome.storage.session)
let sessionMap = {};

function log(...args) {
  console.log('[AGY-Chrome]', ...args);
}

async function loadPrefs() {
  try {
    const data = await chrome.storage.local.get('hudEnabled');
    if (typeof data?.hudEnabled === 'boolean') {
      hudEnabled = data.hudEnabled;
    }
  } catch (_) {}
}

async function setHudEnabled(val) {
  hudEnabled = Boolean(val);
  try {
    await chrome.storage.local.set({ hudEnabled });
  } catch (_) {}
  if (!hudEnabled) {
    for (const tabId of attachedTabs.keys()) {
      hudDestroy(tabId).catch(() => {});
    }
  }
}

async function loadSessionMap() {
  try {
    const data = await chrome.storage.session.get('agySessions');
    if (data?.agySessions && typeof data.agySessions === 'object') {
      sessionMap = data.agySessions;
    }
  } catch (_) {}
}

async function saveSessionMap() {
  try {
    await chrome.storage.session.set({ agySessions: sessionMap });
  } catch (_) {}
}

function hashColor(sessionId) {
  let h = 0;
  for (let i = 0; i < sessionId.length; i++) {
    h = (h * 31 + sessionId.charCodeAt(i)) >>> 0;
  }
  return GROUP_COLORS[h % GROUP_COLORS.length];
}

function defaultGroupTitle(sessionId, groupName) {
  if (groupName && typeof groupName === 'string' && groupName.trim()) {
    const clean = groupName.trim().slice(0, 24);
    return clean.startsWith(GROUP_PREFIX) ? clean : `${GROUP_PREFIX}:${clean}`;
  }
  if (!sessionId || sessionId === 'default') return GROUP_PREFIX;
  return `${GROUP_PREFIX}-${sessionId.slice(0, 6)}`;
}

function withTabLock(tabId, fn) {
  const prev = tabLocks.get(tabId) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  tabLocks.set(tabId, next);
  next.finally(() => {
    if (tabLocks.get(tabId) === next) tabLocks.delete(tabId);
  });
  return next;
}

// --- Visual HUD Helpers ---

async function ensureHud(tabId) {
  if (!hudEnabled) return false;
  try {
    const res = await chrome.tabs.sendMessage(tabId, { type: 'hud_ping' });
    if (res?.ok) return true;
  } catch (_) {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['hud.js'] });
      return true;
    } catch (_) {
      return false;
    }
  }
  return true;
}

async function hudAction(tabId, payload, waitMs = 0) {
  if (!hudEnabled) return;
  try {
    const ok = await ensureHud(tabId);
    if (!ok) return;
    await chrome.tabs.sendMessage(tabId, { type: 'hud_action', ...payload });
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
  } catch (_) {}
}

async function hudHideTemp(tabId, hidden) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'hud_hide_temp', hidden: Boolean(hidden) });
  } catch (_) {}
}

async function hudDestroy(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'hud_destroy' });
  } catch (_) {}
}

function shortLabel(raw, fallback = '') {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return fallback;
  return s.length > 18 ? `${s.slice(0, 18)}…` : s;
}

function updateBadge() {
  try {
    if (!chrome.action) return;
    if (connected) {
      chrome.action.setBadgeText({ text: 'ON' });
      chrome.action.setBadgeBackgroundColor({ color: '#16a34a' });
      chrome.action.setTitle({ title: 'AGY Chrome Bridge — connected' });
    } else if (lastError) {
      chrome.action.setBadgeText({ text: '!' });
      chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });
      chrome.action.setTitle({ title: `AGY Chrome Bridge — ${lastError}` });
    } else {
      chrome.action.setBadgeText({ text: 'OFF' });
      chrome.action.setBadgeBackgroundColor({ color: '#6b7280' });
      chrome.action.setTitle({ title: 'AGY Chrome Bridge — disconnected' });
    }
    try {
      chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
    } catch (_) {}
  } catch (_) {}
}

function connectNative() {
  if (nativePort) return;
  try {
    const port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
    nativePort = port;
    connected = true;
    lastError = null;
    reconnectDelayMs = 500;
    updateBadge();

    port.onMessage.addListener((msg) => {
      handleNativeMessage(msg).catch((err) => {
        log('Unhandled native message error:', err);
      });
    });

    port.onDisconnect.addListener(() => {
      const errMsg = chrome.runtime.lastError ? chrome.runtime.lastError.message : 'disconnected';
      log('Native host disconnected:', errMsg);
      nativePort = null;
      connected = false;
      lastError = errMsg;
      updateBadge();
      scheduleReconnect();
    });

    port.postMessage({ type: 'hello', version: chrome.runtime.getManifest().version, extId: chrome.runtime.id });
    log('Connected to native host:', NATIVE_HOST_NAME);
  } catch (err) {
    nativePort = null;
    connected = false;
    lastError = err?.message || String(err);
    updateBadge();
    scheduleReconnect();
  }
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  const delay = reconnectDelayMs;
  reconnectDelayMs = Math.min(reconnectDelayMs * 2, 10000);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectNative();
  }, delay);
}

function sendNative(payload) {
  if (!nativePort) connectNative();
  if (!nativePort) throw new Error('Native host is not connected');
  nativePort.postMessage(payload);
}

// Keep MV3 service worker alive & auto-reconnect if dropped
chrome.alarms.create('agy-keepalive', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'agy-keepalive') {
    if (!nativePort) {
      connectNative();
    } else {
      try {
        nativePort.postMessage({ type: 'ping', ts: Date.now() });
      } catch (_) {
        nativePort = null;
        connected = false;
        connectNative();
      }
    }
  }
});

chrome.runtime.onInstalled.addListener(() => {
  loadPrefs();
  loadSessionMap();
  connectNative();
});
chrome.runtime.onStartup.addListener(() => {
  loadPrefs();
  loadSessionMap();
  connectNative();
});
loadPrefs();
loadSessionMap();
connectNative();

// Track debugger events (console + network + JS dialogs)
chrome.debugger.onEvent.addListener((source, method, params) => {
  const tabId = source.tabId;
  const state = attachedTabs.get(tabId);
  if (!state) return;

  if (method === 'Page.javascriptDialogOpening') {
    state.pendingDialog = {
      type: params.type || 'alert',
      message: params.message || '',
      url: params.url || '',
      defaultPrompt: params.defaultPrompt || '',
      hasBrowserHandler: Boolean(params.hasBrowserHandler),
      ts: Date.now(),
    };
    log(`Dialog opened on tab ${tabId}: [${params.type}] ${params.message}`);
  } else if (method === 'Page.javascriptDialogClosed') {
    state.pendingDialog = null;
  } else if (method === 'Runtime.consoleAPICalled') {
    const text = (params.args || [])
      .map((a) => (a.value !== undefined ? String(a.value) : a.description || a.type))
      .join(' ');
    state.consoleLogs.push({
      ts: Date.now(),
      level: params.type || 'log',
      text: text.slice(0, 2000),
    });
    if (state.consoleLogs.length > MAX_LOGS) state.consoleLogs.shift();
  } else if (method === 'Runtime.exceptionThrown') {
    const ex = params.exceptionDetails || {};
    state.consoleLogs.push({
      ts: Date.now(),
      level: 'exception',
      text: (ex.exception?.description || ex.text || 'Uncaught exception').slice(0, 2000),
    });
    if (state.consoleLogs.length > MAX_LOGS) state.consoleLogs.shift();
  } else if (method === 'Network.requestWillBeSent') {
    const id = params.requestId;
    const entry = {
      requestId: id,
      url: params.request?.url || '',
      method: params.request?.method || '',
      type: params.type || '',
      status: null,
      mimeType: '',
      failed: false,
      errorText: '',
      ts: Date.now(),
    };
    state.networkMap.set(id, entry);
    state.networkOrder.push(id);
    if (state.networkOrder.length > MAX_LOGS) {
      const oldest = state.networkOrder.shift();
      state.networkMap.delete(oldest);
    }
  } else if (method === 'Network.responseReceived') {
    const entry = state.networkMap.get(params.requestId);
    if (entry) {
      entry.status = params.response?.status ?? null;
      entry.mimeType = params.response?.mimeType || '';
    }
  } else if (method === 'Network.loadingFailed') {
    const entry = state.networkMap.get(params.requestId);
    if (entry) {
      entry.failed = true;
      entry.errorText = params.errorText || 'failed';
    }
  }
});

chrome.debugger.onDetach.addListener((source) => {
  attachedTabs.delete(source.tabId);
  hudDestroy(source.tabId).catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  attachedTabs.delete(tabId);
  userStoppedTabs.delete(tabId);
  let changed = false;
  for (const [, s] of Object.entries(sessionMap)) {
    if (s.lastTabId === tabId) {
      s.lastTabId = null;
      changed = true;
    }
  }
  if (changed) saveSessionMap();
});

// Popup & HUD internal messaging
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'hud_stop_tab') {
    const tabId = sender?.tab?.id;
    if (typeof tabId === 'number') {
      userStoppedTabs.add(tabId);
      attachedTabs.delete(tabId);
      chrome.debugger.detach({ tabId }).catch(() => {});
      hudDestroy(tabId).catch(() => {});
      log(`User clicked Stop/Take Over on tab ${tabId}`);
    }
    sendResponse({ ok: true });
    return false;
  }
  if (msg?.type === 'get_popup_state') {
    Promise.all([loadPrefs(), chrome.tabGroups.query({})]).then(([, groups]) => {
      const agyGroups = groups.filter((g) => (g.title || '').startsWith(GROUP_PREFIX));
      const pendingDialogs = [];
      for (const [tabId, st] of attachedTabs) {
        if (st.pendingDialog) pendingDialogs.push({ tabId, ...st.pendingDialog });
      }
      sendResponse({
        connected,
        lastError,
        hudEnabled,
        version: chrome.runtime.getManifest().version,
        extId: chrome.runtime.id,
        attachedCount: attachedTabs.size,
        agyGroups: agyGroups.map((g) => ({ id: g.id, title: g.title, color: g.color })),
        pendingDialogs,
      });
    });
    return true;
  }
  if (msg?.type === 'set_hud_enabled') {
    setHudEnabled(Boolean(msg.enabled)).then(() => sendResponse({ ok: true, hudEnabled }));
    return true;
  }
  if (msg?.type === 'reconnect') {
    if (nativePort) {
      try { nativePort.disconnect(); } catch (_) {}
      nativePort = null;
    }
    connected = false;
    connectNative();
    sendResponse({ ok: true });
    return false;
  }
  if (msg?.type === 'detach_all') {
    const ids = Array.from(attachedTabs.keys());
    Promise.all(
      ids.map((tabId) =>
        Promise.all([
          chrome.debugger.detach({ tabId }).catch(() => {}),
          hudDestroy(tabId).catch(() => {}),
        ])
      )
    ).then(() => {
      attachedTabs.clear();
      sendResponse({ ok: true, detached: ids.length });
    });
    return true;
  }
});

// --- CDP & Session Helpers ---

async function ensureDebugger(tabId) {
  if (attachedTabs.has(tabId)) return;
  userStoppedTabs.delete(tabId);
  try {
    await chrome.debugger.attach({ tabId }, '1.3');
  } catch (err) {
    if (String(err?.message || '').includes('Another debugger is already attached')) {
      await chrome.debugger.detach({ tabId }).catch(() => {});
      await chrome.debugger.attach({ tabId }, '1.3');
    } else {
      throw err;
    }
  }
  attachedTabs.set(tabId, {
    consoleLogs: [],
    networkOrder: [],
    networkMap: new Map(),
    pendingDialog: null,
  });
  await Promise.all([
    cdp(tabId, 'Page.enable').catch(() => {}),
    cdp(tabId, 'Runtime.enable').catch(() => {}),
    cdp(tabId, 'DOM.enable').catch(() => {}),
    cdp(tabId, 'Network.enable').catch(() => {}),
  ]);
  await hudAction(tabId, { statusText: '已连接并接管当前标签页' });
}

function assertNotStopped(tabId) {
  if (userStoppedTabs.has(tabId)) {
    throw new Error(`User clicked "停止接管" (Stop / Take Over) on tab ${tabId}. Pause and ask the user before resuming.`);
  }
}

function cdp(tabId, method, params = {}) {
  return chrome.debugger.sendCommand({ tabId }, method, params);
}

async function getOrCreateSessionGroup(tabId, windowId, sessionId, groupName) {
  await loadSessionMap();
  const sid = sessionId || 'default';
  const existing = sessionMap[sid];
  const title = defaultGroupTitle(sid, groupName || existing?.groupName);
  const color = existing?.color || hashColor(sid);

  if (existing?.groupId != null) {
    try {
      const grp = await chrome.tabGroups.get(existing.groupId);
      if (grp && grp.windowId === windowId) {
        await chrome.tabs.group({ groupId: grp.id, tabIds: [tabId] });
        if (groupName && grp.title !== title) {
          await chrome.tabGroups.update(grp.id, { title }).catch(() => {});
        }
        sessionMap[sid] = { ...existing, groupId: grp.id, title, color: grp.color || color, lastTabId: tabId };
        await saveSessionMap();
        return sessionMap[sid];
      }
    } catch (_) {}
  }

  const matching = await chrome.tabGroups.query({ title, windowId });
  if (matching.length > 0) {
    const grp = matching[0];
    await chrome.tabs.group({ groupId: grp.id, tabIds: [tabId] });
    sessionMap[sid] = { groupId: grp.id, title, color: grp.color || color, groupName: groupName || existing?.groupName, lastTabId: tabId };
    await saveSessionMap();
    return sessionMap[sid];
  }

  const groupId = await chrome.tabs.group({ tabIds: [tabId] });
  await chrome.tabGroups.update(groupId, { title, color });
  sessionMap[sid] = { groupId, title, color, groupName: groupName || existing?.groupName, lastTabId: tabId };
  await saveSessionMap();
  return sessionMap[sid];
}

async function resolveTabId(tabId, sessionId) {
  if (typeof tabId === 'number' && Number.isFinite(tabId)) {
    return tabId;
  }
  await loadSessionMap();
  const sid = sessionId || 'default';
  const sess = sessionMap[sid];

  if (sess?.lastTabId != null) {
    try {
      const t = await chrome.tabs.get(sess.lastTabId);
      if (t) return t.id;
    } catch (_) {}
  }

  if (sess?.groupId != null) {
    try {
      const groupTabs = await chrome.tabs.query({ groupId: sess.groupId });
      if (groupTabs.length > 0) {
        const activeInGroup = groupTabs.find((t) => t.active);
        return (activeInGroup || groupTabs[groupTabs.length - 1]).id;
      }
    } catch (_) {}
  }

  const title = defaultGroupTitle(sid, sess?.groupName);
  const groups = await chrome.tabGroups.query({ title });
  if (groups.length > 0) {
    const groupTabs = await chrome.tabs.query({ groupId: groups[0].id });
    if (groupTabs.length > 0) {
      return groupTabs[groupTabs.length - 1].id;
    }
  }

  const activeTabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (activeTabs.length > 0) return activeTabs[0].id;
  const all = await chrome.tabs.query({});
  if (all.length > 0) return all[0].id;
  throw new Error('No open Chrome tabs found');
}

function waitForTabComplete(tabId, timeoutMs = 15000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      resolve();
    };
    const onUpdated = (updatedId, info) => {
      if (updatedId === tabId && info.status === 'complete') finish();
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.get(tabId).then((t) => {
      if (t.status === 'complete') finish();
    }).catch(finish);
  });
}

async function evalInTab(tabId, expression, awaitPromise = true) {
  await ensureDebugger(tabId);
  const st = attachedTabs.get(tabId);
  if (st?.pendingDialog) {
    throw new Error(
      `Tab ${tabId} has a blocking JS dialog (${st.pendingDialog.type}: "${st.pendingDialog.message}"). ` +
        `Call chrome_handle_dialog first.`
    );
  }
  const res = await cdp(tabId, 'Runtime.evaluate', {
    expression,
    awaitPromise,
    returnByValue: true,
    userGesture: true,
  });
  if (res.exceptionDetails) {
    const msg = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation failed';
    throw new Error(msg);
  }
  return res.result?.value;
}

function refToSelector(ref, selector) {
  if (ref) {
    const normalized = ref.startsWith('@') ? ref.slice(1) : ref;
    return `[data-agy-ref="${normalized}"]`;
  }
  return selector;
}

async function getViewportInfo(tabId) {
  const vp = await evalInTab(
    tabId,
    `({ width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1 })`,
    false
  );
  return vp && vp.width > 0 && vp.height > 0 ? vp : { width: 1280, height: 800, dpr: 1 };
}

async function scaleCoordsIfNeeded(tabId, x, y, imageWidth, imageHeight) {
  const iw = Number(imageWidth);
  const ih = Number(imageHeight);
  if (iw > 0 && ih > 0) {
    const vp = await getViewportInfo(tabId);
    return {
      x: x * (vp.width / iw),
      y: y * (vp.height / ih),
    };
  }
  return { x, y };
}

function parseImageDimensions(base64, format) {
  try {
    const bin = atob(base64.slice(0, 65536));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (format === 'png' && bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
      const width = ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
      const height = ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (format === 'jpeg' && bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
      let i = 2;
      while (i < bytes.length) {
        if (bytes[i] !== 0xff) { i += 1; continue; }
        while (i < bytes.length && bytes[i] === 0xff) i += 1;
        if (i >= bytes.length) break;
        const marker = bytes[i++];
        if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) continue;
        if (i + 2 > bytes.length) break;
        const len = (bytes[i] << 8) | bytes[i + 1];
        if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
          if (i + 7 > bytes.length) break;
          const height = (bytes[i + 3] << 8) | bytes[i + 4];
          const width = (bytes[i + 5] << 8) | bytes[i + 6];
          return width > 0 && height > 0 ? { width, height } : null;
        }
        i += len;
      }
    }
  } catch (_) {}
  return null;
}

function resolveModifierMask(modifiers) {
  if (typeof modifiers === 'number' && Number.isFinite(modifiers)) return modifiers;
  if (!Array.isArray(modifiers)) return 0;
  let mask = 0;
  for (const item of modifiers) {
    const k = String(item || '').toLowerCase();
    if (k === 'alt' || k === 'option') mask |= 1;
    else if (k === 'control' || k === 'ctrl') mask |= 2;
    else if (k === 'meta' || k === 'command' || k === 'cmd') mask |= 4;
    else if (k === 'shift') mask |= 8;
  }
  return mask;
}

const FIND_DEEP_HELPER = `
  function findDeepWithOffset(root, sel, offX = 0, offY = 0, win = window) {
    try {
      const direct = root.querySelector(sel);
      if (direct) return { el: direct, offX, offY, win };
    } catch (_) {}
    const all = root.querySelectorAll ? root.querySelectorAll('*') : [];
    for (const node of all) {
      if (node.shadowRoot) {
        const hit = findDeepWithOffset(node.shadowRoot, sel, offX, offY, win);
        if (hit) return hit;
      }
      if (node.tagName === 'IFRAME') {
        try {
          const doc = node.contentDocument;
          if (doc) {
            const fr = node.getBoundingClientRect();
            const cs = win.getComputedStyle(node);
            const bl = parseFloat(cs.borderLeftWidth || '0') || 0;
            const bt = parseFloat(cs.borderTopWidth || '0') || 0;
            const hit = findDeepWithOffset(doc, sel, offX + fr.left + bl, offY + fr.top + bt, node.contentWindow || win);
            if (hit) return hit;
          }
        } catch (_) {}
      }
    }
    return null;
  }
  function getElemMeta(hit) {
    const el = hit.el;
    const r = el.getBoundingClientRect();
    const label = (
      el.getAttribute('aria-label') ||
      el.getAttribute('placeholder') ||
      el.innerText ||
      el.getAttribute('title') ||
      el.tagName.toLowerCase()
    ).replace(/\\s+/g, ' ').trim().slice(0, 40);
    return {
      x: hit.offX + r.left + r.width / 2,
      y: hit.offY + r.top + r.height / 2,
      box: {
        left: hit.offX + r.left,
        top: hit.offY + r.top,
        width: r.width,
        height: r.height,
      },
      label,
      tag: el.tagName.toLowerCase(),
    };
  }
`;

function findCdpNodeByAttrOrFile(node, refAttrValue, selector) {
  if (!node) return null;
  const attrs = node.attributes || [];
  const getAttr = (name) => {
    for (let i = 0; i < attrs.length; i += 2) {
      if (attrs[i] === name) return attrs[i + 1];
    }
    return null;
  };

  if (refAttrValue && getAttr('data-agy-ref') === refAttrValue) {
    return node.nodeId;
  }
  if (!refAttrValue && selector === 'input[type="file"]' && node.localName === 'input' && (getAttr('type') || '').toLowerCase() === 'file') {
    return node.nodeId;
  }

  const subtrees = [];
  if (node.children) subtrees.push(...node.children);
  if (node.shadowRoots) subtrees.push(...node.shadowRoots);
  if (node.contentDocument) subtrees.push(node.contentDocument);

  for (const child of subtrees) {
    const found = findCdpNodeByAttrOrFile(child, refAttrValue, selector);
    if (found) return found;
  }
  return null;
}

// --- Command Handlers ---

const handlers = {
  async status(params = {}) {
    await Promise.all([loadPrefs(), loadSessionMap()]);
    const sid = params._sessionId || 'default';
    const tabs = await chrome.tabs.query({});
    const groups = await chrome.tabGroups.query({});
    const agyGroups = groups.filter((g) => (g.title || '').startsWith(GROUP_PREFIX));
    const pendingDialogs = [];
    for (const [tabId, st] of attachedTabs) {
      if (st.pendingDialog) pendingDialogs.push({ tabId, ...st.pendingDialog });
    }
    return {
      connected,
      hudEnabled,
      version: chrome.runtime.getManifest().version,
      extId: chrome.runtime.id,
      sessionId: sid,
      mySession: sessionMap[sid] || null,
      tabCount: tabs.length,
      attachedTabs: Array.from(attachedTabs.keys()),
      agyGroups: agyGroups.map((g) => ({ id: g.id, windowId: g.windowId, title: g.title, color: g.color })),
      pendingDialogs,
    };
  },

  async list_tabs(params = {}) {
    await loadSessionMap();
    const sid = params._sessionId || 'default';
    const myGroupId = sessionMap[sid]?.groupId ?? null;
    const tabs = await chrome.tabs.query({});
    const groups = await chrome.tabGroups.query({});
    const groupById = new Map(groups.map((g) => [g.id, g]));
    return {
      sessionId: sid,
      myGroupId,
      tabs: tabs.map((t) => {
        const g = groupById.get(t.groupId);
        const title = g?.title || '';
        const st = attachedTabs.get(t.id);
        return {
          tabId: t.id,
          windowId: t.windowId,
          title: t.title || '',
          url: t.url || '',
          active: !!t.active,
          status: t.status || '',
          groupId: t.groupId,
          groupTitle: title,
          inAgyGroup: title.startsWith(GROUP_PREFIX),
          isMySession: myGroupId !== null && t.groupId === myGroupId,
          debuggerAttached: Boolean(st),
          pendingDialog: st?.pendingDialog || null,
        };
      }),
    };
  },

  async open_tab(params = {}) {
    const { url, tabId, active = false, inGroup = true, groupName, waitForLoad = true, _sessionId } = params;
    if (!url) throw new Error('url is required');

    let tab;
    let groupInfo = null;
    if (typeof tabId === 'number') {
      userStoppedTabs.delete(tabId);
      tab = await chrome.tabs.update(tabId, { url, active: Boolean(active) });
    } else {
      tab = await chrome.tabs.create({ url, active: Boolean(active) });
      if (inGroup) {
        try {
          groupInfo = await getOrCreateSessionGroup(tab.id, tab.windowId, _sessionId, groupName);
        } catch (err) {
          log('Tab group assignment skipped:', err.message);
        }
      }
    }

    if (waitForLoad) {
      await waitForTabComplete(tab.id, 15000);
    }
    const updated = await chrome.tabs.get(tab.id);
    if (_sessionId && sessionMap[_sessionId]) {
      sessionMap[_sessionId].lastTabId = updated.id;
      await saveSessionMap();
    }
    return {
      tabId: updated.id,
      windowId: updated.windowId,
      title: updated.title || '',
      url: updated.url || url,
      status: updated.status || '',
      sessionId: _sessionId || 'default',
      group: groupInfo ? { id: groupInfo.groupId, title: groupInfo.title, color: groupInfo.color } : null,
    };
  },

  async attach_tab(params = {}) {
    const sid = params._sessionId || 'default';
    const tabId = await resolveTabId(params.tabId, sid);
    userStoppedTabs.delete(tabId);
    const tab = await chrome.tabs.get(tabId);
    let groupInfo = null;
    if (params.moveToGroup) {
      groupInfo = await getOrCreateSessionGroup(tabId, tab.windowId, sid, params.groupName);
    } else {
      await loadSessionMap();
      sessionMap[sid] = { ...(sessionMap[sid] || {}), lastTabId: tabId };
      await saveSessionMap();
    }
    if (params.activate) {
      await chrome.tabs.update(tabId, { active: true });
    }
    await ensureDebugger(tabId);
    return {
      tabId,
      title: tab.title || '',
      url: tab.url || '',
      sessionId: sid,
      group: groupInfo ? { id: groupInfo.groupId, title: groupInfo.title, color: groupInfo.color } : null,
      debuggerAttached: true,
    };
  },

  async close_tab(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    await hudDestroy(tabId);
    if (attachedTabs.has(tabId)) {
      await chrome.debugger.detach({ tabId }).catch(() => {});
      attachedTabs.delete(tabId);
    }
    await chrome.tabs.remove(tabId);
    return { closed: true, tabId };
  },

  async close_session(params = {}) {
    await loadSessionMap();
    const sid = params._sessionId || 'default';
    const sess = sessionMap[sid];
    if (!sess?.groupId) {
      return { sessionId: sid, closedTabIds: [], message: 'No active tab group for this session' };
    }
    let groupTabs = [];
    try {
      groupTabs = await chrome.tabs.query({ groupId: sess.groupId });
    } catch (_) {}

    const closedTabIds = [];
    for (const t of groupTabs) {
      await hudDestroy(t.id);
      if (attachedTabs.has(t.id)) {
        await chrome.debugger.detach({ tabId: t.id }).catch(() => {});
        attachedTabs.delete(t.id);
      }
      await chrome.tabs.remove(t.id).catch(() => {});
      closedTabIds.push(t.id);
    }
    delete sessionMap[sid];
    await saveSessionMap();
    return { sessionId: sid, closedTabIds };
  },

  async snapshot(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    return withTabLock(tabId, async () => {
      await ensureDebugger(tabId);
      const st = attachedTabs.get(tabId);
      if (st?.pendingDialog) {
        return {
          tabId,
          blockedByDialog: true,
          pendingDialog: st.pendingDialog,
          note: 'Page has an open JavaScript dialog. Call chrome_handle_dialog to accept or dismiss it.',
        };
      }

      await hudAction(tabId, { statusText: '正在读取页面结构…' });

      const maxElements = Math.min(Number(params.maxElements || 300), 600);
      const maxTextChars = Math.min(Number(params.maxTextChars || 4000), 20000);
      const includeCursorPointer = params.includeCursorPointer !== false;
      const viewportOnly = Boolean(params.viewportOnly);

      const script = `(() => {
        const interactiveSelector = [
          'a[href]',
          'button',
          'input',
          'textarea',
          'select',
          'summary',
          '[role="button"]',
          '[role="link"]',
          '[role="tab"]',
          '[role="menuitem"]',
          '[role="textbox"]',
          '[role="combobox"]',
          '[role="checkbox"]',
          '[role="radio"]',
          '[role="switch"]',
          '[role="slider"]',
          '[role="spinbutton"]',
          '[role="option"]',
          '[role="listbox"]',
          '[role="treeitem"]',
          '[contenteditable="true"]',
          '[contenteditable=""]',
          '[tabindex]:not([tabindex="-1"])'
        ].join(',');

        const collected = [];
        const seen = new Set();
        const crossOriginIframes = [];

        function clearRefs(root) {
          if (!root || !root.querySelectorAll) return;
          root.querySelectorAll('[data-agy-ref]').forEach(el => el.removeAttribute('data-agy-ref'));
          for (const el of root.querySelectorAll('*')) {
            if (el.id === '__agy_chrome_hud_host__') continue;
            if (el.shadowRoot) clearRefs(el.shadowRoot);
            if (el.tagName === 'IFRAME') {
              try { if (el.contentDocument) clearRefs(el.contentDocument); } catch (_) {}
            }
          }
        }
        clearRefs(document);

        function walk(root, offX, offY, win, frameDepth) {
          if (!root || !root.querySelectorAll || frameDepth > 4) return;
          for (const el of root.querySelectorAll(interactiveSelector)) {
            if (el.id === '__agy_chrome_hud_host__') continue;
            if (!seen.has(el)) {
              seen.add(el);
              collected.push({ el, offX, offY, win, frameDepth, kind: 'explicit' });
            }
          }

          const all = root.querySelectorAll('*');
          for (const el of all) {
            if (el.id === '__agy_chrome_hud_host__') continue;
            if (el.shadowRoot) {
              walk(el.shadowRoot, offX, offY, win, frameDepth);
            }
            if (el.tagName === 'IFRAME') {
              const fr = el.getBoundingClientRect();
              try {
                const doc = el.contentDocument;
                if (doc) {
                  const cs = win.getComputedStyle(el);
                  const bl = parseFloat(cs.borderLeftWidth || '0') || 0;
                  const bt = parseFloat(cs.borderTopWidth || '0') || 0;
                  walk(doc, offX + fr.left + bl, offY + fr.top + bt, el.contentWindow || win, frameDepth + 1);
                }
              } catch (_) {
                if (fr.width > 0 && fr.height > 0) {
                  crossOriginIframes.push({
                    src: (el.getAttribute('src') || '').slice(0, 200),
                    title: el.getAttribute('title') || '',
                    rect: {
                      x: Math.round(offX + fr.left + fr.width / 2),
                      y: Math.round(offY + fr.top + fr.height / 2),
                      w: Math.round(fr.width),
                      h: Math.round(fr.height),
                    },
                  });
                }
              }
            }

            if (${includeCursorPointer} && !seen.has(el)) {
              const tag = el.tagName;
              if (tag === 'DIV' || tag === 'SPAN' || tag === 'LI' || tag === 'LABEL' || tag === 'SVG') {
                const cs = win.getComputedStyle(el);
                if (cs.cursor === 'pointer' && cs.display !== 'none' && cs.visibility !== 'hidden') {
                  const r = el.getBoundingClientRect();
                  if (r.width >= 8 && r.height >= 8 && r.width <= win.innerWidth * 0.9 && r.height <= 220) {
                    const hasInteractiveChild = el.querySelector && el.querySelector(interactiveSelector);
                    if (!hasInteractiveChild) {
                      const txt = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim();
                      if (txt.length > 0 && txt.length <= 120) {
                        seen.add(el);
                        collected.push({ el, offX, offY, win, frameDepth, kind: 'cursor-pointer' });
                      }
                    }
                  }
                }
              }
            }
          }
        }
        walk(document, 0, 0, window, 0);

        const items = [];
        let idx = 0;
        for (const entry of collected) {
          if (items.length >= ${maxElements}) break;
          const { el, offX, offY, win, frameDepth, kind } = entry;
          const tag = el.tagName.toLowerCase();
          const type = (el.getAttribute('type') || '').toLowerCase();
          const isFileInput = tag === 'input' && type === 'file';
          const rect = el.getBoundingClientRect();
          const style = win.getComputedStyle(el);
          const visible = style.display !== 'none' && style.visibility !== 'hidden' && parseFloat(style.opacity || '1') > 0 && rect.width > 0 && rect.height > 0;
          if (!visible && !isFileInput) continue;

          const absX = Math.round(offX + rect.left + rect.width / 2);
          const absY = Math.round(offY + rect.top + rect.height / 2);
          const inViewport = absX >= 0 && absY >= 0 && absX <= window.innerWidth && absY <= window.innerHeight;
          if (${viewportOnly} && !inViewport && !isFileInput) continue;

          idx += 1;
          const refId = 'e' + idx;
          el.setAttribute('data-agy-ref', refId);

          const ariaLabel = el.getAttribute('aria-label') || '';
          const placeholder = el.getAttribute('placeholder') || '';
          const titleAttr = el.getAttribute('title') || '';
          const role = el.getAttribute('role') || '';
          const rawText = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
          let value = '';
          if (tag === 'input' || tag === 'textarea' || tag === 'select') {
            value = type === 'password' ? '***' : String(el.value || '').slice(0, 120);
          } else if (el.getAttribute('aria-valuenow') !== null) {
            value = String(el.getAttribute('aria-valuenow'));
          }

          const selectOptions = tag === 'select'
            ? Array.from(el.options).slice(0, 30).map((o) => ({
                value: o.value,
                label: (o.label || o.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80),
                ...(o.selected ? { selected: true } : {}),
                ...(o.disabled ? { disabled: true } : {}),
              }))
            : null;

          const item = {
            ref: '@' + refId,
            tag,
            ...(type ? { type } : {}),
            ...(role ? { role } : {}),
            ...(kind === 'cursor-pointer' ? { clickable: 'cursor-pointer' } : {}),
            ...(ariaLabel ? { ariaLabel: ariaLabel.slice(0, 120) } : {}),
            ...(placeholder ? { placeholder: placeholder.slice(0, 120) } : {}),
            ...(rawText ? { text: rawText.slice(0, 120) } : {}),
            ...(titleAttr && !ariaLabel ? { title: titleAttr.slice(0, 100) } : {}),
            ...(value ? { value } : {}),
            ...(selectOptions ? { options: selectOptions } : {}),
            ...(el.getAttribute('aria-valuemin') !== null ? { min: el.getAttribute('aria-valuemin'), max: el.getAttribute('aria-valuemax') } : {}),
            ...(el.getAttribute('aria-expanded') !== null ? { expanded: el.getAttribute('aria-expanded') === 'true' } : {}),
            ...(el.getAttribute('aria-selected') === 'true' ? { selected: true } : {}),
            ...(el.disabled ? { disabled: true } : {}),
            ...(el.checked ? { checked: true } : {}),
            ...(isFileInput ? { isFileInput: true, accept: el.getAttribute('accept') || '' } : {}),
            ...(frameDepth > 0 ? { inIframe: frameDepth } : {}),
            visible,
            inViewport,
            rect: { x: absX, y: absY, w: Math.round(rect.width), h: Math.round(rect.height) },
          };
          items.push(item);
        }

        const bodyText = (document.body?.innerText || '')
          .replace(/[ \\t]+/g, ' ')
          .replace(/\\n{3,}/g, '\\n\\n')
          .trim()
          .slice(0, ${maxTextChars});

        return {
          title: document.title,
          url: location.href,
          viewport: { width: window.innerWidth, height: window.innerHeight, scrollY: Math.round(window.scrollY) },
          elementCount: items.length,
          elements: items,
          ...(crossOriginIframes.length > 0 ? { crossOriginIframes } : {}),
          textExcerpt: bodyText,
        };
      })()`;

      const data = await evalInTab(tabId, script, false);
      return { tabId, ...data };
    });
  },

  async click(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    return withTabLock(tabId, async () => {
      assertNotStopped(tabId);
      const { ref, selector, x, y, imageWidth, imageHeight, button = 'left', clickCount = 1, _fastHud = false } = params;
      await ensureDebugger(tabId);

      let cx = x;
      let cy = y;
      let box = null;
      let elemLabel = '';
      const sel = refToSelector(ref, selector);

      if (sel) {
        const meta = await evalInTab(
          tabId,
          `(() => {
            ${FIND_DEEP_HELPER}
            const hit = findDeepWithOffset(document, ${JSON.stringify(sel)});
            if (!hit) return null;
            hit.el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
            const hit2 = findDeepWithOffset(document, ${JSON.stringify(sel)}) || hit;
            return getElemMeta(hit2);
          })()`,
          false
        );
        if (!meta) throw new Error(`Element not found: ${ref || selector}`);
        cx = meta.x;
        cy = meta.y;
        box = meta.box;
        elemLabel = meta.label;
      } else if (typeof cx === 'number' && typeof cy === 'number') {
        const scaled = await scaleCoordsIfNeeded(tabId, cx, cy, imageWidth, imageHeight);
        cx = scaled.x;
        cy = scaled.y;
      }

      if (typeof cx !== 'number' || typeof cy !== 'number') {
        throw new Error('Provide ref, selector, or numeric (x, y) coordinates');
      }

      const name = shortLabel(elemLabel, ref || selector || `(${Math.round(cx)}, ${Math.round(cy)})`);
      const verb = clickCount === 2 ? '双击' : button === 'right' ? '右键' : '点击';
      await hudAction(
        tabId,
        {
          statusText: `正在${verb}「${name}」`,
          cursorTag: `${verb}「${name}」`,
          x: cx,
          y: cy,
          box,
          ripple: true,
        },
        _fastHud ? 0 : 210
      );
      assertNotStopped(tabId);

      await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx, y: cy, button: 'none' });
      await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button, clickCount });
      await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button, clickCount });
      const st = attachedTabs.get(tabId);
      return {
        tabId,
        clicked: true,
        x: Math.round(cx),
        y: Math.round(cy),
        target: ref || selector || 'coords',
        ...(st?.pendingDialog ? { pendingDialog: st.pendingDialog } : {}),
      };
    });
  },

  async hover(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    return withTabLock(tabId, async () => {
      assertNotStopped(tabId);
      const { ref, selector, x, y, imageWidth, imageHeight, _fastHud = false } = params;
      await ensureDebugger(tabId);
      let cx = x;
      let cy = y;
      let box = null;
      let elemLabel = '';
      const sel = refToSelector(ref, selector);

      if (sel) {
        const meta = await evalInTab(
          tabId,
          `(() => {
            ${FIND_DEEP_HELPER}
            const hit = findDeepWithOffset(document, ${JSON.stringify(sel)});
            if (!hit) return null;
            hit.el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
            const hit2 = findDeepWithOffset(document, ${JSON.stringify(sel)}) || hit;
            return getElemMeta(hit2);
          })()`,
          false
        );
        if (!meta) throw new Error(`Element not found: ${ref || selector}`);
        cx = meta.x;
        cy = meta.y;
        box = meta.box;
        elemLabel = meta.label;
      } else if (typeof cx === 'number' && typeof cy === 'number') {
        const scaled = await scaleCoordsIfNeeded(tabId, cx, cy, imageWidth, imageHeight);
        cx = scaled.x;
        cy = scaled.y;
      }

      if (typeof cx !== 'number' || typeof cy !== 'number') {
        throw new Error('Provide ref, selector, or numeric (x, y) coordinates');
      }

      const name = shortLabel(elemLabel, ref || selector || `(${Math.round(cx)}, ${Math.round(cy)})`);
      await hudAction(
        tabId,
        {
          statusText: `正在悬停「${name}」`,
          cursorTag: `悬停「${name}」`,
          x: cx,
          y: cy,
          box,
          ripple: false,
        },
        _fastHud ? 0 : 200
      );
      assertNotStopped(tabId);

      await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx, y: cy, button: 'none' });
      return { tabId, hovered: true, x: Math.round(cx), y: Math.round(cy), target: ref || selector || 'coords' };
    });
  },

  async drag(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    return withTabLock(tabId, async () => {
      assertNotStopped(tabId);
      const { fromRef, fromSelector, fromX, fromY, toRef, toSelector, toX, toY, imageWidth, imageHeight, steps = 10, _fastHud = false } = params;
      await ensureDebugger(tabId);

      async function resolvePoint(r, s, px, py) {
        const sel = refToSelector(r, s);
        if (sel) {
          const meta = await evalInTab(
            tabId,
            `(() => {
              ${FIND_DEEP_HELPER}
              const hit = findDeepWithOffset(document, ${JSON.stringify(sel)});
              if (!hit) return null;
              hit.el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
              const hit2 = findDeepWithOffset(document, ${JSON.stringify(sel)}) || hit;
              return getElemMeta(hit2);
            })()`,
            false
          );
          if (!meta) throw new Error(`Element not found: ${r || s}`);
          return meta;
        }
        if (typeof px === 'number' && typeof py === 'number') {
          const scaled = await scaleCoordsIfNeeded(tabId, px, py, imageWidth, imageHeight);
          return { x: scaled.x, y: scaled.y, box: null, label: '' };
        }
        throw new Error('Must provide source/target ref, selector, or numeric (x, y)');
      }

      const start = await resolvePoint(fromRef, fromSelector, fromX, fromY);
      const end = await resolvePoint(toRef, toSelector, toX, toY);
      const n = Math.max(2, Math.min(Number(steps || 10), 40));

      const name = shortLabel(start.label, fromRef || fromSelector || '元素');
      await hudAction(
        tabId,
        {
          statusText: `正在拖拽「${name}」`,
          cursorTag: `拖拽「${name}」`,
          x: start.x,
          y: start.y,
          box: start.box,
          ripple: true,
        },
        _fastHud ? 0 : 210
      );
      assertNotStopped(tabId);

      await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: start.x, y: start.y, button: 'none' });
      await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: start.x, y: start.y, button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= n; i++) {
        assertNotStopped(tabId);
        const ix = start.x + ((end.x - start.x) * i) / n;
        const iy = start.y + ((end.y - start.y) * i) / n;
        await hudAction(tabId, { x: ix, y: iy, cursorTag: `拖拽中…`, instant: true });
        await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: ix, y: iy, button: 'left', buttons: 1 });
        await new Promise((r) => setTimeout(r, 20));
      }
      await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: end.x, y: end.y, button: 'left', buttons: 0, clickCount: 1 });
      await hudAction(tabId, { statusText: `已完成拖拽`, cursorTag: `已释放`, x: end.x, y: end.y, box: end.box, ripple: true });
      return { tabId, dragged: true, from: { x: Math.round(start.x), y: Math.round(start.y) }, to: { x: Math.round(end.x), y: Math.round(end.y) } };
    });
  },

  async select(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    return withTabLock(tabId, async () => {
      assertNotStopped(tabId);
      const { ref, selector, value, label, _fastHud = false } = params;
      const sel = refToSelector(ref, selector);
      if (!sel) throw new Error('ref or selector is required');
      if (value === undefined && label === undefined) throw new Error('value or label is required');

      const meta = await evalInTab(
        tabId,
        `(() => {
          ${FIND_DEEP_HELPER}
          const hit = findDeepWithOffset(document, ${JSON.stringify(sel)});
          if (!hit) return null;
          hit.el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
          const hit2 = findDeepWithOffset(document, ${JSON.stringify(sel)}) || hit;
          return getElemMeta(hit2);
        })()`,
        false
      );
      if (meta) {
        const chosen = shortLabel(label ?? value, '下拉项');
        await hudAction(
          tabId,
          {
            statusText: `正在选择下拉项「${chosen}」`,
            cursorTag: `选择「${chosen}」`,
            x: meta.x,
            y: meta.y,
            box: meta.box,
            ripple: true,
          },
          _fastHud ? 0 : 180
        );
      }

      const res = await evalInTab(
        tabId,
        `(() => {
          ${FIND_DEEP_HELPER}
          const hit = findDeepWithOffset(document, ${JSON.stringify(sel)});
          if (!hit) return { found: false };
          const el = hit.el;
          if (el.tagName !== 'SELECT') return { found: true, notSelect: true, tag: el.tagName.toLowerCase() };
          const opts = Array.from(el.options);
          const match = opts.find(o =>
            (${value !== undefined} && o.value === ${JSON.stringify(value ?? '')}) ||
            (${label !== undefined} && o.text.trim() === ${JSON.stringify(label ?? '')})
          );
          if (!match) return { found: true, matched: false, available: opts.map(o => ({ value: o.value, label: o.text.trim() })).slice(0, 30) };
          el.value = match.value;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return { found: true, matched: true, selectedValue: match.value, selectedLabel: match.text.trim() };
        })()`,
        false
      );

      if (!res?.found) throw new Error(`Element not found: ${ref || selector}`);
      if (res.notSelect) throw new Error(`Element is <${res.tag}>, not <select>. Use chrome_click for custom dropdowns.`);
      if (!res.matched) throw new Error(`Option not found. Available options: ${JSON.stringify(res.available)}`);
      return { tabId, ...res };
    });
  },

  async handle_dialog(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    const { accept = true, promptText } = params;
    await ensureDebugger(tabId);
    const st = attachedTabs.get(tabId);
    const prevDialog = st?.pendingDialog || null;
    const cdpParams = { accept: Boolean(accept) };
    if (typeof promptText === 'string') cdpParams.promptText = promptText;
    await cdp(tabId, 'Page.handleJavaScriptDialog', cdpParams);
    if (st) st.pendingDialog = null;
    await hudAction(tabId, {
      statusText: accept ? '已确认浏览器原生弹窗' : '已取消浏览器原生弹窗',
    });
    return { tabId, handled: true, accept: Boolean(accept), dialog: prevDialog };
  },

  async fill(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    return withTabLock(tabId, async () => {
      assertNotStopped(tabId);
      const { ref, selector, text, clear = true, submit = false, _fastHud = false } = params;
      if (typeof text !== 'string') throw new Error('text (string) is required');
      const sel = refToSelector(ref, selector);
      if (!sel) throw new Error('ref or selector is required');
      await ensureDebugger(tabId);

      const meta = await evalInTab(
        tabId,
        `(() => {
          ${FIND_DEEP_HELPER}
          const hit = findDeepWithOffset(document, ${JSON.stringify(sel)});
          if (!hit) return null;
          hit.el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
          const hit2 = findDeepWithOffset(document, ${JSON.stringify(sel)}) || hit;
          return getElemMeta(hit2);
        })()`,
        false
      );
      if (!meta) throw new Error(`Element not found: ${ref || selector}`);

      const name = shortLabel(meta.label, '输入框');
      await hudAction(
        tabId,
        {
          statusText: `正在向「${name}」填入文本 (${text.length}字)`,
          cursorTag: `输入 (${text.length}字)`,
          x: meta.x,
          y: meta.y,
          box: meta.box,
          ripple: true,
        },
        _fastHud ? 0 : 190
      );
      assertNotStopped(tabId);

      const prep = await evalInTab(
        tabId,
        `(() => {
          ${FIND_DEEP_HELPER}
          const hit = findDeepWithOffset(document, ${JSON.stringify(sel)});
          if (!hit) return { found: false };
          const el = hit.el;
          const win = hit.win;
          el.focus();
          const tag = el.tagName.toLowerCase();
          const isEditable = el.isContentEditable;
          if (tag === 'input' || tag === 'textarea') {
            const proto = tag === 'textarea' ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            const nextVal = ${clear ? JSON.stringify(text) : `(el.value || '') + ${JSON.stringify(text)}`};
            if (setter) setter.call(el, nextVal);
            else el.value = nextVal;
            el.dispatchEvent(new win.InputEvent('input', { bubbles: true, cancelable: true, data: ${JSON.stringify(text)}, inputType: 'insertText' }));
            el.dispatchEvent(new win.Event('change', { bubbles: true }));
            return { found: true, mode: 'native-setter', length: el.value.length };
          }
          if (isEditable) {
            if (${Boolean(clear)}) {
              const range = el.ownerDocument.createRange();
              range.selectNodeContents(el);
              const selection = win.getSelection();
              selection.removeAllRanges();
              selection.addRange(range);
            }
            return { found: true, mode: 'contenteditable' };
          }
          return { found: true, mode: 'cdp-insert' };
        })()`,
        false
      );

      if (!prep?.found) throw new Error(`Element not found: ${ref || selector}`);

      if (prep.mode === 'contenteditable' || prep.mode === 'cdp-insert') {
        if (clear && prep.mode === 'contenteditable') {
          await cdp(tabId, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
          await cdp(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
        }
        await cdp(tabId, 'Input.insertText', { text });
      }

      if (submit) {
        await cdp(tabId, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        await cdp(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      }

      return { tabId, filled: true, mode: prep.mode, chars: text.length };
    });
  },

  async press_key(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    return withTabLock(tabId, async () => {
      assertNotStopped(tabId);
      const { key, modifiers = 0 } = params;
      if (!key) throw new Error('key is required');
      await ensureDebugger(tabId);
      await hudAction(tabId, { statusText: `正在按键 ${key}` });

      const keyMap = {
        Enter: { code: 'Enter', vk: 13, text: '\r' },
        Escape: { code: 'Escape', vk: 27 },
        Tab: { code: 'Tab', vk: 9 },
        Backspace: { code: 'Backspace', vk: 8 },
        Delete: { code: 'Delete', vk: 46 },
        ArrowUp: { code: 'ArrowUp', vk: 38 },
        ArrowDown: { code: 'ArrowDown', vk: 40 },
        ArrowLeft: { code: 'ArrowLeft', vk: 37 },
        ArrowRight: { code: 'ArrowRight', vk: 39 },
        PageUp: { code: 'PageUp', vk: 33 },
        PageDown: { code: 'PageDown', vk: 34 },
        Home: { code: 'Home', vk: 36 },
        End: { code: 'End', vk: 35 },
        Space: { code: 'Space', vk: 32, key: ' ', text: ' ' },
        ' ': { code: 'Space', vk: 32, key: ' ', text: ' ' },
      };
      const upper = key.length === 1 ? key.toUpperCase() : key;
      const fallbackCode = key.length === 1
        ? (/[A-Za-z]/.test(key) ? `Key${upper}` : /[0-9]/.test(key) ? `Digit${key}` : key)
        : key;
      const info = keyMap[key] || { code: fallbackCode, vk: upper.charCodeAt(0), ...(key.length === 1 ? { text: key } : {}) };
      const k = info.key || key;
      const mask = resolveModifierMask(modifiers);
      const hasCommandModifier = (mask & (1 | 2 | 4)) !== 0;

      const downParams = {
        type: 'keyDown',
        key: k,
        code: info.code,
        windowsVirtualKeyCode: info.vk,
        nativeVirtualKeyCode: info.vk,
        modifiers: mask,
      };
      if (info.text !== undefined && !hasCommandModifier) {
        downParams.text = info.text;
        downParams.unmodifiedText = info.text;
      }

      await cdp(tabId, 'Input.dispatchKeyEvent', downParams);
      await cdp(tabId, 'Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: k,
        code: info.code,
        windowsVirtualKeyCode: info.vk,
        nativeVirtualKeyCode: info.vk,
        modifiers: mask,
      });
      return { tabId, pressed: key, modifiers: mask };
    });
  },

  async upload_file(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    return withTabLock(tabId, async () => {
      assertNotStopped(tabId);
      const { ref, selector, files } = params;
      if (!Array.isArray(files) || files.length === 0) {
        throw new Error('files must be a non-empty array of absolute local file paths');
      }
      await ensureDebugger(tabId);
      const fileLabel = files.map((f) => f.split('/').pop()).join(', ');
      await hudAction(tabId, { statusText: `正在上传文件：${shortLabel(fileLabel, '本地文件')}` });

      const sel = refToSelector(ref, selector) || 'input[type="file"]';
      const refVal = ref ? (ref.startsWith('@') ? ref.slice(1) : ref) : null;

      const doc = await cdp(tabId, 'DOM.getDocument', { depth: -1, pierce: true });
      let nodeId = null;

      try {
        const queried = await cdp(tabId, 'DOM.querySelector', { nodeId: doc.root.nodeId, selector: sel });
        nodeId = queried?.nodeId || null;
      } catch (_) {}

      if (!nodeId) {
        nodeId = findCdpNodeByAttrOrFile(doc.root, refVal, sel);
      }

      if (!nodeId) {
        throw new Error(`File input not found for selector: ${sel}`);
      }

      await cdp(tabId, 'DOM.setFileInputFiles', { nodeId, files });

      await evalInTab(
        tabId,
        `(() => {
          ${FIND_DEEP_HELPER}
          const hit = findDeepWithOffset(document, ${JSON.stringify(sel)});
          if (hit?.el) hit.el.dispatchEvent(new hit.win.Event('change', { bubbles: true }));
        })()`,
        false
      ).catch(() => {});

      return { tabId, uploaded: true, selector: sel, files };
    });
  },

  async scroll(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    return withTabLock(tabId, async () => {
      assertNotStopped(tabId);
      await ensureDebugger(tabId);
      const { direction = 'down', amount = 600, deltaX, deltaY, ref, selector, x, y, imageWidth, imageHeight } = params;
      const sel = refToSelector(ref, selector);

      if ((direction === 'top' || direction === 'bottom') && deltaX === undefined && deltaY === undefined) {
        await hudAction(tabId, { statusText: direction === 'top' ? '正在回到顶部' : '正在滚到底部' });
        const pos = await evalInTab(
          tabId,
          `(() => {
            ${FIND_DEEP_HELPER}
            const hit = ${sel ? `findDeepWithOffset(document, ${JSON.stringify(sel)})` : 'null'};
            if (hit?.el) {
              hit.el.scrollTop = ${JSON.stringify(direction)} === 'top' ? 0 : hit.el.scrollHeight;
              return { scrollX: Math.round(hit.el.scrollLeft), scrollY: Math.round(hit.el.scrollTop), scrollHeight: hit.el.scrollHeight };
            }
            if (${JSON.stringify(direction)} === 'top') window.scrollTo(0, 0);
            else window.scrollTo(0, document.body.scrollHeight);
            return { scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY), scrollHeight: document.body.scrollHeight };
          })()`,
          false
        );
        return { tabId, ...pos };
      }

      let cx;
      let cy;
      if (sel) {
        const meta = await evalInTab(
          tabId,
          `(() => {
            ${FIND_DEEP_HELPER}
            const hit = findDeepWithOffset(document, ${JSON.stringify(sel)});
            if (!hit) return null;
            return getElemMeta(hit);
          })()`,
          false
        );
        if (!meta) throw new Error(`Element not found: ${ref || selector}`);
        cx = meta.x;
        cy = meta.y;
      } else if (typeof x === 'number' && typeof y === 'number') {
        const scaled = await scaleCoordsIfNeeded(tabId, x, y, imageWidth, imageHeight);
        cx = scaled.x;
        cy = scaled.y;
      } else {
        const vp = await getViewportInfo(tabId);
        cx = vp.width / 2;
        cy = vp.height / 2;
      }

      const dx = typeof deltaX === 'number' && Number.isFinite(deltaX) ? deltaX : 0;
      const dy = typeof deltaY === 'number' && Number.isFinite(deltaY)
        ? deltaY
        : (direction === 'up' ? -Number(amount) : Number(amount));

      await hudAction(tabId, {
        statusText: dy < 0 ? '正在向上滚动' : '正在向下滚动',
        cursorTag: `scroll ${Math.round(dy)}`,
        x: cx,
        y: cy,
      });

      await cdp(tabId, 'Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: cx,
        y: cy,
        deltaX: dx,
        deltaY: dy,
      });

      const pos = await evalInTab(
        tabId,
        `({ scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY), scrollHeight: document.body?.scrollHeight || 0 })`,
        false
      ).catch(() => ({}));

      return { tabId, x: Math.round(cx), y: Math.round(cy), deltaX: dx, deltaY: dy, ...pos };
    });
  },

  async wait(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    const { ms, selector, text, urlContains, timeoutMs = 15000 } = params;
    if (typeof ms === 'number' && !selector && !text && !urlContains) {
      await new Promise((r) => setTimeout(r, Math.min(ms, 30000)));
      return { tabId, waitedMs: ms };
    }

    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      assertNotStopped(tabId);
      if (urlContains) {
        const t = await chrome.tabs.get(tabId);
        if ((t.url || '').includes(urlContains)) return { tabId, matched: 'url', url: t.url };
      }
      if (selector) {
        const found = await evalInTab(
          tabId,
          `(() => { ${FIND_DEEP_HELPER} return Boolean(findDeepWithOffset(document, ${JSON.stringify(selector)})); })()`,
          false
        );
        if (found) return { tabId, matched: 'selector', selector };
      }
      if (text) {
        const found = await evalInTab(
          tabId,
          `Boolean((document.body?.innerText || '').includes(${JSON.stringify(text)}))`,
          false
        );
        if (found) return { tabId, matched: 'text', text };
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error(`Wait timed out after ${timeoutMs}ms`);
  },

  async screenshot(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    const { format = 'png', quality = 85, fullPage = false } = params;
    await ensureDebugger(tabId);
    const viewport = await getViewportInfo(tabId).catch(() => null);
    // Hide HUD temporarily so screenshots remain 100% clean
    await hudHideTemp(tabId, true);
    await new Promise((r) => setTimeout(r, 40));
    try {
      const opts = { format, fromSurface: true, captureBeyondViewport: Boolean(fullPage) };
      if (format === 'jpeg') opts.quality = quality;
      const res = await cdp(tabId, 'Page.captureScreenshot', opts);
      const imageDimensions = parseImageDimensions(res.data, format);
      return {
        tabId,
        format,
        mimeType: format === 'jpeg' ? 'image/jpeg' : 'image/png',
        ...(viewport ? { viewport } : {}),
        ...(imageDimensions ? { imageDimensions } : {}),
        base64: res.data,
      };
    } finally {
      await hudHideTemp(tabId, false);
    }
  },

  async run_actions(params = {}) {
    const sid = params._sessionId || 'default';
    const tabId = await resolveTabId(params.tabId, sid);
    const {
      actions,
      stopOnError = true,
      includeSnapshot = false,
      includeScreenshot = false,
    } = params;
    if (!Array.isArray(actions) || actions.length === 0) {
      throw new Error('actions must be a non-empty array');
    }

    const ALLOWED = new Set([
      'click',
      'fill',
      'hover',
      'drag',
      'select',
      'press_key',
      'scroll',
      'wait',
      'navigate',
      'handle_dialog',
    ]);

    const steps = [];
    let failedIndex = null;

    for (let i = 0; i < actions.length; i++) {
      assertNotStopped(tabId);
      const step = actions[i] || {};
      const action = String(step.action || '');
      const stepParams = {
        ...(step.params && typeof step.params === 'object' ? step.params : {}),
        tabId,
        _sessionId: sid,
        _fastHud: true,
      };

      try {
        if (!ALLOWED.has(action)) {
          throw new Error(`Unsupported batch action: ${action}`);
        }
        let result;
        if (action === 'navigate') {
          if (!stepParams.url) throw new Error('navigate action requires params.url');
          result = await handlers.open_tab({
            tabId,
            url: stepParams.url,
            waitForLoad: stepParams.waitForLoad !== false,
            _sessionId: sid,
          });
        } else {
          result = await handlers[action](stepParams);
        }

        let expectation = null;
        if (step.expect && typeof step.expect === 'object') {
          expectation = await handlers.wait({
            tabId,
            _sessionId: sid,
            selector: step.expect.selector,
            text: step.expect.text,
            urlContains: step.expect.urlContains,
            timeoutMs: step.expect.timeoutMs ?? 10000,
          });
        } else if (typeof step.waitMs === 'number' && step.waitMs > 0) {
          await new Promise((r) => setTimeout(r, Math.min(step.waitMs, 30000)));
        }

        steps.push({
          index: i,
          action,
          ok: true,
          result,
          ...(expectation ? { expectation } : {}),
        });
      } catch (err) {
        steps.push({
          index: i,
          action,
          ok: false,
          error: err?.message || String(err),
        });
        failedIndex = i;
        if (stopOnError) break;
      }
    }

    const out = {
      tabId,
      completed: failedIndex === null,
      executed: steps.length,
      failedIndex,
      steps,
    };

    if (includeSnapshot) {
      try {
        out.snapshot = await handlers.snapshot({ tabId, _sessionId: sid });
      } catch (err) {
        out.snapshotError = err?.message || String(err);
      }
    }

    if (includeScreenshot) {
      try {
        out._screenshot = await handlers.screenshot({ tabId, _sessionId: sid, format: 'jpeg', quality: 80 });
      } catch (err) {
        out.screenshotError = err?.message || String(err);
      }
    }

    return out;
  },

  async evaluate(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    const { expression } = params;
    if (!expression) throw new Error('expression is required');
    const value = await evalInTab(tabId, expression, true);
    return { tabId, value };
  },

  async console_logs(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    await ensureDebugger(tabId);
    const state = attachedTabs.get(tabId);
    const limit = Math.min(Number(params.limit || 50), MAX_LOGS);
    return {
      tabId,
      logs: state.consoleLogs.slice(-limit),
    };
  },

  async network_logs(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    await ensureDebugger(tabId);
    const state = attachedTabs.get(tabId);
    if (params.getBodyRequestId) {
      const body = await cdp(tabId, 'Network.getResponseBody', { requestId: params.getBodyRequestId });
      return { tabId, requestId: params.getBodyRequestId, ...body };
    }
    const limit = Math.min(Number(params.limit || 50), MAX_LOGS);
    const filter = params.urlContains || '';
    const all = state.networkOrder
      .map((id) => state.networkMap.get(id))
      .filter((r) => r && (!filter || r.url.includes(filter)));
    return {
      tabId,
      requests: all.slice(-limit),
    };
  },

  async cdp_send(params = {}) {
    const tabId = await resolveTabId(params.tabId, params._sessionId);
    const { method, cdpParams = {} } = params;
    if (!method) throw new Error('method is required');
    await ensureDebugger(tabId);
    const result = await cdp(tabId, method, cdpParams);
    return { tabId, method, result };
  },
};

async function handleNativeMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'pong') return;
  const { id, method, params } = msg;
  if (id === undefined || !method) return;

  const fn = handlers[method];
  if (!fn) {
    sendNative({ id, ok: false, error: `Unknown method: ${method}` });
    return;
  }

  try {
    const result = await fn(params || {});
    sendNative({ id, ok: true, result });
  } catch (err) {
    sendNative({ id, ok: false, error: err?.message || String(err) });
  }
}

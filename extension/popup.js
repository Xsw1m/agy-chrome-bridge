function refresh() {
  chrome.runtime.sendMessage({ type: 'get_popup_state' }, (res) => {
    if (!res) return;
    document.getElementById('dot').classList.toggle('on', Boolean(res.connected));
    document.getElementById('ver').textContent = `v${res.version || '1.2.0'}`;
    document.getElementById('status').textContent = res.connected ? '已连接到 AGY 本地桥' : '未连接';
    document.getElementById('attached').textContent = String(res.attachedCount ?? 0);
    document.getElementById('hudToggle').checked = res.hudEnabled !== false;

    const groups = res.agyGroups || [];
    document.getElementById('groupCount').textContent = String(groups.length);
    const groupsEl = document.getElementById('groups');
    groupsEl.innerHTML = '';
    for (const g of groups) {
      const span = document.createElement('span');
      span.className = 'pill';
      span.textContent = g.title;
      groupsEl.appendChild(span);
    }

    const dialogs = res.pendingDialogs || [];
    document.getElementById('dialogs').textContent =
      dialogs.length > 0 ? `待处理弹窗 (${dialogs.length})：${dialogs[0].type} - ${dialogs[0].message}` : '';

    document.getElementById('extId').textContent = res.extId || '-';
    document.getElementById('err').textContent = !res.connected && res.lastError ? `错误：${res.lastError}` : '';
  });
}

document.getElementById('hudToggle').addEventListener('change', (e) => {
  chrome.runtime.sendMessage({ type: 'set_hud_enabled', enabled: e.target.checked }, () => refresh());
});

document.getElementById('reconnect').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'reconnect' }, () => setTimeout(refresh, 300));
});

document.getElementById('detach').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'detach_all' }, () => setTimeout(refresh, 200));
});

refresh();

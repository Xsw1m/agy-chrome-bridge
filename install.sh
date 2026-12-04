#!/bin/sh
set -e

SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
TARGET_DIR="$HOME/.gemini/config/plugins/agy-chrome"

find_node() {
  if command -v node >/dev/null 2>&1; then
    command -v node
    return 0
  fi
  if [ -d "$HOME/.nvm/versions/node" ]; then
    cand="$(ls -1d "$HOME/.nvm/versions/node"/v*/bin/node 2>/dev/null | sort -V | tail -n 1)"
    if [ -n "$cand" ] && [ -x "$cand" ]; then
      echo "$cand"
      return 0
    fi
  fi
  for cand in \
    "$HOME/.volta/bin/node" \
    "$HOME/.fnm/current/bin/node" \
    "/opt/homebrew/bin/node" \
    "/usr/local/bin/node" \
    "/usr/bin/node"; do
    if [ -x "$cand" ]; then
      echo "$cand"
      return 0
    fi
  done
  return 1
}

NODE_BIN="$(find_node || true)"
if [ -z "$NODE_BIN" ]; then
  echo "[agy-chrome] Error: Node.js (>= 18) is required but was not found." >&2
  exit 1
fi

echo "[agy-chrome] Using Node: $NODE_BIN ($("$NODE_BIN" -v))"

# If run from a clone outside ~/.gemini/config/plugins/agy-chrome, sync into target dir
if [ "$SRC_DIR" != "$TARGET_DIR" ]; then
  echo "[agy-chrome] Installing plugin files to $TARGET_DIR ..."
  mkdir -p "$TARGET_DIR"
  rsync -a --exclude='.git' --exclude='.bridge-token' --exclude='.DS_Store' --exclude='node_modules' "$SRC_DIR/" "$TARGET_DIR/"
fi

chmod +x "$TARGET_DIR/install.sh" "$TARGET_DIR/server/native-host.sh" "$TARGET_DIR/server/mcp-server.sh"

echo "[agy-chrome] Bootstrapping per-machine auth token and Chrome Native Messaging host..."
"$NODE_BIN" "$TARGET_DIR/server/bootstrap.mjs"

echo "[agy-chrome] Running end-to-end verification tests..."
"$NODE_BIN" "$TARGET_DIR/test/verify-bridge.mjs"

cat <<EOF

============================================================
 AGY Chrome Bridge 安装完成！
============================================================
最后一步（仅需 1 次）：在你的 Chrome 浏览器加载扩展
  1. Chrome 地址栏打开：chrome://extensions
  2. 开启右上角「开发者模式」
  3. 点击左上角「加载已解压的扩展程序」，选择目录：
     $TARGET_DIR/extension
     （如之前已加载过，点卡片右下角 ↻ 刷新即可）
  4. 扩展图标出现绿色 ON 徽标即表示连接成功！
============================================================
EOF

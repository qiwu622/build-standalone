#!/usr/bin/env bash
set -euo pipefail

if ! command -v pkg >/dev/null || [[ "${PREFIX:-}" != */com.termux/files/usr ]]; then
  echo '请在 Android 的 Termux 中运行此脚本。' >&2
  exit 1
fi

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

if ! command -v node >/dev/null; then
  pkg install -y nodejs-lts npm
elif ! command -v npm >/dev/null; then
  pkg install -y npm
fi

bash scripts/install.sh "$@"
echo '启动服务：npm run start:background'
echo '用支持本机连接器的浏览器打开启动命令显示的地址。'

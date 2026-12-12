#!/usr/bin/env bash
# 在 README.md 顶部注入指向 README.zh-CN.md 的中文说明横幅（幂等）。
#
# 上游会持续修改 README.md。同步上游后如果冲突并采用上游版本，
# 运行本脚本即可把横幅补回来，其余内容保持上游原样。
#
# 用法：
#   i18n/apply-readme-banner.sh

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
README="$ROOT/README.md"
MARKER='<!-- i18n:readme-banner -->'

if [ ! -f "$README" ]; then
  echo "未找到 README.md：$README" >&2
  exit 1
fi

if grep -qF "$MARKER" "$README"; then
  echo "README 中文横幅已存在，无需处理。"
  exit 0
fi

eol=$'\n'
if head -n1 "$README" | grep -q $'\r'; then
  eol=$'\r\n'
fi

tmp="${README}.i18n-tmp"
trap 'rm -f "$tmp"' EXIT

{
  printf '%s%s' "$MARKER" "$eol"
  printf '%s%s' '> **简体中文说明**：[README.zh-CN.md](./README.zh-CN.md) — 本仓库是 [Tamaweb](https://github.com/autosam/Tamaweb) 的简体中文本地化分支。' "$eol"
  printf '%s' "$eol"
  cat "$README"
} >"$tmp"

mv "$tmp" "$README"
trap - EXIT
echo "已写入 README 中文横幅。"

#!/usr/bin/env bash
# 将 i18n/fonts/ 中的 Fusion Pixel 字体更新到上游最新 release。
#
# 用法：
#   i18n/update-font.sh          # 更新到最新 release
#   i18n/update-font.sh --check  # 仅检查是否落后（落后时退出码 2）
#
# 依赖：curl，以及 unzip 或 python3 / python。
# Windows 可在 Git Bash / WSL 中运行。
#
# 说明：网站运行时始终使用仓库内已提交的字体文件（离线 PWA 不能依赖外网）。
# 本脚本负责在开发时把字体更新到最新版，更新后需提交 i18n/fonts/。

set -euo pipefail

REPO="TakWolf/fusion-pixel-font"
API="https://api.github.com/repos/${REPO}/releases/latest"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FONT_DIR="$ROOT/i18n/fonts"
FONT_FILE="fusion-pixel-12px-proportional-zh_hans.woff2"
VERSION_FILE="$FONT_DIR/version.json"

CHECK=0
for arg in "$@"; do
  case "$arg" in
    --check) CHECK=1 ;;
    -h|--help)
      awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "${BASH_SOURCE[0]}"
      exit 0
      ;;
    *)
      echo "未知参数：$arg" >&2
      exit 1
      ;;
  esac
done

command -v curl >/dev/null 2>&1 || {
  echo "缺少命令：curl" >&2
  exit 1
}

PYTHON=""
if command -v python3 >/dev/null 2>&1; then
  PYTHON="python3"
elif command -v python >/dev/null 2>&1; then
  PYTHON="python"
fi

if [ "$CHECK" = 0 ] && ! command -v unzip >/dev/null 2>&1 && [ -z "$PYTHON" ]; then
  echo "缺少解压工具：请安装 unzip，或确保 python3 / python 可用。" >&2
  exit 1
fi

extract_fonts() {
  local zip="$1" dest="$2"
  if command -v unzip >/dev/null 2>&1; then
    unzip -o -j "$zip" '*zh_hans.otf.woff2' -d "$dest" >/dev/null
    unzip -o -j "$zip" 'OFL.txt' -d "$dest" >/dev/null
    return
  fi
  "$PYTHON" - "$zip" "$dest" <<'PY'
import os
import shutil
import sys
import zipfile

zip_path, dest = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(zip_path) as archive:
    for name in archive.namelist():
        base = os.path.basename(name)
        if base.endswith('zh_hans.otf.woff2') or name == 'OFL.txt':
            with archive.open(name) as src, open(os.path.join(dest, base), 'wb') as out:
                shutil.copyfileobj(src, out)
PY
}

auth=()
if [ -n "${GITHUB_TOKEN:-}" ]; then
  auth=(-H "Authorization: Bearer ${GITHUB_TOKEN}")
fi

echo "==> 查询最新 release：${REPO}"
json="$(curl -fsSL ${auth[@]+"${auth[@]}"} "$API")" || {
  echo "获取 release 失败。若触发 GitHub API 限流，可设置 GITHUB_TOKEN 后重试。" >&2
  exit 1
}

tag="$(printf '%s' "$json" \
  | grep -o '"tag_name"[[:space:]]*:[[:space:]]*"[^"]*"' \
  | head -n1 \
  | sed 's/.*"\([^"]*\)"$/\1/')"

if [ -z "$tag" ]; then
  echo "未能从 release 中解析出版本号。" >&2
  exit 1
fi

if [ "$CHECK" = 1 ]; then
  installed=""
  if [ -f "$VERSION_FILE" ]; then
    installed="$(grep -o '"release"[[:space:]]*:[[:space:]]*"[^"]*"' "$VERSION_FILE" \
      | head -n1 \
      | sed 's/.*"\([^"]*\)"$/\1/')"
  fi
  if [ "$installed" = "$tag" ]; then
    echo "字体已是最新：$tag"
    exit 0
  fi
  echo "字体需要更新：已安装 ${installed:-未知}，最新 $tag" >&2
  exit 2
fi

asset="$(printf '%s' "$json" \
  | grep -o 'https://[^"]*12px-proportional[^"]*woff2[^"]*\.zip' \
  | head -n1)"

if [ -z "$asset" ]; then
  echo "未能从 release 中解析出 12px 比例版 WOFF2 资产。" >&2
  exit 1
fi

echo "==> 最新版本：$tag"
echo "==> 资产：$(basename "$asset")"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

curl -fsSL -o "$tmp/font.zip" "$asset"
extract_fonts "$tmp/font.zip" "$tmp"

new_font="$(find "$tmp" -maxdepth 1 -name '*zh_hans.otf.woff2' | head -n1)"
if [ -z "$new_font" ]; then
  echo "压缩包中未找到简体中文字体文件。" >&2
  exit 1
fi

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    "$PYTHON" -c 'import hashlib,sys;print(hashlib.sha256(open(sys.argv[1],"rb").read()).hexdigest())' "$1"
  fi
}

new_sha="$(sha256 "$new_font")"

if [ -f "$FONT_DIR/$FONT_FILE" ] && [ "$(sha256 "$FONT_DIR/$FONT_FILE")" = "$new_sha" ]; then
  echo "==> 已是最新字体（$tag），无需更新。"
  exit 0
fi

mkdir -p "$FONT_DIR"
cp "$new_font" "$FONT_DIR/$FONT_FILE"
cp "$tmp/OFL.txt" "$FONT_DIR/OFL.txt"

cat >"$VERSION_FILE" <<EOF
{
  "family": "Fusion Pixel Font",
  "repository": "https://github.com/${REPO}",
  "release": "${tag}",
  "asset": "$(basename "$asset")",
  "file": "${FONT_FILE}",
  "sha256": "${new_sha}",
  "updated_at": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
EOF

echo "==> 字体已更新：$tag"
echo "    $FONT_DIR/$FONT_FILE"
echo "    sha256 $new_sha"
echo
echo "下一步：本地启动游戏确认中文渲染正常，然后提交 i18n/fonts/。"

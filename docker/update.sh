#!/usr/bin/env bash
# 更新已部署的 Tamaweb Docker 实例。
#
# 默认行为：从 GHCR 拉取最新镜像 -> 重新打上本地 tag -> 重建容器 -> 健康检查。
# CI（.github/workflows/docker.yml）会在 main 分支推送后自动发布镜像。
#
# 用法：
#   docker/update.sh                 # 拉取最新镜像并重启
#   docker/update.sh --build         # 从当前源码重新构建并重启
#   docker/update.sh --git --build   # 先 git pull，再重新构建
#   docker/update.sh --prune         # 更新成功后清理悬空镜像
#
# 环境变量：
#   TAMAWEB_IMAGE      镜像地址，默认 ghcr.io/cyloime/tamaweb:latest
#   TAMAWEB_CONTAINER  容器名，默认 tamaweb
#   TAMAWEB_PORT       宿主机端口，默认 8080（也可在 .env 中配置）
#
# 私有镜像需要先登录：
#   docker login ghcr.io -u <GitHub 用户名> -p <Personal Access Token>

set -euo pipefail

IMAGE="${TAMAWEB_IMAGE:-ghcr.io/cyloime/tamaweb:latest}"
LOCAL_IMAGE="tamaweb-zh:latest"
CONTAINER="${TAMAWEB_CONTAINER:-tamaweb}"

BUILD=0
GIT_PULL=0
PRUNE=0

usage() {
  awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "${BASH_SOURCE[0]}"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --build) BUILD=1 ;;
    --git) GIT_PULL=1 ;;
    --prune) PRUNE=1 ;;
    --image)
      shift
      [ $# -gt 0 ] || { echo "--image 需要一个参数" >&2; exit 1; }
      IMAGE="$1"
      ;;
    -h|--help) usage; exit 0 ;;
    *)
      echo "未知参数：$1" >&2
      usage >&2
      exit 1
      ;;
  esac
  shift
done

command -v docker >/dev/null 2>&1 || {
  echo "未找到 docker 命令。" >&2
  exit 1
}

if docker compose version >/dev/null 2>&1; then
  DC=(docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  DC=(docker-compose)
else
  echo "未找到 docker compose / docker-compose。" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ ! -f "$ROOT/docker-compose.yml" ]; then
  if [ -f "./docker-compose.yml" ]; then
    ROOT="$(pwd)"
  else
    echo "未找到 docker-compose.yml（应在脚本上级目录或当前目录）。" >&2
    exit 1
  fi
fi
cd "$ROOT"

if [ "$GIT_PULL" = 1 ]; then
  echo "==> 拉取最新代码"
  git -C "$ROOT" pull --ff-only
fi

if [ "$BUILD" = 1 ]; then
  echo "==> 从当前源码构建镜像"
  "${DC[@]}" build --pull
else
  echo "==> 拉取镜像：$IMAGE"
  if ! docker pull "$IMAGE"; then
    echo "拉取失败。若镜像为私有，请先执行：" >&2
    echo "  docker login ghcr.io -u <GitHub 用户名> -p <Personal Access Token>" >&2
    exit 1
  fi
  docker tag "$IMAGE" "$LOCAL_IMAGE"
fi

prev_image="$(docker inspect -f '{{.Image}}' "$CONTAINER" 2>/dev/null || true)"

echo "==> 重建容器"
"${DC[@]}" up -d --no-build --force-recreate

echo "==> 等待健康检查"
status=""
for _ in $(seq 1 30); do
  status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$CONTAINER" 2>/dev/null || true)"
  case "$status" in
    healthy|none) break ;;
  esac
  sleep 2
done

port="${TAMAWEB_PORT:-}"
if [ -z "$port" ] && [ -f "$ROOT/.env" ]; then
  port="$(grep -E '^TAMAWEB_PORT=' "$ROOT/.env" | tail -n1 | cut -d= -f2- | tr -d '"' | tr -d "'")"
fi
port="${port:-8080}"

if command -v curl >/dev/null 2>&1; then
  code="$(curl -fsS -o /dev/null -w '%{http_code}' "http://127.0.0.1:${port}/healthz" || true)"
  echo "==> /healthz 返回：${code:-请求失败}"
fi

if [ "$status" != "healthy" ] && [ "$status" != "none" ]; then
  echo "!! 容器健康检查未通过：${status}" >&2
  "${DC[@]}" logs --tail=50 "$CONTAINER" || true
  if [ -n "$prev_image" ]; then
    echo >&2
    echo "可回滚到更新前的镜像：" >&2
    echo "  docker tag ${prev_image} ${LOCAL_IMAGE}" >&2
    echo "  ${DC[*]} up -d --no-build --force-recreate" >&2
  fi
  exit 1
fi

if [ "$PRUNE" = 1 ]; then
  echo "==> 清理悬空镜像"
  docker image prune -f
fi

echo "==> 更新完成：http://127.0.0.1:${port}/"

# Tamaweb 中文版 Docker 部署说明

本文档说明如何将已汉化的 Tamaweb 纯静态前端项目打包为轻量级 Nginx 容器镜像（实测约 109 MB），并部署到 Linux 服务器。

---

## 一、部署相关文件说明

| 文件路径 | 作用 |
|---|---|
| `Dockerfile` | 基于 `nginx:1.27-alpine` 构建静态站点镜像，注入入口脚本、复制静态资源并内置 `/healthz` 健康检查 |
| `docker/99-tamaweb-enter.sh` | 容器启动脚本：根据环境变量在 `tmpfs` 中动态生成或关闭 `__enter` 口令鉴权配置（兼容只读容器） |
| `.dockerignore` | 排除 `.git`、`AGENTS.md`、`CLAUDE.md`、`docs/`、`scripts/`、`README*.md`、`i18n/*.sh`、`.pdn`/`.flp` 源文件等，防止开发或私有文件进入镜像 |
| `docker/nginx.conf` | Nginx 站点配置：开启 UTF-8、Gzip 压缩、`.webmanifest` / `.otf` MIME 支持、分类型缓存策略、基础安全响应头及引用可选 `__enter` 鉴权 |
| `docker-compose.yml` | Compose 编排文件：默认映射宿主机 `8080` 端口，支持可选 `ENTER_TOKEN` / `ENTER_TTL_DAYS` 环境变量，启用 `read_only` 只读根文件系统 |
| `docker/update.sh` | 一键更新已部署实例：拉取 GHCR 最新镜像（或本地重建）、重建容器并执行健康检查 |

---

## 二、环境要求

- 服务器已安装 **Docker Engine**（20.10+）与 **Docker Compose v2**（`docker compose` 命令可用）。
- 项目为纯前端游戏，存档保存在玩家浏览器的 `IndexedDB` / `localStorage` 中，**服务端无需数据库或持久化卷**。
- 构建与运行资源开销极低，1C512M 云服务器即可流畅运行。

---

## 三、部署方式

### 方式 A：在服务器上拉取代码并直接构建（推荐）

1. 将仓库同步到服务器目录（如 `/opt/tamaweb`）：

   ```bash
   cd /opt/tamaweb
   ```

2. 一键构建并后台启动：

   ```bash
   docker compose up -d --build
   ```

   默认监听宿主机 **`8080`** 端口（访问 `http://服务器IP:8080/`）。

3. 如需修改对外端口（例如改用 `3000` 或直接占用 `80`）：

   ```bash
   TAMAWEB_PORT=3000 docker compose up -d --build
   ```

   或在同目录新建 `.env` 文件固定配置：

   ```env
   TAMAWEB_PORT=8080
   ```

---

### 方式 B：本地打包镜像，再上传到服务器（适合服务器网络受限场景）

1. 在本地仓库根目录构建镜像：

   > 注意：如果本地是 ARM 架构（如 Apple Silicon），而线上服务器是常见 `x86_64`（amd64）主机，请加上 `--platform linux/amd64`。

   ```bash
   docker build --platform linux/amd64 -t tamaweb-zh:latest .
   ```

2. 导出并压缩镜像包：

   ```bash
   docker save tamaweb-zh:latest | gzip > tamaweb-zh.tar.gz
   ```

3. 上传到服务器（将 `user@your-server` 替换为你的服务器地址）：

   ```bash
   scp tamaweb-zh.tar.gz docker-compose.yml user@your-server:/opt/tamaweb/
   ```

4. 登录服务器导入镜像并启动：

   ```bash
   cd /opt/tamaweb
   docker load < tamaweb-zh.tar.gz
   docker compose up -d --no-build
   ```

---

### 方式 C：不使用 Compose，直接用 `docker run`

```bash
docker build -t tamaweb-zh:latest .

# 可选：如需开启口令访问，追加 -e ENTER_TOKEN=你的口令 -e ENTER_TTL_DAYS=30
docker run -d \
  --name tamaweb \
  --restart unless-stopped \
  -p 8080:80 \
  --read-only \
  --tmpfs /var/cache/nginx:rw,noexec,nosuid,size=32m \
  --tmpfs /var/run:rw,noexec,nosuid,size=8m \
  --tmpfs /tmp:rw,noexec,nosuid,size=8m \
  --security-opt no-new-privileges:true \
  tamaweb-zh:latest
```

---

## 四、可选 `__enter` 口令访问控制（防止未授权访问）

支持通过环境变量在 Nginx 层开启可选访问门禁，**不修改任何上游游戏代码**：

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `ENTER_TOKEN` | 空（不启用） | 留空时所有人可直接访问；设为非空口令后，必须通过 `?__enter=口令` 链接访问（建议使用 `A-Za-z0-9_-` 等 URL 安全字符） |
| `ENTER_TTL_DAYS` | `30` | 授权 Cookie（`tamaweb_enter`）有效天数，支持自定义正整数（如 `7`、`30`、`400`；Chrome/Edge 对单个 Cookie 最长截断至 `400` 天） |

### 工作方式与特性

1. **首次凭口令进入**：访问 `https://你的域名/?__enter=你的口令`，Nginx 校验通过后下发 `HttpOnly; SameSite=Lax`（HTTPS/反代自动附带 `Secure`）Cookie，并立即 `302` 跳转到去掉 `?__enter=...` 参数的干净地址，避免口令留在地址栏或外链 `Referer` 中；Cookie 存储的是 `ENTER_TOKEN` 的 SHA-256 派生摘要，不暴露原始口令明文。
2. **访问首页自动续期**：玩家在有效期内再次打开 `/` 或 `/index.html` 时，Nginx 会自动刷新 Cookie 的 `Max-Age`，实现“只要在有效天数内打开过就不会掉登录”。
3. **无口令 / 错口令拦截**：直接访问 `/` 或任意资源会返回 `403` 中文提示页；`/healthz` 保持免鉴权放行，不影响 Docker 健康检查。
4. **更换或取消口令**：修改 `.env` 中的 `ENTER_TOKEN` 后重启容器即可生效（无需重建镜像）：
   ```env
   TAMAWEB_PORT=8080
   ENTER_TOKEN=my-secret-2026
   ENTER_TTL_DAYS=30
   ```
   ```bash
   docker compose up -d
   ```
5. **游戏存档安全性**：游戏存档全部保存在浏览器的 `IndexedDB` 与 `localStorage` 中，与 `__enter` 鉴权 Cookie 完全隔离。即使 Cookie 过期或服务器更换口令触发 `403`，也不会清空存档；重新点击有效口令链接即可恢复全部进度。（注意保持访问域名/端口一致，且不要用“清除全部站点存储”来重置访问。）

---

## 五、域名反向代理与 HTTPS 说明

建议在服务器宿主机前置一层支持自动 HTTPS 证书的反代（如 Nginx 或 Caddy），将域名转发到 `127.0.0.1:8080`。

### Nginx 反向代理参考配置

```nginx
server {
    listen 80;
    server_name tama.example.com;
    # 建议跳转 HTTPS
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name tama.example.com;

    ssl_certificate     /path/to/fullchain.pem;
    ssl_certificate_key /path/to/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### PWA、Service Worker 与浏览器缓存注意事项

1. **HTTPS 与安装为应用**：浏览器要求在 `https://`（或本机 `http://localhost`）下才能正常注册 `service-worker.js` 与弹出 PWA“添加到主屏幕”安装提示；如果仅通过公网 HTTP IP 访问，游戏可正常游玩但无法启用离线 PWA 缓存。
2. **Nginx 缓存策略**：[docker/nginx.conf](../docker/nginx.conf) 默认对 `index.html`、`service-worker.js`、`i18n/*` 及 `.js` / `.css` 设置 `Cache-Control: no-cache, must-revalidate`（基于 ETag 协商校验），对图片、音频、字体资源设置 7 天缓存（`max-age=604800`）。
3. **仅更新词典或字体时**：镜像构建会把 `i18n/` 内容哈希并入 Service Worker 缓存名（如 `tamaweb-zh-<hash>-<版本>`），更新镜像后旧缓存会自动失效，玩家刷新一次即可加载新的翻译层与字体。使用本地静态服务器（非镜像）开发时不受此处理影响，修改 `i18n/` 后需在浏览器 DevTools 中注销 Service Worker 或清除站点数据再验证。

---

## 六、更新已部署实例

推送到 `main` 后，GitHub Actions（`.github/workflows/docker.yml`）会自动构建镜像并推送到
GHCR：`ghcr.io/cyloime/tamaweb:latest`。服务器上执行：

```bash
docker/update.sh
```

脚本会拉取最新镜像、重建容器并做健康检查；健康检查失败时会输出回滚命令。

| 命令 | 作用 |
|---|---|
| `docker/update.sh` | 拉取 GHCR 最新镜像并重启（默认） |
| `docker/update.sh --build` | 从当前源码重新构建并重启 |
| `docker/update.sh --git --build` | 先 `git pull`，再重新构建 |
| `docker/update.sh --prune` | 更新成功后清理悬空镜像 |

- 私有镜像需先登录：`docker login ghcr.io -u <用户名> -p <Token>`。
- 若脚本没有执行权限（Windows 提交后可能出现），改用 `bash docker/update.sh` 运行。
- 可通过环境变量覆盖默认值：`TAMAWEB_IMAGE`、`TAMAWEB_CONTAINER`、`TAMAWEB_PORT`。
- 仅修改 `ENTER_TOKEN` 等环境变量时无需重建镜像，执行 `docker compose up -d` 即可。
- 服务器上没有完整仓库时，只需保持 `docker-compose.yml` 与 `docker/update.sh` 的相对位置即可运行。

---

## 七、常用运维与验证命令

```bash
# 查看容器运行状态与健康状态（healthy 即正常）
docker compose ps

# 手动测试容器内置健康检查端点
curl -i http://127.0.0.1:8080/healthz

# 验证汉化词典可正常返回且带 UTF-8 与压缩支持
curl -I http://127.0.0.1:8080/i18n/zh-CN.json

# 查看实时访问与错误日志
docker compose logs -f tamaweb

# 代码或词典更新后重建并平滑替换容器
docker compose up -d --build

# 停止并移除容器
docker compose down
```

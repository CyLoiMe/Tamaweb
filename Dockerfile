FROM nginx:1.27-alpine

# 使用适配纯静态 PWA、中文 i18n 与可选 __enter 口令校验的 Nginx 配置
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/99-tamaweb-enter.sh /docker-entrypoint.d/99-tamaweb-enter.sh
RUN sed -i 's/\r$//' /docker-entrypoint.d/99-tamaweb-enter.sh \
    && chmod +x /docker-entrypoint.d/99-tamaweb-enter.sh

# 清空默认欢迎页并复制项目静态资源（由 .dockerignore 过滤开发与私有文件）
RUN rm -rf /usr/share/nginx/html/*
COPY . /usr/share/nginx/html/
RUN rm -rf /usr/share/nginx/html/docker

# 上游 Service Worker 的缓存名只跟随游戏版本号。把 i18n/ 内容哈希并入缓存名，
# 使翻译层、词典或字体更新后，旧客户端能自动失效并拉取新资源。
RUN ZH_HASH=$(find /usr/share/nginx/html/i18n -type f | sort | xargs sha256sum | sha256sum | cut -c1-12) \
    && sed -i "s/CACHE_NAME = \`tamaweb-/CACHE_NAME = \`tamaweb-zh-${ZH_HASH}-/" /usr/share/nginx/html/service-worker.js \
    && grep -Fq "tamaweb-zh-${ZH_HASH}-" /usr/share/nginx/html/service-worker.js

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1/healthz || exit 1

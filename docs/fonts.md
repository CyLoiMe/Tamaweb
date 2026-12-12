# 中文字体

游戏上游使用 `Pixel`（PixelColeco）和 `PixelOld`（PixelifySans）两款像素字体，
但两者都没有 CJK 字形，中文此前只能回退到系统 `serif`，与游戏画风不一致。

现在由 `i18n.js` 注入 Fusion Pixel 作为中文回退字体。

## 字体信息

| 项目 | 内容 |
|---|---|
| 字体 | Fusion Pixel Font（缝合像素字体） |
| 上游 | https://github.com/TakWolf/fusion-pixel-font |
| 版本 | 见 `i18n/fonts/version.json`（由更新脚本自动维护，不写死在代码中） |
| 文件 | `i18n/fonts/fusion-pixel-12px-proportional-zh_hans.woff2` |
| 规格 | 12px 比例版（非等宽），简体中文子集 |
| 许可 | SIL Open Font License 1.1，见 `i18n/fonts/OFL.txt` |

## 接入方式

`i18n.js` 启动时注入以下样式（不改动上游 `styles.css`）：

    @font-face {
      font-family: 'Fusion Pixel';
      src: url('i18n/fonts/fusion-pixel-12px-proportional-zh_hans.woff2') format('woff2');
      font-display: swap;
    }
    html, body, button, input, textarea, select {
      font-family: 'PixelOld', 'Pixel', 'Fusion Pixel', serif;
    }

- 拉丁字符仍由上游 `Pixel` / `PixelOld` 渲染，保持原版观感。
- 仅当字体缺少 CJK 字形时才回退到 `Fusion Pixel`。
- 不修改 `styles.css`、`themes.css`、`index.html` 等上游文件。

## 更新字体

字体文件必须随仓库提交，运行时不会访问外网（离线 PWA 依赖本地字体）。
上游发布新版本后，执行：

    i18n/update-font.sh

脚本会：

1. 通过 GitHub API 查询最新 release；
2. 下载 `12px-proportional-otf.woff2` 资源包；
3. 取出简体中文字体与 `OFL.txt`，覆盖 `i18n/fonts/`；
4. 写入 `i18n/fonts/version.json`（版本、资产名、SHA-256、更新时间）。

更新后本地启动游戏确认中文渲染正常，再提交 `i18n/fonts/`。
若 GitHub API 限流，可设置 `GITHUB_TOKEN` 后重试。
Windows 请在 Git Bash 或 WSL 中执行。

仅检查、不修改文件：

    i18n/update-font.sh --check

已是最新时退出码为 `0`，落后时退出码为 `2`，可直接用于 CI 或定时任务。

当前安装的版本、资产名与 SHA-256 以 `i18n/fonts/version.json` 为准。

## 验证

浏览器控制台中执行：

    Array.from(document.fonts).find(f => f.family === 'Fusion Pixel').status
    // "loaded"

或查看 `document.fonts.check('12px "Fusion Pixel"')` 的返回值。

若中文仍显示为系统字体，通常是浏览器缓存了旧的 `i18n.js`（上游 Service Worker
采用离线优先策略）。在 DevTools → Application 中注销 Service Worker、清除站点数据后刷新；
Docker 镜像会把 `i18n/` 内容哈希并入 Service Worker 缓存名，部署更新时自动失效。

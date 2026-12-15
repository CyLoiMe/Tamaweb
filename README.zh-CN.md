# Tamaweb 简体中文版

> 本仓库是 [Tamaweb](https://github.com/autosam/Tamaweb) 的简体中文本地化分支。
> 游戏本体代码与美术资源保持上游原样，中文通过注入式翻译层实现，可持续合并上游更新。

Tamaweb 是一款受现代电子宠物机启发的虚拟宠物游戏：从蛋开始养育宠物，
教它技能、带它冒险、布置房间，陪它从幼年走到老年。

## 与上游的区别

| 内容 | 说明 |
|---|---|
| 简体中文界面 | 由 `i18n/` 注入式翻译层实现，词典 + 正则模板覆盖静态与动态文本 |
| 中文像素字体 | 追加 Fusion Pixel Font 作为中文回退，保持原版像素风格 |
| 可选访问口令 | 通过 `ENTER_TOKEN` 开启 `?__enter=` 门禁，适合私人部署 |
| Docker 部署 | 提供镜像构建、GHCR 发布与一键更新脚本 |
| 游戏本体 | 不修改游戏逻辑、存档格式与美术资源，仅维护 `i18n/` 与部署配置 |

## 快速开始

### 本地运行

项目是纯静态站点，任意静态服务器即可：

```bash
python -m http.server 8000
```

浏览器打开 <http://localhost:8000/>。

### Docker

```bash
docker compose up -d --build
```

默认监听 `8080` 端口。部署、HTTPS、访问口令等细节见
[docs/docker-deploy.md](docs/docker-deploy.md)。

已部署实例更新（拉取 GHCR 最新镜像并重建）：

```bash
docker/update.sh
```

## 目录结构

| 路径 | 说明 |
|---|---|
| `i18n/i18n.js` | 翻译层：注入字体、翻译文本节点、包装渲染函数 |
| `i18n/zh-CN.json` | 词典：`exact` 精确词条 + `templates` 动态模板 + 运行时生成文本数据段 |
| `i18n/gm.js` | 本地 GM 控制台，仅在桌面版页面带 `?gm=1` 时加载 |
| `i18n/gm-runtime.js` | 已开启倍率的常驻应用层，普通页面也会加载 |
| `i18n/fonts/` | 中文像素字体、OFL 许可与版本信息 |
| `i18n/update-font.sh` | 更新字体到上游最新 release（`--check` 仅检查） |
| `docker/` | Nginx 配置、`__enter` 启动脚本、部署更新脚本 |
| `docs/` | 部署、字体、GM 与运行时文本本地化文档 |

## 本地化说明

- 只替换文本节点，或在文本进入 DOM 前于渲染函数层替换，不使用 `innerHTML` 改写页面。
- 不翻译玩家输入内容（宠物名、用户名等）。
- 动态文本使用正则模板，变量通过捕获组回填。
- 宠物随机对白与邮局写信由运行时生成，通过 `i18n.js` 挂钩并用词级表/中文语料翻译，
  详见 [docs/i18n-runtime.md](docs/i18n-runtime.md)。
- 中文由 Fusion Pixel 像素字体渲染，拉丁字符仍使用上游 `Pixel` / `PixelOld`。
- 字体版本记录在 `i18n/fonts/version.json`，更新方式见 [docs/fonts.md](docs/fonts.md)。

## 本地 GM（开发者）

仅供本地调试：在桌面版页面访问 `?gm=1` 打开 GM 面板，可修改金币、需求数值、
消耗速度倍率与死亡计时。面板里的总开关打开后，倍率会由 `gm-runtime.js` 在普通页面
继续应用，去掉 `?gm=1` 刷新也不会失效。正常玩家界面没有入口，配置只保存在
当前浏览器。详见 [docs/gm.md](docs/gm.md)。

## 已知限制

宠物对白与邮局写信已使用中文词表/中文语料本地化，其中写信语料为自建中文分词语料，
并非上游英文语料的逐句翻译；私信（send message）的自动回复仍按上游英文语料生成。

## 上游同步

本分支对上游文件的改动只有两处：

1. `index.html` 中一行 `<script src="i18n/i18n.js"></script>` 注入；
2. `README.md` 顶部的 3 行中文说明横幅。

其余文件（`i18n/`、`docs/`、`docker/`、Dockerfile、`docker-compose.yml`、部署 workflow）
全部是新增路径，合并上游时不会产生冲突。同步时遇到 `i18n/`、`README.md` 顶部横幅、
`index.html` 注入行之外的冲突，一律采用上游版本。

## 许可与致谢

- 游戏本体与美术资源：CC BY-NC-SA 4.0，详见 [LICENSE](LICENSE) 与
  [TERMS_OF_USE.md](TERMS_OF_USE.md)。
- 中文像素字体：[Fusion Pixel Font](https://github.com/TakWolf/fusion-pixel-font)，
  SIL Open Font License 1.1，详见 [i18n/fonts/OFL.txt](i18n/fonts/OFL.txt)。
- 原作：[autosam/Tamaweb](https://github.com/autosam/Tamaweb)，本分支仅做中文本地化。

## 官方链接

- 官方网站：<https://tamawebgame.github.io/>
- 上游仓库：<https://github.com/autosam/Tamaweb>
- itch.io：<https://samandev.itch.io/tamaweb>

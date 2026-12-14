# 本地 GM 控制台

## 概述

GM 由两个部分组成：

- `i18n/gm.js`：调试面板，只在 URL 明确带 `?gm=1` / `#gm` 且当前是桌面版页面时加载。
- `i18n/gm-runtime.js`：倍率应用层。面板里的总开关打开后，普通页面也会加载它，
  继续应用已保存的消耗速度与死亡计时倍率。

正常玩家界面没有任何入口；倍率只影响当前浏览器，不会写入存档或游戏默认值。

## 打开方式

- 桌面版页面才加载面板：真实桌面/笔记本、平板，以及开启“桌面版网站”的手机
  （布局宽度约 980px）。
- `http://localhost:8000/?gm=1`
- `http://localhost:8000/#gm`
- 面板已打开时：`Ctrl+Shift+G` 显示/隐藏，`Esc` 关闭。

普通手机页面即使带 `?gm=1` 也会被忽略，控制台输出
`[i18n] 非桌面版页面，已忽略 GM 参数`。

## 能改什么

### 当前数值

金币、饥饿、困倦、趣味、膀胱、健康、清洁、教养、护理值、死亡计时，
以及表现力、逻辑力、耐力三项技能值。

- **应用数值**：写回 `App.pet.stats`，并调用 `App.save()` 持久化。
- **回满需求**：把 `current_*` 设为对应的 `max_*`，不改金币和技能。
- **保存存档**：只调用 `App.save()`。

输入会按上限裁剪；`max_*` 不存在时使用字段声明的上限（技能值固定 100）。
这一区块直接写存档，不受下方总开关影响。

### 速度倍率总开关

位于“当前数值”和“消耗速度”之间，控制下方所有倍率是否生效。

- **关闭**：倍率仍会保存在 localStorage，但不作用于游戏；普通页面不会加载
  `gm-runtime.js`，当前页面会立即恢复原版速度。
- **打开**：下方消耗速度和死亡计时倍率立即生效，并持续到关闭为止。
  去掉 `?gm=1` 再刷新、甚至更新游戏版本后，只要还是同一站点且没有清除站点数据，
  倍率依然生效。

### 消耗速度

以倍率调整以下字段：

| 字段 | 面板名称 |
|---|---|
| `hunger_depletion_rate` | 变饿速度 |
| `sleep_depletion_rate` | 犯困速度 |
| `fun_depletion_rate` | 无聊速度 |
| `bladder_depletion_rate` | 上厕所速度 |
| `health_depletion_rate` | 掉健康速度 |
| `cleanliness_depletion_rate` | 变脏速度 |
| `discipline_depletion_rate` | 教养下降速度 |

- `1x` = 原版；`0.5x` = 速度减半（耗尽时间翻倍）；`0` = 冻结。
- 总开关关闭时，这些数值只保存、不生效。
- 面板同时显示“约 xx”，按基础速率和在线每秒 2 次结算估算耗尽时间；
  实际还会叠加生命阶段、性格、离线/睡眠、度假等系数。
- 快捷按钮：全部 `0.5x` / `1x` / `1.5x`。

### 死亡计时

`max_death_tick`、`baby_max_death_tick`、`child_max_death_tick`、`teen_max_death_tick`
统一乘以“死亡时间倍率”。倍率越大，死亡倒计时越长。同样受总开关控制。

## 原理

速度字段（`*_depletion_rate`、`max_death_tick` 等）是 `PetDefinition` 的默认字段，
**不参与存档序列化**。因此不能只改一次就期待持久化，GM 的做法是：

1. 配置写入 `localStorage` 的 `tamaweb_gm_config_v1`，其中 `enabled` 是总开关。
2. `gm-runtime.js` 包装 `Pet.prototype.statsManager`：每次结算前，按当前配置把
   速度字段重算为 `基础值 × 倍率`；总开关关闭时恢复基础值。
3. 基础值按 `stats` 对象记录在 `WeakMap` 中。年龄增长会复用同一个
   `petDefinition.stats`，这样不会把已经乘过倍率的值当成基础值重复叠加。
4. 只处理玩家当前的主宠，好友/NPC 不受影响。
5. 包装同时覆盖在线扣减和离线追赶（`simulateOfflineProgression`）。

加载时机：

- `?gm=1` / `#gm`：`i18n.js` 先加载 runtime，再加载面板。
- 普通页面：`i18n.js` 读取配置，只有 `enabled === true` 时才加载 runtime；
  关闭时完全不包装游戏。

因为倍率不是存档的一部分，**普通访问只有在总开关打开时才会应用倍率**；
它仍然只影响当前浏览器，不会影响其他玩家。

## 配置格式

```json
{
  "enabled": true,
  "rates": {
    "hunger_depletion_rate": 0.5,
    "sleep_depletion_rate": 0.5,
    "fun_depletion_rate": 0.5,
    "bladder_depletion_rate": 1,
    "health_depletion_rate": 1,
    "cleanliness_depletion_rate": 1,
    "discipline_depletion_rate": 1
  },
  "deathMult": 2
}
```

- 存储键：`tamaweb_gm_config_v1`
- `enabled` 缺省或不为 `true` 时视为关闭；旧配置升级后不会突然生效。
- 加载时裁剪：`rates` 在 0–3，`deathMult` 在 0.25–5。
- 配置只影响当前浏览器；清除站点数据或换浏览器会回到默认。

## 代码位置

| 文件 | 作用 |
|---|---|
| `i18n/gm.js` | 面板 UI、总开关、数值修改 |
| `i18n/gm-runtime.js` | 配置读取、`statsManager` 包装、倍率应用与还原 |
| `i18n/i18n.js` | 判断桌面版页面；按 `?gm=1` 或 `enabled` 注入脚本 |
| `docs/gm.md` | 本文档 |

关键函数：

- `installHook()`：包装 `Pet.prototype.statsManager`，只安装一次。
- `applyRates(pet)` / `restoreRates(pet)`：按配置应用或还原该实例的倍率字段。
- `ensureBase(stats)`：以 stats 对象为 key 记录原版基础值。
- `isDesktopPage()`：面板的桌面版页面判定。
- `RATE_KEYS` / `DEATH_KEYS`：runtime 实际处理的字段。
- `RATE_FIELDS` / `VALUE_FIELDS`：面板字段表。

## 新增一个可调项

1. **数值**：往 `gm.js` 的 `VALUE_FIELDS` 加 `{ key, label, maxKey? , max?, min?, step? }`。
2. **消耗速度**：同时往 `gm-runtime.js` 的 `RATE_KEYS` 和 `gm.js` 的 `RATE_FIELDS`
   加字段，并确认 `Pet.statsManager()` 确实读取该字段。
3. **死亡类计时**：把字段名加入 `gm-runtime.js` 的 `DEATH_KEYS`。
4. 用 `?gm=1` 验证：面板出现、总开关切换、倍率生效、刷新后仍保留。

## 约束

- 面板仅桌面版页面加载，只允许通过 `?gm=1` / `#gm` 触发；不要在正常 UI 放入口或链接。
- 面板根节点必须保留 `data-i18n-skip`，否则翻译层会尝试处理面板文本。
- 不修改上游文件；不把倍率写入存档、默认配置或 `localStorage` 以外的位置。
- `gm-runtime.js` 只做倍率应用，不创建 UI、不写存档；总开关关闭时不介入游戏。
- 不提供结构性修改（年龄、生命阶段、亲友关系、植物/动物数组等），容易破坏游戏不变量。
- 纯前端工具，所有数据都在玩家浏览器里，不能用来防作弊。

## 验证清单

1. 桌面版页面 `?gm=1` 加载后控制台无报错，面板显示宠物名、阶段与当前数值。
2. 手机普通页面带 `?gm=1` 不出现面板；手机开启“桌面版网站”后可以出现。
3. 修改金币并“应用数值”，刷新后金币保持新值。
4. 总开关关闭时，把变饿速度设为 `0.5`，`App.pet.stats.hunger_depletion_rate`
   应保持默认 `0.0145`。
5. 打开总开关后，该值变为基础值的一半；去掉 `?gm=1` 刷新普通页面，仍然是一半。
6. 再带 `?gm=1` 关闭总开关，普通页面刷新后恢复默认速度。
7. 刷新后倍率仍为 `0.5`，预计时间约为原来的两倍。
8. 死亡时间倍率设为 `2`，打开总开关后 `max_death_tick` 从 `100` 变为 `200`。

## 故障排查

- **面板不出现**：确认是桌面版页面并带 `?gm=1`；若更新过脚本，先注销 Service Worker
  或换端口，避免拿到缓存的旧脚本。
- **总开关打开但普通页面不生效**：检查 localStorage 中 `enabled` 是否为 `true`，
  控制台是否有 `[gm] Pet 未就绪`；确认 `i18n/gm-runtime.js` 能正常加载。
- **关掉开关后速度没恢复**：刷新页面；当前页面会由 runtime 立即还原，但旧缓存脚本
  可能没有还原逻辑。
- **数值空白 / “等待游戏加载”**：`App.pet` 还没创建，面板会在宠物就绪后再同步；
  也可点“重新读取数值”。
- **刷新后倍率丢失**：检查浏览器是否处于隐私模式、清除了站点数据，或换了端口/域名。
- **升级后倍率丢失**：同一站点通常不会；换域名、换端口、http↔https 会变成另一份
  localStorage。Service Worker 也可能暂时提供旧脚本。

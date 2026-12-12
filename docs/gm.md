# 本地 GM 控制台

## 概述

`i18n/gm.js` 是一个只在本机使用的调试面板，用来修改宠物数值、消耗速度和死亡计时。
它只在 URL 明确带 `?gm=1` 或 `#gm` 时由 `i18n.js` 动态加载，正常玩家界面没有任何入口。

## 打开方式

- `http://localhost:8000/?gm=1`
- `http://localhost:8000/#gm`
- 面板已打开时：`Ctrl+Shift+G` 显示/隐藏，`Esc` 关闭。

## 能改什么

### 当前数值

金币、饥饿、困倦、趣味、膀胱、健康、清洁、教养、护理值、死亡计时，
以及表现力、逻辑力、耐力三项技能值。

- **应用数值**：写回 `App.pet.stats`，并调用 `App.save()` 持久化。
- **回满需求**：把 `current_*` 设为对应的 `max_*`，不改金币和技能。
- **保存存档**：只调用 `App.save()`。

输入会按上限裁剪；`max_*` 不存在时使用字段声明的上限（技能值固定 100）。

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
- 面板同时显示“约 xx”，按基础速率和在线每秒 2 次结算估算耗尽时间；
  实际还会叠加生命阶段、性格、离线/睡眠、度假等系数。
- 快捷按钮：全部 `0.5x` / `1x` / `1.5x`。

### 死亡计时

`max_death_tick`、`baby_max_death_tick`、`child_max_death_tick`、`teen_max_death_tick`
统一乘以“死亡时间倍率”。倍率越大，死亡倒计时越长。

## 原理

速度字段（`*_depletion_rate`、`max_death_tick` 等）是 `PetDefinition` 的默认字段，
**不参与存档序列化**。因此不能只改一次就期待持久化，GM 的做法是：

1. 配置写入 `localStorage` 的 `tamaweb_gm_config_v1`。
2. `gm.js` 包装 `Pet.prototype.statsManager`：每次结算前，先把各速度字段重算为
   `基础值 × 倍率`，再调用原方法。
3. 每个 Pet 实例第一次被拦截时，用 `__gmBaseRates` 记录基础速率；
   年龄增长会创建新实例，基础值会重新取当时的默认值。
4. 包装同时覆盖在线扣减和离线追赶（`simulateOfflineProgression`）。

因为倍率不是存档的一部分，**只有加载了 `gm.js` 的页面（即带 `?gm=1`）才会生效**；
普通访问使用原版速度，也不会影响其他玩家。

## 配置格式

```json
{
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
- 加载时裁剪：`rates` 在 0–3，`deathMult` 在 0.25–5。
- 配置只影响当前浏览器；清除站点数据或换浏览器会回到默认。

## 代码位置

| 文件 | 作用 |
|---|---|
| `i18n/gm.js` | 面板 UI、配置读写、`statsManager` 包装 |
| `i18n/i18n.js` | `loadGmIfRequested()` 根据 `?gm=1` / `#gm` 动态加载 `gm.js` |
| `docs/gm.md` | 本文档 |

关键函数：

- `installHook()`：包装 `Pet.prototype.statsManager`，只安装一次。
- `applyRates(pet)`：按当前配置重算该实例的速度字段。
- `ensureBase(pet)`：首次拦截时记录基础速率。
- `VALUE_FIELDS` / `RATE_FIELDS` / `DEATH_FIELDS`：面板字段表。

## 新增一个可调项

1. **数值**：往 `VALUE_FIELDS` 加 `{ key, label, maxKey? , max?, min?, step? }`。
2. **消耗速度**：往 `RATE_FIELDS` 加 `{ key, label, maxKey }`，
   并确认 `Pet.statsManager()` 确实读取该字段。
3. **死亡类计时**：把字段名加入 `DEATH_FIELDS`。
4. 用 `?gm=1` 验证：面板出现、倍率生效、刷新后仍保留。

## 约束

- 仅本地工具，不是权限系统；不要在正常 UI 中放入口或链接。
- 面板根节点必须保留 `data-i18n-skip`，否则翻译层会尝试处理面板文本。
- 不修改上游文件；不把倍率写入存档、默认配置或 `localStorage` 以外的位置。
- 不提供结构性修改（年龄、生命阶段、亲友关系、植物/动物数组等），容易破坏游戏不变量。
- 纯前端工具，所有数据都在玩家浏览器里，不能用来防作弊。

## 验证清单

1. `?gm=1` 加载后控制台无报错，面板显示宠物名、阶段与当前数值。
2. 修改金币并“应用数值”，刷新后金币保持新值。
3. 把变饿速度设为 `0.5`，`App.pet.stats.hunger_depletion_rate` 应为基础值的一半。
4. 刷新后倍率仍为 `0.5`，预计时间约为原来的两倍。
5. 不带参数访问：面板不存在，`hunger_depletion_rate` 为默认 `0.0145`。
6. 死亡时间倍率设为 `2`，`max_death_tick` 从 `100` 变为 `200`。

## 故障排查

- **面板不出现**：确认 URL 带 `?gm=1`；若更新过 `gm.js`，先注销 Service Worker 或换端口，
  避免拿到缓存的旧脚本。
- **数值空白 / “等待游戏加载”**：`App.pet` 还没创建，面板会在宠物就绪后再同步；
  也可点“重新读取数值”。
- **倍率改了没效果**：确认当前页面是 `?gm=1`；普通页面不会加载 `gm.js`。
- **刷新后倍率丢失**：检查浏览器是否处于隐私模式或清除了 localStorage。

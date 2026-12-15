# 运行时生成文本的中文化

游戏里有两类文本不是固定字符串，无法用 `exact` / `templates` 覆盖：

- 宠物随机对白：由 `src/Utils.js` 的 `wordBank` 随机拼词生成。
- 邮局写信小游戏的候选词：由 `src/StoryGen.js` 的 `StoryGenerator` 基于英文语料 `STORIES.a0` 生成。

本分支在 `i18n/i18n.js` 中挂钩这些运行时入口，不改动上游代码。数据放在
`i18n/zh-CN.json` 的两个可选顶层段：`petDialogue` 与 `letterGame`。

## 宠物随机对白（petDialogue）

### 上游来源

`src/Utils.js`：

- `wordBank.slot1`（主语/名词）、`slot2`（动词/身份）、`slot3`（对象/形容词）、
  `questionStarters`（问句开头）。
- `generateRandomSentence()` 生成 `slot1 slot2 slot3` 或
  `questionStarter slot3`，经 `Pet.say()` 交给 `App.displayMessageBubble()` 显示。

### 翻译机制

`App.displayMessageBubble` 已被 `i18n.js` 包装。在进入 DOM 前先调用
`translatePetDialogue()`：

1. 读取运行时 `wordBank` 与 `zh-CN.json` 的 `petDialogue`，建立词级映射；
2. 对气泡文本做**精确結構分解**：
   - 问句：前缀必须是 `wordBank.questionStarters` 中的完整短语，剩余部分必须完整命中
     `slot3`；
   - 陈述句：依次完整命中 `slot1`、`slot2`，剩余部分完整命中 `slot3`（支持 `ice cream`
     这类多词词条）。
3. 命中后按中文拼接：陈述句 `slot1 + slot2 + slot3`，问句用
   `questionStarters` 译文中的 `{x}` 占位符回填 `slot3` 译文。未命中或存在缺失译文时
   返回 `null`，回退到原有词典逻辑（通常保持英文），不做模糊猜测。

### 数据结构

    "petDialogue": {
      "slot1": { "I": "我", "Dog": "小狗" },
      "slot2": { "love": "爱", "King": "国王" },
      "slot3": { "toy": "玩具", "ice cream": "冰淇淋" },
      "questionStarters": { "What is": "什么是{x}？", "Do you like": "你喜欢{x}吗？" }
    }

- 每个槽位以 `wordBank` 中的原始英文为 key，译文不含空格与占位符（`questionStarters`
  必须包含 `{x}`）。
- 同一英文在不同槽位可有不同译法（如 `watch` 在 `slot2` 是“看”，在 `slot3` 是“手表”）。
- 上游新增词时，只要 `petDialogue` 缺少对应 key，该词参与的组合会回退英文，不会报错。
  同步上游后需比对 `wordBank` 与 `petDialogue` 的 key 集合并补齐。

## 写信小游戏（letterGame）

### 上游流程

`Activities.goToPostOffice()` 中的 `displayLetterWriting()`：

1. `new StoryGenerator()` 并 `deserialize(STORIES.a0)`，建立英文马尔可夫词链；
2. `getRandomNextWords()` 返回候选词（首次 12 个，之后最多 6 个）；
3. 玩家选词拼出信件文本，`ChainLetterScorer` 按词链评分（稀有搭配、不重复词数、长度、
   结尾词禁忌）。

### 翻译机制

`i18n.js` 包装 `StoryGenerator.prototype`：

- `deserialize()`：仅当实例不是 `MessageAnswerGenerator`（`send message` 功能）且参数
  为 `STORIES.a0` 时，改用 `letterGame.corpus` 构建中文词链：
  - `loadRaw(corpus.join(' '))`；
  - 用分词结果重建 `allWords`（供 `ChainLetterScorer` 计算词频）；
  - 替换 `startingWords` / `forbiddenEndWords` 为中文列表；
  - 标记 `this.__i18nChineseCorpus = true`。
- `getRandomNextWords()`：中文语料较小，某些词的后继少于 6 个时，用 `allUniqueWords`
  随机补足到 `count` 个，保持原版“最多 6 个候选词”的体验。
- 评分规则与阈值完全沿用上游 `ChainLetterScorer`，不修改 `StoryGen.js`。
- 显示层：`applyNode` 识别 `#text` 内由中文语料词组成的文本，把词间空格去掉并改用中文
  句号显示（如 `我 喜欢 小狗.` → `我喜欢小狗。`）；活动内部拼出的信件原文仍保留空格，
  供 `ChainLetterScorer` 按 `' '` 分词评分。

### 数据结构

    "letterGame": {
      "corpus": [
        "我 今天 在 公园 遇见 了 一只 胖乎乎 的 小狗",
        "..."
      ],
      "startingWords": ["我", "你", "今天", "..."],
      "forbiddenEndWords": ["我", "的", "了", "在", "..."]
    }

- `corpus` 每一行是一句已分词文本，词之间**只能用一个半角空格**；不要加入标点
  （`StoryGenerator.normalizeStory` 只处理英文标点与换行，中文标点会残留在词里）。
- 行与行之间用空格拼接后进入 `loadRaw`，因此上一行末尾与下一行开头也会形成词链；
  最后一行末尾的词最好在语料其他地方也出现过后继词，避免无后继。
- `startingWords` 是首轮候选词池的一部分，不能以 `forbiddenEndWords` 中的词结尾否则
  会被扣分；每个起始词都应出现在 `corpus` 中，才能获得后续候选。
- `forbiddenEndWords` 应包含 `startingWords` 以及不适合作为句尾的虚词/量词。
- 语料规模越大，候选词越多样；扩展语料时优先让常用词在不同上下文中重复出现，增加
  分支数。

## 八号球回答

`App.getMagic8BallAnswer()` 的 20 条回答是固定字符串数组，已直接收录在
`zh-CN.json` 的 `exact` 中，由 `displayMessageBubble` 包装层翻译，无需额外代码。

## 约束

- 只能在 `i18n/` 中挂钩运行时函数，禁止修改 `src/Utils.js`、`src/StoryGen.js`、
  `src/Activities.js` 等上游文件。
- 宠物对白只接受运行时 `wordBank` 的精确结构分解，不使用模糊匹配。
- `MessageAnswerGenerator` 的判断必须保留：私信回复按用户输入分词，直接换中文语料会
  破坏其 `split(" ")` 行为。目前该项仍使用上游英文语料。
- 不翻译玩家输入内容（宠物名、用户名、玩家自行输入的消息/英文信件）。
- 中文文本继续使用 Fusion Pixel 字体，不改动上游字体声明。

## 上游同步检查

上游合并后需要检查：

1. `src/Utils.js` 的 `wordBank` 是否增删词条：与 `zh-CN.json` 的 `petDialogue` 四个
   map 比对，补齐新词、清理失效词。
2. `src/StoryGen.js` 是否修改 `StoryGenerator` 的 `deserialize` / `loadRaw` /
   `getRandomNextWords` / `ChainLetterScorer` 接口或字段；有变化时同步调整 `i18n.js`
   挂钩。
3. `src/Activities.js` 的邮局写信流程是否仍以 `STORIES.a0` 调用 `StoryGenerator.deserialize`。

`wordBank` 覆盖检查可用临时 Python 脚本（不入库）：从 `Utils.js` 提取 `wordBank` 的
四个数组，与 `zh-CN.json` 的 `petDialogue` key 集合做差集，结果应为空。

## 验证清单

1. 本地启动 `python -m http.server 8000`，浏览器控制台无 JS 报错，且出现
   `[i18n] 翻译层已启动，词条数：...`。
2. 宠物对白：在控制台执行 `App.displayMessageBubble('I love toy', '', 1)` 应显示
   “我爱玩具”；执行 `App.pet.say(generateRandomSentence())` 多次应显示中文气泡，且
   普通界面文本不受影响。
3. 写信小游戏：前往邮局 → Send letter → 选择好友，确认候选词为中文、点击后信件正文
   无词间空格并以“。”结尾；可发送信件并确认评分/回信流程正常。
4. 私信功能（`send message`）仍正常生成英文回复，未被中文语料挂钩影响。
5. 若修改语料，确认 `zh-CN.json` 是合法 JSON，且 `corpus` 中词间只有单个空格、无中文标点。

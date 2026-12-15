/* i18n/i18n.js — Tamaweb 中文翻译层
 * 由 index.html 中唯一的一行 <script src="i18n/i18n.js"> 引入。
 * 原则：只改 textNode.nodeValue（及安全属性），或在渲染进入 DOM 前按明确词条/模板替换；
 * 禁止 innerHTML；不翻译用户输入/宠物名/好友名；不写模糊猜测匹配。
 */
(function () {
  'use strict';

  var DICT_URL = 'i18n/zh-CN.json';
  var SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'INPUT', 'TEXTAREA']);
  var SKIP_CLOSEST = '.persona-avatar, .family-tree__member-container small, .credit-author, .word-option, [data-i18n-skip]';

  // 上游像素字体（Pixel/PixelOld）没有 CJK 字形；追加 Fusion Pixel 作为中文回退，
  // 保证游戏原有的像素字体风格。字体文件与 OFL 许可见 i18n/fonts/。
  var CJK_FONT_FAMILY = 'Fusion Pixel';
  var FONT_CSS = "@font-face{font-family:'" + CJK_FONT_FAMILY + "';" +
    "src:url('i18n/fonts/fusion-pixel-12px-proportional-zh_hans.woff2') format('woff2');" +
    "font-display:swap;}" +
    "html,body,button,input,textarea,select{" +
    "font-family:'PixelOld','Pixel','" + CJK_FONT_FAMILY + "',serif;}";

  function installFont() {
    if (document.getElementById('i18n-font')) return;
    var style = document.createElement('style');
    style.id = 'i18n-font';
    style.textContent = FONT_CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  installFont();

  // 本地 GM：面板只在显式带 ?gm=1 / #gm 且当前是桌面版页面时加载。
  // 已开启的速度倍率由 gm-runtime.js 在普通页面继续应用。
  // 详见 docs/gm.md。
  var GM_CONFIG_KEY = 'tamaweb_gm_config_v1';

  function isDesktopPage() {
    var width = window.innerWidth || document.documentElement.clientWidth || 0;
    var coarse = window.matchMedia
      ? window.matchMedia('(pointer: coarse)').matches
      : false;
    var touch = (navigator.maxTouchPoints || 0) > 0 || coarse;
    if (!touch) return true;

    var screenWidth = window.screen && window.screen.width
      ? window.screen.width
      : width;
    var screenHeight = window.screen && window.screen.height
      ? window.screen.height
      : width;
    var shortSide = Math.min(screenWidth, screenHeight);
    if (shortSide >= 600) return true;

    // 手机开启“桌面版网站”后 viewport meta 会被忽略，布局宽度约 980px；
    // 普通手机横屏一般不超过 960px。
    return width >= 960;
  }

  function gmEnabled() {
    try {
      var saved = JSON.parse(localStorage.getItem(GM_CONFIG_KEY) || 'null');
      return Boolean(saved && saved.enabled === true);
    } catch (e) {
      return false;
    }
  }

  function gmRequested() {
    var search = window.location.search || '';
    var hash = window.location.hash || '';
    return /[?&]gm=1(?:&|$)/.test(search) || hash === '#gm' || hash === '#gm=1';
  }

  function injectScript(id, src) {
    if (document.getElementById(id)) return;
    var script = document.createElement('script');
    script.id = id;
    script.src = src;
    script.async = false;
    (document.head || document.documentElement).appendChild(script);
  }

  function loadGmRuntime(callback) {
    if (window.__tamawebGmRuntime) {
      if (callback) callback();
      return;
    }
    injectScript('i18n-gm-runtime-script', 'i18n/gm-runtime.js');
    if (!callback) return;

    var attempts = 0;
    var timer = setInterval(function () {
      if (window.__tamawebGmRuntime || ++attempts > 100) {
        clearInterval(timer);
        callback();
      }
    }, 50);
  }

  // 在 head 里执行时，移动浏览器的布局宽度可能还没按 viewport meta 更新；
  // 面板是否加载延后到 DOMContentLoaded 再判定。倍率 runtime 不受影响。
  function whenLayoutReady(callback) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', callback, { once: true });
    } else {
      callback();
    }
  }

  function loadGmIfRequested() {
    if (gmRequested()) {
      loadGmRuntime(function () {
        whenLayoutReady(function () {
          if (!isDesktopPage()) {
            console.info('[i18n] 非桌面版页面，已忽略 GM 参数');
            return;
          }
          injectScript('i18n-gm-script', 'i18n/gm.js');
        });
      });
      return;
    }

    if (gmEnabled()) loadGmRuntime();
  }

  loadGmIfRequested();

  var dict = { exact: {}, templates: [], petDialogue: null, letterGame: null };
  var ready = false;
  var started = false;
  var isApplying = false;
  var petDialogueIndex = null;
  var chineseLetterVocab = null;

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function normalizeText(str) {
    return String(str).replace(/\s+/g, ' ').trim();
  }

  function collectProtectedNames() {
    var set = new Set();
    try {
      if (typeof App === 'undefined') return set;
      if (App.userName) set.add(String(App.userName).trim());
      if (App.petDefinition && App.petDefinition.name) set.add(String(App.petDefinition.name).trim());
      if (App.pet && App.pet.petDefinition && App.pet.petDefinition.name) {
        set.add(String(App.pet.petDefinition.name).trim());
      }
      var friends = App.petDefinition && App.petDefinition.friends;
      if (Array.isArray(friends)) {
        for (var i = 0; i < friends.length; i++) {
          if (friends[i] && friends[i].name) set.add(String(friends[i].name).trim());
        }
      }
      var family = App.petDefinition && App.petDefinition.family;
      if (Array.isArray(family)) {
        for (var j = 0; j < family.length; j++) {
          var pair = family[j];
          if (Array.isArray(pair)) {
            for (var k = 0; k < pair.length; k++) {
              if (pair[k] && pair[k].name) set.add(String(pair[k].name).trim());
            }
          }
        }
      }
      var animals = App.animals && App.animals.list;
      if (Array.isArray(animals)) {
        for (var a = 0; a < animals.length; a++) {
          if (animals[a] && animals[a].name) set.add(String(animals[a].name).trim());
        }
      }
    } catch (_) {}
    return set;
  }

  // Matches exact nouns paired with seed/spawn labels or (xN) counts without guessing unknown nouns.
  function translateExactWithCount(key, protectedNames) {
    var m = key.match(/^(?:(★)\s+)?(.+?)\s+(seeds|spawn)\s*\(x(\d+|∞)\)$/);
    if (m && !protectedNames.has(m[2]) && hasOwn(dict.exact, m[2])) {
      var seedWord = dict.exact[m[3]] || m[3];
      return (m[1] ? m[1] + ' ' : '') + dict.exact[m[2]] + seedWord + ' (x' + m[4] + ')';
    }

    m = key.match(/^(?:(★)\s+)?(.+?)\s*\(x(\d+|∞)\)$/);
    if (m && !protectedNames.has(m[2]) && hasOwn(dict.exact, m[2])) {
      return (m[1] ? m[1] + ' ' : '') + dict.exact[m[2]] + ' (x' + m[3] + ')';
    }

    m = key.match(/^#(\d+)\s+(.+)$/);
    if (m && !protectedNames.has(m[2]) && hasOwn(dict.exact, m[2])) {
      return '#' + m[1] + ' ' + dict.exact[m[2]];
    }

    return null;
  }

  function translateString(raw, protectedNames, skipProtectedCheck) {
    if (raw === null || raw === undefined) return raw;
    var str = String(raw);
    var key = normalizeText(str);
    if (!key) return str;

    var names = protectedNames || collectProtectedNames();
    if (!skipProtectedCheck && names.has(key)) return str;

    if (hasOwn(dict.exact, key)) {
      return dict.exact[key];
    }

    var withCount = translateExactWithCount(key, names);
    if (withCount !== null) {
      return withCount;
    }

    for (var i = 0; i < dict.templates.length; i++) {
      var t = dict.templates[i];
      if (t.re.test(key)) {
        return key.replace(t.re, t.replace);
      }
    }

    return str;
  }

  function buildPetTranslationMap(entries, translations) {
    var map = new Map();
    if (!Array.isArray(entries) || !translations) return map;
    for (var i = 0; i < entries.length; i++) {
      var word = entries[i];
      if (typeof word !== 'string') continue;
      if (!hasOwn(translations, word)) continue;
      var zh = translations[word];
      if (typeof zh === 'string' && zh) map.set(word, zh);
    }
    return map;
  }

  function getPetDialogueIndex() {
    if (petDialogueIndex) return petDialogueIndex;
    var cfg = dict.petDialogue;
    if (!cfg || typeof wordBank === 'undefined' || !wordBank) return null;

    petDialogueIndex = {
      slot1: buildPetTranslationMap(wordBank.slot1, cfg.slot1),
      slot2: buildPetTranslationMap(wordBank.slot2, cfg.slot2),
      slot3: buildPetTranslationMap(wordBank.slot3, cfg.slot3),
      questionStarters: buildPetTranslationMap(wordBank.questionStarters, cfg.questionStarters)
    };
    return petDialogueIndex;
  }

  function matchPetPrefix(map, text) {
    var best = null;
    map.forEach(function (zh, en) {
      if (text.length > en.length && text.charAt(en.length) === ' ' && text.slice(0, en.length) === en) {
        if (!best || en.length > best.en.length) {
          best = { en: en, zh: zh };
        }
      }
    });
    return best;
  }

  // Pet random dialogue comes from Utils.js wordBank:
  //   slot1 + slot2 + slot3, or questionStarter + slot3.
  // Only translate when the whole string decomposes exactly into runtime wordBank entries.
  function translatePetDialogue(raw) {
    var idx = getPetDialogueIndex();
    if (!idx) return null;
    var key = normalizeText(raw);
    if (!key) return null;

    var starter = matchPetPrefix(idx.questionStarters, key);
    if (starter) {
      var rest = key.slice(starter.en.length + 1);
      if (idx.slot3.has(rest)) {
        var tail = idx.slot3.get(rest);
        return starter.zh.indexOf('{x}') !== -1
          ? starter.zh.replace('{x}', tail)
          : starter.zh + tail + '？';
      }
    }

    var s1 = matchPetPrefix(idx.slot1, key);
    if (!s1) return null;
    var afterS1 = key.slice(s1.en.length + 1);
    var s2 = matchPetPrefix(idx.slot2, afterS1);
    if (!s2) return null;
    var afterS2 = afterS1.slice(s2.en.length + 1);
    if (!idx.slot3.has(afterS2)) return null;
    return s1.zh + s2.zh + idx.slot3.get(afterS2);
  }

  function getChineseLetterVocab() {
    if (chineseLetterVocab) return chineseLetterVocab;
    var lg = dict.letterGame;
    if (!lg) return null;
    var vocab = new Set();
    var lines = Array.isArray(lg.corpus)
      ? lg.corpus
      : (typeof lg.corpus === 'string' ? [lg.corpus] : []);
    for (var i = 0; i < lines.length; i++) {
      var tokens = String(lines[i] || '').split(/\s+/);
      for (var j = 0; j < tokens.length; j++) {
        if (tokens[j]) vocab.add(tokens[j]);
      }
    }
    if (Array.isArray(lg.startingWords)) {
      for (var k = 0; k < lg.startingWords.length; k++) {
        if (lg.startingWords[k]) vocab.add(String(lg.startingWords[k]));
      }
    }
    chineseLetterVocab = vocab;
    return chineseLetterVocab;
  }

  function formatChineseLetterText(raw) {
    var vocab = getChineseLetterVocab();
    if (!vocab) return null;
    var key = normalizeText(raw);
    if (!key) return null;
    var last = key.charAt(key.length - 1);
    if (last !== '.' && last !== '。') return null;
    var body = key.slice(0, -1);
    if (!body) return null;
    var tokens = body.split(' ');
    for (var i = 0; i < tokens.length; i++) {
      if (!vocab.has(tokens[i])) return null;
    }
    return tokens.join('') + '。';
  }

  function formatChineseLetterNode(textNode) {
    var parent = textNode.parentElement;
    if (!parent || SKIP_TAGS.has(parent.tagName)) return false;
    var letterText = parent.closest('#text');
    if (!letterText || parent.closest('i')) return false;
    var raw = textNode.nodeValue;
    if (!raw || !raw.trim()) return false;
    var formatted = formatChineseLetterText(raw);
    if (formatted === null) return false;
    if (formatted !== raw) textNode.nodeValue = formatted;
    return true;
  }

  function shouldSkipTextNode(textNode) {
    var parent = textNode.parentElement;
    if (!parent || SKIP_TAGS.has(parent.tagName)) return true;
    if (parent.closest(SKIP_CLOSEST)) return true;

    // Post Office letter composer: translate initial placeholder inside <i>, skip user-composed English words.
    var letterText = parent.closest('#text');
    if (letterText && !parent.closest('i')) return true;

    // User UID block: keep the generated alphanumeric id untouched, but let labels
    // such as play time inside the same .user-id container be translated.
    var uidParent = parent.closest('.user-id');
    if (uidParent && /^[A-Za-z0-9]{4,}$/.test(normalizeText(textNode.nodeValue))) return true;

    // Hubchi listing owner handle immediately follows a user-circle icon.
    var prevEl = textNode.previousSibling;
    if (prevEl && prevEl.nodeType === 1 && prevEl.classList && prevEl.classList.contains('fa-user-circle')) {
      return true;
    }

    return false;
  }

  function applyNode(textNode, protectedNames) {
    if (!textNode || textNode.nodeType !== 3) return;
    if (formatChineseLetterNode(textNode)) return;
    if (shouldSkipTextNode(textNode)) return;

    var raw = textNode.nodeValue;
    if (!raw || !raw.trim()) return;

    var names = protectedNames || collectProtectedNames();
    var translated = translateString(raw, names, false);
    if (translated === raw || translated === normalizeText(raw) && !hasOwn(dict.exact, translated)) {
      return;
    }

    // Preserve a single spacing boundary next to sibling icons/badges without keeping raw newlines.
    var lead = /^\s/.test(raw) ? ' ' : '';
    var trail = /\s$/.test(raw) ? ' ' : '';
    var nextVal = lead + translated + trail;
    if (nextVal !== raw) {
      textNode.nodeValue = nextVal;
    }
  }

  function applyElementAttributes(el, protectedNames) {
    if (!el || el.nodeType !== 1) return;
    var names = protectedNames || collectProtectedNames();
    var attrs = ['title', 'placeholder'];
    for (var i = 0; i < attrs.length; i++) {
      var attr = attrs[i];
      if (!el.hasAttribute(attr)) continue;
      var val = el.getAttribute(attr);
      if (!val || !val.trim()) continue;
      var translated = translateString(val, names, false);
      if (translated !== val) {
        el.setAttribute(attr, translated);
      }
    }
  }

  // Reconstruct contiguous .random-letter-bounce spans (spooky quotes / thereminder mail) without innerHTML.
  function applyBounceGroups(root, protectedNames) {
    if (!root || !root.querySelectorAll) return;
    var containers = new Set();
    var bounces = root.querySelectorAll('.random-letter-bounce');
    if (root.classList && root.classList.contains('random-letter-bounce') && root.parentElement) {
      containers.add(root.parentElement);
    }
    for (var i = 0; i < bounces.length; i++) {
      if (bounces[i].parentElement) containers.add(bounces[i].parentElement);
    }

    containers.forEach(function (container) {
      var children = Array.from(container.childNodes);
      var run = [];

      function flushRun() {
        if (run.length === 0) return;
        var joined = run.map(function (el) { return el.textContent; }).join('');
        var translated = translateString(joined, protectedNames, true);
        if (translated !== joined) {
          var chars = Array.from(translated);
          var templateStyle = run[0].getAttribute('style') || '';
          var frag = document.createDocumentFragment();
          for (var c = 0; c < chars.length; c++) {
            var span = document.createElement('span');
            span.className = 'random-letter-bounce';
            span.setAttribute('style', run[c] ? (run[c].getAttribute('style') || templateStyle) : templateStyle);
            span.textContent = chars[c];
            frag.appendChild(span);
          }
          container.insertBefore(frag, run[0]);
          for (var r = 0; r < run.length; r++) {
            container.removeChild(run[r]);
          }
        }
        run = [];
      }

      for (var j = 0; j < children.length; j++) {
        var child = children[j];
        if (child.nodeType === 1 && child.classList && child.classList.contains('random-letter-bounce')) {
          run.push(child);
        } else {
          flushRun();
        }
      }
      flushRun();
    });
  }

  function translate(root) {
    if (!root || (root.nodeType !== 1 && root.nodeType !== 9)) return;
    var protectedNames = collectProtectedNames();
    applyBounceGroups(root, protectedNames);

    if (root.nodeType === 1) {
      applyElementAttributes(root, protectedNames);
    }
    if (root.querySelectorAll) {
      var attrNodes = root.querySelectorAll('[title], [placeholder]');
      for (var i = 0; i < attrNodes.length; i++) {
        applyElementAttributes(attrNodes[i], protectedNames);
      }
    }

    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    var node;
    while ((node = walker.nextNode())) {
      applyNode(node, protectedNames);
    }
  }

  function extractCleanButtonTitle(btn) {
    if (!btn) return '';
    var clone = btn.cloneNode(true);
    var badges = clone.querySelectorAll('.badge');
    for (var i = 0; i < badges.length; i++) {
      badges[i].remove();
    }
    return clone.textContent.trim();
  }

  function installRenderHooks() {
    if (typeof UI !== 'undefined' && UI.genericListContainer && !UI.genericListContainer.__i18nWrapped) {
      var origGenericList = UI.genericListContainer;
      UI.genericListContainer = function (backFn, backFnTitle) {
        var title = backFnTitle;
        if (title) {
          title = translateString(title);
        } else if (UI.lastClickedButton) {
          var extracted = extractCleanButtonTitle(UI.lastClickedButton);
          if (extracted) title = translateString(extracted);
        }
        return origGenericList.call(this, backFn, title);
      };
      UI.genericListContainer.__i18nWrapped = true;
    }

    if (typeof App !== 'undefined') {
      if (App.displayList && !App.displayList.__i18nWrapped) {
        var origDisplayList = App.displayList;
        App.displayList = function (listItems, backFn, backFnTitle) {
          var protectedNames = collectProtectedNames();
          var nextTitle = backFnTitle ? translateString(backFnTitle, protectedNames) : backFnTitle;
          var nextItems = Array.isArray(listItems)
            ? listItems.map(function (item) {
                if (!item || typeof item !== 'object' || typeof item.name !== 'string') return item;
                var translatedName = translateString(item.name, protectedNames);
                if (translatedName === item.name) return item;
                return Object.assign({}, item, { name: translatedName });
              })
            : listItems;
          return origDisplayList.call(this, nextItems, backFn, nextTitle);
        };
        App.displayList.__i18nWrapped = true;
      }

      if (App.displayPopup && !App.displayPopup.__i18nWrapped) {
        var origDisplayPopup = App.displayPopup;
        App.displayPopup = function (content, ms, onEndFn, isReveal) {
          var nextContent = typeof content === 'string' ? translateString(content) : content;
          return origDisplayPopup.call(this, nextContent, ms, onEndFn, isReveal);
        };
        App.displayPopup.__i18nWrapped = true;
      }

      if (App.displayConfirm && !App.displayConfirm.__i18nWrapped) {
        var origDisplayConfirm = App.displayConfirm;
        App.displayConfirm = function (text, buttons) {
          // Only translate text pre-DOM; App.displayConfirm checks def.name == "back" to add .back-btn.
          var nextText = typeof text === 'string' ? translateString(text) : text;
          return origDisplayConfirm.call(this, nextText, buttons);
        };
        App.displayConfirm.__i18nWrapped = true;
      }

      if (App.displayPrompt && !App.displayPrompt.__i18nWrapped) {
        var origDisplayPrompt = App.displayPrompt;
        App.displayPrompt = function (text, buttons, defaultValue, inputType, placeholder) {
          var nextText = typeof text === 'string' ? translateString(text) : text;
          var nextPlaceholder = typeof placeholder === 'string' ? translateString(placeholder) : placeholder;
          return origDisplayPrompt.call(this, nextText, buttons, defaultValue, inputType, nextPlaceholder);
        };
        App.displayPrompt.__i18nWrapped = true;
      }

      if (App.displaySlider && !App.displaySlider.__i18nWrapped) {
        var origDisplaySlider = App.displaySlider;
        App.displaySlider = function (listItems, activeIndex, options, additionalText) {
          var protectedNames = collectProtectedNames();
          var nextOptions = options && typeof options === 'object'
            ? Object.assign({}, options, typeof options.accept === 'string' ? { accept: translateString(options.accept, protectedNames) } : {})
            : options;
          var nextAdditional = typeof additionalText === 'string' ? translateString(additionalText, protectedNames) : additionalText;
          var nextItems = Array.isArray(listItems)
            ? listItems.map(function (item) {
                if (!item || typeof item !== 'object') return item;
                var patch = null;
                if (typeof item.acceptLabel === 'string') {
                  var tl = translateString(item.acceptLabel, protectedNames);
                  if (tl !== item.acceptLabel) {
                    patch = patch || Object.assign({}, item);
                    patch.acceptLabel = tl;
                  }
                }
                if (typeof item.shortName === 'string') {
                  var ts = translateString(item.shortName, protectedNames);
                  if (ts !== item.shortName) {
                    patch = patch || Object.assign({}, item);
                    patch.shortName = ts;
                  }
                }
                return patch || item;
              })
            : listItems;
          return origDisplaySlider.call(this, nextItems, activeIndex, nextOptions, nextAdditional);
        };
        App.displaySlider.__i18nWrapped = true;
      }

      if (App.displayMessageBubble && !App.displayMessageBubble.__i18nWrapped) {
        var origDisplayBubble = App.displayMessageBubble;
        App.displayMessageBubble = function (content, icon, pitch) {
          var nextContent = content;
          if (typeof content === 'string') {
            var petLine = translatePetDialogue(content);
            if (petLine !== null) {
              nextContent = petLine;
            } else {
              var isPlaydateWant = App.petDefinition && App.petDefinition.stats &&
                App.petDefinition.stats.current_want && App.petDefinition.stats.current_want.type === 'playdate';
              var protectedNames = collectProtectedNames();
              if (!isPlaydateWant || !protectedNames.has(normalizeText(content))) {
                nextContent = translateString(content, protectedNames);
              }
            }
          }
          return origDisplayBubble.call(this, nextContent, icon, pitch);
        };
        App.displayMessageBubble.__i18nWrapped = true;
      }
    }

    if (typeof Activities !== 'undefined' && Activities.enterDialog && !Activities.enterDialog.__i18nWrapped) {
      var origEnterDialog = Activities.enterDialog;
      Activities.enterDialog = function (speakerPetDef, text) {
        var nextText = typeof text === 'string' ? translateString(text) : text;
        return origEnterDialog.call(this, speakerPetDef, nextText);
      };
      Activities.enterDialog.__i18nWrapped = true;
    }

    // Post office letter mini-game: swap the English Markov corpus for the
    // tokenized Chinese corpus, but keep MessageAnswerGenerator (send message)
    // on its original English corpus to avoid breaking its user-input splitting.
    if (typeof StoryGenerator !== 'undefined' && StoryGenerator.prototype &&
        !StoryGenerator.prototype.__i18nDeserializeWrapped) {
      var origDeserialize = StoryGenerator.prototype.deserialize;
      StoryGenerator.prototype.deserialize = function (compactStory) {
        var lg = dict.letterGame;
        var isMessageGenerator = typeof MessageAnswerGenerator !== 'undefined' &&
          (this instanceof MessageAnswerGenerator);
        var isDefaultStory = typeof STORIES !== 'undefined' && compactStory === STORIES.a0;
        if (lg && !isMessageGenerator && isDefaultStory && typeof this.loadRaw === 'function') {
          var lines = Array.isArray(lg.corpus)
            ? lg.corpus
            : (typeof lg.corpus === 'string' ? [lg.corpus] : []);
          this.loadRaw(lines.join(' '));
          this.allWords = this.normalized
            ? this.normalized.split(' ').filter(function (word) { return !!word; })
            : [];
          if (Array.isArray(lg.startingWords)) this.startingWords = lg.startingWords.slice();
          if (Array.isArray(lg.forbiddenEndWords)) this.forbiddenEndWords = lg.forbiddenEndWords.slice();
          this.__i18nChineseCorpus = true;
          return;
        }
        return origDeserialize.apply(this, arguments);
      };
      StoryGenerator.prototype.__i18nDeserializeWrapped = true;

      var origGetRandomNextWords = StoryGenerator.prototype.getRandomNextWords;
      if (typeof origGetRandomNextWords === 'function' && !StoryGenerator.prototype.__i18nNextWordsWrapped) {
        StoryGenerator.prototype.getRandomNextWords = function (currentWord, count) {
          var limit = typeof count === 'number' ? count : 3;
          var list = origGetRandomNextWords.call(this, currentWord, count);
          if (!this.__i18nChineseCorpus || !currentWord || !Array.isArray(list) || list.length >= limit) {
            return list;
          }
          if (!Array.isArray(this.allUniqueWords) || !this.allUniqueWords.length) return list;
          var attempts = 0;
          while (list.length < limit && attempts < 512) {
            attempts++;
            var word = this.allUniqueWords[Math.floor(Math.random() * this.allUniqueWords.length)];
            if (typeof word === 'string' && word && list.indexOf(word) === -1) {
              list.push(word);
            }
          }
          return list;
        };
        StoryGenerator.prototype.__i18nNextWordsWrapped = true;
      }
    }

    if (typeof window !== 'undefined' && window.confirm && !window.confirm.__i18nWrapped) {
      var origConfirm = window.confirm.bind(window);
      window.confirm = function (message) {
        var nextMsg = typeof message === 'string' ? translateString(message) : message;
        return origConfirm(nextMsg);
      };
      window.confirm.__i18nWrapped = true;
    }
  }

  function runSafe(fn) {
    if (isApplying) return;
    isApplying = true;
    try {
      fn();
    } finally {
      isApplying = false;
    }
  }

  function start() {
    if (started) return;
    started = true;

    installRenderHooks();
    runSafe(function () {
      translate(document.body);
    });

    new MutationObserver(function (muts) {
      if (isApplying) return;
      runSafe(function () {
        var protectedNames = collectProtectedNames();
        for (var i = 0; i < muts.length; i++) {
          var m = muts[i];
          if (m.type === 'childList') {
            m.addedNodes.forEach(function (n) {
              if (n.nodeType === 1) translate(n);
              else if (n.nodeType === 3) applyNode(n, protectedNames);
            });
          } else if (m.type === 'characterData') {
            applyNode(m.target, protectedNames);
          } else if (m.type === 'attributes') {
            applyElementAttributes(m.target, protectedNames);
          }
        }
      });
    }).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['title', 'placeholder']
    });

    console.log('[i18n] 翻译层已启动，词条数：' + Object.keys(dict.exact).length);
  }

  window.addEventListener('load', function () {
    if (ready) {
      installRenderHooks();
      runSafe(function () {
        translate(document.body);
      });
    }
  });

  fetch(DICT_URL)
    .then(function (r) { return r.json(); })
    .then(function (data) {
      dict.exact = data.exact || {};
      dict.templates = (data.templates || []).map(function (t) {
        return { pattern: t.pattern, re: new RegExp(t.pattern), replace: t.replace };
      });
      dict.petDialogue = data.petDialogue || null;
      dict.letterGame = data.letterGame || null;
      petDialogueIndex = null;
      chineseLetterVocab = null;
      ready = true;
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
      } else {
        start();
      }
    })
    .catch(function (e) { console.error('[i18n] 词典加载失败：', e); });
})();

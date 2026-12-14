/* i18n/gm.js — 本地 GM 控制台
 *
 * 仅在 URL 带 ?gm=1 或 #gm、且当前是桌面版页面时由 i18n.js 动态加载。
 * 面板负责数值修改、倍率设置和总开关；倍率的实际应用由 gm-runtime.js 完成。
 * 总开关打开后，即使去掉 ?gm=1 再刷新，普通页面也会继续应用倍率。
 *
 * 速度倍率保存在本浏览器 localStorage（tamaweb_gm_config_v1），
 * 不写入存档，也不修改游戏默认值。
 *
 * 本文件属于本地开发工具，禁止把入口暴露到正常 UI。
 * 说明文档见 docs/gm.md。
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'tamaweb_gm_config_v1';
  var PANEL_ID = 'i18n-gm-panel';
  var STYLE_ID = 'i18n-gm-style';
  var RUNTIME_SCRIPT_ID = 'i18n-gm-runtime-script';
  var DEFAULT_MAX_RATE_MULT = 3;
  var DEFAULT_MAX_DEATH_MULT = 5;

  var RATE_FIELDS = [
    { key: 'hunger_depletion_rate', label: '变饿速度', maxKey: 'max_hunger' },
    { key: 'sleep_depletion_rate', label: '犯困速度', maxKey: 'max_sleep' },
    { key: 'fun_depletion_rate', label: '无聊速度', maxKey: 'max_fun' },
    { key: 'bladder_depletion_rate', label: '上厕所速度', maxKey: 'max_bladder' },
    { key: 'health_depletion_rate', label: '掉健康速度', maxKey: 'max_health' },
    { key: 'cleanliness_depletion_rate', label: '变脏速度', maxKey: 'max_cleanliness' },
    { key: 'discipline_depletion_rate', label: '教养下降速度', maxKey: 'max_discipline' }
  ];

  var VALUE_FIELDS = [
    { key: 'gold', label: '金币', min: 0, step: 1 },
    { key: 'current_hunger', label: '饥饿', maxKey: 'max_hunger' },
    { key: 'current_sleep', label: '困倦', maxKey: 'max_sleep' },
    { key: 'current_fun', label: '趣味', maxKey: 'max_fun' },
    { key: 'current_bladder', label: '膀胱', maxKey: 'max_bladder' },
    { key: 'current_health', label: '健康', maxKey: 'max_health' },
    { key: 'current_cleanliness', label: '清洁', maxKey: 'max_cleanliness' },
    { key: 'current_discipline', label: '教养', maxKey: 'max_discipline' },
    { key: 'current_care', label: '护理值', maxKey: 'max_care', step: 1 },
    { key: 'current_death_tick', label: '死亡计时', maxKey: 'max_death_tick' },
    { key: 'current_expression', label: '表现力', max: 100 },
    { key: 'current_logic', label: '逻辑力', max: 100 },
    { key: 'current_endurance', label: '耐力', max: 100 }
  ];

  var cfg = {
    enabled: false,
    rates: {},
    deathMult: 1
  };

  var LIFE_STAGE_LABELS = {
    baby: '婴儿期',
    child: '幼儿期',
    teen: '少年期',
    adult: '成年期',
    elder: '老年期'
  };

  var refs = {
    values: {},
    rates: {},
    death: null,
    master: null,
    info: null,
    msg: null
  };

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function toNumber(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  // App 是其他脚本里的全局词法绑定（const App），不是 window.App。
  function getApp() {
    try {
      return typeof App !== 'undefined' ? App : null;
    } catch (e) {
      return null;
    }
  }

  function runtime() {
    return window.__tamawebGmRuntime || null;
  }

  function maxRateMult() {
    var rt = runtime();
    return rt ? rt.MAX_RATE_MULT : DEFAULT_MAX_RATE_MULT;
  }

  function maxDeathMult() {
    var rt = runtime();
    return rt ? rt.MAX_DEATH_MULT : DEFAULT_MAX_DEATH_MULT;
  }

  // 正常情况下 i18n.js 会先加载 runtime；这里兜底支持直接打开 gm.js 的情况。
  function ensureRuntime() {
    if (runtime() || document.getElementById(RUNTIME_SCRIPT_ID)) return;
    var script = document.createElement('script');
    script.id = RUNTIME_SCRIPT_ID;
    script.src = 'i18n/gm-runtime.js';
    script.async = false;
    (document.head || document.documentElement).appendChild(script);
  }

  ensureRuntime();

  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        if (key === 'text') el.textContent = value;
        else if (key === 'class') el.className = value;
        else if (key.indexOf('on') === 0) el.addEventListener(key.slice(2), value);
        else el.setAttribute(key, value);
      });
    }
    (children || []).forEach(function (child) {
      el.appendChild(child);
    });
    return el;
  }

  function formatDuration(seconds) {
    if (!isFinite(seconds)) return '∞';
    var totalMinutes = Math.round(seconds / 60);
    if (totalMinutes < 60) return totalMinutes + '分';
    var hours = Math.floor(totalMinutes / 60);
    var minutes = totalMinutes % 60;
    return hours + '小时' + (minutes ? minutes + '分' : '');
  }

  function rateMult(key) {
    var value = cfg.rates[key];
    return typeof value === 'number' ? value : 1;
  }

  // ---- 配置读写 ----

  function readStoredConfig() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    } catch (e) {
      return null;
    }
  }

  function loadConfig() {
    cfg.enabled = false;
    cfg.rates = {};
    RATE_FIELDS.forEach(function (field) {
      cfg.rates[field.key] = 1;
    });
    cfg.deathMult = 1;

    var rt = runtime();
    var saved = rt ? rt.getConfig() : readStoredConfig();
    if (!saved || typeof saved !== 'object') return;

    cfg.enabled = saved.enabled === true;
    RATE_FIELDS.forEach(function (field) {
      var raw = saved.rates && saved.rates[field.key];
      cfg.rates[field.key] = clamp(toNumber(raw, 1), 0, maxRateMult());
    });
    cfg.deathMult = clamp(toNumber(saved.deathMult, 1), 0.25, maxDeathMult());
  }

  function saveConfig() {
    var rt = runtime();
    if (rt) {
      var saved = rt.save({
        enabled: cfg.enabled,
        rates: cfg.rates,
        deathMult: cfg.deathMult
      });
      cfg.enabled = saved.enabled;
      RATE_FIELDS.forEach(function (field) {
        cfg.rates[field.key] = saved.rates[field.key];
      });
      cfg.deathMult = saved.deathMult;
      return;
    }

    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          enabled: cfg.enabled,
          rates: cfg.rates,
          deathMult: cfg.deathMult
        })
      );
    } catch (e) {}
  }

  // ---- 界面 ----

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '#' + PANEL_ID + '{position:fixed;top:12px;right:12px;width:390px;max-height:calc(100vh - 24px);overflow:auto;z-index:2147483647;',
      'background:rgba(17,24,39,.96);color:#e5e7eb;border:1px solid #374151;border-radius:10px;',
      'box-shadow:0 12px 36px rgba(0,0,0,.55);font:12px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace;',
      'text-transform:none;text-align:left;padding:0;}',
      '#' + PANEL_ID + '[hidden]{display:none !important;}',
      '#' + PANEL_ID + ' *{box-sizing:border-box;}',
      '#' + PANEL_ID + ' .gm-head{display:flex;align-items:center;justify-content:space-between;padding:10px 12px;',
      'background:#1f2937;border-bottom:1px solid #374151;font-weight:700;color:#f9fafb;}',
      '#' + PANEL_ID + ' .gm-close{all:unset;cursor:pointer;color:#9ca3af;font-size:18px;line-height:1;padding:0 4px;}',
      '#' + PANEL_ID + ' .gm-close:hover{color:#f9fafb;}',
      '#' + PANEL_ID + ' .gm-body{padding:10px 12px;}',
      '#' + PANEL_ID + ' .gm-section{margin-bottom:14px;}',
      '#' + PANEL_ID + ' h3{margin:0 0 8px;font-size:12px;color:#93c5fd;letter-spacing:.02em;}',
      '#' + PANEL_ID + ' .gm-info{color:#9ca3af;margin-bottom:8px;}',
      '#' + PANEL_ID + ' .gm-row{display:flex;align-items:center;gap:8px;margin:4px 0;}',
      '#' + PANEL_ID + ' .gm-row>span:first-child{flex:0 0 74px;color:#d1d5db;}',
      '#' + PANEL_ID + ' .gm-input{all:unset;box-sizing:border-box;flex:1;min-width:0;background:#0b1220;color:#f9fafb;',
      'border:1px solid #374151;border-radius:5px;padding:3px 6px;font:inherit;text-align:right;user-select:text;}',
      '#' + PANEL_ID + ' .gm-input:focus{border-color:#60a5fa;}',
      '#' + PANEL_ID + ' .gm-max{flex:0 0 58px;color:#6b7280;font-size:11px;}',
      '#' + PANEL_ID + ' .gm-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;}',
      '#' + PANEL_ID + ' button.gm-btn{all:unset;box-sizing:border-box;cursor:pointer;background:#2563eb;color:#fff;',
      'border-radius:5px;padding:5px 10px;font:inherit;line-height:1.2;}',
      '#' + PANEL_ID + ' button.gm-btn:hover{background:#1d4ed8;}',
      '#' + PANEL_ID + ' button.gm-btn.secondary{background:#374151;}',
      '#' + PANEL_ID + ' button.gm-btn.secondary:hover{background:#4b5563;}',
      '#' + PANEL_ID + ' .gm-switch-row{display:flex;align-items:center;gap:8px;cursor:pointer;color:#e5e7eb;}',
      '#' + PANEL_ID + ' .gm-toggle{all:revert;width:16px;height:16px;margin:0;accent-color:#60a5fa;cursor:pointer;}',
      '#' + PANEL_ID + ' .gm-hint{display:block;margin-top:6px;color:#6b7280;font-size:11px;}',
      '#' + PANEL_ID + ' .gm-rate-row{display:grid;grid-template-columns:80px 1fr 42px 92px;gap:8px;align-items:center;margin:5px 0;}',
      '#' + PANEL_ID + ' .gm-rate-row label{color:#d1d5db;}',
      '#' + PANEL_ID + ' .gm-rate-row input[type=range]{all:revert;width:100%;accent-color:#60a5fa;cursor:pointer;}',
      '#' + PANEL_ID + ' .gm-rate-val{text-align:right;color:#fbbf24;font-variant-numeric:tabular-nums;}',
      '#' + PANEL_ID + ' .gm-eta{color:#6b7280;font-size:11px;text-align:right;}',
      '#' + PANEL_ID + ' .gm-foot{display:flex;justify-content:space-between;gap:8px;padding:8px 12px;',
      'border-top:1px solid #374151;color:#6b7280;font-size:11px;}',
      '#' + PANEL_ID + ' .gm-msg{color:#34d399;}'
    ].join('');
    (document.head || document.documentElement).appendChild(style);
  }

  function setMessage(text) {
    if (!refs.msg) return;
    refs.msg.textContent = text;
    clearTimeout(setMessage.timer);
    setMessage.timer = setTimeout(function () {
      if (refs.msg) refs.msg.textContent = '';
    }, 2500);
  }

  function buildValueSection() {
    var grid = h('div', { class: 'gm-section' }, [
      h('h3', { text: '当前数值' })
    ]);
    VALUE_FIELDS.forEach(function (field) {
      var input = h('input', {
        type: 'number',
        class: 'gm-input',
        'data-value': field.key,
        step: field.step || 'any',
        min: field.min || 0
      });
      var maxHint = h('span', { class: 'gm-max', text: '' });
      refs.values[field.key] = { input: input, hint: maxHint, field: field };
      grid.appendChild(
        h('label', { class: 'gm-row' }, [
          h('span', { text: field.label }),
          input,
          maxHint
        ])
      );
    });
    grid.appendChild(
      h('div', { class: 'gm-actions' }, [
        h('button', {
          class: 'gm-btn',
          text: '应用数值',
          onclick: applyValues
        }),
        h('button', {
          class: 'gm-btn secondary',
          text: '回满需求',
          onclick: refillNeeds
        }),
        h('button', {
          class: 'gm-btn secondary',
          text: '保存存档',
          onclick: function () {
            var app = getApp();
            if (app && app.pet) {
              app.save();
              setMessage('已保存');
            }
          }
        })
      ])
    );
    return grid;
  }

  function refreshMasterHint() {
    if (!refs.master) return;
    refs.master.hint.textContent = cfg.enabled
      ? '已启用：下方倍率会在本浏览器持续生效，去掉 ?gm=1 刷新后仍然有效'
      : '已关闭：下方倍率只保存，不会生效';
  }

  function buildMasterSection() {
    var checkbox = h('input', {
      type: 'checkbox',
      class: 'gm-toggle',
      'data-gm-enabled': '1'
    });
    checkbox.checked = cfg.enabled;
    var hint = h('div', { class: 'gm-hint', text: '' });

    checkbox.addEventListener('change', function () {
      cfg.enabled = checkbox.checked;
      saveConfig();
      refreshMasterHint();
      refreshAllRateRows();
      setMessage(cfg.enabled ? '速度倍率已启用' : '速度倍率已关闭');
    });

    refs.master = { checkbox: checkbox, hint: hint };
    var section = h('div', { class: 'gm-section' }, [
      h('h3', { text: '速度倍率总开关' }),
      h('label', { class: 'gm-switch-row' }, [
        checkbox,
        h('span', { text: '启用下方消耗速度与死亡计时倍率' })
      ]),
      hint
    ]);
    refreshMasterHint();
    return section;
  }

  function buildRateSection() {
    var section = h('div', { class: 'gm-section' }, [
      h('h3', { text: '消耗速度（1x = 原版，越小越慢）' })
    ]);

    RATE_FIELDS.forEach(function (field) {
      var range = h('input', {
        type: 'range',
        min: 0,
        max: String(maxRateMult()),
        step: '0.05',
        'data-rate': field.key,
        value: String(rateMult(field.key))
      });
      var valueLabel = h('span', { class: 'gm-rate-val', text: '1.00x' });
      var etaLabel = h('span', { class: 'gm-eta', text: '' });
      refs.rates[field.key] = {
        range: range,
        value: valueLabel,
        eta: etaLabel,
        field: field
      };
      range.addEventListener('input', function () {
        cfg.rates[field.key] = clamp(Number(range.value), 0, maxRateMult());
        saveConfig();
        refreshRateRow(field);
      });
      section.appendChild(
        h('div', { class: 'gm-rate-row' }, [
          h('label', { text: field.label }),
          range,
          valueLabel,
          etaLabel
        ])
      );
    });

    section.appendChild(
      h('div', { class: 'gm-actions' }, [
        h('button', {
          class: 'gm-btn secondary',
          text: '全部 0.5x',
          onclick: function () {
            setAllRates(0.5);
          }
        }),
        h('button', {
          class: 'gm-btn secondary',
          text: '全部 1x',
          onclick: function () {
            setAllRates(1);
          }
        }),
        h('button', {
          class: 'gm-btn secondary',
          text: '全部 1.5x',
          onclick: function () {
            setAllRates(1.5);
          }
        })
      ])
    );
    return section;
  }

  function buildDeathSection() {
    var range = h('input', {
      type: 'range',
      min: '0.25',
      max: String(maxDeathMult()),
      step: '0.05',
      'data-death': '1',
      value: String(cfg.deathMult)
    });
    var valueLabel = h('span', { class: 'gm-rate-val', text: '1.00x' });
    refs.death = { range: range, value: valueLabel };

    range.addEventListener('input', function () {
      cfg.deathMult = clamp(Number(range.value), 0.25, maxDeathMult());
      saveConfig();
      refreshDeathRow();
    });

    return h('div', { class: 'gm-section' }, [
      h('h3', { text: '死亡计时（越大死得越慢）' }),
      h('div', { class: 'gm-rate-row' }, [
        h('label', { text: '死亡时间' }),
        range,
        valueLabel,
        h('span', { class: 'gm-eta', text: '' })
      ])
    ]);
  }

  function buildPanel() {
    injectStyle();
    if (document.getElementById(PANEL_ID)) return;

    refs.info = h('div', { class: 'gm-info', text: '等待游戏加载…' });
    refs.msg = h('span', { class: 'gm-msg', text: '' });

    var panel = h(
      'div',
      { id: PANEL_ID, 'data-i18n-skip': '', class: 'gm-panel' },
      [
        h('div', { class: 'gm-head' }, [
          h('span', { text: 'GM 控制台（仅本地）' }),
          h('button', {
            class: 'gm-close',
            title: '关闭（Ctrl+Shift+G 可重新打开）',
            text: '×',
            onclick: function () {
              panel.hidden = true;
            }
          })
        ]),
        h('div', { class: 'gm-body' }, [
          refs.info,
          buildValueSection(),
          buildMasterSection(),
          buildRateSection(),
          buildDeathSection(),
          h('div', { class: 'gm-actions' }, [
            h('button', {
              class: 'gm-btn secondary',
              text: '重置速度倍率',
              onclick: resetRates
            }),
            h('button', {
              class: 'gm-btn secondary',
              text: '重新读取数值',
              onclick: syncFromGame
            })
          ])
        ]),
        h('div', { class: 'gm-foot' }, [
          refs.msg,
          h('span', { text: '配置保存在本浏览器 localStorage' })
        ])
      ]
    );

    document.body.appendChild(panel);
    refreshAllRateRows();
    syncFromGame();
  }

  function syncFromGame() {
    var app = getApp();
    if (!app || !app.pet || !refs.values.gold) return;
    var stats = app.pet.stats;
    var definition = app.petDefinition;

    VALUE_FIELDS.forEach(function (field) {
      var ref = refs.values[field.key];
      if (!ref) return;
      var value = stats[field.key];
      if (typeof value === 'number') {
        ref.input.value = String(Math.round(value * 100) / 100);
      }
      var max = field.maxKey ? stats[field.maxKey] : field.max;
      ref.hint.textContent =
        typeof max === 'number' ? '/ ' + Math.round(max * 100) / 100 : '';
    });

    var stage = definition && definition.getLifeStageLabel
      ? definition.getLifeStageLabel()
      : '';
    stage = LIFE_STAGE_LABELS[stage] || stage;
    refs.info.textContent =
      (definition && definition.name ? definition.name : '宠物') +
      (stage ? ' · ' + stage : '') +
      (stats.is_egg ? ' · 蛋' : '');
  }

  function applyValues() {
    var app = getApp();
    if (!app || !app.pet) {
      setMessage('游戏尚未加载');
      return;
    }
    var stats = app.pet.stats;
    VALUE_FIELDS.forEach(function (field) {
      var ref = refs.values[field.key];
      if (!ref) return;
      var raw = Number(ref.input.value);
      if (!isFinite(raw)) return;
      var max = field.maxKey ? stats[field.maxKey] : field.max;
      if (typeof max !== 'number') max = Infinity;
      var value = clamp(raw, field.min || 0, max);
      if (field.step === 1) value = Math.round(value);
      stats[field.key] = value;
    });
    app.save();
    syncFromGame();
    setMessage('数值已应用并保存');
  }

  function refillNeeds() {
    var app = getApp();
    if (!app || !app.pet) {
      setMessage('游戏尚未加载');
      return;
    }
    var stats = app.pet.stats;
    ['hunger', 'sleep', 'fun', 'bladder', 'health', 'cleanliness', 'discipline', 'care'].forEach(
      function (name) {
        var maxKey = 'max_' + name;
        if (typeof stats[maxKey] === 'number') stats['current_' + name] = stats[maxKey];
      }
    );
    app.save();
    syncFromGame();
    setMessage('需求已回满并保存');
  }

  function refreshRateRow(field) {
    var ref = refs.rates[field.key];
    if (!ref) return;
    ref.value.textContent = rateMult(field.key).toFixed(2) + 'x';
    ref.eta.textContent = estimateTime(field);
  }

  function refreshDeathRow() {
    if (!refs.death) return;
    refs.death.value.textContent = cfg.deathMult.toFixed(2) + 'x';
  }

  function refreshAllRateRows() {
    RATE_FIELDS.forEach(refreshRateRow);
    refreshDeathRow();
    refreshMasterHint();
  }

  function estimateTime(field) {
    var app = getApp();
    if (!app || !app.pet || !app.pet.stats) return '';
    var stats = app.pet.stats;
    var mult = cfg.enabled ? rateMult(field.key) : 1;
    if (mult === 0) return '冻结';
    var rt = runtime();
    var base = rt ? rt.getBaseRate(app.pet, field.key) : stats[field.key];
    var max = stats[field.maxKey];
    if (typeof base !== 'number' || !base || typeof max !== 'number') return '';
    return '约 ' + formatDuration(max / (base * 2 * mult));
  }

  function setAllRates(value) {
    var rate = clamp(Number(value), 0, maxRateMult());
    RATE_FIELDS.forEach(function (field) {
      cfg.rates[field.key] = rate;
      var ref = refs.rates[field.key];
      if (ref) ref.range.value = String(rate);
    });
    saveConfig();
    refreshAllRateRows();
    setMessage('已设置全部倍率为 ' + rate + 'x');
  }

  function resetRates() {
    cfg.deathMult = 1;
    if (refs.death) refs.death.range.value = '1';
    setAllRates(1);
    setMessage('已重置为原版速度');
  }

  function togglePanel() {
    var panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    panel.hidden = !panel.hidden;
  }

  document.addEventListener('keydown', function (event) {
    if (event.ctrlKey && event.shiftKey && (event.key === 'G' || event.key === 'g')) {
      event.preventDefault();
      togglePanel();
    } else if (event.key === 'Escape') {
      var panel = document.getElementById(PANEL_ID);
      if (panel) panel.hidden = true;
    }
  });

  function boot() {
    loadConfig();
    buildPanel();
    var app = getApp();
    if (app && app.pet) {
      syncFromGame();
      refreshAllRateRows();
    }
  }

  var attempts = 0;
  var timer = setInterval(function () {
    var app = getApp();
    if (runtime() && app && app.pet) {
      clearInterval(timer);
      boot();
      return;
    }
    if (++attempts > 600) {
      clearInterval(timer);
      boot();
      console.warn('[gm] 游戏对象未就绪，面板以只读状态打开');
    }
  }, 50);
})();

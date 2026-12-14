/* i18n/gm-runtime.js — 已开启的 GM 速度倍率常驻应用层
 *
 * 由 i18n.js 在以下情况加载：
 *   - URL 带 ?gm=1 或 #gm（面板需要它做即时预览）
 *   - localStorage 配置里 enabled === true（普通页面继续生效）
 *
 * 只读同一份 localStorage 配置（tamaweb_gm_config_v1），包装
 * Pet.prototype.statsManager 在每次结算前应用倍率；不写存档、
 * 不修改游戏默认值、不创建任何 UI。说明文档见 docs/gm.md。
 */
(function () {
  'use strict';

  if (window.__tamawebGmRuntime) return;

  var STORAGE_KEY = 'tamaweb_gm_config_v1';
  var MAX_RATE_MULT = 3;
  var MAX_DEATH_MULT = 5;

  var RATE_KEYS = [
    'hunger_depletion_rate',
    'sleep_depletion_rate',
    'fun_depletion_rate',
    'bladder_depletion_rate',
    'health_depletion_rate',
    'cleanliness_depletion_rate',
    'discipline_depletion_rate'
  ];

  var DEATH_KEYS = [
    'max_death_tick',
    'baby_max_death_tick',
    'child_max_death_tick',
    'teen_max_death_tick'
  ];

  var cfg = {
    enabled: false,
    rates: {},
    deathMult: 1
  };

  // 以 stats 对象为 key 记录原版基础值。年龄增长会复用同一个
  // petDefinition.stats，不能把基础值存在 Pet 实例上，否则会重复叠加倍率。
  var baseCache = new WeakMap();
  var hookInstalled = false;
  var originalStatsManager = null;

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function toNumber(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  function getApp() {
    try {
      return typeof App !== 'undefined' ? App : null;
    } catch (e) {
      return null;
    }
  }

  function resetConfig() {
    cfg.enabled = false;
    cfg.rates = {};
    RATE_KEYS.forEach(function (key) {
      cfg.rates[key] = 1;
    });
    cfg.deathMult = 1;
  }

  function loadConfig() {
    resetConfig();
    var saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    } catch (e) {
      saved = null;
    }
    if (!saved || typeof saved !== 'object') return;

    cfg.enabled = saved.enabled === true;
    RATE_KEYS.forEach(function (key) {
      var raw = saved.rates && saved.rates[key];
      cfg.rates[key] = clamp(toNumber(raw, 1), 0, MAX_RATE_MULT);
    });
    cfg.deathMult = clamp(toNumber(saved.deathMult, 1), 0.25, MAX_DEATH_MULT);
  }

  function saveConfig() {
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

  function getConfig() {
    var rates = {};
    RATE_KEYS.forEach(function (key) {
      rates[key] = cfg.rates[key];
    });
    return {
      enabled: cfg.enabled,
      rates: rates,
      deathMult: cfg.deathMult
    };
  }

  function ensureBase(stats) {
    if (!stats) return null;
    if (baseCache.has(stats)) return baseCache.get(stats);

    var base = { rates: {}, death: {} };
    RATE_KEYS.forEach(function (key) {
      if (typeof stats[key] === 'number') base.rates[key] = stats[key];
    });
    DEATH_KEYS.forEach(function (key) {
      if (typeof stats[key] === 'number') base.death[key] = stats[key];
    });
    baseCache.set(stats, base);
    return base;
  }

  function applyRates(pet) {
    if (!pet || !pet.stats) return;
    var stats = pet.stats;
    var base = ensureBase(stats);
    if (!base) return;

    RATE_KEYS.forEach(function (key) {
      if (typeof base.rates[key] === 'number') {
        stats[key] = base.rates[key] * cfg.rates[key];
      }
    });
    DEATH_KEYS.forEach(function (key) {
      if (typeof base.death[key] === 'number') {
        stats[key] = base.death[key] * cfg.deathMult;
      }
    });
  }

  function restoreRates(pet) {
    if (!pet || !pet.stats) return;
    var stats = pet.stats;
    var base = ensureBase(stats);
    if (!base) return;

    RATE_KEYS.forEach(function (key) {
      if (typeof base.rates[key] === 'number') stats[key] = base.rates[key];
    });
    DEATH_KEYS.forEach(function (key) {
      if (typeof base.death[key] === 'number') stats[key] = base.death[key];
    });
  }

  function isPlayerPet(pet) {
    var app = getApp();
    if (app && app.pet) return pet === app.pet;
    return Boolean(pet && pet.isMainPet);
  }

  function refresh() {
    var app = getApp();
    if (!app || !app.pet) return;
    if (cfg.enabled) applyRates(app.pet);
    else restoreRates(app.pet);
  }

  function installHook() {
    if (hookInstalled || typeof Pet === 'undefined') return false;
    var original = Pet.prototype.statsManager;
    if (typeof original !== 'function') return false;

    originalStatsManager = original;
    Pet.prototype.statsManager = function (isOfflineProgression, hour) {
      try {
        if (isPlayerPet(this)) {
          if (cfg.enabled) applyRates(this);
          else restoreRates(this);
        }
      } catch (e) {
        console.warn('[gm] apply rates failed', e);
      }
      return original.call(this, isOfflineProgression, hour);
    };
    hookInstalled = true;
    return true;
  }

  function uninstallHook() {
    if (!hookInstalled || typeof Pet === 'undefined' || !originalStatsManager) {
      return;
    }
    Pet.prototype.statsManager = originalStatsManager;
    hookInstalled = false;
  }

  function syncHookState() {
    if (cfg.enabled) {
      installHook();
      refresh();
      return;
    }
    refresh();
    uninstallHook();
  }

  function getBaseRate(pet, key) {
    if (!pet || !pet.stats) return undefined;
    var base = ensureBase(pet.stats);
    return base && base.rates[key];
  }

  window.__tamawebGmRuntime = {
    STORAGE_KEY: STORAGE_KEY,
    MAX_RATE_MULT: MAX_RATE_MULT,
    MAX_DEATH_MULT: MAX_DEATH_MULT,
    RATE_KEYS: RATE_KEYS,
    DEATH_KEYS: DEATH_KEYS,
    getConfig: getConfig,
    save: function (next) {
      cfg.enabled = Boolean(next && next.enabled);
      RATE_KEYS.forEach(function (key) {
        var raw = next && next.rates ? next.rates[key] : undefined;
        cfg.rates[key] = clamp(
          toNumber(raw, cfg.rates[key]),
          0,
          MAX_RATE_MULT
        );
      });
      cfg.deathMult = clamp(
        toNumber(next && next.deathMult, cfg.deathMult),
        0.25,
        MAX_DEATH_MULT
      );
      saveConfig();
      syncHookState();
      return getConfig();
    },
    setEnabled: function (value) {
      cfg.enabled = Boolean(value);
      saveConfig();
      syncHookState();
      return cfg.enabled;
    },
    reload: function () {
      loadConfig();
      syncHookState();
      return getConfig();
    },
    applyNow: applyRates,
    restoreNow: restoreRates,
    getBaseRate: getBaseRate
  };

  loadConfig();

  if (cfg.enabled) {
    if (installHook()) {
      refresh();
    } else {
      var attempts = 0;
      var timer = setInterval(function () {
        if (installHook()) {
          clearInterval(timer);
          refresh();
          return;
        }
        if (++attempts > 600) {
          clearInterval(timer);
          console.warn('[gm] Pet 未就绪，速度倍率暂未生效');
        }
      }, 50);
    }
  }
})();

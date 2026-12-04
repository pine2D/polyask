// 跨站复用的无版本号档位语义与硬可用性纯函数（零状态、零 DOM 写操作、不泄露动态文本到诊断/报告）。
(function () {
  "use strict";
  const S = window.__AMS;
  if (!S) return;

  const ZERO_WIDTH = /[\u200b-\u200d\u2060\ufeff]/g;
  const DASHES = /[\u2010-\u2015\u2212]/g;
  const DEPRECATED_RE = /\b(?:leaving\s+on|retiring|deprecat(?:ed|ing)?)\b|即将下线|即將下線|即将停用|即將停用|将于.*下线|將於.*下線/i;
  const LOCKED_RE = /\b(?:locked|usage\s+limit\s+reached|upgrade\s+to|pro\s+only)\b|已达上限|升级解锁|暂不可用/i;
  const PREVIEW_RE = /\b(?:preview|beta|alpha|exp(?:erimental)?)\b|预览|内测|测试版/i;
  const LITE_RE = /\b(?:lite|mini|nano|instant|turbo|flash)\b|轻量|极速/i;

  function cleanText(raw) {
    return String(raw || "").replace(ZERO_WIDTH, "").replace(DASHES, "-").replace(/\s+/g, " ").trim();
  }

  function titleText(el, selectors = []) {
    if (!el) return "";
    for (const selector of selectors) {
      const node = el.querySelector?.(selector);
      const value = cleanText(node?.textContent);
      if (value) return value;
    }
    const P = S.presetDom;
    return cleanText(P ? P.firstText(el) : el.textContent);
  }

  function isVisible(el) {
    const P = S.presetDom;
    if (P?.visible) return P.visible(el);
    if (!el || el.hidden || el.isConnected === false) return false;
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 0, height: 0 };
    if (r.width <= 0 || r.height <= 0) return false;
    const style = typeof getComputedStyle === "function" ? getComputedStyle(el) : null;
    return !style || (style.display !== "none" && !/hidden|collapse/.test(style.visibility));
  }

  function isEnabled(el) {
    const P = S.presetDom;
    if (P?.enabled) return P.enabled(el);
    return !!el && !el.disabled && el.getAttribute?.("aria-disabled") !== "true" &&
      el.getAttribute?.("data-disabled") == null;
  }

  function isLocked(el, subtitle = "") {
    if (!el) return true;
    if (el.getAttribute?.("data-locked") === "true") return true;
    return LOCKED_RE.test(cleanText(subtitle));
  }

  function isHardAvailable(el, options = {}) {
    if (!el) return false;
    if (!options.allowHiddenSubmenu && !isVisible(el)) return false;
    if (options.allowHiddenSubmenu && el.closest?.('[hidden],[aria-hidden="true"],[data-state="closed"]')) return false;
    return isEnabled(el) && !isLocked(el, options.subtitle || "");
  }

  function parseVersion(label, prefixRe) {
    const m = prefixRe.exec(cleanText(label));
    if (!m) return null;
    const major = Number(m[1]), minor = m[2] != null ? Number(m[2]) : 0;
    return Number.isFinite(major) && Number.isFinite(minor) ? [major, minor] : null;
  }

  function compareVersions(a, b) {
    if (!a || !b) return 0;
    return a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1];
  }

  // 无版本号原生旗舰选择：先排不可用/禁用/锁定，默认组优先，否则原生系列按版本号排序（平票且无唯一优胜者返回 null）。
  function pickNativeFlagship(items, opts = {}) {
    const available = items.filter(item => item && item.available !== false);
    if (!available.length) return null;
    if (opts.defaultRe) {
      const defaults = available.filter(item => opts.defaultRe.test(cleanText(item.label)));
      if (defaults.length === 1) return defaults[0];
      if (defaults.length > 1) return null;
    }
    let pool = available.filter(item => {
      const label = cleanText(item.label), sub = cleanText(item.subtitle);
      if (opts.excludeRe && opts.excludeRe.test(label)) return false;
      if (opts.excludeDeprecated !== false && DEPRECATED_RE.test(sub)) return false;
      if (opts.familyRe && !opts.familyRe.test(label)) return false;
      return true;
    });
    if (!pool.length) return null;
    if (opts.excludeLite !== false) {
      const full = pool.filter(item => !LITE_RE.test(cleanText(item.label)));
      if (full.length) pool = full;
      else if (opts.allowLiteFallback !== true) return null;
    }
    if (opts.excludePreview !== false && opts.allowPreviewFallback !== true) {
      pool = pool.filter(item => !PREVIEW_RE.test(cleanText(item.label)));
      if (!pool.length) return null;
    }
    if (pool.length === 1) return pool[0];
    if (opts.versionRe) {
      const versioned = pool.map(item => ({ item, ver: parseVersion(item.label, opts.versionRe) })).filter(x => x.ver);
      if (versioned.length) {
        let best = versioned[0].ver;
        for (const entry of versioned) if (compareVersions(entry.ver, best) > 0) best = entry.ver;
        let top = versioned.filter(entry => compareVersions(entry.ver, best) === 0).map(entry => entry.item);
        if (top.length > 1 && opts.excludePreview !== false) {
          const stable = top.filter(item => !PREVIEW_RE.test(cleanText(item.label)));
          if (stable.length) top = stable;
        }
        if (top.length === 1) return top[0];
        if (opts.preferRe) {
          const preferred = top.filter(item => opts.preferRe.test(cleanText(item.label)));
          if (preferred.length === 1) return preferred[0];
        }
        return null;
      }
    }
    return null;
  }

  // 主次语义池：按优先级依次匹配，命中首个非空池；同级多于 1 个（歧义）或 0 个均返回 null。
  function pickByRank(items, rankRes, getText = item => cleanText(item.label)) {
    const available = items.filter(item => item && item.available !== false);
    for (const re of rankRes) {
      const hits = available.filter(item => re.test(getText(item)));
      if (hits.length === 1) return hits[0];
      if (hits.length > 1) return null;
    }
    return null;
  }

  S.tierPolicy = {
    cleanText, titleText, isVisible, isEnabled, isLocked, isHardAvailable,
    isDeprecated: text => DEPRECATED_RE.test(cleanText(text)),
    isPreview: text => PREVIEW_RE.test(cleanText(text)),
    isLite: text => LITE_RE.test(cleanText(text)),
    parseVersion, compareVersions, pickNativeFlagship, pickByRank,
  };
})();

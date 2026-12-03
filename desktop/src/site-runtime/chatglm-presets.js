// 智谱预设驱动：支持 2026-12 新版 button.think-mode-button + .chat-sender-think-popover（外点关闭）与旧版 .think-mode-list 窄豁免。
(function () {
  'use strict';
  const S = window.__AMS, a = S?.adapters?.['chatglm.cn'], P = S?.presetDom; if (!a || !P) return;
  const isModern = () => !!a._modernTrigger?.();
  function modernRoot() {
    const list = [...document.querySelectorAll('.chat-sender-think-popover .sender-think-menu')]
      .filter(el => !el.closest('[class*="-leave-active"],[class*="-leave-to"]') && P.visible(el));
    if (list.length > 1) S.presetFail(); return list[0] || null;
  }
  function legacyRoot() {
    const list = [...document.querySelectorAll('.think-mode-list')].filter(P.visible);
    if (list.length > 1) S.presetFail(); return list[0] || null;
  }
  const root = () => modernRoot() || legacyRoot();
  const legacyEntry = el => ({ el, label: P.text(el.querySelector('.item-name')), selected: el.classList.contains('selected') });
  function models() {
    const home = modernRoot();
    if (home) {
      return [...home.querySelectorAll('button.sender-think-menu__row--model')].filter(P.visible).filter(P.enabled)
        .map(el => ({ el, label: P.text(el.querySelector('.sender-think-menu__row-model-box strong') || el.querySelector('strong')),
          selected: !!el.querySelector('svg.sender-think-menu__check') }));
    }
    return [...(legacyRoot()?.querySelectorAll(':scope > .think-mode-item:not(.has-submenu)') || [])].filter(P.visible).filter(P.enabled).map(legacyEntry);
  }
  function owner() {
    const m = modernRoot();
    if (m) {
      const list = [...m.querySelectorAll('.sender-think-menu__row--has-submenu')].filter(P.visible);
      if (list.length > 1) S.presetFail(); return list[0] || null;
    }
    const list = [...(legacyRoot()?.querySelectorAll(':scope > .think-mode-item.has-submenu') || [])].filter(P.visible);
    if (list.length > 1) S.presetFail(); return list[0] || null;
  }
  function levels() {
    const row = owner();
    if (!row) return [];
    if (modernRoot()) {
      const owned = row.querySelector('.sender-think-sub-popover .sender-think-sub-menu');
      const all = (owned ? [owned] : [...document.querySelectorAll('.sender-think-sub-popover .sender-think-sub-menu')])
        .filter(el => !el.closest('[class*="-leave-active"],[class*="-leave-to"]'));
      if (all.length !== 1) return [];
      const sub = all[0];
      return [...sub.querySelectorAll('button.sender-think-sub-menu__row')]
        .filter(el => !el.closest('[hidden],[aria-hidden="true"],[data-state="closed"]') && P.enabled(el))
        .map(el => ({ el, label: P.text(el.querySelector('strong')), selected: !!el.querySelector('svg.sender-think-sub-menu__check') }));
    }
    // G2 窄豁免：仅限旧智谱可见父菜单的直系 CSS hover 子菜单 .think-submenu。
    const sub = row.querySelector(':scope > .think-submenu'); if (!sub) return [];
    return [...sub.querySelectorAll(':scope > .think-mode-item:not(.has-submenu)')]
      .filter(el => !el.closest('[hidden],[aria-hidden="true"],[data-state="closed"]') && P.enabled(el)).map(legacyEntry);
  }
  const close = (deadline, ctx) => P.close(() => [root()].filter(Boolean), deadline, async d => {
    if (Date.now() < d) await S.sleep(Math.min(100, Math.max(0, d - Date.now())));
    if (ctx && !S.presetIsCurrent(ctx)) return;
    if (modernRoot()) {
      await a._close(d, ctx);
    } else if (legacyRoot()) {
      a._trigger()?.click();
      if (Date.now() < d) await S.sleep(Math.min(300, Math.max(0, d - Date.now())));
    }
  });
  async function open(deadline, url) {
    P.check(deadline, url);
    if (!root()) { P.act(deadline, url, () => a._hover(a._trigger())); P.click(a._trigger(), deadline, url); }
    return P.wait(() => models().length ? models() : null, deadline, url);
  }
  a.currentPreset = function () {
    try {
      const model = P.selected(models()), list = levels(), effort = list.length ? P.selected(list) : null;
      const row = owner();
      if (row) {
        const shown = modernRoot()
          ? P.text(row.querySelector('.sender-think-menu__row-name-container > span'))
          : P.text(row.querySelector(':scope > .item-name,:scope > .item-name-container > .item-name'));
        if (!list.length || shown !== effort) return null;
      }
      return { model, effort };
    } catch (_) { return null; }
  };
  async function ensureLevels(deadline, url) {
    if (!modernRoot() || levels().length) return levels();
    const row = owner();
    if (!row) return [];
    P.act(deadline, url, () => a._hover(row));
    await S.waitFor(() => { P.check(deadline, url); return levels().length ? true : null; }, 800, 50, deadline);
    return levels();
  }
  a.readPreset = async function (deadline) {
    const url = S.presetContext();
    try { await open(deadline, url); await ensureLevels(deadline, url); const current = this.currentPreset(); if (!current) S.presetFail(); return current; }
    finally { await close(deadline, url); }
  };
  async function chooseModel(model, deadline, url) {
    const item = P.unique(await open(deadline, url), model);
    if (!item.selected) { P.click(item.el, deadline, url); await close(deadline, url); }
    if (P.selected(await open(deadline, url)) !== model) S.presetFail();
  }
  a.presetOptions = async function (model, deadline) {
    const url = S.presetContext();
    return S.withPresetRestored(this, deadline, async (current, workDeadline) => {
      try {
        const names = P.labels(await open(workDeadline, url)), selected = model ?? current.model;
        if (!names.includes(selected)) S.presetFail(); await chooseModel(selected, workDeadline, url);
        return { models: names, model: selected, efforts: P.labels(await ensureLevels(workDeadline, url), true), current, primary: 'model', secondary: 'effort' };
      } finally { await close(workDeadline, url); }
    });
  };
  a.applyPreset = async function (preset, deadline) {
    const url = S.presetContext();
    try {
      P.check(deadline, url); if (!S.presetValid(preset)) S.presetFail();
      await chooseModel(preset.model, deadline, url); const list = await ensureLevels(deadline, url);
      if (preset.effort === null) { if (list.length) S.presetFail(); }
      else {
        const item = P.unique(list, preset.effort);
        if (!item.selected) {
          if (isModern()) {
            if (!P.enabled(item.el)) S.presetFail();
            const sub = owner(); if (sub) P.act(deadline, url, () => a._hover(sub));
          } else if (!owner()?.querySelector(':scope > .think-submenu')?.contains(item.el) || !P.enabled(item.el)) {
            S.presetFail();
          }
          P.act(deadline, url, () => item.el.click());
        }
      }
      await close(deadline, url); const actual = await this.readPreset(deadline); P.check(deadline, url);
      if (!S.presetSame(actual, preset)) S.presetFail(); return actual;
    } finally { await close(deadline, url); }
  };
})();

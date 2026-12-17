// Gemini 预设驱动：严格按保存的精确 (model, effort) 核验，不做静默别名改写或 Task 降级。
(function () {
  'use strict';
  const S = window.__AMS, a = S?.adapters?.['gemini.google.com'], P = S?.presetDom; if (!a || !P) return;
  const MODEL = '[data-test-id^="bard-mode-option-"]';
  const ITEM = '[role="menuitemradio"],[role="menuitem"],button.mat-mdc-menu-item';
  const label = el => P.text(el.querySelector('.label')) || P.firstText(el);
  const listView = /^(?:List view|列表视图|列表視圖|清單檢視)$/i;
  const viewButtons = panel => [...panel.querySelectorAll('button,[role="button"]')]
    .filter(el => listView.test(P.text(el)) || listView.test(el.getAttribute('aria-label') || '')).filter(P.visible);
  function table() {
    const panels = [...document.querySelectorAll('.cdk-overlay-pane,[role="dialog"],[role="menu"],[popover],bard-mode-switcher')]
      .filter(panel => /Periodic Table of Gemini|Gemini\s*(?:的)?元素[周週]期表/i.test(panel.textContent) && P.visible(panel) && viewButtons(panel).length);
    return panels.find(panel => !panels.some(other => other !== panel && panel.contains(other))) || null;
  }
  // Base UI 的退出动画可能保留带尺寸的菜单。此时再次点击入口会重新展开。
  const active = el => P.visible(el) && !el.hasAttribute('data-closed');
  function root() {
    const owned = P.owned(a._modelBtn()); if (owned && active(owned)) return owned;
    const list = [...document.querySelectorAll('[role="menu"]')].filter(active).filter(el => el.querySelector(MODEL));
    if (list.length > 1) S.presetFail(); return list[0] || null;
  }
  a._listRoot = root;
  a._periodicTable = table;
  a._listPicker = () => !!(a._modelBtn()?.closest('[data-test-id="bard-mode-menu-button"]') || root() || table());
  function levelTrigger() {
    const list = [...(root()?.querySelectorAll(ITEM) || [])].filter(P.visible)
      .filter(el => /^(Thinking level|思考等级|思考程度|思考)$/i.test(label(el)));
    if (list.length > 1) S.presetFail(); return list[0] || null;
  }
  // 用户可能已手动进入等级页。此时入口消失，不能把 Low 等单选项当作旧版模型。
  function levelPage(home) {
    return home && !home.querySelector(MODEL) && [...home.querySelectorAll('[role="menuitemradio"]')]
      .some(el => el.closest('[role="menu"]') === home && P.visible(el) && /^(Low|Medium|High|低|中|高)$/i.test(label(el)));
  }
  function models() {
    const home = root(); if (!home || levelPage(home)) return [];
    const modern = [...home.querySelectorAll(MODEL)], trigger = levelTrigger();
    return (modern.length ? modern : [...home.querySelectorAll(ITEM)].filter(el =>
      !trigger?.contains(el) && !/^(Thinking level|Extended thinking|Extended|思考等级|思考程度|扩展思考|擴展思考)$/i.test(label(el))))
      .filter(P.visible).filter(P.enabled).map(el => ({ el, label: label(el), selected: a._selected(el) }));
  }
  function levelItems(trigger, home) {
    return a._levelNodes(trigger, home).filter(P.visible).filter(P.enabled)
      .map(el => ({ el, label: label(el), selected: a._selected(el) }));
  }
  const roots = () => [table(), root(), P.owned(levelTrigger())].filter(Boolean);
  function close(deadline = Date.now() + 1000) {
    return P.close(roots, deadline, async d => {
      if (roots().length && Date.now() < d) await S.sleep(Math.min(200, Math.max(0, d - Date.now())));
      const btn = a._modelBtn();
      if (roots().length && btn?.getAttribute('aria-expanded') !== 'false') btn?.click();
    });
  }
  a._closeList = close;
  a._openList = async function (deadline, url) {
    P.check(deadline, url);
    if (levelPage(root())) await close(deadline);
    const surface = () => table() || root();
    if (!surface()) P.click(a._modelBtn(), deadline, url, true);
    await P.wait(surface, deadline, url);
    const panel = table();
    if (panel) {
      const buttons = viewButtons(panel);
      if (buttons.length !== 1) S.presetFail();
      P.click(buttons[0], deadline, url);
      await P.wait(() => !table() && root(), deadline, url);
    }
  };
  async function open(deadline, url) {
    await a._openList(deadline, url);
    return P.wait(() => models().length ? models() : null, deadline, url);
  }
  async function levels(deadline, url) {
    await open(deadline, url); const trigger = levelTrigger(); if (!trigger) return [];
    const home = trigger.closest('[role="menu"]');
    const read = () => levelItems(trigger, home);
    if (!read().length) P.click(trigger, deadline, url, true);
    return P.wait(() => { const list = read(); return list.length ? list : null; }, deadline, url);
  }
  a.currentPreset = function () {
    try {
      if (table() || !root()) return null;
      const trigger = levelTrigger();
      return { model: P.selected(models()), effort: trigger ? P.selected(levelItems(trigger, root())) : null };
    } catch (_) { return null; }
  };
  a.readPreset = async function (deadline) {
    const url = S.presetContext();
    try {
      const model = P.selected(await open(deadline, url)), list = await levels(deadline, url);
      return { model, effort: list.length ? P.selected(list) : null };
    } finally { await close(deadline); }
  };
  async function chooseModel(model, deadline, url) {
    const item = P.unique(await open(deadline, url), model);
    if (!item.selected) { P.click(item.el, deadline, url); await close(deadline); }
    if (P.selected(await open(deadline, url)) !== item.label) S.presetFail();
    return item.label;
  }
  a.presetOptions = async function (model, deadline) {
    const url = S.presetContext();
    return S.withPresetRestored(this, deadline, async (current, workDeadline) => {
      try {
        const names = P.labels(await open(workDeadline, url));
        const selected = model ?? current.model;
        if (!names.includes(selected)) S.presetFail();
        await chooseModel(selected, workDeadline, url);
        return { models: names, model: selected, efforts: P.labels(await levels(workDeadline, url), true), current, primary: 'model', secondary: 'effort' };
      } finally { await close(workDeadline); }
    });
  };
  a.applyPreset = async function (preset, deadline) {
    const url = S.presetContext();
    try {
      P.check(deadline, url); if (!S.presetValid(preset)) S.presetFail();
      // Task 模式无 Thinking level：写前即拒，不改动当前模型选择。
      if (a._taskMode() && preset.effort !== null) S.presetFail();
      const model = await chooseModel(preset.model, deadline, url), list = await levels(deadline, url);
      if (preset.effort === null) { if (list.length) S.presetFail(); }
      else {
        const item = P.unique(list, preset.effort);
        if (!item.selected) {
          P.act(deadline, url, () => { item.el.focus(); item.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
          if (P.visible(item.el)) P.click(item.el, deadline, url);
        }
      }
      await close(deadline);
      const actual = await this.readPreset(deadline); P.check(deadline, url);
      if (!S.presetSame(actual, preset)) S.presetFail();
      return actual;
    } finally { await close(deadline); }
  };
})();

// ChatGPT 预设驱动：支持原位滑块读标（避免 15+ 次菜单开关超时），失效非 Pro 预设严禁踏入 6 Pro 末格。
(function () {
  'use strict';
  const S = window.__AMS, a = S?.adapters?.['chatgpt.com'], P = S?.presetDom, slider = S?.presetSlider; if (!a || !P || !slider) return;
  function root() {
    const owned = a._controlledMenu(); if (owned) return owned;
    const button = a._anchor(); if (!P.visible(button) || button.getAttribute('aria-expanded') !== 'true' || button.getAttribute('aria-controls')) return null;
    const list = [...document.querySelectorAll('[data-testid="composer-intelligence-picker-content"]')].filter(P.visible);
    if (list.length > 1) S.presetFail(); return list[0] || null;
  }
  function modelTitle(el) {
    const node = el.querySelector('[data-menu-row-content] span.truncate');
    return P.text(node) || P.firstText(el);
  }
  function items() {
    return [...(root()?.querySelectorAll('[role="menuitemradio"]') || [])].filter(P.visible).filter(P.enabled)
      .map(el => ({ el, label: modelTitle(el), selected: el.getAttribute('aria-checked') === 'true' }));
  }
  const close = deadline => P.close(() => [root()].filter(Boolean), deadline);
  async function open(deadline, url) {
    P.check(deadline, url);
    while (!root()) {
      const anchor = a._anchor();
      if (P.visible(anchor) && P.enabled(anchor)) { P.click(anchor, deadline, url, true); break; }
      await S.sleep(60, deadline); P.check(deadline, url);
    }
    return P.wait(root, deadline, url);
  }
  async function models(deadline, url) {
    const home = await open(deadline, url); if (items().length) return items();
    const entries = [...home.querySelectorAll('[role="menuitem"]')].filter(P.visible).filter(P.enabled)
      .filter(el => el.getAttribute('data-model-picker-view-toggle') === 'true' ||
        /^(Select model|选择模型|選擇模型)$/i.test(el.getAttribute('aria-label') || ''));
    if (entries.length !== 1) S.presetFail(); P.click(entries[0], deadline, url);
    return P.wait(() => items().length ? items() : null, deadline, url);
  }
  async function power(deadline, url) {
    await open(deadline, url); return P.wait(() => { const p = a._power(); return root()?.contains(p) ? p : null; }, deadline, url);
  }
  async function chooseModel(model, deadline, url) {
    const target = P.unique(await models(deadline, url), model);
    P.click(target.el, deadline, url); await close(deadline);
    const fresh = await models(deadline, url);
    if (P.selected(fresh) !== model) S.presetFail();
    if (!a._power()) P.click(P.unique(fresh, model).el, deadline, url);
    await power(deadline, url);
  }
  async function readTickLabel(index, deadline, url, mode) {
    if (mode.inPlace) {
      const synced = await S.waitFor(() => {
        P.check(deadline, url);
        return slider.inPlaceLabel(a, root(), index);
      }, 280, 40, deadline);
      if (synced) return synced;
      mode.inPlace = false;
    }
    await close(deadline);
    return slider.closedLabel(a);
  }
  a.currentPreset = () => null;
  a.readPreset = async function (deadline) {
    const url = S.presetContext();
    try {
      const model = P.selected(await models(deadline, url)); await close(deadline);
      P.check(deadline, url); return { model, effort: slider.closedLabel(this) };
    } finally { await close(deadline); }
  };
  async function positions(deadline, url) {
    await power(deadline, url); const initial = slider.value(a), result = [];
    const mode = { inPlace: true };
    await slider.move(a, initial.min, deadline, url);
    for (let index = initial.min; index <= initial.max; index++) {
      await power(deadline, url); const current = slider.value(a);
      if (current.min !== initial.min || current.max !== initial.max) S.presetFail();
      await slider.move(a, index, deadline, url);
      result.push({ index, label: await readTickLabel(index, deadline, url, mode) });
    }
    if (mode.inPlace) await close(deadline);
    P.labels(result, true); return result;
  }
  a.presetOptions = async function (model, deadline) {
    const url = S.presetContext();
    return S.withPresetRestored(this, deadline, async (current, workDeadline) => {
      try {
        const list = await models(workDeadline, url), names = P.labels(list), selected = model ?? current.model;
        if (!names.includes(selected)) S.presetFail();
        if (selected !== current.model) await chooseModel(selected, workDeadline, url);
        else if (!a._power()) { P.click(P.unique(list, selected).el, workDeadline, url); await power(workDeadline, url); }
        return { models: names, model: selected, efforts: P.labels(await positions(workDeadline, url), true), current, primary: 'model', secondary: 'effort' };
      } finally { await close(workDeadline); }
    });
  };
  async function restoreSlider(original, deadline, url) {
    if (!original || Date.now() >= deadline) return;
    try {
      await chooseModel(original.model, deadline, url);
      await power(deadline, url);
      await slider.move(a, original.index, deadline, url);
      await close(deadline);
    } catch (_) {}
  }
  // B1：非 Pro 自定义预设在五格滑块上严禁踏入末格（6 Pro / maxPower）；未命中时在预算内回滚起始态。
  a.applyPreset = async function (preset, deadline) {
    const url = S.presetContext();
    let original = null;
    try {
      P.check(deadline, url); if (!S.presetValid(preset) || preset.effort === null) S.presetFail();
      const closedBefore = !root() && P.visible(a._anchor()) ? S.chatGptDefault.closedLabel(this) : null;
      const currentModels = await models(deadline, url);
      const originalModel = P.selected(currentModels);
      const targetModel = P.unique(currentModels, preset.model);
      if (originalModel === targetModel.label && closedBefore === preset.effort) {
        await close(deadline); return { ...preset };
      }
      if (!a._power()) P.click(P.unique(currentModels, originalModel).el, deadline, url);
      await power(deadline, url);
      const initial = slider.value(a);
      original = { model: originalModel, index: initial.now };
      if (originalModel !== targetModel.label) {
        await chooseModel(preset.model, deadline, url);
        await power(deadline, url);
      }
      const range = slider.value(a), mode = { inPlace: true };
      const allowPro = /\bpro\b|专业|專業/i.test(preset.effort);
      const fiveStep = range.max - range.min === 4;
      const hasMaxPowerGate = Boolean(root()?.querySelector('[data-max-power-selection]')) ||
        a._anchor()?.hasAttribute?.('data-selected-reasoning-effort');
      const stopBeforePro = fiveStep && !allowPro && hasMaxPowerGate;
      const maxSearch = stopBeforePro ? range.max - 1 : range.max;
      await slider.move(a, range.min, deadline, url);
      let matched = null;
      for (let index = range.min; index <= maxSearch; index++) {
        await power(deadline, url);
        const cur = slider.value(a);
        if (cur.min !== range.min || cur.max !== range.max) S.presetFail();
        await slider.move(a, index, deadline, url);
        const label = await readTickLabel(index, deadline, url, mode);
        if (label === preset.effort) { matched = index; break; }
      }
      if (matched === null) {
        await restoreSlider(original, deadline, url);
        S.presetFail();
      }
      if (mode.inPlace) await close(deadline);
      const actual = await this.readPreset(deadline); P.check(deadline, url);
      if (!S.presetSame(actual, preset)) S.presetFail(); return actual;
    } finally { await close(deadline); }
  };
})();

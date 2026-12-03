// 滑块位次驱动与安全读标：仅在活动面板同步提供非通用完整标签时启用原位读标，否则退回闭合按钮复读。
(function () {
  'use strict';
  const S = window.__AMS, P = S?.presetDom; if (!P) return;
  const GENERIC_TOGGLE = /^(?:select model|选择模型|選擇模型)$/i;

  function value(adapter) {
    const v = adapter._level();
    if (!v || ![v.min, v.max, v.now].every(Number.isInteger) || v.min < 0 || v.max - v.min >= 12) S.presetFail();
    return v;
  }

  async function move(adapter, target, deadline, url) {
    let v = value(adapter);
    if (target < v.min || target > v.max) S.presetFail();
    for (let i = 0; i < 12 && v.now !== target; i++) {
      const old = v.now, power = adapter._power(), key = old < target ? 'ArrowRight' : 'ArrowLeft';
      P.act(deadline, url, () => { power.focus(); power.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true })); });
      v = await P.wait(() => { const next = value(adapter); return next.now !== old ? next : null; }, deadline, url, 650);
      if (v.now !== old + (key === 'ArrowRight' ? 1 : -1)) S.presetFail();
    }
    if (v.now !== target) S.presetFail();
  }

  // 原位读标硬门禁（B2）：仅当 view toggle 给出非通用模型/档名（如 "6.2 Instant"），且 Power 的
  // aria-describedby 同步报告 "<label>, <now+1> of <total>." 时才采用，防 6 格 Default 或描述滞后误读。
  function inPlaceLabel(adapter, root, expected) {
    if (!root) return null;
    const toggle = root.querySelector('[data-model-picker-view-toggle="true"]');
    const toggleText = P.text(toggle);
    if (!toggle || !P.visible(toggle) || !toggleText || GENERIC_TOGGLE.test(toggleText)) return null;
    const power = adapter._power();
    if (!power || !root.contains(power)) return null;
    const v = value(adapter);
    if (expected !== undefined && v.now !== expected) return null;
    const desc = adapter._describe ? adapter._describe(power) : '';
    const m = /^(.+?)[,，]\s*(\d+)\s*(?:of|\/|共)\s*(\d+)\.?\s*$/i.exec(desc.trim());
    if (!m) return null;
    const label = m[1].trim(), step = Number(m[2]), total = Number(m[3]);
    if (step !== v.now - v.min + 1 || total !== v.max - v.min + 1) return null;
    return S.presetName(label, 24) ? label : null;
  }

  function closedLabel(adapter) {
    const label = S.chatGptDefault.closedLabel(adapter);
    if (!P.visible(adapter._anchor()) || !S.presetName(label, 24)) S.presetFail();
    return label;
  }

  S.presetSlider = { value, move, inPlaceLabel, closedLabel };
})();

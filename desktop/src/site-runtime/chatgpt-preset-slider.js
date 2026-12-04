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

  // 原位读标硬门禁（B2）：仅非 6 格 Default 菜单、view toggle 给出非通用档名且 Power 的
  // aria-describedby 同步报告当前步位（兼容英文 "X, 4 of 5. Use..." 与中文 "X，第 4 项，共 5 项。..."）时采用。
  function inPlaceLabel(adapter, root, expected) {
    if (!root || S.chatGptDefault?.hasPresets?.(adapter)) return null;
    const toggle = root.querySelector('[data-model-picker-view-toggle="true"]');
    const toggleText = P.text(toggle);
    if (!toggle || !P.visible(toggle) || !toggleText || GENERIC_TOGGLE.test(toggleText)) return null;
    const power = adapter._power();
    if (!power || !root.contains(power)) return null;
    const v = value(adapter);
    if (expected !== undefined && v.now !== expected) return null;
    const desc = adapter._describe ? adapter._describe(power) : '';
    const m = /^(.+?)[,，]\s*(?:第\s*)?(\d+)\s*(?:of|\/|(?:项|項|格)?\s*[,，]?\s*共)\s*(\d+)(?:\s*[项項格])?(?:\s*[.。]\s*.*)?$/i.exec(desc.trim());
    if (!m) return null;
    const label = m[1].trim(), step = Number(m[2]), total = Number(m[3]);
    if (step !== v.now - v.min + 1 || total !== v.max - v.min + 1) return null;
    if (toggleText !== label && !toggleText.endsWith(' ' + label)) return null;
    return S.presetName(label, 24) ? label : null;
  }

  function closedLabel(adapter) {
    const label = S.chatGptDefault.closedLabel(adapter);
    if (!P.visible(adapter._anchor()) || !S.presetName(label, 24)) S.presetFail();
    return label;
  }

  S.presetSlider = { value, move, inPlaceLabel, closedLabel };
})();

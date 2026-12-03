// Native Chromium visual & interaction check for the empty-desk lightweight site picker.
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { nativeTheme } = require('electron');

module.exports = async ({ win, output, run, wait, paint, shot }) => {
  const checkLayout = async (label) => {
    const metrics = await run(`(() => {
      const card = document.querySelector('.site-setup-card');
      const desk = document.querySelector('.site-setup-desk');
      const options = [...document.querySelectorAll('.site-setup-option')];
      const buttons = [...document.querySelectorAll('.site-setup-footer button, .site-setup-presets button')];
      const cr = card.getBoundingClientRect(), dr = desk.getBoundingClientRect();
      const lum = rgb => rgb.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; })
        .reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
      const parse = c => c.match(/[\\d.]+/g).slice(0, 3).map(Number);
      const contrast = (el) => {
        const s = getComputedStyle(el);
        const a = lum(parse(s.color)), b = lum(parse(s.backgroundColor));
        return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      };
      return {
        cardOverflow: card.scrollWidth > card.clientWidth + 2,
        deskHorizontalOverflow: desk.scrollWidth > desk.clientWidth + 2,
        cardWithinViewport: cr.left >= dr.left - 1 && cr.right <= dr.right + 1,
        optionCount: options.length,
        optionOverflow: options.some(e => e.scrollWidth > e.clientWidth + 2),
        buttonOverflow: buttons.some(e => e.scrollWidth > e.clientWidth + 2),
        primaryContrast: contrast(document.querySelector('.site-setup-primary')),
        secondaryContrast: contrast(document.querySelector('.site-setup-secondary'))
      };
    })()`);
    assert.equal(metrics.optionCount, 9, `${label}: expected 9 site options`);
    assert.equal(metrics.cardOverflow, false, `${label}: card overflow`);
    assert.equal(metrics.deskHorizontalOverflow, false, `${label}: desk horizontal overflow`);
    assert.equal(metrics.cardWithinViewport, true, `${label}: card clipped horizontally`);
    assert.equal(metrics.optionOverflow, false, `${label}: option text overflow`);
    assert.equal(metrics.buttonOverflow, false, `${label}: button overflow`);
    assert.ok(metrics.primaryContrast >= 4.5, `${label}: primary contrast ${metrics.primaryContrast.toFixed(2)}`);
    assert.ok(metrics.secondaryContrast >= 4.5, `${label}: secondary contrast ${metrics.secondaryContrast.toFixed(2)}`);
  };

  try {
    win.setContentSize(1280, 820);
    for (const [name, theme, skin, locale] of [
      ['site-picker-light', 'light', '', 'zh-CN'],
      ['site-picker-dark', 'dark', '', 'zh-CN'],
      ['site-picker-flat-light', 'light', 'minimal', 'zh-CN'],
      ['site-picker-flat-dark', 'dark', 'minimal', 'zh-CN'],
      ['site-picker-en-light', 'light', '', 'en'],
      ['site-picker-zhTW-light', 'light', '', 'zh-TW']
    ]) {
      nativeTheme.themeSource = theme;
      const query = { surface: 'shell', emptyDesk: '1', firstRun: '1', locale, ...(skin ? { skin } : {}) };
      await win.loadFile(join(output, 'index.html'), { query });
      await wait('!!document.querySelector(".site-setup-card")');
      await run('document.querySelector("[data-site-key=chatgpt]").click()');
      await run('document.querySelector("[data-site-key=deepseek]").click()');
      await run('document.querySelector("[data-site-key=kimi]").click()');
      await wait('!document.querySelector("[data-setup-open-selected]").disabled');
      await paint();
      await checkLayout(name);
      if (['site-picker-light', 'site-picker-dark', 'site-picker-flat-light'].includes(name)) {
        await shot(name);
      }
    }

    // Min window (960x680) + 150% and 200% zoom checks.
    nativeTheme.themeSource = 'light';
    win.setContentSize(960, 680);
    await win.loadFile(join(output, 'index.html'), { query: { surface: 'shell', emptyDesk: '1', firstRun: '1', locale: 'zh-CN' } });
    await wait('!!document.querySelector(".site-setup-card")');
    await run('document.querySelector("[data-setup-preset=intl]").click()');
    await wait('!document.querySelector("[data-setup-open-selected]").disabled');
    for (const zoom of [1, 1.5, 2]) {
      win.webContents.setZoomFactor(zoom);
      await paint();
      await checkLayout(`site-picker-960x680-${Math.round(zoom * 100)}`);
    }
    await shot('site-picker-960x680-zoom200');
    win.webContents.setZoomFactor(1);

    // Interactive completion: clicking Open selected mounts the selected sites and dismisses the picker.
    await run('document.querySelector("[data-setup-open-selected]").click()');
    await wait('!document.querySelector(".site-setup-card") && document.querySelector(".app-shell").dataset.opened === "claude,chatgpt,gemini"');
    console.log('Initial site picker UI passed: light/dark, flat skin, tri-locale, 960x680 150%/200% zoom, contrast and open flow.');
  } finally {
    win.webContents.setZoomFactor(1);
    nativeTheme.themeSource = 'system';
  }
};

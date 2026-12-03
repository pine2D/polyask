// Native Chromium visual & interaction check for workspace batch-close of non-participating site pages.
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { nativeTheme } = require('electron');

module.exports = async ({ win, output, run, wait, paint, shot }) => {
  try {
    win.setContentSize(1280, 820);
    for (const [name, theme, skin, locale, extraQuery] of [
      ['batch-close-light', 'light', '', 'zh-CN', { batchProtected: '1' }],
      ['batch-close-dark', 'dark', '', 'zh-CN', { batchProtected: '1' }],
      ['batch-close-flat-light', 'light', 'minimal', 'zh-CN', { batchProtected: '1' }],
      ['batch-close-en', 'light', '', 'en', {}],
      ['batch-close-zhTW', 'light', '', 'zh-TW', {}]
    ]) {
      nativeTheme.themeSource = theme;
      await win.loadFile(join(output, 'index.html'), {
        query: { surface: 'shell', locale, ...(skin ? { skin } : {}), ...extraQuery }
      });
      await wait('document.querySelectorAll(".site-choice").length === 9');
      assert.equal(await run('document.querySelector("[data-close-unused-sites]") === null'), true, `${name}: trigger hidden when all opened sites participate`);

      // Switch participation to Global (3) so 6 domestic pages become non-participating.
      await run('document.querySelectorAll(".scope-preset")[2].click()');
      await wait('document.querySelector("[data-close-unused-sites]") !== null');
      await paint();
      if (name === 'batch-close-light') await shot('batch-close-drawer-light');

      // Open batch-close modal and verify layout, protection badges, and Drive notice.
      await run('document.querySelector("[data-close-unused-sites]").click()');
      await wait('document.querySelector(".site-page-batch-modal") !== null && document.querySelector("[data-batch-close-confirm]") !== null');
      await paint();
      const metrics = await run(`(() => {
        const modal = document.querySelector('.site-page-batch-modal');
        const list = document.querySelector('.site-page-batch-list');
        const confirm = document.querySelector('[data-batch-close-confirm]');
        const mr = modal.getBoundingClientRect();
        return {
          modalOverflow: modal.scrollWidth > modal.clientWidth + 2,
          withinViewport: mr.top >= 0 && mr.bottom <= innerHeight + 1 && mr.left >= 0 && mr.right <= innerWidth + 1,
          listItems: list.querySelectorAll('.site-choice').length,
          syncNote: !!document.querySelector('.site-page-batch-sync-note'),
          confirmDisabled: confirm.disabled
        };
      })()`);
      assert.equal(metrics.modalOverflow, false, `${name}: modal horizontal overflow`);
      assert.equal(metrics.withinViewport, true, `${name}: modal clipped offscreen`);
      assert.equal(metrics.listItems, 6, `${name}: expected 6 skipped sites in list`);
      assert.equal(metrics.syncNote, true, `${name}: Drive sync notice must be shown when connected`);
      assert.equal(metrics.confirmDisabled, false, `${name}: confirm must be enabled`);
      if (['batch-close-light', 'batch-close-dark', 'batch-close-flat-light'].includes(name)) {
        await shot(name);
      }

      // Uncheck one site (kimi) before confirming and verify it stays open while others close.
      await run('document.querySelector(".site-page-batch-list [data-site-key=kimi] label").click()');
      await paint();
      await run('document.querySelector("[data-batch-close-confirm]").click()');
      await wait('document.querySelector(".site-page-batch-modal") === null');
      const openedAfter = await run('document.querySelector(".app-shell").dataset.opened');
      assert.ok(openedAfter.includes('kimi'), `${name}: unchecked kimi must stay open`);
      assert.ok(!openedAfter.includes('qianwen'), `${name}: checked qianwen must be closed`);
    }

    // Min window (960x680) + 200% zoom check.
    nativeTheme.themeSource = 'light';
    win.setContentSize(960, 680);
    await win.loadFile(join(output, 'index.html'), { query: { surface: 'shell', locale: 'zh-CN', batchProtected: '1' } });
    await wait('document.querySelectorAll(".site-choice").length === 9');
    await run('document.querySelectorAll(".scope-preset")[2].click()');
    await wait('document.querySelector("[data-close-unused-sites]") !== null');
    await run('document.querySelector("[data-close-unused-sites]").click()');
    await wait('document.querySelector("[data-batch-close-confirm]") !== null');
    for (const zoom of [1, 1.5, 2]) {
      win.webContents.setZoomFactor(zoom);
      await paint();
      const zoomMetrics = await run(`(() => {
        const modal = document.querySelector('.site-page-batch-modal');
        const mr = modal.getBoundingClientRect();
        return { overflow: modal.scrollWidth > modal.clientWidth + 2, within: mr.bottom <= innerHeight + 2 && mr.right <= innerWidth + 2 };
      })()`);
      assert.equal(zoomMetrics.overflow, false, `batch-close 960x680 ${zoom * 100}% overflow`);
      assert.equal(zoomMetrics.within, true, `batch-close 960x680 ${zoom * 100}% clipped`);
    }
    await shot('batch-close-960x680-zoom200');
    win.webContents.setZoomFactor(1);
    console.log('Batch site page close UI passed: light/dark, flat skin, tri-locale, protected rows, Drive notice, 960x680 150%/200% zoom.');
  } finally {
    win.webContents.setZoomFactor(1);
    nativeTheme.themeSource = 'system';
  }
};

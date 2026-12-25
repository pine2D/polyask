const assert = require('node:assert/strict');
const { join } = require('node:path');
const { writeFileSync } = require('node:fs');
const { nativeTheme } = require('electron');

// 当前生产设置组件；所有写入仅更新夹具状态，不连接真实服务。
module.exports = async ({ win, output, run, wait, paint, shot }) => {
  const reports = [];
  const key = async keyCode => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode });
    // Chromium 原生 summary 的 Enter 激活需要完整字符事件，与真实回车一致。
    if (keyCode === 'Enter') win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode });
    await paint();
  };
  const click = async selector => {
    const point = await run(`(() => { const e=document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({block:'center'});
      const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
    const zoom = win.webContents.getZoomFactor();
    for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type,
      x: Math.round(point.x * zoom), y: Math.round(point.y * zoom), button: 'left', clickCount: 1 });
    await paint();
  };
  const category = async value => {
    await run(`document.querySelector('[data-settings-section=${value}]').click()`);
    await wait(`document.querySelector('[data-settings-category]:not([hidden])')?.dataset.settingsCategory === '${value}'`);
    await paint();
  };
  for (const locale of ['zh-CN', 'zh-TW', 'en']) for (const theme of ['light', 'dark']) for (const zoom of [1, 2]) {
    nativeTheme.themeSource = theme;
    win.setContentSize(1440, 1000);
    await win.loadFile(join(output, 'index.html'), { query: { surface: 'settings', locale, platform: 'win32', backupError: '1' } });
    // loadFile may reset zoom for the next query; verify the rendered viewport, not just configuration.
    win.webContents.setZoomFactor(zoom);
    await wait('!!document.querySelector(".settings-layout")');
    await paint();
    const viewport = await run('({width:innerWidth,height:innerHeight,dpr:devicePixelRatio})');
    assert.equal(Math.abs(viewport.width * zoom - 1440) <= 2, true, 'the requested zoom is actually applied');
    const frame = { locale, theme, zoom, viewport };
    win.focus(); win.webContents.focus();
    for (const [group, next, original] of [['settings-density', 'comfortable', 'compact'], ['settings-site-scale', '1', '0.9']]) {
      await run(`document.querySelector('input[name=${group}]:checked').focus()`);
      for (const [arrow, value] of [['Right', next], ['Left', original]]) {
        await key(arrow);
        await wait(`document.querySelector('input[name=${group}]:checked')?.value === '${value}' && !document.querySelector('input[name=${group}]:checked').disabled`);
        assert.equal(await run(`document.activeElement === document.querySelector('input[name=${group}]:checked')`), true, 'radio save retains consecutive arrow navigation');
      }
    }
    if (zoom === 2) {
      await run('document.querySelector(".settings-category-select").focus()');
      for (const value of ['models', 'interaction', 'sync']) {
        await key('Down');
        assert.equal(await run('document.querySelector(".settings-category-select").value'), value);
        assert.equal(await run('document.activeElement.matches(".settings-category-select")'), true, 'closed select accepts consecutive arrows');
      }
      await key('Tab');
      assert.equal(await run('!!document.activeElement.closest("[data-settings-category=sync]")'), true, 'Tab enters the newly selected category');
    }
    await category('interaction');
    const type = await run(`(() => { const size = s => parseFloat(getComputedStyle(document.querySelector(s)).fontSize);
      return {page:size('#settings-category-interaction'),section:size('#settings-confirmations-title'),
        item:size('.settings-confirmations .preference-title'),meta:size('[aria-labelledby=completion-notifications-title] small'),
        testGap:document.querySelector('.settings-notification-test').getBoundingClientRect().top-document.querySelector('[aria-labelledby=completion-notifications-title]>.preference-card').getBoundingClientRect().bottom}; })()`);
    assert.equal(type.page > type.section && type.section > type.item, true, `heading hierarchy ${JSON.stringify({ ...frame, type })}`);
    assert.equal(type.meta >= 12, true, 'auxiliary text must not inherit the UA small size');
    assert.equal(type.testGap >= 16, true, 'notification testing is a separate group');
    if (locale === 'zh-CN' && zoom === 1) await shot(`settings-polish-interaction-${theme}`);

    await category('sync');
    const sync = await run(`(() => { const card=document.querySelector('.sync-overview'),toggle=card.querySelector('.preference-switch');
      const r=card.getBoundingClientRect(),s=getComputedStyle(card);
      return {switchGap:r.right-parseFloat(s.paddingRight)-parseFloat(s.borderRightWidth)-toggle.getBoundingClientRect().right,
        headings:document.querySelectorAll('[data-settings-category=sync] h1').length,
        folded:!document.querySelector('.settings-preference-details').open,
        scopesVisible:[...document.querySelectorAll('[data-settings-category=sync] [data-preference-scope]')].every(e=>e.getClientRects().length>0),
        rulesVisible:document.querySelector('#settings-follow-hint').getClientRects().length>0}; })()`);
    assert.equal(Math.abs(sync.switchGap) <= 1, true, `image switch right edge ${JSON.stringify({ ...frame, sync })}`);
    assert.equal(sync.headings, 1); assert.equal(sync.folded, true);
    assert.equal(sync.scopesVisible && sync.rulesVisible, true, 'shared consequences remain visible before opting in');
    if (locale === 'zh-CN') await shot(`settings-polish-sync-${theme}-${zoom}`);
    await run('document.querySelector(".settings-preference-details>summary").focus()');
    win.focus(); win.webContents.focus(); await key('Enter');
    assert.equal(await run('document.querySelector(".settings-preference-details").open'), true, 'Enter expands source details');
    assert.equal(await run('[...document.querySelectorAll("[data-preference-source]")].every(e=>e.getClientRects().length>0)'), true);
    await key('Enter');
    assert.equal(await run('document.querySelector(".settings-preference-details").open'), false);
    await click('.settings-inline-action');
    assert.equal(await run('document.activeElement.id'), 'settings-layout-title');
    assert.equal(await run('document.querySelector("[data-settings-category]:not([hidden])").dataset.settingsCategory'), 'appearance');
    await key('Tab');
    assert.equal(await run('document.activeElement.name'), 'settings-layout-mode', 'the next Tab enters the relocated editor');
    await click('input[name=settings-layout-mode][value=focus]');
    await wait('document.querySelector("input[name=settings-layout-mode][value=focus]").checked');
    await category('sync');
    assert.equal(await run('document.querySelector("[data-preference-group=layout] [data-preference-current]").textContent === document.querySelector("input[name=settings-layout-mode][value=focus]+span").textContent'), true, 'sync summary reflects the accepted layout');
    await click('.settings-inline-action');
    assert.equal(await run('document.querySelector("input[name=settings-layout-mode][value=focus]").checked'), true);
    if (locale === 'zh-CN' && zoom === 1) await shot(`settings-polish-appearance-${theme}`);
    const geometry = await run(`(() => { const p=document.querySelector('[data-settings-category]:not([hidden])');
      return {viewport:innerWidth,body:document.documentElement.scrollWidth,
        fits:[...p.querySelectorAll('button,input,select,p,h2,fieldset')].filter(e=>e.getClientRects().length)
          .every(e=>e.getBoundingClientRect().left>=0&&e.getBoundingClientRect().right<=innerWidth+1&&e.scrollWidth<=e.clientWidth+2)}; })()`);
    assert.equal(geometry.body <= geometry.viewport && geometry.fits, true, `relocated layout fits ${JSON.stringify({ ...frame, geometry })}`);
    await category('backup');
    for (const [index, pattern] of [[0, 'export|导出|匯出'], [1, 'restore|恢复|還原']]) {
      await click(`[aria-labelledby=backup-card-title]>.settings-actions>button:nth-child(${index + 1})`);
      const feedback = await run('document.querySelector(".archive-status").textContent');
      assert.match(feedback, new RegExp(pattern, 'i'), 'failure guidance follows the requested operation');
      assert.equal(await run('document.activeElement.matches("[aria-labelledby=backup-card-title] button")'), true, 'failed action remains available for retry');
      assert.equal(await run('document.querySelector(".archive-status").scrollWidth <= document.querySelector(".archive-status").clientWidth + 2'), true);
      if (index === 0 && zoom === 2) await shot(`settings-export-error-${locale}-${theme}`);
    }
    reports.push({ ...frame, type, sync, geometry });
  }
  win.webContents.setZoomFactor(1);
  const manual = '[aria-labelledby=backup-card-title]>.settings-actions>button';
  const snapshot = '.auto-backup-item:last-child .auto-backup-actions button';
  for (const cancelPicker of [false, true]) {
    await win.loadFile(join(output, 'index.html'), { query: { surface: 'settings', section: 'backup',
      autoBackups: '1', deferBackup: '1', ...(cancelPicker ? { cancelPicker: '1' } : {}) } });
    await wait('document.querySelectorAll(".auto-backup-item").length === 2');
    const restore = manual + ':last-child';
    for (const selector of cancelPicker ? [restore, manual + ':first-child', snapshot + ':last-child'] : [restore, snapshot + ':first-child']) {
      await run(`document.querySelector('${selector}').focus()`); await key('Space');
      await wait(`document.querySelector('${selector}').disabled && document.activeElement === document.body`);
      if (cancelPicker) {
        // A modal file picker takes focus. Both cancellation and a completed export return to the caller.
        await run('window.dispatchEvent(new Event("blur")); window.dispatchEvent(new Event("focus"))');
      }
      await run('document.dispatchEvent(new Event("fixture:finish-operation"))');
      if (!cancelPicker) {
        await wait('document.activeElement.matches(".backup-header button")');
        await key('Escape');
      }
      await wait(`!document.querySelector('.backup-workspace') && document.activeElement.matches('${selector}:enabled')`);
      assert.equal(await run('document.body.dataset.settingsClosed'), undefined, 'only the review closes');
    }
  }
  writeFileSync(join(output, 'settings-polish-report.json'), JSON.stringify(reports, null, 2));
  console.log('Settings polish passed: 12 actual locale/theme/zoom cases with hierarchy, continuous radio/select keys, navigation and backup error recovery.');
};

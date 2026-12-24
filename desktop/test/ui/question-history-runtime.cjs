const { app, BrowserWindow, session, nativeTheme } = require('electron');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const accessibility = require('../../scripts/ui-accessibility.cjs');
const output = process.argv[2];
app.setPath('userData', join(output, 'profile'));
app.whenReady().then(async () => {
  nativeTheme.themeSource = 'light';
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_details, callback) => callback({ cancel: true }));
  const win = new BrowserWindow({ width: 1400, height: 900, show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  for (const locale of ['en', 'zh-CN', 'zh-TW']) {
    await win.loadFile(join(output, 'index.html'), { query: { locale, scenario: 'list-semantics' } });
    await win.webContents.executeJavaScript('(async()=>{while(!window.historyListReady) await new Promise(resolve=>setTimeout(resolve,20))})()');
    const headings = (await accessibility(win)).filter(node => node.role === 'heading');
    assert.equal(headings[0]?.level, 1);
    assert.equal(headings.length > 1 && headings.slice(1).every(node => node.level === 2), true);
    const style = await win.webContents.executeJavaScript(`(()=>{
      const rows = [...document.querySelectorAll('.question-day')];
      return rows.map(day => {
        const s = getComputedStyle(day), r = day.getBoundingClientRect();
        const title = day.nextElementSibling.querySelector('.question-title').getBoundingClientRect();
        return {size:s.fontSize,weight:s.fontWeight,margin:s.margin,padding:s.padding,border:s.borderBottomWidth,
          aligned:Math.abs(r.left+parseFloat(s.paddingLeft)-title.left)<1,
          fits:day.scrollWidth<=day.clientWidth && r.height>0 && r.bottom<=title.top};
      });
    })()`);
    assert.equal(style.length, headings.length - 1);
    for (const row of style) assert.deepEqual(row, { size:'11px', weight:'700', margin:'0px', padding:'3px 10px',
      border:'1px', aligned:true, fits:true });
    await win.webContents.executeJavaScript('window.historyListDone=true; window.historyResult');
    console.log(JSON.stringify({ scenario: 'list-semantics', locale, headings, style, ok: true }));
  }
  win.show(); win.focus(); win.webContents.focus();
  for (const locale of ['en', 'zh-CN', 'zh-TW']) {
    for (const width of [700, 1400]) {
      win.setSize(width, 900);
      await win.loadFile(join(output, 'index.html'), { query: { locale, scenario: 'observation' } });
      await win.webContents.executeJavaScript('(async()=>{while(!window.observationReady) await new Promise(resolve=>setTimeout(resolve,20))})()');
      await win.webContents.executeJavaScript('(async()=>{while(getComputedStyle(document.querySelector(".question-history")).opacity!=="1") await new Promise(resolve=>requestAnimationFrame(resolve)); await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));})()');
      const fits = await win.webContents.executeJavaScript('(()=>{const n=document.querySelector(".question-observation");return n.scrollWidth<=n.clientWidth})()');
      assert.equal(fits, true);
      writeFileSync(join(output, `observation-${locale}-${width}.png`), (await win.webContents.capturePage()).toPNG());
      await win.webContents.executeJavaScript('window.observationDone=true; window.historyResult');
      console.log(JSON.stringify({ scenario: 'observation', locale, width, ok: true }));
    }
  }
  win.setSize(1400, 900);
  let failed = false;
  for (const scenario of ['source-links', 'ime-composing', 'ime-229', 'back', 'escape', 'menu-tab', 'menu-shift-tab', 'close', 'switch', 'delete', 'pages', 'slow-list', 'slow-detail']) {
    await win.loadFile(join(output, 'index.html'), { query: { scenario } });
    if (scenario === 'source-links') {
      await win.webContents.executeJavaScript('(async()=>{while(!window.historyNativeReady) await new Promise(resolve=>setTimeout(resolve,20))})()');
      const before = await win.webContents.executeJavaScript('({opacity:getComputedStyle(document.querySelector(".question-history")).opacity,visible:document.querySelector(".markdown-preview a").checkVisibility({checkOpacity:true}),focused:document.hasFocus()})');
      win.show(); win.focus(); win.webContents.focus();
      await win.webContents.executeJavaScript('(async()=>{while(getComputedStyle(document.querySelector(".question-history")).opacity!=="1") await new Promise(resolve=>requestAnimationFrame(resolve)); document.querySelector(".question-answer-actions > button:last-child").focus();})()');
      console.log(JSON.stringify({ scenario: 'source-links-ready', before, painted: true }));
      let error = '';
      for (const [shift, selector, description] of [
        [false, '.markdown-preview a[href="https://example.com/first"]', 'toolbar Tab reaches the first source'],
        [false, '.markdown-preview a[href="https://example.com/second"]', 'next Tab reaches the second source'],
        [false, '.question-header .question-back', 'last source Tab wraps to the header'],
        [true, '.markdown-preview a[href="https://example.com/second"]', 'header Shift+Tab reaches the last source'],
        [true, '.markdown-preview a[href="https://example.com/first"]', 'source Shift+Tab follows native reverse order'],
        [true, '.question-answer-actions > button:last-child', 'first source Shift+Tab returns to the answer toolbar']
      ]) {
        const modifiers = shift ? ['shift'] : [];
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab', modifiers });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab', modifiers });
        await win.webContents.executeJavaScript('new Promise(resolve => setTimeout(resolve, 40))');
        const ok = await win.webContents.executeJavaScript(`document.activeElement === document.querySelector(${JSON.stringify(selector)})`);
        if (!ok) {
          const active = await win.webContents.executeJavaScript('({ tag: document.activeElement?.tagName, label: document.activeElement?.getAttribute("aria-label"), text: document.activeElement?.textContent?.slice(0,80) })');
          error = `${description}: ${JSON.stringify(active)}`; break;
        }
      }
      await win.webContents.executeJavaScript(`window.historyNativeError = ${JSON.stringify(error)}; window.historyNativeDone = true`);
    }
    if (scenario.startsWith('menu-')) {
      await win.webContents.executeJavaScript('(async()=>{while(!window.historyTabReady) await new Promise(resolve=>setTimeout(resolve,20))})()');
      const modifiers = scenario === 'menu-shift-tab' ? ['shift'] : [];
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab', modifiers });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab', modifiers });
    }
    const result = await win.webContents.executeJavaScript('window.historyResult');
    console.log(JSON.stringify({ scenario, ...result }));
    if (!result.ok) failed = true;
  }
  app.exit(failed ? 1 : 0);
}).catch(error => { console.error(error); app.exit(1); });

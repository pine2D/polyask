const { app, BrowserWindow, nativeTheme } = require('electron');
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const readingLayout = require('./library-reading-layout.cjs');
const { ICON_BUTTON_PROBE_SOURCE, findIconButtonIssues } = require('./lib/icon-button-geometry.cjs');
const output = process.argv[2];
app.setPath('userData', join(output, 'profile'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1600, height: 1000, show: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  win.setMenuBarVisibility(false);
  const errors = [];
  win.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
  const run = source => win.webContents.executeJavaScript(source);
  const wait = async source => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) { if (await run(source)) return; await pause(30); }
    throw new Error(`UI wait timed out: ${source}`);
  };
  const click = async (selector, container = 'all') => {
    const center = await run(`(async () => {
      const element = document.querySelector(${JSON.stringify(selector)});
      element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant', container: ${JSON.stringify(container)} });
      // Native input uses the compositor's scroll position, including horizontal source navigation.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const box = element.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    })()`);
    const scale = win.webContents.getZoomFactor();
    const box = { x: Math.round(center.x * scale), y: Math.round(center.y * scale) };
    win.webContents.sendInputEvent({ type: 'mouseDown', ...box, button: 'left', clickCount: 1 });
    win.webContents.sendInputEvent({ type: 'mouseUp', ...box, button: 'left', clickCount: 1 });
    await pause(60);
  };
  const key = async keyCode => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode }); if (keyCode === 'Return') win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); await pause(60); };
  const fill = async (selector, value) => {
    await run(`(() => { const e=document.querySelector(${JSON.stringify(selector)}); e.focus(); Object.getOwnPropertyDescriptor(e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)}); e.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await pause(60);
  };
  const shot = async name => {
    // DOM geometry can be ready before Chromium has submitted its first frame.
    // Wait for fonts and paint opportunities, then reject a single-colour capture.
    for (let attempt = 0; attempt < 5; attempt++) {
      await run('document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))');
      const image = await win.webContents.capturePage();
      const pixels = image.toBitmap();
      const background = pixels.length >= 4 ? pixels.readUInt32LE(0) & 0xffffff : 0;
      let painted = false;
      for (let offset = 0; offset + 4 <= pixels.length; offset += 64) {
        if ((pixels.readUInt32LE(offset) & 0xffffff) !== background) { painted = true; break; }
      }
      if (painted) { writeFileSync(join(output, `${name}.png`), image.toPNG()); return; }
    }
    throw new Error(`Screenshot stayed blank after five rendered frames: ${name}`);
  };
  const geometry = async () => run(`(() => {
    const selectors=['.folder-toolbar','.folder-content-list','.folder-detail','.archive-detail','.decision-editor'];
    return selectors.flatMap(selector=>[...document.querySelectorAll(selector)].filter(e=>e.getClientRects().length).map(e=>({selector,width:e.clientWidth,scroll:e.scrollWidth,right:e.getBoundingClientRect().right,viewport:innerWidth})));
  })()`);
  const reports = [];
  const tableAccessibility = await require('./library-table-accessibility-visual.cjs')({ win, nativeTheme, output, run, wait, click, shot });
  const critiqueFixes = await require('./library-critique-fixes-visual.cjs')({ win, nativeTheme, output, run, wait, click, key, shot });
  const readingContext = await require('./library-reading-context-visual.cjs')({ win, nativeTheme, output, run, wait, click, key, shot });
  const comparisonViewport = await require('./library-comparison-viewport-visual.cjs')({ win, nativeTheme, output, run, wait, click, key, shot });
  const sourceLocation = await require('./library-source-location-visual.cjs')({ win, nativeTheme, output, run, wait, click, key, shot });
  const contentLayout = await require('./library-content-visual.cjs')({ win, nativeTheme, output, run, wait, click, shot });
  const copyStates = await require('./library-copy-visual.cjs')({ win, nativeTheme, output, run, wait, click, fill, shot });
  const colors = await require('./library-color-visual.cjs')({ win, nativeTheme, output, run, wait, click, shot });
  const skins = await run('window.libraryTest.themes');
  for (const locale of (process.env.POLYASK_UI_QUICK ? [] : ['zh-CN', 'zh-TW', 'en'])) {
    for (const theme of ['light', 'dark']) {
      nativeTheme.themeSource = theme;
      for (const skin of skins) {
        for (const width of [960, 1280, 1600]) {
          win.setContentSize(width, 900);
          await win.loadFile(join(output, 'index.html'), { query: { locale, skin } });
          await wait('!!document.querySelector(".archive-detail h1")');
          await pause(100);
          assert.equal(await run('document.documentElement.dataset.uiTheme'), skin);
          const boxes = await geometry();
          for (const box of boxes) {
            assert.ok(box.scroll <= box.width + 2, `${locale}/${skin}/${theme}/${width} overflow ${JSON.stringify(box)}`);
            assert.ok(box.right <= box.viewport + 2, `${locale}/${skin}/${theme}/${width} offscreen ${JSON.stringify(box)}`);
          }
          const nav = await run(`(() => { const e=document.querySelector('.archive-answer-nav'), detail=document.querySelector('.archive-detail').getBoundingClientRect(), r=e.getBoundingClientRect();
            return { overflowX:getComputedStyle(e).overflowX, right:r.right, detailRight:detail.right, links:[...e.querySelectorAll('a')].map(a=>a.textContent), rowSources:document.querySelectorAll('.library-item-sources').length }; })()`);
          assert.ok(nav.overflowX === 'auto' && nav.right <= nav.detailRight + 2 && nav.links.length === 9 && nav.links[0].includes('Claude') && nav.links[8].includes('Zhipu') && nav.rowSources === 0,
            `${locale}/${skin}/${theme}/${width} source navigation stays contained with nine sources and clean list rows: ${JSON.stringify(nav)}`);
          const controls = await run(`(() => [...document.querySelectorAll('.library-selection-controls button, .library-pagination button, .library-list-summary button')]
            .filter(e => e.getClientRects().length).map(e => { const s=getComputedStyle(e); return { border:s.borderTopStyle, radius:parseFloat(s.borderRadius), height:e.getBoundingClientRect().height }; }))()`);
          for (const control of controls) {
            assert.equal(control.border, 'solid', `${locale}/${skin}/${theme} list controls must use the themed border`);
            assert.ok(control.radius >= 2 && control.radius <= 3 && control.height >= 22, `${locale}/${skin}/${theme} list controls must keep their target size and shape: ${JSON.stringify(control)}`);
          }
          const reading = await readingLayout.reading(run);
          assert.deepEqual(findIconButtonIssues(await run(ICON_BUTTON_PROBE_SOURCE), `library/${locale}/${skin}/${theme}/${width}`), []);
          const themeDetails = locale === 'zh-CN' && width === 1600 ? await readingLayout.themeDetails(run, skin) : undefined;
          reports.push({ locale, theme, skin, width, boxes, reading, themeDetails });
          const suffix = skin === 'platinum' ? '' : '-' + skin;
          if (locale === 'zh-CN' && (width === 960 || width === 1600)) await shot(`reading-${theme}-${width}${suffix}`);
          if (locale === 'en' && (width === 960 || width === 1600)) {
            await run('document.querySelector(".archive-answer .markdown-preview h5").scrollIntoView({block:"center"})');
            await shot(`typeset-${theme}-${width}${suffix}`);
          }
        }
      }
    }
  }
  nativeTheme.themeSource = 'light';
  win.setContentSize(1600, 1000);
  await win.loadFile(join(output, 'index.html'));
  await wait('!!document.querySelector(".archive-detail h1")');
  // Candidate confirmation must never become a folder write in Chromium.
  for (const mode of ['new', 'rename']) {
    for (const composition of [{ isComposing: true }, { keyCode: 229 }]) {
      await win.loadFile(join(output, 'index.html'));
      await wait('!!document.querySelector(".archive-detail h1")');
      if (mode === 'rename') {
        await click('.folder-sidebar nav button:nth-child(3)');
        await wait('!!document.querySelector(".folder-manage")');
        await click('.folder-manage button:first-child');
      } else await click('.folder-sidebar > button');
      await wait('!!document.querySelector(".folder-modal input")');
      await fill('.folder-modal input', '输入法候选名称');
      await run(`document.querySelector('.folder-modal input').dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify({ key: 'Enter', bubbles: true, cancelable: true, ...composition })}))`);
      assert.equal(await run('window.libraryTest.folderWrites'), 0);
      assert.equal(await run('!!document.querySelector(".folder-modal")'), true);
      assert.equal(await run('document.querySelector(".folder-modal input").value'), '输入法候选名称');
      await key('Return');
      await wait('window.libraryTest.folderWrites === 1 && !document.querySelector(".folder-modal")');
    }
  }
  await win.loadFile(join(output, 'index.html'));
  await wait('!!document.querySelector(".archive-detail h1")');
  // Source jumps and native Tab share measured avoidance, including wrapped navigation at zoom.
  const anchorLayouts = await readingLayout.anchors({ win, nativeTheme, output, run, wait, click, key, shot });
  // Tag/status/sort live in the collapsed filter panel; selection tools appear only in multi-select mode.
  assert.equal(await run('document.querySelector(".library-filter-panel").hidden && document.querySelector(".library-selection").hidden'), true);
  await click('.library-filter-toggle'); await click('[data-action=library-multi-select]');
  await wait('!document.querySelector(".library-filter-panel").hidden && !document.querySelector(".library-selection").hidden');
  win.setContentSize(960, 900); await pause(100); await shot('library-filters'); win.setContentSize(1600, 1000); await pause(100);
  // Open a searchable select, keyboard navigation, Escape and focus restoration.
  await click('.library-select');
  await wait('!!document.querySelector(".library-popover input")');
  await fill('.library-popover input', '长');
  await key('Up');
  await wait('document.querySelectorAll("[role=option][data-active=true]").length === 1');
  await shot('tag-menu');
  await key('Escape');
  assert.equal(await run('!!document.querySelector(".library-popover")'), false);
  assert.equal(await run('document.activeElement.classList.contains("library-select")'), true);
  assert.equal(await run('document.body.dataset.closed'), undefined);
  await click('.library-select'); await key('Tab');
  assert.equal(await run('!!document.querySelector(".library-popover")'), false);
  assert.equal(await run('document.activeElement.tagName === "BODY"'), false);
  // Actions stay in an accessible menu; deletion requires an explicit confirmation.
  await click('.archive-actions .library-menu-trigger');
  await key('End');
  await key('Return');
  await wait('!!document.querySelector("[role=dialog]")');
  assert.equal(await run('document.activeElement.textContent'), '取消');
  await key('Escape');
  assert.equal(await run('!!document.querySelector("[role=dialog]")'), false);
  // Metadata navigation guard and failure preserve unsaved input.
  await click('.library-organize');
  await fill('[name=archive-note]', '未保存的备注');
  await click('.library-close');
  await wait('!!document.querySelector("[role=dialog]")');
  await key('Escape');
  assert.equal(await run('document.querySelector("[name=archive-note]").value'), '未保存的备注');
  await run('window.libraryTest.failSave=true');
  await click('.library-metadata-actions button[type=submit]');
  await wait('document.querySelector(".archive-status").textContent.length > 0');
  assert.equal(await run('document.querySelector("[name=archive-note]").value'), '未保存的备注');
  await run('window.libraryTest.failSave=false');
  await click('.library-metadata-actions button[type=submit]');
  await wait('window.libraryTest.writes === 1');
  await click('.archive-organization-close');
  // Link opens through the shell facade; shell location stays on the fixture.
  await click('.archive-answers .markdown-preview a');
  assert.equal(await run('window.libraryTest.links.length'), 1);
  assert.ok(await run('location.protocol === "file:"'));
  // Comparison uses two columns only when its own container has room.
  await click('.library-view-switch button:nth-child(2)');
  await wait('!!document.querySelector(".archive-compare-grid")');
  const comparisonLayout = await readingLayout.comparison(run);
  await shot('comparison-wide');
  win.setContentSize(960, 900); await pause(100);
  assert.equal(await run('getComputedStyle(document.querySelector(".archive-compare-grid")).gridTemplateColumns.split(" ").length'), 1);
  await shot('comparison-narrow');
  // A fresh entry on a narrow detail pane expands automatically; resizing alone does not.
  await click('.library-view-switch button:first-child');
  await click('.library-view-switch button:nth-child(2)'); await pause(100);
  assert.equal(await run('document.querySelector(".folder-workspace").dataset.focused'), 'true');
  assert.equal(await run('getComputedStyle(document.querySelector(".archive-compare-grid")).gridTemplateColumns.split(" ").length'), 2);
  await shot('comparison-narrow-expanded');
  const comparisonHeader = await run(`(() => { const header=document.querySelector('.archive-compare > header'), title=header.querySelector('h2').getBoundingClientRect(), action=header.querySelector('button').getBoundingClientRect();
    return {titleTop:title.top,actionTop:action.top,titleRight:title.right,actionLeft:action.left,height:header.getBoundingClientRect().height}; })()`);
  assert.ok(Math.abs(comparisonHeader.titleTop-comparisonHeader.actionTop) <= 1 && comparisonHeader.titleRight <= comparisonHeader.actionLeft && comparisonHeader.height <= 64, 'comparison return aligns with its heading and leaves room for reading');
  // Isolate the detail container breakpoint independently of the app's minimum window width.
  await run('document.querySelector(".folder-detail").style.inlineSize = "460px"');
  await shot('comparison-container-460');
  const compactHeader = await run(`(() => { const header=document.querySelector('.archive-compare > header'), description=header.querySelector('p').getBoundingClientRect(), action=header.querySelector('button').getBoundingClientRect();
    return {descriptionBottom:description.bottom,actionTop:action.top,width:header.clientWidth,scroll:header.scrollWidth,description:header.querySelector('p').textContent}; })()`);
  assert.ok(compactHeader.actionTop >= compactHeader.descriptionBottom && compactHeader.scroll <= compactHeader.width + 1 && compactHeader.description.length > 0, 'small comparison containers stack the return action and retain the full explanation');
  await run('document.querySelector(".folder-detail").style.inlineSize = ""');
  await click('.comparison-focus');
  assert.equal(await run('document.querySelector(".folder-workspace").dataset.focused'), 'false');
  // Decision editing shares the selector and protects the draft on navigation.
  await click('.library-segments button:nth-child(3)');
  await wait('document.querySelectorAll(".archive-list [data-action=library-open-item]").length === 1');
  await click('.archive-list [data-action=library-open-item]');
  await wait('!!document.querySelector(".decision-editor")');
  assert.deepEqual(findIconButtonIssues(await run(ICON_BUTTON_PROBE_SOURCE), 'library/decision-reading'), []);
  await shot('decision-reading');
  await click('.library-decision-actions > button:nth-of-type(2)');
  await wait('!!document.querySelector("[name=decision-title]")');
  assert.equal(await run('document.activeElement.name'), 'decision-title');
  await fill('[name=decision-conclusion]', '保留草稿，明确保存。');
  await click('.decision-meta .library-select'); await key('Down'); await key('Return');
  await shot('decision-editing');
  await click('.library-close');
  await wait('!!document.querySelector("[role=dialog]")');
  await key('Escape');
  assert.equal(await run('document.querySelector("[name=decision-conclusion]").value'), '保留草稿，明确保存。');
  await click('.library-decision-actions .library-primary');
  await wait('!document.querySelector("[name=decision-title]")');
  assert.ok(await run('document.activeElement.matches("[data-decision-edit]")'), 'immediate save returns to Edit');
  // Folder dialog keeps the selection when its search hides checked rows.
  await click('.library-decision-actions > button:nth-of-type(1)');
  await wait('!!document.querySelector(".folder-checkboxes input")');
  await click('.folder-checkboxes input');
  await fill('[name=folder-membership-search]', 'no-match');
  assert.ok((await run('document.querySelector(".library-selection-count").textContent')).includes('1'));
  await key('Escape');
  // OS zoom: toolbar and panes remain contained with a 1.5 scale factor.
  win.webContents.setZoomFactor(1.5); await pause(100);
  for (const box of await geometry()) assert.ok(box.scroll <= box.width + 2, `zoom overflow ${JSON.stringify(box)}`);
  assert.ok(await run('document.querySelector(".archive-detail-pane").getBoundingClientRect().width >= document.querySelector(".folder-detail").getBoundingClientRect().width - 2'), 'embedded decision must use the entire detail width at zoom');
  await shot('zoom-150');
  win.webContents.setZoomFactor(1);
  // Zoom changes reach the renderer asynchronously. Do not use coordinates from
  // the old scaled layout for the next native mouse click.
  await wait(`window.innerWidth === ${win.getContentSize()[0]}`);
  await run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  // Empty and failed searches retain a usable search field and recover on retry.
  await click('.library-segments button:first-child');
  await wait('document.querySelector(".library-segments button:first-child").getAttribute("aria-pressed") === "true"');
  await fill('[name=library-search]', 'no-matching-record');
  await wait('document.querySelectorAll(".archive-list [data-action=library-open-item]").length === 0 && !!document.querySelector(".archive-list .library-empty") && !document.querySelector(".archive-list[aria-busy=true]")');
  assert.equal(await run('document.activeElement.name'), 'library-search');
  await run('window.libraryTest.failLoad=true');
  await fill('[name=library-search]', 'failure');
  await wait('!!document.querySelector(".library-empty button")');
  await run('window.libraryTest.failLoad=false');
  await fill('[name=library-search]', '');
  await wait('document.querySelectorAll(".archive-list [data-action=library-open-item]").length === 9');
  await click('.archive-list [data-action=library-open-item]:has(.library-item-title[title^="如何改善"])');
  await wait('!!document.querySelector(".archive-detail")');
  // Removing the active result while focused restores browsing, instead of trapping an empty pane.
  await click('.library-focus');
  await click('.archive-actions .library-menu-trigger');
  await click('[role=menuitem]:last-child');
  await wait('!!document.querySelector("[role=dialog]")');
  await click('.confirm-actions .primary');
  await wait('document.querySelectorAll(".archive-list [data-action=library-open-item]").length === 8');
  assert.equal(await run('document.querySelector(".library").dataset.focused'), 'false');
  const hardening = await require('./library-hardening-visual.cjs')({ win, nativeTheme, output, run, wait, click, fill, key, shot });
  const searchFeedback = await require('./library-search-visual.cjs')({ win, nativeTheme, output, run, wait, shot });
  assert.deepEqual(errors, []);
  writeFileSync(join(output, 'report.json'), JSON.stringify({ matrix: reports, searchFeedback, tableAccessibility, critiqueFixes, readingContext, comparisonViewport, sourceLocation, contentLayout, copyStates, colors, anchorLayouts, comparisonLayout, hardening, interactions: 'passed', consoleErrors: errors }, null, 2));
  console.log(`Library UI passed: ${reports.length} layout variants, four folder IME cases and keyboard/editing flows.`);
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });

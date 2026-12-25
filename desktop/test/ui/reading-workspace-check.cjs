exports.checkReadingWorkspace = async ({ open, run, click, key, wait, shot, check, flows, win }) => {
  for (const surface of ['history', 'library']) {
    await open(surface, 'zh-CN', 'light', 960, 680, 1.5);
    await run(`window.sources = [...document.querySelector('.reading-source-list').children];
      window.chosen = () => sources.findIndex(n => n.matches('[aria-current=location],[aria-pressed=true]'));
      window.startSource = chosen(); sources[0].focus()`);
    check(await run('sources.length === 9 && startSource >= 0'), surface + ': nine sites and a current answer');
    for (let i = 1; i < 9; i++) {
      await key('Tab');
      check(await run(`(() => { const n=sources[${i}], r=n.getBoundingClientRect(), p=n.parentElement.getBoundingClientRect();
        return document.activeElement===n && chosen()===startSource && r.left>=p.left-1 && r.right<=p.right+1;
      })()`), surface + ': Tab fully reveals site ' + (i + 1) + ' without changing the answer');
    }
  }
  const devtools = win.webContents.debugger;
  devtools.attach('1.3');
  try {
    await devtools.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
    for (const surface of ['history', 'library']) {
      await open(surface, 'en', 'light', 1440, 840);
      await run('document.querySelector(".reading-source-list > :is([aria-current=location],[aria-pressed=true])").focus()');
      await key('Tab'); await key('Tab', ['shift']);
      check(await run(`(() => { const el=document.activeElement, s=getComputedStyle(el);
        return matchMedia('(forced-colors: active)').matches && el.matches('.reading-source-list > :is([aria-current=location],[aria-pressed=true]):focus-visible')
          && s.outlineStyle === 'solid' && parseFloat(s.outlineWidth) >= 2 && s.outlineColor !== s.backgroundColor;
      })()`), surface + ': selected source has a visible high contrast focus ring');
      if (surface === 'library') {
        await run('document.querySelector(".folder-sidebar [aria-current=page]").focus()');
        win.setContentSize(1150, 840);
        await wait('document.activeElement.matches(".folder-back-navigation")');
        win.setContentSize(1440, 840);
        await wait('document.activeElement.matches(".folder-sidebar [aria-current=page]")');
      } else {
        for (const origin of ['.question-focus', '.question-main']) {
          await run(`document.querySelector('${origin}').focus()`);
          win.setContentSize(900, 840);
          await wait('document.activeElement.matches(".question-back")');
          win.setContentSize(1440, 840);
          await wait('!!document.querySelector(".question-focus")');
        }
      }
    }
  } finally { devtools.detach(); }
  await open('history', 'zh-CN', 'light', 1280, 800);
  const content = await run(`(() => { const p=document.querySelector('.markdown-preview > p').getBoundingClientRect(), table=document.querySelector('.markdown-table').getBoundingClientRect(), code=document.querySelector('.markdown-code').getBoundingClientRect();
    return {paragraph:p.width,table:table.width,code:code.width,highlight:!!document.querySelector('.code-keyword'),copyIcon:!!document.querySelector('.markdown-code-actions button svg'),actions:document.querySelectorAll('.markdown-code-actions button').length}; })()`);
  check(Math.abs(content.paragraph-content.table)<=1 && Math.abs(content.paragraph-content.code)<=1, 'reading: prose, tables and code share the same column width');
  check(content.highlight && content.copyIcon && content.actions===1, 'reading: code highlights by default and uses one copy icon');
  const present = await run('!!document.querySelector(".question-browser") && document.querySelectorAll(".question-main").length > 1');
  check(present, 'history: reading keeps the real record list mounted');
  if (!present) return;
  await click('[data-question-id="q0"] .question-menu summary');
  check(await run('document.querySelector("[data-question-id=q0] .question-menu").open && document.querySelector("[data-question-id=q0] .question-restore").getAttribute("aria-disabled") === "true"'), 'history: restore stays reachable in the row menu and explains missing conversation links');
  await click('[data-question-id="q0"] .question-menu summary');
  await run('window.lastMenu=document.querySelector(".question-list li:last-child .question-menu"); lastMenu.querySelector("summary").focus()');
  await key('Space');
  check(await run(`lastMenu.open && lastMenu.querySelector('div').getBoundingClientRect().bottom<=lastMenu.closest('.question-scroll').getBoundingClientRect().bottom+1`), 'history: last menu clears the scroll edge');
  await run('lastMenu.querySelector("button:last-child").focus()'); await key('Space');
  await wait('!!document.querySelector(".confirm-dialog")'); await key('Escape');
  check(await run('!lastMenu.open && document.activeElement===lastMenu.querySelector("summary")'), 'history: cancel returns to the closed row menu');
  const geometry = await run(`(() => { const list=document.querySelector('.question-browser').getBoundingClientRect(), reader=document.querySelector('.question-reader').getBoundingClientRect();
    return {width:list.width, right:list.right, readerLeft:reader.left, current:document.querySelector('.question-main[aria-current=true]')?.closest('[data-question-id]').dataset.questionId}; })()`);
  check(geometry.width >= 240 && geometry.width <= 320 && geometry.readerLeft >= geometry.right - 1 && geometry.current === 'q0', 'history: selected record and reader form a usable split view');
  check(await run('!!document.querySelector(".question-reader-intro .question-prompt-actions") && !document.querySelector(".question-answer .question-prompt-actions")'), 'history: question actions belong to the record header');
  await run('document.querySelector(".question-reader").scrollTop=420');
  const original = await run('document.querySelector(".question-reader").scrollTop');
  await click('[data-question-id="q1"] .question-main'); await wait('document.querySelector(".question-main[aria-current=true]")?.closest("[data-question-id]").dataset.questionId === "q1"');
  await click('[data-question-id="q0"] .question-main'); await wait('document.querySelector(".question-main[aria-current=true]")?.closest("[data-question-id]").dataset.questionId === "q0"');
  await wait('!!document.querySelector(".question-reader .markdown-preview")');
  const restored = await run('document.querySelector(".question-reader").scrollTop');
  flows.push({ recordReturn: { original, restored } });
  check(Math.abs(restored - original) <= 2, 'history: returning to a record restores its source position');
  await run('window.review.holdRead="q1"');
  await click('[data-question-id="q1"] .question-main');
  await wait('!!window.review.releaseRead && !!document.querySelector(".question-detail-state [data-state=loading]")');
  await click('[data-question-id="q0"] .question-main');
  await wait('!!document.querySelector(".question-reader .markdown-preview")');
  await run('window.review.holdRead=""; window.review.releaseRead()');
  await wait('document.querySelector(".question-main[aria-current=true]")?.closest("[data-question-id]").dataset.questionId === "q0"');
  check(await run('document.querySelector(".question-reader .question-prompt").textContent.includes("如何为团队")'), 'history: a late read cannot replace the current record');
  await click('.question-focus');
  check(await run('document.querySelector(".question-browser").hidden && !!document.querySelector(".question-reader")'), 'history: focus hides only the list');
  await click('.question-focus');
  check(await run('!document.querySelector(".question-browser").hidden && document.querySelector(".question-main[aria-current=true]") !== null'), 'history: leaving focus restores the selected record list');
  await run('document.querySelector(".question-reader").scrollTop=0'); await shot('workspace-history');
  await open('history', 'en', 'dark', 800, 720);
  check(await run('document.querySelector(".question-browser").hidden'), 'history: narrow reading does not squeeze the body beside a list');
  await click('.question-back');
  check(await run('!document.querySelector(".question-browser").hidden && !document.querySelector(".question-reader")'), 'history: narrow back returns to the real list');
  await open('library', 'zh-CN', 'light', 1280, 800);
  const segment = await run(`(() => {
    const group = document.querySelector('.library-segments');
    return {height: group.getBoundingClientRect().height, buttons: [...group.querySelectorAll('button')].map(button => ({
      height: button.getBoundingClientRect().height, overflow: button.scrollWidth - button.clientWidth
    }))};
  })()`);
  check(segment.height <= 32 && segment.buttons.length === 3 &&
    segment.buttons.every(b => b.height >= 28 && b.height === segment.height && b.overflow <= 1),
    'library: kind tabs stay compact with usable pointer targets');
  flows.push({readingPolish:{content,segment}});
  const library = await run(`(() => { const sidebar=document.querySelector('.folder-sidebar').getBoundingClientRect(), list=document.querySelector('.folder-content-list').getBoundingClientRect(), detail=document.querySelector('.folder-detail').getBoundingClientRect();
    return {sidebar:sidebar.width,list:list.width,detail:detail.width,folderButton:document.querySelector('.folder-back-navigation').getBoundingClientRect().width}; })()`);
  check(library.sidebar === 0 && library.list >= 240 && library.detail >= 900 && library.folderButton > 0, 'library: normal reading reserves space for the list and body, with folders still reachable');
  check(await run('document.querySelector(".library-row-check").getBoundingClientRect().width === 0'), 'library: reading starts without selection controls crowding the list');
  await click('.library-multi-toggle');
  check(await run('document.querySelector(".library-row-check").getBoundingClientRect().width >= 24'), 'library: multi-select exposes the existing checkboxes');
  await click('.library-multi-toggle');
  const rows = await run(`(() => { const list=document.querySelector('.archive-list'), box=list.getBoundingClientRect(), items=[...list.querySelectorAll('.library-content-row')];
    return {viewport:box.height,heights:items.map(item=>item.getBoundingClientRect().height),visible:items.filter(item=>{const r=item.getBoundingClientRect();return r.top>=box.top && r.bottom<=box.bottom+1}).length,sources:!!list.querySelector('.library-item-sources'),pagination:!!document.querySelector('.library-pagination')}; })()`);
  flows.push({listDensity:rows});
  check(rows.visible >= 8 && rows.heights.every(height => height <= 82) && !rows.sources && !rows.pagination, 'library: eight records fit without redundant sources or single-page navigation');
  await shot('workspace-library'); flows.push({ workspace: true, geometry, library });
  for (const group of ['.library-segments', '.library-view-switch']) {
    await run(`document.querySelector('${group} button[aria-pressed=true]').focus()`);
    for (const selected of [false, true]) {
      await key('Tab', selected ? ['shift'] : []);
      check(await run(`(() => {
        const button = document.activeElement, s = getComputedStyle(button);
        const expected = document.createElement('span');
        expected.style.color = '${selected ? 'currentColor' : 'var(--accent)'}';
        button.append(expected);
        const color = getComputedStyle(expected).color;
        expected.remove();
        return button.matches('${group} button:nth-child(${selected ? 1 : 2}):focus-visible') &&
          button.ariaPressed === '${selected}' && s.outlineColor === color && color !== s.backgroundColor &&
          s.outlineStyle === 'solid' && parseFloat(s.outlineWidth) > 0 && parseFloat(s.outlineOffset) <= -parseFloat(s.outlineWidth);
      })()`), group + ': visible inset keyboard focus, selected=' + selected);
    }
  }
  await open('library', 'zh-CN', 'light', 1280, 800, 1, 'decision');
  await click('.decision-editor .markdown-math-actions button');
  const source = '.decision-editor .markdown-math-actions button[aria-pressed]';
  await wait(`!!document.querySelector('${source}')`);
  await click(source);
  await wait(`document.querySelector('${source}').matches(':hover[aria-pressed=true]')`);
  check(await run(`(() => {
    const s = getComputedStyle(document.querySelector('${source}'));
    const pressed = getComputedStyle(document.querySelector('.library-segments button[aria-pressed=true]'));
    return s.paddingInlineStart === '7px' && s.backgroundColor === pressed.backgroundColor && s.color === pressed.color;
  })()`), 'decision: hovered formula keeps reading controls and a legible pressed state');
  await shot('decision-formula-hover');
};

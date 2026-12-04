'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { page, plain } = require('./lib/site-preset-harness');

// 1. ChatGPT 2026-12 五格 Latest：到期副标题、原位滑块读标、失效非 Pro 预设零踏入 6 Pro、显式 6 Pro 可选
function chatgptLatest(options = {}) {
  const f = page('chatgpt.com', '<button id="trigger" aria-haspopup="menu" data-composer-navigation-target="reasoning" data-selected-reasoning-effort="medium">6.2 Medium</button>',
    ['adapters-chatgpt', 'chatgpt-default', 'chatgpt-preset-slider', 'chatgpt-presets']);
  const trigger = f.d.getElementById('trigger');
  const modelOrder = options.models || ['Latest', '6', 'GPT-5.6'];
  const ticks = {
    Latest: ['6.2 Instant', '6.2 Medium', '6.2 High', '6.2 Extra High', '6 Pro'],
    '6': ['6 Instant', '6 Medium', '6 High', '6 Extra High', '6 Pro'],
    'GPT-5.6': ['5.6 Instant', '5.6 Medium', '5.6 High', '5.6 Extra High', '5.6 Pro'],
  };
  const efforts = ['none', 'medium', 'high', 'max', 'medium'];
  const state = { open: false, view: 'simple', model: options.model || 'Latest', index: options.index ?? 1, opens: 0, visitedIndices: [] };
  function render() {
    f.d.getElementById('picker')?.remove();
    trigger.setAttribute('aria-expanded', String(state.open));
    trigger.setAttribute('data-selected-reasoning-effort', efforts[state.index]);
    const label = ticks[state.model][state.index];
    trigger.textContent = state.open ? (options.zh ? '思考强度' : 'Thinking effort') : label;
    if (!state.open) { trigger.removeAttribute('aria-controls'); return; }
    trigger.setAttribute('aria-controls', 'picker');
    const root = f.d.createElement('div'); root.id = 'picker'; root.setAttribute('role', 'menu'); root.setAttribute('aria-labelledby', 'trigger');
    const toggleLabel = state.index === 4 ? `6 ${label}` : label;
    const descText = options.zh
      ? `${label}，第 ${state.index + 1} 项，共 5 项。 使用左右方向键调整强度`
      : `${label}, ${state.index + 1} of 5. Use Left and Right arrow keys to adjust power`;
    root.innerHTML = `<div data-model-picker-view="${state.view}">
      <div data-pane="simple" data-active="${state.view === 'simple'}" aria-hidden="${state.view !== 'simple'}">
        <div role="menuitem" aria-label="${options.zh ? '选择模型' : 'Select model'}" data-model-picker-view-toggle="true" tabindex="0">${toggleLabel}</div>
        <span id="power-desc">${descText}</span>
        <div role="menuitem" aria-label="${options.zh ? '强度' : 'Power'}" data-reasoning-slider="true" aria-describedby="power-desc" data-max-power-selection="${state.index === 4}" tabindex="0">
          <div data-model-picker-power-slider=""><span role="slider" aria-valuemin="0" aria-valuemax="4" aria-valuenow="${state.index}"></span></div>
        </div>
      </div>
      <div data-pane="models" data-active="${state.view === 'models'}" aria-hidden="${state.view !== 'models'}">
        ${modelOrder.map(m => `<div role="menuitemradio" aria-checked="${m === state.model}"><div data-menu-row-content="true"><span class="truncate">${m}</span>${m === 'GPT-5.6' ? `<span>${options.zh ? '将于 12月23日 下线' : 'Leaving on December 23'}</span>` : ''}</div></div>`).join('')}
      </div></div>`;
    f.d.body.append(root);
    root.querySelector('[data-model-picker-view-toggle]').onclick = () => { state.view = 'models'; render(); };
    for (const r of root.querySelectorAll('[role="menuitemradio"]')) r.onclick = () => {
      state.model = r.querySelector('.truncate').textContent; state.view = 'simple'; state.open = false; render();
    };
    root.querySelector('[data-reasoning-slider="true"]').addEventListener('keydown', e => {
      if (e.key === 'ArrowRight') state.index = Math.min(4, state.index + 1);
      if (e.key === 'ArrowLeft') state.index = Math.max(0, state.index - 1);
      state.visitedIndices.push(state.index);
      render();
    });
  }
  trigger.onclick = () => { state.open = !state.open; if (state.open) state.opens++; render(); };
  f.d.body.addEventListener('keydown', e => { if (e.key === 'Escape') { state.open = false; state.view = 'simple'; render(); } });
  render();
  return { ...f, state, ticks };
}

test('ChatGPT 5-step Latest (EN + zh-CN, GPT-5.6 without Sol) reads in-place with trailing help text and keeps stale presets off 6 Pro', async () => {
  for (const zh of [false, true]) {
    const f = chatgptLatest({ zh }); try {
      assert.equal(f.a.state(), 'fast');
      await f.a.think(Date.now() + 10000);
      assert.equal(f.state.model, 'Latest'); assert.equal(f.state.index, 4); assert.equal(f.a.state(), 'think');
      await f.a.fast(Date.now() + 10000);
      assert.equal(f.state.index, 0); assert.equal(f.a.state(), 'fast');
      f.state.index = 1; f.state.opens = 0;
      const opt = plain(await f.command({ kind: 'options' }));
      assert.equal(opt.ok, true);
      assert.deepEqual(opt.catalog.models, ['Latest', '6', 'GPT-5.6']);
      assert.deepEqual(opt.catalog.efforts, ['6.2 Instant', '6.2 Medium', '6.2 High', '6.2 Extra High', '6 Pro']);
      assert.ok(f.state.opens <= 9, `in-place traversal should avoid 15+ menu opens, got ${f.state.opens}`);
      await f.a._openRoot(Date.now() + 3000);
      assert.equal(f.S.presetSlider.inPlaceLabel(f.a, f.a._root(), f.state.index), '6.2 Medium');
      f.S.escMenus();
      f.state.visitedIndices.length = 0;
      const stale = plain(await f.S.resolveTier('fast', Date.now() + 10000, undefined, { model: 'Latest', effort: 'retired' }, true));
      assert.equal(stale.outcome, 'unconfirmed');
      assert.equal(f.state.visitedIndices.includes(4), false, 'stale non-Pro preset must never step onto 6 Pro');
      assert.equal(f.state.index, 1); assert.equal(f.state.open, false);
      const pro = plain(await f.S.resolveTier('think', Date.now() + 10000, undefined, { model: 'Latest', effort: '6 Pro' }, true));
      assert.equal(pro.outcome, 'preferred'); assert.equal(pro.model, 'Latest · 6 Pro'); assert.equal(f.state.index, 4);
    } finally { f.close(); }
  }
});

// 2. 千问 2026-12 裸 aria-pressed「思考研究」开关
test('Qianwen 2026-12 bare aria-pressed 思考研究 toggle works for built-in and presets and rejects malformed aria-pressed', async () => {
  const f = page('www.qianwen.com', '<div class="desktop-no-drag"><div id="models" aria-haspopup="dialog" aria-controls="dlg"><span>Qwen-快速</span></div></div>',
    ['adapters-qianwen', 'qianwen-presets']);
  const layout = f.d.createElement('div'); layout.setAttribute('data-chat-input-layout', 'true'); f.d.body.append(layout);
  const toggle = f.d.createElement('button'); toggle.type = 'button'; toggle.setAttribute('aria-pressed', 'false'); toggle.setAttribute('aria-label', '思考研究'); toggle.textContent = '思考研究';
  layout.append(toggle, f.d.querySelector('textarea'));
  toggle.onclick = () => { toggle.setAttribute('aria-pressed', toggle.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); };
  const trigger = f.d.getElementById('models');
  trigger.onclick = () => {
    if (f.d.getElementById('dlg')) { f.d.getElementById('dlg').remove(); return; }
    const dlg = f.d.createElement('div'); dlg.id = 'dlg'; dlg.setAttribute('role', 'dialog');
    for (const name of ['Qwen-快速', 'Qwen3.7-Max']) {
      const card = f.d.createElement('div'); card.className = 'group cursor-pointer'; card.innerHTML = `<div class="truncate">${name}</div>`;
      card.onclick = () => { trigger.firstChild.textContent = name; dlg.remove(); }; dlg.append(card);
    }
    f.d.body.append(dlg);
  };
  f.d.body.addEventListener('keydown', e => { if (e.key === 'Escape') f.d.getElementById('dlg')?.remove(); });
  try {
    assert.equal(f.a.state(), 'fast');
    await f.a.think(Date.now() + 5000);
    assert.equal(toggle.getAttribute('aria-pressed'), 'true'); assert.equal(f.a.state(), 'think');
    await f.a.fast(Date.now() + 5000);
    assert.equal(toggle.getAttribute('aria-pressed'), 'false'); assert.equal(f.a.state(), 'fast');
    const opt = plain(await f.command({ kind: 'options' }));
    assert.equal(opt.ok, true); assert.deepEqual(opt.catalog.efforts, ['Off', 'On']); assert.equal(opt.catalog.secondary, 'toggle');
    assert.equal((await f.command({ kind: 'verify', preset: { model: 'Qwen-快速', effort: 'On' } })).ok, true);
    assert.equal(toggle.getAttribute('aria-pressed'), 'false');
    // Malformed aria-pressed fails closed
    toggle.setAttribute('aria-pressed', 'mixed');
    assert.equal(f.a.state(), null); assert.equal(f.a.currentPreset(), null);
  } finally { f.close(); }
});

// 3. 智谱 2026-12 新 DOM（button.think-mode-button + .chat-sender-think-popover 懒渲染子菜单 + 退场动画 + 外点关闭）
test('ChatGLM 2026-12 modern popover closes via outside body click, strips NEW badge, and works for built-in + presets', async () => {
  const f = page('chatglm.cn', '<button class="think-mode-button">GLM-5.3-Flash 快速</button>', ['adapters-cn2', 'chatglm-presets']);
  const state = { open: false, leaving: false, subOpen: false, model: 'GLM-5.3-Flash', effort: '快速' };
  const btn = f.d.querySelector('button.think-mode-button');
  const render = () => {
    btn.textContent = `${state.model} ${state.effort}`;
    f.d.querySelector('.chat-sender-think-popover')?.remove();
    if (!state.open && !state.leaving) return;
    const pop = f.d.createElement('div');
    pop.className = `chat-sender-think-popover${state.leaving ? ' el-fade-in-linear-leave-active' : ''}`;
    pop.setAttribute('aria-hidden', 'false');
    const menu = f.d.createElement('div'); menu.className = 'sender-think-menu'; pop.append(menu);
    for (const name of ['GLM-5.4', 'GLM-5.3', 'GLM-5.3-Flash']) {
      const row = f.d.createElement('button'); row.className = 'sender-think-menu__row sender-think-menu__row--model';
      row.innerHTML = `<div class="sender-think-menu__row-model-box">${name === 'GLM-5.4' ? '<span class="sender-think-menu__badge">NEW</span>' : ''}<strong>${name}</strong></div>${state.model === name ? '<svg class="sender-think-menu__check"></svg>' : ''}`;
      row.onclick = (e) => { e.stopPropagation(); state.model = name; state.open = false; state.leaving = true; state.subOpen = false; render(); };
      menu.append(row);
    }
    const subRow = f.d.createElement('div'); subRow.className = 'sender-think-menu__row sender-think-menu__row--has-submenu';
    subRow.innerHTML = `<div class="sender-think-menu__row-name-container"><strong>思考强度</strong><span>${state.effort}</span></div>`;
    subRow.addEventListener('mouseenter', () => { if (!state.subOpen && state.open) { state.subOpen = true; render(); } });
    if (state.subOpen) {
      const subPop = f.d.createElement('div'); subPop.className = 'sender-think-sub-popover';
      const subMenu = f.d.createElement('div'); subMenu.className = 'sender-think-sub-menu'; subPop.append(subMenu);
      for (const ef of ['快速', '深度', '极致']) {
        const opt = f.d.createElement('button'); opt.className = 'sender-think-sub-menu__row';
        opt.innerHTML = `<span><strong>${ef}</strong><em>desc</em></span>${state.effort === ef ? '<svg class="sender-think-sub-menu__check"></svg>' : ''}`;
        opt.onclick = (e) => { e.stopPropagation(); state.effort = ef; state.open = false; state.leaving = true; state.subOpen = false; render(); };
        subMenu.append(opt);
      }
      subRow.append(subPop);
    }
    menu.append(subRow); f.d.body.append(pop);
  };
  btn.onclick = (e) => { e.stopPropagation(); if (!state.open) { state.open = true; state.leaving = false; state.subOpen = false; render(); } };
  f.d.body.addEventListener('click', () => { if (state.open) { state.open = false; state.leaving = true; state.subOpen = false; render(); } });
  try {
    assert.equal(f.a.state(), 'fast');
    await f.a.think(Date.now() + 5000);
    assert.deepEqual({ open: state.open, model: state.model, effort: state.effort }, { open: false, model: 'GLM-5.3-Flash', effort: '极致' });
    assert.equal(f.a.state(), 'think');
    const opt = plain(await f.command({ kind: 'options' }));
    assert.equal(opt.ok, true);
    assert.deepEqual(opt.catalog.models, ['GLM-5.4', 'GLM-5.3', 'GLM-5.3-Flash']);
    assert.deepEqual(opt.catalog.efforts, ['快速', '深度', '极致']);
    assert.equal(state.open, false);
    assert.equal((await f.command({ kind: 'verify', preset: { model: 'GLM-5.4', effort: '深度' } })).ok, true);
    assert.deepEqual({ open: state.open, model: state.model, effort: state.effort }, { open: false, model: 'GLM-5.3-Flash', effort: '极致' });
  } finally { f.close(); }
});

// 4. Kimi 版本无关 K4 Pro + 群发态不跨模型导航离会话
test('Kimi supports future flagship K4 Pro and refuses cross-model navigation during broadcast', async () => {
  const f = page('www.kimi.com', '<div class="current-model"><span class="name">Instant</span><span class="current-effort">High</span></div>',
    ['adapters-cn2', 'kimi-presets']);
  const entry = f.d.querySelector('.current-model');
  const clicks = [];
  const state = { model: 'Instant', effort: 'High' };
  entry.onclick = () => {
    if (entry.classList.toggle('active')) {
      const root = f.d.createElement('div'); root.className = 'kimi-menu__inner';
      root.innerHTML = '<div class="model-list-options"></div>';
      for (const name of ['K4 Pro', 'K3.1 Pro', 'Instant']) {
        const it = f.d.createElement('div'); it.className = `model-item${state.model === name ? ' checked' : ''}`;
        it.innerHTML = `<span class="name">${name}</span>`;
        it.onclick = () => { clicks.push('model:' + name); state.model = name; entry.querySelector('.name').textContent = name; root.remove(); entry.classList.remove('active'); };
        root.firstChild.append(it);
      }
      f.d.body.append(root);
    } else f.d.querySelector('.kimi-menu__inner')?.remove();
  };
  try {
    // Broadcast built-in & custom preset must NOT click another model
    const b1 = plain(await f.S.resolveTier('think', Date.now() + 5000, false, undefined, true));
    assert.equal(b1.outcome, 'unconfirmed'); assert.equal(clicks.length, 0); assert.equal(state.model, 'Instant');
    const b2 = plain(await f.S.resolveTier('think', Date.now() + 5000, false, { model: 'K4 Pro', effort: 'Max' }, true));
    assert.equal(b2.outcome, 'unconfirmed'); assert.equal(clicks.some(c => c.startsWith('model:')), false); assert.equal(state.model, 'Instant');
    // Closed state recognizes K4 Pro version-agnostically
    entry.querySelector('.name').textContent = 'K4 Pro'; entry.querySelector('.current-effort').textContent = 'Max';
    assert.equal(f.a.state(), 'think');
  } finally { f.close(); }
});

// 5. 豆包闭合态可见文本 + 冲突 fail-closed；6. B6 tier.js 同档位异模型冲突判 unconfirmed
test('Doubao reads closed button visible text and rejects button-vs-menu conflict; tier.js rejects same-tier different-model conflict', async () => {
  const f = page('www.doubao.com', '<div id="wrap" data-slot="dropdown-menu-trigger" aria-haspopup="menu"><button data-testid="chat_input_action_model">快速</button></div>', ['adapters-cn']);
  try {
    assert.equal(f.a.state(), 'fast');
    f.d.querySelector('button').textContent = '专家';
    assert.equal(f.a.state(), 'think');
    // Conflict with open menu checkmark -> null
    const menu = f.d.createElement('div'); menu.setAttribute('role', 'menu'); menu.setAttribute('data-state', 'open'); menu.setAttribute('aria-labelledby', 'wrap');
    menu.innerHTML = '<div role="menuitem">快速<svg></svg></div><div role="menuitem">专家</div>';
    f.d.body.append(menu);
    assert.equal(f.a.state(), null);
    // B6: same-tier different-model conflict in tier.js
    f.a.think = async () => ({ observed: 'think', outcome: 'preferred', model: 'Model A' });
    f.a.selection = () => ({ observed: 'think', outcome: 'preferred', model: 'Model B' });
    const res = plain(await f.S.resolveTier('think', Date.now() + 5000));
    assert.equal(res.outcome, 'unconfirmed');
  } finally { f.close(); }
});

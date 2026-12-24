// Gemini 站点适配器：无版本号用途语义匹配 + 动态 Thinking level 能力发现，所有菜单动作自行收尾。
(function () {
  "use strict";
  const t = globalThis.__AMS_I18N__ ? globalThis.__AMS_I18N__.t : globalThis.t;
  const S = window.__AMS;
  if (!S) return;
  const { waitFor, openMenu, clickEl, sleep, escMenus, checkDeadline, tierAction } = S;
  const THINK_RANKS = [
    /(?:code\s*&\s*complex|most\s*complex|complex\s*work|复杂工作|复杂任务|编程与复杂|\bcarbon\b)/i,
    /\b4\s+argon\b(?!-)/i,
    /\b4\s+hydrogen\b(?!-)/i,
    /\b\d+(?:\.\d+)?\s*pro\b/i,
  ];
  const FAST_RANKS = [
    /(?:deeper\s*analysis|深度分析|\bneon\b)/i,
    /(?:code\s*&\s*analysis|\b4\s+argon\b(?!-))/i,
    /(?:everyday\s*help|all-around\s*help|日常|\b4\s+hydrogen\b(?!-))/i,
    /\b\d+(?:\.\d+)?\s*flash\b(?!\s*-?\s*lite)/i,
  ];
  const LEGACY_GEMINI_RE = /\b\d+(?:\.\d+)?\s*(?:pro|flash)\b/i;
  Object.assign(S.adapters, {
    "gemini.google.com": {
      attach: async function (files, el, deadline) {
        if (Date.now() >= deadline) return false;
        const findInput = () => [...document.querySelectorAll('input[type="file"]:not([capture]):not(:disabled)')]
          .find(node => (node.getAttribute('accept') || '').toLowerCase().split(',').some(type => type.trim() === 'image/*')) || null;
        const add = [...document.querySelectorAll("button")].find(node =>
          /upload.*tools|上传.*工具|上傳.*工具|添加文件/i.test(node.getAttribute("aria-label") || ""));
        let input = findInput();
        try {
          if (!input) {
            if (!add) return "attachment_action_required";
            if (add.getAttribute('aria-expanded') !== 'true') add.click();
            try { input = await waitFor(findInput, 1500, 120, deadline); }
            catch (error) {
              if (error?.message === 'timeout' && Date.now() >= deadline) return false;
              throw error;
            }
          }
          if (!input || Date.now() >= deadline) return false;
          return await S.setInputFiles(input, files, el, deadline);
        } finally {
          escMenus();
          if (add?.getAttribute('aria-expanded') === 'true') add.click();
        }
      },
      _MI: "button.mat-mdc-menu-item, [role=menuitem], [role=menuitemradio]",
      _items: function () { return [...document.querySelectorAll(this._MI)]
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }); },
      _find: function (re) {
        const list = this._listRoot?.();
        const items = list ? [...list.querySelectorAll(this._MI)].filter(S.presetDom.visible) : this._items();
        return items.find(el => re.test((el.querySelector?.(".label")?.textContent || el.textContent || "").trim())) || null;
      },
      _modelRows: function () {
        const rows = this._listRoot?.()?.querySelectorAll('[data-test-id^="bard-mode-option-"]');
        return rows?.length ? [...rows].filter(S.presetDom.visible) : this._items();
      },
      _rowTexts: function (el) {
        // 新版去掉了标签类名，选中行会多一个 aria-hidden 的 check_small。
        const title = el.querySelector?.(".label");
        const spans = title ? [] : [...(el.querySelectorAll?.("span") || [])].filter(node =>
          !node.closest('[aria-hidden="true"],[hidden],svg') && !node.querySelector("span") && node.textContent.trim());
        const primary = (title?.textContent || spans[0]?.textContent || el.textContent || "").trim();
        const sub = (el.querySelector?.(".sublabel")?.textContent || spans[1]?.textContent || "").trim();
        return { primary, sub, combined: [primary, sub].filter(Boolean).join(" ") };
      },
      _modelLabel: function (el) {
        const { primary, sub } = this._rowTexts(el);
        const labels = [primary, sub];
        const models = labels.filter(text => /^\d+(?:\.\d+)*\s+\S/.test(text));
        if (models.length > 1) throw new Error("Gemini: 模型标签歧义");
        return models[0] || labels[0] || (el.textContent || "").trim();
      },
      _modelBtn: function () {
        const marked = [...document.querySelectorAll('button[data-test-id="bard-mode-menu-button"],[data-test-id="bard-mode-menu-button"] button')]
          .filter(el => el.getBoundingClientRect().height > 0);
        if (marked.length) return marked.length === 1 ? marked[0] : null;
        return [...document.querySelectorAll("button")]
          .find((b) => /mode picker/i.test(b.getAttribute("aria-label") || "")) ||
          document.querySelector('button[class*="input-area-swi"]');
      },
      _taskMode: function () {
        const selected = [...document.querySelectorAll('chat-spark-toggle button[aria-pressed="true"]')]
          .filter(el => el.getBoundingClientRect().height > 0);
        if (selected.length) return selected.length === 1 && /^(task|任务|任務)$/i.test(selected[0].textContent.trim());
        return !!document.querySelector("chat-window.is-remy-mode")?.getBoundingClientRect().height;
      },
      _openModelMenu: async function (deadline) {
        checkDeadline(deadline);
        if (this._listPicker?.()) return this._openList(deadline, S.presetContext());
        const btn = this._modelBtn();
        if (!btn) throw new Error("Gemini: 模型按钮未找到");
        if (btn.getAttribute("aria-expanded") !== "true" || !this._items().length) tierAction(deadline, () => openMenu(btn));
        const opened = () => this._items().length || this._periodicTable?.();
        let ok = await waitFor(opened, 1500, 120, deadline);
        if (!ok) { tierAction(deadline, () => openMenu(btn)); ok = await waitFor(opened, 3500, 120, deadline); }
        if (!ok) throw new Error("Gemini: 模型菜单未展开");
        if (this._periodicTable?.()) await this._openList(deadline, S.presetContext());
      },
      _close: async function (deadline) {
        if (this._listPicker?.()) return this._closeList(deadline);
        escMenus();
        if (!this._items().length) return;
        if (!deadline || Date.now() < deadline) await sleep(Math.min(250, Math.max(0, (deadline || Infinity) - Date.now())));
        if (!this._items().length) return;
        clickEl(this._modelBtn()); if (!deadline || Date.now() < deadline) await sleep(Math.min(300, Math.max(0, (deadline || Infinity) - Date.now())));
      },
      _matchModelRow: function (patterns) {
        const rows = this._modelRows().filter(el => {
          const { primary, combined } = this._rowTexts(el);
          return !/^(?:auto|自动|自動)$/i.test(primary) && !/\bflash[\s-]*lite\b/i.test(combined);
        });
        for (const pattern of patterns) {
          const hits = rows.filter(el => pattern.test(this._rowTexts(el).combined));
          if (!hits.length) continue;
          const el = hits[0];
          return { el, invalid: hits.length !== 1 || !!el.disabled || el.getAttribute("aria-disabled") === "true" };
        }
        return null;
      },
      _selectModel: async function (re, deadline) {
        try {
          checkDeadline(deadline);
          await this._openModelMenu(deadline);
          const patterns = Array.isArray(re) ? re : [re];
          const match = await waitFor(() => this._matchModelRow(patterns), 3500, 120, deadline);
          if (!match) throw new Error("Gemini: 未找到模型 " + re);
          if (match.invalid) throw new Error("Gemini: 模型不可用或选项歧义");
          const item = match.el, label = this._rowTexts(item).primary;
          if (!this._selected(item)) {
            tierAction(deadline, () => clickEl(item)); await sleep(700, deadline);
          }
          return label;
        } finally { await this._close(deadline); }
      },
      _selected: function (el) { return el.classList.contains("selected") || el.getAttribute("aria-checked") === "true"; },
      _levelNodes: function (trig, home) {
        if (trig.isConnected === false) {
          // 新版用同一菜单替换列表。只信任原入口所在、仍由模型按钮控制的同一节点。
          if (!home || trig.getAttribute("aria-haspopup") !== "menu" || S.presetDom?.owned(this._modelBtn()) !== home ||
            home.querySelector('[data-test-id^="bard-mode-option-"]')) return [];
          return [...home.querySelectorAll('[role="menuitemradio"]')].filter(S.presetDom.visible)
            .filter(el => el.closest('[role="menu"]') === home);
        }
        if (S.presetDom) {
          const homes = [trig, S.presetDom.owned(trig)].filter(Boolean);
          return [...new Set(homes.flatMap(node => [...node.querySelectorAll(this._MI)]))].filter(S.presetDom.visible);
        }
        return this._items().filter(node => {
          if (node === trig) return false;
          if (trig.contains?.(node)) return true;
          const menu = node.closest?.('[role="menu"]');
          return (!!menu?.id && (trig.getAttribute("aria-controls") || "").split(/\s+/).includes(menu.id)) ||
            (!!trig.id && (menu?.getAttribute("aria-labelledby") || "").split(/\s+/).includes(trig.id));
        });
      },
      _levelLabel: function (el) {
        return S.presetDom?.firstText(el) || (el.textContent || "").trim();
      },
      _openLevel: async function (re, deadline, required, allowLegacy = false) {
        const trig = await waitFor(() => this._find(/thinking level|思考(等级|程度)?/i), 3500, 120, deadline);
        if (!trig && required) throw new Error("Gemini: 思考等级入口未找到");
        if (!trig) return null;
        const patterns = Array.isArray(re) ? re : [re];
        const home = trig.closest?.('[role="menu"]');
        const items = () => this._levelNodes(trig, home);
        const findLevel = () => {
          for (const pattern of patterns) {
            const hits = items().filter(node => pattern.test(this._levelLabel(node)));
            if (hits.length) return hits.length === 1 ? hits[0] : null;
          }
          return null;
        };
        let lvl = null;
        for (let i = 0; i < 6 && !lvl; i++) {
          if (!findLevel() && trig.isConnected !== false) tierAction(deadline, () => openMenu(trig));
          lvl = await waitFor(findLevel, 600, 120, deadline);
          const labels = items().map(el => this._levelLabel(el));
          if (!lvl && allowLegacy && labels.some(text => /^(extended|扩展)/i.test(text)) &&
            !labels.some(text => /^(low\b|medium\b|high\b|低|中|高)/i.test(text))) return null;
        }
        if (!lvl) throw new Error("Gemini: 思考等级选项未找到");
        if (lvl.disabled || lvl.getAttribute("aria-disabled") === "true") throw new Error("Gemini: 思考等级不可用");
        return lvl;
      },
      _setThinking: async function (re, on = true, deadline, expectedLabel) {
        const confirmModel = () => {
          if (!expectedLabel) return;
          const rows = this._modelRows().filter(el => this._rowTexts(el).primary === expectedLabel);
          if (rows.length !== 1 || !this._selected(rows[0])) throw new Error("Gemini: 模型未生效");
        };
        try {
          checkDeadline(deadline);
          await this._openModelMenu(deadline);
          confirmModel();
          let required = !!expectedLabel;
          const directRe = Array.isArray(re) ? re[0] : re;
          const direct = required ? null : this._items().find(el => {
            const text = (el.textContent || "").trim();
            return directRe.test(text) && /^(extended thinking\b|extended$|扩展思考(?:\s|$)|扩展$)/i.test(text);
          });
          if (direct) {
            if (this._selected(direct) !== on) tierAction(deadline, () => clickEl(direct));
            await sleep(400, deadline); await this._close(deadline); return;
          }
          if (!on) {
            if (!this._find(/thinking level|思考(等级|程度)?/i)) return;
            re = /^(low\b|低)/i; required = true;
          }
          const lvl = await this._openLevel(re, deadline, required, !on);
          if (!lvl) return;
          if (!this._selected(lvl)) {
            if (lvl.focus) tierAction(deadline, () => lvl.focus());
            tierAction(deadline, () => lvl.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
            if (lvl.isConnected !== false) tierAction(deadline, () => clickEl(lvl));
          }
          await sleep(400, deadline); await this._close(deadline);
          if (required || /^(high\b|高)/i.test(this._levelLabel(lvl))) {
            await this._openModelMenu(deadline);
            confirmModel();
            const applied = await this._openLevel(re, deadline, true);
            if (!this._selected(applied)) throw new Error("Gemini: 思考等级未生效");
          }
        } finally { await this._close(deadline); }
      },
      diagnose: function () {
        return [
          { name: t("diag_modelEntry"), ok: !!this._modelBtn(), kind: "control" },
          { name: t("diag_tierReadable"), ok: this.state() != null, kind: "tier" },
        ];
      },
      state: function () {
        const label = this._modelBtn()?.getAttribute("aria-label") || "";
        if (this._taskMode()) {
          return /\b(?:deeper\s*analysis|neon)\b|深度分析/i.test(label) ? "fast"
            : /\b(?:code\s*&\s*complex|complex\s*work|carbon)\b|复杂/i.test(label) ? "think" : null;
        }
        if (/\bmedium\b|(?:\s|^)中(?:\s|$)/i.test(label)) return null;
        const low = /\blow\b|低/i.test(label), high = /\bhigh\b|高/i.test(label);
        if (low || high) return low !== high ? (low ? "fast" : "think") : null;
        if (/\bflash\b(?!\s*-?\s*lite)/i.test(label)) return "fast";
        return /\bpro\b|extended|扩展/i.test(label) ? "think" : null;
      },
      answer: function () {
        // 新版把操作栏放在正文旁边。末条若还是提问，不能拿前一轮回答报完成。
        const last = [...document.querySelectorAll('section[data-test-id="user-query"], section[data-test-id="model-response"]')].at(-1);
        if (last) {
          if (last.dataset.testId !== "model-response") return null;
          const body = last.querySelector("[data-model-response-turn-id]");
          return body && S.mdHead.hasContent(body) ? body : null;
        }
        const els = document.querySelectorAll("message-content");
        if (!els.length) return null;
        const el = els[els.length - 1];
        return el.querySelector(".markdown") || el;
      },
      _setTier: async function (mode, deadline) {
        checkDeadline(deadline);
        const think = mode === "think", high = /^(high\b|高)/i, extended = /^(extended|扩展)/i;
        const ranks = think ? THINK_RANKS : FAST_RANKS;
        if (this._taskMode()) {
          const picked = await this._selectModel(ranks.slice(0, 1), deadline);
          try {
            await this._openModelMenu(deadline);
            const selected = this._modelRows().filter(el => this._selected(el));
            if (!this._taskMode() || selected.length !== 1 || this._rowTexts(selected[0]).primary !== picked)
              throw new Error("Gemini: Task 模型未生效");
            return { outcome: "mode_only", observed: mode };
          } finally { await this._close(deadline); }
        }
        const picked = await this._selectModel(ranks, deadline);
        if (!LEGACY_GEMINI_RE.test(picked)) {
          await this._setThinking(think ? high : /^(low\b|低)/i, true, deadline, picked);
          return { outcome: "mode_only", observed: mode };
        }
        await this._setThinking(think ? [extended, high] : extended, think, deadline);
      },
      think: function (deadline) { return this._setTier("think", deadline); },
      fast: function (deadline) { return this._setTier("fast", deadline); },
    },
  });
})();

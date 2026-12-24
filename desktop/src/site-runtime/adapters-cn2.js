// desktop/src/site-runtime/adapters-cn2.js — 国内站点适配器·续（Kimi / 智谱清言；元宝在 adapters-yuanbao.js）。
(function () {
  "use strict";
  const t = globalThis.__AMS_I18N__ ? globalThis.__AMS_I18N__.t : globalThis.t;
  const S = window.__AMS;
  if (!S) return;
  const { waitFor, clickEl, sleep, escMenus, checkDeadline, tierAction } = S;

  Object.assign(S.adapters, {
    // Kimi：无版本号原生旗舰模型 + Max/Standard；群发态不跨模型导航离会话，手动切档允许跟随 /agent。
    "kimi.com": {
      _entry: function () { return document.querySelector(".current-model"); },
      _zap: function (s) { return (s || "").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").trim(); },
      _model: function () { const n = this._entry()?.querySelector(".name"); return n ? this._zap(n.textContent) : ""; },
      _effort: function () { const n = this._entry()?.querySelector(".current-effort"); return n ? this._zap(n.textContent) : ""; },
      _isFlagshipName: function (name) {
        const n = this._zap(name);
        return /^K\d+(?:\.\d+)?\s+Pro$/i.test(n) && !/\b(?:preview|beta|alpha|instant|max)\b/i.test(n);
      },
      _pickFlagship: function (els) {
        const items = els.map(el => ({ el, label: this._zap(el.querySelector(".name")?.textContent),
          subtitle: this._zap(el.textContent),
          available: !el.disabled && el.getAttribute?.("aria-disabled") !== "true" && el.getAttribute?.("data-disabled") == null }));
        const policy = S.tierPolicy;
        if (policy) return policy.pickNativeFlagship(items, {
          familyRe: /^K\d+(?:\.\d+)?\s+Pro$/i, versionRe: /^K(\d+)(?:\.(\d+))?/i,
          excludeRe: /\b(?:max|instant)\b/i, excludePreview: true });
        const pool = items.filter(x => x.available && this._isFlagshipName(x.label));
        if (!pool.length) return null;
        const ver = s => { const m = /^K(\d+)(?:\.(\d+))?/i.exec(s); return m ? [+m[1], +(m[2] || 0)] : [0, 0]; };
        pool.sort((x, y) => { const a = ver(x.label), b = ver(y.label); return b[0] - a[0] || b[1] - a[1]; });
        const topVer = ver(pool[0].label);
        const top = pool.filter(x => { const v = ver(x.label); return v[0] === topVer[0] && v[1] === topVer[1]; });
        return top.length === 1 ? top[0] : null;
      },
      _close: async function (deadline) {
        escMenus();
        const e = this._entry();
        if (!e || !e.classList.contains("active")) return;
        if (!deadline || Date.now() < deadline) await sleep(Math.min(250, Math.max(0, (deadline || Infinity) - Date.now())));
        if (this._entry()?.classList.contains("active")) {
          this._entry().click();
          if (!deadline || Date.now() < deadline) await sleep(Math.min(300, Math.max(0, (deadline || Infinity) - Date.now())));
        }
      },
      _select: async function (name, deadline) {
        try {
          checkDeadline(deadline);
          const e = this._entry();
          if (!e) throw new Error("Kimi: 模型入口未找到");
          if (!e.classList.contains("active")) tierAction(deadline, () => e.click());
          const norm = this._zap(name);
          const item = await waitFor(() => [...document.querySelectorAll(".model-item")].find((el) =>
            this._zap((el.querySelector(".name") || {}).textContent) === norm), 1500, 120, deadline);
          if (!item) { await this._close(deadline); throw new Error("Kimi: 目标选项未找到"); }
          tierAction(deadline, () => item.click());
          await sleep(400, deadline);
          await this._close(deadline);
        } finally { await this._close(deadline); }
      },
      _ensureFlagship: async function (deadline, opts) {
        if (this._isFlagshipName(this._model())) return;
        if (opts?.inBroadcast) throw new Error("Kimi: 群发不跨模型离开原会话");
        try {
          checkDeadline(deadline);
          const e = this._entry();
          if (!e) throw new Error("Kimi: 模型入口未找到");
          if (!e.classList.contains("active")) tierAction(deadline, () => e.click());
          const els = await waitFor(() => { const list = [...document.querySelectorAll(".model-item")]; return list.length ? list : null; }, 1500, 120, deadline);
          const picked = els ? this._pickFlagship(els) : null;
          if (!picked) { await this._close(deadline); throw new Error("Kimi: 目标选项未找到"); }
          if (this._model() !== picked.label) {
            tierAction(deadline, () => picked.el.click());
            await sleep(400, deadline);
            if (!await waitFor(() => this._model() === picked.label, 1600, 100, deadline)) throw new Error("Kimi: 目标模型未生效");
          }
          await this._close(deadline);
        } finally { await this._close(deadline); }
      },
      _setEffort: async function (re, deadline) {
        try {
          checkDeadline(deadline);
          if (re.test(this._effort())) { await this._close(deadline); return; }
          const e = this._entry();
          if (!e) throw new Error("Kimi: 模型入口未找到");
          if (!e.classList.contains("active")) tierAction(deadline, () => e.click());
          let opt = null;
          for (let i = 0; i < 4 && !opt; i++) {
            const row = await waitFor(() => [...document.querySelectorAll(".effort-item")].find((el) =>
              /Thinking|思考|推理/i.test((el.querySelector(".effort-title") || {}).textContent || "")), 1500, 120, deadline);
            if (!row) { await this._close(deadline); throw new Error("Kimi: 思考强度入口未找到"); }
            ["pointerenter", "mouseenter", "pointerover", "mouseover"].forEach((type) =>
              tierAction(deadline, () => row.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }))));
            opt = await waitFor(() => [...document.querySelectorAll(".effort-option")].find((el) =>
              re.test(this._zap((el.querySelector(".effort-name") || {}).textContent))), 900, 120, deadline);
          }
          if (!opt) { await this._close(deadline); throw new Error("Kimi: 目标思考强度未找到"); }
          tierAction(deadline, () => opt.click());
          await sleep(400, deadline);
          await this._close(deadline);
          if (!re.test(this._effort())) throw new Error("Kimi: 思考强度未生效");
        } finally { await this._close(deadline); }
      },
      diagnose: function () {
        return [
          { name: t("diag_modelEntry"), ok: !!document.querySelector(".current-model"), kind: "control" },
          { name: t("diag_tierReadable"), ok: this.state() != null, kind: "tier" },
        ];
      },
      state: function () {
        if (!this._isFlagshipName(this._model())) return null;
        const ef = this._effort();
        return /^(Max|极致|最大|最高|最强)$/i.test(ef) ? "think" : /^(Standard|标准)$/i.test(ef) ? "fast" : null;
      },
      think: async function (deadline, opts) {
        checkDeadline(deadline); await this._ensureFlagship(deadline, opts); await this._setEffort(/^(Max|极致|最大|最高|最强)$/i, deadline);
      },
      fast: async function (deadline, opts) {
        checkDeadline(deadline); await this._ensureFlagship(deadline, opts); await this._setEffort(/^(Standard|标准)$/i, deadline);
      },
      attach: async function (files, el, deadline) {
        let input = document.querySelector('input.hidden-input[type="file"]');
        if (!input) {
          const trigger = document.querySelector(".toolkit-trigger-btn");
          if (!trigger) return false;
          trigger.click();
          const ms = Number(deadline) ? Math.min(1500, Math.max(0, Number(deadline) - Date.now())) : 1500;
          input = await waitFor(() => document.querySelector('input.hidden-input[type="file"]'), ms);
          await this._close();
        }
        return input ? S.setInputFiles(input, files, el, deadline) : false;
      },
      // 多行分块 paste 避开 Lexical insertText 丢换行及 >1.5k 转 TXT 附件（见 docs/adapters.md）。
      inject: function (el, text) {
        el.focus();
        const s = getSelection(); s.removeAllRanges();
        const rg = document.createRange(); rg.selectNodeContents(el); s.addRange(rg);
        let pasted = false;
        for (let i = 0; i < text.length;) {
          let end = Math.min(text.length, i + 1000);
          if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
          const data = new DataTransfer(); data.setData("text/plain", text.slice(i, end));
          const paste = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
          el.dispatchEvent(paste);
          if (!paste.defaultPrevented) { if (pasted) throw new Error("Kimi: 分块粘贴中途未被接管"); break; }
          pasted = true; i = end;
        }
        if (pasted) return;
        if (!document.execCommand("insertText", false, text)) throw new Error("Kimi: execCommand 注入失败");
      },
      sendSel: ".send-button-container",
      submit: function () { const b = document.querySelector(".send-button-container"); if (!b) return false; clickEl(b); },
      submitted: function (text) {
        const els = document.querySelectorAll(".chat-content-item-user");
        if (!els.length) return false;
        const el = els[els.length - 1].querySelector(".user-content") || els[els.length - 1];
        const norm = (s) => this._zap(s).replace(/\s+/g, " ");
        return norm(el.textContent || "") === norm(text || "");
      },
      answer: function () {
        const els = document.querySelectorAll(".chat-content-item-assistant");
        if (!els.length) return null;
        const el = els[els.length - 1];
        const mds = [...el.querySelectorAll(".markdown")].filter((m) => !m.closest(".thinking-container"));
        return mds[mds.length - 1] || (el.querySelector(".thinking-container") ? null : el);
      },
    },

    // 智谱清言：2026-12 新 UI（button.think-mode-button + .chat-sender-think-popover + 外点关闭）兼旧 .think-mode-trigger。
    // 内置模式保持当前模型、只切强度（think→极致 缺席降级深度；fast→快速）。
    "chatglm.cn": {
      attach: function (files, el, deadline) {
        if (Date.now() >= deadline) return false;
        const input = document.querySelector('.upload-demo input.el-upload__input[type="file"]');
        return input ? S.setInputFiles(input, files, el, deadline) : false;
      },
      _TIERS: ["极致", "深度"],
      _modernTrigger: function () { return document.querySelector("button.think-mode-button"); },
      _trigger: function () { return this._modernTrigger() || document.querySelector(".think-mode-trigger"); },
      _hover: function (el) {
        if (!el) return;
        ["pointerenter", "mouseenter", "pointerover", "mouseover"].forEach((e) =>
          el.dispatchEvent(new MouseEvent(e, { bubbles: true, cancelable: true, view: window })));
      },
      _modernPopover: function () {
        return [...document.querySelectorAll(".chat-sender-think-popover")].find((el) =>
          el.getAttribute?.("aria-hidden") !== "true" &&
          !el.closest?.('[class*="-leave-active"],[class*="-leave-to"]') &&
          el.getBoundingClientRect().height > 0) || null;
      },
      _modernEffortByName: function (name) {
        const rows = document.querySelectorAll(".chat-sender-think-popover .sender-think-sub-menu__row, .sender-think-sub-popover .sender-think-sub-menu__row");
        return [...rows].find((it) => (it.querySelector("strong")?.textContent || "").trim() === name) || null;
      },
      _itemByName: function (name) {
        if (this._modernTrigger()) return this._modernEffortByName(name);
        return [...document.querySelectorAll(".think-mode-item:not(.has-submenu)")].find((it) => {
          const n = it.querySelector(".item-name"); return n && (n.textContent || "").trim() === name;
        }) || null;
      },
      _selected: function (name) {
        const it = this._itemByName(name);
        if (!it) return false;
        if (this._modernTrigger()) return !!it.querySelector("svg.sender-think-sub-menu__check");
        return /(^|\s)selected(\s|$)/.test((it.className || "").toString());
      },
      _open: function () {
        if (this._modernPopover()) return true;
        return [...document.querySelectorAll(".think-mode-item")].some((el) => el.getBoundingClientRect().height > 0);
      },
      // 2026-12 新弹层 Escape 与回点入口均不关，仅点击弹层外 body 关闭；旧弹层仍靠回点触发器。
      _close: async function (deadline, ctx) {
        escMenus();
        if (!this._open()) return;
        if (!deadline || Date.now() < deadline) await sleep(Math.min(180, Math.max(0, (deadline || Infinity) - Date.now())));
        if (ctx && S.presetIsCurrent && !S.presetIsCurrent(ctx)) return;
        if (this._modernPopover()) {
          const target = document.body;
          if (target?.dispatchEvent) {
            ["mousedown", "mouseup", "click"].forEach((type) =>
              target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window })));
          }
          if (!deadline || Date.now() < deadline) await sleep(Math.min(250, Math.max(0, (deadline || Infinity) - Date.now())));
          if (!this._open()) return;
        }
        const tg = this._trigger();
        if (this._open() && tg) {
          this._hover(tg); tg.click();
          if (!deadline || Date.now() < deadline) await sleep(Math.min(300, Math.max(0, (deadline || Infinity) - Date.now())));
        }
      },
      _pick: async function (names, viaSubmenu, deadline) {
        const ctx = S.presetContext?.(), list = Array.isArray(names) ? names : [names];
        try {
          checkDeadline(deadline);
          const tg = this._trigger();
          if (!tg) throw new Error("智谱: 思考触发器未找到");
          const modern = !!this._modernTrigger();
          if (!this._open()) { tierAction(deadline, () => this._hover(tg)); tierAction(deadline, () => tg.click()); }
          await sleep(300, deadline);
          if (modern) {
            const subRow = document.querySelector(".chat-sender-think-popover .sender-think-menu__row--has-submenu");
            if (subRow) { tierAction(deadline, () => this._hover(subRow)); await sleep(200, deadline); }
          } else if (viaSubmenu) {
            tierAction(deadline, () => this._hover(document.querySelector(".think-mode-item.has-submenu")));
            await sleep(300, deadline);
          }
          const target = list.find((n) => this._itemByName(n));
          const it = target ? this._itemByName(target) : null;
          if (!it) { await this._close(deadline, ctx); throw new Error("智谱: 档位「" + list.join("/") + "」未找到"); }
          tierAction(deadline, () => it.click()); await sleep(400, deadline); await this._close(deadline, ctx);
          const ok = modern ? this._modernClosedTier() === target || this._selected(target) : this._selected(target);
          if (!ok) throw new Error("智谱: 档位未生效");
        } finally { await this._close(deadline, ctx); }
      },
      _modernClosedTier: function () {
        const txt = (this._modernTrigger()?.textContent || "").replace(/\s+/g, " ").trim();
        const m = /(?:^|\s)(极致|深度|快速)$/.exec(txt);
        return m ? m[1] : "";
      },
      diagnose: function () {
        return [
          { name: t("diag_thinkButton"), ok: !!this._trigger(), kind: "control" },
          { name: t("diag_tierReadable"), ok: this.state() != null, kind: "tier" },
        ];
      },
      state: function () {
        if (this._modernTrigger()) {
          const tier = this._modernClosedTier();
          if (this._TIERS.includes(tier)) return "think";
          if (tier === "快速") return "fast";
          if (tier) return null;
        }
        if (this._TIERS.some((n) => this._selected(n))) return "think";
        return this._selected("快速") ? "fast" : null;
      },
      think: async function (deadline) { checkDeadline(deadline); await this._pick(this._TIERS, true, deadline); },
      fast: async function (deadline) { checkDeadline(deadline); await this._pick("快速", false, deadline); },
      answer: function () {
        const row = [...document.querySelectorAll('.chat-list__message-row:is([data-message-role="user"], [data-message-role="assistant"])')].at(-1);
        if (row) {
          if (row.dataset.messageRole !== "assistant") return null;
          const body = row.querySelector(".assistant-message-item__bubble-content");
          return S.mdHead.chatglmParts(body)?.some(S.mdHead.hasContent) ? body : null;
        }
        const els = document.querySelectorAll(".answer-content");
        if (!els.length) return null;
        const el = els[els.length - 1];
        const mds = [...el.querySelectorAll(".markdown-body")].filter((m) => !m.closest(".text-advance-thinking-content"));
        return mds[0]?.closest(".answer-content-wrap") || mds[0] || null;
      },
    },
  });
})();

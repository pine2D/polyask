// 腾讯元宝 站点适配器。
// adapters-cn2.js 贴着 300 行上限，元宝要加模型子菜单逻辑时按站拆出；契约与注意事项同 adapters-cn.js / 仓库根 AGENTS.md。
(function () {
  "use strict";
  const t = globalThis.__AMS_I18N__ ? globalThis.__AMS_I18N__.t : globalThis.t;
  const S = window.__AMS;
  if (!S) return;
  const { waitFor, openMenu, clickEl, sleep, escMenus, checkDeadline, tierAction } = S;

  Object.assign(S.adapters, {
    // 元宝：Hy4 正式版有即时/思考/专家，旧 Hy4 preview 只有专家。快速沿用 Hy3 + 即时。
    // 旧版 Deep Thinking toggle 作为 A/B 回退。
    "yuanbao.tencent.com": {
      _modeBtn: function () { return document.querySelector('button[aria-label="Switch model"], button[aria-label="切换模型"]'); },
      _mode: function () { const b = this._modeBtn(); return b ? (b.textContent || "").trim() : ""; },
      // 模式标签集。Models 子菜单（Hy4 preview / Hy3 / DeepSeek，真机 2026-08-31）与模式项同为
      // menuitemradio 且同时在 DOM，候选必须过 _isMode 才允许点——否则档位会被点成模型
      // （同 ChatGPT 2026-08 那次事故；DeepSeek 那项的描述里就带「deep thinking」字样）。
      _MODES: /^(thinking|instant|expert|思考|深度思考|即时|快速|专家)/i,
      // 两层语义校验，缺一不可：① 模型列表那层菜单带 aria-label="Model list"，模式那层没有
      // aria-label —— 先按容器把模型列表整个排除；② 再要求文本命中模式标签集。
      // 只做文本校验挡不住「模型取名叫深度思考版」，只做容器校验挡不住站点把模型塞进同一层。
      _isMode: function (el) {
        const menu = el.closest ? el.closest('[role="menu"]') : null;
        if (menu && /model|模型/i.test(menu.getAttribute("aria-label") || "")) return false;
        return this._MODES.test((el.textContent || "").trim());
      },
      _toggle: function () { return document.querySelector('[class*="ThinkSelector"]'); },
      _isOn: function () {
        const t = this._toggle();
        return !!t && /ThinkSelector_selected/.test((t.className || "").toString());
      },
      _modeItems: function () { return [...document.querySelectorAll('[role="menuitemradio"]')].filter((el) => this._isMode(el)); },
      // openMenu 是**切换**语义：菜单已开时再点会把它关掉。真机 2026-09-01：关闭动画期间 menuitemradio
      // 仍在 DOM，waitFor 照样找得到项、click 却点在正在消失的节点上 → 落空 → 抛「目标模式未生效」。
      // 所以先看是否已展开，且一次不成要重开一次（同 Claude `_open`、Gemini `_openModelMenu`）。
      _openModes: async function (b, deadline) {
        checkDeadline(deadline);
        if (!this._modeItems().length) tierAction(deadline, () => openMenu(b));
        let ok = await waitFor(() => this._modeItems().length || null, 1500, 120, deadline);
        if (!ok) { tierAction(deadline, () => openMenu(b)); ok = await waitFor(() => this._modeItems().length || null, 1500, 120, deadline); }
        if (!ok) { escMenus(); throw new Error("元宝: 模式菜单未展开"); }
      },
      _selectMode: async function (re, deadline) {
        try {
          checkDeadline(deadline);
          const b = this._modeBtn();
          if (!b) throw new Error("元宝: 模式按钮未找到");
          if (re.test(this._mode())) return;
          await this._openModes(b, deadline);
          const item = this._modeItems().find((el) => re.test((el.textContent || "").trim())); // 语义校验在前：模型项一律不可点
          if (!item) { escMenus(); throw new Error("元宝: 目标模式未找到"); }
          tierAction(deadline, () => item.click()); escMenus();
          // 按钮文本回显有延迟：复读到目标为止再判失败（原来是 500ms 固定等待，贴着实测值没余量）
          if (!await waitFor(() => re.test(this._mode()) || null, 2000, 120, deadline)) throw new Error("元宝: 目标模式未生效");
        } finally { escMenus(); }
      },
      // 入口是 [role=menuitem]，文本 = 「模型」/「Models」+ 当前模型名（如 ModelsHy3），只在模式菜单开着时存在——
      // 所以 state() 读不到模型，菜单关着时只能按模式粗判（见 state 注释）。
      _modelsEntry: function () {
        return [...document.querySelectorAll('[role="menuitem"]')].find((el) => /^(models|模型)/i.test((el.textContent || "").trim())) || null;
      },
      _model: function () { const e = this._modelsEntry(); return e ? (e.textContent || "").trim().replace(/^(models|模型)\s*/i, "") : ""; },
      // 模型项与模式项同为 menuitemradio，靠容器 aria-label（Model list / 模型列表）区分——与 _isMode 互为反面
      _modelItems: function () {
        return [...document.querySelectorAll('[role="menuitemradio"]')].filter((el) => {
          const menu = el.closest ? el.closest('[role="menu"]') : null;
          return !!menu && /model|模型/i.test(menu.getAttribute("aria-label") || "");
        });
      },
      // 子菜单靠悬停展开。入口 button 的 React 处理器只有 onMouseMove / onMouseLeave / onClick（CDP 真机 2026-09-16），
      // 合成 mousemove（带坐标）能打开，mouseover / pointermove / click / 方向键都打不开；click 留作站点改版时的第二招。
      _openModels: async function (b, deadline) {
        checkDeadline(deadline);
        await this._openModes(b, deadline);
        for (let i = 0; i < 2 && !this._modelItems().length; i++) {
          const entry = this._modelsEntry();
          if (!entry) { escMenus(); throw new Error("元宝: 模型入口未找到"); }
          const r = entry.getBoundingClientRect ? entry.getBoundingClientRect() : { left: 0, top: 0 };
          try { tierAction(deadline, () => entry.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: r.left + 4, clientY: r.top + 4 }))); } catch (e) {}
          if (!await waitFor(() => this._modelItems().length || null, 1000, 120, deadline)) { tierAction(deadline, () => entry.click()); await waitFor(() => this._modelItems().length || null, 1000, 120, deadline); }
        }
        if (!this._modelItems().length) { escMenus(); throw new Error("元宝: 模型子菜单未展开"); }
      },
      _pickNativeModel: function (items, opts = {}) {
        const P = S.presetDom, policy = S.tierPolicy;
        const list = items.filter(el => !P || P.visible(el)).map(el => ({
          el,
          label: P ? P.firstText(el) : (el.textContent || "").trim(),
          available: !P || P.enabled(el),
        })).filter(item => !opts.excludeName || item.label.toLowerCase() !== opts.excludeName.toLowerCase());
        if (policy) {
          return policy.pickNativeFlagship(list, {
            familyRe: /^Hy\d/i, versionRe: /^Hy(\d+)(?:\.(\d+))?/i,
            excludeRe: /deepseek|深度思考/i, excludeLite: true, excludePreview: true,
            allowPreviewFallback: opts.allowPreview !== false,
          });
        }
        let pool = list.filter(x => x.available && /^Hy\d/i.test(x.label) && !/\b(?:flash|lite|mini)\b/i.test(x.label));
        if (opts.allowPreview === false) pool = pool.filter(x => !/\bpreview\b/i.test(x.label));
        if (!pool.length) return null;
        const ver = s => { const m = /^Hy(\d+)(?:\.(\d+))?/i.exec(s); return m ? [+m[1], +(m[2] || 0)] : [0, 0]; };
        pool.sort((x, y) => { const a = ver(x.label), b = ver(y.label); return b[0] - a[0] || b[1] - a[1]; });
        const best = ver(pool[0].label);
        let top = pool.filter(x => { const v = ver(x.label); return v[0] === best[0] && v[1] === best[1]; });
        if (top.length > 1) { const stable = top.filter(x => !/\bpreview\b/i.test(x.label)); if (stable.length) top = stable; }
        return top.length === 1 ? top[0] : null;
      },
      _selectNativeModel: async function (deadline, opts = {}) {
        try {
          checkDeadline(deadline);
          const b = this._modeBtn();
          if (!b) throw new Error("元宝: 模式按钮未找到");
          await this._openModes(b, deadline);
          const current = () => this._model().toLowerCase();
          // 若当前已是原生非预览且无需排除当前模型，且不强制确认版本升级时可直接核对子菜单。
          await this._openModels(b, deadline);
          const picked = this._pickNativeModel(this._modelItems(), opts);
          if (!picked) throw new Error("元宝: 目标模型未找到");
          const target = picked.label.toLowerCase();
          if (current() === target) return picked.label;
          tierAction(deadline, () => picked.el.click()); await sleep(300, deadline);
          await this._openModes(b, deadline);
          if (!await waitFor(() => current() === target, 2000, 120, deadline)) throw new Error("元宝: 目标模型未生效");
          return picked.label;
        } finally { escMenus(); }
      },
      _set: async function (on, deadline) {
        try {
          checkDeadline(deadline);
          if (this._modeBtn()) {
            const b = this._modeBtn();
            if (on) {
              await this._selectNativeModel(deadline);
              await this._selectMode(/^(Expert|专家)/i, deadline);
              return;
            }
            // fast：优先留在原生旗舰（如 Hy4 + Instant）；若当前/旗舰为不支持 Instant 的 preview 模型，再降级至次高原生模型（如 Hy3）。
            await this._openModes(b, deadline);
            const instantRe = /^(Instant|即时|快速)/i;
            const currentName = this._model();
            const isNativeStable = /^Hy\d/i.test(currentName) && !/\b(?:preview|flash|lite)\b/i.test(currentName);
            const hasInstant = () => this._modeItems().some(el => instantRe.test((el.textContent || "").trim()));
            if (isNativeStable && instantRe.test(this._mode())) { escMenus(); return; }
            if (!isNativeStable || !hasInstant()) {
              const chosen = await this._selectNativeModel(deadline, { allowPreview: false });
              await this._openModes(b, deadline);
              if (!hasInstant()) {
                await this._selectNativeModel(deadline, { allowPreview: false, excludeName: chosen });
              }
            }
            await this._selectMode(instantRe, deadline);
            return;
          }
          const t = this._toggle();
          if (!t) throw new Error("元宝: Deep Thinking 控件未找到");
          if (this._isOn() !== on) { tierAction(deadline, () => t.click()); await sleep(500, deadline); }
          if (this._isOn() !== on) throw new Error("元宝: 深度思考未生效"); // 点击被吞时不许静默成功
        } finally { escMenus(); }
      },
      diagnose: function () {
        return [
          { name: t("diag_modeBtn"), ok: !!(this._modeBtn() || this._toggle()), kind: "control" },
          { name: t("diag_tierReadable"), ok: this.state() != null, kind: "tier" },
        ];
      },
      // 菜单关着读不到模型，只能按模式粗判：专家 = think（Hy4 preview 强制专家；Hy3+专家也算，那是用户自己停的档），
      // 即时 = fast，思考 = null（不再是预设档，用户手选的合法档位，同 Kimi Instant / 千问 Qwen3.7+快速）
      state: function () {
        const mode = this._mode();
        if (mode) return /^(Expert|专家)/i.test(mode) ? "think" : /^(Instant|即时|快速)/i.test(mode) ? "fast" : null;
        return this._toggle() ? (this._isOn() ? "think" : "fast") : null;
      },
      think: async function (deadline) {
        checkDeadline(deadline); await this._set(true, deadline); },
      fast: async function (deadline) {
        checkDeadline(deadline); await this._set(false, deadline); },
      attach: async function (files, el, deadline) {
        const end = Number(deadline) || Date.now() + 15000;
        const boundedWait = async find => {
          const limit = Math.min(end, Date.now() + 1500);
          while (Date.now() < limit) {
            const node = find();
            if (Date.now() >= end) return null;
            if (node) return node;
            await sleep(Math.min(120, Math.max(0, limit - Date.now())));
          }
          return null;
        };
        if (Date.now() >= end) return false;
        const selector = 'input[type="file"][accept*="png"]';
        let input = document.querySelector(selector);
        const add = document.querySelector('button[aria-label="Add"],button[aria-label="添加"]');
        if (!add && !input) return S.dropFiles(el, files, el, deadline); // 旧版仍支持拖放。
        // 新版保留 input，但每次必须通过菜单重新激活上传处理器。
        if (add) {
          // 菜单项会创建 input 并 click；自动上传已有文件，不应再弹系统选择窗。
          const preventPicker = event => { if (event.target?.matches?.('input[type="file"]')) event.preventDefault(); };
          document.addEventListener("click", preventPicker, true);
          try {
            if (Date.now() >= end) return false;
            add.click();
            const item = await boundedWait(() => [...document.querySelectorAll('[role="menuitem"]')]
              .find(node => /^(Upload Image|上传图片)$/i.test((node.textContent || "").trim())));
            if (!item || Date.now() >= end) return false;
            item.click();
            input = await boundedWait(() => document.querySelector(selector));
          } finally { document.removeEventListener("click", preventPicker, true); escMenus(); }
        }
        return input && Date.now() < end ? S.setInputFiles(input, files, el, deadline) : false;
      },
      // 最后一条回答（chrome-dbg 真机审计 2026-07：AI 回答在 .agent-chat__conv--ai__speech_show，正文 .hyc-common-markdown）。
      // 思考段同样渲染成 .hyc-common-markdown：新版是 .agent-process-timeline 里带 -style-cot 修饰的块（流式期间被当成正文、
      // 旧过滤器 cot__think 命中 0，2026-10-04 真机），旧版在 deepsearch-cot__think 里。有带文字的思考正文/时间线而没有正文时
      // 返回 null（还没有正文）；只剩 deep-search-agent__think__header 头部条（回复完成后常驻）时照旧退回整个回答容器，
      // 否则非 markdown 的终态（繁忙/违规提示、卡片）永远读不到。
      answer: function () {
        const els = document.querySelectorAll(".agent-chat__conv--ai__speech_show");
        if (!els.length) return null;
        const host = els[els.length - 1];
        const THINK = '.agent-process-timeline,[data-agent-group-think-content],[class*="__think"],[class*="cot__think"]';
        const mds = [...host.querySelectorAll(".hyc-common-markdown")]
          .filter((m) => !m.classList.contains("hyc-common-markdown-style-cot") && !m.closest(THINK));
        if (mds.length) return mds[mds.length - 1];
        const BODY = '.hyc-common-markdown-style-cot,.agent-process-timeline,[data-agent-group-think-content],[class*="cot__think"]';
        return [...host.querySelectorAll(BODY)].some((t) => (t.textContent || "").trim()) ? null : host;
      },
      // 新版发送键是 aria-label=Send 的 div；旧版 icon-font 已下线。不可用时落回 Enter+校验兜底。
      // 注入侧真机实证：元宝 beforeinput 不生效、execCommand 生效（既有回退链覆盖）
      sendSel: '[aria-label="Send"], [aria-label="发送"]', // 供 diag.js 巡检，与 submit 同步维护
      submit: function () {
        const b = document.querySelector('[aria-label="Send"], [aria-label="发送"]');
        if (!b || /disabled/i.test((b.className || "").toString()) || b.getAttribute("aria-disabled") === "true") return false;
        clickEl(b);
      },
    },
  });
})();

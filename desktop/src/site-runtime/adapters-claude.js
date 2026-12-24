// Claude 站点适配器。
// 触及 300 行上限后按站分卷，契约与注意事项同 仓库根 AGENTS.md / docs/adapters.md。
// think = 最强思考(最强模型/最高思考档/思考开)；fast = 均衡快速(快模型/思考关)。
// 切换前对有状态控件先读状态、仅在需要时点击(幂等)；单站失败由 runMode 兜底为 toast。
(function () {
  "use strict";
  const t = globalThis.__AMS_I18N__ ? globalThis.__AMS_I18N__.t : globalThis.t;
  const S = window.__AMS;
  if (!S) return;
  const { waitFor, findByText, openMenu, clickEl, sleep, escMenus, checkDeadline, tierAction } = S;
  const effortTitle = /^(effort|强度|思考强度|努力)/i;
  const sonnet = /\bsonnet\s*5\.6(?![\d.])/i;
  const P = S.presetDom;
  const available = el => P.visible(el) && P.enabled(el) && !el.closest('[data-closed]');
  const activeMenu = trigger => P.owned(trigger, '[role="menu"]:not([data-closed])');

  Object.assign(S.adapters, {
    "claude.ai": {
      _open: async function (deadline) {
        checkDeadline(deadline);
        const trig = document.querySelector('[data-testid="model-selector-dropdown"]');
        if (!trig || (!trig.id && !trig.getAttribute("aria-controls"))) throw new Error("Claude: 模型按钮归属不明");
        const ready = () => {
          const root = activeMenu(trig);
          return root?.querySelector('[role="menuitemradio"]') && root;
        };
        if (!ready()) tierAction(deadline, () => openMenu(trig));
        let root = await waitFor(ready, 1500, 120, deadline);
        if (!root) { tierAction(deadline, () => openMenu(trig)); root = await waitFor(ready, 3500, 120, deadline); }
        if (!root) throw new Error("Claude: 模型菜单未展开");
        return root;
      },
      // 套餐入口也显示模型名。只认可选的 radio，在 More models 查完首选后才考虑备用。
      _selectModel: async function (re, deadline) {
        try {
          const root = await this._open(deadline);
          const rows = menu => [...menu.querySelectorAll('[role="menuitemradio"]')].filter(available);
          const preferred = list => list.filter(el => re.test(P.firstText(el)));
          // 首批渲染可能只有当前模型。保留原有的首选等待窗，不能把空菜单当作首选缺席。
          await waitFor(() => preferred(rows(root)).length, 900, 120, deadline);
          let candidates = rows(root);
          if (!preferred(candidates).length) {
            const more = [...root.querySelectorAll('[role="menuitem"][aria-haspopup="menu"]')]
              .filter(el => available(el) && /^(more models|更多模型)/i.test(P.firstText(el)));
            if (more.length > 1) throw new Error("Claude: 更多模型入口不唯一");
            if (more.length) {
              tierAction(deadline, () => openMenu(more[0]));
              await waitFor(() => {
                const sub = activeMenu(more[0]);
                return sub && preferred(rows(sub)).length;
              }, 1500, 120, deadline);
              const sub = activeMenu(more[0]);
              if (!sub?.querySelector('[role="menuitemradio"],[role="menuitem"]')) throw new Error("Claude: 更多模型未展开");
              candidates = [...new Set([...rows(root), ...rows(sub)])];
            }
          }
          const matches = preferred(candidates);
          const choices = matches.length ? matches : candidates.filter(el => /^sonnet\s*5\.6$/i.test(P.firstText(el)));
          if (choices.length !== 1) throw new Error("Claude: 未找到模型 " + re);
          const item = choices[0], target = matches.length ? re : sonnet;
          if (item.getAttribute("aria-checked") !== "true") tierAction(deadline, () => clickEl(item));
          if (!await waitFor(() => target.test(this._label()), 1500, 80, deadline)) throw new Error("Claude: 目标模型未生效");
          return target;
        } finally { await this._closeMenus(deadline); }
      },
      _closeMenus: escMenus,
      // effort 档位标签，由低到高（真机 2026-08-31：Low / MediumDefault / High / Extra / Max）。
      // think 取本表里在场的最高档，站点加减档自适应：撤掉 Max 就自动退到 Extra，再撤退到 High。
      _EFFORT: [/^(low|低)/i, /^(medium|中)/i, /^(high|高)/i, /^(extra|超)/i, /^(max|极致|最大|最高)/i],
      _THINK: /adaptive|high|extra|max|高|最大|极致|超/i, // 仅供粗档位；动作确认必须与实际目标 rank 一致
      // 2026-08 改版：effort-menu-trigger / effort-option-* 两个 testid 已消失（Base UI 菜单只剩
      // 自动生成 id），入口退化成「文本 Effort+当前档」的 role=menuitem 子菜单项。
      _effortTrigger: function (root = document) {
        const submenu = findByText('[role="menuitem"][aria-haspopup="menu"]', effortTitle, root);
        if (submenu) return submenu;
        // 2026-09-23 真机：新版把档位平铺到 group，标题由 aria-labelledby 关联。
        for (const group of root.querySelectorAll('[role="group"][aria-labelledby]')) {
          const id = group.getAttribute("aria-labelledby");
          const label = [...group.querySelectorAll('[id]')].find(el => el.id === id);
          if (label && effortTitle.test(label.textContent.trim())) return label;
        }
        return null;
      },
      // 强度子菜单内还可能有自带标题的 group。仅回溯至最近的 menu，不跨到上一级模型菜单。
      _effortOwner: function (el, trigger) {
        const home = el.closest('[role="group"][aria-labelledby], [role="menu"]');
        const menu = el.closest('[role="menu"]');
        for (const node of [menu, home]) {
          const id = node?.getAttribute("aria-labelledby");
          if (!id) continue;
          // 退场菜单可能暂时保留同名 id。优先核对本次找到的入口。
          const title = trigger?.id === id ? trigger : document.getElementById(id);
          if (title && effortTitle.test(title.textContent.trim())) return title;
        }
        return null;
      },
      _effortItems: function (trig) {
        const id = trig.id || "";
        // 入口没有 id 就无法校验归属：宁可抛错也不退化成纯文本匹配（那会把「Max Preview」模型项当最高档点下去）。
        if (!id) throw new Error("Claude: Effort 入口缺少 id，无法校验档位归属");
        return [...document.querySelectorAll('[role="menuitemradio"]')]
          .map((el) => ({ el, rank: this._EFFORT.findIndex((re) => re.test((el.textContent || "").trim())) }))
          .filter(x => x.rank >= 0 && available(x.el) && this._effortOwner(x.el, trig) === trig);
      },
      // effort 子菜单在模型下拉内；控件缺失一律 throw（2026-08-31 起不再有「静默 return」例外——
      // 控件仍在，只是选择子变了，静默会让 runMode 误报「已切到」并弹假成功 toast）。
      // pick = "top"（think：在场最高档）| "default"（fast：Medium，即站点默认档；_EFFORT 里 rank 1，不在场就抛错，不退到 Low/Max）。
      // effort 是站点级记忆、换模型不重置：think 过一次再只选 Sonnet 5 会带着 Max 发出去（用户真机 2026-09-16），
      // 所以 fast 也必须显式回到默认档；两档都复读实际选中的强度，不能用粗 think 冒充最高档。
      _setEffort: async function (pick, deadline) {
        try {
          checkDeadline(deadline);
          const trig = this._effortTrigger(await this._open(deadline));
          if (!trig) throw new Error("Claude: Effort 入口未找到");
          let items = this._effortItems(trig);
          if (!items.length) { // 子菜单未展开：openMenu 一次再重取（展开会重渲染，不能复用旧节点）
            tierAction(deadline, () => openMenu(trig));
            items = await waitFor(() => { const l = this._effortItems(trig); return l.length ? l : null; }, 1500, 120, deadline) || [];
          }
          if (!items.length) throw new Error("Claude: Effort 档位未找到");
          const dflt = pick === "default";
          const want = dflt ? items.find((x) => x.rank === 1) : items.reduce((a, b) => (b.rank > a.rank ? b : a));
          if (!want || (!dflt && want.rank < 2) || items.filter(x => x.rank === want.rank).length !== 1)
            throw new Error("Claude: 默认档或最高档 effort 未找到");
          if (want.el.getAttribute("aria-checked") !== "true") { tierAction(deadline, () => clickEl(want.el)); await sleep(450, deadline); }
          // 闭合标签先剥模型，再读 effort 的有序档名；High 与 Extra High 不能冒充 Max。
          // 保留 MediumRecommended、Max 用量说明和零宽字符的兼容，说明文字不参与比较。
          const ok = await waitFor(() => {
            const label = this._label().replace(/[\u200b-\u200d\u2060\ufeff]/g, "");
            const effort = /(?:fable|opus|sonnet|haiku)\s*\d+(?:\.\d+)*[\s·]+(.+)$/i.exec(label)?.[1];
            return !!effort && this._EFFORT.findIndex(re => re.test(effort)) === want.rank;
          }, 1200, 120, deadline);
          if (!ok) throw new Error("Claude: 目标 effort 未生效");
        } finally { await this._closeMenus(deadline); }
      },
      _label: function () {
        const e = document.querySelector('[data-testid="model-selector-dropdown"]');
        return e ? (e.getAttribute("aria-label") || "") : "";
      },
      diagnose: function () {
        return [
          { name: t("diag_modelEntry"), ok: !!document.querySelector('[data-testid="model-selector-dropdown"]'), kind: "control" },
          { name: t("diag_modelReadable"), ok: /opus|sonnet|haiku|fable/i.test(this._label()), kind: "tier" },
        ];
      },
      // think = Fable 5.2 + 在场最高 effort（当前 Max）；fast = Opus 5.5 + Medium。
      // Opus 5.5 Medium 判 fast；其余保留旧模型的粗档位识别，Fable Medium 仍不判。
      // aria-label 形如 `Model: Fable 5 · Max`（分隔符 U+00B7，真机 2026-08-31）。
      state: function () {
        const t = this._label();
        if (!t) return null;
        if (sonnet.test(t) && this._THINK.test(t)) return "think";
        if (/sonnet|haiku/i.test(t)) return this._THINK.test(t) ? null : "fast"; // 快模型带高档 effort 不是预设档（fast 会回到 Medium）
        if (!/fable|opus/i.test(t)) return null;
        if (this._THINK.test(t)) return "think";
        if (/\bopus\s*5\.5(?![\d.])/i.test(t) && /\bmedium(?:default)?\b|中/i.test(t)) return "fast";
        if (/\blow\b|低/i.test(t)) return "fast";
        if (/(?:fable|opus)\s*[\d.]+$/i.test(t.trim())) return "fast"; // 窄屏思考关：无后缀
        return null;
      },
      // 新版（2026-10-02）：正文块 data-perf-reply-text，所在轮次 assistant-message。
      // 最后一个正文块是最终回答；只有思考/工具时不回退整轮或上一条回答。
      // 旧版仍取 grid 正文 .row-start-2，排除 .row-start-1 的思考折叠头。
      answer: function () {
        const modern = document.querySelectorAll('[data-testid="assistant-message"]');
        if (modern.length) {
          const blocks = modern[modern.length - 1].querySelectorAll('[data-perf-reply-text]');
          return blocks[blocks.length - 1] || null;
        }
        const els = document.querySelectorAll(".font-claude-response");
        if (!els.length) return null;
        const el = els[els.length - 1];
        return el.querySelector(".row-start-2") || el;
      },
      _confirmModel: function (target, mode) {
        if (!target.test(this._label()) || this.state() !== mode) throw new Error("Claude: 模型或强度未确认");
        if (target === sonnet) return { outcome: "alternative", observed: mode, model: "Sonnet 5.6" };
      },
      think: async function (deadline) {
        checkDeadline(deadline);
        const target = await this._selectModel(/fable\s*5\.2(?![\d.])/i, deadline);
        await this._setEffort(undefined, deadline);
        return this._confirmModel(target, "think");
      },
      // 模型菜单文本紧连说明（Opus 5.5For complex tasks），版本后不能用词边界；仅排除后续数字/小数点。
      // fast = Opus 5.5 + 默认档 effort（Medium）。只换模型不回档，上一轮 think 留下的 Max 会原样带过来。
      fast: async function (deadline) {
        checkDeadline(deadline);
        const target = await this._selectModel(/opus\s*5\.5(?![\d.])/i, deadline);
        await this._setEffort("default", deadline);
        return this._confirmModel(target, "fast");
      },
      attach: function (files, el, deadline) {
        return S.setInputFiles(document.querySelector('input[data-testid="file-upload"]'), files, el, deadline);
      },
    },

  });
})();

// Kimi 文件回答：只读 DOCX 的官方预览，其他已识别文件只存聊天说明。不下载或读取文件地址。
(function () {
  "use strict";
  const S = window.__AMS;
  if (!S || !/^(?:www\.)?kimi\.com$/.test(location.hostname)) return;

  const label = (node, selector) => node.querySelector(selector)?.textContent.trim() || "";
  const captionOnly = /^(?:PDF|XLSX?|Excel|PPTX?|PowerPoint)\b/i;
  function selected(card, title) {
    const panels = document.querySelectorAll(".side-panel");
    if (!title || !card?.isConnected || label(card, ".title") !== title || !card.classList.contains("active")
      || document.querySelectorAll(".preview-card.active").length !== 1 || panels.length !== 1
      || label(panels[0], "header .top-bar__title-text") !== title) return null;
    return panels[0];
  }

  // innerText 会在字间插换行。按正文文本片段读，跳过度量副本、页眉和页脚。
  // 同一段跨页时首个 run 从上一页的偏移接续。页面未挂齐、顺序不明时只保留聊天说明。
  function paragraphs(panel) {
    const frames = panel?.querySelectorAll(".dock-container iframe");
    const frame = frames?.length === 1 ? frames[0] : null;
    const doc = frame?.contentDocument;
    if (!doc || doc.location.origin !== location.origin) return "";
    const pages = doc.querySelectorAll('.dock-editor-view[aria-busy="false"] .paginated-document > .dock-page-slot');
    const lines = [];
    for (const [index, slot] of pages.entries()) {
      const page = slot.querySelector(":scope > .raw-preview-page");
      if (slot.dataset.pageIdx !== String(index) || page?.dataset.pageIdx !== String(index)) return "";
      const content = page.querySelector(".dock-page-content");
      const parts = content?.querySelectorAll(".engine-paragraph");
      if (!parts?.length || !content.textContent.trim()) return "";
      for (const [i, part] of parts.entries()) {
        const first = part.querySelector(".engine-runs .engine-span");
        const text = part.textContent;
        if (!text.trim()) continue;
        if (!first || !/^\d+$/.test(first.dataset.runOff)) return "";
        if (!i && (Number(first.dataset.runOff) > 0 || Number(first.dataset.runIdx) > 0)) {
          if (!lines.length) return "";
          lines[lines.length - 1] += text;
        } else lines.push(text);
      }
    }
    // 文档里的 Markdown 标点是原文，不能把它变成图片、链接或 HTML。
    return lines.map(line => line.replace(/^[ \t]+/gm, "").replace(/([\\\x60*_\[\]<>|~&])/g, "\\$1")
      .replace(/^(\d*)(#+|-+|[+.)])(?=\s|$)/gm, "$1\\$2")).join("\n\n").trim();
  }

  function read(root, preview) {
    // 语义或原文定位可能传入 Markdown 外层。只在本轮回答内认文件卡，保留整段说明。
    const cards = root?.querySelectorAll?.(".markdown .pua-ref-renderer .preview-card");
    if (!cards?.length) return;
    let card;
    for (const node of cards) {
      if (node.closest(".thinking-container,.okc-cards-container")) continue;
      const kind = label(node, ".subtitle");
      const docx = /^DOCX\b/i.test(kind);
      // 多份文档无法逐一核对。任何一份缺正文，整条回答都只能保存说明。
      if (captionOnly.test(kind) || (docx && card)) return { text: S.toMarkdown(root), captureCode: "file_caption" };
      if (docx) card = node;
    }
    if (!card) return;
    const title = label(card, ".title");
    const same = preview && card === preview.card && title === preview.title;
    const body = (same && preview.saved) || paragraphs(selected(card, title));
    const text = [S.toMarkdown(root), body].filter(Boolean).join("\n\n");
    return { card, title, text, body, captureCode: body ? null : "answer_pending" };
  }

  // 只有主进程确认本次生成完成后才可触发一次预览。普通快照、手动采集和探测一律只读。
  // 复用历史采样的两次读，不另起轮询。用户操作后让出面板，任何时候都不接管先前打开的预览。
  function prepare(entry, { card, title, body }) {
    const own = entry.preview;
    if (own) {
      if (own.card === card && own.title === title && body && own.previous === body) {
        own.saved = body;
        own.release(true);
      }
      own.previous = body;
      return;
    }
    if (!card || !title || body || !card.matches(".card-enable-click:not(.active)") || card.closest("a,form")
      || document.querySelector(".side-panel,.preview-card.active")
      || [...document.querySelectorAll('[role="dialog"]')].some(el => !el.closest('[hidden],[aria-hidden="true"]')
        && getComputedStyle(el).display !== "none")) return;
    const buttons = card.querySelectorAll('button.action-button[type="button"]:enabled');
    const button = buttons.length === 1 ? buttons[0] : null;
    if (!button || button.closest("a,[aria-disabled=true]") || !/^(Preview|预览|預覽)$/i.test(button.textContent.trim())) return;
    const route = location.href;
    const controller = new AbortController();
    const release = close => {
      if (controller.signal.aborted) return;
      controller.abort();
      clearTimeout(timer);
      if (!close || location.href !== route || !entry.answer?.contains(card)) return;
      const panel = selected(card, title);
      if (!panel || panel.contains(document.activeElement)) return;
      const controls = panel.querySelectorAll('header .generic-header__right :is(button,[role="button"])[aria-label]');
      const closeButtons = [...controls].filter(el => /^(Close|关闭|關閉)$/i.test(el.getAttribute("aria-label")));
      if (closeButtons.length === 1) closeButtons[0].click();
    };
    // 给慢预览留出三轮 5s 读取和 3s 静默复读的时间。正常读完立即收起。
    const timer = setTimeout(() => release(true), 25_000);
    entry.preview = { card, title, release };
    const options = { capture: true, passive: true, signal: controller.signal };
    const yieldToUser = event => { if (event.isTrusted) release(false); };
    for (const type of ["pointerdown", "keydown", "wheel", "click"]) document.addEventListener(type, yieldToUser, options);
    // 文档内滚轮不冒泡到外层，也未必转移焦点。
    document.addEventListener("load", event => {
      if (event.target === selected(card, title)?.querySelector(".dock-container iframe")) {
        event.target.contentDocument?.addEventListener("wheel", yieldToUser, options);
      }
    }, options);
    button.click();
  }
  S.kimiDocument = { read, prepare };
}());

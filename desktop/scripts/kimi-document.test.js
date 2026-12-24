// Kimi 2026-12-24 实站的最小结构。仅合成内容，页眉、工具卡和页脚不能混入文档。
const assert = require("node:assert/strict");
const test = require("node:test");
const { replayHtml } = require("./lib/dom-replay");

const card = `<div class="pua-ref-renderer"><div class="preview-card card-enable-click">
  <div class="content"><div class="title">文档</div><div class="subtitle">DOCX · 24KB</div></div>
  <button type="button" class="action-button">Preview</button></div></div>`;
const sent = '<div class="chat-content-item-user"><div class="user-content">Question</div></div>';
const reply = `<div class="process-flow"><div class="chat-content-item-assistant">
  <div class="thinking-container"><div class="markdown">${card.replace("文档", "工具输出")}</div></div>
  <div class="markdown"><p>说明</p>${card}</div>
  <div class="okc-cards-container">${card.replace("文档", "别的文件")}</div></div></div>`;
const paragraph = (text, off = 0) => `<div class="engine-paragraph"><div class="engine-runs"><span
  class="engine-span" data-run-idx="0" data-run-off="${off}">${text}</span></div></div>`;
const page = (i, body) => `<div class="dock-page-slot" data-page-idx="${i}">
  <div class="dock-page raw-preview-page" data-page-idx="${i}"><div class="dock-page-header">页眉</div>
  <div class="dock-page-content">${body}</div><div class="dock-page-footer">页脚</div></div></div>`;

async function fixture(t) {
  const run = replayHtml("", { host: "www.kimi.com", path: "/chat/synthetic" });
  t.after(run.close);
  const { S, document, send } = run;
  // jsdom 不会产生受信输入。取生产监听器，模拟捕获阶段先于网页按钮生效。
  const pointer = [], listen = document.addEventListener.bind(document);
  document.addEventListener = (name, handler, options) => {
    if (name === "pointerdown") pointer.push(handler);
    listen(name, handler, options);
  };
  S.history.begin("token", "Question");
  document.body.insertAdjacentHTML("beforeend", sent + reply);
  await Promise.resolve();
  const root = document.querySelector(".chat-content-item-assistant > .markdown .preview-card");
  const actions = [];
  function show() {
    root.classList.add("active");
    document.body.insertAdjacentHTML("beforeend", `<div class="side-panel">
      <header><span class="top-bar__title-text">文档</span><div class="generic-header__right">
      <div role="button" aria-label="Close"></div></div></header><div class="dock-container"><iframe src="/preview"></iframe></div></div>`);
    const panel = document.querySelector(".side-panel");
    panel.querySelector("[aria-label=Close]").onclick = () => {
      actions.push("close"); root.classList.remove("active"); panel.remove();
    };
    const doc = panel.querySelector("iframe").contentDocument;
    doc.open(); doc.write("<body></body>"); doc.close();
    doc.body.innerHTML = `<div class="dock-editor-view" aria-busy="false"><div class="paginated-document">
      ${page(0, paragraph("首段") + paragraph("跨页"))}${page(1, paragraph("续段", 2) + paragraph("结尾 *a* [x](y)"))}
    </div></div>`;
    return { panel, doc };
  }
  root.querySelector("button").onclick = () => { actions.push("open"); show(); };
  const snap = () => S.history.snapshot("token");
  const capture = (token = "token", deadline = Date.now() + 2500) => S.history.captureDocument(token, deadline);
  const collect = async historyToken => (await send({ source: "AMS", cmd: "collectAnswer", historyToken }))?.text;
  const press = target => {
    const event = { type: "pointerdown", isTrusted: true, target, composedPath: () => [target] };
    for (const handler of pointer) handler(event);
  };
  return { ...run, root, actions, show, snap, capture, collect, press };
}

test("Kimi DOCX reads only the selected file, joins page breaks and keeps the chat explanation", async t => {
  const { snap, show, actions, collect } = await fixture(t);
  const { panel } = show();
  const text = snap().text;
  assert.match(text, /说明/);
  assert.equal(text.endsWith("首段\n\n跨页续段\n\n结尾 \\*a\\* \\[x\\](y)"), true);
  assert.doesNotMatch(text, /页眉|页脚|别的文件|Preview/);
  assert.equal(await collect("token"), text);
  assert.equal(await collect(), text);
  assert.equal(panel.isConnected, true);
  assert.deepEqual(actions, []);
});

test("Kimi DOCX never opens from a read, starts once for a confirmed attempt and restores its own panel", async t => {
  const { snap, capture, collect, actions } = await fixture(t);
  assert.equal(snap().captureCode, "answer_pending");
  assert.equal(await collect("token"), null);
  capture("old-token");
  capture("token", Date.now() - 1);
  assert.deepEqual(actions, []);
  capture();
  assert.deepEqual(actions, ["open"]);
  const first = capture();
  assert.match(first.text, /跨页续段/);
  assert.equal(capture().text, first.text);
  assert.equal(snap().text, first.text);
  assert.deepEqual(actions, ["open", "close"]);
});

for (const [name, change] of [
  ["inactive card", ({ root }) => root.classList.remove("active")],
  ["foreign title", ({ panel }) => { panel.querySelector(".top-bar__title-text").textContent = "别的文件"; }],
  ["loading", ({ doc }) => doc.querySelector(".dock-editor-view").setAttribute("aria-busy", "true")],
  ["unmounted page", ({ doc }) => doc.querySelector(".dock-page").remove()],
  ["empty final page", ({ doc }) => doc.querySelectorAll(".dock-page-content")[1].replaceChildren()],
  ["missing page", ({ doc }) => doc.querySelector(".dock-page-slot").remove()],
  ["two files", ({ root }) => root.parentElement.insertAdjacentHTML("afterend", card)]
]) {
  test(`Kimi DOCX rejects ${name} without disturbing an existing preview`, async t => {
    const run = await fixture(t);
    change({ ...run, ...run.show() });
    const answer = run.capture();
    assert.equal(answer.captureCode, "answer_pending");
    assert.match(answer.text, /说明/);
    assert.doesNotMatch(answer.text, /首段|续段/);
    assert.deepEqual(run.actions, []);
  });
}

test("Kimi DOCX never follows a download button or carries a preview into a new turn", async t => {
  const { root, actions, capture, document } = await fixture(t);
  root.querySelector("button").textContent = "Download";
  capture();
  root.querySelector("button").textContent = "预览";
  document.body.insertAdjacentHTML("beforeend", sent + reply);
  assert.equal(capture().owned, false);
  assert.deepEqual(actions, []);
});

test("Kimi DOCX relinquishes the preview and keeps a frozen caption partial on interaction", async t => {
  const { actions, capture, document, window, snap, collect, press } = await fixture(t);
  capture();
  const panel = document.querySelector(".side-panel");
  panel.querySelector("iframe").contentDocument.querySelector(".dock-editor-view").setAttribute("aria-busy", "true");
  const now = window.Date.now();
  window.Date.now = () => now + 3000;
  press(panel.querySelector("[role=button]"));
  assert.equal(snap().ended, true);
  assert.equal(snap().captureCode, "answer_pending");
  assert.equal(await collect("token"), null);
  assert.deepEqual(actions, ["open"]);
});

test("Kimi DOCX starting a follow-up closes only an untouched preview opened for the prior turn", async t => {
  const { S, capture, actions, document } = await fixture(t);
  capture();
  S.history.begin("next", "Follow-up");
  assert.equal(capture().owned, false);
  assert.equal(document.querySelector(".side-panel") === null, true);
  assert.deepEqual(actions, ["open", "close"]);
});

test("Kimi DOCX manual reads mark a closed card partial and leave the preview under user control", async t => {
  const { send, actions, show, capture } = await fixture(t);
  const read = () => send({ source: "AMS", cmd: "collectAnswer" });
  const before = await read();
  assert.equal(before.savedCapture, "partial");
  assert.match(before.text, /说明/);
  const { doc, panel } = show();
  const start = doc.querySelectorAll(".dock-page-content")[1].querySelector(".engine-span");
  start.dataset.runIdx = "1"; start.dataset.runOff = "0";
  doc.querySelector(".dock-page-content .engine-span").textContent = "    1. *首段*";
  const after = await read();
  assert.equal(after.savedCapture, undefined);
  assert.equal(after.text.includes("\n\n1\\. \\*首段\\*\n\n跨页续段"), true);
  doc.querySelector(".dock-page-content .engine-span").textContent = "## 原样保留\n---";
  assert.equal((await read()).text.includes("\n\n\\## 原样保留\n\\---\n\n"), true);
  capture(); capture();
  assert.equal(panel.isConnected, true);
  assert.deepEqual(actions, []);
});

test("Kimi DOCX never previews while generating or while another dialog is open", async t => {
  const { adapter, capture, document, actions } = await fixture(t);
  adapter.generation = () => "generating";
  capture();
  adapter.generation = () => "complete";
  document.body.insertAdjacentHTML("beforeend", '<div role="dialog"></div>');
  capture();
  assert.deepEqual(actions, []);
  document.querySelector('[role="dialog"]').hidden = true;
  capture();
  assert.deepEqual(actions, ["open"]);
});

test("Kimi DOCX leaves an auto-opened panel alone after scrolling inside the frame", async t => {
  const { capture, actions, document, window } = await fixture(t);
  capture();
  const frame = document.querySelector("iframe"), doc = frame.contentDocument;
  const listen = doc.addEventListener.bind(doc);
  let wheel;
  doc.addEventListener = (name, handler, options) => {
    if (name === "wheel") wheel = handler;
    listen(name, handler, options);
  };
  frame.dispatchEvent(new window.Event("load"));
  assert.equal(typeof wheel, "function");
  wheel({ isTrusted: true });
  capture(); capture();
  assert.equal(frame.isConnected, true);
  assert.deepEqual(actions, ["open"]);
});

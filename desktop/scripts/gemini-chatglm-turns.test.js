// 2026-12-24 开发档案实站结构，使用合成问答。按 preload 顺序同时验证监测、历史和手动采集。
const assert = require("node:assert/strict");
const test = require("node:test");
const { replayHtml } = require("./lib/dom-replay");

const gemini = {
  host: "gemini.google.com", path: "/app", thread: "/app/0123456789abcdef",
  user: '<section data-test-id="user-query"><div data-testid="user-prompt-content"><p>Question</p></div>'
    + '<div data-testid="user-turn-actions"><button>Copy</button></div></section>',
  reply: (id, text) => `<section data-test-id="model-response" data-turn-status="settled">
    <div data-model-response-turn-id="${id}"><p><span>${text}</span></p></div>
    <div role="toolbar" data-testid="chat-response-action-bar"><button>Copy</button>More</div></section>`,
  pending: '<section data-test-id="model-response"><div data-testid="chat-response-action-bar">More</div></section>'
};
const chatglm = {
  host: "chatglm.cn", path: "/", thread: "/chat/general/0123456789abcdef01234567",
  user: '<div class="chat-list__message-row" data-message-role="user" data-message-id="q1">'
    + '<span class="user-message-item__text-content">Question</span><button>Copy</button></div>',
  reply: (id, text) => `<div class="chat-list__message-row" data-message-role="assistant" data-message-id="${id}">
    <div class="assistant-message-item__bubble-content"><div class="message-content-wrapper">
    <div class="part-bubble-container"><div class="part-bubble"><div class="markdown-body" data-quotable>
    <p>${text}</p><span aria-hidden="true">Icon</span></div></div></div></div></div>More</div>`,
  pending: '<div class="chat-list__message-row" data-message-role="assistant">'
    + '<details><div class="markdown-body">Thought</div></details></div>'
};

for (const site of [gemini, chatglm]) {
  test(`${site.host} captures the new turn, keeps the full response and excludes controls`, async t => {
    const run = replayHtml("", site);
    t.after(run.close);
    const { S, adapter, document, window } = run;
    const list = document.body;
    S.history.begin("first", "Question");
    S.armGeneration();
    list.insertAdjacentHTML("beforeend", site.user + '<button aria-label="Stop response"></button>');
    list.lastElementChild.getBoundingClientRect = () => ({ width: 30, height: 30, top: 1, bottom: 31, left: 1, right: 31 });
    await Promise.resolve();
    assert.equal(S.generationProbe(), "generating");
    assert.equal(S.history.submitted("first"), true);
    window.history.pushState(null, "", site.thread);
    list.lastElementChild.remove();
    list.insertAdjacentHTML("beforeend", site.reply("a1", "Start"));
    const first = list.lastElementChild.querySelector("p");
    first.insertAdjacentHTML("afterend", "<p>End</p>");
    await Promise.resolve();
    assert.equal(S.generationProbe(), "complete_observed");
    const copy = S.history.snapshot("first");
    assert.equal(copy.locate, "selector");
    assert.equal(copy.text, "Start\n\nEnd");
    assert.equal(copy.url, "https://" + site.host + site.thread);
    assert.equal((await run.send({ source: "AMS", cmd: "collectAnswer", historyToken: "first" })).text, copy.text);
    assert.equal((await run.send({ source: "AMS", cmd: "collectAnswer" })).text, copy.text);
    S.history.begin("second", "Question");
    S.armGeneration();
    list.insertAdjacentHTML("beforeend", site.user.replace("q1", "q2"));
    await Promise.resolve();
    assert.equal(adapter.answer() === null, true);
    list.insertAdjacentHTML("beforeend", site.pending);
    assert.equal(S.generationProbe(), "idle");
    assert.equal(S.history.snapshot("second").text, undefined);
    list.lastElementChild.remove();
    list.insertAdjacentHTML("beforeend", site.reply("a2", "Later"));
    assert.equal(S.history.snapshot("second").text, "Later");
    assert.equal(S.history.snapshot("first").owned, false);
    window.history.pushState(null, "", site.thread.replace("0123", "abcd"));
    assert.equal(S.history.snapshot("second").captureCode, "route_changed");
  });
}

test("Gemini keeps the response when the page appends a separate interactive card", async t => {
  const { S, document, send, close } = replayHtml("", gemini);
  t.after(close);
  S.history.begin("test", "Question");
  document.body.insertAdjacentHTML("beforeend", gemini.user + gemini.reply("a", "Result"));
  await Promise.resolve();
  const response = document.querySelector("[data-model-response-turn-id]");
  assert.equal(S.history.snapshot("test").text, "Result");
  response.insertAdjacentHTML("beforeend", '<div data-stream-block><div data-hide-from-message-actions>'
    + '<div data-testid="elicitation"><h3>Suggestion</h3><button>Try</button></div></div></div>');
  assert.equal(S.history.snapshot("test").text, "Result");
  assert.equal((await send({ source: "AMS", cmd: "collectAnswer" })).text, "Result");
  response.querySelector("p").remove();
  assert.equal(S.generationProbe(), "idle");
});

test("ChatGLM first-turn address replacement needs the same history slot and the same submitted user", async t => {
  for (const change of ["replace", "push", "different user", "back", "other thread", "early text", "different answer", "system row"]) {
    const { S, window, document, close } = replayHtml("", chatglm);
    t.after(close);
    S.history.begin("test", "Question");
    window.history.pushState(null, "", change === "other thread" ? chatglm.thread.replace("0123", "abcd")
      : "/chat/general/00000000-0000-0000-0000-000000000001");
    document.body.insertAdjacentHTML("beforeend", chatglm.user);
    await Promise.resolve();
    assert.equal(S.history.submitted("test"), true);
    if (change === "early text" || change === "different answer") {
      document.body.insertAdjacentHTML("beforeend", chatglm.reply("a", "Start"));
      assert.equal(S.history.snapshot("test").text, "Start");
      document.body.lastElementChild.remove();
    }
    if (change === "different user") document.body.firstElementChild.dataset.messageId = "other";
    if (change === "back") window.dispatchEvent(new window.PopStateEvent("popstate"));
    window.history[change === "push" ? "pushState" : "replaceState"](null, "", chatglm.thread);
    document.body.insertAdjacentHTML("beforeend", chatglm.reply(change === "different answer" ? "other" : "a", "Result"));
    if (change === "system row") document.body.insertAdjacentHTML("beforeend",
      '<div class="chat-list__message-row" data-message-role="system">Notice</div>');
    const copy = S.history.snapshot("test");
    if (["replace", "early text", "system row"].includes(change)) {
      assert.equal(copy.text, "Result");
      assert.equal(copy.url, "https://" + chatglm.host + chatglm.thread);
    } else {
      assert.equal(copy.owned, false);
      assert.equal(copy.ended, true);
    }
  }
});

test("ChatGLM joins body blocks across wrappers without including thoughts or controls", async t => {
  const { S, document, send, close } = replayHtml("", chatglm);
  t.after(close);
  const part = text => `<div class="part-bubble"><div class="markdown-body" data-quotable>${text}</div></div>`;
  const wrap = html => `<div class="message-content-wrapper">${html}</div>`;
  S.history.begin("test", "Question");
  document.body.insertAdjacentHTML("beforeend", chatglm.user + chatglm.reply("a", "Start"));
  await Promise.resolve();
  const body = document.querySelector(".assistant-message-item__bubble-content");
  assert.equal(S.history.snapshot("test").text, "Start");
  body.querySelector(".message-content-wrapper").insertAdjacentHTML("beforeend",
    `<details>${part("Hidden")}</details>` + part("<pre><code>x = 1</code></pre>"));
  body.insertAdjacentHTML("beforeend", "Toolbar" + wrap(part("<p>End</p>")));
  const expected = "Start\n\n```\nx = 1\n```\n\nEnd";
  assert.equal(S.history.snapshot("test").text, expected);
  assert.equal((await send({ source: "AMS", cmd: "collectAnswer" })).text, expected);
});


test("Gemini tracks the response id across rerenders and stops on a replacement", async t => {
  const { S, document, close } = replayHtml("", gemini);
  t.after(close);
  S.history.begin("test", "Question");
  document.body.insertAdjacentHTML("beforeend", gemini.user + gemini.reply("a", "Start"));
  await Promise.resolve();
  assert.equal(S.history.snapshot("test").text, "Start");
  document.body.lastElementChild.outerHTML = gemini.reply("a", "End");
  assert.equal(S.history.snapshot("test").text, "End");
  document.body.lastElementChild.outerHTML = gemini.reply("b", "Different");
  assert.equal(S.history.snapshot("test").captureCode, "answer_changed");
});

for (const site of [gemini, chatglm]) {
  test(`${site.host} ignores empty controls and keeps answer images without their URL`, async t => {
    const run = replayHtml(site.user + site.reply("a", '<span aria-hidden="true">Icon</span><button>Action</button>'), site);
    t.after(run.close);
    assert.equal(run.S.generationProbe(), "idle");
    run.document.querySelector("[data-model-response-turn-id] p, .markdown-body p").insertAdjacentHTML("beforeend",
      '<img alt="Chart" src="https://example.org/temporary">');
    assert.equal(run.S.generationProbe(), "complete");
    assert.equal((await run.send({ source: "AMS", cmd: "collectAnswer" })).text, "[Chart]");
  });
}

test("Gemini sanitized replay keeps only the two supported section labels", t => {
  const { sanitizeDomFixture } = require("./lib/dom-fixture-sanitize");
  const { scanHtml } = require("./lib/dom-fixture-scan");
  const run = replayHtml(gemini.user + gemini.reply("private-turn", "Answer") + '<section data-test-id="private-label"></section>', gemini);
  t.after(run.close);
  const { html } = sanitizeDomFixture(run.document.body);
  assert.doesNotMatch(html, /private-|Question|Answer/);
  assert.deepEqual(scanHtml(html), []);
  const copy = replayHtml(html, gemini);
  t.after(copy.close);
  const turn = copy.adapter.historyTurn({ method: "selector" });
  assert.equal(turn.userCount, 1);
  assert.equal(turn.answer?.isConnected, true);
});

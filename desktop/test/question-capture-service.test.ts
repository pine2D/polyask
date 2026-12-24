import assert from "node:assert/strict";
import test from "node:test";
import { DesktopDatabase } from "../src/main/database";
import { QuestionHistoryService, SEAL_QUIET_MS } from "../src/main/question-history-service";
import { QuestionCaptureService } from "../src/main/question-capture-service";
import type { HistorySnapshot } from "../src/shared/question-capture";

function deferredSnapshot() {
  let resolve!: (snapshot: HistorySnapshot) => void;
  const promise = new Promise<HistorySnapshot>(done => { resolve = done; });
  return { promise, resolve };
}

function fixture() {
  const db = DesktopDatabase.open(":memory:");
  const history = new QuestionHistoryService(db.questions, { deviceId: () => "test-device" });
  const q = history.begin({ runId: "test-run", sites: ["claude"], text: "Synthetic question", tier: null, images: [] })!;
  history.result("test-run", { site: "claude", ok: true }, history.token("claude"));
  return { db, history, q, token: history.token("claude")! };
}

test("handoff reads all departing sites within one budget, sharing simultaneous reads", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const db = DesktopDatabase.open(":memory:");
  const history = new QuestionHistoryService(db.questions, { deviceId: () => "test-device" });
  const sites = ["claude", "kimi", "gemini"] as const;
  const q = history.begin({ runId: "run", sites, text: "Question", tier: null, images: [] })!;
  for (const site of sites) history.result("run", { site, ok: true }, history.token(site));
  const pending = deferredSnapshot();
  const reads: string[] = [];
  const capture = new QuestionCaptureService(history, async (site, token) => {
    reads.push(site);
    if (site !== "gemini") await pending.promise;
    return { token, owned: true, text: site };
  });
  try {
    const leaving = capture.handoff(sites, 5000);
    const joining = capture.flush(["kimi"]);
    await new Promise(resolve => setImmediate(resolve));
    t.mock.timers.tick(2500);
    await Promise.all([leaving, joining]);
    history.cancel(sites);
    assert.deepEqual(reads, sites);
    assert.equal(db.questions.answers(q.id).find(a => a.site === "gemini")?.answerMarkdown, "gemini");
  } finally { capture.dispose(); pending.resolve({ token: "", owned: false }); db.close(); }
});

test("navigation flush waits for the active capture before the caller seals the answer", async () => {
  const { db, history, q, token } = fixture();
  const pending = deferredSnapshot();
  let reads = 0;
  const capture = new QuestionCaptureService(history, async () => { reads++; return pending.promise; });
  try {
    const tick = capture.tick();
    let flushed = false;
    const flush = capture.flush(["claude"]).then(() => { flushed = true; history.cancel(["claude"]); });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(flushed, false, "flush must not seal the record while its read is pending");
    pending.resolve({ token, owned: true, text: "Final captured text" });
    await Promise.all([tick, flush]);
    assert.equal(db.questions.answers(q.id)[0].answerMarkdown, "Final captured text");
    assert.equal(reads, 1, "joining a capture must not start an overlapping probe");
  } finally { capture.dispose(); pending.resolve({ token, owned: false }); db.close(); }
});

test("a nearly expired background probe cannot consume the retry's fresh evidence window", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { db, history, q, token } = fixture();
  const pending = deferredSnapshot();
  const deadlines: number[] = [];
  const capture = new QuestionCaptureService(history, async (_site, _token, until) => {
    deadlines.push(until);
    if (deadlines.length === 1) return pending.promise;
    return { token, owned: true, text: "Late answer", locate: "selector" };
  });
  try {
    const poll = capture.tick();
    t.mock.timers.tick(2450);
    const flush = capture.flush(["claude"]);
    t.mock.timers.tick(50);
    pending.resolve({ token, owned: false });
    await Promise.all([poll, flush]);
    assert.deepEqual(deadlines, [3500, 5950]);
    assert.equal(db.questions.answers(q.id)[0].answerMarkdown, "Late answer");
  } finally { capture.dispose(); db.close(); }
});

test("handoff joining a read started just before quiet expiry verifies the candidate after expiry", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { db, history, q, token } = fixture();
  const pending = deferredSnapshot();
  const final = { token, owned: true, text: "Final" };
  let reads = 0;
  const capture = new QuestionCaptureService(history, async () => ++reads === 1 ? pending.promise : final);
  try {
    history.complete("test-run", "claude");
    history.accept("claude", final, history.readMark());
    t.mock.timers.tick(SEAL_QUIET_MS - 100);
    const poll = capture.tick();
    t.mock.timers.tick(150);
    const flush = capture.flush(["claude"]);
    pending.resolve(final);
    await Promise.all([poll, flush]);
    assert.equal(db.questions.answers(q.id)[0].capture, "complete");
    assert.equal(reads, 2);
  } finally { capture.dispose(); db.close(); }
});

test("handoff obtains a fresh candidate when completion arrives during a background read", async () => {
  const { db, history, token } = fixture();
  const pending = deferredSnapshot();
  const slow = deferredSnapshot();
  const other = history.begin({ runId: "other", sites: ["kimi"], text: "Slow", tier: null, images: [] })!;
  history.result("other", { site: "kimi", ok: true }, history.token("kimi"));
  const capture = new QuestionCaptureService(history, async (site, current) => {
    if (site === "kimi") return slow.promise;
    if (!reads++) return pending.promise;
    return { token: current, owned: true, text: "Final" };
  });
  let reads = 0;
  try {
    const poll = capture.tick();
    capture.complete("test-run", "claude");
    const flush = capture.flush(["claude"]);
    pending.resolve({ token, owned: true, text: "Before completion" });
    await flush;
    assert.notEqual(history.handoffDelay(["claude"]), null);
    assert.equal(db.questions.answers(other.id)[0].answerMarkdown, null);
    slow.resolve({ token: history.token("kimi")!, owned: false });
    await poll;
  } finally { capture.dispose(); slow.resolve({ token: "", owned: false }); db.close(); }
});

test("starting another broadcast preserves an in-flight final snapshot before changing its token", async () => {
  const { db, history, q, token } = fixture();
  const pending = deferredSnapshot();
  const capture = new QuestionCaptureService(history, () => pending.promise);
  const request = { runId: "next", sites: ["claude" as const], text: "Next synthetic question", tier: null, images: [] };
  try {
    const tick = capture.tick();
    const preparing = capture.prepareRun(request, 44_000);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(history.token("claude"), token);
    pending.resolve({ token, owned: true, text: "Final captured text" });
    const { remaining, dispatch, settled } = await preparing;
    await tick;
    assert.deepEqual(dispatch, request);
    assert.deepEqual(settled, []);
    assert.equal(db.questions.answers(q.id)[0].answerMarkdown, "Final captured text");
    assert.notEqual(history.token("claude"), token);
    assert.ok(remaining > 0 && remaining <= 44_000);
  } finally { capture.dispose(); pending.resolve({ token, owned: false }); db.close(); }
});

test("local reset during the final flush prevents a late broadcast from starting", async () => {
  const { db, history, token } = fixture();
  const pending = deferredSnapshot();
  const capture = new QuestionCaptureService(history, () => pending.promise);
  try {
    const tick = capture.tick();
    const preparing = capture.prepareRun({ runId: "after-reset", sites: ["claude"],
      text: "Should not be sent", tier: null, images: [] }, 44_000);
    await new Promise(resolve => setImmediate(resolve));
    db.questions.invalidateLifecycle();
    pending.resolve({ token, owned: false });
    await assert.rejects(preparing, /cancelled/);
    await tick;
    assert.equal(db.questions.search().items.length, 1);
  } finally { capture.dispose(); pending.resolve({ token, owned: false }); db.close(); }
});

test("navigation flush is bounded even if an active reader never settles", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const { db, history } = fixture();
  const capture = new QuestionCaptureService(history, () => new Promise(() => {}));
  try {
    void capture.tick();
    let flushed = false;
    const flush = capture.flush(["claude"]).then(() => { flushed = true; });
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    assert.equal(flushed, false);
    t.mock.timers.tick(2499);
    await Promise.resolve();
    assert.equal(flushed, false);
    t.mock.timers.tick(1);
    await flush;
    assert.equal(flushed, true);
  } finally { capture.dispose(); db.close(); }
});

test("disposing an in-flight capture rejects its late body and does not restart polling", async () => {
  const { db, history, q, token } = fixture();
  const pending = deferredSnapshot();
  const capture = new QuestionCaptureService(history, () => pending.promise);
  try {
    const tick = capture.tick();
    capture.dispose();
    pending.resolve({ token, owned: true, text: "Late text" });
    await tick;
    assert.equal(db.questions.answers(q.id)[0].answerMarkdown, null);
    assert.deepEqual(history.targets(), []);
  } finally { capture.dispose(); db.close(); }
});

test("flush captures a new token introduced while the previous poll is pending", async () => {
  const { db, history, token } = fixture();
  const pending = deferredSnapshot();
  let reads = 0;
  const capture = new QuestionCaptureService(history, async (_site, currentToken) => {
    if (++reads === 1) return pending.promise;
    return { token: currentToken, owned: true, text: "New turn final text" };
  });
  try {
    const tick = capture.tick();
    const next = history.begin({ runId: "next", sites: ["claude"], text: "Next synthetic question", tier: null, images: [] })!;
    history.result("next", { site: "claude", ok: true }, history.token("claude"));
    const flush = capture.flush(["claude"]);
    pending.resolve({ token, owned: true, text: "Old turn late text" });
    await Promise.all([tick, flush]);
    history.cancel(["claude"]);
    assert.equal(db.questions.answers(next.id)[0].answerMarkdown, "New turn final text");
  } finally { capture.dispose(); pending.resolve({ token, owned: false }); db.close(); }
});

test("reclamation notification observes the persisted final answer", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const { db, history, q, token } = fixture();
  let checks = 0;
  const capture = new QuestionCaptureService(history,
    async () => ({ token, owned: true, text: "Final answer", generation: "complete" }),
    () => {
      checks++;
      if (!history.token("claude")) {
        const answer = db.questions.answers(q.id)[0];
        assert.equal(answer.answerMarkdown, "Final answer");
        assert.equal(answer.capture, "complete");
        assert.notEqual(answer.sealedAt, null);
      }
    });
  try {
    await capture.tick();
    assert.equal(history.token("claude") !== undefined, true, "a snapshot alone must not claim completion");
    history.complete("test-run", "claude");
    await capture.tick();
    assert.equal(history.token("claude") !== undefined, true, "the first confirmed read is only a seal candidate");
    // The candidate time follows the record's monotonic updatedAt, so it can trail the clock by a millisecond.
    t.mock.timers.tick(SEAL_QUIET_MS + 50);
    for (let i = 0; i < 2; i++) await capture.tick();
    assert.equal(checks, 4);
    assert.equal(history.token("claude"), undefined);
  } finally { capture.dispose(); db.close(); }
});

test("disposed capture does not request reclamation from a late result", async () => {
  const { db, history, token } = fixture();
  const pending = deferredSnapshot();
  let checks = 0;
  const capture = new QuestionCaptureService(history, () => pending.promise, () => { checks++; });
  try {
    const tick = capture.tick();
    capture.dispose();
    pending.resolve({ token, owned: true, text: "Late answer" });
    await tick;
    assert.equal(checks, 0);
  } finally { capture.dispose(); db.close(); }
});

test("unknown completion stays protected until the existing capture budget seals the saved body", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const { db, history, q, token } = fixture();
  let generating = true;
  const sealed: boolean[] = [];
  const capture = new QuestionCaptureService(history,
    async () => ({ token, owned: true, text: "Safely attributed answer", generation: generating ? "generating" : null }),
    () => { sealed.push(!history.token("claude")); });
  try {
    await capture.tick();
    generating = false;
    t.mock.timers.setTime(60_000);
    await capture.tick();
    assert.equal(history.token("claude"), token, "quiet text is not positive completion evidence");
    assert.deepEqual(sealed, [false, false]);
    t.mock.timers.setTime(901_010);
    await capture.tick();
    const answer = db.questions.answers(q.id)[0];
    assert.equal(answer.answerMarkdown, "Safely attributed answer");
    assert.equal(answer.capture, "unknown");
    assert.notEqual(answer.sealedAt, null);
    assert.deepEqual(sealed, [false, false, true]);
  } finally { capture.dispose(); db.close(); }
});

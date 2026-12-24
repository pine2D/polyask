import assert from "node:assert/strict";
import test from "node:test";

import { collectRunAnswer, CollectionService } from "../src/main/collection-service";
import { DesktopDatabase } from "../src/main/database";
import { QuestionHistoryService, SEAL_QUIET_MS } from "../src/main/question-history-service";
import { SITES } from "../src/main/sites";

function deferred<T>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((accept) => { resolve = accept; });
  return { promise, resolve };
}

test("run collection binds live text to the attempt, then uses its sealed copy after navigation", async () => {
  const db = DesktopDatabase.open(":memory:");
  let now = 1_000;
  const history = new QuestionHistoryService(db.questions, { deviceId: () => "local", now: () => now });
  const sites = ["claude", "kimi"] as const;
  const reads: string[] = [];
  const service = new CollectionService(SITES, async (site, _deadline, id) => id === null ? { text: "Manual" }
    : collectRunAnswer(history, id, site, async token => { reads.push(token); return { text: "Live" }; }));
  try {
    const request = { runId: "one", sites, text: "Question", tier: null, images: [] };
    service.beginRun("one", sites);
    const question = history.begin(request)!;
    const first = history.token("claude")!;
    history.result("one", { site: "claude", ok: true, code: "tier_unconfirmed",
      selection: { requested: "think", outcome: "unconfirmed" } }, first);
    history.result("one", { site: "kimi", ok: false, code: "submit_unconfirmed" }, history.token("kimi"));
    const results = await service.collect(sites, "one");
    assert.equal(results[0].text, "Live");
    assert.equal(results[0].observation?.selection.outcome, "unconfirmed");
    assert.equal(results[1].text, null);
    assert.deepEqual(reads, [first]);
    history.complete("one", "claude");
    const accept = () => history.accept("claude", { token: first, owned: true, text: "Final" }, history.readMark());
    accept(); now += SEAL_QUIET_MS + 20; accept();
    service.beginRun("one", ["kimi"]);
    history.begin({ ...request, sites: ["kimi"] });
    const second = history.token("kimi")!;
    history.result("one", { site: "kimi", ok: true }, second);
    const retried = await service.collect(sites, "one");
    assert.equal(retried[0].text, "Final");
    assert.equal(retried[0].observation?.attempt, 1);
    assert.equal(retried[1].text, "Live");
    assert.deepEqual(reads, [first, second]);
    history.accept("kimi", { token: second, owned: true, text: "Prefix", truncated: true, ended: true });
    const [partial] = await service.collect(["kimi"], "one");
    assert.equal(partial.text, "Prefix");
    assert.equal(partial.savedCapture, "partial");
    assert.equal(partial.code, "answer_truncated");
    history.delete(question.id);
    assert.deepEqual((await service.collect(sites, "one")).map(a => a.text), [null, null]);
    assert.deepEqual(reads, [first, second]);
    assert.equal((await service.collect(["claude"], null))[0].text, "Manual");
  } finally { db.close(); }
});

test("run collection retains the observed tier and rechecks saved text after a missing live read", async () => {
  const db = DesktopDatabase.open(":memory:");
  const history = new QuestionHistoryService(db.questions, { deviceId: () => "local" });
  try {
    const question = history.begin({ runId: "one", sites: ["claude", "kimi"], text: "Q", tier: null, images: [] })!;
    const token = history.token("claude")!;
    history.result("one", { site: "claude", ok: true,
      selection: { requested: "think", outcome: "mode_only", observed: "think" } }, token);
    history.result("one", { site: "kimi", ok: true }, history.token("kimi"));
    const read = async () => ({ text: "Owned", state: "fast" });
    assert.equal((await collectRunAnswer(history, "one", "kimi", read)).state, "fast");
    assert.equal((await collectRunAnswer(history, "one", "claude", read)).state, "think");
    const saved = await collectRunAnswer(history, "one", "claude", async () => {
      history.accept("claude", { token, owned: true, text: "Saved", generation: "generating" });
      return { code: "no_view" };
    });
    assert.equal(saved.text, "Saved");
    assert.equal(saved.savedCapture, "partial");
    assert.equal(saved.state, "think");
    const lost = await collectRunAnswer(history, "one", "claude", async () => { throw new Error("gone"); });
    assert.equal(lost.text, "Saved");
    const removed = await collectRunAnswer(history, "one", "claude", async () => {
      history.delete(question.id);
      return { text: "stale" };
    });
    assert.equal(removed.text, undefined);
  } finally { db.close(); }
});

test("a failed progress read cannot hide a sealed answer or make it stand in for a failed retry write", async () => {
  const db = DesktopDatabase.open(":memory:");
  const history = new QuestionHistoryService(db.questions, { deviceId: () => "local" });
  const request = { runId: "one", sites: ["claude", "kimi"] as const, text: "Q", tier: null, images: [] };
  try {
    history.begin(request);
    for (const site of request.sites) {
      const token = history.token(site)!;
      history.result("one", { site, ok: true }, token);
      history.accept(site, { token, owned: true, text: site, ended: true });
    }
    db.questions.runAnswerProgress = () => { throw Error("display failed"); };
    assert.equal(history.getRunProgress("one")?.state, "unavailable");
    assert.equal(history.collectionSource("one", "claude")?.answer.answerMarkdown, "claude");
    db.questions.putAnswer = () => { throw Error("write failed"); };
    assert.equal(history.begin({ ...request, sites: ["kimi"] }), null);
    assert.equal(history.collectionSource("one", "kimi"), null, "do not reuse the superseded answer");
    assert.equal(history.collectionSource("one", "claude")?.answer.answerMarkdown, "claude");
  } finally { db.close(); }
});

test("collection preserves product order and reports missing answers", async () => {
  const deadlines: number[] = [];
  const service = new CollectionService(
    SITES,
    async (site, deadline) => {
      deadlines.push(deadline);
      return site === "claude"
        ? { text: "Claude answer", state: "think" }
        : { code: "no_answer" };
    },
    () => 1_000
  );

  service.beginRun("run-1", ["kimi", "claude"]);
  const results = await service.collect(["kimi", "claude"], "run-1");

  assert.deepEqual(results.map((item) => item.site), ["claude", "kimi"]);
  assert.deepEqual(results.map((item) => item.host), ["claude.ai", "www.kimi.com"]);
  assert.equal(results[0].text, "Claude answer");
  assert.equal(results[0].state, "think");
  assert.equal(results[1].text, null);
  assert.equal(results[1].code, "no_answer");
  assert.deepEqual(deadlines, [9_000, 9_000]);
});

test("collection converts transport failures to stable codes without raw reasons", async () => {
  const service = new CollectionService(
    SITES,
    async () => { throw new Error("private adapter reason"); },
    () => 2_000
  );

  const [result] = await service.collect(["chatgpt"], null);

  assert.equal(result.text, null);
  assert.equal(result.code, "not_ready");
  assert.equal("reason" in result, false);
});

test("collection accepts only the active run and its selected sites", async () => {
  const service = new CollectionService(SITES, async () => ({ text: "answer" }));
  const grok = "grok" as import("../src/shared/contracts").SiteKey;

  service.beginRun("run-a", ["claude", "kimi", "gemini", "chatgpt", "deepseek"]);
  service.beginRun("run-a", ["kimi", "gemini"]);
  await service.collect(["claude", "gemini"], "run-a");
  await assert.rejects(() => service.collect([grok], "run-a"), /stale_run/);

  service.beginRun("run-b", [grok]);
  await assert.rejects(() => service.collect(["claude"], "run-a"), /stale_run/);
  service.clearRun();
  await assert.rejects(() => service.collect([grok], "run-b"), /stale_run/);
  await service.collect([grok], null);
});

test("an in-flight collection becomes stale when its run is cleared", async () => {
  const dispatched = deferred<void>();
  const answer = deferred<{ readonly text: string }>();
  const service = new CollectionService(SITES, async () => {
    dispatched.resolve();
    return answer.promise;
  });
  service.beginRun("run-clear", ["claude"]);

  const collecting = service.collect(["claude"], "run-clear");
  await dispatched.promise;
  service.clearRun();
  answer.resolve({ text: "late answer" });

  await assert.rejects(collecting, /stale_run/);
});

test("an in-flight collection becomes stale when another run starts", async () => {
  const dispatched = deferred<void>();
  const answer = deferred<{ readonly text: string }>();
  const service = new CollectionService(SITES, async () => {
    dispatched.resolve();
    return answer.promise;
  });
  service.beginRun("run-old", ["claude"]);

  const collecting = service.collect(["claude"], "run-old");
  await dispatched.promise;
  service.beginRun("run-new", ["kimi"]);
  answer.resolve({ text: "late answer" });

  await assert.rejects(collecting, /stale_run/);
});

test("an in-flight collection becomes stale when the same run id is rebuilt", async () => {
  const dispatched = deferred<void>();
  const answer = deferred<{ readonly text: string }>();
  const service = new CollectionService(SITES, async () => {
    dispatched.resolve();
    return answer.promise;
  });
  service.beginRun("run-rebuilt", ["claude", "kimi"]);

  const collecting = service.collect(["claude"], "run-rebuilt");
  await dispatched.promise;
  service.beginRun("run-rebuilt", ["kimi"]);
  answer.resolve({ text: "late answer" });

  await assert.rejects(collecting, /stale_run/);
  assert.deepEqual(await service.collect(["claude"], "run-rebuilt"), [{
    site: "claude",
    host: "claude.ai",
    label: "Claude",
    text: "late answer"
  }]);
});

test("the active run accepts every non-empty subset size from one through nine", async () => {
  const service = new CollectionService(SITES, async (site) => ({ text: `${site} answer` }));
  const sites = SITES.map((site) => site.key);
  service.beginRun("run-nine", sites);

  for (let count = 1; count <= sites.length; count += 1) {
    const subset = sites.slice(0, count);
    const results = await service.collect(subset, "run-nine");
    assert.deepEqual(results.map((result) => result.site), subset);
  }
});

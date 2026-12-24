import assert from "node:assert/strict";
import test from "node:test";
import { completeRun, failedRunSites, cancelledRunSites, uncertainRunSites, retryRequest } from "../src/renderer/broadcast-run";
import { BroadcastFlowState } from "../src/renderer/broadcast-flow-state";
import { BroadcastCoordinator } from "../src/main/broadcast";
import type { BroadcastRequest } from "../src/shared/protocol";

const request: BroadcastRequest = { runId: "frozen-retry", text: "Keep the original question 😀", tier: "think",
  sites: ["claude", "chatgpt", "kimi", "gemini", "deepseek"], images: [] };
const mixed = () => completeRun(request, [
  { site: "claude", ok: false, code: "composer_not_found" },
  { site: "chatgpt", ok: false, code: "cancelled" },
  { site: "kimi", ok: false, code: "submit_unconfirmed" },
  { site: "gemini", ok: false, code: "timeout" },
  { site: "deepseek", ok: false, code: "future_failure" }
]);

for (const budget of [44_000, 90_000]) test(`only pre-submit readiness evidence survives the ${budget}ms limit`, async () => {
  for (const code of ["not_ready", "composer_not_found"] as const) {
    let now = 0;
    const coordinator = new BroadcastCoordinator(() => now, async ms => { now += ms; });
    const one = { ...request, sites: ["claude" as const] };
    const results = await coordinator.send(one, async () => ({ ok: false, code }), budget);
    assert.equal(results[0].code, code);
    assert.deepEqual(retryRequest(completeRun(one, results))?.sites, ["claude"]);
    assert.ok(now >= budget - 500 && now <= budget);
    let calls = 0;
    const unclear = await coordinator.send(one, async () => {
      if (++calls === 1) return { ok: false, code };
      throw new Error("page detached during submit");
    }, budget);
    assert.equal(calls, 2);
    assert.equal(unclear[0].code, "submit_unconfirmed");
    assert.equal(retryRequest(completeRun(one, unclear)), null);
  }
});

for (const wake of [43_780, 60_000]) test(`a sleeping window keeps pre-submit evidence on wake at ${wake}ms`, async () => {
  let now = 0, calls = 0;
  const coordinator = new BroadcastCoordinator(() => now, async () => { now = wake; });
  const results = await coordinator.send({ ...request, sites: ["kimi"] }, async () => {
    calls++;
    if (calls > 1) return { ok: false, code: "submit_unconfirmed" };
    return { ok: false, code: "not_ready" };
  }, 44_000);
  assert.equal(calls, 1);
  assert.equal(results[0].code, "not_ready");
});

test("a partial retry interval leaves enough time to receive a readiness reply", async () => {
  let now = 0, shortest = Infinity;
  const coordinator = new BroadcastCoordinator(() => now, async ms => { now += ms; });
  const results = await coordinator.send({ ...request, sites: ["kimi"] }, async (_site, command) => {
    shortest = Math.min(shortest, command.deadline - now);
    return { ok: false, code: shortest <= 300 ? "submit_unconfirmed" : "composer_not_found" };
  }, 43_510);
  assert.ok(shortest > 300);
  assert.equal(results[0].code, "composer_not_found");
});

test("a contradictory success and readiness code never permits another dispatch", async () => {
  let calls = 0;
  const coordinator = new BroadcastCoordinator(() => 0, async () => {});
  const one = { ...request, sites: ["kimi" as const] };
  const results = await coordinator.send(one, async () => {
    calls++;
    return calls === 1 ? { ok: true, code: "not_ready" } : { ok: true };
  }, 44_000);
  assert.equal(calls, 1);
  assert.equal(results[0].ok, false);
  assert.deepEqual(uncertainRunSites(completeRun(one, results)), ["kimi"]);
});

test("default batch retry excludes uncertain, timed-out and unknown submissions", () => {
  assert.deepEqual(retryRequest(mixed()), { ...request, sites: ["claude"] });
  assert.deepEqual(failedRunSites(mixed()), ["claude"]);
  assert.deepEqual(cancelledRunSites(mixed()), ["chatgpt"]);
  assert.deepEqual(uncertainRunSites(mixed()), ["chatgpt", "kimi", "gemini", "deepseek"]);
});

test("a named uncertain site still requires a deliberate confirmation", () => {
  for (const site of ["chatgpt", "kimi", "gemini", "deepseek"] as const) assert.equal(retryRequest(mixed(), site), null);
});

test("explicit confirmed choices preserve the frozen payload and never expand the run", () => {
  const result = retryRequest(mixed(), ["kimi", "gemini", "doubao"], true);
  assert.deepEqual(result, { ...request, sites: ["kimi", "gemini"] });
  assert.equal(result?.images, request.images);
});

test("a successful late confirmation cannot be resent by an old confirmed selection", () => {
  const run = completeRun(request, [{ site: "kimi", ok: true, submissionEvidence: "message" }]);
  assert.equal(retryRequest(run, ["kimi"], true), null);
});

test("missing results and absent codes need explicit choices, even with a confirmation flag", () => {
  const run = completeRun(request, [{ site: "claude", ok: false }]);
  assert.deepEqual(uncertainRunSites(run), request.sites);
  assert.equal(retryRequest(run), null);
  assert.equal(retryRequest(run, undefined, true), null);
  assert.deepEqual(retryRequest(run, ["claude", "claude", "kimi"], true)?.sites, ["claude", "kimi"]);
});

test('positive sent evidence received before the reply removes every uncertain outcome', () => {
  for (const result of [undefined, {site:'kimi',ok:false,code:'timeout'},
    {site:'kimi',ok:false,code:'future_failure'}, {site:'kimi',ok:false}] as const) {
    const state = new BroadcastFlowState(), operation = state.begin(true)!;
    state.acceptSubmission('kimi', {runId:request.runId,state:'sent'});
    state.commit(operation, completeRun(request, result ? [result] : []));
    state.settle(operation);
    assert.equal(state.run!.results.get('kimi')?.ok, true);
    assert.equal(retryRequest(state.run!, ['kimi'], true), null);
  }
});

test('late positive evidence ignores unrelated scope and upgrades uncertain cancellation', () => {
  const state = new BroadcastFlowState(), operation = state.begin(true)!;
  state.commit(operation, mixed()); state.settle(operation);
  assert.equal(state.acceptSubmission('kimi', {runId:'older',state:'sent'}), false);
  assert.equal(state.acceptSubmission('doubao', {runId:request.runId,state:'sent'}), false);
  assert.equal(state.acceptSubmission('claude', {runId:request.runId,state:'sent'}), false);
  assert.equal(state.acceptSubmission('chatgpt', {runId:request.runId,state:'sent'}), true);
  assert.deepEqual(failedRunSites(state.run!), ['claude']);
  assert.deepEqual(cancelledRunSites(state.run!), []);
});

test('cached sent status preserves its actual evidence and tier warning', () => {
  const state = new BroadcastFlowState(), operation = state.begin(true)!;
  state.acceptSubmission('kimi', { runId: request.runId, state: 'sent', submissionEvidence: 'composer',
    selection: { requested: 'think', outcome: 'unconfirmed' } });
  state.commit(operation, completeRun(request, [])); state.settle(operation);
  assert.deepEqual(state.run!.results.get('kimi'), { site: 'kimi', ok: true, submissionEvidence: 'composer',
    selection: { requested: 'think', outcome: 'unconfirmed' }, code: 'tier_unconfirmed' });
});

test('late sent status without new metadata retains the saved tier and evidence', () => {
  const state = new BroadcastFlowState(), operation = state.begin(true)!;
  state.commit(operation, completeRun(request, [{ site: 'kimi', ok: false, code: 'timeout',
    submissionEvidence: 'composer', selection: { requested: 'think', outcome: 'mode_only', observed: 'think' } }]));
  state.settle(operation);
  assert.equal(state.acceptSubmission('kimi', { runId: request.runId, state: 'sent' }), true);
  assert.deepEqual(state.run!.results.get('kimi'), { site: 'kimi', ok: true, submissionEvidence: 'composer',
    selection: { requested: 'think', outcome: 'mode_only', observed: 'think' } });
});

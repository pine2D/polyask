import assert from "node:assert/strict";
import test from "node:test";
import type { WebContents } from "electron";
import { SiteCommandChannel } from "../src/main/site-command-channel";
import type { SiteCommandEnvelope, SubmitSiteCommand } from "../src/shared/protocol";

const command = (): SubmitSiteCommand => ({
  source: "AMS", cmd: "submitPrompt", text: "fixture", tier: "think", images: [], deadline: Date.now() + 5000
});

test("取消先终止站点执行上下文，迟到的切档及发送回包不能恢复任务", async () => {
  const channel = new SiteCommandChannel(), controller = new AbortController();
  const events: string[] = [];
  let envelope: SiteCommandEnvelope | undefined;
  const contents = { id: 7, send(_name: string, value: SiteCommandEnvelope) { envelope = value; events.push("dispatch"); } } as WebContents;
  const pending = channel.send(contents, command(), {
    timeoutResult: { ok: false, code: "submit_unconfirmed" }, signal: controller.signal,
    onAbort: () => { events.push("destroy-context"); }
  }).then(result => { events.push("settled"); return result; });
  controller.abort();
  assert.deepEqual(await pending, { ok: false, code: "cancelled" });
  assert.deepEqual(events, ["dispatch", "destroy-context", "settled"]);
  assert.ok(envelope);
  channel.receive(contents, { requestId: envelope.requestId, result: {
    ok: true, selection: { requested: "think", outcome: "mode_only", observed: "think" }
  } });
  assert.deepEqual(await pending, { ok: false, code: "cancelled" });
  channel.dispose();
});

test("站点派发同步失败后取消同轮其他站，不应再重载该站", async () => {
  const channel = new SiteCommandChannel(), controller = new AbortController();
  const contents = { id: 7, send() { throw new Error("view closed"); } } as unknown as WebContents;
  let replacements = 0;
  try {
    const result = await channel.send(contents, command(), {
      timeoutResult: { ok: false, code: "submit_unconfirmed" }, signal: controller.signal,
      onAbort: () => { replacements++; }
    }).catch(() => null);
    controller.abort();
    assert.equal(replacements, 0);
    assert.deepEqual(result, { ok: false, code: "submit_unconfirmed" });
  } finally { channel.dispose(); }
});

test("排队期间已取消的任务不向站点发送任何动作", async () => {
  const channel = new SiteCommandChannel(), controller = new AbortController();
  controller.abort();
  let calls = 0;
  const contents = { id: 8, send() { calls++; } } as unknown as WebContents;
  assert.deepEqual(await channel.send(contents, command(), {
    timeoutResult: { ok: false, code: "submit_unconfirmed" }, signal: controller.signal
  }), { ok: false, code: "cancelled" });
  assert.equal(calls, 0);
  channel.dispose();
});

test('experimental wake completes before a mutating command is dispatched', async () => {
  const { observeSiteCommands } = await import('../src/main/site-command-activity');
  const events: string[] = [];
  const stop = observeSiteCommands(id => { if (id === 71) events.push('wake-all'); });
  const channel = new SiteCommandChannel();
  const contents = { id: 71, send() { events.push('dispatch'); } } as unknown as WebContents;
  const pending = channel.send(contents, command(), { timeoutResult: { ok: false, code: 'timeout' } });
  assert.deepEqual(events, ['wake-all', 'dispatch']); channel.dispose(); await pending; stop();
});
test('read-only generation probes do not wake the experimental window', async () => {
  const { observeSiteCommands } = await import('../src/main/site-command-activity');
  let wakes = 0;
  const stop = observeSiteCommands(id => { if (id === 72) wakes++; });
  const channel = new SiteCommandChannel();
  const contents = { id: 72, send() {} } as unknown as WebContents;
  const pending = channel.send(contents, { source: 'AMS', cmd: 'generation', runId: 'fixture', deadline: Date.now() + 1000 }, { timeoutResult: { state: null } });
  assert.equal(wakes, 0); channel.dispose(); await pending; stop();
});

test('immediate tier mutations wake experimental background views too', async () => {
  const { observeSiteCommands } = await import('../src/main/site-command-activity');
  let wakes = 0;
  const stop = observeSiteCommands(id => { if (id === 73) wakes++; });
  const channel = new SiteCommandChannel();
  const contents = { id: 73, send() {} } as unknown as WebContents;
  const pending = channel.send(contents, { source: 'AMS', cmd: 'setTier', tier: 'think', deadline: Date.now() + 1000 },
    { timeoutResult: { ok: false, code: 'timeout' } });
  assert.equal(wakes, 1); channel.dispose(); await pending; stop();
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { act } from 'react';
import { useBroadcastFlow } from '../src/renderer/use-broadcast-flow';
import { setShellApi } from '../src/renderer/shell-api';
import type { BroadcastRequest, SiteRunResult } from '../src/shared/protocol';
import type { SiteKey } from '../src/shared/contracts';
import { mountDom } from './ui/dom-harness';

const noop = () => undefined;
async function probe(announce: (cancelled: boolean) => void = noop) {
  let flow!: ReturnType<typeof useBroadcastFlow>;
  function Probe() { flow = useBroadcastFlow(announce, noop, noop, noop); return <output>{flow.runId}</output>; }
  const h = await mountDom(<Probe />);
  return { ...h, current: () => flow };
}
test('a dispatched run exposes its frozen identity and full scope before the submission reply', async () => {
  let request!: BroadcastRequest, finish!: (value: SiteRunResult[]) => void;
  setShellApi({ broadcast: (value: BroadcastRequest) => { request = value; return new Promise(resolve => { finish = resolve; }); }, cancel: noop } as any);
  const h = await probe();
  try {
    const sites: SiteKey[] = ['claude', 'kimi']; let sending!: Promise<unknown>;
    await act(async () => { sending = h.current().send({ text: 'Question', tier: null, sites, images: [] }); });
    sites.push('gemini');
    assert.equal(h.current().runId, request.runId);
    assert.deepEqual((h.current() as any).activeSites, ['claude', 'kimi']);
    await act(async () => h.current().cancel());
    assert.equal(h.current().runId, request.runId, 'cancelled dispatch still has an uncertain current identity');
    await act(async () => { finish([]); await sending; });
  } finally { await h.close(); setShellApi(null); }
});
for (const cancelled of [true, false]) test(`rejected preparation releases pending progress, cancelled=${cancelled}`, async () => {
  let reject!: (error: Error) => void;
  setShellApi({ broadcast: () => new Promise((_, fail) => { reject = fail; }), cancel: noop } as any);
  const announcements: boolean[] = [];
  const h = await probe(value => announcements.push(value));
  try {
    let sending!: Promise<unknown>;
    let cleared = false;
    await act(async () => { sending = h.current().send({ text: 'Keep', tier: null, sites: ['kimi'], images: [] },
      () => { cleared = true; }); });
    if (cancelled) await act(async () => h.current().cancel());
    await act(async () => {
      reject(new Error("Error invoking remote method 'polyask:broadcast': Error: " + (cancelled ? 'cancelled' : 'operation_busy')));
      await sending;
    });
    assert.equal(h.current().runState, 'idle');
    assert.equal(h.current().runId, null);
    assert.deepEqual(h.current().activeSites, []);
    assert.deepEqual(announcements, [cancelled]);
    assert.equal(cleared, false);
  } finally { await h.close(); setShellApi(null); }
});
test('a rejected follow-up retains prior retries and accepts late evidence without clearing the new draft', async () => {
  let reject!: (error: Error) => void;
  setShellApi({ broadcast: (request: BroadcastRequest) => request.text === 'First'
    ? Promise.resolve([{ site: 'claude', ok: false, code: 'submit_unconfirmed' },
      { site: 'kimi', ok: false, code: 'inject_failed' }])
    : new Promise((_, fail) => { reject = fail; }) } as any);
  const h = await probe();
  try {
    await act(async () => { await h.current().send({ text: 'First', tier: null, sites: ['claude', 'kimi'], images: [] }); });
    const runId = h.current().runId!;
    let sending!: Promise<unknown>, cleared = false;
    await act(async () => { sending = h.current().send({ text: 'Next', tier: null, sites: ['gemini'], images: [] },
      () => { cleared = true; }); });
    await act(async () => h.current().acceptStatus({ site: 'claude', phase: 'submitted', submission: { runId, state: 'sent' } }));
    assert.deepEqual(h.current().activeSites, ['gemini']);
    assert.deepEqual(h.current().retrySites, []);
    await act(async () => { reject(new Error('operation_busy')); await sending; });
    assert.equal(h.current().runId, runId);
    assert.deepEqual(h.current().activeSites, ['claude', 'kimi']);
    assert.deepEqual(h.current().retrySites, ['kimi']);
    assert.equal(cleared, false);
  } finally { await h.close(); setShellApi(null); }
});
test('explicit invalidation drops run identity and a late reply cannot restore it', async () => {
  let finish!: (value: SiteRunResult[]) => void;
  setShellApi({ broadcast: () => new Promise(resolve => { finish = resolve; }) } as any);
  const h = await probe();
  try {
    let sending!: Promise<unknown>;
    await act(async () => { sending = h.current().send({ text: 'Question', tier: null, sites: ['kimi'], images: [] }); });
    await act(async () => h.current().invalidate());
    assert.equal(h.current().runId, null); assert.deepEqual((h.current() as any).activeSites, []);
    await act(async () => { finish([{ site: 'kimi', ok: true }]); await sending; });
    assert.equal(h.current().runId, null); assert.deepEqual((h.current() as any).activeSites, []);
  } finally { await h.close(); setShellApi(null); }
});
test('same-run retry replaces only its target attempt without shrinking the visible run scope', async () => {
  const requests: BroadcastRequest[] = [];
  let finish!: (value: SiteRunResult[]) => void;
  setShellApi({ broadcast: (request: BroadcastRequest) => {
    requests.push(request);
    return requests.length === 1 ? Promise.resolve([{ site: 'claude', ok: true }, { site: 'kimi', ok: false, code: 'composer_not_found' }])
      : new Promise(resolve => { finish = resolve; });
  } } as any);
  const h = await probe();
  try {
    await act(async () => { await h.current().send({ text: 'Question', tier: null, sites: ['claude', 'kimi'], images: [] }); });
    let retrying!: Promise<unknown>;
    await act(async () => { retrying = h.current().retry('kimi'); });
    assert.equal(h.current().runId, requests[0].runId);
    assert.deepEqual(requests[1].sites, ['kimi']); assert.deepEqual((h.current() as any).activeSites, ['claude', 'kimi']);
    await act(async () => { finish([{ site: 'kimi', ok: true }]); await retrying; });
    assert.deepEqual((h.current() as any).activeSites, ['claude', 'kimi']);
  } finally { await h.close(); setShellApi(null); }
});

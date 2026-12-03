import assert from 'node:assert/strict';
import test from 'node:test';

import type { SiteKey } from '../src/shared/contracts';
import { OperationGate } from '../src/shared/operation-gate';
import type { WorkspaceState } from '../src/shared/workspace';
import { SitePageService } from '../src/main/site-page-service';
import { sitePageCloseReason, type SitePageProtection } from '../src/main/view-reclamation';
import { readSource } from './fixtures';

function batchFixture() {
  let state: WorkspaceState = {
    selectedSites: ['claude', 'chatgpt', 'deepseek', 'kimi', 'chatglm'],
    participatingSites: ['claude', 'chatgpt'],
    groups: [],
    tier: null
  };
  const ids = new Map<SiteKey, number | null>([
    ['claude', 11], ['chatgpt', 12], ['deepseek', 13], ['kimi', 14], ['chatglm', 15]
  ]);
  const protections = new Map<SiteKey, SitePageProtection>();
  let writes = 0, publishes = 0, releases = 0;
  const gate = new OperationGate();
  const defaultProtection: SitePageProtection = {
    phase: 'ready', capturePending: false, observationEnded: false, navigating: false
  };
  const service = new SitePageService({
    gate,
    identity: site => ids.get(site) ?? null,
    closeReason: site => sitePageCloseReason(protections.get(site) ?? defaultProtection),
    workspace: {
      getState: () => state,
      setSelection: sites => {
        writes++;
        const opened = new Set(sites);
        state = {
          ...state,
          selectedSites: [...sites],
          participatingSites: (state.participatingSites ?? state.selectedSites).filter(site => opened.has(site))
        };
        return state;
      }
    },
    publish: () => { publishes++; return state; },
    release: () => {
      releases++;
      for (const site of ids.keys()) {
        if (!state.selectedSites.includes(site)) ids.set(site, null);
      }
    }
  });
  return {
    service,
    gate,
    state: () => state,
    setState: (patch: Partial<WorkspaceState>) => { state = { ...state, ...patch }; },
    setIdentity: (site: SiteKey, id: number | null) => { ids.set(site, id); },
    protect: (site: SiteKey, patch: Partial<SitePageProtection>) => {
      protections.set(site, { ...defaultProtection, ...patch });
    },
    counts: () => [writes, publishes, releases]
  };
}

test('batch preview lists only opened non-participating sites read-only and atomic close writes/publishes/releases once', async () => {
  const h = batchFixture();
  h.protect('chatglm', { navigating: true });
  const previews = h.service.previewBatch();
  assert.deepEqual(previews, [
    { site: 'deepseek', contentsId: 13, reason: null },
    { site: 'kimi', contentsId: 14, reason: null },
    { site: 'chatglm', contentsId: 15, reason: 'navigating' }
  ]);
  assert.deepEqual(h.counts(), [0, 0, 0]);

  // User keeps deepseek unchecked and closes only kimi + chatglm (chatglm still navigating -> skipped).
  const result = await h.service.closeBatch({
    targets: [{ site: 'kimi', contentsId: 14 }, { site: 'chatglm', contentsId: 15 }],
    confirmed: true
  });
  assert.equal(result.state, 'completed');
  if (result.state === 'completed') {
    assert.deepEqual(result.closed, ['kimi']);
    assert.deepEqual(result.skipped, [{ site: 'chatglm', reason: 'navigating' }]);
    assert.deepEqual(result.workspace.selectedSites, ['claude', 'chatgpt', 'deepseek', 'chatglm']);
  }
  assert.deepEqual(h.counts(), [1, 1, 1], 'single atomic persistence, publish, and explicit view release');
});

test('batch close rechecks Drive re-participation, contents replacement, and protection inside the operation gate', async () => {
  const h = batchFixture();
  // Simulate Drive sync re-enabling participation on deepseek, page recreation on kimi, and closing chatglm.
  h.setState({ participatingSites: ['claude', 'chatgpt', 'deepseek'] });
  h.setIdentity('kimi', 99);
  const result = await h.service.closeBatch({
    targets: [
      { site: 'deepseek', contentsId: 13 },
      { site: 'kimi', contentsId: 14 },
      { site: 'chatglm', contentsId: 15 }
    ],
    confirmed: true
  });
  assert.equal(result.state, 'completed');
  if (result.state === 'completed') {
    assert.deepEqual(result.closed, ['chatglm']);
    assert.deepEqual(result.skipped, [
      { site: 'deepseek', reason: 'participating' },
      { site: 'kimi', reason: 'page_changed' }
    ]);
    assert.deepEqual(result.workspace.selectedSites, ['claude', 'chatgpt', 'deepseek', 'kimi']);
  }
  assert.deepEqual(h.counts(), [1, 1, 1]);
});

test('batch close skips persistence when every requested target becomes ineligible and respects OperationGate busy', async () => {
  const h = batchFixture();
  h.setState({ participatingSites: ['claude', 'chatgpt', 'deepseek'] });
  const unchanged = await h.service.closeBatch({
    targets: [{ site: 'deepseek', contentsId: 13 }],
    confirmed: true
  });
  assert.equal(unchanged.state, 'completed');
  if (unchanged.state === 'completed') {
    assert.deepEqual(unchanged.closed, []);
    assert.deepEqual(unchanged.skipped, [{ site: 'deepseek', reason: 'participating' }]);
  }
  assert.deepEqual(h.counts(), [0, 0, 0]);

  let releaseGate!: () => void;
  const active = h.gate.run(() => new Promise<void>(resolve => { releaseGate = resolve; }));
  assert.deepEqual(await h.service.closeBatch({
    targets: [{ site: 'kimi', contentsId: 14 }],
    confirmed: true
  }), { state: 'blocked', reason: 'operation_busy' });
  releaseGate();
  await active;
});

test('batch close rejects malformed payloads strictly and view-manager guards active reloads', async () => {
  const h = batchFixture();
  for (const invalid of [
    null,
    {},
    { targets: [], confirmed: true },
    { targets: [{ site: 'kimi', contentsId: 14 }], confirmed: false },
    { targets: [{ site: 'kimi', contentsId: 14 }, { site: 'kimi', contentsId: 14 }], confirmed: true },
    { targets: [{ site: 'unknown', contentsId: 14 }], confirmed: true },
    { targets: [{ site: 'kimi', contentsId: 0 }], confirmed: true }
  ]) {
    await assert.rejects(h.service.closeBatch(invalid), /invalid_site_page_close/);
  }
  assert.deepEqual(h.counts(), [0, 0, 0]);

  const vm = readSource('src/main/view-manager.ts');
  assert.match(vm, /this\.historyAccess\.navigating\(site\)\s*\|\|\s*this\.historyAccess\.reloads\.watching\(site\)/);
});

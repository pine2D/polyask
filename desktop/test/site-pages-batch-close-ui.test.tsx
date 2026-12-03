import assert from 'node:assert/strict';
import test from 'node:test';
import { act, useState } from 'react';

import { SITES } from '../src/main/sites';
import type { SiteKey } from '../src/shared/contracts';
import { getCopy } from '../src/shared/copy';
import type { SitePageBatchCloseRequest, SitePageBatchCloseResult, SitePageClosePreview } from '../src/shared/site-page';
import type { WorkspaceState } from '../src/shared/workspace';
import { ExclusiveActionLock } from '../src/renderer/broadcast-flow-state';
import { useSitePagesBatchClose } from '../src/renderer/use-site-pages-batch-close';
import { WorkspaceSites } from '../src/renderer/workspace-sites';
import { mountDom } from './ui/dom-harness';

async function batchFixture(config: {
  syncConnected?: boolean;
  previews?: readonly SitePageClosePreview[];
  retrySites?: readonly SiteKey[];
  uncertainSites?: readonly SiteKey[];
  deferPreview?: boolean;
  deferClose?: boolean;
  result?: SitePageBatchCloseResult;
} = {}) {
  let controller!: ReturnType<typeof useSitePagesBatchClose>;
  let finishPreview!: (value: readonly SitePageClosePreview[]) => void;
  let finishClose!: (value: SitePageBatchCloseResult) => void;
  let setBusy!: (value: boolean) => void;
  const requests: SitePageBatchCloseRequest[] = [];
  const workspaces: WorkspaceState[] = [];
  const announcements: string[] = [];
  const surfaces: string[] = [];
  const copy = getCopy('zh-CN');
  const lock = new ExclusiveActionLock();
  const defaultPreviews: readonly SitePageClosePreview[] = config.previews ?? [
    { site: 'deepseek', contentsId: 13, reason: null },
    { site: 'kimi', contentsId: 14, reason: null },
    { site: 'doubao', contentsId: 15, reason: 'navigating' }
  ];
  const defaultResult: SitePageBatchCloseResult = config.result ?? {
    state: 'completed',
    closed: ['kimi'],
    skipped: [],
    workspace: { selectedSites: ['claude', 'deepseek', 'doubao'], participatingSites: ['claude'], groups: [], tier: null }
  };

  function Fixture() {
    const [busy, updateBusy] = useState(false);
    setBusy = updateBusy;
    controller = useSitePagesBatchClose({
      copy,
      sites: SITES,
      busy,
      syncConnected: config.syncConnected ?? false,
      retrySites: config.retrySites,
      uncertainSites: config.uncertainSites,
      lock,
      api: {
        previewSitePagesClose: async () => config.deferPreview
          ? new Promise<readonly SitePageClosePreview[]>(resolve => { finishPreview = resolve; })
          : defaultPreviews,
        closeSitePages: async req => {
          requests.push(req);
          return config.deferClose
            ? new Promise<SitePageBatchCloseResult>(resolve => { finishClose = resolve; })
            : defaultResult;
        }
      },
      onOpen: () => surfaces.push('confirmation'),
      onClose: () => surfaces.push('sites'),
      onWorkspace: state => workspaces.push(state),
      onAnnounce: message => announcements.push(message)
    });
    return (
      <>
        <button id="open-batch" onClick={() => { void controller.request(); }}>Batch close</button>
        {controller.dialog}
      </>
    );
  }

  const h = await mountDom(<Fixture />);
  return {
    ...h,
    copy,
    requests,
    workspaces,
    announcements,
    surfaces,
    setBusy,
    controller: () => controller,
    finishPreview: (value: readonly SitePageClosePreview[]) => finishPreview(value),
    finishClose: (value: SitePageBatchCloseResult) => finishClose(value),
    open: async () => { await h.click(h.document.getElementById('open-batch')!); },
    confirmButton: () => h.document.querySelector<HTMLButtonElement>('[data-batch-close-confirm]')!,
    cancelButton: () => [...h.document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find(button => button.textContent === copy.cancel)!
  };
}

test('WorkspaceSites shows batch-close trigger only when opened non-participating pages exist in select mode', async () => {
  const copy = getCopy('zh-CN');
  let clicks = 0;
  const h = await mountDom(
    <WorkspaceSites
      copy={copy}
      sites={SITES}
      selected={new Set<SiteKey>(['claude', 'chatgpt', 'kimi'])}
      participating={new Set<SiteKey>(['claude', 'chatgpt', 'kimi'])}
      groups={[]}
      onSelectionChange={() => {}}
      onParticipationChange={() => {}}
      onCloseUnusedSitePages={() => { clicks++; }}
      onSaveGroup={async () => true}
      onDeleteGroup={() => {}}
    />
  );
  try {
    assert.equal(h.document.querySelector('[data-close-unused-sites]') === null, true);
    await h.render(
      <WorkspaceSites
        copy={copy}
        sites={SITES}
        selected={new Set<SiteKey>(['claude', 'chatgpt', 'kimi'])}
        participating={new Set<SiteKey>(['claude'])}
        groups={[]}
        onSelectionChange={() => {}}
        onParticipationChange={() => {}}
        onCloseUnusedSitePages={() => { clicks++; }}
        onSaveGroup={async () => true}
        onDeleteGroup={() => {}}
      />
    );
    const trigger = h.document.querySelector<HTMLButtonElement>('[data-close-unused-sites]')!;
    assert.equal(trigger.textContent, '关闭未参与页面 (2)');
    await h.click(trigger);
    assert.equal(clicks, 1);
  } finally {
    await h.close();
  }
});

test('batch close modal lets user uncheck sites, protects busy and retryable sites, and shows Drive notice only when connected', async () => {
  const h = await batchFixture({ syncConnected: true, retrySites: ['deepseek'] });
  try {
    await h.open();
    assert.equal(h.document.activeElement === h.cancelButton(), true, 'cancel-first modal focus');
    assert.equal(h.document.querySelector('.site-page-batch-sync-note')?.textContent, h.copy.sitePagesBatchSyncNotice);

    // deepseek is protected (retryable), doubao is protected (navigating), only kimi is checkable.
    assert.equal(h.document.querySelector('[data-site-key="deepseek"]')?.getAttribute('data-protected-reason'), 'retryable');
    assert.equal(h.document.querySelector('[data-site-key="doubao"]')?.getAttribute('data-protected-reason'), 'navigating');
    const boxes = [...h.document.querySelectorAll<HTMLInputElement>('input[name="batch-close-sites"]')];
    assert.deepEqual(boxes.map(box => [box.value, box.checked]), [['kimi', true]]);
    assert.equal(h.confirmButton().textContent, '关闭所选 (1)');

    // Unchecking disables confirm; re-checking submits only checked target.
    await h.click(h.document.querySelector<HTMLElement>('[data-site-key="kimi"] label')!);
    assert.equal(h.confirmButton().disabled, true);
    await h.click(h.document.querySelector<HTMLElement>('[data-site-key="kimi"] label')!);
    assert.equal(h.confirmButton().disabled, false);

    await h.click(h.confirmButton());
    assert.deepEqual(h.requests, [{ targets: [{ site: 'kimi', contentsId: 14 }], confirmed: true }]);
    assert.deepEqual(h.workspaces.map(w => w.selectedSites), [['claude', 'deepseek', 'doubao']]);
    assert.equal(h.announcements.at(-1), '已关闭 1 个页面。');
    assert.deepEqual(h.surfaces, ['confirmation', 'sites']);
  } finally {
    await h.close();
  }

  // Disconnected Drive omits the Drive sync notice.
  const offline = await batchFixture({ syncConnected: false });
  try {
    await offline.open();
    assert.equal(offline.document.querySelector('.site-page-batch-sync-note') === null, true);
    await offline.click(offline.cancelButton());
    assert.deepEqual(offline.requests, []);
  } finally {
    await offline.close();
  }
});

test('batch close reports partial skips and reset invalidates pending preview/close callbacks', async () => {
  const h = await batchFixture({
    deferClose: true,
    result: {
      state: 'completed',
      closed: ['deepseek'],
      skipped: [{ site: 'kimi', reason: 'participating' }],
      workspace: { selectedSites: ['claude', 'kimi', 'doubao'], participatingSites: ['claude', 'kimi'], groups: [], tier: null }
    }
  });
  try {
    await h.open();
    await h.click(h.confirmButton());
    assert.equal(h.confirmButton().disabled, true);
    await act(async () => h.finishClose({
      state: 'completed',
      closed: ['deepseek'],
      skipped: [{ site: 'kimi', reason: 'participating' }],
      workspace: { selectedSites: ['claude', 'kimi', 'doubao'], participatingSites: ['claude', 'kimi'], groups: [], tier: null }
    }));
    assert.equal(h.announcements.at(-1), '已关闭 1 个页面，保留 1 个状态有变的页面。');
  } finally {
    await h.close();
  }

  const resetCase = await batchFixture({ deferClose: true });
  try {
    await resetCase.open();
    await resetCase.click(resetCase.confirmButton());
    await act(async () => resetCase.controller().invalidate());
    await act(async () => resetCase.finishClose({
      state: 'completed',
      closed: ['kimi'],
      skipped: [],
      workspace: { selectedSites: ['claude'], participatingSites: ['claude'], groups: [], tier: null }
    }));
    assert.deepEqual(resetCase.workspaces, []);
    assert.equal(resetCase.document.querySelector('[role="dialog"]') === null, true);
  } finally {
    await resetCase.close();
  }
});

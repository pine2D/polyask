import { withFolderPages } from './ui/library-page-api';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import test from 'node:test';
import type { FolderContent, FolderFilters } from '../src/shared/task-folder';
import { setShellApi } from '../src/renderer/shell-api';
import { mountDom } from './ui/dom-harness';
import { button, copy, folder, record, readerTitle, sessionFixture, waitForInitial, waitForQuery, workspace } from './ui/library-test-host';

const content: FolderContent = { kind: 'archive', record };
function api(search: (filters: FolderFilters) => Promise<readonly FolderContent[]> = async () => [content]) {
  const records = new Map([[record.id, record]]);
  setShellApi(withFolderPages({ listFolders: async () => [folder], listArchiveTags: async () => ['research'],
    searchFolderContents: async (filters: FolderFilters) => {
      const items = await search(filters);
      for (const item of items) if (item.kind === 'archive') records.set(item.record.id, item.record);
      return items;
    }, getArchive: async (id: string) => records.get(id) ?? null }) as any);
}

test('typing keeps the previous rows until search starts and disables stale record actions', async () => {
  const queries: string[] = [];
  let finish!: (items: readonly FolderContent[]) => void;
  api(async filters => {
    queries.push(filters.query ?? '');
    return filters.query ? new Promise(resolve => { finish = resolve; }) : [content];
  });
  const h = await mountDom(workspace({ preferredId: null }));
  try {
    await waitForInitial();
    await h.click(button(h.document, '[data-action="library-multi-select"]'));
    await h.click(h.document.querySelector<HTMLInputElement>('.library-row-check input')!);
    const row = () => h.document.querySelector<HTMLButtonElement>('[data-action="library-open-item"]');
    const search = h.document.querySelector<HTMLInputElement>('[name="library-search"]')!;
    assert.equal(row()?.disabled, false);
    await h.input(search, 's');
    await h.input(search, 'sky');
    assert.deepEqual(queries, ['']);
    assert.equal(row()?.disabled, true, 'previous rows stay visible and inert during debounce');
    assert.equal(h.document.querySelector<HTMLInputElement>('.library-row-check input')?.disabled, true);
    assert.equal(button(h.document, '[data-action="library-bulk-export"]').disabled, true);
    assert.equal(search.disabled, false);
    assert.equal(h.document.querySelector('.archive-list [role="status"]') === null, true);
    await waitForQuery();
    assert.deepEqual(queries, ['', 'sky']);
    assert.equal(h.document.querySelector('.archive-list [role="status"]')?.textContent, copy.archiveLoading);
    await act(async () => finish([content]));
    assert.equal(row()?.disabled, false);
    assert.equal(button(h.document, '[data-action="library-bulk-export"]').disabled, false);
  } finally { await h.close(); setShellApi(null); }
});

test('a new search clears the previous load error immediately and retains the last empty scope', async () => {
  api(async filters => {
    if (filters.query === 'old') throw Error('fixture_search_failed');
    return [];
  });
  const h = await mountDom(workspace({ preferredId: null }));
  try {
    await waitForInitial();
    const search = h.document.querySelector<HTMLInputElement>('[name="library-search"]')!;
    const initialEmpty = h.document.querySelector('.archive-list .library-empty')?.textContent;
    const initialTitle = h.document.querySelector('.library-welcome h1')?.textContent;
    await h.input(search, 'old'); await waitForQuery();
    assert.ok(h.document.querySelector('.archive-status')?.textContent?.includes(copy.folderLoadFailed));
    await h.input(search, 'new');
    assert.equal(h.document.querySelector('.archive-status') === null, true);
    assert.equal(h.document.querySelector('.archive-list .library-empty')?.textContent, initialEmpty);
    assert.equal(h.document.querySelector('.library-welcome h1')?.textContent, initialTitle);
    await waitForQuery();
    assert.equal(h.document.querySelector('.library-welcome h1')?.textContent, copy.libraryNoMatchesTitle);
  } finally { await h.close(); setShellApi(null); }
});

test('matching query keeps the reader during the request and applies the newest record', async () => {
  let finish: ((items: readonly FolderContent[]) => void) | undefined;
  api(filters => filters.query ? new Promise(resolve => { finish = resolve; }) : Promise.resolve([content]));
  const h = await mountDom(workspace());
  try {
    await waitForInitial(); assert.equal(readerTitle(h.document), record.task);
    await h.input(h.document.querySelector<HTMLInputElement>('[name="library-search"]')!, 'sky');
    assert.equal(readerTitle(h.document), record.task, 'pending filters preserve current reading');
    await waitForQuery();
    await act(async () => finish!([{ kind: 'archive', record: { ...record, task: 'Newest sky result', updatedAt: 2_000 } }]));
    assert.equal(readerTitle(h.document), 'Newest sky result');
    assert.equal(h.document.querySelector('.library')?.getAttribute('data-pane'), 'detail');
  } finally { await h.close(); setShellApi(null); }
});

test('changing folder and favorites retains matching reading without losing the chosen folder', async () => {
  api(); const h = await mountDom(workspace());
  try {
    await waitForInitial();
    await h.click([...h.document.querySelectorAll<HTMLButtonElement>('.folder-sidebar nav button')].find(node => node.querySelector('.library-folder-name')?.textContent === folder.name)!);
    await waitForInitial(); assert.equal(readerTitle(h.document), record.task);
    await h.click(button(h.document, '[data-star-filter]')); await waitForInitial();
    assert.equal(readerTitle(h.document), record.task);
    assert.equal(h.document.querySelector('.folder-sidebar [aria-current="page"] .library-folder-name')?.textContent, folder.name);
    assert.equal(h.document.querySelector('[data-star-filter]')?.getAttribute('aria-pressed'), 'true');
  } finally { await h.close(); setShellApi(null); }
});

test('a failed query retains the reader and exposes failure rather than clearing it as empty', async () => {
  let failures = 2;
  api(async filters => { if (filters.query && failures-- > 0) throw new Error('fixture_read_failure'); return [content]; });
  const h = await mountDom(workspace());
  try {
    await waitForInitial(); await h.input(h.document.querySelector<HTMLInputElement>('[name="library-search"]')!, 'sky');
    await waitForQuery(); assert.equal(readerTitle(h.document), record.task);
    assert.equal(h.document.querySelector('.archive-status')?.textContent?.includes(copy.folderLoadFailed), true);
    assert.equal(h.document.querySelector<HTMLInputElement>('[name="library-search"]')?.value, 'sky');
    for (const expected of ['.archive-list .library-empty button', '[name=library-search]']) {
      const retry = button(h.document, '.archive-list .library-empty button');
      retry.focus(); await h.click(retry); await waitForQuery();
      assert.equal(h.document.activeElement?.matches(expected), true, 'retry hands off to ' + expected);
    }
    assert.equal(readerTitle(h.document), record.task);
  } finally { await h.close(); setShellApi(null); }
});

test('an older empty query cannot clear reading restored by a newer matching result', async () => {
  const finishes = new Map<string, (items: readonly FolderContent[]) => void>();
  api(filters => filters.query ? new Promise(resolve => finishes.set(filters.query!, resolve)) : Promise.resolve([content]));
  const h = await mountDom(workspace());
  try {
    await waitForInitial(); const search = h.document.querySelector<HTMLInputElement>('[name="library-search"]')!;
    await h.input(search, 'old'); await waitForQuery(); await h.input(search, 'sky'); await waitForQuery();
    await act(async () => finishes.get('sky')!([{ kind: 'archive', record: { ...record, task: 'Matching newest sky', updatedAt: 2_000 } }]));
    await act(async () => finishes.get('old')!([]));
    assert.equal(readerTitle(h.document), 'Matching newest sky'); assert.equal(search.value, 'sky');
  } finally { await h.close(); setShellApi(null); }
});

test('only the latest successful nonmatching result clears the reader', async () => {
  let finish: ((items: readonly FolderContent[]) => void) | undefined;
  api(filters => filters.query ? new Promise(resolve => { finish = resolve; }) : Promise.resolve([content]));
  const h = await mountDom(workspace());
  try {
    await waitForInitial(); await h.input(h.document.querySelector<HTMLInputElement>('[name="library-search"]')!, 'absent');
    await waitForQuery(); assert.equal(readerTitle(h.document), record.task);
    await act(async () => finish!([])); assert.equal(readerTitle(h.document), null);
    assert.equal(h.document.querySelector('.library')?.getAttribute('data-pane'), 'list');
  } finally { await h.close(); setShellApi(null); }
});

test('canceling an unsaved metadata navigation retains filters, reader and draft', async () => {
  api(); const h = await mountDom(workspace());
  try {
    await waitForInitial(); h.document.querySelector<HTMLDetailsElement>('.archive-metadata')!.open = true;
    await h.input(h.document.querySelector<HTMLTextAreaElement>('[name="archive-note"]')!, 'Unsaved local notes');
    await h.input(h.document.querySelector<HTMLInputElement>('[name="library-search"]')!, 'sky');
    assert.equal(h.document.querySelector('.confirm-dialog[role="dialog"]') !== null, true);
    const cancel = [...h.document.querySelectorAll<HTMLButtonElement>('.confirm-dialog button')].find(node => node.textContent === copy.cancel)!;
    await h.click(cancel); assert.equal(readerTitle(h.document), record.task);
    assert.equal(h.document.querySelector<HTMLInputElement>('[name="library-search"]')?.value, '');
    assert.equal(h.document.querySelector<HTMLTextAreaElement>('[name="archive-note"]')?.value, 'Unsaved local notes');
  } finally { await h.close(); setShellApi(null); }
});

test('returning to the library restores filters and selection from IDs while fetching fresh records', async () => {
  const session = sessionFixture({ filters: { folderId: 'work', query: 'sky' }, selectedKey: `archive:${record.id}`, pane: 'detail', listScroll: 87 });
  const queries: FolderFilters[] = []; api(async filters => { queries.push(filters); return [{ kind: 'archive', record: { ...record, task: 'Fresh restored sky', updatedAt: 3_000 } }]; });
  const h = await mountDom(workspace({ preferredId: null, session }));
  try {
    await waitForQuery(); assert.equal(h.document.querySelector<HTMLInputElement>('[name="library-search"]')?.value, 'sky');
    assert.equal(readerTitle(h.document), 'Fresh restored sky');
    assert.equal(queries.at(-1)?.folderId, 'work');
    assert.equal(h.document.querySelector<HTMLElement>('.archive-list')?.scrollTop, 87);
  } finally { await h.close(); setShellApi(null); }
});

test('an explicit repeated same-ID navigation revision wins over the previous query', async () => {
  api(); const h = await mountDom(workspace({ navigationRevision: 1 }));
  try {
    await waitForInitial(); await h.input(h.document.querySelector<HTMLInputElement>('[name="library-search"]')!, 'sky'); await waitForQuery();
    await h.render(workspace({ navigationRevision: 2 })); await waitForInitial();
    assert.equal(h.document.querySelector<HTMLInputElement>('[name="library-search"]')?.value, '');
    assert.equal(readerTitle(h.document), record.task);
    assert.equal(h.document.querySelector('.library')?.getAttribute('data-pane'), 'detail');
  } finally { await h.close(); setShellApi(null); }
});

test('a detail action finishing after a filter change refreshes the current query', async () => {
  const queries: string[] = [];
  api(async filters => { queries.push(filters.query ?? ''); return [content]; });
  let oldRefresh: (() => void) | undefined;
  const h = await mountDom(workspace({ renderArchive: (value, changed) => {
    oldRefresh ??= changed;
    return <span>{value.task}</span>;
  } }));
  try {
    await waitForInitial();
    assert.equal(typeof oldRefresh, 'function');
    const search = h.document.querySelector<HTMLInputElement>('[name="library-search"]')!;
    await h.input(search, 'sky'); await waitForQuery();
    const count = queries.length;
    await act(async () => oldRefresh!()); await waitForQuery();
    assert.deepEqual(queries.slice(count), ['sky']);
    assert.equal(search.value, 'sky');
  } finally { await h.close(); setShellApi(null); }
});

import { MAX_MARKDOWN_RECORDS } from '../shared/markdown-export';
import { formatCopy } from '../shared/copy';
import { useActionFocus } from './use-action-focus';
import { useMarkdownExport } from './use-markdown-export';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ArchiveRecord } from '../shared/archive';
import type { DecisionInput, DecisionRecord } from '../shared/decision';
import type { FolderContent, FolderFilters, FolderTarget, TaskFolder } from '../shared/task-folder';
import type { FolderContentSummary } from '../shared/task-folder-page';
import type { ArchiveSurfaceProps } from './archive-surface';
import { FolderSidebar } from './folder-sidebar';
import { FolderMembershipDialog } from './folder-membership-dialog';
import { DecisionWorkspace } from './decision-workspace';
import { LibraryContentList, libraryEmptyHint, libraryEmptyTitle } from './library-content-list';
import { changeFolderFilters } from './library-filters';
import { ArchiveIcon, CloseIcon, FocusIcon, BackIcon } from './icons';
import { requestDecisionNavigation } from './decision-navigation';
import { focusWhenHidden } from './focusable-controls';
import { shell } from './shell-api';
import { useLibraryReadingFocus, type LibraryReadingFocus } from './library-reading-focus';
import { createLibrarySessionStore, type LibrarySessionStore } from './library-session';
import { contentKey, type LibrarySort } from './library-list-model';
import { readFolderContent, targetFromContentKey } from './library-content-loader';
import { getLibraryCopy } from '../shared/library-scale-copy';
import { useLibraryBulk } from './use-library-bulk';
import { LibraryBulkActions } from './library-bulk-actions';
import { LibraryBulkFolderDialog } from './library-bulk-folder-dialog';
import type { BulkRequest } from './library-bulk-runner';
import { useDecisionReturn } from './use-decision-return';
import { PageZoomControls } from './page-zoom-controls';
import { LibraryRecordToolbar } from './library-record-toolbar';

type LibraryFailure = 'capture' | 'load';

export function FolderWorkspace(props: ArchiveSurfaceProps & {
  session?: LibrarySessionStore; navigationRevision?: number; onBlockingChange?: (value: boolean) => void;
  renderArchive: (record: ArchiveRecord, onChanged: (deleted?: boolean, starredRecord?: ArchiveRecord) => void, onCreateDecision: (source: ArchiveRecord, draft?: DecisionInput, origin?: string) => void, onBusy: (busy: boolean) => void, onSavedArchive: (record: ArchiveRecord) => void, onOrganize: (afterSaved?: () => void) => void, readingFocus: LibraryReadingFocus, readerNavigationKey: string | null) => React.ReactNode;
}): React.JSX.Element {
  const { copy } = props;
  const ownSession = useRef(createLibrarySessionStore());
  const session = props.session ?? ownSession.current;
  const initial = useRef(session.read()).current;
  const [folders, setFolders] = useState<TaskFolder[]>([]);
  const [items, setItems] = useState<readonly FolderContentSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [filters, setFilters] = useState<FolderFilters>(initial.filters);
  const [sort, setSort] = useState<LibrarySort>(initial.sort);
  const [page, setPage] = useState(initial.page);
  const [selectedKeys, setSelectedKeys] = useState<readonly string[]>([]);
  const [selected, setSelected] = useState<FolderContent | null>(null);
  const [detailRevision, setDetailRevision] = useState(0);
  const [newSource, setNewSource] = useState<ArchiveRecord | null>(null);
  const [newDraft, setNewDraft] = useState<DecisionInput | undefined>(undefined);
  const [membership, setMembership] = useState<(FolderTarget & { title: string; afterSaved?: () => void }) | null>(null);
  const [tags, setTags] = useState<readonly string[]>([]);
  const [revision, setRevision] = useState(0);
  const [loadState, setLoadState] = useState<'debouncing' | 'loading' | 'ready' | 'failed'>('loading');
  const loading = loadState === 'loading', loadFailed = loadState === 'failed';
  const pending = loading || loadState === 'debouncing';
  const pendingRef = useRef(pending); pendingRef.current = pending;
  const lastResultFilters = useRef<FolderFilters | undefined>(undefined);
  const previousFilters = loadState === 'debouncing' ? lastResultFilters.current : undefined;
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<LibraryFailure | null>(null);
  const message = failure === 'capture' ? copy.archiveCollectFailed : failure === 'load' ? copy.folderLoadFailed : '';
  const reportLoadFailure = () => setFailure(current => current === 'capture' ? current : 'load');
  const [bulkFolders, setBulkFolders] = useState(false);
  const [focused, setFocused] = useState(initial.focused);
  const [recordToolbar, setRecordToolbar] = useState<HTMLDivElement | null>(null);
  const [pane, setPane] = useState<'navigation' | 'list' | 'detail'>(initial.pane);
  const epoch = useRef(0);
  const starRefresh = useRef(false);
  const starVersions = useRef(new Map<string, { favorite: boolean; updatedAt: number }>());
  const currentStar = <T extends FolderContentSummary,>(item: T): T => {
    const version = starVersions.current.get(contentKey(item));
    return version && version.updatedAt > item.record.updatedAt ? { ...item, record: { ...item.record, ...version } } : item;
  };
  const filtersRef = useRef(filters); filtersRef.current = filters;
  const intent = useRef(0);
  /** 列表选中项的读取尚未回包时为其意图号；期间旧条目的迟到动作（如证据来源核对）不得再抢占导航。 */
  const selecting = useRef<number | null>(null);
  const busyRef = useRef(false);
  const blockers = useRef(new Set<string>()), mounted = useRef(true);
  const notify = useRef(props.onBlockingChange); notify.current = props.onBlockingChange;
  const blocking = useCallback((source: string, value: boolean) => {
    if (!mounted.current) return;
    if (value) blockers.current.add(source); else blockers.current.delete(source);
    const next = blockers.current.size > 0;
    if (next !== busyRef.current) { busyRef.current = next; setBusy(next); notify.current?.(next); }
  }, []);
  const detailBusy = useCallback((value: boolean) => blocking('detail', value), [blocking]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false;
    if (busyRef.current) notify.current?.(false); blockers.current.clear(); busyRef.current = false;
  }; }, []);
  const consumedPreferred = useRef(initial.consumedNavigationKey);
  const restoringKey = useRef(initial.selectedKey);
  const selectedRef = useRef(selected); selectedRef.current = selected;
  const selectedKeysRef = useRef(selectedKeys); selectedKeysRef.current = selectedKeys;
  const filterChanged = useRef(false);
  const loadedRevision = useRef(-1);
  const listScroll = useRef(initial.listScroll);
  const refresh = () => setRevision(value => value + 1);
  const [exportStatus, setExportStatus] = useState('');
  const markdown = useMarkdownExport({ copy, locale: props.locale, onStatus: setExportStatus, onBlocking: value => blocking('markdown', value) });
  const bulk = useLibraryBulk(value => blocking('bulk', value), refresh);
  const navigate = (action: () => void) => {
    if (busyRef.current) return;
    const navigationIntent = ++intent.current;
    requestDecisionNavigation(() => {
      if (navigationIntent !== intent.current || busyRef.current) return;
      listScroll.current = reading.root.current?.querySelector<HTMLElement>('.archive-list')?.scrollTop ?? listScroll.current;
      action();
    });
  };
  const reading = useLibraryReadingFocus(focused, selected ? contentKey(selected) : null);
  useEffect(() => { reading.root.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      event.preventDefault(); navigate(props.onClose);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  });
  const decisionReturn = useDecisionReturn(reading.root, !!newSource, selected ? contentKey(selected) : null, session);
  const focusDetail = (value: boolean) => navigate(() => { reading.capture(value); setFocused(value); });
  useLayoutEffect(() => {
    session.update({ filters, sort, page, listScroll: listScroll.current, pane, focused,
      selectedKey: selected ? contentKey(selected) : restoringKey.current, consumedNavigationKey: consumedPreferred.current });
  }, [session, filters, sort, page, pane, focused, selected]);
  useEffect(() => {
    const request = ++epoch.current;
    const requestIntent = intent.current;
    const quiet = starRefresh.current && !filterChanged.current; starRefresh.current = false;
    const timer = setTimeout(() => {
      if (!quiet) setLoadState('loading');
      const target = targetFromContentKey(selectedRef.current ? contentKey(selectedRef.current) : restoringKey.current);
      const selection = selectedKeysRef.current.flatMap(key => targetFromContentKey(key) ?? []);
      const fresh = loadedRevision.current !== revision;
      const wasLocating = filterChanged.current;
      Promise.all([fresh ? shell.listFolders() : null, shell.queryFolderContents({ ...filters, page, sort, locale: props.locale,
        selected: target ?? undefined, selectedTargets: selection, locateSelected: filterChanged.current }), fresh ? shell.listArchiveTags() : null]).then(async ([nextFolders, contents, nextTags]) => {
        if (request !== epoch.current) return;
        const reread = !quiet && !!contents.selected && requestIntent === intent.current && (fresh || wasLocating || !selectedRef.current);
        let match: FolderContent | null = null, detailFailed = false;
        if (reread) {
          try { match = await readFolderContent(contents.selected!); } catch { detailFailed = true; }
          if (request !== epoch.current) return;
        }
        if (nextFolders) setFolders(nextFolders);
        if (nextTags) setTags(nextTags);
        loadedRevision.current = revision;
        lastResultFilters.current = filters;
        setItems(contents.items.map(currentStar).filter(item => !filters.favorite || item.record.favorite)); setTotal(contents.total); setPage(contents.page);
        const live = new Set(contents.selectedTargets.map(target => `${target.kind}:${target.id}`));
        setSelectedKeys(current => current.filter(key => live.has(key)));
        setLoadState('ready');
        setFailure(current => current === 'capture' ? current : detailFailed ? 'load' : null);
        const key = target ? `${target.kind}:${target.id}` : null;
        restoringKey.current = null;
        if (!quiet && key && requestIntent === intent.current && !detailFailed && !(contents.selected && !reread)) {
          if (match) setSelected(currentStar(match));
          else {
            const responseSelection = selectedRef.current ? contentKey(selectedRef.current) : null;
            requestDecisionNavigation(() => {
              const currentSelection = selectedRef.current ? contentKey(selectedRef.current) : null;
              if (request !== epoch.current || requestIntent !== intent.current || responseSelection !== currentSelection) return;
              setSelected(null); setFocused(false); setPane('list'); session.update({ reader: null });
            });
          }
        }
        if (filterChanged.current) {
          listScroll.current = 0;
          filterChanged.current = false;
        }
      }).catch(() => { if (request === epoch.current) { setLoadState('failed'); reportLoadFailure(); } });
    }, filters.query ? 180 : 0);
    return () => { clearTimeout(timer); epoch.current++; };
  }, [filters, revision, page, sort, props.locale, copy.folderLoadFailed]);
  useEffect(() => {
    const navigationKey = props.preferredId ? JSON.stringify([props.preferredId, props.navigationRevision ?? 0]) : null;
    if (!props.preferredId || consumedPreferred.current === navigationKey) return;
    let active = true;
    const requestIntent = intent.current;
    shell.getArchive(props.preferredId).then(record => {
      if (active && record && requestIntent === intent.current) navigate(() => {
        consumedPreferred.current = navigationKey; restoringKey.current = null; filterChanged.current = true;
        session.update({ reader: null });
        setFilters({ folderId: '' }); setSelected({ kind: 'archive', record }); setNewSource(null); setPane('detail');
      });
    }).catch(() => { if (active) reportLoadFailure(); });
    return () => { active = false; };
  }, [props.preferredId, props.navigationRevision]);
  // 只有放行离开草稿后才交接焦点，取消确认仍回到原来的按钮。
  const change = (patch: Partial<FolderFilters>) => {
    const clear = document.activeElement?.matches('[data-action=library-clear-filters]');
    navigate(() => {
      if (clear) reading.root.current?.querySelector<HTMLInputElement>('[name=library-search]')?.focus();
      epoch.current++; filterChanged.current = true;
      setLoadState(patch.query && lastResultFilters.current ? 'debouncing' : 'loading');
      setFailure(current => current === 'load' ? null : current);
      setFilters(current => changeFolderFilters(current, patch)); setNewSource(null);
      if (!selected) setPane('list');
    });
  };
  const rememberList = useActionFocus(loading, button => {
    if (button.isConnected && !button.matches(':disabled')) return button;
    const root = reading.root.current;
    if (loadFailed) return root?.querySelector('.folder-content-list .library-empty button') ?? null;
    const pager = button.isConnected ? button.closest('nav') : null;
    const target = pager?.querySelector<HTMLButtonElement>('[name=library-page]')
      ?? root?.querySelector<HTMLInputElement>('[name=library-search]');
    if (target?.checkVisibility?.() === false) return root?.querySelector(focused ? '.library-focus' : '.folder-back-list') ?? null;
    return target ?? null;
  });
  const loadList = (update: () => void, trigger = document.activeElement) => {
    const finish = rememberList(undefined, trigger);
    setLoadState('loading'); update(); finish(true);
  };
  const changeList = (update: () => void) => {
    const trigger = document.activeElement;
    navigate(() => {
      listScroll.current = 0;
      loadList(update, trigger);
    });
  };
  // 重选当前值不会触发查询，不能先清空列表或等待不存在的回包。
  const changePage = (value: number) => { if (value !== page) changeList(() => setPage(value)); };
  const changeSort = (value: LibrarySort) => {
    if (value !== sort) changeList(() => { filterChanged.current = true; setSort(value); });
  };
  const openArchive = (record?: ArchiveRecord) => navigate(() => { setNewSource(null); if (record) setFilters({ folderId: '' }); setSelected(record ? { kind: 'archive', record } : null); setPane(record ? 'detail' : 'list'); });
  const changed = (deleted = false, starredRecord?: ArchiveRecord) => { if (starredRecord) { starred({ kind: 'archive', record: starredRecord }); return; } if (deleted) { setSelected(null); setFocused(false); setPane('list'); } refresh(); };
  const savedArchive = (record: ArchiveRecord) => { setFailure(null); setFilters({ folderId: '' }); setSelected({ kind: 'archive', record }); setNewSource(null); setPane('detail'); refresh(); };
  const rememberCapture = useActionFocus(busy, () => reading.root.current?.querySelector<HTMLElement>(
    failure === 'capture' ? ':scope > .archive-status button' : '.archive-detail h1') ?? null);
  const capture = (event: React.MouseEvent<HTMLButtonElement>) => {
    const trigger = event.currentTarget;
    navigate(() => {
      const finish = rememberCapture(undefined, trigger);
      setFailure(null);
      blocking('capture', true);
      props.onCapture().then(value => { if (mounted.current) savedArchive(value); })
        .catch(() => { if (mounted.current) setFailure('capture'); }).finally(() => {
          finish(true); blocking('capture', false);
        });
    });
  };
  const starred = (item: FolderContent) => {
    if (!mounted.current) return;
    const key = contentKey(item);
    if ((starVersions.current.get(key)?.updatedAt ?? 0) > item.record.updatedAt) return;
    starVersions.current.set(key, { favorite: !!item.record.favorite, updatedAt: item.record.updatedAt });
    setItems(current => current.map(currentStar)
      .filter(value => !filtersRef.current.favorite || value.record.favorite));
    setSelected(current => current && contentKey(current) === key && current.record.updatedAt <= item.record.updatedAt ? item : current);
    if (filtersRef.current.favorite && !item.record.favorite) {
      setSelectedKeys(current => current.filter(value => value !== key));
      setTotal(current => Math.max(0, current - 1));
      epoch.current++; starRefresh.current = true; refresh();
    } else if (pendingRef.current) { epoch.current++; starRefresh.current = true; refresh(); }
  };
  const favoriteItem = async (item: FolderContentSummary) => {
    if (busyRef.current) return;
    const record = item.kind === 'archive'
      ? await shell.updateArchive(item.record.id, { favorite: !item.record.favorite })
      : await shell.setDecisionFavorite(item.record.id, !item.record.favorite);
    starred({ kind: item.kind, record } as FolderContent);
  };
  const updateDecision = (record?: DecisionRecord) => {
    if (newSource && record) { decisionReturn.saved(); setFilters({ folderId: '' }); }
    if (!record) { setFocused(false); setPane('list'); }
    setNewSource(null); setSelected(record ? { kind: 'decision', record } : null); refresh();
  };
  const organize = (afterSaved?: () => void) => {
    const target = selectedRef.current;
    if (!target || busyRef.current || selecting.current !== null) return;
    const open = () => {
      const current = selectedRef.current;
      if (busyRef.current || !current || contentKey(current) !== contentKey(target)) return;
      if (target.kind === 'decision') setDetailRevision(value => value + 1);
      setMembership({ kind: target.kind, id: target.record.id, afterSaved,
        title: target.kind === 'decision' ? target.record.title : target.record.task || target.record.text });
    };
    if (target.kind === 'archive') open(); else navigate(open);
  };
  const createdFolder = (folder: TaskFolder) => {
    epoch.current++;
    setFolders(items => [...items.filter(item => item.id !== folder.id), folder]);
    refresh();
  };
  const folderName = folders.find(folder => folder.id === filters.folderId)?.name
    ?? (filters.folderId === '__unfiled__' ? copy.folderUnfiled : copy.folderAll);
  const welcomeTitle = loading ? copy.archiveLoading : loadFailed ? copy.folderLoadFailed
    : items.length ? copy.libraryPick : libraryEmptyTitle(copy, previousFilters ?? filters);
  const welcomeHint = loading || loadFailed ? '' : items.length ? copy.libraryPickHint : libraryEmptyHint(copy, previousFilters ?? filters);
  const targets = selectedKeys.flatMap(key => targetFromContentKey(key) ?? []);
  const unavailable = busy || loadState !== 'ready' || !targets.length;
  const startBulk = (action: BulkRequest['action'], favorite?: boolean, folderIds?: readonly string[]) => navigate(() => {
    if (unavailable) return;
    setBulkFolders(false); bulk.start({ action, favorite, folderIds, targets, locale: props.locale });
  });
  const visibleKeys = new Set(items.map(item => `${item.kind}:${item.record.id}`));
  const hiddenSelection = selectedKeys.filter(key => !visibleKeys.has(key)).length;
  const labels = getLibraryCopy(props.locale);
  return <LibraryRecordToolbar.Provider value={focused && !newSource && selected?.kind === 'archive' ? recordToolbar : null}>
  <section ref={reading.root} tabIndex={-1} className="folder-workspace library" data-focused={focused} data-pane={focused ? 'detail' : pane} aria-label={copy.archiveTitle} aria-busy={busy}
    onBlur={event => {
      if (event.target.closest('.folder-sidebar, .folder-back-navigation')) {
        focusWhenHidden(event, '.folder-sidebar, .folder-back-navigation', '.folder-back-navigation',
          '.folder-sidebar [aria-current=page]', '[name=library-folder-search]', '.library-focus', '.library-close');
      } else focusWhenHidden(event, '.folder-content-list, .folder-detail, .folder-back-list',
        '.folder-back-list', '[data-action=library-open-item][aria-current=true]', '[name=library-search]', '.library-focus', '.library-close');
    }}>
    <header className="folder-toolbar">
      <strong><ArchiveIcon />{copy.archiveTitle}</strong>
      <span className="library-scope" title={folderName}>{folderName}</span>
      <div className="library-toolbar-actions">
        <button className="folder-back-navigation" onClick={() => navigate(() => { reading.capture(false); setFocused(false); setPane('navigation'); })}>{copy.folderTitle}</button>
        <button className="folder-back-list" onClick={() => navigate(() => { reading.capture(false); setFocused(false); setNewSource(null); setPane('list'); })}><BackIcon />{copy.folderBackList}</button>
        <div className="library-record-toolbar" ref={setRecordToolbar} />
        <PageZoomControls copy={copy} />
        <button className="library-focus" aria-pressed={focused} disabled={busy || (!focused && !selected && !newSource)} title={focused ? copy.libraryBrowse : copy.libraryFocus} aria-label={focused ? copy.libraryBrowse : copy.libraryFocus} onClick={() => focusDetail(!focused)}><FocusIcon /></button>
        <button aria-label={copy.captureArchive} title={copy.captureArchive} disabled={busy} onClick={capture}><ArchiveIcon /><span>{copy.captureArchive}</span></button>
        <button className="panel-close library-close" aria-label={copy.closeArchive} title={copy.closeArchive} disabled={busy} onClick={() => navigate(props.onClose)}><CloseIcon /></button>
      </div>
    </header>
    <LibraryBulkActions labels={labels} count={selectedKeys.length} mixed={targets.some(target => target.kind === 'decision')}
      exportDisabled={targets.length > MAX_MARKDOWN_RECORDS} exportHint={`${copy.markdownLimit}${hiddenSelection ? ' · ' + formatCopy(copy.markdownHidden, { count: hiddenSelection }) : ''}`}
      disabled={unavailable} running={bulk.running} done={bulk.done} result={bulk.result} onFavorite={value => startBulk('favorite', value)}
      onAdd={() => navigate(() => setBulkFolders(true))} onExport={() => navigate(() => { if (!unavailable) markdown.open(targets); })} onStop={bulk.stop}
      onRetry={() => navigate(() => {
        if (loadState !== 'ready' || !bulk.result) return;
        const retryIntent = intent.current;
        shell.queryFolderContents({ ...filters, selectedTargets: bulk.result.outcome.failed }).then(result => {
          if (mounted.current && retryIntent === intent.current) bulk.retry(result.selectedTargets);
        }).catch(() => { if (mounted.current) reportLoadFailure(); });
      })} />
    <div className="folder-columns">
      <FolderSidebar copy={copy} locale={props.locale} folders={folders} selected={filters.folderId ?? ''} disabled={busy} onSelect={folderId => change({ folderId })} onChanged={refresh} />
      <LibraryContentList onFavorite={favoriteItem} copy={copy} locale={props.locale} items={items} filters={filters} previousFilters={previousFilters} tags={tags} loading={loading}
        serverPage={{ page, total }}
        failed={loadFailed} selectedKey={selected ? contentKey(selected) : null} onChange={change} onRetry={() => loadList(refresh)}
        page={page} sort={sort} selectedKeys={selectedKeys} onSelectedKeysChange={setSelectedKeys}
        onPageChange={changePage} onSortChange={changeSort}
        listScroll={listScroll.current} onScroll={value => { listScroll.current = value; session.update({ listScroll: value }); }} disabled={busy}
        onSelect={item => {
          // Ask once, against the draft state at response time: a pre-read prompt would be answered again if the draft changed during the read.
          if (busyRef.current) return;
          const readingIntent = ++intent.current;
          selecting.current = readingIntent;
          readFolderContent({ kind: item.kind, id: item.record.id }).finally(() => {
            if (selecting.current === readingIntent) selecting.current = null;
          }).then(record => {
            if (!mounted.current || readingIntent !== intent.current) return;
            requestDecisionNavigation(() => {
              if (!mounted.current || readingIntent !== intent.current || busyRef.current) return;
              listScroll.current = reading.root.current?.querySelector<HTMLElement>('.archive-list')?.scrollTop ?? listScroll.current;
              setSelected(record ? currentStar(record) : null); setNewSource(null); setPane(record ? 'detail' : 'list');
              setFailure(record ? null : 'load');
            });
          }).catch(() => { if (mounted.current && readingIntent === intent.current) reportLoadFailure(); });
        }} />
      <div className="folder-detail">
        {newSource || selected?.kind === 'decision' ? <DecisionWorkspace onStarred={record => starred({ kind: 'decision', record })} key={newSource ? `new:${newSource.id}` : `${selected!.record.id}:${detailRevision}`} embedded onBusy={detailBusy} onOrganize={() => organize()} copy={copy} locale={props.locale} initialSource={newSource} initialDraft={newSource ? newDraft : undefined} initialRecord={selected?.kind === 'decision' && !newSource ? selected.record : undefined} onCancelNew={() => { decisionReturn.restore(); setNewSource(null); setNewDraft(undefined); }} onArchives={openArchive} onClose={props.onClose} onChanged={updateDecision} />
          : selected?.kind === 'archive' ? props.renderArchive(selected.record, changed, (source, draft, origin) => { if (selecting.current === null) navigate(() => { decisionReturn.capture(origin); setNewSource(source); setNewDraft(draft); }); }, detailBusy, savedArchive, organize, { focused, onFocus: focusDetail }, consumedPreferred.current) : <div className="library-welcome"><ArchiveIcon /><h1>{welcomeTitle}</h1>{welcomeHint ? <p>{welcomeHint}</p> : null}</div>}
      </div>
    </div>
    {markdown.panel}
    {exportStatus && <div className="archive-status" role="status">{exportStatus}</div>}
    {message ? <div className="archive-status" role="status">{message}
      <button className="reading-action" disabled={busy || (failure === 'load' && loading)}
        onClick={failure === 'capture' ? capture : () => loadList(refresh)}>{copy.retryShellLoad}</button>
    </div> : null}
    {membership ? <FolderMembershipDialog key={`${membership.kind}:${membership.id}`} copy={copy} target={{ kind: membership.kind, id: membership.id }} targetTitle={membership.title} folders={folders} onCreated={createdFolder} onCancel={() => setMembership(null)} onSaved={() => { membership.afterSaved?.(); setMembership(null); refresh(); }} /> : null}
    {bulkFolders && <LibraryBulkFolderDialog copy={copy} labels={labels} folders={folders} count={targets.length}
      onCancel={() => setBulkFolders(false)} onConfirm={ids => startBulk('add-folder', undefined, ids)} />}
  </section></LibraryRecordToolbar.Provider>;
}

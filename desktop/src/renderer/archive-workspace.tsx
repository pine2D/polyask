import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from 'react-dom';
import { LibraryRecordToolbar } from './library-record-toolbar';

import type { ArchivePatch, ArchiveRecord } from "../shared/archive";
import type { DesktopCopy } from "../shared/copy";
import type { PendingSynthesis, SynthesisCandidate } from "../shared/synthesis";
import { dateTimeAttribute, formatDateTime } from "../shared/format";
import { ArchiveOrganizationPanel } from './archive-organization-panel';
import { ArchiveDetail } from "./archive-detail";
import { ConfirmDialog } from './confirm-dialog';
import { LibraryMenu } from './library-menu';
import { reportExportActions } from './use-report-export';
import type { ReportFormat } from '../shared/report-export';
import type { LibraryReadingFocus } from './library-reading-focus';
import type { ExactExcerpt } from './answer-excerpt';
import type { SynthesisSession } from './synthesis-session';
import type { ComparisonDraftStore } from './comparison-draft-store';
import type { DecisionInput } from '../shared/decision';
import { useArchiveReader, type ArchiveReaderBinding } from './archive-reader-session';
import {
  ArchiveIcon,
  CloseIcon,
  StarIcon
} from "./icons";

interface ArchiveWorkspaceProps {
  readonly reader?: ArchiveReaderBinding;
  readonly embedded?: boolean;
  readonly readingFocus?: LibraryReadingFocus;
  readonly comparisonDrafts?: ComparisonDraftStore;
  readonly onCreateDecisionDraft?: (record: ArchiveRecord, draft: DecisionInput, origin?: string) => void;
  readonly onOrganize?: (afterSaved?: () => void) => void;
  readonly copy: DesktopCopy;
  readonly locale: string;
  readonly items: readonly ArchiveRecord[];
  readonly comparisonId?: string | null;
  readonly selected: ArchiveRecord | null;
  readonly tags: readonly string[];
  readonly query: string;
  readonly favoriteOnly: boolean;
  readonly selectedTag: string;
  readonly loading: boolean;
  readonly busy: boolean;
  readonly status: string;
  readonly onDecisions?: () => void;
  readonly onCreateDecision?: (excerpt?: ExactExcerpt) => void;
  readonly onClose: () => void;
  readonly onQueryChange: (value: string) => void;
  readonly onFavoriteFilterChange: (value: boolean) => void;
  readonly onTagChange: (value: string) => void;
  readonly onSelect: (id: string) => void;
  readonly onCapture: () => void;
  readonly onCopy: () => void;
  readonly onExport: () => void;
  readonly onExportAnswer?: (index: number) => void;
  readonly onExportReport?: (format: ReportFormat) => void;
  readonly onDelete: (id: string) => void;
  readonly onSaveMetadata?: (patch: ArchivePatch) => Promise<boolean>;
  readonly onPatch: (patch: ArchivePatch) => void;
  readonly onOpenSource: (url: string) => void;
  readonly pendingSynthesis: PendingSynthesis | null;
  readonly synthesisCandidate: SynthesisCandidate | null;
  readonly synthesisSession?: SynthesisSession | null;
  readonly detailOverride?: React.ReactNode;
  readonly onExitEditor?: () => void;
  readonly editorFocusOrigin?: string | null;
  readonly onSynthesize: () => void;
  readonly onFollowUp?: (host: string, excerpt?: ExactExcerpt) => void;
  readonly onCollectSynthesis: () => void;
  readonly onSaveSynthesis: (replaceExisting: boolean) => void;
}

export function ArchiveWorkspace(props: ArchiveWorkspaceProps): React.JSX.Element {
  const { copy, selected } = props;
  const Detail = props.embedded ? 'div' : 'main';
  const [organizing, setOrganizing] = useState(false), [organizationDirty, setOrganizationDirty] = useState(false);
  useEffect(() => { setOrganizing(false); setOrganizationDirty(false); }, [selected?.id]);
  const localReader = useArchiveReader(selected ?? { id: '', results: [] }, selected?.id === props.comparisonId);
  const reader = props.reader ?? localReader;
  const toolbarHost = useContext(LibraryRecordToolbar);
  const mergedToolbar = props.embedded && !props.detailOverride ? toolbarHost : null;
  const inlineActions = props.embedded && selected && !props.detailOverride && !mergedToolbar
    && (reader.state.view !== 'compare' || reader.state.comparisonContextExpanded);
  const pane = useRef<HTMLElement>(null);
  const editing = !!props.detailOverride;
  useEffect(() => {
    if (!organizing && !editing) return;
    // 点击标题、说明后焦点可能落在工作区本身。弹窗和菜单在捕获阶段先处理 Esc。
    const back = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (pane.current?.checkVisibility?.() === false) return;
      event.preventDefault();
      if (props.busy) return;
      if (editing) props.onExitEditor?.();
      else setOrganizing(false);
    };
    document.addEventListener('keydown', back);
    return () => document.removeEventListener('keydown', back);
  }, [editing, organizing, props.busy, props.onExitEditor]);
  const editorReturnScroll = useRef<number | null>(null);
  const rememberEditorScroll = () => { editorReturnScroll.current = pane.current?.scrollTop ?? null; };
  const capture = (withAnchor = false) => {
    const node = pane.current;
    if (!node) return {};
    if (props.detailOverride || reader.state.view === 'synthesis') return { synthesisScroll: node.scrollTop };
    if (reader.state.view !== 'read') return { comparisonScroll: node.scrollTop };
    if (!withAnchor) return { readScroll: node.scrollTop };
    const nav = node.querySelector<HTMLElement>('.reading-navigation');
    const boundary = nav?.getBoundingClientRect().bottom;
    const source = node.clientHeight > 0 && node.scrollTop > 0 && boundary !== undefined
      ? [...node.querySelectorAll<HTMLElement>('.archive-answer')].filter(answer => answer.getBoundingClientRect().top <= boundary + 8).at(-1) : null;
    return { readScroll: node.scrollTop, readAnchor: source && boundary !== undefined
      ? { id: source.id, offset: source.getBoundingClientRect().top - boundary } : null };
  };
  const change: ArchiveReaderBinding['change'] = patch => reader.change({ ...('view' in patch ? capture(true) : {}), ...patch });
  useLayoutEffect(() => {
    const node = pane.current;
    if (!node) return;
    node.scrollTop = props.detailOverride || reader.state.view === 'synthesis' ? reader.state.synthesisScroll
      : reader.state.view === 'read' ? reader.state.readScroll : reader.state.comparisonScroll;
    if (props.detailOverride || reader.state.view !== 'read' || !reader.state.readAnchor || node.clientHeight <= 0) return;
    const anchor = reader.state.readAnchor, nav = node.querySelector<HTMLElement>('.reading-navigation');
    const source = [...node.querySelectorAll<HTMLElement>('.archive-answer')].find(answer => answer.id === anchor.id);
    if (source && nav) node.scrollTop += source.getBoundingClientRect().top - nav.getBoundingClientRect().bottom - anchor.offset;
  }, [reader.state.archiveId, reader.state.view, !!props.detailOverride]);
  const editorWasOpen = useRef(false);
  useLayoutEffect(() => {
    const open = !!props.detailOverride, wasOpen = editorWasOpen.current;
    editorWasOpen.current = open;
    if (!pane.current) return;
    if (open && props.editorFocusOrigin) {
      pane.current.scrollTop = 0;
      pane.current.querySelector<HTMLElement>('.synthesis-workspace h2')?.focus({ preventScroll: true });
    } else if (!open && wasOpen) {
      if (editorReturnScroll.current !== null) pane.current.scrollTop = editorReturnScroll.current;
      editorReturnScroll.current = null;
      if (organizing || (document.activeElement !== document.body && document.activeElement !== pane.current.closest('.folder-workspace'))) return;
      const origins = [...pane.current.querySelectorAll<HTMLElement>('[data-archive-editor]')];
      const origin = origins.find(node => node.dataset.archiveEditor === props.editorFocusOrigin) ?? origins[0];
      origin?.focus({ preventScroll: true });
    }
  }, [!!props.detailOverride, props.editorFocusOrigin, selected?.id]);
  const emptyText = props.query || props.favoriteOnly || props.selectedTag
    ? copy.archiveNoMatches
    : copy.archiveEmpty;
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const actions = [
    { label: copy.copyArchive, run: props.onCopy },
    ...(props.onExportReport ? reportExportActions(copy, props.onExportReport) : []),
    { label: copy.deleteArchive, run: () => setConfirmDelete(selected?.id ?? null), danger: true }
  ];
  const recordActions = <div className="archive-actions">
    {!props.embedded ? <button type="button" title={copy.captureArchive} aria-label={copy.captureArchive} disabled={props.busy} onClick={props.onCapture}><ArchiveIcon /></button> : null}
    {selected ? <button className="library-organize" type="button" disabled={props.busy} aria-expanded={organizing} data-dirty={organizationDirty || undefined} onClick={() => setOrganizing(value => !value)}>{copy.libraryOrganize}{organizationDirty ? <span className="sr-only"> · {copy.decisionUnsaved}</span> : null}</button> : null}
    <button type="button" data-action="archive-markdown-export" disabled={!selected || props.busy} onClick={props.onExport}>{copy.markdownSingle}</button>
    <LibraryMenu label={copy.libraryMore} disabled={!selected || props.busy} actions={actions} />
    {!props.embedded ? <button className="panel-close" type="button" title={copy.closeArchive} aria-label={copy.closeArchive} disabled={props.busy} onClick={props.onClose}><CloseIcon /></button> : null}
  </div>;
  return (
    <section className="archive-workspace" data-toolbar-merged={!!mergedToolbar} data-toolbar-inline={!!inlineActions} aria-label={props.embedded ? copy.folderResults : copy.archiveTitle} aria-busy={props.busy}>
      {mergedToolbar ? createPortal(recordActions, mergedToolbar) : inlineActions ? null : <header className="archive-toolbar">
        {props.embedded ? <span className="library-record-kind">{copy.folderResults}</span> : null}
        {!props.embedded ? <div className="decision-tabs"><strong><ArchiveIcon />{copy.archiveTitle}</strong>{props.onDecisions ? <button type="button" disabled={props.busy} onClick={props.onDecisions}>{copy.decisionTitle}</button> : null}</div> : null}
        {!props.embedded ? <div className="archive-filters">
          <input type="search" name="archive-search" autoComplete="off" value={props.query} placeholder={copy.archiveSearch} aria-label={copy.archiveSearch} disabled={props.busy} onChange={(event) => props.onQueryChange(event.target.value)} />
          <button type="button" className={props.favoriteOnly ? "active" : ""} title={copy.favoriteArchives} aria-label={copy.favoriteArchives} aria-pressed={props.favoriteOnly} disabled={props.busy} onClick={() => props.onFavoriteFilterChange(!props.favoriteOnly)}><StarIcon /></button>
          <select name="archive-tag-filter" value={props.selectedTag} aria-label={copy.archiveTags} disabled={props.busy} onChange={(event) => props.onTagChange(event.target.value)}>
            <option value="">{copy.allArchiveTags}</option>
            {props.tags.map((tag) => <option value={tag} key={tag}>{tag}</option>)}
          </select>
        </div> : null}
        {recordActions}
      </header>}
      <div className="archive-body">
        {!props.embedded ? <aside className="archive-list" aria-label={copy.archiveTitle}>
          {props.loading || !props.items.length ? (
            <div className="archive-empty" role="status">
              {props.loading ? copy.archiveLoading : emptyText}
            </div>
          ) : (
            props.items.map((record) => (
              <button type="button" key={record.id} aria-current={record.id === selected?.id ? "true" : undefined} disabled={props.busy} onClick={() => props.onSelect(record.id)}>
                <time dateTime={dateTimeAttribute(record.ts)}>{formatDateTime(record.ts, props.locale)}</time>
                <span>{record.task || record.preview || "—"}</span>
                <small>{record.results.map((result) => result.label).join(" · ")}</small>
                {record.favorite || record.tags.length ? <span className="archive-badges">{record.favorite ? <StarIcon /> : null}{record.tags.map((tag) => <i key={tag}>{tag}</i>)}</span> : null}
              </button>
            ))
          )}
        </aside> : null}
        <Detail ref={node => { pane.current = node; }} className="archive-detail-pane" onScroll={event => { if (event.target === event.currentTarget) reader.change(capture()); }}>
          {props.detailOverride ?? (selected ? <ArchiveDetail onExportAnswer={props.onExportAnswer} metadata={null} recordActions={inlineActions ? recordActions : undefined} reader={{ ...reader, change }} comparisonDrafts={props.comparisonDrafts} onCreateDecisionDraft={props.onCreateDecisionDraft} synthesisSession={props.synthesisSession} readingFocus={props.readingFocus} onSaveMetadata={props.onSaveMetadata} onCreateDecision={props.onCreateDecision} initialComparisonOpen={selected.id === props.comparisonId} copy={copy} locale={props.locale} record={selected} onPatch={props.onPatch} onOpenSource={props.onOpenSource} pendingSynthesis={props.pendingSynthesis} synthesisCandidate={props.synthesisCandidate} busy={props.busy}
            onSynthesize={() => { rememberEditorScroll(); props.onSynthesize(); }}
            onFollowUp={props.onFollowUp ? (host, excerpt) => { rememberEditorScroll(); props.onFollowUp?.(host, excerpt); } : undefined}
            onCollectSynthesis={props.onCollectSynthesis} onSaveSynthesis={props.onSaveSynthesis} /> : null)}
        </Detail>
      </div>
      <div className="archive-status" role="status" aria-live="polite">{props.status}</div>
      {selected ? <ArchiveOrganizationPanel key={selected.id} record={selected} copy={copy} busy={props.busy} open={organizing && !props.detailOverride}
        onOpenChange={setOrganizing} onDirtyChange={setOrganizationDirty} onOpenMembership={props.onOrganize}
        onSave={props.onSaveMetadata ?? (async patch => { props.onPatch(patch); return true; })} /> : null}
      {confirmDelete === selected?.id && selected ? <ConfirmDialog copy={copy} title={copy.deleteArchive} message={copy.confirmDeleteArchive}
        confirmLabel={copy.deleteArchive} cancelLabel={copy.cancel} tone="danger" onCancel={() => setConfirmDelete(null)}
        onConfirm={() => { setConfirmDelete(null); props.onDelete(selected.id); }} /> : null}
    </section>
  );
}

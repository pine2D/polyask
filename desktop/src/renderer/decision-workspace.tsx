import { StarButton } from './star-button';
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ArchiveRecord } from "../shared/archive";
import type { DesktopCopy } from "../shared/copy";
import type { DecisionInput, DecisionRecord, DecisionStatus } from "../shared/decision";
import { ipcErrorCode } from "../shared/ipc-error";
import { dateTimeAttribute, formatDateTime } from "../shared/format";
import { DecisionEditor, decisionInput, decisionStatuses, decisionStatusLabel } from "./decision-editor";
import { validateDecisionDraft } from "./decision-validation";
import { ConfirmDialog } from "./confirm-dialog";
import { registerDecisionNavigationGuard, runApprovedDecisionNavigation } from "./decision-navigation";
import { LibraryMenu } from "./library-menu";
import { shell } from "./shell-api";
import { DraftRecovery } from './draft-recovery';
import { parseDecisionContent } from './editor-draft-content';
import { usePersistentDraft } from './use-persistent-draft';
import { useFailedActionFocus } from './use-failed-action-focus';
import { reportExportActions, useReportExport } from './use-report-export';

interface Props {
  readonly embedded?: boolean;
  readonly onBusy?: (busy: boolean) => void;
  readonly onOrganize?: () => void;
  readonly onCancelNew?: () => void;
  readonly initialRecord?: DecisionRecord;
  readonly initialDraft?: DecisionInput;
  readonly onStarred?: (record: DecisionRecord) => void;
  readonly onChanged?: (record?: DecisionRecord) => void;
  readonly copy: DesktopCopy;
  readonly locale: string;
  readonly initialSource: ArchiveRecord | null;
  readonly onArchives: (source?: ArchiveRecord) => void;
  readonly onClose: () => void;
}

const newCard = (source: ArchiveRecord): DecisionInput => ({ archiveId: source.id, sourceUpdatedAt:source.updatedAt,
  title: [...(source.task || source.text)].slice(0, 160).join(""), conclusion: "", rationale: "",
  uncertainties: "", nextStep: "", status: "draft", evidence: [] });

export function DecisionWorkspace({ copy, locale, initialSource, initialDraft, onArchives, onClose, embedded, initialRecord, onChanged, onOrganize, onBusy, onCancelNew, onStarred }: Props): React.JSX.Element {
  const [items, setItems] = useState<DecisionRecord[]>([]);
  const [saved, setSaved] = useState<DecisionRecord | null>(initialRecord ?? null);
  const [value, setValue] = useState<DecisionInput | null>(() => initialSource ? initialDraft?.archiveId === initialSource.id ? initialDraft : newCard(initialSource) : initialRecord ? decisionInput(initialRecord) : null);
  const [editing, setEditing] = useState(!!initialSource);
  const [source, setSource] = useState<ArchiveRecord | null | undefined>(initialSource ?? undefined);
  const [sourceFailed, setSourceFailed] = useState(false);
  const [sourceConflict, setSourceConflict] = useState(false);
  const [sourceRevision, setSourceRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DecisionStatus | "">("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const rememberFocus = useFailedActionFocus(busy);
  useEffect(() => { onBusy?.(busy); return () => onBusy?.(false); }, [busy, onBusy]);
  const [message, setMessage] = useState("");
  const exportReport = useReportExport({ kind: 'decision', id: saved?.id, copy, locale, onStatus: setMessage });
  const [validationStarted, setValidationStarted] = useState(() => !!initialDraft
    && Object.keys(validateDecisionDraft(initialDraft, initialSource, null)).length > 0);
  const [validationAttempt, setValidationAttempt] = useState(0);
  const [confirmation, setConfirmation] = useState<{ text: string; action: () => void } | null>(null);
  const [revision, setRevision] = useState(0);
  const searchEpoch = useRef(0);
  const editRevision = useRef(0);
  const initialBaseline = useRef(initialSource ? newCard(initialSource) : initialRecord ? decisionInput(initialRecord) : null);
  const busyRef = useRef(false);
  const workspaceRef = useRef<HTMLElement>(null);
  const wasEditing = useRef(false);
  useLayoutEffect(() => {
    if (busy || wasEditing.current === editing) return;
    const node = workspaceRef.current;
    if (editing) node?.querySelector<HTMLInputElement>('[name=decision-title]')?.focus();
    else if (document.activeElement?.contains(node)) {
      node?.querySelector<HTMLButtonElement>('[data-decision-edit]')?.focus();
    }
    wasEditing.current = editing;
  }, [editing, busy]);
  const errors = validationStarted && value ? validateDecisionDraft(value, source, saved) : {};
  const dirty = editing && !!value && (!saved || JSON.stringify(value) !== JSON.stringify(decisionInput(saved)));
  const draftDirty = editing && !!value && JSON.stringify(value) !== JSON.stringify(saved ? decisionInput(saved) : initialBaseline.current);
  const [draftSourceVersion, setDraftSourceVersion] = useState(initialRecord?.updatedAt ?? initialSource?.updatedAt);
  const changeValue = (next: DecisionInput) => {
    editRevision.current++; setValue(next);
    if (sourceConflict && source && next.sourceUpdatedAt === source.updatedAt) { setSourceConflict(false); setMessage(""); }
  };
  const persistent = usePersistentDraft({ kind: 'decision', context: saved ? `decision:${saved.id}` : `archive:${value?.archiveId ?? ''}`,
    title: [...(value?.title ?? '')].slice(0, 160).join(''), content: value, enabled: !!value && editing, dirty: draftDirty, sourceUpdatedAt: draftSourceVersion,
    onRestore: (content, draft) => {
      if (!value) return false;
      const restored = parseDecisionContent(content, value.archiveId);
      if (!restored) return false;
      changeValue(restored); setEditing(true); setDraftSourceVersion(draft.sourceUpdatedAt ?? saved?.updatedAt ?? source?.updatedAt);
      setValidationStarted(true); return true;
    } });
  useEffect(() => {
    if (!initialRecord || initialSource || editing || dirty || busy || busyRef.current) return;
    setSaved(initialRecord); setValue(decisionInput(initialRecord));
  }, [initialRecord, initialSource, editing, dirty, busy]);
  const guard = (action: () => void) => {
    if (busyRef.current) return;
    if (dirty) setConfirmation({ text: copy.decisionDiscard, action: () => runApprovedDecisionNavigation(action) }); else action();
  };
  useEffect(() => registerDecisionNavigationGuard((action) => {
    if (busyRef.current) return;
    if (dirty) setConfirmation({ text: copy.decisionDiscard, action }); else action();
  }), [dirty, copy.decisionDiscard]);
  useEffect(() => {
    if (!validationAttempt) return;
    workspaceRef.current?.querySelector<HTMLElement>('.decision-editor [aria-invalid="true"]')?.focus();
  }, [validationAttempt]);
  useEffect(() => {
    if (embedded) return;
    const epoch = ++searchEpoch.current;
    const timer = setTimeout(() => {
      setLoading(true);
      shell.searchDecisions({ query, status: filter }).then((records) => {
        if (searchEpoch.current === epoch) { setItems(records); setLoading(false); }
      }).catch(() => {
        if (searchEpoch.current === epoch) { setMessage(copy.decisionFailed); setLoading(false); }
      });
    }, query ? 180 : 0);
    return () => { clearTimeout(timer); searchEpoch.current++; };
  }, [query, filter, revision, copy.decisionFailed]);
  useEffect(() => {
    let active = true;
    setSource(undefined);
    setSourceFailed(false);
    if (value) shell.getArchive(value.archiveId).then((record) => { if (active) setSource(record); })
      .catch(() => { if (active) setSourceFailed(true); });
    return () => { active = false; };
  }, [value?.archiveId, revision, sourceRevision]);
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);
  const run = async (action: () => Promise<void>) => {
    if (busyRef.current) return;
    const finishFocus = rememberFocus();
    let failed = false;
    busyRef.current = true;
    setBusy(true); setMessage("");
    try { await action(); } catch (error) {
      failed = true;
      if (ipcErrorCode(error) === "decision_source_changed") {
        setSourceConflict(true); setSourceRevision(count => count + 1); setMessage(copy.decisionSourceChanged);
      } else setMessage(copy.decisionFailed);
    }
    finally { finishFocus(failed); busyRef.current = false; setBusy(false); }
  };
  const select = (record: DecisionRecord) => guard(() => {
    setSourceConflict(false); setDraftSourceVersion(record.updatedAt);
    setSaved(record); setValue(decisionInput(record)); setEditing(false); setMessage(""); setValidationStarted(false);
  });
  const save = () => {
    if (!value) return;
    if (Object.keys(validateDecisionDraft(value, source, saved)).length) {
      setValidationStarted(true); setMessage(copy.decisionValidationReview); setValidationAttempt(count => count + 1); return;
    }
    void run(async () => {
      const sentRevision = editRevision.current, sentDraft = persistent.flush();
      const record = saved ? await shell.updateDecision(saved.id, value) : await shell.createDecision(value);
      void persistent.clearSaved(sentDraft);
      if (!saved) persistent.supersede();
      setSourceConflict(false); setSaved(record); setDraftSourceVersion(record.updatedAt);
      if (editRevision.current === sentRevision) { setValue(decisionInput(record)); setEditing(false); }
      setRevision((count) => count + 1);
      setValidationStarted(false);
      setMessage(copy.decisionSaved); onChanged?.(record);
    });
  };
  const cancelEdit = () => guard(() => {
    if (saved) { setValue(decisionInput(saved)); setEditing(false); setValidationStarted(false); }
    else { clearDetail(); onCancelNew?.(); }
  });
  useEffect(() => {
    if (!embedded || !editing) return;
    const back = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (workspaceRef.current?.checkVisibility?.() === false) return;
      event.preventDefault(); cancelEdit();
    };
    document.addEventListener('keydown', back);
    return () => document.removeEventListener('keydown', back);
  });
  const clearDetail = () => { setSourceConflict(false); setSaved(null); setValue(null); setEditing(false); setMessage(""); setValidationStarted(false); };
  const remove = () => {
    if (!saved) return;
    setConfirmation({ text: copy.decisionDeleteConfirm, action: () => { void run(async () => {
      await shell.deleteDecision(saved.id); clearDetail(); onChanged?.(); setRevision((count) => count + 1);
    }); } });
  };
  const exportCard = () => { if (saved) void run(async () => {
    const markdown = await shell.decisionMarkdown(saved.id, locale);
    const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `polyask-decision-${saved.id}.md`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }); };
  return <section ref={workspaceRef} className="archive-workspace decision-workspace" aria-label={copy.decisionTitle} aria-busy={busy}>
    {!embedded ? <header className="archive-toolbar decision-toolbar">
      <nav className="decision-tabs" aria-label={copy.archiveTitle}>
        <button type="button" disabled={busy} onClick={() => guard(() => onArchives())}>{copy.decisionArchives}</button>
        <button type="button" aria-current="page">{copy.decisionTitle}</button>
      </nav>
      <div className="decision-filters">
        <input type="search" aria-label={copy.decisionSearch} placeholder={copy.decisionSearch} value={query} disabled={busy} onChange={(event) => { const next = event.target.value; guard(() => { clearDetail(); setQuery(next); }); }} />
        <select aria-label={copy.decisionStatus} value={filter} disabled={busy} onChange={(event) => { const next = event.target.value as DecisionStatus | ""; guard(() => { clearDetail(); setFilter(next); }); }}>
          <option value="">{copy.decisionAll}</option>{decisionStatuses.map((status) => <option key={status} value={status}>{decisionStatusLabel(copy, status)}</option>)}
        </select>
      </div>
      <button type="button" disabled={busy} onClick={() => guard(onClose)}>{copy.closeArchive}</button>
    </header> : null}
    <div className="archive-body">
      {!embedded ? <aside className="archive-list" aria-label={copy.decisionTitle}>
        {loading ? <p role="status">{copy.archiveLoading}</p> : !items.length ? <p>{copy.decisionEmpty}</p> : items.map((record) => <button type="button" key={record.id} aria-current={saved?.id === record.id ? "true" : undefined} disabled={busy} onClick={() => select(record)}>
          <time dateTime={dateTimeAttribute(record.updatedAt)}>{formatDateTime(record.updatedAt, locale)}</time>
          <span>{record.title}</span><small>{decisionStatusLabel(copy, record.status)} · {record.sourceTitle}</small>
        </button>)}
      </aside> : null}
      <main className="archive-detail-pane">
        {value ? <>
          <div className="decision-detail-actions">
            <span className="library-record-kind">{copy.libraryCards}</span>
            <div className="library-decision-actions">
              {editing ? <>
                {dirty ? <span>{copy.decisionUnsaved}</span> : null}
                <button key="cancel" type="button" disabled={busy} onClick={cancelEdit}>{copy.decisionCancel}</button>
                <button key="save" className="library-primary" type="button" disabled={busy} onClick={save}>{busy ? copy.librarySaving : copy.decisionSave}</button>
              </> : <>
                {saved && <StarButton copy={copy} starred={!!saved.favorite} disabled={busy} onChange={async () => {
                  const record = await shell.setDecisionFavorite(saved.id, !saved.favorite);
                  setSaved(current => current?.id === record.id && current.updatedAt <= record.updatedAt ? record : current);
                  onStarred?.(record);
                }} />}
                {onOrganize ? <button type="button" disabled={busy} onClick={onOrganize}>{copy.libraryOrganize}</button> : null}
                <button key="edit" type="button" data-decision-edit disabled={busy} onClick={() => setEditing(true)}>{copy.decisionEdit}</button>
                <LibraryMenu label={copy.libraryMore} disabled={busy} actions={[{ label: copy.decisionExport, run: exportCard },
                  ...reportExportActions(copy, format => { void run(() => exportReport(format)); }),
                  { label: copy.decisionDelete, run: remove, danger: true }]} />
              </>}
            </div>
          </div>
          {editing && <DraftRecovery {...persistent.recovery} copy={copy} locale={locale} busy={busy || persistent.recovery.busy} sourceUpdatedAt={saved?.updatedAt ?? source?.updatedAt} />}
          {editing && sourceConflict ? <div className="decision-source-conflict">
            <p role="status">{copy.decisionSourceChanged}</p>
            <button type="button" data-decision-reload-source disabled={busy || (source === undefined && !sourceFailed)}
              onClick={() => setSourceRevision(count => count + 1)}>{copy.decisionReloadSource}</button>
          </div> : null}
          <DecisionEditor errors={errors} onOpenLink={url => { void run(() => shell.openExternal(url)); }} copy={copy} value={value} saved={saved} source={source} sourceFailed={sourceFailed} editing={editing} busy={busy} onChange={changeValue} onOpenSource={() => guard(() => { if (source) onArchives(source); })} />
        </> : <div className="decision-placeholder">{items.length ? copy.decisionPick : copy.decisionEmpty}</div>}
      </main>
    </div>
    <div className="archive-status" role="status" aria-live="polite">{message}</div>
    {confirmation ? <ConfirmDialog copy={copy} title={copy.decisionTitle} message={confirmation.text}
      confirmLabel={copy.decisionConfirm} cancelLabel={copy.decisionCancel}
      onCancel={() => setConfirmation(null)}
      onConfirm={() => { const action = confirmation.action; setConfirmation(null); action(); }} /> : null}
  </section>;
}

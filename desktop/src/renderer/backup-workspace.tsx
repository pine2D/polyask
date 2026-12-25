import { BackupMissingOriginalsNotice } from './backup-missing-originals';
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { BackupPreview, BackupExportMode, BackupMissingOriginals } from "../shared/backup";
import { formatCopy, type DesktopCopy } from "../shared/copy";
import { formatDateTime } from "../shared/format";
import { ipcErrorCode } from "../shared/ipc-error";
import { BackupComparison, backupKind, initialBackupSelection } from "./backup-comparison";
import { registerDecisionNavigationGuard } from "./decision-navigation";
import { shell } from "./shell-api";
import { moveListFocus } from './keyboard';
import { focusableControls } from "./focusable-controls";
import { BackupDependencies } from './backup-dependencies';
import { backupSkipCounts, visibleBackupSelection } from './backup-selection';
import { useBackupSelectionPreview } from './use-backup-selection-preview';
import type { SyncStatus } from "../shared/sync";
import { backupItemTitle } from './backup-data';
import { useSettingsCategoryActive } from './settings-category-panel';
import { useActionFocus } from './use-action-focus';

export function backupError(copy: DesktopCopy, error: unknown, action: 'export' | 'import' = 'import'): string {
  const code = ipcErrorCode(error);
  if (code === "backup_stale" || code === "backup_missing") return copy.backupStale;
  if (code === "backup_invalid" || code === "backup_version") return copy.backupInvalid;
  if (code === "backup_images_missing") return copy.backupMissingOriginals;
  if (code === "backup_too_large") return copy.backupTooLarge;
  return action === 'export' ? copy.backupExportFailed : copy.backupFailed;
}

export function BackupWorkspace({ preview, copy, locale, onClose, onApplied, returnTo }: {
  returnTo?: HTMLElement | null; preview: BackupPreview; copy: DesktopCopy; locale: string; onClose: () => void; onApplied: (message: string) => void;
}): React.JSX.Element {
  const categoryActive = useSettingsCategoryActive();
  const categoryActiveRef = useRef(categoryActive); categoryActiveRef.current = categoryActive;
  const [selected, setSelected] = useState(() => initialBackupSelection(preview.items));
  const [activeKey, setActiveKey] = useState(preview.items[0]?.key);
  const [filter, setFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState('all');
  const [confirming, setConfirming] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const bulkStatus = useRef<HTMLParagraphElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const locked = useRef(false);
  const locating = useRef<string | null>(null);
  const onCloseRef = useRef(onClose); onCloseRef.current = onClose;
  const confirmingRef = useRef(confirming); confirmingRef.current = confirming;
  useEffect(() => {
    if (!categoryActive) return;
    // 打开文件期间入口会被禁用，挂载对照时 activeElement 可能已经是 body。
    const opener = returnTo ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && (event.isComposing || event.keyCode === 229)) { event.stopImmediatePropagation(); return; }
      if (panel.current?.querySelector('[aria-haspopup="menu"][aria-expanded="true"]')) return;
      if (event.key === "Escape") {
        event.preventDefault(); event.stopImmediatePropagation();
        if (!locked.current) { if (confirmingRef.current) setConfirming(false); else onCloseRef.current(); }
      }
      if (event.key !== "Tab") return;
      const controls = panel.current ? focusableControls(panel.current) : [];
      if (!controls.length) { event.preventDefault(); panel.current?.focus(); return; }
      const first = controls[0], last = controls[controls.length - 1];
      const inside = document.activeElement instanceof Node && panel.current?.contains(document.activeElement);
      if (!inside || (event.shiftKey && document.activeElement === first)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", keydown, true);
    return () => {
      window.removeEventListener("keydown", keydown, true);
      if (categoryActiveRef.current && opener?.isConnected && !opener.closest("[hidden],[inert]")) opener.focus();
    };
  }, [categoryActive, returnTo]);
  useEffect(() => registerDecisionNavigationGuard((action, intent) => {
    if (!categoryActiveRef.current) { action(); return; }
    if (locked.current || confirmingRef.current) return;
    if (intent?.kind === 'command' && ['open-settings', 'open-display-settings', 'open-data-settings', 'open-drive-diagnostics'].includes(intent.id)) { action(); return; }
    onCloseRef.current(); action();
  }), []);
  useEffect(() => { if (categoryActive) cancel.current?.focus(); }, [confirming, categoryActive]);
  const visible = preview.items.filter((item) => (filter === "all" || item.kind === filter)
    && (statusFilter === 'all' || (statusFilter === 'blocked' ? item.blocked : item.status === statusFilter)));
  const active = visible.find((item) => item.key === activeKey) ?? visible[0];
  const counts = useBackupSelectionPreview(preview, selected);
  const eligible = counts.eligible;
  const countError = counts.error ? backupError(copy, counts.error) : '';
  const bulkTargets = visible.filter(item => !item.blocked && (item.status === 'new' || item.status === 'conflict'));
  const skipReasons = formatCopy(copy.backupSkipReasons, backupSkipCounts(preview.items, selected, eligible));
  const summary = counts.pending ? copy.backupCalculating : formatCopy(copy.backupSummary, { count: eligible.size, skipped: preview.items.length - eligible.size });
  const locate = (key: string) => { locating.current = key; setFilter('all'); setStatusFilter('all'); setActiveKey(key); };
  useEffect(() => {
    if (!locating.current || active?.key !== locating.current) return;
    locating.current = null;
    panel.current?.querySelector<HTMLElement>('.backup-comparison h3')?.focus();
    panel.current?.querySelector<HTMLElement>('.backup-list [aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active?.key, filter, statusFilter]);
  const apply = async () => {
    if (locked.current || counts.pending || counts.error || !eligible.size) return;
    locked.current = true; setApplying(true); setError("");
    try {
      const result = await shell.applyBackup(preview.token, [...selected]);
      onApplied(formatCopy(copy.backupCompleted, { count: result.imported, skipped: result.skipped }));
    } catch (reason) { setError(backupError(copy, reason)); setConfirming(false); }
    finally { locked.current = false; setApplying(false); }
  };
  return createPortal(<div className="backup-scrim" hidden={!categoryActive} inert={!categoryActive} onMouseDown={(event) => { if (event.target === event.currentTarget) { event.preventDefault(); panel.current?.focus(); } }}>
    <div className="backup-workspace" role="dialog" aria-modal="true" aria-labelledby="backup-review-title" tabIndex={-1} ref={panel} aria-busy={applying}>
      <header className="backup-header"><div><h2 id="backup-review-title">{confirming ? copy.backupConfirmTitle : copy.backupReview}</h2>{preview.filename ? <p className="backup-filename">{preview.filename}</p> : null}<p>{formatCopy(copy.backupDate, { date: formatDateTime(preview.exportedAt, locale) })}</p></div><button type="button" disabled={applying} ref={cancel} onClick={() => confirming ? setConfirming(false) : onClose()}>{copy.cancel}</button></header>
      {preview.omissions?.length ? <p role="note">{formatCopy(copy.backupOmissionsNotice, { count: preview.omissions.length })}</p> : null}
      {error || countError ? <p role="alert" className="backup-error">{error || countError}</p> : null}
      {confirming ? <section className="backup-summary"><h3>{summary}</h3><p>{copy.backupSyncNotice}</p><p>{skipReasons}</p><ul>{preview.items.filter((item) => eligible.has(item.key)).map((item) => <li key={item.key}>{backupKind(copy, item.kind)} · {backupItemTitle(copy, item)}{item.status === "deleted" ? ` · ${copy.backupRestoreDeleted}` : ""}</li>)}</ul></section> : <>
        <div className="backup-filters"><label>{copy.backupType}<select aria-label={copy.backupType} value={filter} onChange={event => setFilter(event.target.value)}>{['all', ...new Set(preview.items.map(item => item.kind))].map(kind => <option key={kind} value={kind}>{kind === 'all' ? copy.backupAll : backupKind(copy, kind)}</option>)}</select></label>
          <nav aria-label={copy.backupStatusFilter}>{[['all', copy.backupAll], ['conflict', copy.backupConflictsOnly], ['new', copy.backupNew], ['deleted', copy.backupDeleted], ['same', copy.backupSame], ['blocked', copy.backupDependencyBlocked]].map(([status, label]) => <button key={status} type="button" aria-pressed={statusFilter === status} onClick={() => setStatusFilter(status)}>{label}</button>)}</nav>
        </div>
        <div className="backup-bulk"><p ref={bulkStatus} tabIndex={-1} role="status">{formatCopy(copy.backupVisibleScope, { count: visible.length, selected: visible.filter(item => eligible.has(item.key)).length })}</p><div>
          <button type="button" disabled={!bulkTargets.length} onClick={() => setSelected(before => visibleBackupSelection(visible, before, true))}>{formatCopy(copy.backupSelectVisible, { count: bulkTargets.length })}</button>
          <button type="button" disabled={!visible.some(item => selected.has(item.key))} onClick={() => {
            bulkStatus.current?.focus();
            setSelected(before => visibleBackupSelection(visible, before, false));
          }}>{formatCopy(copy.backupClearVisible, { count: visible.length })}</button>
        </div><p className="backup-muted">{copy.backupBulkNotice}</p></div>
        <div className="backup-body"><nav className="backup-list" aria-label={copy.backupReview}>
          {visible.map((item) => <button type="button" key={item.key} data-backup-key={item.key} aria-current={active?.key === item.key ? "true" : undefined}
            tabIndex={active?.key === item.key ? 0 : -1} onKeyDown={moveListFocus} onFocus={() => setActiveKey(item.key)} onClick={() => setActiveKey(item.key)}>
            <strong>{backupItemTitle(copy, item)}</strong><span>{backupKind(copy, item.kind)} · {item.status === "new" ? copy.backupNew : item.status === "same" ? copy.backupSame : item.status === "conflict" ? copy.backupConflict : copy.backupDeleted}</span><small>{counts.pending && selected.has(item.key) ? copy.backupCalculating : eligible.has(item.key) ? copy.backupInclude : item.note === "folder_reused" && selected.has(item.key) ? copy.backupReuseFolder : item.reusesIdentity && selected.has(item.key) ? copy.backupAlreadyRestored : selected.has(item.key) && !item.blocked && item.requires?.length ? copy.backupWaitDependency : item.status === "conflict" ? copy.backupKeepLocal : copy.backupSkipped}</small>
          </button>)}
        </nav>
          {active ? <BackupComparison key={active.key} copy={copy} locale={locale} item={active} selected={selected.has(active.key)} onSelect={(value) => setSelected((before) => { const next = new Set(before); if (value) next.add(active.key); else next.delete(active.key); return next; })}>
            <BackupDependencies item={active} items={preview.items} selected={selected} eligible={eligible} copy={copy} onLocate={locate} onAdd={keys => setSelected(before => new Set([...before, ...keys]))} />
          </BackupComparison> : <p>{copy.backupEmpty}</p>}
        </div>
      </>}
      <footer className="backup-footer"><div><strong aria-live="polite">{summary}</strong><p>{copy.backupSyncNotice}</p></div><button type="button" className="primary" disabled={applying || counts.pending || eligible.size === 0 || !!error || !!countError} onClick={() => confirming ? void apply() : setConfirming(true)}>{applying ? copy.backupApplying : confirming ? copy.backupConfirm : copy.backupReviewSummary}</button></footer>
    </div>
  </div>, document.body);
}

export function BackupCard({ copy, locale, busy, onBusy, onFeedback, syncStatus, onOpenSync }: {
  copy: DesktopCopy; locale: string; busy: boolean; onBusy: (busy: boolean) => void; onFeedback: (message: string) => void;
  syncStatus: SyncStatus; onOpenSync: (target: "connection" | "images") => void;
}): React.JSX.Element {
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [missing, setMissing] = useState<readonly BackupMissingOriginals[]>([]);
  const card = useRef<HTMLElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const exportButton = useRef<HTMLButtonElement>(null), restoreFocus = useRef(false);
  const tokenRef = useRef<string | null>(null);
  const mounted = useRef(true);
  const pending = useRef(false);
  const intent = useRef(0);
  const rememberFocus = useActionFocus(busy);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; void shell.cancelBackup(tokenRef.current ?? "pending").catch(() => undefined); }; }, []);
  useLayoutEffect(() => {
    if (!restoreFocus.current || missing.length) return;
    restoreFocus.current = false;
    // A user who moved to another setting keeps that focus, even after a late result.
    if (document.activeElement !== document.body || card.current?.closest("[hidden],[inert]")) return;
    const target = busy ? heading.current : exportButton.current;
    target?.focus({ preventScroll: true }); target?.scrollIntoView({ block: 'nearest' });
  }, [missing.length, busy]);
  const dismissMissing = () => {
    const notice = card.current?.querySelector('.backup-missing');
    restoreFocus.current = !!notice && (notice.contains(document.activeElement) || document.activeElement === document.body);
    setMissing([]);
  };
  const close = () => { const token = tokenRef.current; tokenRef.current = null; setPreview(null); if (token) void shell.cancelBackup(token).catch(() => undefined); };
  const run = async (action: "export" | "import", mode: BackupExportMode = "complete") => {
    if (busy || pending.current) return;
    const request = ++intent.current;
    const finishFocus = rememberFocus('file-dialog');
    let restore = false;
    pending.current = true; onBusy(true);
    try {
      if (action === "export") {
        const result = await shell.exportBackup(mode);
        if (!mounted.current || request !== intent.current) return;
        if (result && typeof result === 'object') { if (result.missing.length) { restore = missing.length > 0; setMissing(result.missing); } else dismissMissing(); }
        else { restore = true; dismissMissing(); if (result) onFeedback(result === 'text-only' ? copy.backupTextOnlyExported : copy.backupExported); }
      }
      else { setMissing([]); const next = await shell.previewBackup(); if (!mounted.current || request !== intent.current) { if (next) await shell.cancelBackup(next.token); return; } restore = !next; tokenRef.current = next?.token ?? null; setPreview(next); }
    } catch (error) { if (mounted.current && request === intent.current) { restore = true; onFeedback(backupError(copy, error, action)); } }
    finally { finishFocus(restore); pending.current = false; if (mounted.current) onBusy(false); }
  };
  return <section ref={card} className="settings-card settings-row" aria-labelledby="backup-card-title">
    <h2 id="backup-card-title" tabIndex={-1} ref={heading}>{copy.backupTitle}</h2><p>{copy.backupDescription}</p>
    <div className="settings-actions">
      <button type="button" ref={exportButton} className="settings-control" disabled={busy} onClick={() => void run("export")}>{copy.backupExport}</button>
      <button type="button" ref={importButton} className="settings-control" disabled={busy} onClick={() => void run("import")}>{copy.backupImport}</button>
    </div>
    {missing.length ? <BackupMissingOriginalsNotice missing={missing} copy={copy} busy={busy} syncStatus={syncStatus} onOpenSync={onOpenSync}
      onExport={mode => void run('export', mode)}
      onCancel={() => { intent.current++; dismissMissing(); void shell.cancelBackup('pending').catch(() => undefined); }} /> : null}
    {preview ? <BackupWorkspace returnTo={importButton.current} preview={preview} copy={copy} locale={locale} onClose={close} onApplied={(message) => { close(); onFeedback(message); }} /> : null}
  </section>;
}

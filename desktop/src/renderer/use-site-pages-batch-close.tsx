import { useEffect, useMemo, useRef, useState } from 'react';
import type { SiteDefinition, SiteKey } from '../shared/contracts';
import { formatCopy, type DesktopCopy } from '../shared/copy';
import {
  SITE_PAGE_CLOSE_REASONS,
  sitePageKey,
  type SitePageBatchCloseRequest,
  type SitePageBatchCloseResult,
  type SitePageClosePreview,
  type SitePageCloseReason
} from '../shared/site-page';
import type { WorkspaceState } from '../shared/workspace';
import type { ExclusiveActionLock } from './broadcast-flow-state';
import { FolderModal } from './folder-modal';
import { SelectionMark } from './selection-mark';
import { SiteGlyph } from './ui-primitives';

export interface SitePagesBatchCloseApi {
  previewSitePagesClose(): Promise<readonly SitePageClosePreview[]>;
  closeSitePages(request: SitePageBatchCloseRequest): Promise<SitePageBatchCloseResult>;
}

export interface SitePagesBatchCloseOptions {
  readonly copy: DesktopCopy;
  readonly sites: readonly SiteDefinition[];
  readonly busy: boolean;
  readonly syncConnected: boolean;
  readonly retrySites?: readonly SiteKey[];
  readonly uncertainSites?: readonly SiteKey[];
  readonly api: SitePagesBatchCloseApi;
  readonly lock?: Pick<ExclusiveActionLock, 'run'>;
  readonly onOpen: () => void;
  readonly onClose: () => void;
  readonly onWorkspace: (workspace: WorkspaceState) => void;
  readonly onAnnounce: (message: string) => void;
}

type ProtectedReason = SitePageCloseReason | 'retryable';

interface BatchCloseItem {
  readonly site: SiteKey;
  readonly contentsId: number;
  readonly protectedReason: ProtectedReason | null;
}

const PROTECTED_COPY: Record<ProtectedReason, keyof DesktopCopy> = {
  sending: 'sitePageCloseSending',
  generation_pending: 'sitePageCloseGeneration',
  capture_pending: 'sitePageCloseCapture',
  navigating: 'sitePageCloseNavigation',
  retryable: 'sitePagesBatchRetryProtected'
};

function validPreviews(value: unknown): readonly SitePageClosePreview[] | null {
  if (!Array.isArray(value)) return null;
  const seen = new Set<SiteKey>();
  const valid: SitePageClosePreview[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
    const item = entry as Partial<SitePageClosePreview>;
    const site = sitePageKey(item.site);
    if (!site || seen.has(site)) return null;
    if (item.reason !== null && (typeof item.reason !== 'string' || !SITE_PAGE_CLOSE_REASONS.includes(item.reason))) {
      return null;
    }
    if (item.contentsId !== null && (typeof item.contentsId !== 'number' || !Number.isSafeInteger(item.contentsId) || item.contentsId <= 0)) {
      return null;
    }
    seen.add(site);
    valid.push({ site, contentsId: item.contentsId, reason: item.reason });
  }
  return valid;
}

export function useSitePagesBatchClose(options: SitePagesBatchCloseOptions) {
  const latest = useRef(options);
  latest.current = options;
  const revision = useRef(0);
  const mounted = useRef(true);
  const blocked = useRef(false);
  const closing = useRef(false);
  const opened = useRef(false);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<readonly BatchCloseItem[] | null>(null);
  const [checked, setChecked] = useState<readonly SiteKey[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      revision.current++;
      blocked.current = false;
    };
  }, []);

  const current = (attempt: number) => mounted.current && attempt === revision.current;

  const finish = () => {
    revision.current++;
    const wasOpen = opened.current;
    blocked.current = false;
    closing.current = false;
    opened.current = false;
    setOpen(false);
    setItems(null);
    setChecked([]);
    setSubmitting(false);
    if (wasOpen) latest.current.onClose();
  };

  const request = async (): Promise<boolean> => {
    if (!mounted.current || blocked.current || latest.current.busy) return false;
    const attempt = ++revision.current;
    blocked.current = true;
    opened.current = true;
    setOpen(true);
    setItems(null);
    setChecked([]);
    latest.current.onOpen();
    try {
      const response = await latest.current.api.previewSitePagesClose();
      if (!current(attempt)) return false;
      const previews = validPreviews(response);
      if (!previews) throw new Error('invalid_response');
      if (latest.current.busy) {
        latest.current.onAnnounce(latest.current.copy.sitePageCloseBusy);
        finish();
        return false;
      }
      const retryProtected = new Set<SiteKey>([
        ...(latest.current.retrySites ?? []),
        ...(latest.current.uncertainSites ?? [])
      ]);
      const nextItems: BatchCloseItem[] = [];
      for (const entry of previews) {
        if (entry.contentsId === null) continue;
        const protectedReason: ProtectedReason | null =
          entry.reason ?? (retryProtected.has(entry.site) ? 'retryable' : null);
        nextItems.push({ site: entry.site, contentsId: entry.contentsId, protectedReason });
      }
      if (nextItems.length === 0) {
        latest.current.onAnnounce(latest.current.copy.sitePagesBatchNone);
        finish();
        return false;
      }
      setItems(nextItems);
      setChecked(nextItems.filter(item => item.protectedReason === null).map(item => item.site));
      return true;
    } catch {
      if (current(attempt)) {
        latest.current.onAnnounce(latest.current.copy.sitePageCloseFailed);
        finish();
      }
      return false;
    }
  };

  const checkedSet = useMemo(() => new Set(checked), [checked]);
  const selectedTargets = useMemo(() => (items ?? [])
    .filter(item => item.protectedReason === null && checkedSet.has(item.site))
    .map(item => ({ site: item.site, contentsId: item.contentsId })), [items, checkedSet]);
  const hasClosable = useMemo(() => Boolean(items?.some(item => item.protectedReason === null)), [items]);

  const toggle = (site: SiteKey) => {
    setChecked(prev => (prev.includes(site) ? prev.filter(key => key !== site) : [...prev, site]));
  };

  const confirm = async () => {
    if (!items || closing.current || latest.current.busy || selectedTargets.length === 0) return;
    const attempt = revision.current;
    closing.current = true;
    setSubmitting(true);
    const action = () => latest.current.api.closeSitePages({ targets: selectedTargets, confirmed: true });
    try {
      const result = await (latest.current.lock ? latest.current.lock.run(action) : action());
      if (!current(attempt)) return;
      if (result === null || result.state === 'blocked') {
        latest.current.onAnnounce(latest.current.copy.sitePageCloseBusy);
      } else if (result.state === 'completed') {
        if (result.closed.length > 0) latest.current.onWorkspace(result.workspace);
        if (result.closed.length > 0 && result.skipped.length === 0) {
          latest.current.onAnnounce(formatCopy(latest.current.copy.sitePagesBatchClosed, { closed: result.closed.length }));
        } else if (result.closed.length > 0 && result.skipped.length > 0) {
          latest.current.onAnnounce(formatCopy(latest.current.copy.sitePagesBatchPartial, {
            closed: result.closed.length,
            skipped: result.skipped.length
          }));
        } else {
          latest.current.onAnnounce(latest.current.copy.sitePagesBatchUnchanged);
        }
      } else {
        throw new Error('invalid_response');
      }
      finish();
    } catch {
      if (current(attempt)) {
        latest.current.onAnnounce(latest.current.copy.sitePageCloseFailed);
        finish();
      }
    }
  };

  const cancel = () => {
    if (!closing.current) finish();
  };

  const labelFor = (site: SiteKey) => options.sites.find(candidate => candidate.key === site)?.label ?? site;

  const dialog = open ? (
    <FolderModal
      copy={options.copy}
      title={options.copy.sitePagesBatchTitle}
      busy={submitting}
      onCancel={cancel}
      className="site-page-batch-modal"
    >
      <p>{options.copy.sitePagesBatchMessage}</p>
      {options.syncConnected ? <p className="site-page-batch-sync-note">{options.copy.sitePagesBatchSyncNotice}</p> : null}
      {!items ? (
        <p role="status">{options.copy.sitePagePreviewPending}</p>
      ) : (
        <>
          <div className="site-checklist site-page-batch-list" role="group" aria-label={options.copy.sitePagesBatchTitle}>
            {items.map(item => {
              const siteLabel = labelFor(item.site);
              if (item.protectedReason !== null) {
                return (
                  <div
                    className="site-choice site-page-batch-protected"
                    key={item.site}
                    data-site-key={item.site}
                    data-protected-reason={item.protectedReason}
                  >
                    <span className="site-order-label">
                      <SiteGlyph site={item.site} />
                      <span>{siteLabel}</span>
                    </span>
                    <span className="site-page-state">{options.copy[PROTECTED_COPY[item.protectedReason]]}</span>
                  </div>
                );
              }
              const isChecked = checkedSet.has(item.site);
              return (
                <div className="site-choice" key={item.site} data-site-key={item.site} data-selected={isChecked}>
                  <label data-selected={isChecked}>
                    <input
                      className="sr-only"
                      type="checkbox"
                      name="batch-close-sites"
                      value={item.site}
                      checked={isChecked}
                      disabled={submitting}
                      onChange={() => toggle(item.site)}
                    />
                    <SiteGlyph site={item.site} />
                    <span>{siteLabel}</span>
                    <SelectionMark />
                  </label>
                </div>
              );
            })}
          </div>
          {!hasClosable ? <p className="site-page-batch-note" role="status">{options.copy.sitePagesBatchAllProtected}</p> : null}
          <footer>
            <button
              type="button"
              className="site-page-close-confirm"
              data-batch-close-confirm
              disabled={submitting || options.busy || selectedTargets.length === 0}
              onClick={() => { void confirm(); }}
            >
              {formatCopy(options.copy.sitePagesBatchConfirm, { count: selectedTargets.length })}
            </button>
          </footer>
        </>
      )}
    </FolderModal>
  ) : null;

  return {
    blocking: open,
    pending: submitting || (open && items === null),
    request,
    cancel,
    invalidate: finish,
    dialog
  };
}

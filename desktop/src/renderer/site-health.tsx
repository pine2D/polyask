import { useLayoutEffect, useRef, useState } from "react";
import type { SiteDefinition, SiteKey } from "../shared/contracts";
import { formatCopy, type DesktopCopy } from "../shared/copy";
import type { SiteStatus } from "../shared/protocol";
import { isAdvisoryCheck, siteReloadAllowed, summarizeSiteHealth, type SiteHealth, type SiteHealthState } from "../shared/site-health";
import { describeStatus } from "../shared/status-copy";
import { BackIcon, ChevronDownIcon, CopyIcon, DownloadIcon, FocusIcon, ReloadIcon, TrashIcon } from "./icons";
import { siteRecoveryAdvice, SITE_RECOVERY_COPY } from "./site-health-recovery";
import { SiteGlyph } from "./ui-primitives";
import { useActionFocus } from "./use-action-focus";

interface SiteHealthPanelProps {
  readonly copy: DesktopCopy;
  readonly sites: readonly SiteDefinition[];
  readonly statuses: Readonly<Record<string, SiteStatus>>;
  readonly health: Readonly<Partial<Record<SiteKey, SiteHealth>>>;
  readonly detail: SiteKey | null;
  readonly checking: boolean;
  readonly onDetail: (site: SiteKey) => void;
  readonly onCheck: (sites: readonly SiteKey[]) => void;
  readonly onFocus: (site: SiteKey) => void;
  readonly onReload: (site: SiteKey) => void;
  readonly onHardReload: (site: SiteKey) => void;
  readonly onClearData: (site: SiteKey) => void;
  readonly onCopyReport: () => void;
  readonly onExportSnapshot?: (site: SiteKey) => void | Promise<void>;
  readonly onBack: () => void;
  /** 最近一次站点动作（复制报告/导出脱敏快照/重载/清缓存）的可见反馈；与外壳的读屏播报同一句。 */
  readonly feedback?: string;
}

function stateLabel(copy: DesktopCopy, state: SiteHealthState): string {
  return copy[{ ready: "healthReady", "sign-in": "healthSignIn", error: "healthError", unknown: "healthUnknown" }[state] as keyof DesktopCopy];
}

function pageLabel(copy: DesktopCopy, current: SiteHealth, fallback: SiteStatus): string {
  switch (current.page) {
    case "loading": return copy.loading;
    case "ready": return copy.ready;
    case "error": return describeStatus(copy, fallback);
    default: return copy.healthUnknown;
  }
}

function recentLabel(copy: DesktopCopy, current: SiteHealth): string {
  return current.recent
    ? describeStatus(copy, { site: current.site, phase: current.recent.phase, code: current.recent.code })
    : copy.healthNoRecentSend;
}

export function SiteHealthPanel(props: SiteHealthPanelProps): React.JSX.Element {
  const [exporting, setExporting] = useState<SiteKey | null>(null);
  const exportBusyRef = useRef(false);
  const rememberExport = useActionFocus(exporting !== null);
  const rememberCheck = useActionFocus(props.checking, button =>
    button.matches('[data-recovery-action]:not([data-recovery-action=check])')
      ? button.closest('section')?.querySelector<HTMLElement>('.detail-back') ?? null : button);
  const check = (sites: readonly SiteKey[]) => {
    const finish = rememberCheck();
    props.onCheck(sites);
    finish(true);
  };
  const triggerExport = (site: SiteKey): void => {
    if (exportBusyRef.current || !props.onExportSnapshot) return;
    const finish = rememberExport('file-dialog');
    exportBusyRef.current = true;
    setExporting(site);
    Promise.resolve(props.onExportSnapshot(site))
      .catch(() => undefined)
      .finally(() => {
        finish(true);
        exportBusyRef.current = false;
        setExporting((current) => (current === site ? null : current));
      });
  };
  const items = props.sites.map((site) => props.health[site.key] ?? {
    site: site.key,
    state: "unknown" as const,
    checks: []
  });
  const summary = summarizeSiteHealth(items);
  const detailSite = props.detail
    ? props.sites.find((site) => site.key === props.detail) ?? null
    : null;
  const detail = detailSite?.key;
  const previous = useRef(detail);
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const origin = previous.current;
    previous.current = detail;
    const node = panel.current;
    if (origin === detail || !node || node.closest('[inert]')) return;
    const doc = node.ownerDocument;
    if (doc.activeElement !== doc.body) return;
    const target = detail ? '.detail-back' : `[data-health-site="${origin}"]`;
    (node.querySelector<HTMLElement>(target) ?? doc.getElementById('workspace-health-tab'))?.focus();
  }, [detail]);

  if (detailSite) {
    const status = props.statuses[detailSite.key] ?? { site: detailSite.key, phase: "loading" as const };
    const current = props.health[detailSite.key] ?? { site: detailSite.key, state: "unknown" as const, checks: [] };
    const advice = siteRecoveryAdvice(current, status);
    const reloadBlocked = !siteReloadAllowed(status.phase) || !!(current.recent && !siteReloadAllowed(current.recent.phase));
    const firstAction = () => advice.action === "check" ? check([detailSite.key])
      : advice.action === "reload" ? props.onReload(detailSite.key) : props.onFocus(detailSite.key);
    return (
      <section key={detail} ref={panel} className="site-status-detail">
        <button type="button" className="detail-back" onClick={props.onBack}><BackIcon />{props.copy.backToSiteStatus}</button>
        <div className="health-detail-heading"><h2><SiteGlyph site={detailSite.key} /><span>{detailSite.label}</span></h2><span className="health-state" data-health-state={current.state}>{stateLabel(props.copy, current.state)}</span></div>
        <div className="health-first-step" data-reason={advice.reason} data-advisory={advice.advisory}>
          <h3>{props.copy.healthRecoveryTitle}</h3><p>{props.copy[SITE_RECOVERY_COPY[advice.reason]]}</p>
          <button type="button" data-recovery-action={advice.action} disabled={advice.action === "check" ? props.checking : advice.action === "reload" && reloadBlocked} onClick={firstAction}>
            {advice.action === "focus" ? <FocusIcon /> : <ReloadIcon />}
            {advice.action === "focus" ? props.copy.healthFocusSite : advice.action === "check" ? props.copy.checkAgain : formatCopy(props.copy.reloadSite, { site: detailSite.label })}
          </button>
        </div>
        <dl className="health-facts">
          <div><dt>{props.copy.healthPageStatus}</dt><dd>{pageLabel(props.copy, current, status)}</dd></div>
          <div><dt>{props.copy.healthAvailability}</dt><dd data-health-state={current.state}>{stateLabel(props.copy, current.state)}</dd></div>
          <div><dt>{props.copy.healthLatestSend}</dt><dd>{recentLabel(props.copy, current)}</dd></div>
          <div><dt>{props.copy.healthCheckedAt}</dt><dd>{current.checkedAt ? new Date(current.checkedAt).toLocaleTimeString() : props.copy.healthNeverChecked}</dd></div>
        </dl>
        <h3>{props.copy.healthAdapterChecks}</h3>
        {current.checks.length ? (
          <ul className="health-checks">
            {current.checks.map((check, index) => (
              <li data-ok={check.ok ? "true" : isAdvisoryCheck(check) ? "advisory" : "false"} key={`${check.name}-${index}`}><span>{check.name}</span><small>{check.ok ? props.copy.healthCheckPassed : isAdvisoryCheck(check) ? props.copy.healthCheckAdvisory : props.copy.healthCheckFailed}</small></li>
            ))}
          </ul>
        ) : <p>{props.copy.healthNoChecks}</p>}
        <div className="health-actions">
          <button type="button" disabled={props.checking} onClick={() => check([detailSite.key])}><ReloadIcon />{props.checking ? props.copy.checkingSiteHealth : props.copy.checkAgain}</button>
          <button type="button" onClick={() => props.onFocus(detailSite.key)}><FocusIcon />{props.copy.healthFocusSite}</button>
          <button type="button" onClick={props.onCopyReport}><CopyIcon />{props.copy.healthCopyReport}</button>
          <button type="button" data-export-snapshot={detailSite.key} disabled={exporting !== null} data-hint={props.copy.healthExportSnapshotHint} onClick={() => triggerExport(detailSite.key)}><DownloadIcon />{exporting === detailSite.key ? props.copy.healthExportingSnapshot : props.copy.healthExportSnapshot}</button>
        </div>
        <details className="health-more-recovery" key={detailSite.key}>
          <summary>{props.copy.healthRecoveryMore}</summary>
          <div className="health-actions health-recovery">
          {advice.action !== "reload" ? <button type="button" disabled={reloadBlocked} data-hint={reloadBlocked ? props.copy.healthReloadBlocked : formatCopy(props.copy.reloadSite, { site: detailSite.label })} onClick={event => {
            // 页面出错时此按钮会被首选操作替代，不把连续按键交给新的恢复操作。
            event.currentTarget.closest('details')?.querySelector('summary')?.focus();
            props.onReload(detailSite.key);
          }}><ReloadIcon />{formatCopy(props.copy.reloadSite, { site: detailSite.label })}</button> : null}
          <button type="button" disabled={reloadBlocked} data-hint={reloadBlocked ? props.copy.healthReloadBlocked : formatCopy(props.copy.hardReloadSite, { site: detailSite.label })} onClick={() => props.onHardReload(detailSite.key)}><ReloadIcon />{formatCopy(props.copy.hardReloadSite, { site: detailSite.label })}</button>
          <button type="button" disabled={reloadBlocked} data-hint={reloadBlocked ? props.copy.healthReloadBlocked : props.copy.clearSiteCacheHint} onClick={() => props.onClearData(detailSite.key)}><TrashIcon />{formatCopy(props.copy.clearSiteCache, { site: detailSite.label })}</button>
          </div><p>{props.copy.healthRecoveryCacheScope}</p>
        </details>
        {reloadBlocked ? <p className="health-blocked">{props.copy.healthReloadBlocked}</p> : null}
        <p className="health-feedback" role="status" aria-live="polite">{props.feedback ?? ""}</p>
      </section>
    );
  }

  return (
    <section key="overview" ref={panel} className="site-status-overview" aria-label={props.copy.siteStatusSummary}>
      <div className="health-summary">
        <p className="sr-only">{formatCopy(props.copy.healthScopeSummary, { ...summary })}</p>
        <dl className="health-totals" aria-hidden="true">
          {([['ready', summary.ready], ['sign-in', summary.signIn], ['error', summary.error], ['unknown', summary.unknown]] as const).map(([state, count]) => (
            <div key={state} data-summary-state={state}><dt>{stateLabel(props.copy, state)}</dt><dd>{count}</dd></div>
          ))}
        </dl>
      </div>
      <div className="health-toolbar">
        <button type="button" disabled={props.checking || !props.sites.length} onClick={() => check(props.sites.map((site) => site.key))}><ReloadIcon />{props.checking ? props.copy.checkingSiteHealth : props.copy.checkAgain}</button>
        <button type="button" disabled={!props.sites.length} data-hint={props.copy.healthCopyReport} aria-label={props.copy.healthCopyReport} onClick={props.onCopyReport}><CopyIcon />{props.copy.healthCopyReportCompact}</button>
      </div>
      {props.sites.length ? (
        <div className="site-status-list">
          {props.sites.map((site) => {
            const current = props.health[site.key] ?? { site: site.key, state: "unknown" as const, checks: [] };
            return (
              <button type="button" key={site.key} data-health-site={site.key} data-health-state={current.state} onClick={() => props.onDetail(site.key)}>
                <span className="health-site-copy"><strong><SiteGlyph site={site.key} /><span>{site.label}</span></strong><small data-hint={recentLabel(props.copy, current)}>{props.copy.healthLatestSend}：{recentLabel(props.copy, current)}</small></span>
                <em className="health-state">{stateLabel(props.copy, current.state)}</em><ChevronDownIcon />
              </button>
            );
          })}
        </div>
      ) : <p className="health-empty">{props.copy.healthEmptyScope}</p>}
      <p className="health-feedback" role="status" aria-live="polite">{props.feedback ?? ""}</p>
    </section>
  );
}

import type { SiteDefinition, SiteKey } from "../shared/contracts";
import { formatCopy, type DesktopCopy } from "../shared/copy";
import type {
  LayoutState,
  SiteNavigationHistoryState,
  SiteStatus
} from "../shared/protocol";
import { siteReloadAllowed } from "../shared/site-health";
import { normalizeSelectionMetadata } from "../shared/selection";
import { describeStatus, visibleStatus } from "../shared/status-copy";
import { BackIcon, FocusIcon, ReloadIcon } from "./icons";
import { SelectionMark } from "./selection-mark";
import { SiteGlyph } from "./ui-primitives";

function siteSelectionBadge(copy: DesktopCopy, status: SiteStatus): {
  readonly label: string;
  readonly mode: "think" | "fast";
  readonly outcome: "preferred" | "alternative" | "mode_only";
} | null {
  const selection = normalizeSelectionMetadata(status).selection ?? normalizeSelectionMetadata(status.submission).selection;
  if (!selection || selection.outcome === "unconfirmed") return null;
  const label = "model" in selection && selection.model ? selection.model : copy[selection.observed];
  return { label, mode: selection.observed, outcome: selection.outcome };
}

interface SiteFramesProps {
  readonly copy: DesktopCopy;
  readonly sites: readonly SiteDefinition[];
  readonly statuses: Readonly<Record<string, SiteStatus>>;
  readonly layout: LayoutState;
  readonly selected: ReadonlySet<SiteKey>;
  readonly participating?: ReadonlySet<SiteKey>;
  readonly participationBusy?: boolean;
  readonly onToggle: (site: SiteKey) => void;
  readonly onFocus: (site: SiteKey) => void;
  readonly onReload: (site: SiteKey) => void;
  readonly history: Record<string, SiteNavigationHistoryState>;
  readonly retrySites?: readonly SiteKey[];
  readonly uncertainSites?: readonly SiteKey[];
  readonly retryDisabled?: boolean;
  readonly onRetry?: (site: SiteKey) => void;
  readonly calibrateSites?: ReadonlySet<SiteKey>;
  readonly onCalibrateTier?: (site: SiteKey) => void;
  readonly onBack: (site: SiteKey) => void;
}

export function SiteFrames(props: SiteFramesProps): React.JSX.Element {
  const { copy, sites, statuses, layout, selected, onToggle, onFocus, onReload, history, onBack } = props;
  const participating = props.participating ?? selected;
  return (
    <>
      <section
        id={`site-page-panel-${layout.page}`}
        className="tile-layer"
        role="tabpanel"
        aria-label={copy.siteViews}
        aria-labelledby={layout.pageCount > 1 ? `site-page-tab-${layout.page}` : undefined}
      >
        {layout.placements.map((placement) => {
          const site = sites.find((candidate) => candidate.key === placement.key);
          const status = statuses[placement.key] ?? {
            site: placement.key,
            phase: "loading" as const
          };
          if (!site) return null;
          const statusText = describeStatus(copy, status);
          const loading = status.phase === "loading";
          const attentionText = visibleStatus(copy, status) ??
            (["loading", "sending", "generating"].includes(status.phase) ? statusText : null);
          const reloadBlocked = !siteReloadAllowed(status.phase);
          const uncertain = props.uncertainSites?.includes(site.key);
          const isUncertain = Boolean(uncertain || status.code === "submit_unconfirmed");
          const isFocused = layout.focused === site.key;
          const badge = siteSelectionBadge(copy, status);
          // 提交未确认：卡片给出下一步——先看原站页面，没看到问题才重试；任何路径都不自动重发。
          const nextStep = isUncertain ? copy.retryUnconfirmed : null;
          const stateHint = nextStep ? `${statusText} · ${nextStep}` : statusText;
          const retryLabel = formatCopy(uncertain ? copy.retryReviewSite : copy.retrySite, {site: site.label});
          const showRetry = Boolean(props.retrySites?.includes(site.key));
          const showCalibrate = Boolean(!showRetry && props.calibrateSites?.has(site.key) && props.onCalibrateTier
            && !["loading", "sending", "failed", "crashed"].includes(status.phase));
          const calibrateLabel = formatCopy(copy.siteCalibrateHint, { site: site.label });
          return (
            <article
              className={`tile-frame phase-${status.phase}`}
              data-uncertain={isUncertain ? "true" : undefined}
              data-focused={isFocused ? "true" : undefined}
              key={site.key}
              style={{
                left: placement.bounds.x,
                top: placement.bounds.y,
                width: placement.bounds.width,
                height: placement.bounds.height
              }}
            >
              <div className="tile-header">
                <label className="site-select priority-p0" data-selected={participating.has(site.key)} data-hint={participating.has(site.key) ? formatCopy(copy.selectSite, { site: site.label }) : copy.sitePageRetained}>
                  <input className="sr-only" type="checkbox" name="sites" value={site.key} checked={participating.has(site.key)} disabled={props.participationBusy}
                    aria-label={`${copy.participationLabel}: ${site.label}`} aria-description={participating.has(site.key) ? undefined : copy.sitePageRetained} onChange={() => onToggle(site.key)} />
                  <SelectionMark /><SiteGlyph site={site.key} /><span className="site-name">{site.label}</span>
                </label>
                {badge && <span className="site-model-badge priority-p1" data-tier-mode={badge.mode} data-selection-outcome={badge.outcome} data-hint={statusText} aria-hidden="true">{badge.label}</span>}
                <span className="tile-stripe" aria-hidden="true" onClick={() => onFocus(site.key)} />
                <span className="site-status-dot priority-p0" data-hint={stateHint} aria-hidden="true" />
                <span className="tile-status-sr sr-only">{stateHint}</span>
                {attentionText && <span className="site-state priority-p0" data-hint={stateHint}>{attentionText}</span>}
                {showRetry ? <button type="button" className="site-retry" disabled={props.retryDisabled}
                  data-hint={uncertain ? copy.retryUnconfirmed : retryLabel}
                  aria-label={retryLabel} onClick={() => props.onRetry?.(site.key)}>{uncertain ? copy.retryReviewCompact : copy.retryCompact}</button> : null}
                {showCalibrate ? <button type="button" className="site-calibrate"
                  data-hint={calibrateLabel} aria-label={calibrateLabel}
                  onClick={() => props.onCalibrateTier?.(site.key)}>{copy.siteCalibrate}</button> : null}
                <span className="tile-actions priority-p2">
                  {/* 点了回答里的站内链接之后此前完全没有退路——唯一脱身办法是「新会话」，会丢掉当前对话。
                      只在该站真有历史可退时才出现，免得摆一个点了没反应的按钮。 */}
                  {history[site.key]?.back && (
                    <button type="button" data-hint={formatCopy(copy.siteBack, { site: site.label })} aria-label={formatCopy(copy.siteBack, { site: site.label })} onClick={() => onBack(site.key)}><BackIcon /></button>
                  )}
                  <button type="button" data-hint={formatCopy(copy.focusSite, { site: site.label })} aria-label={formatCopy(copy.focusSite, { site: site.label })} onClick={() => onFocus(site.key)}><FocusIcon /></button>
                  <button type="button" disabled={reloadBlocked} data-hint={reloadBlocked ? copy.healthReloadBlocked : formatCopy(copy.reloadSite, { site: site.label })} aria-label={formatCopy(copy.reloadSite, { site: site.label })} onClick={() => onReload(site.key)}><ReloadIcon /></button>
                </span>
              </div>
              <div className="tile-well" aria-hidden="true" />
              {loading && <div className="site-load-progress" role="progressbar" aria-label={`${site.label} · ${copy.loading}`}><span /></div>}
            </article>
          );
        })}
      </section>
      {Array.from({ length: layout.pageCount }, (_value, page) => page)
        .filter((page) => page !== layout.page)
        .map((page) => (
          <section
            id={`site-page-panel-${page}`}
            role="tabpanel"
            aria-labelledby={`site-page-tab-${page}`}
            hidden
            key={page}
          />
        ))}
    </>
  );
}

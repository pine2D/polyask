import type { SiteKey } from "../shared/contracts";
import type { SiteRunResult, SiteStatus, Tier } from "../shared/protocol";
import { normalizeSelectionMetadata } from "../shared/selection";

export interface TierCalibrationEntry {
  readonly source: "manual" | "broadcast";
  readonly runId?: string;
}

export interface TierCalibrationState {
  readonly needed: Readonly<Partial<Record<SiteKey, TierCalibrationEntry>>>;
  readonly consumedRuns: Readonly<Partial<Record<SiteKey, string>>>;
  readonly siteGen: Readonly<Partial<Record<SiteKey, number>>>;
}

export const EMPTY_TIER_CALIBRATION: TierCalibrationState = { needed: {}, consumedRuns: {}, siteGen: {} };
const HIDDEN_PHASES = new Set<SiteStatus["phase"]>(["loading", "sending", "failed", "crashed"]);

export function getSiteGen(state: TierCalibrationState, site: SiteKey): number {
  return state.siteGen[site] ?? 0;
}

export function captureSiteGens(state: TierCalibrationState, sites: readonly SiteKey[]): Partial<Record<SiteKey, number>> {
  const snapshot: Partial<Record<SiteKey, number>> = {};
  for (const site of sites) snapshot[site] = getSiteGen(state, site);
  return snapshot;
}

function clearSiteEntry(
  needed: Partial<Record<SiteKey, TierCalibrationEntry>>,
  consumedRuns: Partial<Record<SiteKey, string>>,
  site: SiteKey
): boolean {
  const prev = needed[site];
  if (!prev) return false;
  delete needed[site];
  if (prev.source === "broadcast" && prev.runId) consumedRuns[site] = prev.runId;
  return true;
}

export function recordManualTierResults(
  state: TierCalibrationState,
  tier: Tier,
  results: readonly SiteRunResult[] | null,
  startGen: Readonly<Partial<Record<SiteKey, number>>>
): TierCalibrationState {
  if (!results?.length) return state;
  const needed = { ...state.needed };
  const consumedRuns = { ...state.consumedRuns };
  let changed = false;
  for (const result of results) {
    if (getSiteGen(state, result.site) !== (startGen[result.site] ?? 0)) continue;
    if (tier === null || result.ok) {
      if (clearSiteEntry(needed, consumedRuns, result.site)) changed = true;
    } else if (result.code === "tier_unconfirmed") {
      const prev = needed[result.site];
      if (!prev || prev.source !== "manual") {
        if (prev?.source === "broadcast" && prev.runId) consumedRuns[result.site] = prev.runId;
        needed[result.site] = { source: "manual" };
        changed = true;
      }
    }
  }
  return changed ? { ...state, needed, consumedRuns } : state;
}

export function acceptSiteStatusForCalibration(state: TierCalibrationState, status: SiteStatus): TierCalibrationState {
  const site = status.site;
  if (status.phase === "loading" || status.phase === "failed" || status.phase === "crashed") {
    const needed = { ...state.needed };
    const consumedRuns = { ...state.consumedRuns };
    clearSiteEntry(needed, consumedRuns, site);
    return { needed, consumedRuns, siteGen: { ...state.siteGen, [site]: getSiteGen(state, site) + 1 } };
  }
  const runId = status.submission?.runId;
  const sel = normalizeSelectionMetadata(status).selection ?? normalizeSelectionMetadata(status.submission).selection;
  const unconfirmed = status.code === "tier_unconfirmed" || status.submission?.code === "tier_unconfirmed" || sel?.outcome === "unconfirmed";
  const needed = { ...state.needed };
  const consumedRuns = { ...state.consumedRuns };
  if (unconfirmed) {
    if (runId) {
      if (consumedRuns[site] === runId) return state;
      const prev = needed[site];
      if (prev?.source === "broadcast" && prev.runId === runId) return state;
      needed[site] = { source: "broadcast", runId };
      return { ...state, needed, consumedRuns };
    }
    if (status.phase === "warning" && status.code === "tier_unconfirmed") {
      if (needed[site]?.source === "manual") return state;
      needed[site] = { source: "manual" };
      return { ...state, needed, consumedRuns };
    }
    return state;
  }
  if (sel) {
    if (clearSiteEntry(needed, consumedRuns, site)) return { ...state, needed, consumedRuns };
  }
  return state;
}

export function syncBroadcastRunForCalibration(state: TierCalibrationState, runId: string | null): TierCalibrationState {
  const needed = { ...state.needed };
  const consumedRuns = { ...state.consumedRuns };
  let changed = false;
  for (const [key, entry] of Object.entries(needed) as [SiteKey, TierCalibrationEntry | undefined][]) {
    if (entry?.source === "broadcast" && entry.runId !== runId) {
      clearSiteEntry(needed, consumedRuns, key);
      changed = true;
    }
  }
  return changed ? { ...state, needed, consumedRuns } : state;
}

export function clearCalibrationForSites(state: TierCalibrationState, sites: readonly SiteKey[]): TierCalibrationState {
  if (!sites.length) return state;
  const needed = { ...state.needed };
  const consumedRuns = { ...state.consumedRuns };
  let changed = false;
  for (const site of sites) {
    if (clearSiteEntry(needed, consumedRuns, site)) changed = true;
  }
  return changed ? { ...state, needed, consumedRuns } : state;
}

export function visibleCalibrationSites(
  state: TierCalibrationState,
  statuses: Readonly<Record<string, SiteStatus>>,
  retrySites: readonly SiteKey[]
): ReadonlySet<SiteKey> {
  const retries = new Set(retrySites);
  const visible = new Set<SiteKey>();
  for (const site of Object.keys(state.needed) as SiteKey[]) {
    if (retries.has(site)) continue;
    const phase = statuses[site]?.phase ?? "loading";
    if (!HIDDEN_PHASES.has(phase)) visible.add(site);
  }
  return visible;
}

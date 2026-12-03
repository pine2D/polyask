import { useEffect, useMemo, useRef, useState } from "react";
import { SITE_KEYS, type SiteKey } from "../shared/contracts";
import type { PreferenceSnapshot } from "../shared/preferences";
import type { SiteRunResult, SiteStatus, Tier } from "../shared/protocol";
import { presetKey, sameTierPreset, type TierPreset } from "../shared/tier-presets";
import {
  acceptSiteStatusForCalibration,
  captureSiteGens,
  clearCalibrationForSites,
  EMPTY_TIER_CALIBRATION,
  recordManualTierResults,
  syncBroadcastRunForCalibration,
  visibleCalibrationSites,
  type TierCalibrationState
} from "./tier-calibration-state";

type PresetPair = { readonly fast: TierPreset | null; readonly think: TierPreset | null };

function presetPairs(snapshot: PreferenceSnapshot | null | undefined): Record<SiteKey, PresetPair> | null {
  if (!snapshot) return null;
  const out = {} as Record<SiteKey, PresetPair>;
  for (const site of SITE_KEYS) {
    out[site] = {
      fast: snapshot.values[presetKey(site, "fast")] ?? null,
      think: snapshot.values[presetKey(site, "think")] ?? null
    };
  }
  return out;
}

export function useTierCalibration(
  statuses: Readonly<Record<string, SiteStatus>>,
  broadcastRunId: string | null,
  retrySites: readonly SiteKey[],
  snapshot: PreferenceSnapshot | null | undefined
) {
  const [state, setState] = useState<TierCalibrationState>(EMPTY_TIER_CALIBRATION);
  const stateRef = useRef(state);
  stateRef.current = state;
  const prevRunId = useRef<string | null>(broadcastRunId);
  const prevPresets = useRef<Record<SiteKey, PresetPair> | null>(presetPairs(snapshot));

  const update = (nextFn: (current: TierCalibrationState) => TierCalibrationState): void => {
    setState((current) => {
      const next = nextFn(current);
      stateRef.current = next;
      return next;
    });
  };

  useEffect(() => {
    if (prevRunId.current === broadcastRunId) return;
    prevRunId.current = broadcastRunId;
    update((current) => syncBroadcastRunForCalibration(current, broadcastRunId));
  }, [broadcastRunId]);

  useEffect(() => {
    const next = presetPairs(snapshot);
    const prev = prevPresets.current;
    prevPresets.current = next;
    if (!next || !prev) return;
    const changed = SITE_KEYS.filter((site) =>
      !sameTierPreset(prev[site].fast, next[site].fast) || !sameTierPreset(prev[site].think, next[site].think)
    );
    if (changed.length) update((current) => clearCalibrationForSites(current, changed));
  }, [snapshot]);

  const acceptStatus = useRef((status: SiteStatus) => {
    update((current) => acceptSiteStatusForCalibration(current, status));
  }).current;

  const reset = useRef(() => {
    stateRef.current = EMPTY_TIER_CALIBRATION;
    setState(EMPTY_TIER_CALIBRATION);
  }).current;

  const wrap = (
    changeTier: (tier: Tier, isCurrent?: () => boolean) => Promise<readonly SiteRunResult[] | null>
  ) => async (tier: Tier, isCurrent?: () => boolean): Promise<readonly SiteRunResult[] | null> => {
    const startGen = captureSiteGens(stateRef.current, SITE_KEYS);
    const results = await changeTier(tier, isCurrent);
    update((current) => recordManualTierResults(current, tier, results, startGen));
    return results;
  };

  const sites = useMemo(
    () => visibleCalibrationSites(state, statuses, retrySites),
    [state, statuses, retrySites]
  );

  return { sites, acceptStatus, reset, wrap };
}

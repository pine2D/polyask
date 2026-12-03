import assert from "node:assert/strict";
import test from "node:test";
import { SiteFrames } from "../src/renderer/site-frames";
import {
  acceptSiteStatusForCalibration,
  captureSiteGens,
  clearCalibrationForSites,
  EMPTY_TIER_CALIBRATION,
  recordManualTierResults,
  syncBroadcastRunForCalibration,
  visibleCalibrationSites
} from "../src/renderer/tier-calibration-state";
import { SITES } from "../src/main/sites";
import { getCopy } from "../src/shared/copy";
import type { SiteKey } from "../src/shared/contracts";
import type { SiteStatus } from "../src/shared/protocol";
import { mountDom } from "./ui/dom-harness";

test("broadcast tier_unconfirmed clears on manual success and is never resurrected by later complete republish", () => {
  let state = acceptSiteStatusForCalibration(EMPTY_TIER_CALIBRATION, {
    site: "chatgpt",
    phase: "warning",
    code: "tier_unconfirmed",
    submission: { runId: "run-1", state: "sent", code: "tier_unconfirmed", selection: { requested: "think", outcome: "unconfirmed" } }
  });
  const statuses: Record<string, SiteStatus> = {
    chatgpt: { site: "chatgpt", phase: "generating", submission: { runId: "run-1", state: "sent", code: "tier_unconfirmed" } }
  };
  assert.equal(visibleCalibrationSites(state, statuses, []).has("chatgpt"), true);

  const startGen = captureSiteGens(state, ["chatgpt"]);
  state = recordManualTierResults(state, "fast", [{ site: "chatgpt", ok: true }], startGen);
  assert.equal(visibleCalibrationSites(state, statuses, []).has("chatgpt"), false);

  // Later status republish for the same runId must not resurrect the cleared button.
  state = acceptSiteStatusForCalibration(state, {
    site: "chatgpt",
    phase: "complete",
    submission: { runId: "run-1", state: "sent", code: "tier_unconfirmed", selection: { requested: "think", outcome: "unconfirmed" } }
  });
  assert.equal(visibleCalibrationSites(state, { chatgpt: { site: "chatgpt", phase: "complete" } }, []).has("chatgpt"), false);
});

test("crash, reload, new non-participating broadcast run, and preset save each hide stale calibration entries", () => {
  let state = acceptSiteStatusForCalibration(EMPTY_TIER_CALIBRATION, {
    site: "gemini",
    phase: "warning",
    code: "tier_unconfirmed",
    submission: { runId: "run-1", state: "sent", code: "tier_unconfirmed" }
  });
  assert.equal(visibleCalibrationSites(state, { gemini: { site: "gemini", phase: "warning" } }, []).has("gemini"), true);

  // Crash clears and hides.
  const crashed = acceptSiteStatusForCalibration(state, { site: "gemini", phase: "crashed" });
  assert.equal(visibleCalibrationSites(crashed, { gemini: { site: "gemini", phase: "ready" } }, []).has("gemini"), false);

  // New broadcast run where gemini does not participate clears stale run-1 warning.
  const nextRun = syncBroadcastRunForCalibration(state, "run-2");
  assert.equal(visibleCalibrationSites(nextRun, { gemini: { site: "gemini", phase: "complete" } }, []).has("gemini"), false);

  // Saving/resetting preset clears calibration entry.
  const saved = clearCalibrationForSites(state, ["gemini"]);
  assert.equal(visibleCalibrationSites(saved, { gemini: { site: "gemini", phase: "warning" } }, []).has("gemini"), false);
});

test("navigation during in-flight manual tier switch drops late tier_unconfirmed reply (B8)", () => {
  const startGen = captureSiteGens(EMPTY_TIER_CALIBRATION, ["kimi"]);
  let state = acceptSiteStatusForCalibration(EMPTY_TIER_CALIBRATION, { site: "kimi", phase: "loading" });
  state = recordManualTierResults(state, "think", [{ site: "kimi", ok: false, code: "tier_unconfirmed" }], startGen);
  assert.equal(visibleCalibrationSites(state, { kimi: { site: "kimi", phase: "ready" } }, []).has("kimi"), false);

  // Fresh TaskSetup/toolbar failure after reload lights the button cleanly.
  const freshGen = captureSiteGens(state, ["kimi"]);
  state = recordManualTierResults(state, "think", [{ site: "kimi", ok: false, code: "tier_unconfirmed" }], freshGen);
  assert.equal(visibleCalibrationSites(state, { kimi: { site: "kimi", phase: "ready" } }, []).has("kimi"), true);

  // Retry sites take priority over calibration button.
  assert.equal(visibleCalibrationSites(state, { kimi: { site: "kimi", phase: "ready" } }, ["kimi"]).has("kimi"), false);
});

test("SiteFrames shows .site-calibrate outside .site-state on unresolved tier_unconfirmed and hides on busy/retry/loading", async () => {
  const chatgpt = SITES.find((s) => s.key === "chatgpt")!;
  const copy = getCopy("zh-CN");
  const clicked: SiteKey[] = [];
  const noop = () => undefined;
  const render = (status: SiteStatus, calibrateSites: ReadonlySet<SiteKey>, retrySites: readonly SiteKey[] = []) => (
    <SiteFrames
      copy={copy}
      sites={[chatgpt]}
      statuses={{ chatgpt: status }}
      selected={new Set<SiteKey>(["chatgpt"])}
      layout={{ mode: "overview", focused: "chatgpt", page: 0, pageCount: 1,
        placements: [{ key: "chatgpt", bounds: { x: 0, y: 0, width: 220, height: 420 } }] }}
      history={{}}
      retrySites={retrySites}
      calibrateSites={calibrateSites}
      onCalibrateTier={(site) => clicked.push(site)}
      onToggle={noop} onFocus={noop} onReload={noop} onBack={noop}
    />
  );

  const h = await mountDom(render({ site: "chatgpt", phase: "ready" }, new Set()));
  try {
    assert.equal(h.document.querySelector(".site-calibrate") === null, true, "no persistent calibrate button by default");

    await h.render(render({ site: "chatgpt", phase: "warning", code: "tier_unconfirmed" }, new Set<SiteKey>(["chatgpt"])));
    const btn = h.document.querySelector<HTMLButtonElement>(".site-calibrate");
    assert.equal(btn === null, false, "calibrate button shown on tier_unconfirmed");
    assert.equal(btn!.closest(".site-state") === null, true, "independent of .site-state so narrow <=240px tiles keep it");
    await h.click(btn!);
    assert.deepEqual(clicked, ["chatgpt"]);

    await h.render(render({ site: "chatgpt", phase: "loading" }, new Set<SiteKey>(["chatgpt"])));
    assert.equal(h.document.querySelector(".site-calibrate") === null, true, "hidden during loading");

    await h.render(render({ site: "chatgpt", phase: "warning", code: "tier_unconfirmed" }, new Set<SiteKey>(["chatgpt"]), ["chatgpt"]));
    assert.equal(h.document.querySelector(".site-calibrate") === null, true, "hidden when retry button is active");
  } finally {
    await h.close();
  }
});

import { closeSync, mkdirSync, openSync, writeSync } from "node:fs";
import { dirname } from "node:path";

import type { BrowserWindow } from "electron";

import type { SiteKey } from "../shared/contracts";
import type { SiteStatus } from "../shared/protocol";
import type { RuntimeInfo } from "../shared/runtime";

type ScalarDetail = Readonly<Record<string, string | number | boolean>>;

export interface StartupTrace {
  readonly mark: (event: string, detail?: ScalarDetail) => void;
  readonly markOnce: (event: string, detail?: ScalarDetail) => void;
  readonly bindWindow: (window: BrowserWindow, selectedSites: readonly SiteKey[], runtime: RuntimeInfo) => void;
  readonly noteSiteStatus: (status: SiteStatus) => void;
  readonly dispose: () => void;
}

const NOOP_TRACE: StartupTrace = Object.freeze({
  mark() {},
  markOnce() {},
  bindWindow() {},
  noteSiteStatus() {},
  dispose() {}
});

const MAX_EVENTS = 128;
const TRACE_WINDOW_MS = 60_000;
const SETTLED_PHASES = new Set<SiteStatus["phase"]>(["ready", "failed", "crashed"]);

function roundMs(value: number): number {
  return Math.round(value * 10) / 10;
}

function parseOriginMs(raw: string | undefined): number | null {
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

// Explicit local startup profiling only: no URLs, paths, account data or prompt text.
// Normal runs without POLYASK_STARTUP_TRACE allocate no file descriptors, timers or listeners.
export function createStartupTrace(env: NodeJS.ProcessEnv = process.env): StartupTrace {
  const path = env.POLYASK_STARTUP_TRACE?.trim();
  if (!path) return NOOP_TRACE;
  let fd: number;
  try {
    mkdirSync(dirname(path), { recursive: true });
    fd = openSync(path, "wx");
  } catch {
    return NOOP_TRACE;
  }

  const startedPerf = performance.now();
  const originMs = parseOriginMs(env.POLYASK_STARTUP_ORIGIN_MS);
  const onceEvents = new Set<string>();
  const expectedSites = new Set<SiteKey>();
  const settledSites = new Set<SiteKey>();
  const removers: (() => void)[] = [];
  let stopped = false;
  let count = 0;
  let timeout: ReturnType<typeof setTimeout> | null = null;

  const dispose = () => {
    if (stopped) return;
    stopped = true;
    if (timeout) {
      clearTimeout(timeout);
      timeout = null;
    }
    for (const remove of removers) remove();
    removers.length = 0;
    try { closeSync(fd); } catch { /* ignore close error */ }
  };

  const write = (event: string, detail?: ScalarDetail) => {
    if (stopped) return;
    const elapsedMs = roundMs(performance.now() - startedPerf);
    const sinceOriginMs = originMs === null ? undefined : roundMs(Date.now() - originMs);
    const row = {
      schema: 1,
      event,
      elapsedMs,
      ...(sinceOriginMs !== undefined ? { sinceOriginMs } : {}),
      ...(detail ? { detail } : {})
    };
    try {
      writeSync(fd, `${JSON.stringify(row)}\n`, null, "utf8");
      count++;
      if (count >= MAX_EVENTS) dispose();
    } catch {
      dispose();
    }
  };

  const markOnce = (event: string, detail?: ScalarDetail) => {
    if (stopped || onceEvents.has(event)) return;
    onceEvents.add(event);
    write(event, detail);
  };

  timeout = setTimeout(dispose, TRACE_WINDOW_MS);
  timeout.unref?.();
  write("main:module", {
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron ?? "",
    chrome: process.versions.chrome ?? ""
  });

  return {
    mark: write,
    markOnce,
    bindWindow: (window, selectedSites, runtime) => {
      if (stopped) return;
      expectedSites.clear();
      settledSites.clear();
      for (const site of selectedSites) expectedSites.add(site);
      write("main:window-created", {
        version: runtime.version,
        distribution: runtime.distribution,
        preview: Boolean(runtime.preview),
        selectedCount: selectedSites.length
      });
      const onReadyToShow = () => markOnce("main:shell-ready-to-show");
      const onShow = () => markOnce("main:shell-shown");
      const onClosed = () => dispose();
      window.once("ready-to-show", onReadyToShow);
      window.once("show", onShow);
      window.once("closed", onClosed);
      removers.push(() => {
        window.removeListener("ready-to-show", onReadyToShow);
        window.removeListener("show", onShow);
        window.removeListener("closed", onClosed);
      });
    },
    noteSiteStatus: (status) => {
      if (stopped || expectedSites.size === 0) return;
      if (!expectedSites.has(status.site) || !SETTLED_PHASES.has(status.phase)) return;
      if (settledSites.has(status.site)) return;
      settledSites.add(status.site);
      if (settledSites.size === 1) {
        markOnce("site:first-settled", { site: status.site, phase: status.phase, total: expectedSites.size });
      }
      if (settledSites.size === expectedSites.size) {
        markOnce("site:all-settled", { total: expectedSites.size });
      }
    },
    dispose
  };
}

import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { BrowserWindow } from "electron";

import { createStartupTrace } from "../src/main/startup-trace";

function fakeWindow(): BrowserWindow & EventEmitter {
  return new EventEmitter() as BrowserWindow & EventEmitter;
}

test("startup trace is opt-in and attaches no listeners when disabled", () => {
  const win = fakeWindow();
  const trace = createStartupTrace({});
  trace.mark("main:app-ready");
  trace.bindWindow(win, ["claude"], { version: "1.37.2", distribution: "installed" });
  trace.noteSiteStatus({ site: "claude", phase: "ready" });
  assert.equal(win.eventNames().length, 0);
  trace.dispose();
});

test("startup trace writes sanitized milestones, deduplicates once events, and cleans up on close", () => {
  const dir = mkdtempSync(join(tmpdir(), "polyask-startup-trace-"));
  const file = join(dir, "startup.jsonl");
  try {
    const win = fakeWindow();
    const origin = Date.now() - 50;
    const trace = createStartupTrace({
      POLYASK_STARTUP_TRACE: file,
      POLYASK_STARTUP_ORIGIN_MS: String(origin)
    });
    trace.mark("main:app-ready");
    trace.bindWindow(win, ["claude", "chatgpt"], { version: "1.37.2", distribution: "portable", preview: true });
    trace.markOnce("main:bootstrap-handled");
    trace.markOnce("main:bootstrap-handled");
    win.emit("ready-to-show");
    win.emit("show");
    trace.noteSiteStatus({ site: "claude", phase: "loading" });
    trace.noteSiteStatus({ site: "claude", phase: "ready", code: "PRIVATE_CODE" as never });
    trace.noteSiteStatus({ site: "chatgpt", phase: "failed" });
    win.emit("closed");
    trace.mark("after-close-ignored");

    assert.equal(win.eventNames().length, 0);
    const rows = readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const events = rows.map((row) => row.event);
    assert.deepEqual(events, [
      "main:module",
      "main:app-ready",
      "main:window-created",
      "main:bootstrap-handled",
      "main:shell-ready-to-show",
      "main:shell-shown",
      "site:first-settled",
      "site:all-settled"
    ]);
    assert.ok(rows.every((row) => row.schema === 1 && typeof row.elapsedMs === "number" && typeof row.sinceOriginMs === "number"));
    assert.equal(JSON.stringify(rows).includes("PRIVATE_CODE"), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("startup trace refuses to overwrite an existing file", () => {
  const dir = mkdtempSync(join(tmpdir(), "polyask-startup-trace-wx-"));
  const file = join(dir, "existing.jsonl");
  try {
    writeFileSync(file, "keep\n", "utf8");
    const win = fakeWindow();
    const trace = createStartupTrace({ POLYASK_STARTUP_TRACE: file });
    trace.bindWindow(win, ["claude"], { version: "1.37.2", distribution: "installed" });
    trace.mark("main:app-ready");
    trace.dispose();
    assert.equal(existsSync(file), true);
    assert.equal(readFileSync(file, "utf8"), "keep\n");
    assert.equal(win.eventNames().length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  launchRuntime,
  packageApplication,
  stopRuntime,
  waitForJson
} from "./runtime-runner.mjs";

if (!process.argv.includes("--skip-package")) packageApplication();

const offline = process.argv.includes("--offline");

async function runFreshSmoke() {
  let runtime;
  try {
    runtime = await launchRuntime("polyask-smoke-fresh-", (directory) => ({
      POLYASK_DIAGNOSTICS_FILE: join(directory, "diagnostic.json")
    }), { offline });
    const snapshot = await waitForJson(
      runtime.environment.POLYASK_DIAGNOSTICS_FILE,
      runtime.child,
      (text) => JSON.parse(text),
      45_000
    );
    assert.equal(snapshot.ok, true, snapshot.violations?.join(","));
    assert.equal(snapshot.shellCount, 1);
    assert.equal(snapshot.sites.length, 0);
    assert.equal(snapshot.layout.placements.length, 0);
    return snapshot;
  } catch (error) {
    if (runtime?.logs()) console.error(runtime.logs());
    throw error;
  } finally {
    if (runtime) await stopRuntime(runtime);
  }
}

async function runExistingNineSiteSmoke() {
  let runtime;
  try {
    runtime = await launchRuntime("polyask-smoke-existing-", (directory) => {
      const userData = join(directory, "user-data");
      mkdirSync(userData, { recursive: true });
      // Pre-create polyask.sqlite to match an existing profile whose default workspace opens all nine sites.
      const db = new DatabaseSync(join(userData, "polyask.sqlite"));
      db.close();
      return { POLYASK_DIAGNOSTICS_FILE: join(directory, "diagnostic.json") };
    }, { offline });
    const snapshot = await waitForJson(
      runtime.environment.POLYASK_DIAGNOSTICS_FILE,
      runtime.child,
      (text) => JSON.parse(text),
      45_000
    );
    assert.equal(snapshot.ok, true, snapshot.violations?.join(","));
    assert.equal(snapshot.shellCount, 1);
    assert.equal(snapshot.sites.length, 9);
    assert.equal(new Set(snapshot.sites.map((site) => site.webContentsId)).size, 9);
    assert.ok(snapshot.sites.every((site) => site.partition === "persist:polyask-sites"));
    assert.ok(snapshot.sites.every((site) => site.sameSession));
    assert.ok(snapshot.sites.every((site) => site.sandbox && site.contextIsolation && !site.nodeIntegration));
    const attached = snapshot.sites.filter((site) => site.attached);
    // 所有已勾选站点（默认九站）都必须挂在视图树里且有正尺寸：未挂载的视图页面视口是 0×0，
    // findComposer 恒 null，群发对它必然 composer_not_found。当前页最多 4 格，是 attached 的子集。
    assert.equal(attached.length, 9);
    assert.ok(snapshot.layout.placements.length > 0 && snapshot.layout.placements.length <= 4);
    assert.ok(attached.every((site) => site.bounds.width > 0 && site.bounds.height > 0));
    const attachedKeys = new Set(attached.map((site) => site.site));
    assert.ok(snapshot.layout.placements.every((placement) => attachedKeys.has(placement.key)));
    return { snapshot, attached };
  } catch (error) {
    if (runtime?.logs()) console.error(runtime.logs());
    throw error;
  } finally {
    if (runtime) await stopRuntime(runtime);
  }
}

const fresh = await runFreshSmoke();
const existing = await runExistingNineSiteSmoke();
console.log(
  `smoke passed: fresh(shell=${fresh.shellCount}, sites=${fresh.sites.length}) existing(shell=${existing.snapshot.shellCount}, sites=${existing.snapshot.sites.length}, attached=${existing.attached.length})`
);

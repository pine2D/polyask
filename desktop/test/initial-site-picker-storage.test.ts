import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { BackupService } from "../src/main/backup-service";
import { DesktopDatabase } from "../src/main/database";
import { buildDiagnosticSnapshot } from "../src/main/diagnostics";
import { SITES } from "../src/main/sites";
import { SyncRepository } from "../src/main/sync-repository";
import { INITIAL_SITE_PICKER_META_KEY, WorkspaceService } from "../src/main/workspace-service";
import { SITE_KEYS } from "../src/shared/contracts";

function createWorkspace(database: DesktopDatabase, now = 1_000) {
  return new WorkspaceService(database.state, database.meta, () => {}, {
    now: () => now,
    createDeviceId: () => "local"
  });
}

test("fresh on-disk database marks initial setup while reopened and existing databases keep all nine sites", () => {
  const dir = mkdtempSync(join(tmpdir(), "polyask-fresh-picker-"));
  const dbPath = join(dir, "polyask.sqlite");
  try {
    const freshDb = DesktopDatabase.open(dbPath);
    assert.equal(freshDb.createdFresh, true);
    freshDb.meta.put(INITIAL_SITE_PICKER_META_KEY, true);
    const freshWorkspace = createWorkspace(freshDb);
    assert.deepEqual(freshWorkspace.getState().selectedSites, []);
    assert.deepEqual(freshWorkspace.getState().participatingSites, []);
    assert.equal(freshWorkspace.getState().needsSiteSetup, true);
    freshDb.close();

    // Closing before choosing sites keeps the first-run picker active on next launch.
    const reopened = DesktopDatabase.open(dbPath);
    assert.equal(reopened.createdFresh, false);
    const reopenedWorkspace = createWorkspace(reopened);
    assert.deepEqual(reopenedWorkspace.getState().selectedSites, []);
    assert.equal(reopenedWorkspace.getState().needsSiteSetup, true);

    // Selecting sites writes workspace and clears the local meta flag.
    const picked = reopenedWorkspace.setSelection(["chatgpt", "deepseek", "kimi"]);
    assert.deepEqual(picked.selectedSites, ["chatgpt", "deepseek", "kimi"]);
    assert.deepEqual(picked.participatingSites, ["chatgpt", "deepseek", "kimi"]);
    assert.equal(picked.needsSiteSetup, undefined);
    assert.equal(reopened.meta.has(INITIAL_SITE_PICKER_META_KEY), false);
    reopened.close();

    // Upgrading existing users already have polyask.sqlite without the flag and never see needsSiteSetup.
    const existingPath = join(dir, "existing.sqlite");
    const seeded = DesktopDatabase.open(existingPath);
    seeded.close();
    const upgraded = DesktopDatabase.open(existingPath);
    assert.equal(upgraded.createdFresh, false);
    const upgradedWorkspace = createWorkspace(upgraded);
    assert.deepEqual(upgradedWorkspace.getState().selectedSites, [...SITE_KEYS]);
    assert.equal(upgradedWorkspace.getState().needsSiteSetup, undefined);
    upgraded.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("initial site picker meta key never enters outbox, sync, or backup and clears on reset or backup restore", () => {
  const fixture = JSON.parse(readFileSync(join(__dirname, "fixtures/initial-site-picker-local-meta-v1.json"), "utf8"));
  const db = DesktopDatabase.open(":memory:");
  const backup = new BackupService(db, { deviceId: () => "local", now: () => 100 });
  try {
    db.meta.put("deviceId", "local");
    assert.equal(db.meta.get(INITIAL_SITE_PICKER_META_KEY), fixture.default.initialSitePickerPending);
    db.meta.put(INITIAL_SITE_PICKER_META_KEY, fixture.fresh.initialSitePickerPending);
    assert.equal(db.outbox.ready(0).length, 0);

    const fragment = new SyncRepository(db).localStateFragment();
    assert.equal(JSON.stringify(fragment).includes(INITIAL_SITE_PICKER_META_KEY), false);
    assert.equal(fragment.settings["amsConsole.selected"], undefined);
    assert.equal(fragment.settings["amsConsole.siteOrder"], undefined);
    assert.equal(fragment.settings["amsConsole.tier"], undefined);

    const exported = backup.export();
    assert.equal(JSON.stringify(exported).includes(INITIAL_SITE_PICKER_META_KEY), false);

    // Restoring a workspace backup completes setup and clears the pending flag.
    const source = DesktopDatabase.open(":memory:");
    try {
      source.meta.put("deviceId", "source");
      createWorkspace(source, 200).setSelection(["claude", "kimi"]);
      const sourceBackup = new BackupService(source, { deviceId: () => "source", now: () => 200 });
      try {
        const preview = backup.preview(sourceBackup.export());
        backup.apply(preview.token, ["workspace:workspace"]);
      } finally {
        sourceBackup.dispose();
      }
    } finally {
      source.close();
    }
    assert.equal(db.meta.has(INITIAL_SITE_PICKER_META_KEY), false);
    assert.deepEqual(createWorkspace(db).getState().selectedSites, ["claude", "kimi"]);

    db.meta.put(INITIAL_SITE_PICKER_META_KEY, true);
    db.resetLocalData();
    for (const key of fixture.resetRemoves) assert.equal(db.meta.has(key), false);
    assert.equal(db.meta.get("deviceId"), "local");
  } finally {
    backup.dispose();
    db.close();
  }
});

test("fresh profile Drive sync never overwrites another device and only dismisses picker on persisted remote workspace", () => {
  const existing = DesktopDatabase.open(":memory:");
  const fresh = DesktopDatabase.open(":memory:");
  try {
    existing.meta.put("deviceId", "aaa-existing");
    fresh.meta.put("deviceId", "zzz-fresh");
    fresh.meta.put(INITIAL_SITE_PICKER_META_KEY, true);
    const existingSync = new SyncRepository(existing);
    const freshSync = new SyncRepository(fresh);
    const existingWorkspace = createWorkspace(existing, 500);
    const freshWorkspace = createWorkspace(fresh, 500);

    // 1. Fresh device connecting an empty Drive keeps its picker active.
    const emptyResult = freshSync.applyStateFragments({});
    assert.equal(emptyResult.changed, false);
    assert.equal(freshWorkspace.getState().needsSiteSetup, true);
    assert.deepEqual(freshWorkspace.getState().selectedSites, []);

    // 2. Fresh device with higher deviceId never overwrites an existing unedited updatedAt:0 device,
    //    and pulling an unedited updatedAt:0 remote fragment keeps the fresh picker active.
    const freshFragment = freshSync.localStateFragment();
    existingSync.applyStateFragments({ fresh: freshFragment });
    assert.deepEqual(existingWorkspace.getState().selectedSites, [...SITE_KEYS]);

    freshSync.applyStateFragments({ existing: existingSync.localStateFragment() });
    assert.equal(freshWorkspace.getState().needsSiteSetup, true);
    assert.deepEqual(freshWorkspace.getState().selectedSites, []);

    // 3. Once the existing device has a real persisted workspace (updatedAt > 0), fresh adopts it and clears the picker.
    existingWorkspace.setSelection(["claude", "chatgpt", "deepseek"]);
    const adopted = freshSync.applyStateFragments({ existing: existingSync.localStateFragment() });
    assert.equal(adopted.changed, true);
    assert.equal(freshWorkspace.getState().needsSiteSetup, undefined);
    assert.equal(fresh.meta.has(INITIAL_SITE_PICKER_META_KEY), false);
    assert.deepEqual(freshWorkspace.getState().selectedSites, ["claude", "chatgpt", "deepseek"]);
  } finally {
    existing.close();
    fresh.close();
  }
});

test("setParticipation on a pending fresh profile never silently expands to all nine sites", () => {
  const db = DesktopDatabase.open(":memory:");
  try {
    db.meta.put("deviceId", "local");
    db.meta.put(INITIAL_SITE_PICKER_META_KEY, true);
    const workspace = createWorkspace(db, 100);
    assert.throws(() => workspace.setParticipation(["claude"]), /invalid_site_selection/);
    const state = workspace.setParticipation([]);
    assert.deepEqual(state.selectedSites, []);
    assert.deepEqual(state.participatingSites, []);
  } finally {
    db.close();
  }
});

test("diagnostics accept zero sites only when allowEmptySites is explicitly requested", () => {
  const layout = { mode: "overview" as const, focused: SITES[0].key, page: 0, pageCount: 1, placements: [] };
  const strict = buildDiagnosticSnapshot({ shellId: 1, sites: [], layout });
  assert.equal(strict.ok, false);
  assert.ok(strict.violations.includes("site_count"));

  const allowed = buildDiagnosticSnapshot({ shellId: 1, sites: [], layout, allowEmptySites: true });
  assert.equal(allowed.ok, true);
  assert.deepEqual(allowed.violations, []);
});

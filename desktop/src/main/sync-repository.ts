import { SyncImageStore } from "./sync-image-store";
import { isStoredQuestionAttachments } from "../shared/question-attachments";
import { projectPreferences, applyPreferences } from './sync-preferences';
import { projectDrafts, applyDrafts, carriedSettings, draftFromSetting } from './sync-drafts';
import { draftFormat } from '../shared/drafts';
import { purgeDraftTombstones } from './draft-retention';
import { projectGroups } from './sync-groups';
import { terminalDraftSettings } from './sync-draft-merge';
import { isStoredQuestion, isStoredQuestionAnswer } from "../shared/question-history";
import { createHash } from "node:crypto";

import {
  isArchiveRecord,
  type ArchiveTombstone,
  type StoredArchive
} from "../shared/archive";
import { isStoredDecision, type StoredDecision } from "../shared/decision";
import { isStoredTaskFolder, isStoredFolderMembership, type StoredTaskFolder, type StoredFolderMembership } from "../shared/task-folder";
import { SITE_KEYS, type SiteKey } from "../shared/contracts";
import type { Tier } from "../shared/protocol";
import {
  isStoredPromptTemplate,
  promptTemplatesToStateFragment,
  type StoredPromptTemplate
} from "../shared/prompt-library";
import {
  compareSyncVersion,
  isHistoryRecord,
  mergeHistoryRecords,
  mergeStateFragments,
  SYNC_SCHEMA,
  validSyncTime,
  type OutboxOperation,
  type StateFragment,
  type StoredHistory,
  type SyncStatus,
  type VersionedSyncValue
} from "../shared/sync";
import type { WorkspaceGroup } from "../shared/workspace";
import { normalizeSelection } from "../shared/workspace";
import type { DesktopDatabase } from "./database";
import type { DriveFile } from "./drive-client";
import { SITES } from "./sites";
import { PARTICIPATION_SETTING, type StoredParticipation } from '../shared/workspace-participation';
import { participationFromSetting, projectParticipation } from './sync-participation';
import { INITIAL_SITE_PICKER_META_KEY } from "./workspace-service";

export interface SyncConfig {
  readonly connected: boolean;
  readonly readOnly: boolean;
  readonly pageToken?: string;
  readonly stateFileId?: string;
  readonly lastSuccessAt?: number;
  readonly errorCount: number;
  readonly state: SyncStatus["state"];
  readonly reason?: string;
  readonly diagnostic?: string;
  readonly clearRunning?: boolean;
  readonly clearProgress?: number;
  readonly tokenStored?: boolean;
  /** 触发只读锁的远端文件及其 schema；本机升级后重扫再解除。 */
  readonly futureFiles?: Readonly<Record<string, number>>;
  /** 旧版只存 fileId 列表、不知道 schema；读到时按 SYNC_SCHEMA+1 兜底，写回时改存 futureFiles。 */
  readonly futureFileIds?: readonly string[];
}

interface StoredWorkspace {
  readonly selectedSites: readonly SiteKey[];
  readonly participation?: StoredParticipation;
  readonly tier: Tier;
  readonly updatedAt: number;
  readonly deviceId: string;
}

const DEFAULT_CONFIG: SyncConfig = { connected: false, readOnly: false, errorCount: 0, state: "idle" };
const hostFor = (key: SiteKey) => SITES.find((site) => site.key === key)?.host;
const keyFor = (host: string) => SITES.find((site) => site.host === host)?.key;

export class SyncRepository {
  private readonly images: SyncImageStore;
  constructor(private readonly database: DesktopDatabase, private readonly now: () => number = Date.now) { this.images = new SyncImageStore(database); }
  imageSyncEnabled(): boolean { return this.images.enabled(); }
  setImageSyncEnabled(enabled: boolean): void { this.images.setEnabled(enabled); }
  imageLifecycle(): number { return this.database.questions.lifecycle; }
  imageManifest(id: string) { return this.database.questionAttachments.get(id); }
  importQuestionAttachments(value: unknown): boolean {
    if (!isStoredQuestionAttachments(value)) return false;
    try { this.database.questionAttachments.put(value, false); return true; } catch { return false; }
  }
  imageOperationEligible(operation: OutboxOperation): boolean { return this.images.eligible(operation); }

  deviceId(): string {
    const id = this.database.meta.get<unknown>("deviceId");
    if (typeof id !== "string" || !id) throw new Error("device_id_missing");
    return id;
  }

  config(): SyncConfig {
    return { ...DEFAULT_CONFIG, ...this.database.meta.get<Partial<SyncConfig>>("syncConfig") };
  }

  saveConfig(patch: Partial<SyncConfig>): SyncConfig {
    return this.database.meta.put("syncConfig", { ...this.config(), ...patch });
  }

  localStateFragment(): StateFragment {
    // meta.globalPromptShortcut, meta.commandPaletteShortcut, meta.lastProtectedRuntime and meta.initialSitePickerPending are device-local: never project them or apply them from shared preferences.
    const deviceId = this.deviceId();
    const storedWorkspace = this.database.state.get<StoredWorkspace>("workspace");
    const pendingInitialSetup = !storedWorkspace && this.database.meta.get(INITIAL_SITE_PICKER_META_KEY) === true;
    const workspace = storedWorkspace ?? {
      selectedSites: pendingInitialSetup ? [] : [...SITE_KEYS], tier: null, updatedAt: 0, deviceId
    };
    const remoteStates = this.remoteStates();
    // Lost upload acknowledgements can leave several own fragments. Carry their
    // merged winners before duplicate convergence removes any physical copy.
    const ownFragments = Object.values(remoteStates).filter(state => state.deviceId === deviceId);
    const previous = mergeStateFragments(ownFragments).materialized;
    const selected = Object.fromEntries(workspace.selectedSites.flatMap((key) => {
      const host = hostFor(key);
      return host ? [[host, true]] : [];
    }));
    // Fresh profiles waiting on first-time site selection omit workspace keys so they never beat another device's unedited updatedAt:0 default.
    const workspaceSettings: Record<string, VersionedSyncValue> = pendingInitialSetup ? {} : {
      "amsConsole.selected": {
        value: { ...unknownSelection(remoteStates), ...selected },
        updatedAt: workspace.updatedAt,
        deviceId
      },
      "amsConsole.siteOrder": {
        value: projectedSiteOrder(workspace.selectedSites, remoteStates),
        updatedAt: workspace.updatedAt,
        deviceId
      },
      "amsConsole.tier": { value: workspace.tier ?? "", updatedAt: workspace.updatedAt, deviceId }
    };
    const settings = {
      ...carriedSettings({ ...previous, settings: { ...previous.settings, ...terminalDraftSettings(ownFragments) } }, this.database.meta),
      ...projectPreferences(this.database.state),
      ...projectDrafts(this.database.state, this.database.meta),
      ...projectParticipation(workspace.participation, remoteStates),
      ...workspaceSettings
    };
    // Unknown hosts in a group's cloud copy are kept, never truncated (see sync-groups.ts).
    const groups = projectGroups(this.database.state.list<WorkspaceGroup>("group:"), remoteStates);
    const localTemplates = this.database.state.list<unknown>("template:").filter(isStoredPromptTemplate);
    const templates = mergeStateFragments([
      previous ?? { schema: SYNC_SCHEMA, deviceId, settings: {}, templates: {}, groups: {} },
      {
        schema: SYNC_SCHEMA,
        deviceId,
        settings: {},
        templates: promptTemplatesToStateFragment(localTemplates, deviceId),
        groups: {}
      }
    ]).materialized.templates;
    const extendedDrafts = Object.entries(settings).some(([key, setting]) => {
      if (!key.startsWith("polyask.draft.")) return false;
      if ((setting.value as { format?: number })?.format === 2) return true;
      const draft = draftFromSetting(setting);
      return draft !== null && draftFormat(draft) === 2;
    });
    return { schema: extendedDrafts ? 6 : SYNC_SCHEMA, deviceId, settings, templates, groups };
  }

  applyStateFragments(remoteStates: Readonly<Record<string, StateFragment>>): { readonly changed: boolean; readonly readOnly: boolean; readonly corrupt: number } {
    this.database.meta.put("remoteStates", remoteStates);
    const merged = mergeStateFragments([...Object.values(remoteStates), this.localStateFragment()]);
    this.database.meta.put("materializedState", merged.materialized);
    const selectedSetting = merged.settings["amsConsole.selected"];
    const tierSetting = merged.settings["amsConsole.tier"];
    const current = this.database.state.get<StoredWorkspace>("workspace");
    const pendingInitialSetup = !current && this.database.meta.get(INITIAL_SITE_PICKER_META_KEY) === true;
    const selectedSites = selectionFromSetting(selectedSetting, merged.settings["amsConsole.siteOrder"]) ?? current?.selectedSites ?? [...SITE_KEYS];
    const tier = tierSetting?.value === "fast" || tierSetting?.value === "think" ? tierSetting.value : null;
    const updatedAt = Math.max(selectedSetting?.updatedAt ?? 0, tierSetting?.updatedAt ?? 0, current?.updatedAt ?? 0);
    const deviceId = compareSyncVersion(selectedSetting ?? {}, tierSetting ?? {}) >= 0
      ? selectedSetting?.deviceId : tierSetting?.deviceId;
    let changed = applyPreferences(this.database.state, merged.settings);
    if (this.database.meta.get('draftSyncEnabled') === true) {
      changed = applyDrafts(this.database.state, { ...merged.settings,
        ...terminalDraftSettings([...Object.values(remoteStates), this.localStateFragment()]) }, this.now()) || changed;
    }
    purgeDraftTombstones(this.database.state, remoteStates, this.now());
    const participationSetting = merged.settings[PARTICIPATION_SETTING];
    const participation = participationFromSetting(participationSetting) ?? current?.participation ?? (participationSetting
      ? { sites: [], updatedAt: participationSetting.updatedAt, deviceId: participationSetting.deviceId } : undefined);
    const nextWorkspace = { selectedSites, tier, updatedAt, deviceId: deviceId || current?.deviceId || this.deviceId(),
      ...(participation ? { participation } : {}) };
    if (pendingInitialSetup && updatedAt === 0 && !participation) {
      // Keep the first-run site picker active when connecting an empty or unedited default cloud state.
    } else if (JSON.stringify(nextWorkspace) !== JSON.stringify(current)) {
      this.database.state.put("workspace", nextWorkspace, Math.max(updatedAt, participation?.updatedAt ?? 0), false);
      if (pendingInitialSetup) this.database.meta.delete(INITIAL_SITE_PICKER_META_KEY);
      changed = true;
    }
    for (const group of Object.values(merged.materialized.groups)) {
      const next = syncGroup(group);
      if (!next) continue;
      const currentGroup = this.database.state.get<WorkspaceGroup>(`group:${next.id}`);
      if (JSON.stringify(next) === JSON.stringify(currentGroup)) continue;
      this.database.state.put(`group:${next.id}`, next, next.updatedAt, false);
      changed = true;
    }
    for (const template of Object.values(merged.materialized.templates)) {
      if (!isStoredPromptTemplate(template)) continue;
      const currentTemplate = this.database.state.get<StoredPromptTemplate>(`template:${template.id}`);
      if (JSON.stringify(template) === JSON.stringify(currentTemplate)) continue;
      this.database.state.put(`template:${template.id}`, template, template.updatedAt, false);
      changed = true;
    }
    return { changed, readOnly: merged.readOnly, corrupt: merged.corrupt };
  }

  remoteStates(): Record<string, StateFragment> {
    return this.database.meta.get<Record<string, StateFragment>>("remoteStates") ?? {};
  }

  importHistory(value: unknown): boolean {
    if (!isHistoryRecord(value)) return false;
    if (!("deletedAt" in value) && createHash("sha256").update(value.text).digest("hex") !== value.textHash) return false;
    const current = this.database.history.get(value.id);
    const merged = mergeHistoryRecords([current, value])[0];
    if (!merged || JSON.stringify(merged) === JSON.stringify(current)) return true;
    this.database.history.put(merged, false);
    return true;
  }

  importArchive(value: unknown): boolean {
    if (!validArchive(value)) return false;
    const current = this.database.archives.get(value.id);
    if (current) {
      const order = compareEntity(value, current);
      if (order < 0) {
        this.enqueue({ key: `archive:${current.id}`, kind: "archive", entityId: current.id, nextAt: 0, attempt: 0 });
        return true;
      }
      if (order === 0) return true;
    }
    this.database.archives.put(value, false);
    return true;
  }

  importDecision(value: unknown): boolean {
    if (!isStoredDecision(value)) return false;
    const current = this.database.decisions.get(value.id);
    const order = current ? compareSyncVersion(value, current) : 1;
    if (current && order < 0) {
      this.enqueue({ key: `decision:${current.id}`, kind: "decision", entityId: current.id, nextAt: 0, attempt: 0 });
      return true;
    }
    if (current && order === 0) return true;
    this.database.decisions.put(value, false);
    return true;
  }

  importFolder(value: unknown): boolean {
    if (!isStoredTaskFolder(value)) return false;
    const current = this.database.folders.get(value.id);
    // Deletion is terminal; otherwise the deterministic version winner prevails.
    // Republish a local winner if a concurrent writer overwrote the shared file.
    const order = current ? compareSyncVersion(value, current) : 1;
    const sameState = current && ("deletedAt" in current) === ("deletedAt" in value);
    if (current && (("deletedAt" in current && !("deletedAt" in value)) || (sameState && order < 0))) {
      this.database.outbox.enqueue({ key: `folder:${current.id}`, kind: "folder", entityId: current.id, nextAt: 0, attempt: 0 });
      return true;
    }
    if (sameState && order === 0) return true;
    this.database.folders.put(value, false);
    return true;
  }

  importFolderMembership(value: unknown): boolean {
    if (!isStoredFolderMembership(value)) return false;
    const current = this.database.folders.getMembership(value.id);
    const order = current ? compareSyncVersion(value, current) : 1;
    if (current && (order < 0 || (order === 0 && "deletedAt" in current && !("deletedAt" in value)))) {
      this.database.outbox.enqueue({ key: `folderMembership:${current.id}`, kind: "folderMembership", entityId: current.id, nextAt: 0, attempt: 0 });
      return true;
    }
    if (current && order === 0 && (!("deletedAt" in value) || "deletedAt" in current)) return true;
    // Keep orphan links: targets/folders can arrive later. Rendering filters deletions.
    this.database.folders.putMembership(value, false);
    return true;
  }

  importQuestion(value: unknown): boolean {
    if (!isStoredQuestion(value)) return false;
    try { this.database.questions.put(value, false); return true; } catch { return false; }
  }
  importQuestionAnswer(value: unknown): boolean {
    if (!isStoredQuestionAnswer(value)) return false;
    try { this.database.questions.putAnswer(value, false); return true; } catch { return false; }
  }
  questionAttachments(id: string) { return this.database.questionAttachments.project(id); }
  question(id: string) { return this.database.questions.get(id); }
  questionAnswer(id: string) { return this.database.questions.getAnswer(id); }

  folder(id: string): StoredTaskFolder | null { return this.database.folders.get(id); }
  folderMembership(id: string): StoredFolderMembership | null { return this.database.folders.getMembership(id); }
  decision(id: string): StoredDecision | null { return this.database.decisions.get(id); }
  history(id: string): StoredHistory | null { return this.database.history.get(id); }
  archive(id: string): StoredArchive | null { return this.database.archives.get(id); }
  enqueue(operation: OutboxOperation) { return this.database.outbox.enqueue(operation); }
  nextAt() { return this.database.outbox.nextAt([], this.images.selection()); }
  retry(operation: OutboxOperation & { readonly revision: number }) { this.database.outbox.retry(operation); }
  ready(now: number) { return this.database.outbox.ready(now, 100, [], this.images.selection()); }
  complete(key: string, revision: number): boolean { return this.database.outbox.complete(key, revision); }
  pending(): number { return this.database.outbox.count(this.images.selection()); }
  onLocalChange(listener: () => void): () => void { return this.database.outbox.onChange(listener); }

  driveFile(fileId: string) { return this.database.driveFiles.get(fileId); }
  findDriveFile(logicalKey: string) { return this.database.driveFiles.find(logicalKey); }
  driveFiles() { return this.database.driveFiles.list(); }
  putDriveFile(file: DriveFile, logicalKey: string, seenAt: number): void {
    this.database.driveFiles.put({ ...file, logicalKey, seenAt });
  }
  deleteDriveFile(fileId: string): void { this.database.driveFiles.delete(fileId); }
  clearDriveFiles(): void { this.database.driveFiles.clear(); }
}

function hostMap(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** Site toggles for hosts this build does not know, carried from the newest cloud copy. */
function unknownSelection(remoteStates: Readonly<Record<string, StateFragment>>): Record<string, unknown> {
  let winner: VersionedSyncValue | undefined;
  for (const fragment of Object.values(remoteStates)) {
    const candidate = fragment?.settings?.["amsConsole.selected"];
    if (candidate && (!winner || compareSyncVersion(candidate, winner) > 0)) winner = candidate;
  }
  return Object.fromEntries(Object.entries(hostMap(winner?.value)).filter(([host]) => !keyFor(host)));
}

function projectedSiteOrder(sites: readonly SiteKey[], remoteStates: Readonly<Record<string, StateFragment>>): string[] {
  const known = sites.flatMap((key) => hostFor(key) ?? []);
  const stored = mergeStateFragments(Object.values(remoteStates)).settings["amsConsole.siteOrder"]?.value;
  if (!Array.isArray(stored)) return known;
  const previous = [...new Set(stored.filter((host): host is string => typeof host === "string"))];
  let index = 0;
  // 只替换本版本认识的槽位；无本机修改时未知站点仍停在原位，不能同版本悄悄移到末尾。
  const order = previous.flatMap((host) => keyFor(host)
    ? index < known.length ? [known[index++]] : []
    : [host]);
  return [...order, ...known.slice(index)];
}

function selectionFromSetting(setting?: VersionedSyncValue, order?: VersionedSyncValue): SiteKey[] | null {
  if (!setting?.value || typeof setting.value !== "object" || Array.isArray(setting.value)) return null;
  const hosts = setting.value as Record<string, unknown>;
  const selected = new Set(Object.entries(hosts).flatMap(([host, enabled]) => enabled && keyFor(host) ? [keyFor(host)!] : []));
  const fallback = SITE_KEYS.filter((key) => selected.has(key));
  // 顺序与勾选同版本才是完整的一次选择；旧客户端更新勾选后不能沿用迟到的旧顺序。
  if (!order || compareSyncVersion(setting, order) !== 0 || !Array.isArray(order.value)) return fallback;
  return normalizeSelection([...order.value.flatMap((host) => typeof host === "string" ? keyFor(host) ?? [] : []), ...fallback])
    .filter((key) => selected.has(key));
}

function syncGroup(value: VersionedSyncValue & { readonly id: string }): WorkspaceGroup | null {
  if ("deletedAt" in value) return { id: value.id, updatedAt: value.updatedAt, deletedAt: value.deletedAt!, deviceId: value.deviceId };
  const input = value as VersionedSyncValue & { readonly id: string; readonly name?: unknown; readonly hosts?: unknown };
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const hosts = Array.isArray(input.hosts) ? input.hosts : [];
  const sites = normalizeSelection(hosts.flatMap((host) => typeof host === "string" ? keyFor(host) ?? [] : []));
  if (!name || !sites.length) return null;
  return { id: value.id, name, sites, updatedAt: value.updatedAt, deviceId: value.deviceId };
}

function validArchive(value: unknown): value is StoredArchive {
  if (isArchiveRecord(value)) return true;
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<ArchiveTombstone>;
  return !!item.id && (item.schema === SYNC_SCHEMA || item.schema === 6) && typeof item.deviceId === "string" &&
    [item.createdAt, item.updatedAt, item.deletedAt].every(validSyncTime);
}

function compareEntity(left: StoredArchive, right: StoredArchive): number {
  return compareSyncVersion(
    { updatedAt: left.updatedAt, deviceId: left.deviceId, ...( "deletedAt" in left ? { deletedAt: left.deletedAt } : {}) },
    { updatedAt: right.updatedAt, deviceId: right.deviceId, ...( "deletedAt" in right ? { deletedAt: right.deletedAt } : {}) }
  );
}

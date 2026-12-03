import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { QuestionAttachmentRepository } from "./question-attachment-repository";
import { QuestionRepository } from "./question-repository";
import { TaskFolderRepository } from "./task-folder-repository";
import { DecisionRepository } from "./decision-repository";
import { ArchiveRepository } from "./archive-repository";
import { HistoryRepository } from "./history-repository";
import { DriveFileRepository } from "./drive-file-repository";
import { MetaRepository } from "./meta-repository";
import { OutboxRepository } from "./outbox-repository";
import { inTransaction } from "./repository-utils";
import { StateRepository } from "./state-repository";
import { readLocalDataStats } from "./local-data-stats";

export const LOCAL_DB_SCHEMA_VERSION = 5;
const SCHEMA_VERSION = LOCAL_DB_SCHEMA_VERSION;

export function peekSqliteUserVersion(path: string): number | null {
  return peekProtectedSqliteState(path)?.userVersion ?? null;
}

export function peekProtectedSqliteState(
  path: string,
  metaKey = "lastProtectedRuntime"
): { readonly userVersion: number; readonly metaValue: unknown } | null {
  if (path === ":memory:" || !existsSync(path)) return null;
  let database: DatabaseSync | null = null;
  try {
    database = new DatabaseSync(path, { readOnly: true });
    const row = database.prepare("PRAGMA user_version").get() as { user_version?: unknown } | undefined;
    const userVersion = Number(row?.user_version) || 0;
    let metaValue: unknown = null;
    try {
      const metaRow = database.prepare("SELECT body FROM meta WHERE key = ?").get(metaKey) as { body?: unknown } | undefined;
      if (metaRow?.body !== undefined) metaValue = JSON.parse(String(metaRow.body));
    } catch {
      metaValue = null;
    }
    return { userVersion, metaValue };
  } catch {
    return null;
  } finally {
    try { database?.close(); } catch { /* ignore read-only probe close failure */ }
  }
}

function ensureBaseTables(database: DatabaseSync): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS questions (id TEXT PRIMARY KEY, body TEXT NOT NULL, sort_time INTEGER NOT NULL, deleted_at INTEGER);
    CREATE INDEX IF NOT EXISTS question_sort ON questions(sort_time DESC, id);
    CREATE TABLE IF NOT EXISTS question_answers (id TEXT PRIMARY KEY, question_id TEXT NOT NULL, site TEXT NOT NULL, attempt INTEGER NOT NULL, body TEXT NOT NULL, deleted_at INTEGER);
    CREATE UNIQUE INDEX IF NOT EXISTS answer_attempt ON question_answers(question_id,site,attempt);
    CREATE TABLE IF NOT EXISTS question_attachment_sets (
      id TEXT PRIMARY KEY, question_id TEXT NOT NULL UNIQUE, body TEXT NOT NULL, deleted_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS question_attachment_items (
      set_id TEXT NOT NULL REFERENCES question_attachment_sets(id), image_index INTEGER NOT NULL,
      data BLOB NOT NULL, PRIMARY KEY(set_id,image_index)
    );
    CREATE TABLE IF NOT EXISTS history (
      id TEXT PRIMARY KEY,
      body TEXT NOT NULL,
      sort_time INTEGER NOT NULL,
      deleted_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS history_sort ON history(sort_time DESC, id);
    CREATE INDEX IF NOT EXISTS history_deleted ON history(deleted_at);
    CREATE TABLE IF NOT EXISTS archives (
      id TEXT PRIMARY KEY,
      body TEXT NOT NULL,
      sort_time INTEGER NOT NULL,
      deleted_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS archives_sort ON archives(sort_time DESC, id);
    CREATE INDEX IF NOT EXISTS archives_deleted ON archives(deleted_at);
    CREATE TABLE IF NOT EXISTS decisions (
      id TEXT PRIMARY KEY,
      body TEXT NOT NULL,
      sort_time INTEGER NOT NULL,
      deleted_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS decisions_sort ON decisions(sort_time DESC, id);
    CREATE TABLE IF NOT EXISTS folders (id TEXT PRIMARY KEY, body TEXT NOT NULL, deleted_at INTEGER);
    CREATE TABLE IF NOT EXISTS folder_memberships (
      id TEXT PRIMARY KEY, folder_id TEXT NOT NULL, target_kind TEXT NOT NULL, target_id TEXT NOT NULL, body TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS membership_folder ON folder_memberships(folder_id);
    CREATE INDEX IF NOT EXISTS membership_target ON folder_memberships(target_kind, target_id);
    CREATE TABLE IF NOT EXISTS state_items (
      key TEXT PRIMARY KEY,
      body TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS state_updated ON state_items(updated_at, key);
    CREATE INDEX IF NOT EXISTS state_deleted ON state_items(deleted_at);
    CREATE TABLE IF NOT EXISTS outbox (
      key TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      entity_id TEXT,
      body TEXT NOT NULL,
      next_at INTEGER NOT NULL,
      revision INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS outbox_next ON outbox(next_at, key);
    CREATE INDEX IF NOT EXISTS outbox_entity ON outbox(kind, entity_id);
    CREATE TABLE IF NOT EXISTS drive_files (
      file_id TEXT PRIMARY KEY,
      logical_key TEXT NOT NULL,
      body TEXT NOT NULL,
      seen_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS drive_logical_key ON drive_files(logical_key);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, body TEXT NOT NULL);
  `);
}

function migrate(database: DatabaseSync): void {
  database.exec("PRAGMA foreign_keys = ON");
  database.exec("PRAGMA journal_mode = WAL");
  ensureBaseTables(database);
  database.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
}

export class DesktopDatabase {
  readonly outbox: OutboxRepository;
  readonly history: HistoryRepository;
  readonly questions: QuestionRepository;
  readonly questionAttachments: QuestionAttachmentRepository;
  readonly archives: ArchiveRepository;
  readonly decisions: DecisionRepository;
  readonly folders: TaskFolderRepository;
  readonly state: StateRepository;
  readonly driveFiles: DriveFileRepository;
  readonly meta: MetaRepository;
  readonly createdFresh: boolean;
  private closed = false;

  private constructor(private readonly database: DatabaseSync, createdFresh = false) {
    this.createdFresh = createdFresh;
    this.outbox = new OutboxRepository(database);
    this.questionAttachments = new QuestionAttachmentRepository(database, this.outbox);
    this.questions = new QuestionRepository(database, this.outbox, this.questionAttachments);
    this.history = new HistoryRepository(database, this.outbox);
    this.archives = new ArchiveRepository(database, this.outbox);
    this.decisions = new DecisionRepository(database, this.outbox);
    this.folders = new TaskFolderRepository(database, this.outbox);
    this.state = new StateRepository(database, this.outbox);
    this.driveFiles = new DriveFileRepository(database);
    this.meta = new MetaRepository(database);
  }

  static open(path: string): DesktopDatabase {
    const createdFresh = path !== ":memory:" && !existsSync(path);
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    const database = new DatabaseSync(path);
    migrate(database);
    return new DesktopDatabase(database, createdFresh);
  }

  static cloneBeforeMigration(
    sourcePath: string,
    destinationPath: string
  ): { readonly preOpenDbSchema: number; readonly database: DesktopDatabase } | null {
    if (sourcePath === ":memory:" || !existsSync(sourcePath)) return null;
    mkdirSync(dirname(destinationPath), { recursive: true });
    let source: DatabaseSync | null = null;
    let preOpenDbSchema = 0;
    try {
      source = new DatabaseSync(sourcePath);
      const row = source.prepare("PRAGMA user_version").get() as { user_version?: unknown } | undefined;
      preOpenDbSchema = Number(row?.user_version) || 0;
      const escaped = destinationPath.replace(/'/g, "''");
      source.exec(`VACUUM INTO '${escaped}'`);
    } finally {
      try { source?.close(); } catch { /* ignore source close failure */ }
    }
    const clone = new DatabaseSync(destinationPath);
    clone.exec("PRAGMA foreign_keys = ON");
    ensureBaseTables(clone);
    return { preOpenDbSchema, database: new DesktopDatabase(clone) };
  }

  hasUserRecords(): boolean {
    const row = this.database.prepare(`SELECT
      EXISTS(SELECT 1 FROM questions LIMIT 1) OR
      EXISTS(SELECT 1 FROM question_answers LIMIT 1) OR
      EXISTS(SELECT 1 FROM question_attachment_sets LIMIT 1) OR
      EXISTS(SELECT 1 FROM history LIMIT 1) OR
      EXISTS(SELECT 1 FROM archives LIMIT 1) OR
      EXISTS(SELECT 1 FROM decisions LIMIT 1) OR
      EXISTS(SELECT 1 FROM folders LIMIT 1) OR
      EXISTS(SELECT 1 FROM folder_memberships LIMIT 1) OR
      EXISTS(SELECT 1 FROM state_items WHERE key <> 'workspace' LIMIT 1) AS present
    `).get() as { present?: unknown } | undefined;
    if (Number(row?.present) === 1) return true;
    const ws = this.database.prepare("SELECT body FROM state_items WHERE key = 'workspace'").get() as { body?: unknown } | undefined;
    if (!ws?.body) return false;
    try { return Number((JSON.parse(String(ws.body)) as { updatedAt?: unknown })?.updatedAt) > 0; }
    catch { return false; }
  }

  transaction<T>(action: () => T): T { return inTransaction(this.database, action); }

  localDataStats(): import('../shared/local-data').LocalDataStats { return readLocalDataStats(this.database); }

  businessSnapshot(): { table: string; id: string; body: unknown }[] {
    // Local meta (including globalPromptShortcut, commandPaletteShortcut and initialSitePickerPending) never enters a business backup.
    return ["questions", "question_answers", "history", "archives", "decisions", "folders", "folder_memberships", "state_items"].flatMap(table => {
      const key = table === "state_items" ? "key" : "id";
      return this.database.prepare(`SELECT ${key} AS id, body FROM ${table} ORDER BY ${key}`).all().flatMap(row => {
        const id = String(row.id);
        if (table === "state_items" && id !== "workspace" && !id.startsWith("template:") && !id.startsWith("group:")) return [];
        try { return [{table, id, body: JSON.parse(String(row.body)) as unknown}]; }
        catch { throw new Error("backup_invalid"); }
      });
    });
  }

  configuration(): { journalMode: string; foreignKeys: boolean; userVersion: number } {
    const journal = this.database.prepare("PRAGMA journal_mode").get() as { journal_mode?: unknown } | undefined;
    const foreign = this.database.prepare("PRAGMA foreign_keys").get() as { foreign_keys?: unknown } | undefined;
    const version = this.database.prepare("PRAGMA user_version").get() as { user_version?: unknown } | undefined;
    return {
      journalMode: String(journal?.journal_mode ?? ""),
      foreignKeys: Number(foreign?.foreign_keys) === 1,
      userVersion: Number(version?.user_version) || 0
    };
  }

  // 本机重置唯一的物理删除路径：只清本机，云端由重新连接后的全量拉取恢复。deviceId 保留（见 DataAdminService）。
  resetLocalData(): void {
    this.questions.invalidateLifecycle();
    inTransaction(this.database, () => {
      // state_items includes workspace.participation and all shared site tier presets (preference:*Preset).
      for (const table of ["question_attachment_items", "question_attachment_sets", "questions", "question_answers", "history", "archives", "decisions", "folders", "folder_memberships", "state_items", "outbox", "drive_files"]) this.database.exec(`DELETE FROM ${table}`);
      // Includes local shortcut preferences; their runtimes re-read actual storage in afterReset.
      this.database.prepare("DELETE FROM meta WHERE key <> ?").run("deviceId");
    });
    // DELETE 只把页挂进 freelist，提问与回答明文仍留在 .sqlite / WAL 里；重置的承诺是「本机清空」，收缩一次。
    // 收缩失败时数据已清空：只记告警，不能让调用方跳过重置后的收尾（重新发布空状态、重置界面）。
    try {
      this.database.exec("VACUUM");
      const checkpoint = this.database.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get() as { busy?: number } | undefined;
      if (checkpoint?.busy) throw new Error("reset_wal_checkpoint_busy");
    } catch { console.warn("reset_compaction_failed"); }
  }

  adoptImportedProfile(deviceId: string): void {
    this.outbox.rekeyPendingHistory(deviceId);
    this.meta.put("deviceId", deviceId);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.database.close();
  }
}

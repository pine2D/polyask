import { originalImageRequestKey } from "./question-attachment-validation";
import { randomUUID } from "node:crypto";
import type { SiteKey } from "../shared/contracts";
import type { BroadcastRequest, SiteRunResult } from "../shared/protocol";
import { normalizeHistorySnapshot, type HistorySnapshot, type CaptureReason } from "../shared/question-capture";
import type { QuestionAnswerRecord, QuestionRecord } from "../shared/question-history";
import { normalizeSelectionMetadata } from "../shared/selection";
import { QuestionRepository, questionAnswerId } from "./question-repository";
import { QuestionRunProgressTracker } from './question-run-progress';
import type { QuestionRunProgress } from '../shared/question-run-progress';

const OBSERVATION_MS = 15 * 60_000;
// 封存前的增长否决：确认后第一次读到的正文只记候选，之后开始的一次读在 ≥SEAL_QUIET_MS 后读到逐字相同才封存。
// 停止键消失后正文仍可能续长，实测最大 1.79s（ChatGPT，2026-10-04），留 ≥20% 余量取 3s，与 history.js 的 QUIET_MS 同源；
// 元宝输入框有草稿时停止键隐藏而回答仍在流（监视可能误收口），续长的正文也由它否决。这是正向确认之上的否决，不是完成证据。
export const SEAL_QUIET_MS = 3_000;
/** 一次快照读取开始时取的号：seq 区分确认前/后，at 是读取开始时刻（候选比对按开始时刻算，保守）。 */
export interface ReadMark { seq: number; at: number }

interface CaptureEntry {
  lifecycle: number; runId: string; token: string; answerId: string; questionId: string;
  started: number; deadline: number; ready: boolean; located?: boolean;
  // 外壳生成监视确认本轮回答已结束时的读序号（readMark）。只有之后才开始读的归属快照能据此封存为 complete。
  confirmedAt: number | null;
  // 确认之后第一次归属正文（at = 回包时刻，晚于正文采样）；被增长、截断、生成中或撤销确认清掉。
  candidate: { text: string; at: number } | null;
  // 迟到确认：本次回包时档位未确认（升级后照常记 tier_unconfirmed）；用户取消后不再升级（held）。
  tierUnconfirmed?: boolean; held?: boolean;
}
export class QuestionHistoryService {
  private readonly progress: QuestionRunProgressTracker;
  private lastRun: { lifecycle: number; runId: string; id: string; answerIds: Map<SiteKey, string> } | null = null;
  private originalImages: { questionId: string; key: string } | null = null;
  private reportAttachmentFailure: (() => void) | null = null;
  private readonly active = new Map<SiteKey, CaptureEntry>();
  private readonly releasableSites = new Map<SiteKey, number>();
  private reportFailure: (() => void) | null = null;
  private reportSubmitted: ((runId: string, site: SiteKey) => void) | null = null;
  private reportResumed: ((runId: string, site: SiteKey) => void) | null = null;
  private reads = 0;
  constructor(readonly repository: QuestionRepository, private readonly options: {
    deviceId: () => string; now?: () => number; createId?: () => string; onFailure?: () => void;
    onAttachmentSaveFailure?: () => void;
    safeUrl?: (site: SiteKey, value: string) => string | null;
    // 本轮首次归属成功时回报定位级别（诊断记账，每轮一次）。
    onLocate?: (site: SiteKey, locate: NonNullable<HistorySnapshot["locate"]>) => void;
    // 站点运行时报来的本轮卡顿回调累计次数（诊断记账，同一轮重复上报由接收方按增量计）。
    onSlowObserver?: (site: SiteKey, token: string, count: number) => void;
    onReason?: (site: SiteKey, reason: NonNullable<HistorySnapshot["captureCode"]>) => void;
  }) { this.progress = new QuestionRunProgressTracker(repository); }
  private now(): number { return (this.options.now ?? Date.now)(); }
  getRunProgress(runId: string): QuestionRunProgress | null { this.progress.publish(); return this.progress.read(runId); }
  getLastRunProgress(): QuestionRunProgress | null { this.progress.publish(); return this.progress.last(); }
  publishRunProgress(): void { this.progress.publish(); }
  setProgressHandler(handler: ((progress: QuestionRunProgress) => void) | null): void { this.progress.listen(handler); }
  setFailureHandler(handler: (() => void) | null): void { this.reportFailure = handler; }
  setAttachmentSaveFailureHandler(handler: (() => void) | null): void { this.reportAttachmentFailure = handler; }
  /** 迟到确认：本次尝试回包「提交未确认」后，归属快照给出本轮用户消息的正向证据，记录已升为 submitted 时回调（外壳据此改状态、开生成监视）。 */
  setSubmissionHandler(handler: ((runId: string, site: SiteKey) => void) | null): void { this.reportSubmitted = handler; }
  setGenerationResumeHandler(handler: ((runId: string, site: SiteKey) => void) | null): void { this.reportResumed = handler; }
  private revoke(site: SiteKey, entry: CaptureEntry): void {
    const confirmed = entry.confirmedAt !== null;
    entry.confirmedAt = null; entry.candidate = null;
    if (confirmed) { try { this.reportResumed?.(entry.runId, site); } catch { /* Saving must never break monitoring. */ } }
  }
  private guarded<T>(action: () => T, fallback: T, shouldPublish?: (value: T) => boolean): T {
    try {
      const value = action();
      if (!shouldPublish || shouldPublish(value)) this.progress.publish();
      return value;
    }
    catch { this.progress.failed(); try { this.options.onFailure?.(); this.reportFailure?.(); } catch { /* Saving must never break sending. */ } return fallback; }
  }
  begin(request: BroadcastRequest): QuestionRecord | null {
    const record = this.guarded(() => {
      if (this.lastRun?.runId === request.runId && this.lastRun.lifecycle !== this.repository.lifecycle) return null;
      const existing = this.lastRun?.runId === request.runId ? this.repository.get(this.lastRun.id) : null;
      if (this.lastRun?.runId === request.runId && !existing) return null;
      if (existing && ("deletedAt" in existing || existing.text !== request.text || request.sites.some(s => !existing.sites.includes(s)))) return null;
      this.cancel(request.sites, "superseded");
      const now = this.now();
      const record: QuestionRecord = existing as QuestionRecord ?? {
        schema: 4, id: (this.options.createId ?? randomUUID)(), text: request.text, sites: [...request.sites],
        requestedTier: request.tier, inputImageCount: request.images.length,
        createdAt: now, updatedAt: now, deviceId: this.options.deviceId()
      };
      const pending = new Map<SiteKey, CaptureEntry>();
      this.repository.transaction(() => {
        if (!existing) this.repository.put(record);
        const previous = this.repository.answers(record.id);
        for (const site of request.sites) {
          const attempt = Math.max(0, ...previous.filter(a => a.site === site).map(a => a.attempt)) + 1;
          const answerId = questionAnswerId(record.id, site, attempt);
          this.repository.putAnswer({ schema: 6, observation: null, id: answerId, questionId: record.id, site, attempt,
            createdAt: now, updatedAt: now, deviceId: this.options.deviceId(),
            submission: "pending", submissionCode: null, conversationUrl: null, answerMarkdown: null,
            capture: "waiting", captureCode: null, capturedAt: null, truncated: false, sealedAt: null });
          pending.set(site, { lifecycle: this.repository.lifecycle, runId: request.runId, token: randomUUID(), answerId, questionId: record.id,
            started: now, deadline: now + OBSERVATION_MS, ready: false, confirmedAt: null, candidate: null });
        }
      });
      // 封存后只留本轮各站的尝试 ID。采集不依赖进度查询，也不猜测哪条同步记录属于这次派发。
      const answerIds = this.lastRun?.id === record.id ? this.lastRun.answerIds : new Map<SiteKey, string>();
      this.lastRun = { lifecycle: this.repository.lifecycle, runId: request.runId, id: record.id, answerIds };
      for (const [site, entry] of pending) {
        answerIds.set(site, entry.answerId);
        this.active.set(site, entry);
      }
      return record;
    }, null);
    if (!record && this.lastRun?.runId === request.runId) {
      // 本次重试仍会派发，但落库失败时没有可核对的新尝试，不能回退到旧答案。
      for (const site of request.sites) this.lastRun.answerIds.delete(site);
    }
    this.progress.begin(request.runId, record?.id ?? null);
    if (record) {
      // Parent/attempt commit and capture lifecycle survive a failed independent BLOB transaction.
      try {
        const key = originalImageRequestKey(request.images);
        if (this.originalImages?.questionId !== record.id) this.originalImages = { questionId: record.id, key };
        if (this.originalImages.key !== key) throw new Error("immutable_question_attachments");
        if (record.inputImageCount > 0 && !this.repository.attachments.forQuestion(record.id)) {
          this.repository.attachments.save(record, request.images);
        }
      } catch {
        for (const notify of [this.options.onAttachmentSaveFailure, this.reportAttachmentFailure]) {
          try { notify?.(); } catch { /* Image feedback must never break dispatch or text history. */ }
        }
      }
    }
    return record;
  }
  token(site: SiteKey): string | undefined { const e = this.active.get(site); return e?.lifecycle === this.repository.lifecycle ? e.token : undefined; }
  canPreviewDocument(site: SiteKey, token: string): boolean {
    const e = this.active.get(site);
    return site === "kimi" && !!e && e.token === token && e.lifecycle === this.repository.lifecycle
      && e.ready && !e.held && e.confirmedAt !== null && this.now() < e.deadline;
  }
  collectionSource(runId: string, site: SiteKey) {
    if (this.lastRun?.runId !== runId || this.lastRun.lifecycle !== this.repository.lifecycle) return null;
    const id = this.lastRun.answerIds.get(site);
    if (!id) return null;
    const question = this.repository.get(this.lastRun.id);
    if (!question || "deletedAt" in question) return null;
    const answer = this.repository.getAnswer(id);
    if (!answer || "deletedAt" in answer || answer.questionId !== this.lastRun.id || answer.submission !== "submitted") return null;
    const entry = this.active.get(site);
    return { answer, token: entry?.answerId === id ? entry.token : undefined };
  }
  releasable(site: SiteKey): boolean { return this.releasableSites.get(site) === this.repository.lifecycle; }
  clearReleaseEvidence(sites: readonly SiteKey[]): void { for (const site of sites) this.releasableSites.delete(site); }
  setFavorite(id: string, favorite: boolean): QuestionRecord {
    return this.repository.setFavorite(id, favorite, this.now(), this.options.deviceId());
  }
  delete(id: string): boolean {
    for (const [site, entry] of this.active) if (entry.questionId === id) { this.active.delete(site); this.releasableSites.delete(site); }
    const deleted = this.repository.delete(id, this.now(), this.options.deviceId());
    this.progress.publish();
    return deleted;
  }
  targets(): { site: SiteKey; token: string }[] {
    return [...this.active].filter(([, e]) => e.ready && e.lifecycle === this.repository.lifecycle).map(([site, e]) => ({ site, token: e.token }));
  }
  private current(site: SiteKey): QuestionAnswerRecord | null {
    const e = this.active.get(site);
    if (!e) return null;
    if (e.lifecycle !== this.repository.lifecycle) { this.active.delete(site); return null; }
    const q = this.repository.get(e.questionId), a = this.repository.getAnswer(e.answerId);
    if (!q || "deletedAt" in q || !a || "deletedAt" in a || a.sealedAt !== null) { this.active.delete(site); return null; }
    return a;
  }
  /** 每次快照读取开始前取号；accept 用它区分「确认之后才读到的正文」与确认前已在途的读取。 */
  readMark(): ReadMark { return { seq: ++this.reads, at: this.now() }; }
  /** 距最早一个候选可复读封存还要多久（ms）；没有候选时为 null。采集服务据此提前排下一轮读。 */
  sealDelay(): number | null {
    const due = [...this.active.values()].flatMap(e => e.candidate && e.lifecycle === this.repository.lifecycle ? [e.candidate.at + SEAL_QUIET_MS] : []);
    return due.length ? Math.max(0, Math.min(...due) - this.now()) : null;
  }
  /** 新轮交接只等目标站已确认的候选；取最后一个到期点，不因其它站仍在生成而阻塞。 */
  handoffDelay(sites: readonly SiteKey[]): number | null {
    const due = sites.flatMap(site => { const e = this.active.get(site);
      return e?.candidate && e.lifecycle === this.repository.lifecycle ? [e.candidate.at + SEAL_QUIET_MS] : []; });
    return due.length ? Math.max(0, Math.max(...due) - this.now()) : null;
  }
  /**
   * 正向完成证据：外壳 GenerationMonitor 对本轮（同 runId、本次尝试已回包 ready）确认了回答结束。
   * 这里只记账不落库——封存要等之后开始的归属、未结束、非生成中的快照带着正文到来，且隔 SEAL_QUIET_MS 复读逐字相同（accept）。
   * 绝不从正文静止推断完成。返回是否记下了确认。
   */
  complete(runId: string, site: SiteKey): boolean {
    return this.guarded(() => {
      const e = this.active.get(site);
      if (!e || e.runId !== runId || !e.ready || !this.current(site)) return false;
      e.confirmedAt = this.reads; e.candidate = null;
      return true;
    }, false);
  }
  ownsResult(runId: string, result: SiteRunResult, token: string | undefined): boolean {
    const e = this.active.get(result.site);
    return !!e && e.lifecycle === this.repository.lifecycle && e.runId === runId && !!token && e.token === token &&
      (!e.held || result.code === "cancelled");
  }
  result(runId: string, result: SiteRunResult, token: string | undefined): boolean {
    return this.guarded(() => {
      const e = this.active.get(result.site);
      if (!e || !this.ownsResult(runId, result, token)) return false;
      const current = this.current(result.site);
      if (!current || current.submission !== "pending") return false;
      const now = Math.max(this.now(), current.updatedAt + 1);
      const selection = normalizeSelectionMetadata(result).selection;
      const submission = result.ok ? "submitted" : result.code === "submit_unconfirmed" ? "unconfirmed" : result.code === "cancelled" ? "cancelled" : "failed";
      e.ready = submission === "submitted" || submission === "unconfirmed";
      e.tierUnconfirmed = selection?.outcome === "unconfirmed";
      this.releasableSites.delete(result.site);
      e.deadline = now + OBSERVATION_MS;
      this.repository.putAnswer({ ...current, schema: 6,
        observation: selection && result.code !== "cancelled" ? { questionId: current.questionId, site: current.site,
          attempt: current.attempt, observedAt: now, selection } : null, submission, submissionCode: result.code ?? null,
        updatedAt: now, capture: e.ready ? "waiting" : "unavailable", sealedAt: e.ready ? null : now });
      if (!e.ready) this.active.delete(result.site);
      return true;
    }, false);
  }
  accept(site: SiteKey, snapshot: HistorySnapshot, mark?: ReadMark): void {
    this.guarded(() => {
      const e = this.active.get(site);
      if (!e || e.token !== snapshot.token || !e.ready) return false;
      const current = this.current(site);
      if (!current) return true;
      const now = Math.max(this.now(), current.updatedAt + 1);
      const v = normalizeHistorySnapshot(snapshot, e.token);
      if (v.captureCode && v.captureCode !== current.captureCode) { try { this.options.onReason?.(site, v.captureCode); } catch { /* Diagnostics only. */ } }
      if (v.slowObserver) { try { this.options.onSlowObserver?.(site, e.token, v.slowObserver); } catch { /* Diagnostics only. */ } }
      if (!v.owned) {
        // Stop and user-message DOM can both appear late. The fixed observation
        // budget starts at submission, without persisting unowned text or URLs.
        if (v.generation === "generating") this.revoke(site, e);
        if (v.ended || now >= e.deadline) {
          this.repository.putAnswer({ ...current, updatedAt: now, sealedAt: now, capture: current.answerMarkdown ? "interrupted" : "unavailable", captureCode: v.captureCode ?? (now >= e.deadline ? "capture_expired" : "turn_unconfirmed") });
          if (v.ended || now >= e.deadline) this.releasableSites.set(site, this.repository.lifecycle);
          this.active.delete(site);
        } else if (v.captureCode && v.captureCode !== current.captureCode) {
          this.repository.putAnswer({ ...current, updatedAt: now, captureCode: v.captureCode });
        }
        return !!v.ended || now >= e.deadline;
      }
      if (v.locate && !e.located) { e.located = true; try { this.options.onLocate?.(site, v.locate); } catch { /* Diagnostics only. */ } }
      // 预览被收起或重绘时，仍有聊天说明。不能拿它覆盖上次已读到的「说明 + 文档」。
      const pendingDocument = v.captureCode === "answer_pending" && !!v.text;
      const captionOnly = pendingDocument && current.answerMarkdown?.startsWith(v.text + "\n\n");
      const body = !captionOnly && v.text?.trim() ? v.text : null;
      const truncated = body ? !!v.truncated : current.truncated;
      // 确认后又见生成中 = 证据被推翻，不再据此封存。已结束（冻结）的快照不知道冻结时刻，不算「确认之后」的正文。
      if (v.generation === "generating") this.revoke(site, e);
      // 没带读序号的快照来历不明，按确认前在途处理（fail-closed）。
      const fresh = e.confirmedAt !== null && mark !== undefined && mark.seq > e.confirmedAt;
      // 文件型回答的说明文字可以先保存，文档未就绪时不能仅凭两份相同说明封存。
      const partial = v.generation === "generating" || truncated || pendingDocument;
      const settled = fresh && !v.ended && !partial && !!body;
      // 不支持读取的文件只存说明。仍要确认生成结束并复读一致，之后即可停止观察、释放页面。
      const fileCaption = v.captureCode === "file_caption";
      let stable = false;
      const candidate = e.candidate;
      if (settled && candidate && candidate.text === v.text) stable = mark!.at - candidate.at >= SEAL_QUIET_MS;
      else if (settled) e.candidate = { text: v.text!, at: now };
      else if (fresh) e.candidate = null;
      const complete = stable && !fileCaption;
      const sealed = stable || !!v.ended || now >= e.deadline;
      const text = body ?? current.answerMarkdown;
      const capture = complete ? "complete" : text ? (partial || fileCaption ? "partial" : "unknown") : sealed ? "unavailable" : "waiting";
      const conversationUrl = v.url ? this.options.safeUrl?.(site, v.url) ?? null : current.conversationUrl;
      // 迟到确认只升不降：与页内 history.submitted() 同一判据——本次 token 归属成功且不是原文锚点（锚点按本次原文找节点，循环论证）。
      // 已结束（冻结）快照、观察期已过都不升。这里只改记录，绝不触发任何发送或重发。
      // 用户取消（held）之后不再升级；档位未确认的照常记 tier_unconfirmed，与正常成功路径一致。
      const upgraded = current.submission === "unconfirmed" && !e.held && !v.ended && now < e.deadline
        && (v.locate === "selector" || v.locate === "semantic");
      const captureCode = complete ? null : now >= e.deadline ? "capture_expired" : v.captureCode ?? (text && !fresh ? "completion_unconfirmed" : current.captureCode);
      const next: QuestionAnswerRecord = { ...current, answerMarkdown: text, conversationUrl, capture, captureCode,
        ...(upgraded ? { submission: "submitted" as const, submissionCode: e.tierUnconfirmed ? "tier_unconfirmed" : null } : {}),
        capturedAt: body ? now : current.capturedAt, truncated, sealedAt: sealed ? now : null, updatedAt: now };
      // runAnswerProgress 只展示有无正文，不需要每个字都重新读取全部站点。
      const progressChanged = upgraded || sealed || capture !== current.capture || truncated !== current.truncated
        || !!text !== !!current.answerMarkdown;
      if (progressChanged || captureCode !== current.captureCode || text !== current.answerMarkdown || conversationUrl !== current.conversationUrl) {
        this.repository.putAnswer(next, true, upgraded || sealed || !current.answerMarkdown ? 0 : now + 30_000);
      }
      if (upgraded) { try { this.reportSubmitted?.(e.runId, site); } catch { /* Status display must never break saving. */ } }
      if (sealed) {
        // 完整封存、冻结结束与观察预算到期都是采集观察结束：只解除采集这一侧，生成监视仍须自己停下才放页（site-page-protection.ts）。
        this.releasableSites.set(site, this.repository.lifecycle);
        this.active.delete(site);
      }
      return progressChanged;
    }, false, changed => changed);
  }
  /** 用户取消：这些站当前尝试的迟到确认作废（采集照常，只是不再从「提交未确认」升为已发送）。 */
  holdSubmission(sites: readonly SiteKey[]): void {
    for (const site of sites) {
      const entry = this.active.get(site);
      if (entry) entry.held = true;
    }
  }
  cancel(sites: readonly SiteKey[] = [...this.active.keys()], reason: CaptureReason = "capture_cancelled"): void {
    for (const site of sites) this.guarded(() => {
      this.releasableSites.delete(site);
      let current: QuestionAnswerRecord | null;
      try { current = this.current(site); }
      finally { this.active.delete(site); } // Storage failure must still detach the old page token.
      if (!current) return;
      const now = Math.max(this.now(), current.updatedAt + 1);
      this.repository.putAnswer({ ...current, updatedAt: now, sealedAt: now, capture: "interrupted", captureCode: reason, submission: current.submission === "pending" ? "cancelled" : current.submission });
    }, undefined);
  }
}

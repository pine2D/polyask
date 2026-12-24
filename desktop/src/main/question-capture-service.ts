import type { SiteKey } from "../shared/contracts";
import type { HistorySnapshot } from "../shared/question-capture";
import type { BroadcastRequest, SiteRunResult } from "../shared/protocol";
import type { QuestionHistoryService } from "./question-history-service";

export interface PreparedRun {
  remaining: number; dispatch: BroadcastRequest; settled: SiteRunResult[];
  historyTokens: ReadonlyMap<SiteKey, string>;
}

/** Bounded, independent of the UI's single-run generation monitor. */
export class QuestionCaptureService {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private epoch = 0;
  private preparationEpoch = 0;
  private running: Promise<void> | null = null;
  private rush = false;
  private readonly inFlight = new Map<string, { work: Promise<boolean>; completedDuringRead: boolean }>();
  private queue: { site: SiteKey; token: string }[] = [];
  constructor(private readonly questions: QuestionHistoryService,
    private readonly read: (site: SiteKey, token: string, deadline: number) => Promise<HistorySnapshot>,
    private readonly afterPoll: () => void = () => {}) {}
  start(delay = 5_000): void {
    if (this.timer || this.running) return;
    this.timer = setTimeout(() => { this.timer = null; void this.tick(); }, delay);
    this.timer.unref();
  }
  /**
   * 开轮前先把即将换轮的站读完一遍。这次 flush 可能凭归属快照把同 runId 重试里的「提交未确认」站升为已发送：
   * settled 认出这样的站，它们不再开新尝试、也不得派发（dispatch 里剔除），直接以 settled 结果回给渲染层。
   */
  async prepareRun(request: BroadcastRequest, budgetMs: number,
    settle: (site: SiteKey) => SiteRunResult | null = () => null): Promise<PreparedRun> {
    const deadline = Date.now() + budgetMs;
    const lifecycle = this.questions.repository.lifecycle, epoch = this.epoch;
    const preparation = this.preparationEpoch;
    const current = () => epoch === this.epoch && preparation === this.preparationEpoch && this.questions.repository.lifecycle === lifecycle;
    await this.flush(request.sites, deadline);
    if (!current()) throw new Error("cancelled");
    await this.awaitCandidates(request.sites, deadline, current);
    if (!current()) throw new Error("cancelled");
    const settled = request.sites.flatMap(site => settle(site) ?? []);
    const dispatch = settled.length ? { ...request, sites: request.sites.filter(site => !settled.some(r => r.site === site)) } : request;
    const historyTokens = new Map<SiteKey, string>();
    if (dispatch.sites.length) {
      const recorded = this.questions.begin(dispatch);
      if (recorded) {
        for (const site of dispatch.sites) {
          const token = this.questions.token(site);
          if (token) historyTokens.set(site, token);
        }
      } else this.questions.cancel(dispatch.sites, "superseded");
    }
    return { remaining: Math.max(1, deadline - Date.now()), dispatch, settled, historyTokens };
  }
  /**
   * 导航离开前（新会话、辅助综合）与开轮同口径：先读完这些站，正向完成候选只差静默复读时在预算内等它封存。
   * 不取消采集，由调用方随后结束；dispose/重置后立即返回。
   */
  async handoff(sites: readonly SiteKey[], budgetMs: number): Promise<void> {
    const deadline = Date.now() + budgetMs, epoch = this.epoch, lifecycle = this.questions.repository.lifecycle;
    const current = () => epoch === this.epoch && this.questions.repository.lifecycle === lifecycle;
    await this.flush(sites, deadline);
    if (current()) await this.awaitCandidates(sites, deadline, current);
  }
  // 正向完成候选只差静默复读时，先读完再换 token。等待与读取共用调用方预算，绝不为静止正文凭空确认。
  private async awaitCandidates(sites: readonly SiteKey[], deadline: number, current: () => boolean): Promise<void> {
    const delay = this.questions.handoffDelay(sites);
    if (delay === null || delay + 50 >= deadline - Date.now()) return;
    await new Promise<void>(resolve => setTimeout(resolve, Math.min(3_050, delay + 50)));
    if (current()) await this.flush(sites, deadline);
  }
  async flush(sites: readonly SiteKey[], until = Infinity): Promise<void> {
    const deadline = Math.min(until, Date.now() + 2_500);
    const targets = this.questions.targets().filter(entry => sites.includes(entry.site));
    if (!targets.length || Date.now() >= deadline) return;
    // 即将离开的页共用一次预算。直接接管队列中的目标，复用同一尝试的在途读，不能排在两个慢站之后。
    this.queue = this.queue.filter(entry => !sites.includes(entry.site));
    const epoch = this.epoch;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.all(targets.map(async entry => {
          const joining = this.inFlight.has(entry.token);
          const read = this.readOnce(entry, epoch, deadline);
          const owned = await read.work;
          // 旧读可能临近超时，或开始于完成信号、静默期满之前。仅在原交接预算内串行补读一次。
          const due = joining && (!owned || this.questions.handoffDelay([entry.site]) === 0);
          if ((read.completedDuringRead || due) && epoch === this.epoch
            && Date.now() < deadline && this.questions.token(entry.site) === entry.token) {
            await this.readOnce(entry, epoch, deadline).work;
          }
        })),
        new Promise<void>(resolve => { timer = setTimeout(resolve, Math.max(0, deadline - Date.now())); })
      ]);
    } finally {
      if (timer) clearTimeout(timer);
      if (epoch === this.epoch) {
        if (this.questions.targets().length) this.start(this.nextDelay());
        this.afterPoll();
      }
    }
  }
  async tick(): Promise<void> {
    if (this.running) return this.running;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const epoch = this.epoch;
    this.queue = this.questions.targets();
    this.running = this.poll(epoch);
    try {
      await this.running;
    } finally {
      this.running = null;
      if (epoch === this.epoch) {
        if (!this.questions.targets().length) this.rush = false;
        else if (this.rush) { this.rush = false; void this.tick(); } else this.start(this.nextDelay());
        this.afterPoll();
      }
    }
  }
  private readOnce({ site, token }: { site: SiteKey; token: string }, epoch: number, deadline: number) {
    const pending = this.inFlight.get(token);
    if (pending) return pending;
    const mark = this.questions.readMark();
    const capture = async () => {
      let snapshot: HistorySnapshot;
      try { snapshot = await this.read(site, token, deadline); }
      catch { snapshot = { token, owned: false }; }
      if (epoch === this.epoch) this.questions.accept(site, snapshot, mark);
      return snapshot.token === token && snapshot.owned;
    };
    const read = { work: capture().finally(() => this.inFlight.delete(token)), completedDuringRead: false };
    this.inFlight.set(token, read);
    return read;
  }
  private async poll(epoch: number): Promise<void> {
    const worker = async () => {
      while (this.queue.length && epoch === this.epoch) {
        const entry = this.queue.shift()!;
        if (this.questions.token(entry.site) !== entry.token) continue;
        await this.readOnce(entry, epoch, Date.now() + 2_500).work;
      }
    };
    await Promise.all([worker(), worker()]);
  }
  // 有封存候选时提前排复读：候选回包起满 SEAL_QUIET_MS 再开始读（+50ms 防计时取整），最长仍是 5s 一轮。
  private nextDelay(): number {
    const due = this.questions.sealDelay();
    return due === null ? 5_000 : Math.min(5_000, due + 50);
  }
  /**
   * 外壳生成监视确认本轮回答结束：记下正向证据并尽快读一次，赶在用户追问/点页面冻结副本之前记下封存候选；
   * 隔 SEAL_QUIET_MS 复读逐字相同才封存（question-history-service.ts）。
   * 正在跑的一轮读取开始于确认之前，不算数；它结束后照常排下一轮。
   */
  complete(runId: string, site: SiteKey): void {
    if (!this.questions.complete(runId, site)) return;
    const read = this.inFlight.get(this.questions.token(site)!);
    if (read) read.completedDuringRead = true;
    if (this.running) this.rush = true; else void this.tick();
  }
  // 取消尚未派发的新轮，不停止前轮已经发出的回答采集。
  cancelPreparation(): void { this.preparationEpoch++; }
  dispose(): void {
    this.epoch++;
    this.rush = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.questions.cancel();
  }
}

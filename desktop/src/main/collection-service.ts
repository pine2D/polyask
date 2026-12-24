import type { SiteDefinition, SiteKey } from "../shared/contracts";
import type { CollectedAnswer, SiteCollectionResult } from "../shared/protocol";
import { archiveTier } from "../shared/question-archive";
import type { QuestionHistoryService } from "./question-history-service";

export type CollectDispatch = (
  site: SiteKey,
  deadline: number,
  runId: string | null
) => Promise<SiteCollectionResult & Pick<CollectedAnswer, "observation">>;

/** 群发只采本轮本次尝试。完整副本封存后，即使网页已经换到另一段对话也不取页面末条。 */
export async function collectRunAnswer(
  history: QuestionHistoryService, runId: string, site: SiteKey,
  read: (token: string) => Promise<SiteCollectionResult>
): ReturnType<CollectDispatch> {
  const source = history.collectionSource(runId, site);
  if (!source) return { code: "no_answer" };
  let answer = source.answer;
  let live: SiteCollectionResult | undefined;
  if (source.token) {
    try { live = await read(source.token); } catch { live = { code: "not_ready" }; }
    // 等待网页时可能有更新的正文，也可能已删除、重试或重置。
    const latest = history.collectionSource(runId, site);
    if (!latest || latest.answer.id !== answer.id) return { code: "no_answer" };
    answer = latest.answer;
    if (live.text?.trim()) return { text: live.text, code: live.code, ...archiveTier(answer),
      ...(live.savedCapture === "partial" ? { savedCapture: "partial" } : {}),
      ...(!answer.observation && live.state ? { state: live.state } : {}) };
  }
  if (!answer.answerMarkdown) return { code: live?.code || "no_answer" };
  return { text: answer.answerMarkdown, ...archiveTier(answer), savedCapture: answer.capture,
    ...(answer.truncated ? { code: "answer_truncated" } : {}) };
}

interface ActiveCollectionRun {
  readonly runId: string;
  readonly sites: ReadonlySet<SiteKey>;
  readonly generation: number;
}

export class CollectionService {
  private activeRun: ActiveCollectionRun | null = null;
  private generation = 0;

  constructor(
    private readonly definitions: readonly SiteDefinition[],
    private readonly dispatch: CollectDispatch,
    private readonly now: () => number = Date.now
  ) {}

  validateRun(runId: string, sites: readonly SiteKey[]): void {
    if (!runId || runId.length > 128) throw new Error("invalid_run_id");
    const active = this.activeRun;
    if (active?.runId === runId && sites.some(site => !active.sites.has(site))) throw new Error("stale_run");
  }

  beginRun(runId: string, sites: readonly SiteKey[]): void {
    this.validateRun(runId, sites);
    const scope = this.activeRun?.runId === runId ? this.activeRun.sites : new Set(sites);
    this.activeRun = { runId, sites: scope, generation: ++this.generation };
  }

  clearRun(): void {
    this.generation += 1;
    this.activeRun = null;
  }

  async collect(sites: readonly SiteKey[], runId: string | null): Promise<CollectedAnswer[]> {
    let context: ActiveCollectionRun | null = null;
    if (runId !== null) {
      if (this.activeRun?.runId !== runId || sites.some((site) => !this.activeRun!.sites.has(site))) {
        throw new Error("stale_run");
      }
      context = this.activeRun;
    }
    const selected = new Set(sites);
    const deadline = this.now() + 8_000;
    const answers = await Promise.all(this.definitions.filter((site) => selected.has(site.key)).map(async (site) => {
      try {
        const result = await this.dispatch(site.key, deadline, runId);
        const text = typeof result.text === "string" && result.text.trim() ? result.text : null;
        return {
          site: site.key,
          host: site.host,
          label: site.label,
          text,
          ...(text && result.observation ? { observation: result.observation } : {}),
          ...(text && result.savedCapture ? { savedCapture: result.savedCapture } : {}),
          ...(result.state ? { state: result.state } : {}),
          ...(!text ? { code: result.code || "no_answer" } : result.code ? { code: result.code } : {})
        } satisfies CollectedAnswer;
      } catch {
        return { site: site.key, host: site.host, label: site.label, text: null, code: "not_ready" };
      }
    }));
    if (context && (this.activeRun !== context || this.activeRun.generation !== context.generation)) {
      throw new Error("stale_run");
    }
    return answers;
  }
}

import { useRef } from "react";

import type { ArchiveInput, ArchiveRecord } from "../shared/archive";
import type { SiteDefinition, SiteKey } from "../shared/contracts";
import type { DesktopCopy } from "../shared/copy";
import { questionAnswerState } from "../shared/question-answer-copy";
import type { BroadcastRun } from "./broadcast-run";
import { shell } from "./shell-api";

interface ArchiveCaptureInput {
  readonly copy: DesktopCopy;
  readonly sites: readonly SiteDefinition[];
  readonly participatingSites: ReadonlySet<SiteKey>;
  readonly prompt: string;
}

export function useArchiveCapture(input: ArchiveCaptureInput): {
  readonly remember: (run: BroadcastRun) => void;
  readonly invalidate: () => void;
  readonly capture: (completedSites?: readonly SiteKey[]) => Promise<ArchiveRecord>;
} {
  const lastRun = useRef<BroadcastRun | null>(null);
  const remember = (run: BroadcastRun) => { lastRun.current = run; };
  const invalidate = (): void => { lastRun.current = null; };
  const capture = async (completedSites?: readonly SiteKey[]): Promise<ArchiveRecord> => {
    // 没有群发时保留手工网页采集。群发后即使整轮失败，也不能把旧回答贴到新草稿下。
    const matchingRun = lastRun.current;
    const captureKeys = input.sites.map(site => site.key)
      .filter(site => input.participatingSites.has(site) && (!completedSites || completedSites.includes(site))
        && (!matchingRun || matchingRun.results.get(site)?.ok));
    if (!captureKeys.length) throw new Error("no_selected_sites");
    const text = matchingRun?.request.text || input.prompt.trim();
    if (!text) throw new Error("no_prompt");
    const answers = await shell.collectAnswers({
      sites: captureKeys,
      runId: matchingRun?.request.runId ?? null
    });
    if (matchingRun !== lastRun.current) throw new Error("stale_run");
    if (!answers.some(answer => answer.text?.trim())) throw new Error("no_answer");
    const entry: ArchiveInput = {
      text,
      task: text,
      source: null,
      ts: Date.now(),
      results: answers.map((answer) => ({
        host: answer.host,
        label: answer.savedCapture && answer.savedCapture !== "complete"
          ? [answer.label, questionAnswerState({ submission: "submitted", capture: answer.savedCapture }, input.copy)].join(" · ")
          : answer.label,
        text: answer.text,
        ...(answer.observation ? { observation: answer.observation } : {}),
        ...(answer.state ? { state: answer.state } : {}),
        ...(answer.code ? { code: answer.code } : {})
      }))
    };
    return shell.addArchive(entry);
  };
  return { remember, invalidate, capture };
}

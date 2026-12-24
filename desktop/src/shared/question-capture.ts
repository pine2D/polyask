import type { SiteKey } from "./contracts";
import type { GenerationState } from "./protocol";
import { QUESTION_ANSWER_LIMIT } from "./question-history";

// 本轮归属用的是哪一级定位（site-runtime history-adapters.js ① / history-locate.js ②③）。
// 只做诊断记账：主进程内存计数 → 诊断报告白名单行；不持久化、不进 SITE_CODES、不产用户可见文案。
export const CAPTURE_LOCATES = ["selector", "semantic", "anchor"] as const;
export const CAPTURE_REASONS = ["turn_unconfirmed", "prompt_mismatch", "answer_pending", "file_caption", "thinking_only", "completion_unconfirmed",
  "route_changed", "turn_changed", "answer_changed", "interaction", "capture_expired", "runtime_error", "superseded", "capture_cancelled"] as const;
export type CaptureReason = typeof CAPTURE_REASONS[number];
export const isCaptureReason = (value: unknown): value is CaptureReason => CAPTURE_REASONS.includes(value as CaptureReason);
export type CaptureLocate = typeof CAPTURE_LOCATES[number];
export function isCaptureLocate(value: unknown): value is CaptureLocate {
  return CAPTURE_LOCATES.includes(value as CaptureLocate);
}
// slowObserver：站点运行时一批 MutationObserver 回调里定位 + 绑定超过 250ms 的累计次数（history.js，只是数字）。
export type CaptureLocateRow = Partial<Record<CaptureLocate, number>> & { readonly slowObserver?: number; readonly reasons?: Partial<Record<CaptureReason, number>> };
export type CaptureLocateCounts = Partial<Record<SiteKey, CaptureLocateRow>>;

export interface HistorySnapshot {
  readonly token: string;
  readonly owned: boolean;
  readonly text?: string | null;
  readonly url?: string | null;
  readonly generation?: GenerationState;
  readonly ended?: boolean;
  readonly truncated?: boolean;
  readonly locate?: CaptureLocate;
  readonly slowObserver?: number;
  readonly captureCode?: CaptureReason;
}
export interface HistorySnapshotCommand {
  readonly source: "AMS";
  readonly cmd: "historySnapshot";
  readonly token: string;
  readonly deadline: number;
  readonly previewDocument?: boolean;
}
export function normalizeHistorySnapshot(value: unknown, token: string): HistorySnapshot {
  const empty: HistorySnapshot = { token, owned: false };
  if (!value || typeof value !== "object") return empty;
  const v = value as Record<string, unknown>;
  if (v.token !== token || typeof v.owned !== "boolean") return empty;
  const slow = Number.isSafeInteger(v.slowObserver) && (v.slowObserver as number) > 0 ? { slowObserver: v.slowObserver as number } : {};
  const reason = isCaptureReason(v.captureCode) ? { captureCode: v.captureCode } : {};
  if (!v.owned) return { ...empty, ...reason, ended: v.ended === true,
    generation: v.ended !== true && v.generation === "generating" ? "generating" : null, ...slow };
  if (v.text != null && typeof v.text !== "string") return empty;
  const text = typeof v.text === "string" ? v.text : "";
  // UTF-16 长度不超过上限时，码点数必然也未超限。
  const points = text.length > QUESTION_ANSWER_LIMIT ? [...text] : null;
  const clipped = points && points.length > QUESTION_ANSWER_LIMIT;
  return { token, owned: true, text: clipped ? points.slice(0, QUESTION_ANSWER_LIMIT).join("") : text || null,
    url: typeof v.url === "string" && v.url.length <= 4096 ? v.url : null,
    generation: ["idle", "generating", "complete"].includes(String(v.generation)) ? v.generation as GenerationState : null,
    ended: v.ended === true, truncated: !!clipped || v.truncated === true,
    ...(isCaptureLocate(v.locate) ? { locate: v.locate } : {}), ...reason, ...slow };
}

import { normalizeTierPresetResult } from "../shared/tier-presets";
import { normalizeHistorySnapshot } from "../shared/question-capture";
import { sampleSiteDomSnapshot } from "./site-snapshot-sampler";
import { ipcRenderer } from "electron";

import type {
  SiteCommand,
  SiteCommandResponse,
  SiteCommandEnvelope,
  SiteCollectionResult,
  SiteDiagnosticResponse,
  SiteGenerationResponse,
  SiteResponseEnvelope,
  SiteResult,
  SiteSubmittedResponse
} from "../shared/protocol";
import { normalizeSubmitted, parseGenerationState } from "../shared/protocol";
import { resolveLocale } from "../shared/locale";
import { normalizeDiagnosticChecks } from "../shared/site-health";
import { normalizeSelectionMetadata } from "../shared/selection";

type SendResponse = (response: unknown) => void;
type RuntimeCommandHandler = (message: unknown, respond: SendResponse) => true | undefined;

require("../site-runtime/i18n.js");
require("../site-runtime/core.js");
require("../site-runtime/read-commands.js");
require("../site-runtime/tier.js");
require("../site-runtime/selection-match.js");
require("../site-runtime/preset-common.js");
require("../site-runtime/preset-dom.js");
require("../site-runtime/tier-policy.js");
require("../site-runtime/send.js");
require("../site-runtime/upload.js");
require("../site-runtime/md-head.js");
require("../site-runtime/md-diagram.js");
require("../site-runtime/md.js");
require("../site-runtime/prompt-markup.js");
require("../site-runtime/adapters-claude.js");
require("../site-runtime/claude-presets.js");
require("../site-runtime/preset-command.js");
require("../site-runtime/adapters-chatgpt.js");
require("../site-runtime/chatgpt-default.js");
require("../site-runtime/chatgpt-preset-slider.js");
require("../site-runtime/chatgpt-presets.js");
require("../site-runtime/adapters-gemini.js");
require("../site-runtime/gemini-presets.js");
require("../site-runtime/adapters-cn.js");
require("../site-runtime/deepseek-presets.js");
require("../site-runtime/doubao-presets.js");
require("../site-runtime/adapters-cn2.js");
require("../site-runtime/kimi-document.js");
require("../site-runtime/kimi-presets.js");
require("../site-runtime/chatglm-presets.js");
require("../site-runtime/adapters-yuanbao.js");
require("../site-runtime/yuanbao-presets.js");
require("../site-runtime/adapters-qianwen.js");
require("../site-runtime/qianwen-presets.js");
require("../site-runtime/generation.js");
require("../site-runtime/history-route.js");
require("../site-runtime/history.js");
require("../site-runtime/history-locate.js");
require("../site-runtime/history-adapters.js");
require("../site-runtime/diag.js");

(globalThis as typeof globalThis & { __AMS_I18N__?: { setLang?: (lang: string) => void } })
  .__AMS_I18N__?.setLang?.(resolveLocale(navigator.language || "en"));

function normalizeResult(value: unknown): SiteResult {
  if (!value || typeof value !== "object") return { ok: false, code: "invalid_response" };
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.ok !== "boolean") return { ok: false, code: "invalid_response" };
  const result: SiteResult = { ok: candidate.ok, ...normalizeSelectionMetadata(candidate) };
  if (typeof candidate.code === "string") return { ...result, code: candidate.code.slice(0, 64) };
  return result;
}

// 码点上限：远超任何真实回答长度，只挡病态注入（撑爆 DOM 反灌回来的巨串）；
// 超限不静默丢弃——改用 answer_truncated code 携带截断事实，由 copy.answerTruncated 三语提示。
const TEXT_LIMIT = 1_000_000;

function boundText(text: string): { readonly value: string; readonly truncated: boolean } {
  if (text.length <= TEXT_LIMIT) return { value: text, truncated: false }; // 码点数 <= UTF-16 单元数，快速放行常见情形
  const points = [...text];
  return points.length > TEXT_LIMIT
    ? { value: points.slice(0, TEXT_LIMIT).join(""), truncated: true }
    : { value: text, truncated: false };
}

function normalizeCollection(value: unknown): SiteCollectionResult {
  if (!value || typeof value !== "object") return { code: "no_answer" };
  const candidate = value as Record<string, unknown>;
  const raw = typeof candidate.text === "string" && candidate.text.trim() ? candidate.text : undefined;
  const state = typeof candidate.state === "string" ? candidate.state.slice(0, 64) : undefined;
  const code = typeof candidate.code === "string" ? candidate.code.slice(0, 64) : undefined;
  const bounded = raw ? boundText(raw) : null;
  return {
    ...(bounded ? { text: bounded.value } : {}),
    ...(bounded && candidate.savedCapture === "partial" ? { savedCapture: "partial" } : {}),
    ...(state ? { state } : {}),
    ...(!bounded ? { code: code || "no_answer" } : bounded.truncated ? { code: "answer_truncated" } : code ? { code } : {})
  };
}

function normalizeDiagnostic(value: unknown): SiteDiagnosticResponse {
  if (!value || typeof value !== "object") return { code: "not_ready" };
  const checks = normalizeDiagnosticChecks((value as Record<string, unknown>).checks);
  return checks.length ? { checks } : { code: "not_ready" };
}

function readGeneration(): SiteGenerationResponse {
  const runtime = (globalThis as typeof globalThis & {
    __AMS?: { adapters?: Record<string, { generation?: () => unknown }>; generationProbe?: () => unknown };
  }).__AMS;
  const host = location.hostname;
  const key = Object.keys(runtime?.adapters ?? {}).find((candidate) => host.includes(candidate));
  const adapter = key ? runtime?.adapters?.[key] : undefined;
  try {
    // generation.js 的 generationProbe 在 complete 上叠加本次提交的停止键锁存（complete_observed）；缺失时退回逐站钩子。
    const probe = runtime?.generationProbe;
    return { state: parseGenerationState(typeof probe === "function" ? probe() : adapter?.generation?.()) };
  } catch {
    return { state: null };
  }
}

function dispatch(command: SiteCommand): Promise<SiteCommandResponse> {
  if (command.cmd === "historySnapshot") {
    const history = (globalThis as typeof globalThis & { __AMS?: { history?: {
      snapshot(token: string): unknown; captureDocument(token: string, deadline: number): unknown;
    } } }).__AMS?.history;
    try {
      const result = command.previewDocument === true ? history?.captureDocument(command.token, command.deadline)
        : history?.snapshot(command.token);
      return Promise.resolve(normalizeHistorySnapshot(result, command.token));
    }
    catch { return Promise.resolve({ token: command.token, owned: false }); }
  }
  if (command.cmd === "generation") return Promise.resolve(readGeneration());
  if (command.cmd === "siteSnapshot") {
    try { return Promise.resolve(sampleSiteDomSnapshot()); }
    catch { return Promise.resolve({ ok: false, code: "snapshot_failed" }); }
  }
  // wasSubmitted 的每一个失败出口都是「不支持」：超时、无适配器、异常、形状不对，一律不能被读成「确认未提交」。
  const probing = command.cmd === "wasSubmitted";
  const unsupported: SiteSubmittedResponse = { supported: false, ok: false };
  const handler = (globalThis as typeof globalThis & { __AMS?: { handleCommand?: RuntimeCommandHandler } }).__AMS?.handleCommand;
  if (typeof handler !== "function") return Promise.resolve(probing ? unsupported : { ok: false, code: "adapter_unavailable" });
  const remaining = Math.max(0, command.deadline - Date.now());
  if (remaining === 0) return Promise.resolve(probing ? unsupported : { ok: false, code: "timeout" });

  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(command.cmd === "collect"
        ? normalizeCollection(value)
        : command.cmd === "diagnose" ? normalizeDiagnostic(value)
          : command.cmd === "tierPreset" ? normalizeTierPresetResult(value)
          : probing ? normalizeSubmitted(value) : normalizeResult(value));
    };
    const timer = setTimeout(
      () => finish(command.cmd === "submitPrompt"
        ? { ok: false, code: "submit_unconfirmed" }
        : (command.cmd === "setTier" || command.cmd === "tierPreset") ? { ok: false, code: "timeout" } : probing ? unsupported : { code: "not_ready" }),
      remaining
    );
    try {
      const message = command.cmd === "collect"
        ? { source: "AMS", cmd: "collectAnswer", historyToken: command.historyToken }
        : command.cmd === "diagnose" ? { source: "AMS", cmd: "diagnose" } : command;
      const claimed = handler(message, finish) === true;
      if (!claimed && !settled) finish(probing ? unsupported : { ok: false, code: "invalid_response" });
    } catch {
      finish(probing ? unsupported : { ok: false, code: "error" });
    }
  });
}

ipcRenderer.on('polyask:preset-invalidate', () => {
  (globalThis as typeof globalThis & { __AMS?: { invalidatePreset?: () => void } }).__AMS?.invalidatePreset?.();
});

ipcRenderer.on("polyask:site-command", async (_event, envelope: SiteCommandEnvelope) => {
  if (!envelope || typeof envelope.requestId !== "string" || !envelope.command) return;
  const response: SiteResponseEnvelope = {
    requestId: envelope.requestId,
    result: await dispatch(envelope.command)
  };
  ipcRenderer.send("polyask:site-response", response);
});

import { beforeSiteSubmit } from "./site-command-activity";
import { randomUUID } from "node:crypto";

import type { WebContents } from "electron";

import type {
  SiteCommand,
  SiteCommandResponse,
  SiteResponseEnvelope
} from "../shared/protocol";

interface PendingCommand {
  readonly contentsId: number;
  readonly resolve: (result: SiteCommandResponse) => void;
  readonly timer: NodeJS.Timeout;
  readonly signal?: AbortSignal;
  readonly onAbort?: () => void;
}

interface SendOptions {
  readonly timeoutResult: SiteCommandResponse;
  readonly signal?: AbortSignal;
  readonly onAbort?: () => void;
}

export class SiteCommandChannel {
  private readonly pending = new Map<string, PendingCommand>();

  send(
    contents: WebContents,
    command: SiteCommand,
    options: SendOptions
  ): Promise<SiteCommandResponse> {
    const remaining = Math.max(0, command.deadline - Date.now());
    if (remaining === 0) return Promise.resolve(options.timeoutResult);
    if (options.signal?.aborted) return Promise.resolve({ ok: false, code: "cancelled" });
    const contentsId = contents.id;
    if (command.cmd === "submitPrompt" || command.cmd === "setTier" || command.cmd === "tierPreset") beforeSiteSubmit(contentsId);
    const requestId = randomUUID();
    return new Promise((resolve) => {
      const finish = (result: SiteCommandResponse) => {
        const pending = this.pending.get(requestId);
        if (!pending) return;
        clearTimeout(pending.timer);
        if (pending.signal && pending.onAbort) {
          pending.signal.removeEventListener("abort", pending.onAbort);
        }
        this.pending.delete(requestId);
        resolve(result);
      };
      const timer = setTimeout(() => finish(options.timeoutResult), remaining);
      const onAbort = options.signal ? () => {
        if (!this.pending.has(requestId)) return;
        options.onAbort?.();
        finish({ ok: false, code: "cancelled" });
      } : undefined;
      this.pending.set(requestId, {
        contentsId,
        resolve,
        timer,
        signal: options.signal,
        onAbort
      });
      if (options.signal && onAbort) options.signal.addEventListener("abort", onAbort, { once: true });
      if (options.signal?.aborted) { onAbort?.(); return; }
      // 页面可在检查后、派发前销毁。同步异常也须撤掉定时器与取消监听，不能在稍后取消时替换新页面。
      try { contents.send("polyask:site-command", { requestId, command }); }
      catch { finish(options.timeoutResult); }
    });
  }

  receive(sender: WebContents, envelope: SiteResponseEnvelope): void {
    if (!envelope || typeof envelope.requestId !== "string" || !envelope.result) return;
    const pending = this.pending.get(envelope.requestId);
    if (!pending || pending.contentsId !== sender.id) return;
    clearTimeout(pending.timer);
    if (pending.signal && pending.onAbort) {
      pending.signal.removeEventListener("abort", pending.onAbort);
    }
    this.pending.delete(envelope.requestId);
    pending.resolve(envelope.result);
  }

  dispose(): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      if (pending.signal && pending.onAbort) {
        pending.signal.removeEventListener("abort", pending.onAbort);
      }
      pending.resolve({ ok: false, code: "cancelled" });
    }
    this.pending.clear();
  }
}

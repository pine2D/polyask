import type { PromptLibraryState } from "../shared/prompt-library";
import type { LayoutState } from "../shared/protocol";
import type { RuntimeInfo } from "../shared/runtime";
import type { SyncStatus } from "../shared/sync";

export const INITIAL_LAYOUT: LayoutState = {
  mode: "overview",
  focused: "claude",
  page: 0,
  pageCount: 1,
  placements: []
};

export const INITIAL_SYNC: SyncStatus = {
  state: "idle", connected: false, pending: 0, errorCount: 0,
  readOnly: false, oauthConfigured: false, secureTokenStorage: true
};

export const INITIAL_RUNTIME: RuntimeInfo = { version: "", distribution: "installed" };
export const INITIAL_LIBRARY: PromptLibraryState = { templates: [], history: [] };

export type BootstrapPhase = "loading" | "ready" | "failed";

export async function loadBootstrap<State>(
  load: () => Promise<State>,
  accept: (state: State) => void
): Promise<Exclude<BootstrapPhase, "loading">> {
  try {
    accept(await load());
    return "ready";
  } catch {
    return "failed";
  }
}

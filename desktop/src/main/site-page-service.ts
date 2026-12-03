import type { SiteKey } from '../shared/contracts';
import {
  sitePageBatchCloseRequest,
  sitePageCloseRequest,
  sitePageKey,
  type SitePageBatchCloseResult,
  type SitePageBatchCloseSkipped,
  type SitePageClosePreview,
  type SitePageCloseReason,
  type SitePageCloseResult
} from '../shared/site-page';
import type { WorkspaceState } from '../shared/workspace';

export interface SitePageCloseDependencies {
  readonly identity: (site: SiteKey) => number | null;
  readonly closeReason: (site: SiteKey) => SitePageCloseReason | null;
  readonly release: () => void;
  readonly workspace: {
    getState(): WorkspaceState;
    setSelection(sites: readonly SiteKey[]): WorkspaceState;
  };
  readonly gate: { run<T>(action: () => Promise<T>): Promise<T> };
  readonly publish: () => WorkspaceState;
}

export class SitePageService {
  constructor(private readonly dependencies: SitePageCloseDependencies) {}

  preview(value: unknown): SitePageClosePreview {
    const site = sitePageKey(value);
    if (!site) throw new Error('invalid_site');
    const opened = this.dependencies.workspace.getState().selectedSites.includes(site);
    return { site, contentsId: opened ? this.dependencies.identity(site) : null,
      reason: opened ? this.dependencies.closeReason(site) : null };
  }

  previewBatch(): SitePageClosePreview[] {
    const state = this.dependencies.workspace.getState();
    const participating = new Set(state.participatingSites ?? state.selectedSites);
    return state.selectedSites
      .filter(site => !participating.has(site))
      .map(site => ({
        site,
        contentsId: this.dependencies.identity(site),
        reason: this.dependencies.closeReason(site)
      }));
  }

  async close(value: unknown): Promise<SitePageCloseResult> {
    const request = sitePageCloseRequest(value);
    if (!request) throw new Error('invalid_site_page_close');
    try {
      return await this.dependencies.gate.run(async (): Promise<SitePageCloseResult> => {
        const state = this.dependencies.workspace.getState();
        if (!state.selectedSites.includes(request.site)) return { state: 'not_open', workspace: state };
        if (this.dependencies.identity(request.site) !== request.contentsId) return { state: 'blocked', reason: 'page_changed' };
        const reason = this.dependencies.closeReason(request.site);
        if (reason) return { state: 'blocked', reason };
        // No await between identity/protection checks and persistent removal.
        this.dependencies.workspace.setSelection(state.selectedSites.filter(site => site !== request.site));
        const workspace = this.dependencies.publish();
        // Confirmation retains the tree; setSelection alone does not sweep it.
        this.dependencies.release();
        return { state: 'closed', workspace };
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'operation_busy') return { state: 'blocked', reason: 'operation_busy' };
      throw error;
    }
  }

  async closeBatch(value: unknown): Promise<SitePageBatchCloseResult> {
    const request = sitePageBatchCloseRequest(value);
    if (!request) throw new Error('invalid_site_page_close');
    try {
      return await this.dependencies.gate.run(async (): Promise<SitePageBatchCloseResult> => {
        const state = this.dependencies.workspace.getState();
        const opened = new Set(state.selectedSites);
        const participating = new Set(state.participatingSites ?? state.selectedSites);
        const closed: SiteKey[] = [];
        const skipped: SitePageBatchCloseSkipped[] = [];
        for (const target of request.targets) {
          if (!opened.has(target.site)) {
            skipped.push({ site: target.site, reason: 'not_open' });
            continue;
          }
          if (participating.has(target.site)) {
            skipped.push({ site: target.site, reason: 'participating' });
            continue;
          }
          if (this.dependencies.identity(target.site) !== target.contentsId) {
            skipped.push({ site: target.site, reason: 'page_changed' });
            continue;
          }
          const reason = this.dependencies.closeReason(target.site);
          if (reason) {
            skipped.push({ site: target.site, reason });
            continue;
          }
          closed.push(target.site);
        }
        if (closed.length === 0) {
          return { state: 'completed', closed, skipped, workspace: state };
        }
        const closedSet = new Set(closed);
        // Single persistent selection write + publish + explicit release while confirmation covers views.
        this.dependencies.workspace.setSelection(state.selectedSites.filter(site => !closedSet.has(site)));
        const workspace = this.dependencies.publish();
        this.dependencies.release();
        return { state: 'completed', closed, skipped, workspace };
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'operation_busy') return { state: 'blocked', reason: 'operation_busy' };
      throw error;
    }
  }
}

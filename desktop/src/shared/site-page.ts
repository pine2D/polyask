import { SITE_KEYS, type SiteKey } from './contracts';
import type { WorkspaceState } from './workspace';

export const SITE_PAGE_CLOSE_REASONS = ['sending', 'generation_pending', 'capture_pending', 'navigating'] as const;
export type SitePageCloseReason = typeof SITE_PAGE_CLOSE_REASONS[number];
export type SitePageBlockedReason = SitePageCloseReason | 'operation_busy' | 'page_changed';
export type SitePageBatchSkipReason = SitePageBlockedReason | 'not_open' | 'participating';

export interface SitePageClosePreview {
  readonly site: SiteKey;
  readonly contentsId: number | null;
  readonly reason: SitePageCloseReason | null;
}
export interface SitePageCloseRequest {
  readonly site: SiteKey;
  readonly contentsId: number;
  readonly confirmed: true;
}
export type SitePageCloseResult =
  | { readonly state: 'closed' | 'not_open'; readonly workspace: WorkspaceState }
  | { readonly state: 'blocked'; readonly reason: SitePageBlockedReason };

export interface SitePageBatchCloseTarget {
  readonly site: SiteKey;
  readonly contentsId: number;
}
export interface SitePageBatchCloseRequest {
  readonly targets: readonly SitePageBatchCloseTarget[];
  readonly confirmed: true;
}
export interface SitePageBatchCloseSkipped {
  readonly site: SiteKey;
  readonly reason: SitePageBatchSkipReason;
}
export type SitePageBatchCloseResult =
  | {
      readonly state: 'completed';
      readonly closed: readonly SiteKey[];
      readonly skipped: readonly SitePageBatchCloseSkipped[];
      readonly workspace: WorkspaceState;
    }
  | { readonly state: 'blocked'; readonly reason: 'operation_busy' };

export function sitePageKey(value: unknown): SiteKey | null {
  return typeof value === 'string' && SITE_KEYS.includes(value as SiteKey) ? value as SiteKey : null;
}

export function sitePageCloseRequest(value: unknown): SitePageCloseRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>, site = sitePageKey(item.site);
  return site && item.confirmed === true && typeof item.contentsId === 'number' &&
    Number.isSafeInteger(item.contentsId) && item.contentsId > 0
    ? { site, contentsId: item.contentsId, confirmed: true } : null;
}

export function sitePageBatchCloseRequest(value: unknown): SitePageBatchCloseRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (item.confirmed !== true || !Array.isArray(item.targets)) return null;
  if (item.targets.length === 0 || item.targets.length > SITE_KEYS.length) return null;
  const seen = new Set<SiteKey>();
  const targets: SitePageBatchCloseTarget[] = [];
  for (const entry of item.targets) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
    const candidate = entry as Record<string, unknown>;
    const site = sitePageKey(candidate.site);
    if (!site || seen.has(site)) return null;
    if (typeof candidate.contentsId !== 'number' || !Number.isSafeInteger(candidate.contentsId) || candidate.contentsId <= 0) {
      return null;
    }
    seen.add(site);
    targets.push({ site, contentsId: candidate.contentsId });
  }
  return { targets, confirmed: true };
}

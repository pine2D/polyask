import { presetLabel, type TierPreset } from "../shared/tier-presets";
import type { WebContentsView } from 'electron';
import type { SiteKey } from '../shared/contracts';
import type { SiteResult } from '../shared/protocol';
import { normalizeSelectionMetadata } from '../shared/selection';
import { navigationDisposition } from './navigation';
import type { SiteCommandChannel } from './site-command-channel';
import { SITES } from './sites';

function isKimiModelRoute(url: string): boolean {
  try { return /^\/agent(?:\/|$)/.test(new URL(url).pathname); }
  catch { return false; }
}

/** 切档不产生提交状态，也不重建/重载视图；生成监控与采集保持原归属。 */
export async function switchSiteTier(site: SiteKey, view: WebContentsView | undefined,
  failure: string | null, navigating: boolean, commands: SiteCommandChannel,
  tier: 'think' | 'fast', deadline: number, preset?: TierPreset): Promise<SiteResult> {
  if (!view || view.webContents.isDestroyed()) return { ok: false, code: 'no_view' };
  if (failure) return { ok: false, code: failure };
  const contents = view.webContents, definition = SITES.find(item => item.key === site);
  if (!definition || navigating || navigationDisposition(definition, contents.getURL()) !== 'site') return { ok: false, code: 'not_ready' };
  const url = contents.getURL();
  // Kimi 手动切模型会由站点 SPA 路由跳到 /agent；仅允许单次主框架同站模型导航，其余变化一律拒收。
  let committedNavs = 0;
  const onNavigate = () => { committedNavs += 1; };
  const onInPage = (_event: unknown, _navUrl: string, isMainFrame: boolean) => { if (isMainFrame) committedNavs += 1; };
  const watchKimi = site === 'kimi' && typeof contents.on === 'function' && typeof contents.removeListener === 'function';
  if (watchKimi) {
    contents.on('did-navigate', onNavigate);
    contents.on('did-navigate-in-page', onInPage);
  }
  let response;
  try {
    response = await commands.send(contents, { source: 'AMS', cmd: 'setTier', tier, deadline, ...(preset ? { preset } : {}) },
      { timeoutResult: { ok: false, code: 'timeout' } });
  } finally {
    if (watchKimi) {
      contents.removeListener('did-navigate', onNavigate);
      contents.removeListener('did-navigate-in-page', onInPage);
    }
  }
  if (Date.now() >= deadline) return { ok: false, code: 'timeout' };
  if (contents.isDestroyed()) return { ok: false, code: 'not_ready' };
  const afterUrl = contents.getURL();
  const kimiModelSwitch = site === 'kimi' && committedNavs <= 1 &&
    navigationDisposition(definition, afterUrl) === 'site' && isKimiModelRoute(afterUrl);
  if (afterUrl !== url && !kimiModelSwitch) return { ok: false, code: 'not_ready' };
  if (afterUrl === url && committedNavs > 0) return { ok: false, code: 'not_ready' };
  if (!('ok' in response) || typeof response.ok !== 'boolean') return { ok: false, code: 'invalid_response' };
  const { selection } = normalizeSelectionMetadata(response);
  if (!response.ok) return { ok: false, code: 'code' in response ? response.code : 'error', ...(selection ? { selection } : {}) };
  if (!selection || selection.requested !== tier || selection.outcome === 'unconfirmed') return { ok: false, code: 'tier_unconfirmed' };
  if (preset && (selection.outcome !== 'preferred' || selection.model !== presetLabel(preset))) return { ok: false, code: 'tier_unconfirmed' };
  return { ok: true, selection };
}

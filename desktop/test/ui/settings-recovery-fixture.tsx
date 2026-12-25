import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { SettingsTarget } from '../../src/renderer/settings-categories';
import { SettingsWorkspace } from '../../src/renderer/settings-workspace';
import { SiteHealthPanel } from '../../src/renderer/site-health';
import { setShellApi } from '../../src/renderer/shell-api';
import { getCopy } from '../../src/shared/copy';
import type { CommandPaletteShortcutState } from '../../src/shared/command-palette-shortcut';
import { DEFAULT_PREFERENCE_VALUES, type PreferenceSnapshot } from '../../src/shared/preferences';
import type { DisplayPreferences } from '../../src/shared/display';
import type { LocalDataStats } from '../../src/shared/local-data';
import type { SiteHealth } from '../../src/shared/site-health';
import type { SyncStatus } from '../../src/shared/sync';
import { createSyncDiagnosticSnapshot } from '../../src/shared/sync-diagnostics';
import { SITES } from '../../src/main/sites';
import { proxyShellStubs } from './proxy-state-fixture';
import '../../src/renderer/styles.css';
import '../../src/renderer/settings.css';
import '../../src/renderer/site-health-recovery.css';

const locale = new URLSearchParams(location.search).get('locale') ?? 'en';
document.documentElement.lang = locale;
const copy = getCopy(locale);
const runtime = { version: 'fixture', distribution: 'installed' } as const;
const status = { state: 'idle', connected: true, pending: 0, errorCount: 0, readOnly: false,
  oauthConfigured: true, secureTokenStorage: true } as const;
const roundTrip = () => new Promise<void>(resolve => setTimeout(resolve, 60));
let history = 2, holdCounts = false, statsFail = false, writeFail = false, displayFail = false;
let countReply: ((value: LocalDataStats) => void) | undefined, cloudReply: (() => void) | undefined;
const calls = { clears: 0, exports: 0, resets: 0, closes: 0, display: [] as DisplayPreferences[], health: [] as string[], blocking: [] as boolean[] };
const stats = (): LocalDataStats => ({ history, archives: 3, decisions: 4, folders: 5, answers: 7, memberships: 9,
  drafts: 0, reset: { preferences: 0, answers: 8, memberships: 10, templates: 6, groups: 1, workspace: 1 } });
let shortcut: CommandPaletteShortcutState = { mode: 'standard', revision: 1, error: null }, shortcutFail = false;
const shortcutListeners = new Set<(state: CommandPaletteShortcutState) => void>();
setShellApi({
  commandPaletteShortcutState: async () => shortcut,
  onCommandPaletteShortcut: (listener: (state: CommandPaletteShortcutState) => void) => { shortcutListeners.add(listener); return () => shortcutListeners.delete(listener); },
  setCommandPaletteShortcut: async (mode: 'standard' | 'obsidian') => {
    await new Promise(resolve => setTimeout(resolve, 40));
    shortcut = { mode: shortcutFail ? shortcut.mode : mode, revision: shortcut.revision + 1,
      error: shortcutFail ? 'command_shortcut_save_failed' : null };
    shortcutFail = false; for (const listener of shortcutListeners) listener(shortcut); return shortcut;
  },
  ...proxyShellStubs(),
  followProxy: async () => { await roundTrip(); throw Error('proxy_invalid'); },
  syncNow: async () => { await roundTrip(); return status; },
  setImageSyncEnabled: async (enabled: boolean) => { await roundTrip(); return { ...status, imageSyncEnabled: enabled }; },
  cancelBackup: async () => {},
  syncDiagnostics: async () => createSyncDiagnosticSnapshot(status, runtime),
  getLocalDataStats: async () => {
    if (statsFail) { statsFail = false; throw Error('fixture-stats-failed'); }
    if (holdCounts) { holdCounts = false; return new Promise(resolve => { countReply = resolve; }); }
    return stats();
  },
  clearHistory: async () => { if (writeFail) { writeFail = false; throw Error('fixture-write-failed'); } calls.clears++; return 4; },
  resetLocalData: async () => { calls.resets++; return status; },
  exportBackup: async () => { calls.exports++; return { count: 2 }; },
  clearRemoteSync: () => new Promise(resolve => { cloudReply = () => resolve(status); })
} as any);
function Fixture(): React.JSX.Element {
  const [sync, setSync] = useState<SyncStatus>(status);
  const [section, setSection] = useState<SettingsTarget>('overview');
  const [request, setRequest] = useState(0);
  const [preferences, setPreferences] = useState<PreferenceSnapshot | null>(null);
  const [display, setDisplay] = useState<DisplayPreferences>({ density: 'compact', siteScale: 0.9 });
  const [healthCase, setHealthCase] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  (window as any).recoveryFixture = {
    backgroundSync: (active: boolean) => setSync(previous => ({ ...previous, state: active ? 'syncing' : 'idle' })),
    enablePreferences: () => setPreferences({ deviceId: 'fixture', values: DEFAULT_PREFERENCE_VALUES, draftSync: false,
      initialized: [], versions: {}, following: { display: false, layout: false, siteZoom: false, proxy: false } }),
    copy, calls, failShortcut: () => { shortcutFail = true; },
    navigate: (next: typeof section) => { setHealthCase(null); setSection(next); setRequest(value => value + 1); },
    holdCounts: () => { holdCounts = true; },
    releaseCounts: () => { countReply?.(stats()); countReply = undefined; },
    setHistory: (value: number) => { history = value; },
    failStats: () => { statsFail = true; }, failWrite: () => { writeFail = true; }, failDisplay: () => { displayFail = true; },
    releaseCloud: () => { cloudReply?.(); cloudReply = undefined; },
    health: (value: string) => setHealthCase(value),
    pushDisplay: (value: DisplayPreferences) => setDisplay(value)
  };
  if (healthCase) {
    const current: SiteHealth = { site: 'claude', state: 'ready', page: healthCase === 'page' ? 'error' : 'ready',
      checks: [{ name: 'Synthetic reach', kind: 'reach', ok: true }, { name: 'Synthetic control', kind: healthCase === 'capture' ? 'capture' : 'control', ok: false }] };
    const record = (value: string) => { calls.health.push(value); setFeedback(value); };
    return <div className="fixture-health" style={{ width: 'min(100%, 380px)', margin: '20px auto', padding: 16 }}>
      <SiteHealthPanel copy={copy} sites={[SITES[0]]} statuses={{ claude: { site: 'claude', phase: healthCase === 'busy' ? 'generating' : 'ready',
        code: healthCase === 'unconfirmed' ? 'submit_unconfirmed' : undefined } }} health={{ claude: current }} detail="claude"
        checking={false} feedback={feedback} onDetail={() => {}} onBack={() => {}} onFocus={() => record('focus')}
        onCheck={() => record('check')} onReload={() => record('reload')} onHardReload={() => record('hard')}
        onClearData={() => record('cache')} onCopyReport={() => record('report')} onExportSnapshot={() => record('snapshot')} />
    </div>;
  }
  return <SettingsWorkspace copy={copy} locale={locale} runtime={runtime} status={sync} display={display}
    preferenceSync={preferences ? { snapshot: preferences,
      onThemeChange: async uiTheme => { await roundTrip(); setPreferences({ ...preferences, values: { ...preferences.values, uiTheme } }); },
      onLayoutModeChange: async layoutMode => { await roundTrip(); setPreferences({ ...preferences, values: { ...preferences.values, layoutMode } }); },
      onFollowingChange: async (group, value) => { await roundTrip(); setPreferences({ ...preferences, following: { ...preferences.following, [group]: value } }); },
      onDraftSyncChange: async draftSync => { await roundTrip(); setPreferences({ ...preferences, draftSync }); }
    } : undefined}
    initialSection={section} sectionRequest={request} onDisplayChange={async value => {
      await roundTrip(); calls.display.push(value); if (displayFail) { displayFail = false; throw Error('fixture-display-failed'); } setDisplay(value);
    }} onStatus={setSync} onAnnounce={() => {}} onClose={() => { calls.closes++; }}
    onBlockingChange={value => { calls.blocking.push(value); }} />;
}
window.addEventListener('keyup', event => { (window as any).recoveryKeyUp = { key: event.key, trusted: event.isTrusted }; });
window.addEventListener('input', event => { (window as any).recoveryInputTrusted = event.isTrusted; });
createRoot(document.getElementById('root')!).render(<React.StrictMode><Fixture /></React.StrictMode>);

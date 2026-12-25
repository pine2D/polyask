import { usePreferenceChange } from './use-preference-change';
import type { DesktopCopy } from '../shared/copy';
import type { PreferenceSyncSettingsState } from './use-synced-preferences';

/** 只移动编辑入口；接受值、跟随范围与保存仍由偏好快照负责。 */
export function SettingsLayout(props: Pick<PreferenceSyncSettingsState, 'snapshot' | 'onLayoutModeChange'> & {
  readonly copy: DesktopCopy;
  readonly busy: boolean;
}): React.JSX.Element {
  const { copy, snapshot } = props;
  const { pending, failed, save } = usePreferenceChange(props.busy || !snapshot);
  return <section className="settings-card settings-display settings-layout" aria-labelledby="settings-layout-title" aria-busy={pending}>
    <h2 id="settings-layout-title" tabIndex={-1}>{copy.preferenceSyncLayout}</h2>
    <p id="settings-layout-mode-hint">{copy.preferenceSyncLayoutHint}</p>
    <fieldset disabled={props.busy || pending || !snapshot} aria-describedby="settings-layout-mode-hint settings-layout-scope">
      <legend className="sr-only">{copy.preferenceSyncLayoutValue}</legend>
      <div className="settings-display-options">{(['overview', 'duel', 'focus'] as const).map(mode => <label key={mode}>
        <input type="radio" name="settings-layout-mode" value={mode} disabled={props.busy || pending || !snapshot}
          checked={snapshot?.values.layoutMode === mode} onChange={() => { void save(() => props.onLayoutModeChange(mode)); }} />
        <span>{mode === 'overview' ? copy.overview : mode === 'duel' ? copy.duel : copy.focus}</span>
      </label>)}</div>
    </fieldset>
    <p id="settings-layout-scope" className="settings-control-hint">{!snapshot ? copy.preferenceSyncLoading
      : snapshot.following.layout ? copy.preferenceSyncScopeShared : copy.preferenceSyncScopeLocal}</p>
    {pending ? <p className="settings-control-hint" role="status">{copy.preferenceSyncUpdating}</p> : null}
    {failed ? <p className="settings-control-hint" role="alert">{copy.preferenceSyncFailed}</p> : null}
  </section>;
}

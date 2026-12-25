import type { DesktopCopy } from '../shared/copy';
import { DEFAULT_DISPLAY_PREFERENCES, type DisplayPreferences } from '../shared/display';
import { usePreferenceChange } from './use-preference-change';
import { isUiTheme, UI_THEMES, UI_THEME_IDS, type UiTheme } from '../shared/ui-theme';

/** 显示值始终来自外壳已接受的偏好，保存失败不显示未经接受的新值。 */
export function SettingsDisplay({ copy, display = DEFAULT_DISPLAY_PREFERENCES, busy, following = false, onChange, theme, onThemeChange }: {
  copy: DesktopCopy;
  display?: DisplayPreferences;
  busy: boolean;
  following?: boolean;
  theme?: string;
  onThemeChange?: (theme: UiTheme) => Promise<void>;
  onChange?: (preferences: DisplayPreferences) => Promise<void>;
}): React.JSX.Element {
  const { pending, failed, save } = usePreferenceChange(busy);
  const disabled = pending || busy || !onChange;
  const change = (patch: Partial<DisplayPreferences>) => {
    if (onChange) void save(() => onChange({ ...display, ...patch }));
  };
  return <section className="settings-card settings-display" aria-labelledby="settings-display-title" aria-busy={pending}>
    <h2 id="settings-display-title" tabIndex={-1}>{copy.settingsDisplayTitle}</h2>
    <p className="settings-control-hint">{following ? copy.preferenceSyncScopeShared : copy.preferenceSyncScopeLocal}</p>
    <fieldset disabled={pending || busy || !onThemeChange || theme === undefined} aria-describedby="settings-theme-hint">
      <legend>{copy.settingsThemeLabel}</legend>
      <p id="settings-theme-hint">{theme !== undefined && !isUiTheme(theme) ? copy.settingsThemeUnavailable : copy.settingsThemeScope}</p>
      <div className="settings-display-options">
        {UI_THEME_IDS.map(id => <label key={id}>
          <input type="radio" name="settings-theme" value={id} checked={theme === id}
            onChange={() => { if (onThemeChange) void save(() => onThemeChange(id)); }} />
          <span className="theme-option"><i className="theme-swatch" data-swatch={id} aria-hidden="true" />{copy[UI_THEMES[id].label]}</span>
        </label>)}
      </div>
    </fieldset>
    <fieldset disabled={disabled} aria-describedby="settings-density-hint">
      <legend>{copy.settingsDensityLabel}</legend>
      <p id="settings-density-hint">{copy.settingsDensityScope}</p>
      <div className="settings-display-options">
        {(['compact', 'comfortable'] as const).map(value => <label key={value}>
          <input type="radio" name="settings-density" value={value} checked={display.density === value} disabled={disabled}
            onChange={() => { void change({ density: value }); }} />
          <span>{value === 'compact' ? copy.compactDensity : copy.comfortableDensity}</span>
        </label>)}
      </div>
    </fieldset>
    <fieldset disabled={disabled} aria-describedby="settings-scale-hint">
      <legend>{copy.settingsScaleLabel}</legend>
      <p id="settings-scale-hint">{copy.settingsScaleScope}</p>
      <div className="settings-display-options">
        {([0.9, 1] as const).map(value => <label key={value}>
          <input type="radio" name="settings-site-scale" value={value} checked={display.siteScale === value} disabled={disabled}
            onChange={() => { void change({ siteScale: value }); }} />
          <span>{value === 0.9 ? copy.fitSiteScale : copy.actualSiteScale}</span>
        </label>)}
      </div>
    </fieldset>
    {pending ? <p className="settings-control-hint">{copy.settingsDisplayUpdating}</p> : null}
    {failed ? <p className="settings-control-hint" role="alert">{copy.settingsDisplayFailed}</p> : null}
  </section>;
}

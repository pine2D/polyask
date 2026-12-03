import { SITE_KEYS, type SiteKey } from "../shared/contracts";
import { formatCopy, type DesktopCopy } from "../shared/copy";
import type { PreferenceSnapshot } from "../shared/preferences";
import { presetKey, presetLabel, type TierPreset } from "../shared/tier-presets";

interface TierPresetOverviewProps {
  readonly copy: DesktopCopy;
  readonly snapshot?: PreferenceSnapshot | null;
  readonly activeSite: SiteKey;
  readonly siteNames: Readonly<Record<SiteKey, string>>;
  readonly disabled?: boolean;
  readonly onSelectSite: (site: SiteKey) => void;
}

function formatShortPreset(copy: DesktopCopy, preset: TierPreset | null): string {
  if (!preset) return copy.presetOverviewDefault;
  const effort = preset.effort === "On" ? copy.presetOn : preset.effort === "Off" ? copy.presetOff : preset.effort;
  return presetLabel({ model: preset.model, effort });
}

export function TierPresetOverview(props: TierPresetOverviewProps): React.JSX.Element {
  const { copy, snapshot, activeSite, siteNames, disabled, onSelectSite } = props;
  return (
    <div className="tier-preset-overview" role="group" aria-label={copy.presetOverviewTitle}>
      {SITE_KEYS.map((key) => {
        const fast = snapshot?.values[presetKey(key, "fast")] ?? null;
        const think = snapshot?.values[presetKey(key, "think")] ?? null;
        const customized = Boolean(fast || think);
        const fastLabel = formatShortPreset(copy, fast);
        const thinkLabel = formatShortPreset(copy, think);
        const title = formatCopy(copy.presetOverviewItemHint, {
          site: siteNames[key],
          fast: fastLabel,
          think: thinkLabel
        });
        return (
          <button
            key={key}
            type="button"
            className="tier-preset-overview-item"
            data-overview-site={key}
            data-customized={customized ? "true" : "false"}
            aria-pressed={activeSite === key}
            title={title}
            disabled={disabled}
            onClick={() => onSelectSite(key)}
          >
            <span className="tier-preset-overview-name">{siteNames[key]}</span>
            <span className="tier-preset-overview-summary">
              {customized
                ? `${copy.presetOverviewFastShort}: ${fastLabel} · ${copy.presetOverviewThinkShort}: ${thinkLabel}`
                : copy.presetOverviewDefault}
            </span>
          </button>
        );
      })}
    </div>
  );
}

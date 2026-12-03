import { useMemo, useState } from "react";

import type { SiteDefinition, SiteKey } from "../shared/contracts";
import { formatCopy, type DesktopCopy } from "../shared/copy";
import { workspacePresets } from "../shared/workspace";
import { SelectionMark } from "./selection-mark";
import { SiteGlyph } from "./ui-primitives";

export interface InitialSitePickerProps {
  readonly copy: DesktopCopy;
  readonly sites: readonly SiteDefinition[];
  readonly firstRun: boolean;
  readonly busy?: boolean;
  readonly onOpen: (sites: readonly SiteKey[]) => void;
}

export function InitialSitePicker(props: InitialSitePickerProps): React.JSX.Element {
  const { copy, sites, firstRun, busy = false, onOpen } = props;
  const [checked, setChecked] = useState<readonly SiteKey[]>([]);
  const presets = useMemo(() => workspacePresets(sites), [sites]);
  const checkedSet = useMemo(() => new Set(checked), [checked]);
  const orderedChecked = useMemo(
    () => sites.filter((site) => checkedSet.has(site.key)).map((site) => site.key),
    [sites, checkedSet]
  );

  const toggleSite = (key: SiteKey): void => {
    setChecked((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  };

  const toggleGroup = (group: readonly SiteKey[]): void => {
    setChecked((current) => {
      const active = new Set(current);
      const allActive = group.length > 0 && group.every((key) => active.has(key));
      if (allActive) {
        for (const key of group) active.delete(key);
      } else {
        for (const key of group) active.add(key);
      }
      return sites.filter((site) => active.has(site.key)).map((site) => site.key);
    });
  };

  const intlActive = presets.intl.length > 0 && presets.intl.every((key) => checkedSet.has(key));
  const domesticActive = presets.domestic.length > 0 && presets.domestic.every((key) => checkedSet.has(key));
  const title = firstRun ? copy.siteSetupTitle : copy.siteSetupEmptyTitle;
  const subtitle = firstRun ? copy.siteSetupSubtitle : copy.siteSetupEmptySubtitle;

  return (
    <section className="site-setup-desk" aria-labelledby="site-setup-title" data-first-run={firstRun ? "true" : "false"}>
      <div className="site-setup-card">
        <header className="site-setup-header">
          <h1 id="site-setup-title">{title}</h1>
          <p>{subtitle}</p>
        </header>
        <div className="site-setup-body">
          <div className="site-setup-presets" role="group" aria-label={copy.scope}>
            <button
              type="button"
              className="scope-preset"
              data-setup-preset="intl"
              disabled={busy}
              aria-pressed={intlActive}
              onClick={() => toggleGroup(presets.intl)}
            >
              {formatCopy(copy.siteSetupGroupLabel, { label: copy.intlSites, count: presets.intl.length })}
            </button>
            <button
              type="button"
              className="scope-preset"
              data-setup-preset="domestic"
              disabled={busy}
              aria-pressed={domesticActive}
              onClick={() => toggleGroup(presets.domestic)}
            >
              {formatCopy(copy.siteSetupGroupLabel, { label: copy.domesticSites, count: presets.domestic.length })}
            </button>
            <button
              type="button"
              className="scope-preset"
              data-setup-preset="clear"
              disabled={busy || orderedChecked.length === 0}
              onClick={() => setChecked([])}
            >
              {copy.clearSites}
            </button>
          </div>
          <div className="site-setup-grid" role="group" aria-label={copy.selectSites}>
            {sites.map((site) => {
              const selected = checkedSet.has(site.key);
              return (
                <label className="site-setup-option" key={site.key} data-site-key={site.key} data-selected={selected}>
                  <input
                    className="sr-only"
                    type="checkbox"
                    name="initial-sites"
                    value={site.key}
                    checked={selected}
                    disabled={busy}
                    onChange={() => toggleSite(site.key)}
                  />
                  <SiteGlyph site={site.key} />
                  <span className="site-setup-name">{site.label}</span>
                  <SelectionMark />
                </label>
              );
            })}
          </div>
        </div>
        <footer className="site-setup-footer">
          <button
            type="button"
            className="site-setup-secondary"
            data-setup-open-all
            disabled={busy || sites.length === 0}
            onClick={() => onOpen(presets.all)}
          >
            {formatCopy(copy.siteSetupOpenAll, { count: presets.all.length })}
          </button>
          <button
            type="button"
            className="site-setup-primary"
            data-setup-open-selected
            disabled={busy || orderedChecked.length === 0}
            onClick={() => onOpen(orderedChecked)}
          >
            {busy ? copy.sitePagesOpening : formatCopy(copy.siteSetupOpenSelected, { count: orderedChecked.length })}
          </button>
        </footer>
      </div>
    </section>
  );
}

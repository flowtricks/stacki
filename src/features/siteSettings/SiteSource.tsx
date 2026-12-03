// The screen's one header line: the file the settings come from as a small chip (it opens astro.config in the code
// window where the role may open code), the reasons the screen only looks when it does, and the `{}` toggle that
// shows the whole file. The Astro version and what the screen is for are the file chip's tip, not chips of their own.
import { useTranslate } from '../../lib/i18n/useTranslate';
import { BracesIcon } from '../../ui/Icons';
import { SettingsChip } from '../../ui/settingsList/SettingsRowParts';
import TipAnchor from '../../ui/TipAnchor';

export interface SiteSourceProps {
  readonly configFile: string | undefined;
  readonly astroVersion: string | undefined;
  readonly warnings: readonly { readonly label: string; readonly help: string }[];
  readonly openCode: (() => void) | undefined;
  /** The `{}` toggle; undefined when the whole file cannot be shown here. */
  readonly code: { readonly on: boolean; readonly toggle: () => void } | undefined;
}

export function SiteSource({ configFile, astroVersion, warnings, openCode, code }: SiteSourceProps) {
  const translate = useTranslate();
  const tip = [astroVersion === undefined ? undefined : translate('site.astroVersion', { version: astroVersion }), translate('site.madeHelp')]
    .filter((line) => line !== undefined)
    .join('. ');
  const name = configFile ?? translate('site.made.none');
  return (
    <div className="site-source" data-site-source="">
      <TipAnchor text={tip}>
        {openCode === undefined ? (
          <span className="site-file" tabIndex={0}>
            {name}
          </span>
        ) : (
          <button type="button" className="site-file" onClick={openCode}>
            {name}
          </button>
        )}
      </TipAnchor>
      {warnings.map((warning) => (
        <SettingsChip key={warning.label} tone="warn" tip={warning.help}>
          {warning.label}
        </SettingsChip>
      ))}
      {code !== undefined && (
        <button
          type="button"
          className={code.on ? 'seo-code-toggle on' : 'seo-code-toggle'}
          aria-pressed={code.on}
          aria-label={translate('seo.code.show')}
          data-tooltip={translate(code.on ? 'seo.code.hide' : 'seo.code.show')}
          onClick={code.toggle}
        >
          <BracesIcon size={13} />
        </button>
      )}
    </div>
  );
}

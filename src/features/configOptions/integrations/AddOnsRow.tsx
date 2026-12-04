// The Add-ons row of Settings > Config ("Build and output"): one block per entry of astro.config's `integrations`
// array, read without running it. An add-on whose options another panel owns (the sitemap's, in Settings > Sitemap:
// shared/properties/settingHomes.ts) lists them read-only with the way to that panel, so no option has two homes.
// Each block starts with the add-on's mark and package (the one logo tile) and a Remove action (reviewed; the
// package is kept unless the person asks), then its options as small rows (OptionControl.tsx). An entry behind a
// condition, or an array built by code, is listed with its code and no controls. Installing an add-on stays in
// Packages ("Manage in Packages"). Before the host answers, or where there is none, the row lists the names the
// screen already read, as chips, never as a box that reads like a switched-off field.
import type { OptionValue } from '../../../../shared/properties/siteIntegrations';
import type { SiteIntegration } from '../../../../shared/properties/siteSettings/siteSettingsContract';
import type { Digest } from '../../../../shared/core/brand';
import { homeOf } from '../../../../shared/properties/settingHomes';
import type { CodeReveal } from '../../../lib/codeReveal';
import type { ConfigOtherView } from '../../../lib/configOptionsHost';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { SiteIntegrationsHost } from '../../../lib/siteIntegrationsHost';
import { BrandLogo } from '../../../ui/brandLogos/BrandLogo';
import { centralIcon } from '../../../ui/central/CentralIcon';
import { box } from '../../../ui/central/centralGeometry';
import { CodeInline } from '../../../ui/CodeBlock';
import { TrashIcon } from '../../../ui/Icons';
import { SettingsRow, type SettingsRowProps } from '../../../ui/settingsList/SettingsRow';
import { SettingsAction, SettingsChip, SettingsIconAction, SettingsValue } from '../../../ui/settingsList/SettingsRowParts';
import TipAnchor from '../../../ui/TipAnchor';
import { integrationMark } from './integrationLook';
import { IntegrationReviewDialog } from './IntegrationReview';
import { OptionControl } from './OptionControl';
import { useIntegrations } from './useIntegrations';
import { viewOfHome } from '../configModel';
import './integrations.css';
import { CodeBraceButton } from '../../../ui/CodeBraceButton';

const BoxIcon = centralIcon(box, 12);

/** What the config reader already found about `integrations`, before the host's fuller reading. */
export interface AddOnsSettings {
  readonly revision: Digest;
  readonly integrations: readonly SiteIntegration[];
  /** `integrations` is built by code: the list may not be all of them. */
  readonly integrationsByCode: boolean;
}

/** The Settings view that owns an add-on's options, when that is not Config (the sitemap's are Sitemap's). */
export function optionsHomeOf(packageName: string | undefined): ConfigOtherView | undefined {
  if (packageName === undefined) {
    return undefined;
  }
  const home = homeOf(`astro:integrations.${packageName}`);
  return home === undefined || home === 'config' ? undefined : viewOfHome(home);
}

export function AddOnsRow({
  row,
  state,
  host,
  lock,
  openView,
}: {
  readonly row: Pick<SettingsRowProps, 'label' | 'help' | 'cues' | 'attributes'>;
  /** What the config reader already found: drawn at once, before the host's fuller reading. */
  readonly state: AddOnsSettings;
  readonly host: SiteIntegrationsHost | undefined;
  /** Why the screen writes nothing; undefined when it may. */
  readonly lock: string | undefined;
  /** Packages (to add an add-on) and the panel that owns an add-on's options. */
  readonly openView: (view: ConfigOtherView) => void;
}) {
  const translate = useTranslate();
  const integrations = useIntegrations(host, state.revision);
  const view = integrations.view;
  const file = view?.file;
  // `{}` opens astro.config at the lines a block or option covers, banded the way every "open at a place" is.
  const openAt = host?.openFile === undefined || file === undefined ? undefined : (at: CodeReveal) => host.openFile?.(file, at);
  const reason = lock ?? (host === undefined ? translate('siteHosting.unavailable') : undefined);
  const busy = integrations.review.kind !== 'none';
  const actions = <SettingsAction label={translate('site.facts.openPackages')} attributes={{ 'data-open': 'packages' }} onClick={() => openView('packages')} />;
  const below = state.integrationsByCode ? (
    <SettingsChip tone="warn" tip={translate('site.facts.someByCodeHelp')}>
      {translate('site.facts.someByCode')}
    </SettingsChip>
  ) : undefined;
  if (view === undefined || view.entries.length === 0) {
    // The names the screen already read: drawn at once, before (or without) the host's fuller reading.
    return (
      <SettingsRow
        {...row}
        cues={actions}
        below={below}
        control={
          <span className="site-addons" data-addons="">
            {state.integrations.length === 0 ? (
              <SettingsValue>{translate('site.facts.noIntegrations')}</SettingsValue>
            ) : (
              state.integrations.map((integration) => <SettingsChip key={integration.name}>{integration.name}</SettingsChip>)
            )}
          </span>
        }
      />
    );
  }
  return (
    <>
      <SettingsRow
        {...row}
        cues={actions}
        below={below}
        control={
          <div className="site-addon-list-blocks" data-addons="">
            {view.entries.map((entry) => {
              const editable = reason === undefined && entry.direct && !busy;
              // Options another panel owns are shown, never changed here; the entry itself may still be removed.
              const home = optionsHomeOf(entry.packageName);
              const propose =
                editable && home === undefined
                  ? (path: readonly string[], value: OptionValue) => integrations.propose({ kind: 'set', index: entry.index, path, value })
                  : undefined;
              const slug = integrationMark(entry.packageName);
              return (
                <TipAnchor
                  key={entry.index}
                  text={
                    entry.direct ? (reason ?? (home === undefined ? undefined : translate('config.readOnly.sitemap'))) : translate('siteIntegrations.notDirect')
                  }
                >
                  <div className="site-addon" data-addon={entry.packageName ?? entry.name} data-direct={entry.direct ? 'yes' : 'no'}>
                    <div className="site-addon-head">
                      <BrandLogo look={slug === undefined ? { kind: 'icon', icon: <BoxIcon size={12} />, name: 'box' } : { kind: 'mark', slug }} />
                      <span className="site-addon-name" data-tooltip={entry.packageName ?? entry.name}>
                        {entry.packageName ?? entry.name}
                      </span>
                      {home !== undefined && (
                        <SettingsAction label={translate('config.openSitemap')} attributes={{ 'data-open': home }} onClick={() => openView(home)} />
                      )}
                      {/* One {} per add-on: on its line when it has no line of code of its own to carry one. */}
                      {openAt !== undefined && !entry.options.some((option) => option.kind === 'code') && entry.optionsCode === undefined && (
                        <CodeBraceButton label={translate('site.openCode')} onClick={() => openAt({ line: entry.line, lineLast: entry.lineLast })} />
                      )}
                      {editable && (
                        <SettingsIconAction
                          label={translate('siteIntegrations.remove', { name: entry.packageName ?? entry.name })}
                          icon={<TrashIcon size={12} />}
                          presence="hover"
                          onClick={() => integrations.propose({ kind: 'remove', index: entry.index })}
                        />
                      )}
                    </div>
                    {entry.optionsCode !== undefined && (
                      <div className="site-addon-option" data-kind="code">
                        <span className="site-addon-option-label">{translate('siteIntegrations.options')}</span>
                        <TipAnchor text={translate('siteIntegrations.codeHelp')}>
                          <span className="site-addon-code">
                            <CodeInline text={entry.optionsCode.code} language="javascript" />
                            {openAt !== undefined && (
                              <CodeBraceButton
                                label={translate('site.openCode')}
                                onClick={() => {
                                  const code = entry.optionsCode;
                                  if (code !== undefined) {
                                    openAt({ line: code.line, lineLast: code.lineLast });
                                  }
                                }}
                              />
                            )}
                          </span>
                        </TipAnchor>
                      </div>
                    )}
                    {entry.options.map((option) => (
                      <OptionControl key={option.path.join('.')} option={option} packageName={entry.packageName} propose={propose} openAt={openAt} />
                    ))}
                  </div>
                </TipAnchor>
              );
            })}
            {view.more > 0 && <SettingsValue>{translate('site.impact.more', { count: view.more })}</SettingsValue>}
          </div>
        }
      />
      <IntegrationReviewDialog
        review={integrations.review}
        onRemovePackage={integrations.toggleRemovePackage}
        onCancel={integrations.cancel}
        onSave={integrations.save}
      />
    </>
  );
}

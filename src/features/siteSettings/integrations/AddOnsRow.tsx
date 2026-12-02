// The Add-ons row of Settings > Site: one block per entry of astro.config's `integrations` array, read without
// running it. Each block starts with the add-on's mark and package (the one logo tile) and a Remove action (reviewed;
// the package is kept unless the person asks), then its options as small rows (OptionControl.tsx). An entry behind a
// condition, or an array built by code, is listed with its code and no controls. Installing an add-on stays in
// Packages ("Manage in Packages"). Before the host answers, or where there is none, the row lists the names the
// screen already read, as chips, never as a box that reads like a switched-off field.
import type { OptionValue } from '../../../../shared/properties/siteIntegrations';
import type { SiteSettingsState } from '../../../../shared/properties/siteSettings/siteSettingsContract';
import type { CodeReveal } from '../../../lib/codeReveal';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { SiteIntegrationsHost } from '../../../lib/siteIntegrationsHost';
import { BrandLogo } from '../../../ui/brandLogos/BrandLogo';
import { centralIcon } from '../../../ui/central/CentralIcon';
import { box } from '../../../ui/central/centralGeometry';
import { CodeInline } from '../../../ui/CodeBlock';
import { BracesIcon, TrashIcon } from '../../../ui/Icons';
import { SettingsRow, type SettingsRowProps } from '../../../ui/settingsList/SettingsRow';
import { SettingsAction, SettingsChip, SettingsIconAction, SettingsValue } from '../../../ui/settingsList/SettingsRowParts';
import TipAnchor from '../../../ui/TipAnchor';
import { integrationMark } from './integrationLook';
import { IntegrationReviewDialog } from './IntegrationReview';
import { OptionControl } from './OptionControl';
import { useIntegrations } from './useIntegrations';
import './integrations.css';

const BoxIcon = centralIcon(box, 12);

export function AddOnsRow({
  row,
  state,
  host,
  lock,
  onPackages,
}: {
  readonly row: Pick<SettingsRowProps, 'label' | 'help' | 'attributes'>;
  readonly state: SiteSettingsState;
  readonly host: SiteIntegrationsHost | undefined;
  /** Why the screen writes nothing; undefined when it may. */
  readonly lock: string | undefined;
  readonly onPackages: () => void;
}) {
  const translate = useTranslate();
  const integrations = useIntegrations(host, state.revision);
  const view = integrations.view;
  const file = view?.file;
  // `{}` opens astro.config at the lines a block or option covers, banded the way every "open at a place" is.
  const openAt = host?.openFile === undefined || file === undefined ? undefined : (at: CodeReveal) => host.openFile?.(file, at);
  const reason = lock ?? (host === undefined ? translate('siteHosting.unavailable') : undefined);
  const busy = integrations.review.kind !== 'none';
  const actions = <SettingsAction label={translate('site.facts.openPackages')} attributes={{ 'data-open': 'packages' }} onClick={onPackages} />;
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
        actions={actions}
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
        actions={actions}
        below={below}
        control={
          <div className="site-addon-list-blocks" data-addons="">
            {view.entries.map((entry) => {
              const editable = reason === undefined && entry.direct && !busy;
              const propose = editable
                ? (path: readonly string[], value: OptionValue) => integrations.propose({ kind: 'set', index: entry.index, path, value })
                : undefined;
              const slug = integrationMark(entry.packageName);
              return (
                <TipAnchor key={entry.index} text={entry.direct ? reason : translate('siteIntegrations.notDirect')}>
                  <div className="site-addon" data-addon={entry.packageName ?? entry.name} data-direct={entry.direct ? 'yes' : 'no'}>
                    <div className="site-addon-head">
                      <BrandLogo look={slug === undefined ? { kind: 'icon', icon: <BoxIcon size={12} />, name: 'box' } : { kind: 'mark', slug }} />
                      <span className="site-addon-name">{entry.packageName ?? entry.name}</span>
                      {openAt !== undefined && (
                        <SettingsIconAction
                          label={translate('site.openCode')}
                          icon={<BracesIcon size={12} />}
                          presence="hover"
                          onClick={() => openAt({ line: entry.line, lineLast: entry.lineLast })}
                        />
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
                        <span className="site-addon-code">
                          <CodeInline text={entry.optionsCode.code} language="javascript" />
                          <SettingsChip tip={translate('siteIntegrations.codeHelp')}>{translate('site.setInCode')}</SettingsChip>
                        </span>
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

// "Add a package": Astro's own integrations first, then a search of the public registry (only what is typed is
// sent). Each result says, in plain words, how widely it is used, who looks after it, its license and when it was
// last published. Opening one shows its size and whether it runs a setup step when installed; the person picks
// whether the site needs it or only building does, and, for an integration, whether to switch it on in
// astro.config. Then "Review changes" shows exactly what will happen before anything runs.
import { useEffect, useRef, useState } from 'react';
import { knownIntegration, knownIntegrations } from '../../../shared/properties/packages/packageGlossary';
import type { PackageChange, PackageDetails, PackageSection, ScriptsChoice, SearchHit } from '../../../shared/properties/packages/packagesContract';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import type { PackagesHost } from '../../lib/packagesHost';
import Dropdown from '../../ui/Dropdown';
import { reportErrorToast } from '../../ui/errorNotices';
import InfoHint from '../../ui/InfoHint';
import Popup from '../../ui/Popup';
import { SearchField } from '../../ui/SearchField';
import { Skeleton, SkeletonRows } from '../../ui/Skeleton';
import { Switch } from '../../ui/Switch';
import { SeoChip } from '../../ui/seo/SeoFrame';
import { GLOSSARY_KEYS, PACKAGES_ERROR_KEYS } from './packagesText';
import { glossaryOf } from '../../../shared/properties/packages/packageGlossary';

/** Waits this long after typing stops before asking the registry. */
const SEARCH_PAUSE_MS = 400;

type Step =
  | { readonly kind: 'search' }
  | { readonly kind: 'loading'; readonly name: string }
  | {
      readonly kind: 'details';
      readonly details: PackageDetails;
      readonly section: PackageSection;
      readonly integration: boolean;
      readonly scripts: ScriptsChoice;
    };

function Meta({ hit }: { readonly hit: Pick<SearchHit, 'downloadsWeekly' | 'maintainers' | 'license' | 'published'> }) {
  const translate = useTranslate();
  const format = useFormat();
  const parts: string[] = [];
  if (hit.downloadsWeekly !== undefined) {
    parts.push(translate('packages.add.downloads', { count: hit.downloadsWeekly, amount: format.formatNumber(hit.downloadsWeekly, { notation: 'compact' }) }));
  }
  if (hit.maintainers > 0) {
    parts.push(translate('packages.add.maintainers', { count: hit.maintainers }));
  }
  if (hit.license !== undefined) {
    parts.push(hit.license);
  }
  if (hit.published !== undefined) {
    parts.push(translate('packages.add.published', { when: format.formatRelativeTime(Date.parse(hit.published), Date.now()) }));
  }
  return <span className="packages-meta">{parts.join(' · ')}</span>;
}

function Facts({ details }: { readonly details: PackageDetails }) {
  const translate = useTranslate();
  const format = useFormat();
  return (
    <div className="packages-facts" data-facts="">
      <span className="packages-fact-name">{translate('packages.add.version')}</span>
      <span>{details.version}</span>
      {details.downloadsWeekly !== undefined && (
        <>
          <span className="packages-fact-name">{translate('packages.add.weekly')}</span>
          <span>{format.formatNumber(details.downloadsWeekly)}</span>
        </>
      )}
      <span className="packages-fact-name">{translate('packages.add.maintainedBy')}</span>
      <span>
        {details.maintainers.length === 0
          ? translate('packages.add.unknown')
          : details.maintainersCount > details.maintainers.length
            ? translate('packages.add.andMore', { names: details.maintainers.join(', '), count: details.maintainersCount - details.maintainers.length })
            : details.maintainers.join(', ')}
      </span>
      <span className="packages-fact-name">{translate('packages.add.license')}</span>
      <span>{details.license ?? translate('packages.add.unknown')}</span>
      {details.unpackedBytes !== undefined && (
        <>
          <span className="packages-fact-name">{translate('packages.add.size')}</span>
          <span>{format.formatBytes(details.unpackedBytes)}</span>
        </>
      )}
      {details.published !== undefined && (
        <>
          <span className="packages-fact-name">{translate('packages.add.lastPublished')}</span>
          <span>{format.formatDate(Date.parse(details.published), { dateStyle: 'medium' })}</span>
        </>
      )}
    </div>
  );
}

export function AddPackageDialog({
  host,
  installed,
  onReview,
  onClose,
}: {
  readonly host: PackagesHost;
  /** Names already in package.json: shown as added, not offered again. */
  readonly installed: ReadonlySet<string>;
  readonly onReview: (change: PackageChange, scripts: ScriptsChoice) => void;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<readonly SearchHit[] | 'searching' | undefined>(undefined);
  const [step, setStep] = useState<Step>({ kind: 'search' });
  const ticket = useRef(0);

  useEffect(() => {
    const text = query.trim();
    ticket.current += 1;
    const mine = ticket.current;
    if (text.length === 0) {
      setHits(undefined);
      return undefined;
    }
    setHits('searching');
    const timer = setTimeout(() => {
      host.search(text.slice(0, 120)).then(
        (result) => {
          if (mine !== ticket.current) {
            return;
          }
          if (result.ok) {
            setHits(result.value);
          } else {
            reportErrorToast(translate(PACKAGES_ERROR_KEYS[result.error.code]));
            setHits([]);
          }
        },
        () => mine === ticket.current && setHits([]),
      );
    }, SEARCH_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [host, query, translate]);

  const open = (name: string): void => {
    setStep({ kind: 'loading', name });
    host.details(name).then(
      (result) => {
        if (!result.ok) {
          reportErrorToast(translate(PACKAGES_ERROR_KEYS[result.error.code]));
          setStep({ kind: 'search' });
          return;
        }
        const details = result.value;
        const known = knownIntegration(details.name);
        const group = glossaryOf(details.name)?.group;
        setStep({
          kind: 'details',
          details,
          section: group === 'build' ? 'devDependencies' : 'dependencies',
          integration: known !== undefined,
          scripts: 'blocked',
        });
      },
      () => setStep({ kind: 'search' }),
    );
  };

  const title = translate('packages.add.title');
  return (
    <Popup className="modal packages-add-dialog" role="dialog" label={title} onClose={onClose}>
      {({ close }) => (
        <>
          <div className="modal-header">{title}</div>
          <div className="modal-body packages-add-body" data-add-step={step.kind}>
            {step.kind === 'search' && (
              <>
                <SearchField label={translate('packages.add.search')} value={query} clearLabel={translate('packages.add.clear')} onChange={setQuery} />
                {hits === undefined && (
                  <div className="packages-results" data-results="integrations">
                    <span className="packages-group-title">
                      {translate('packages.add.integrations')}
                      <InfoHint text={translate('packages.add.integrationsHelp')} />
                    </span>
                    {knownIntegrations().map((integration) => {
                      const glossary = glossaryOf(integration.name)?.id;
                      const added = installed.has(integration.name);
                      return (
                        <button key={integration.name} type="button" className="packages-result" disabled={added} onClick={() => open(integration.name)}>
                          <span className="packages-name">{integration.name}</span>
                          {glossary !== undefined && <span className="packages-description">{translate(GLOSSARY_KEYS[glossary])}</span>}
                          {added && <span className="packages-meta">{translate('packages.add.alreadyAdded')}</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
                {hits === 'searching' && <SkeletonRows count={4} row={(width) => <Skeleton width={`${width}%`} height="34px" />} />}
                {hits !== undefined && hits !== 'searching' && hits.length === 0 && <span className="seo-muted">{translate('packages.add.noResults')}</span>}
                {hits !== undefined && hits !== 'searching' && hits.length > 0 && (
                  <div className="packages-results" data-results="search">
                    {hits.map((hit) => {
                      const added = installed.has(hit.name);
                      return (
                        <button key={hit.name} type="button" className="packages-result" data-result={hit.name} disabled={added} onClick={() => open(hit.name)}>
                          <span className="packages-result-head">
                            <span className="packages-name">{hit.name}</span>
                            {hit.integration && <span className="packages-tag">{translate('packages.add.integrationTag')}</span>}
                          </span>
                          {hit.description !== undefined && <span className="packages-description">{hit.description}</span>}
                          {added ? <span className="packages-meta">{translate('packages.add.alreadyAdded')}</span> : <Meta hit={hit} />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
            {step.kind === 'loading' && (
              <div aria-busy="true">
                <SkeletonRows count={5} row={(width) => <Skeleton width={`${width}%`} height="18px" />} />
              </div>
            )}
            {step.kind === 'details' && (
              <div className="packages-add-details" data-details={step.details.name}>
                <span className="packages-name packages-add-name">{step.details.name}</span>
                {step.details.description !== undefined && (
                  <span className="packages-description">
                    {step.details.description}
                    <InfoHint text={translate('packages.ownDescription')} />
                  </span>
                )}
                <div className="seo-chips">
                  {step.details.deprecated && (
                    <SeoChip tone="warn" label={translate('packages.add.deprecated')} help={translate('packages.add.deprecatedHelp')} />
                  )}
                  {step.details.installScripts && (
                    <SeoChip tone="warn" label={translate('packages.add.installScripts')} help={translate('packages.add.installScriptsHelp')} />
                  )}
                </div>
                <Facts details={step.details} />
                <div className="packages-choice">
                  <span className="packages-scripts-label">
                    {translate('packages.add.neededBy')}
                    <InfoHint text={translate('packages.add.neededByHelp')} />
                  </span>
                  <Dropdown<PackageSection>
                    ariaLabel={translate('packages.add.neededBy')}
                    className="site-dropdown"
                    value={step.section}
                    options={[
                      { value: 'dependencies', label: translate('packages.section.dependencies') },
                      { value: 'devDependencies', label: translate('packages.section.devDependencies') },
                    ]}
                    onChange={(section) => setStep({ ...step, section })}
                  />
                </div>
                {(step.details.integration || knownIntegration(step.details.name) !== undefined) && (
                  <label className="packages-scripts">
                    <span className="packages-scripts-label">
                      {translate('packages.add.switchOn')}
                      <InfoHint
                        text={translate(knownIntegration(step.details.name) === undefined ? 'packages.add.switchOnCodeHelp' : 'packages.add.switchOnHelp')}
                      />
                    </span>
                    <Switch
                      label={translate('packages.add.switchOn')}
                      checked={step.integration}
                      onToggle={() => setStep({ ...step, integration: !step.integration })}
                    />
                  </label>
                )}
                <label className="packages-scripts" data-scripts={step.scripts}>
                  <span className="packages-scripts-label">
                    {translate('packages.review.scripts')}
                    <InfoHint text={translate('packages.review.scriptsHelp')} />
                  </span>
                  <Switch
                    label={translate('packages.review.scripts')}
                    checked={step.scripts === 'allowed'}
                    onToggle={() => setStep({ ...step, scripts: step.scripts === 'allowed' ? 'blocked' : 'allowed' })}
                  />
                </label>
              </div>
            )}
          </div>
          <div className="modal-footer">
            {step.kind === 'details' ? (
              <button type="button" onClick={() => setStep({ kind: 'search' })}>
                {translate('packages.back')}
              </button>
            ) : (
              <button type="button" onClick={close}>
                {translate('packages.cancelButton')}
              </button>
            )}
            <button
              type="button"
              className="primary"
              disabled={step.kind !== 'details'}
              onClick={() => {
                if (step.kind === 'details') {
                  onReview(
                    { kind: 'add', name: step.details.name, version: step.details.version, section: step.section, integration: step.integration },
                    step.scripts,
                  );
                }
              }}
            >
              {translate('packages.review.open')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}

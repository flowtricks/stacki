// "Add a package": before anything is typed, a short list of what designers add, grouped by what it is for, then
// Astro's own integrations (addSuggestions.ts); typing searches the whole public registry (only what is typed is
// sent). Rows are one line: logo, name, a one-line purpose (its full text in the tooltip) and quiet cautions. Each result says, in plain words, how widely it is used, who looks after it, its license and when it was
// last published. Opening one shows its size and whether it runs a setup step when installed; the person picks
// whether the site needs it or only building does, and, for an integration, whether to switch it on in
// astro.config. Then "Review changes" shows exactly what will happen before anything runs.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { knownIntegration, knownIntegrations } from '../../../shared/properties/packages/packageGlossary';
import type { PackageChange, PackageDetails, PackageSection, ScriptsChoice, SearchHit } from '../../../shared/properties/packages/packagesContract';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import type { PackagesHost } from '../../lib/packagesHost';
import Dropdown from '../../ui/Dropdown';
import { reportErrorToast } from '../../ui/errorNotices';
import HelpTip from '../../ui/HelpTip';
import Popup from '../../ui/Popup';
import { SearchField } from '../../ui/SearchField';
import { Skeleton, SkeletonRows } from '../../ui/Skeleton';
import { Switch } from '../../ui/Switch';
import TipAnchor from '../../ui/TipAnchor';
import { glossaryOf } from '../../../shared/properties/packages/packageGlossary';
import { FEW_DOWNLOADS_WEEKLY_MAX, GROUP_KEYS, isVeryNew, NEEDS_SETUP, suggestionsByGroup, VERY_NEW_DAYS, type Suggestion } from './addSuggestions';
import { PackagesHelp } from './helpTopics';
import { PackageLogo } from './PackageLogo';
import { GLOSSARY_KEYS, PACKAGES_ERROR_KEYS } from './packagesText';
import { plainDescription } from './plainDescription';
import { HoverTip } from './StatusMark';

/** A quiet chip whose reason is its tooltip. */
function Caution({ label, help }: { readonly label: string; readonly help: string }) {
  return (
    <TipAnchor text={help}>
      <span className="packages-caution" tabIndex={0}>
        {label}
      </span>
    </TipAnchor>
  );
}

/**
 * One result: the logo, then the name on its own line (it is what people read, so nothing else takes its room; an
 * "Astro integration" tag sits after it), the purpose in one line, and a quiet line of facts (newest version, weekly
 * downloads, cautions). Every line cuts with an ellipsis; the whole purpose is the tooltip.
 */
function ResultLine({
  name,
  purpose,
  added,
  integration,
  meta,
  onOpen,
}: {
  readonly name: string;
  readonly purpose: string | undefined;
  readonly added: boolean;
  readonly integration: boolean;
  readonly meta: ReactNode;
  readonly onOpen: () => void;
}) {
  const translate = useTranslate();
  return (
    <button type="button" className="packages-result" data-result={name} data-added={added ? 'true' : 'false'} data-plain="result" onClick={onOpen}>
      <PackageLogo name={name} />
      <span className="packages-result-words">
        <span className="packages-result-head">
          <span className="packages-name">{name}</span>
          {integration && <span className="packages-tag">{translate('packages.add.integrationTag')}</span>}
          {added && <span className="packages-result-added">{translate('packages.add.alreadyAdded')}</span>}
        </span>
        {purpose !== undefined && (
          <HoverTip title={purpose} className="packages-result-purpose">
            {purpose}
          </HoverTip>
        )}
        {meta}
      </span>
    </button>
  );
}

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

function Meta({
  hit,
  deprecated,
}: {
  readonly hit: Pick<SearchHit, 'version' | 'downloadsWeekly' | 'maintainers' | 'license' | 'published'>;
  readonly deprecated: boolean;
}) {
  const translate = useTranslate();
  const format = useFormat();
  const parts: string[] = [];
  if (hit.downloadsWeekly !== undefined) {
    parts.push(translate('packages.add.downloads', { count: hit.downloadsWeekly, amount: format.formatNumber(hit.downloadsWeekly, { notation: 'compact' }) }));
  }
  if (hit.published !== undefined) {
    parts.push(translate('packages.add.published', { when: format.formatRelativeTime(Date.parse(hit.published), Date.now()) }));
  }
  const few = hit.downloadsWeekly !== undefined && hit.downloadsWeekly < FEW_DOWNLOADS_WEEKLY_MAX;
  return (
    <span className="packages-result-meta">
      <span className="packages-result-version" dir="ltr">
        {hit.version}
      </span>
      <span className="packages-meta">{parts.join(' · ')}</span>
      {deprecated && <Caution label={translate('packages.add.deprecated')} help={translate('packages.add.deprecatedHelp')} />}
      {few && <Caution label={translate('packages.add.fewDownloads')} help={translate('packages.add.fewDownloadsHelp', { count: FEW_DOWNLOADS_WEEKLY_MAX })} />}
    </span>
  );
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
  openFonts,
  installed,
  offline,
  onReview,
  onShowInstalled,
  onClose,
}: {
  readonly host: PackagesHost;
  /** Opens the Fonts screen (the Fonts suggestion); undefined hides that suggestion. */
  readonly openFonts: (() => void) | undefined;
  /** Names already in package.json: shown as added, not offered again. */
  readonly installed: ReadonlySet<string>;
  /** The computer is offline: a search says so beside the field, the curated list still shows. */
  readonly offline: boolean;
  readonly onReview: (change: PackageChange, scripts: ScriptsChoice) => void;
  /** Opens the details window of a package already in the project, which a result for it leads to. */
  readonly onShowInstalled: (name: string) => void;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<readonly SearchHit[] | 'searching' | undefined>(undefined);
  const [step, setStep] = useState<Step>({ kind: 'search' });
  const ticket = useRef(0);
  const detailsTicket = useRef(0);
  /** What the registry said about each result on screen, once looked up (deprecated or not); unknown until then. */
  const [flags, setFlags] = useState<ReadonlyMap<string, boolean>>(new Map());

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
            setFlags(new Map());
            if (result.value.length > 0) {
              // Looked up after the list is drawn, never holding it back: a late or stale answer is dropped.
              host.flags(result.value.map((hit) => hit.name)).then(
                (looked) => {
                  if (mine === ticket.current && looked.ok) {
                    setFlags(new Map(looked.value.map((flag) => [flag.name, flag.deprecated])));
                  }
                },
                () => undefined,
              );
            }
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
    detailsTicket.current += 1;
    const mine = detailsTicket.current;
    setStep({ kind: 'loading', name });
    host.details(name).then(
      (result) => {
        if (mine !== detailsTicket.current) {
          return; // Another package was opened, or the person went back: this answer is stale.
        }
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
      () => mine === detailsTicket.current && setStep({ kind: 'search' }),
    );
  };
  const back = (): void => {
    detailsTicket.current += 1;
    setStep({ kind: 'search' });
  };

  const title = translate('packages.add.title');
  return (
    <Popup className="modal packages-add-dialog" role="dialog" label={title} onClose={onClose}>
      {({ close, finish }) => {
        // A package already in the project opens its own details window, after this one has left.
        const pick = (name: string): void => {
          if (installed.has(name)) {
            finish(() => {
              onClose();
              onShowInstalled(name);
            });
          } else {
            open(name);
          }
        };
        return (
          <>
            <div className="modal-header packages-add-head">
              <span>{title}</span>
              <PackagesHelp topic="package" />
            </div>
            <div className="modal-body packages-add-body" data-add-step={step.kind}>
              {step.kind === 'search' && (
                <>
                  <SearchField label={translate('packages.add.search')} value={query} clearLabel={translate('packages.add.clear')} onChange={setQuery} />
                  {offline && hits !== undefined && (
                    <span className="packages-add-offline" data-offline="">
                      {translate('packages.keep.offline')}
                      <PackagesHelp topic="offline" />
                    </span>
                  )}
                  {hits === undefined && (
                    <Suggestions
                      installed={installed}
                      openFonts={
                        openFonts === undefined
                          ? undefined
                          : () => {
                              close();
                              openFonts();
                            }
                      }
                      onOpen={pick}
                    />
                  )}
                  {hits === 'searching' && (
                    <div aria-busy="true">
                      <SkeletonRows count={5} row={(width) => <Skeleton width={`${width}%`} height="34px" />} />
                    </div>
                  )}
                  {hits !== undefined && hits !== 'searching' && hits.length === 0 && (
                    <span className="packages-empty">{translate('packages.add.noResults')}</span>
                  )}
                  {hits !== undefined && hits !== 'searching' && hits.length > 0 && (
                    <div className="packages-results" data-results="search">
                      {hits.map((hit) => (
                        <ResultLine
                          key={hit.name}
                          name={hit.name}
                          purpose={plainDescription(hit.description)}
                          added={installed.has(hit.name)}
                          integration={hit.integration}
                          meta={<Meta hit={hit} deprecated={flags.get(hit.name) === true} />}
                          onOpen={() => pick(hit.name)}
                        />
                      ))}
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
                  {plainDescription(step.details.description) !== undefined && (
                    <TipAnchor text={translate('packages.ownDescription')}>
                      <span className="packages-purpose">{plainDescription(step.details.description)}</span>
                    </TipAnchor>
                  )}
                  <div className="packages-cautions">
                    {step.details.deprecated && <Caution label={translate('packages.add.deprecated')} help={translate('packages.add.deprecatedHelp')} />}
                    {NEEDS_SETUP.has(step.details.name) ? (
                      <Caution label={translate('packages.add.needsSetup')} help={translate('packages.add.needsSetupHelp')} />
                    ) : (
                      step.details.installScripts && (
                        <Caution label={translate('packages.add.installScripts')} help={translate('packages.add.installScriptsHelp')} />
                      )
                    )}
                    {step.details.downloadsWeekly !== undefined && step.details.downloadsWeekly < FEW_DOWNLOADS_WEEKLY_MAX && (
                      <Caution
                        label={translate('packages.add.fewDownloads')}
                        help={translate('packages.add.fewDownloadsHelp', { count: FEW_DOWNLOADS_WEEKLY_MAX })}
                      />
                    )}
                    {isVeryNew(step.details.firstPublished, Date.now()) && (
                      <Caution label={translate('packages.add.veryNew')} help={translate('packages.add.veryNewHelp', { count: VERY_NEW_DAYS })} />
                    )}
                  </div>
                  <Facts details={step.details} />
                  <div className="packages-choice">
                    <span className="packages-scripts-label">
                      {translate('packages.add.neededBy')}
                      <PackagesHelp topic="dependency" />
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
                        <HelpTip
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
                      <PackagesHelp topic="installScripts" />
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
              {step.kind !== 'search' ? (
                <button type="button" data-plain="back" onClick={back}>
                  {translate('packages.back')}
                </button>
              ) : (
                <button type="button" data-plain="cancel" onClick={close}>
                  {translate('packages.cancelButton')}
                </button>
              )}
              <button
                type="button"
                className="primary"
                data-help="installScripts"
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
        );
      }}
    </Popup>
  );
}

/** What to add before anything is typed: the curated groups, then Astro's own integrations. */
function Suggestions({
  installed,
  openFonts,
  onOpen,
}: {
  readonly installed: ReadonlySet<string>;
  readonly openFonts: (() => void) | undefined;
  readonly onOpen: (name: string) => void;
}) {
  const translate = useTranslate();
  const line = (item: Suggestion) => {
    if (item.kind === 'fonts') {
      return openFonts === undefined ? undefined : (
        <button key="fonts" type="button" className="packages-result" data-result="fonts" data-plain="result" onClick={openFonts}>
          <PackageLogo name="@fontsource/fonts" />
          <span className="packages-result-words">
            <span className="packages-result-head">
              <span className="packages-result-label">{translate('packages.suggest.fontsName')}</span>
            </span>
            <span className="packages-result-purpose">{translate(item.purpose)}</span>
          </span>
        </button>
      );
    }
    return (
      <ResultLine
        key={item.name}
        name={item.name}
        purpose={translate(item.purpose)}
        added={installed.has(item.name)}
        integration={false}
        meta={undefined}
        onOpen={() => onOpen(item.name)}
      />
    );
  };
  return (
    <>
      {suggestionsByGroup().map(({ group, items }) => (
        <div key={group} className="packages-results" data-results={group}>
          <span className="packages-results-title">{translate(GROUP_KEYS[group])}</span>
          {items.map(line)}
        </div>
      ))}
      <div className="packages-results" data-results="integrations">
        <span className="packages-results-title">
          {translate('packages.add.integrations')}
          <PackagesHelp topic="integration" />
        </span>
        {knownIntegrations().map((integration) => {
          const glossary = glossaryOf(integration.name)?.id;
          return (
            <ResultLine
              key={integration.name}
              name={integration.name}
              purpose={glossary === undefined ? undefined : translate(GLOSSARY_KEYS[glossary])}
              added={installed.has(integration.name)}
              integration={false}
              meta={undefined}
              onOpen={() => onOpen(integration.name)}
            />
          );
        })}
      </div>
    </>
  );
}

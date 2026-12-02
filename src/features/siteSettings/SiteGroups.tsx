// The three groups of the Site screen, in the order a designer needs them: Basics (open), More options (folded,
// its sections as plain subheadings) and Hosting and add-ons (folded; mode and adapter changed after a review). A search or the "Changed" filter
// opens every group with a match and leaves out every row, subheading and group without one, so a result is never
// hidden inside a folded group; the folds themselves are remembered per project (siteFolds.ts).
import type { SiteChange, SiteFieldView, SiteSettingsState } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { SiteHostingHost } from '../../lib/siteHostingHost';
import type { SiteIntegrationsHost } from '../../lib/siteIntegrationsHost';
import { SettingsGroup, SettingsSubgroup } from '../../ui/settingsList/SettingsGroup';
import { SettingsValue } from '../../ui/settingsList/SettingsRowParts';
import { SITE_FACT_KEYS, SITE_FACTS, SiteFacts, type SiteFact } from './SiteFacts';
import { SiteField } from './SiteField';
import type { SiteFolds } from './siteFolds';
import { SITE_GROUP_ICONS } from './siteIcons';
import { SiteLanguages } from './SiteLanguages';
import { BASICS_FIELDS, changedCount, factShown, fieldShown, groupOf, isFiltering, MORE_SECTIONS, moreFields, type SiteFilter } from './siteLayout';
import { SITE_FIELD_KEYS, SITE_SECTION_KEYS } from './siteSettingsText';

export interface SiteGroupsProps {
  readonly state: SiteSettingsState;
  readonly editable: boolean;
  readonly propose: (changes: readonly SiteChange[]) => void;
  readonly openCode: (() => void) | undefined;
  readonly filter: SiteFilter;
  readonly folds: SiteFolds;
  readonly toggleFold: (group: keyof SiteFolds) => void;
  readonly onRedirects: () => void;
  readonly onPackages: () => void;
  /** The Hosting rows' changes; absent where the host offers none. */
  readonly hosting: SiteHostingHost | undefined;
  /** The Add-ons rows' edits; absent where the host offers none. */
  readonly integrations: SiteIntegrationsHost | undefined;
  /** Why the screen writes nothing (an untested Astro, a look-only role); undefined when it may. */
  readonly lock: string | undefined;
}

export function SiteGroups(props: SiteGroupsProps) {
  const translate = useTranslate();
  const { state, editable, propose, openCode, filter } = props;
  const filtering = isFiltering(filter);
  const shown = (view: SiteFieldView): boolean => fieldShown(view, translate(SITE_FIELD_KEYS[view.field].label), filter);
  const factVisible = (fact: SiteFact): boolean => factShown(translate(SITE_FACT_KEYS[fact].label), filter);
  const field = (view: SiteFieldView) => <SiteField key={view.field} view={view} editable={editable} propose={propose} openCode={openCode} />;
  const basics = BASICS_FIELDS.flatMap((id) => state.fields.filter((view) => view.field === id));
  const languages = state.fields.filter((view) => groupOf(view.field) === 'basics' && !BASICS_FIELDS.includes(view.field));
  const more = MORE_SECTIONS.map((section) => ({ section, views: moreFields(state.fields, section).filter(shown) })).filter((each) => each.views.length > 0);
  const basicsShown = basics.some(shown) || languages.some(shown);
  const factsShown = SITE_FACTS.some(factVisible);
  const BasicsIcon = SITE_GROUP_ICONS.basics;
  const MoreIcon = SITE_GROUP_ICONS.more;
  const HostingIcon = SITE_GROUP_ICONS.hosting;
  if (filtering && !basicsShown && more.length === 0 && !factsShown) {
    return (
      <div className="site-no-match" role="status">
        <SettingsValue>{translate('site.search.none')}</SettingsValue>
      </div>
    );
  }
  return (
    <>
      {basicsShown && (
        <SettingsGroup
          id="basics"
          icon={<BasicsIcon size={14} />}
          title={translate('site.group.basics')}
          help={translate('site.group.basicsHelp')}
          count={changedCount([...basics, ...languages])}
        >
          {basics.filter(shown).map(field)}
          <SiteLanguages fields={languages} editable={editable} propose={propose} openCode={openCode} shown={shown} />
        </SettingsGroup>
      )}
      {(!filtering || more.length > 0) && (
        <SettingsGroup
          id="more"
          icon={<MoreIcon size={14} />}
          title={translate('site.group.more')}
          help={translate('site.group.moreHelp')}
          count={changedCount(state.fields.filter((view) => groupOf(view.field) === 'more'))}
          {...(filtering ? {} : { fold: { open: props.folds.more, onToggle: () => props.toggleFold('more') } })}
        >
          {more.map(({ section, views }) => (
            <SettingsSubgroup key={section} id={section} title={translate(SITE_SECTION_KEYS[section].label)}>
              {views.map(field)}
            </SettingsSubgroup>
          ))}
        </SettingsGroup>
      )}
      {(!filtering || factsShown) && (
        <SettingsGroup
          id="hosting"
          icon={<HostingIcon size={14} />}
          title={translate('site.section.hosting')}
          help={translate('site.section.hostingHelp')}
          {...(filtering ? {} : { fold: { open: props.folds.hosting, onToggle: () => props.toggleFold('hosting') } })}
        >
          <SiteFacts
            state={state}
            openCode={openCode}
            shown={factVisible}
            onRedirects={props.onRedirects}
            onPackages={props.onPackages}
            hosting={props.hosting}
            integrations={props.integrations}
            lock={props.lock}
          />
        </SettingsGroup>
      )}
    </>
  );
}

// Where each setting sits on the Site screen, and which rows a search or the "Changed" filter leaves. The
// contract's sections say what a setting does; the screen orders them by how often a designer needs them: Basics
// first (web address, base path, ending slash, languages), then More options (folded, with the contract's sections
// as plain subheadings), then Hosting and add-ons (folded, read-only). Pure, so the placement is tested alone.
import { SITE_FIELDS, type SiteFieldId, type SiteFieldView, type SiteSection } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { settingsMatch } from '../../ui/settingsList/settingsQuery';

export type SiteGroup = 'basics' | 'more' | 'hosting';

/** The plain settings Basics shows, in order; the language rows follow them. */
export const BASICS_FIELDS: readonly SiteFieldId[] = ['site', 'base', 'trailingSlash'];

/** The contract's sections that Basics shows whole. */
const BASICS_SECTIONS: readonly SiteSection[] = ['address', 'languages'];

/** The subheadings of More options, in order. */
export const MORE_SECTIONS: readonly SiteSection[] = ['urls', 'images', 'speed', 'preview', 'security'];

export function groupOf(field: SiteFieldId): Exclude<SiteGroup, 'hosting'> {
  if (BASICS_FIELDS.includes(field)) {
    return 'basics';
  }
  return BASICS_SECTIONS.includes(SITE_FIELDS[field].section) ? 'basics' : 'more';
}

/** The More options settings of one subheading. */
export function moreFields(fields: readonly SiteFieldView[], section: SiteSection): readonly SiteFieldView[] {
  return fields.filter((view) => SITE_FIELDS[view.field].section === section && groupOf(view.field) === 'more');
}

export interface SiteFilter {
  /** The search, already bounded and lower-cased (settingsQueryOf); empty is no search. */
  readonly query: string;
  /** Only settings that differ from Astro's default. */
  readonly changedOnly: boolean;
}

export function isFiltering(filter: SiteFilter): boolean {
  return filter.query.length > 0 || filter.changedOnly;
}

/** Whether a setting's row stays under the filter: its label holds the search, and it is changed when asked. */
export function fieldShown(view: SiteFieldView, label: string, filter: SiteFilter): boolean {
  if (filter.changedOnly && view.state !== 'value') {
    return false;
  }
  return settingsMatch([label], filter.query);
}

/** Whether a read-only Hosting row stays: never under "Changed" (nothing there is a setting), else by its label. */
export function factShown(label: string, filter: SiteFilter): boolean {
  if (filter.changedOnly) {
    return false;
  }
  return settingsMatch([label], filter.query);
}

/** How many settings differ from their default. */
export function changedCount(fields: readonly SiteFieldView[]): number {
  return fields.filter((view) => view.state === 'value').length;
}

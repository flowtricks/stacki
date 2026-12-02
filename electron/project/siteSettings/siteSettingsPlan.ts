// A change to the site's settings, planned as the new astro.config text before anything is written. Each
// setting is set or taken out through the shared config engine (configPaths.ts), which refuses code; then the
// whole result is read back: every changed setting must hold exactly what was asked, every other setting the
// screen knows must read as it did, and a language setup must still name its default among its languages.
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import { SITE_FIELD_IDS, SITE_FIELDS, type SiteChange, type SiteError, type SiteFieldView } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { readConfigTree, type Literal } from '../astroConfig/configAst';
import { setAt } from '../astroConfig/configPaths';
import { fieldViews } from './siteSettingsState';

function literalOf(value: SiteChange['value']): Literal | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    // A prefetch object: only the options it names are written.
    const entries = Object.entries(value).filter((entry): entry is [string, Literal] => entry[1] !== undefined);
    return Object.fromEntries(entries);
  }
  return value;
}

function viewKey(view: SiteFieldView | undefined): string {
  return view === undefined ? '' : JSON.stringify(view);
}

// A language setup Astro accepts: either no `i18n` at all, or a default that is one of the listed languages.
function languagesHold(views: readonly SiteFieldView[]): boolean {
  const find = (field: 'i18nDefaultLocale' | 'i18nLocales'): SiteFieldView | undefined => views.find((view) => view.field === field);
  const fallback = find('i18nDefaultLocale');
  const locales = find('i18nLocales');
  if (fallback?.state === 'unset' && locales?.state === 'unset') {
    return true;
  }
  if (fallback?.state !== 'value' || locales?.state !== 'value') {
    // One half is code or written another way: Astro decides; this screen did not make it so.
    return fallback?.state !== 'unset' && locales?.state !== 'unset';
  }
  return Array.isArray(locales.value) && locales.value.includes(fallback.value);
}

/** The config text after the changes; an error when any of them cannot be written exactly. */
export function plannedConfig(text: string, changes: readonly SiteChange[]): Result<string, SiteError> {
  assert(changes.length > 0, 'A plan changes something');
  const before = readConfigTree(text);
  if (before === undefined) {
    return err({ code: 'unreadable' });
  }
  let current = text;
  const changed = new Set(changes.map((change) => change.field));
  // Taking out both halves of a language setup takes out `i18n` itself: Astro refuses an `i18n` without them,
  // so its routing and fallbacks go with it.
  const languagesOff =
    changes.some((change) => change.field === 'i18nDefaultLocale' && change.value === undefined) &&
    changes.some((change) => change.field === 'i18nLocales' && change.value === undefined);
  if (languagesOff) {
    const removed = setAt(current, ['i18n'], undefined);
    if (removed.kind === 'refused') {
      return err({ code: removed.reason === 'code' ? 'set-in-code' : 'unusual-config' });
    }
    current = removed.text;
    changed.add('i18nPrefixDefault');
  }
  for (const change of changes) {
    const written = setAt(current, SITE_FIELDS[change.field].path, literalOf(change.value));
    if (written.kind === 'refused') {
      return err({ code: written.reason === 'code' ? 'set-in-code' : 'unusual-config' });
    }
    current = written.text;
  }
  const after = fieldViews(readConfigTree(current));
  const previous = fieldViews(before);
  for (const field of SITE_FIELD_IDS) {
    const old = previous.find((view) => view.field === field);
    const next = after.find((view) => view.field === field);
    if (changed.has(field)) {
      const asked = changes.find((change) => change.field === field)?.value;
      // A field taken out with the whole language setup was not asked about by name.
      const holds = asked === undefined ? next?.state === 'unset' : next?.state === 'value' && JSON.stringify(next.value) === JSON.stringify(asked);
      if (!holds) {
        return err({ code: 'unusual-config' });
      }
    } else if (viewKey(old) !== viewKey(next)) {
      return err({ code: 'unusual-config' });
    }
  }
  if (!languagesHold(after)) {
    return err({ code: 'invalid' });
  }
  return ok(current);
}

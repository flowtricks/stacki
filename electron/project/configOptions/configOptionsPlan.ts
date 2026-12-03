// A change to config options, planned as the new astro.config text before anything is written. Options Site
// settings also shows go through that screen's own planner (siteSettingsPlan.ts: its language rules, its read-back),
// so the two screens can never disagree about them; every other option is set or taken out through the shared
// config engine (configPaths.ts), which refuses code and adds missing parents (`vite.build`) minimally. Then the
// whole result is read back: each changed option must hold exactly what was asked, and every other option of the
// catalog must read as it did.
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import { configOption, parseOptionValue } from '../../../shared/properties/configOptions/configCatalog';
import type { ConfigChange, ConfigError, OptionView } from '../../../shared/properties/configOptions/configOptionsContract';
import type { SiteChange, SiteValue } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { parseFieldValue } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { readConfigTree } from '../astroConfig/configAst';
import { setAt } from '../astroConfig/configPaths';
import { plannedConfig } from '../siteSettings/siteSettingsPlan';
import { optionViews } from './configOptionsState';

/** The changes among `changes` that are site settings, in their own words (for their planner and their impact). */
export function siteChangesOf(changes: readonly ConfigChange[]): readonly SiteChange[] {
  return changes.flatMap((change) => {
    const mapped = siteChangeOf(change);
    return mapped === undefined ? [] : [mapped];
  });
}

function siteChangeOf(change: ConfigChange): SiteChange | undefined {
  const field = configOption(change.id)?.siteField;
  if (field === undefined) {
    return undefined;
  }
  // The request parser checked the value with the field's own rules; checked again here, where it is written.
  const value: SiteValue | undefined = change.value === undefined ? undefined : parseFieldValue(field, change.value);
  return { field, value };
}

function viewKey(view: OptionView | undefined): string {
  return view === undefined ? 'unset' : JSON.stringify(view);
}

function holds(view: OptionView | undefined, change: ConfigChange): boolean {
  if (change.value === undefined) {
    return view === undefined;
  }
  return view?.state === 'value' && JSON.stringify(view.value) === JSON.stringify(change.value);
}

// Taking out both halves of a language setup takes out `i18n` itself (Site settings' rule), so the rest of `i18n`
// may change with it.
function languagesOff(changes: readonly ConfigChange[]): boolean {
  const removed = (id: string): boolean => changes.some((change) => change.id === id && change.value === undefined);
  return removed('i18n.locales') && removed('i18n.defaultLocale');
}

/** The config text after the changes; an error when any of them cannot be written exactly. */
export function plannedOptions(text: string, changes: readonly ConfigChange[]): Result<string, ConfigError> {
  assert(changes.length > 0, 'A plan changes something');
  const before = readConfigTree(text);
  if (before === undefined) {
    return err({ code: 'unreadable' });
  }
  const site = siteChangesOf(changes);
  let current = text;
  if (site.length > 0) {
    const planned = plannedConfig(current, site);
    if (!planned.ok) {
      return planned;
    }
    current = planned.value;
  }
  for (const change of changes) {
    const option = configOption(change.id);
    assert(option !== undefined, 'A planned change names a catalog option');
    if (option.siteField !== undefined) {
      continue;
    }
    if (change.value !== undefined) {
      parseOptionValue(option, change.value);
    }
    const written = setAt(current, option.path, change.value);
    if (written.kind === 'refused') {
      return err({ code: written.reason === 'code' ? 'set-in-code' : 'unusual-config' });
    }
    current = written.text;
  }
  return checked(optionViews(before), optionViews(readConfigTree(current)), changes, current);
}

function checked(previous: readonly OptionView[], after: readonly OptionView[], changes: readonly ConfigChange[], text: string): Result<string, ConfigError> {
  const ids = new Set([...previous, ...after].map((view) => view.id));
  const wholeLanguages = languagesOff(changes);
  for (const id of ids) {
    const asked = changes.find((change) => change.id === id);
    const next = after.find((view) => view.id === id);
    if (asked !== undefined) {
      if (!holds(next, asked)) {
        return err({ code: 'unusual-config' });
      }
    } else if (!(wholeLanguages && id.startsWith('i18n.')) && viewKey(previous.find((view) => view.id === id)) !== viewKey(next)) {
      return err({ code: 'unusual-config' });
    }
  }
  for (const change of changes) {
    if (!ids.has(change.id) && change.value !== undefined) {
      return err({ code: 'unusual-config' });
    }
  }
  return ok(text);
}

// The one line each Config section shows on the index, and each cluster row in a section's dialog: what the config
// sets there, in words ("Remote images from 2 sites · Image layout: Constrained"), else "Default". A phrase per option
// the config decides, in the section's own order (what it leads with first), at most SUMMARY_PHRASES_MAX of them and
// "+N more" for the rest, so a summary stays one line. Code is never shown here: an option set in code reads
// "<label> set in code". Pure: the screen only draws what this returns.
import { assert } from '../../../shared/core/assert';
import type { ConfigOption } from '../../../shared/properties/configOptions/configCatalog';
import type { OptionView } from '../../../shared/properties/configOptions/configOptionsContract';
import type { ConfigSection } from '../../../shared/properties/configOptions/configSections';
import type { ConfigLiteral } from '../../../shared/properties/configOptions/optionTypes';
import type { Translator } from '../../lib/i18n/localeContext';
import { isChanged, type ConfigRowModel } from './configModel';
import { choiceText, literalText, optionLabel } from './configText';

/** Phrases a summary names before "+N more": two keep it to one line in the Settings panel's width. */
export const SUMMARY_PHRASES_MAX = 2;
/** The longest value a phrase quotes; a longer one is cut with "…". */
export const SUMMARY_VALUE_CHARS_MAX = 32;

function cut(text: string): string {
  return text.length > SUMMARY_VALUE_CHARS_MAX ? `${text.slice(0, SUMMARY_VALUE_CHARS_MAX - 1)}…` : text;
}

// A written value in words: a choice by its label, a list by its first item and how many follow.
function valueWords(translate: Translator, option: ConfigOption, value: ConfigLiteral): string {
  if (typeof value === 'string' || typeof value === 'boolean') {
    if (option.type.kind === 'choice') {
      return cut(choiceText(translate, option, { choice: value }));
    }
    return cut(String(value));
  }
  if (typeof value === 'number') {
    return String(value);
  }
  if (Array.isArray(value)) {
    const items: readonly ConfigLiteral[] = value;
    const first = items[0];
    if (first === undefined) {
      return '[]';
    }
    const firstText = cut(typeof first === 'string' ? first : literalText(first));
    return items.length === 1 ? firstText : translate('configSection.summary.listMore', { first: firstText, count: items.length - 1 });
  }
  return cut(literalText(value));
}

/** The phrase for one option the config decides; undefined for one Astro's default decides. */
export function optionPhrase(translate: Translator, option: ConfigOption, view: OptionView): string | undefined {
  if (view.state === 'unset') {
    return undefined;
  }
  const label = optionLabel(translate, option);
  if (view.state === 'code' || view.state === 'unsupported') {
    return translate('configSection.summary.code', { label });
  }
  const value = view.value;
  if (Array.isArray(value)) {
    // The two lists a site owner thinks of by count: the sites images come from, the languages a site speaks.
    if (option.id === 'image.domains') {
      return translate('configSection.summary.imageDomains', { count: value.length });
    }
    if (option.id === 'i18n.locales') {
      return translate('configSection.summary.locales', { count: value.length });
    }
  }
  if (option.type.kind === 'boolean' && typeof value === 'boolean') {
    return translate(value ? 'configSection.summary.on' : 'configSection.summary.off', { label });
  }
  if (option.type.kind === 'map' && typeof value === 'object' && !Array.isArray(value)) {
    return translate('configSection.summary.entries', { label, count: Object.keys(value).length });
  }
  return translate('configSection.summary.value', { label, value: valueWords(translate, option, value) });
}

/** The summary of some rows: the phrases of those the config decides, in order, or "Default" when none. */
export function rowsSummary(translate: Translator, rows: readonly ConfigRowModel[]): string {
  const phrases = rows.flatMap((row) => {
    const phrase = optionPhrase(translate, row.option, row.view);
    return phrase === undefined ? [] : [phrase];
  });
  assert(phrases.length <= rows.length, 'rowsSummary: at most one phrase per row');
  if (phrases.length === 0) {
    return translate('configSection.summary.default');
  }
  const shown = phrases.slice(0, SUMMARY_PHRASES_MAX);
  const rest = phrases.length - shown.length;
  return rest > 0 ? [...shown, translate('configSection.summary.more', { count: rest })].join(' · ') : shown.join(' · ');
}

/** The rows of a section in the order its dialog draws them: what it leads with, then "More options". */
export function sectionRows(rows: ReadonlyMap<string, ConfigRowModel>, section: ConfigSection): readonly ConfigRowModel[] {
  const ordered = [...section.primary, ...section.more].flatMap((cluster) => cluster.options.flatMap((id) => rows.get(id) ?? []));
  assert(ordered.length <= rows.size, 'sectionRows: a section holds at most every option');
  return ordered;
}

export interface SectionSummary {
  readonly text: string;
  /** How many of the section's options the config decides. */
  readonly changed: number;
}

/** What the index shows for a section: its one line and how many of its options the config decides. */
export function sectionSummary(translate: Translator, rows: ReadonlyMap<string, ConfigRowModel>, section: ConfigSection): SectionSummary {
  const ordered = sectionRows(rows, section);
  const changed = ordered.filter((row) => isChanged(row.view)).length;
  assert(changed <= ordered.length, 'sectionSummary: changed options are options of the section');
  return { text: rowsSummary(translate, ordered), changed };
}

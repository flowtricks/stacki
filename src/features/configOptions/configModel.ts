// What the Config screen draws, worked out from what the host read: each option with its view (unset when the
// config leaves it to Astro), grouped in catalog order, narrowed by the search and the "Changed" filter. Search
// finds an option by its label, its key or a synonym, and a match keeps its group's heading, so a result is
// always seen in context. Pure: the screen only draws what this returns.
import { CONFIG_GROUPS, CONFIG_GROUP_WORDS, type ConfigGroupId } from '../../../shared/properties/configOptions/configGroups';
import { CONFIG_OPTIONS, supportedOn, type ConfigOption } from '../../../shared/properties/configOptions/configCatalog';
import type { ConfigOptionsState, OptionView } from '../../../shared/properties/configOptions/configOptionsContract';
import { CONFIG_OPTIONS_LIMITS } from '../../../shared/properties/configOptions/configOptionsLimits';
import type { Translator } from '../../lib/i18n/localeContext';
import { foldForSearch } from '../../ui/Dropdown';
import { optionLabel } from './configText';

export interface ConfigRowModel {
  readonly option: ConfigOption;
  readonly view: OptionView;
  /** False when the option needs a newer Astro than the project has. */
  readonly supported: boolean;
}

export interface ConfigGroupModel {
  readonly group: ConfigGroupId;
  readonly rows: readonly ConfigRowModel[];
}

export interface ConfigFilter {
  readonly query: string;
  readonly changedOnly: boolean;
}

/** Whether the config decides the option (a value, code, or a form the screen does not edit). */
export function isChanged(view: OptionView): boolean {
  return view.state !== 'unset';
}

function matches(translate: Translator, option: ConfigOption, words: readonly string[]): boolean {
  if (words.length === 0) {
    return true;
  }
  const haystack = foldForSearch(
    [optionLabel(translate, option), option.id, translate(CONFIG_GROUP_WORDS[option.group].label), ...(option.curated?.synonyms ?? [])].join(' '),
  );
  return words.every((word) => haystack.includes(word));
}

/** The groups and rows to draw, in catalog order; a group with no row left is left out. */
export function visibleGroups(translate: Translator, state: ConfigOptionsState, filter: ConfigFilter): readonly ConfigGroupModel[] {
  const views = new Map(state.options.map((view) => [view.id, view]));
  const query = foldForSearch(filter.query.slice(0, CONFIG_OPTIONS_LIMITS.searchCharsMax)).trim();
  const words = query === '' ? [] : query.split(/\s+/);
  const rows = CONFIG_OPTIONS.map((option): ConfigRowModel => ({
    option,
    view: views.get(option.id) ?? { id: option.id, state: 'unset' },
    supported: supportedOn(option, state.astroVersion),
  })).filter((row) => (!filter.changedOnly || isChanged(row.view)) && matches(translate, row.option, words));
  return CONFIG_GROUPS.flatMap((group) => {
    const inGroup = rows.filter((row) => row.option.group === group);
    return inGroup.length === 0 ? [] : [{ group, rows: inGroup }];
  });
}

/** The code a group's `{}` view shows: each option it sets, as written in astro.config, in catalog order. */
export function groupCode(rows: readonly ConfigRowModel[]): string | undefined {
  const lines = rows.flatMap((row) => (row.view.state === 'unset' || row.view.code === '' ? [] : [row.view.code]));
  const text = lines.join('\n');
  if (lines.length === 0) {
    return undefined;
  }
  return text.length > CONFIG_OPTIONS_LIMITS.snippetCharsMax * 4 ? `${text.slice(0, CONFIG_OPTIONS_LIMITS.snippetCharsMax * 4 - 1)}…` : text;
}

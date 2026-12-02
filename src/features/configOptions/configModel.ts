// What the Config screen draws, worked out from what the host read: each option with its view (unset when the
// config leaves it to Astro), grouped in catalog order, narrowed by the search and the "Changed" filter. Search is
// the settings lists' one search (src/ui/settingsList/settingsQuery.tsx): it finds an option by its label, its key,
// its group's name or a synonym, and a match keeps its group's heading, so a result is always seen in context.
// Pure: the screen only draws what this returns.
import { assert } from '../../../shared/core/assert';
import { CONFIG_GROUPS, CONFIG_GROUP_WORDS, type ConfigGroupId } from '../../../shared/properties/configOptions/configGroups';
import { CONFIG_OPTIONS, supportedOn, type ConfigOption } from '../../../shared/properties/configOptions/configCatalog';
import type { ConfigOptionsState, OptionView } from '../../../shared/properties/configOptions/configOptionsContract';
import { CONFIG_OPTIONS_LIMITS } from '../../../shared/properties/configOptions/configOptionsLimits';
import type { Translator } from '../../lib/i18n/localeContext';
import { settingsMatch } from '../../ui/settingsList/settingsQuery';
import { optionLabel } from './configText';

export interface ConfigRowModel {
  readonly option: ConfigOption;
  readonly view: OptionView;
  /** False when the option needs a newer Astro than the project has. */
  readonly supported: boolean;
}

export interface ConfigGroupModel {
  readonly group: ConfigGroupId;
  /** The rows the filter leaves, in catalog order. */
  readonly rows: readonly ConfigRowModel[];
  /** How many of the group's options the config decides, whatever the filter leaves. */
  readonly changed: number;
}

export interface ConfigFilter {
  /** The search, already bounded and lower-cased (settingsQueryOf); empty is no search. */
  readonly query: string;
  readonly changedOnly: boolean;
}

export function isFiltering(filter: ConfigFilter): boolean {
  return filter.query.length > 0 || filter.changedOnly;
}

/** Whether the config decides the option (a value, code, or a form the screen does not edit). */
export function isChanged(view: OptionView): boolean {
  return view.state !== 'unset';
}

function matches(translate: Translator, option: ConfigOption, query: string): boolean {
  return settingsMatch(
    [optionLabel(translate, option), option.id, translate(CONFIG_GROUP_WORDS[option.group].label), ...(option.curated?.synonyms ?? [])],
    query,
  );
}

/** Every option with its view, in catalog order. */
export function allRows(state: ConfigOptionsState): readonly ConfigRowModel[] {
  const views = new Map(state.options.map((view) => [view.id, view]));
  const rows = CONFIG_OPTIONS.map((option): ConfigRowModel => ({
    option,
    view: views.get(option.id) ?? { id: option.id, state: 'unset' },
    supported: supportedOn(option, state.astroVersion),
  }));
  assert(rows.length === CONFIG_OPTIONS.length, 'allRows: one row per catalog option');
  return rows;
}

/** The groups and rows to draw, in catalog order; a group with no row left is left out. */
export function visibleGroups(translate: Translator, state: ConfigOptionsState, filter: ConfigFilter): readonly ConfigGroupModel[] {
  const rows = allRows(state);
  const groups = CONFIG_GROUPS.flatMap((group) => {
    const inGroup = rows.filter((row) => row.option.group === group);
    const shown = inGroup.filter((row) => (!filter.changedOnly || isChanged(row.view)) && matches(translate, row.option, filter.query));
    return shown.length === 0 ? [] : [{ group, rows: shown, changed: inGroup.filter((row) => isChanged(row.view)).length }];
  });
  assert(groups.length <= CONFIG_GROUPS.length, 'visibleGroups: at most one entry per group');
  return groups;
}

/** How many options the config decides, for the "Changed" filter's count. */
export function changedTotal(state: ConfigOptionsState): number {
  return allRows(state).filter((row) => isChanged(row.view)).length;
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

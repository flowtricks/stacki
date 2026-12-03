// What the Config screen draws, worked out from what the host read: each option with its view (unset when the
// config leaves it to Astro), in its section's order (configSections.ts), narrowed by the search and the "Changed"
// filter. Search is
// the settings lists' one search (src/ui/settingsList/settingsQuery.tsx): it finds an option by its label, its key,
// its group's name or a synonym, and a result names its section and opens that section's dialog at it.
// Config draws only the options it is home to (shared/properties/settingHomes.ts); an option another panel owns
// (fonts, redirects) is never a row here, but the search still finds it and links to that panel.
// Pure: the screen only draws what this returns.
import { assert } from '../../../shared/core/assert';
import { CONFIG_GROUP_WORDS } from '../../../shared/properties/configOptions/configGroups';
import { CONFIG_SCREEN_OPTIONS, CONFIG_SECTIONS } from '../../../shared/properties/configOptions/configSections';
import { CONFIG_OPTIONS, supportedOn, type ConfigOption } from '../../../shared/properties/configOptions/configCatalog';
import type { ConfigOptionsState, OptionView } from '../../../shared/properties/configOptions/configOptionsContract';
import { CONFIG_OPTIONS_LIMITS } from '../../../shared/properties/configOptions/configOptionsLimits';
import { homeOfAstroOption, isConfigHomed, type SettingPanel } from '../../../shared/properties/settingHomes';
import type { ConfigOtherView } from '../../lib/configOptionsHost';
import type { Translator } from '../../lib/i18n/localeContext';
import { settingsMatch } from '../../ui/settingsList/settingsQuery';
import { optionLabel } from './configText';

export interface ConfigRowModel {
  readonly option: ConfigOption;
  readonly view: OptionView;
  /** False when the option needs a newer Astro than the project has. */
  readonly supported: boolean;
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

/** The catalog options Config draws: every one it is home to, in catalog order. */
const SCREEN_OPTIONS: readonly ConfigOption[] = CONFIG_OPTIONS.filter((option) => isConfigHomed(option.id));

/** The options another panel owns, which the search links to instead of drawing. */
const ELSEWHERE_OPTIONS: readonly ConfigOption[] = CONFIG_OPTIONS.filter((option) => !isConfigHomed(option.id));

/**
 * The view of a row of its own (hosting mode, adapter, add-ons) in plain words: what the config reader found about it
 * (`state.output`, `state.adapter`, `state.integrations`), so the section's summary says "Build on each visit (SSR)"
 * or the adapter's package, not "set in code", for a value the row itself shows and changes.
 */
function ownView(option: ConfigOption, state: ConfigOptionsState, read: OptionView): OptionView {
  assert(option.readOnly === 'ownRow', 'ownView: only for a row of its own');
  const code = read.state === 'unset' ? '' : read.code;
  switch (option.id) {
    case 'output':
      return state.output.kind === 'value' ? { id: option.id, state: 'value', value: state.output.value, code } : read;
    case 'adapter':
      return state.adapter.kind === 'value' ? { id: option.id, state: 'value', value: state.adapter.value, code } : read;
    case 'integrations':
      return state.integrations.length > 0 && !state.integrationsByCode
        ? { id: option.id, state: 'value', value: state.integrations.map((each) => each.name), code }
        : read;
    default:
      throw new Error(`Assertion failed: ownView: ${option.id} has no row of its own`);
  }
}

/** Every option Config draws with its view, in catalog order. */
export function allRows(state: ConfigOptionsState): readonly ConfigRowModel[] {
  const views = new Map(state.options.map((view) => [view.id, view]));
  const rows = SCREEN_OPTIONS.map((option): ConfigRowModel => {
    const read: OptionView = views.get(option.id) ?? { id: option.id, state: 'unset' };
    return {
      option,
      view: option.readOnly === 'ownRow' ? ownView(option, state, read) : read,
      supported: supportedOn(option, state.astroVersion),
    };
  });
  assert(rows.length === CONFIG_SCREEN_OPTIONS.length, 'allRows: one row per option the sections draw');

  assert(
    rows.every((row) => isConfigHomed(row.option.id)),
    'allRows: no row for an option another panel owns',
  );
  return rows;
}

/** Every option with its view, by id, for the sections to look their options up. */
export function allRowsById(state: ConfigOptionsState): ReadonlyMap<string, ConfigRowModel> {
  const rows = new Map(allRows(state).map((row) => [row.option.id, row]));
  assert(rows.size === SCREEN_OPTIONS.length, 'allRowsById: one entry per option Config draws');
  return rows;
}

/** A search result for an option another panel owns: its name and the Settings view that edits it. */
export interface ConfigElsewhereResult {
  readonly option: ConfigOption;
  readonly home: ConfigOtherView;
}

/** The Settings view of a panel that owns astro.config options. */
export function viewOfHome(panel: SettingPanel): ConfigOtherView {
  switch (panel) {
    case 'fonts':
    case 'redirects':
    case 'packages':
    case 'sitemap':
      return panel;
    case 'config':
    case 'robots':
    case 'secrets':
    case 'mcp':
    case 'instructions':
    case 'agents':
    case 'publishing':
    case 'pageSettings':
    case 'appSettings':
      throw new Error(`Assertion failed: ${panel} owns no astro.config option Config links to`);
    default: {
      const exhaustive: never = panel;
      return exhaustive;
    }
  }
}

/** What "Find a setting" finds among the options other panels own; "Changed" lists only Config's own. */
export function findElsewhere(translate: Translator, filter: ConfigFilter): readonly ConfigElsewhereResult[] {
  if (filter.query.length === 0 || filter.changedOnly) {
    return [];
  }
  const found = ELSEWHERE_OPTIONS.filter((option) => matches(translate, option, filter.query)).map((option) => ({
    option,
    home: viewOfHome(homeOfAstroOption(option.id)),
  }));
  assert(found.length <= ELSEWHERE_OPTIONS.length, 'findElsewhere: at most every option owned elsewhere');
  return found;
}

/**
 * What "Find a setting" and "Changed" leave: every matching option in the order the index and the dialogs show them
 * (section by section, what a dialog leads with first), so a result is never out of its section's context.
 */
export function findResults(translate: Translator, state: ConfigOptionsState, filter: ConfigFilter): readonly ConfigRowModel[] {
  const rows = allRowsById(state);
  const ordered = CONFIG_SECTIONS.flatMap((section) =>
    [...section.primary, ...section.more].flatMap((cluster) => cluster.options.flatMap((id) => rows.get(id) ?? [])),
  );
  assert(ordered.length === rows.size, 'findResults: every option sits in one section');
  const found = ordered.filter((row) => (!filter.changedOnly || isChanged(row.view)) && matches(translate, row.option, filter.query));
  assert(found.length <= ordered.length, 'findResults: at most every option');
  return found;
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

// Advanced settings in a few plain-words groups instead of ten flat rows: what shows before the font arrives
// (Fallbacks), how it loads (Loading), what is downloaded (Languages and files), the variable axes, the OpenType
// features and the width. Each group is closed by default and says in one quiet line what its settings are now,
// marks itself changed when any setting is written, and has one reset that takes every written setting of the
// group out in one Review changes and one undo step. Pure, so the card and its tests share one rule.
import { assert } from '../../../../shared/core/assert';
import { parseTagSettings, type AdvancedEdit, type AdvancedKey, type FontAdvancedView } from '../../../../shared/properties/fonts/fontAdvanced';
import type { Translator } from '../../../lib/i18n/localeContext';
import type { CardContext, Family } from '../card/cardContext';
import type { FontAction } from '../fontActions';
import { advancedRows, ROW_KEYS } from './advancedModel';

export const GROUP_IDS = ['fallbacks', 'loading', 'files', 'axes', 'features', 'width'] as const;
export type GroupId = (typeof GROUP_IDS)[number];

/**
 * Settings that belong together, set apart by a little more space and named by nothing but their own field labels
 * (the owner's review: the group headings repeated what the labels said).
 */
export interface GroupDefinition {
  readonly id: GroupId;
  readonly keys: readonly AdvancedKey[];
}

export const GROUPS: readonly GroupDefinition[] = [
  { id: 'fallbacks', keys: ['fallbacks'] },
  { id: 'loading', keys: ['display', 'optimizedFallbacks'] },
  { id: 'files', keys: ['subsets', 'formats', 'unicodeRange'] },
  { id: 'axes', keys: ['variableAxis'] },
  { id: 'features', keys: ['featureSettings', 'variationSettings'] },
  { id: 'width', keys: ['stretch'] },
];

/**
 * The owner's rule for every disclosure in a font card: one exists only when it hides at least this many fields, or
 * fields that are both rare and risky. Why: a disclosure over one to three fields costs a click to find what could
 * simply be shown, and hides less than it adds. Smaller groups are shown in place.
 */
export const DISCLOSURE_FIELDS_MIN = 4;

/** Whether a set of fields goes behind a disclosure (the rule above). */
export function needsDisclosure(fields: { readonly fieldCount: number; readonly rareAndRisky: boolean }): boolean {
  const { fieldCount } = fields;
  assert(Number.isSafeInteger(fieldCount), 'needsDisclosure: a count of fields');
  assert(fieldCount >= 0, 'needsDisclosure: a count of fields');
  if (fields.rareAndRisky) {
    return fieldCount > 0;
  }
  return fieldCount >= DISCLOSURE_FIELDS_MIN;
}

export interface ShownGroup extends GroupDefinition {
  /** The group's keys this font's provider takes, in the group's order. */
  readonly shown: readonly AdvancedKey[];
}

/** The groups a font shows: each with the keys its provider takes, and none left empty. */
export function groupsFor(family: Family): readonly ShownGroup[] {
  const allowed = advancedRows(family);
  const groups = GROUPS.map((group) => ({ ...group, shown: group.keys.filter((key) => allowed.includes(key)) })).filter((group) => group.shown.length > 0);
  assert(
    groups.every((group) => group.shown.length <= group.keys.length),
    'A group shows only its own keys',
  );
  return groups;
}

export type GroupStatus = 'default' | 'changed' | 'code';

/** Changed when any shown setting is written; code when one is written as code (and nothing else wins over that). */
export function groupStatus(group: ShownGroup, advanced: FontAdvancedView): GroupStatus {
  const kinds = group.shown.map((key) => advanced[key].kind);
  if (kinds.includes('code')) {
    return 'code';
  }
  return kinds.includes('value') ? 'changed' : 'default';
}

/** The edits a group's reset makes: every shown setting written as data taken out; code is never touched. */
export function groupResetEdits(group: ShownGroup, advanced: FontAdvancedView): readonly AdvancedEdit[] {
  const edits = group.shown.filter((key) => advanced[key].kind === 'value').map((key): AdvancedEdit => ({ key, value: undefined }));
  assert(edits.length <= group.shown.length, 'A reset touches only the group’s settings');
  return edits;
}

/** What a reset names: the field's own label, or the labels of the group's fields together. */
export function groupName(translate: Translator, group: Pick<ShownGroup, 'shown'>): string {
  const names = group.shown.map((key) => translate(ROW_KEYS[key].label));
  assert(names.length > 0, 'A group names at least one field');
  return names.join(', ');
}

/** One field as a group of its own, for its own changed mark and undo on its label line. */
export function fieldGroup(group: ShownGroup, key: AdvancedKey): ShownGroup {
  assert(group.shown.includes(key), 'A field belongs to the group it is taken from');
  return { ...group, shown: [key] };
}

/** The Review changes window a group's reset opens, as one change: one review, one undo step. */
export function groupResetAction(translate: Translator, context: Pick<CardContext, 'state'>, family: Family, group: ShownGroup): FontAction | undefined {
  const [first, ...also] = groupResetEdits(group, family.advanced);
  if (first === undefined) {
    return undefined;
  }
  return {
    kind: 'review',
    title: translate('fonts.change.advancedGroupResetTitle', { group: groupName(translate, group), family: family.name }),
    deleteSwitch: false,
    state: context.state,
    changeOf: (current) =>
      also.length === 0
        ? { kind: 'advanced', revision: current.revision, cssVariable: family.cssVariable, edit: first }
        : { kind: 'advanced', revision: current.revision, cssVariable: family.cssVariable, edit: first, also },
  };
}

const SEPARATOR = ' · ';
const NUMBER = (value: number): string => String(value);

/** One setting in a few words: its value as written, Astro's default when it is not, or "Set in code". */
function settingWords(translate: Translator, key: AdvancedKey, advanced: FontAdvancedView): string {
  const setting = advanced[key];
  if (setting.kind === 'code') {
    return translate('fonts.advanced.setInCode');
  }
  switch (key) {
    case 'fallbacks':
      return listWords(translate, advanced.fallbacks.kind === 'value' ? advanced.fallbacks.value : undefined, 'sans-serif');
    case 'display':
      return advanced.display.kind === 'value' ? advanced.display.value : translate('fonts.advanced.defaultValue', { value: 'swap' });
    case 'optimizedFallbacks':
      return translate(
        advanced.optimizedFallbacks.kind === 'value' && !advanced.optimizedFallbacks.value
          ? 'fonts.advanced.summary.notOptimized'
          : 'fonts.advanced.summary.optimized',
      );
    case 'subsets':
      return listWords(translate, advanced.subsets.kind === 'value' ? advanced.subsets.value : undefined, 'latin');
    case 'formats':
      return listWords(translate, advanced.formats.kind === 'value' ? advanced.formats.value : undefined, 'woff2');
    case 'unicodeRange':
      return advanced.unicodeRange.kind === 'value' ? translate('fonts.advanced.summary.ranges', { count: advanced.unicodeRange.value.length }) : '';
    case 'variableAxis':
      return advanced.variableAxis.kind === 'value'
        ? advanced.variableAxis.value
            .map((range) => (range.min === range.max ? `${range.tag} ${NUMBER(range.min)}` : `${range.tag} ${NUMBER(range.min)}–${NUMBER(range.max)}`))
            .join(', ')
        : translate('fonts.advanced.summary.none');
    case 'featureSettings':
    case 'variationSettings': {
      const written = advanced[key];
      const rows = written.kind === 'value' ? (parseTagSettings(written.value) ?? []) : [];
      if (rows.length === 0) {
        return '';
      }
      return translate(key === 'featureSettings' ? 'fonts.advanced.summary.features' : 'fonts.advanced.summary.variations', { count: rows.length });
    }
    case 'stretch':
      return advanced.stretch.kind === 'value' ? advanced.stretch.value : translate('fonts.advanced.defaultValue', { value: 'normal' });
    default: {
      const exhaustive: never = key;
      return exhaustive;
    }
  }
}

function listWords(translate: Translator, values: readonly string[] | undefined, astroDefault: string): string {
  if (values === undefined) {
    return translate('fonts.advanced.defaultValue', { value: astroDefault });
  }
  return values.length === 0 ? translate('fonts.advanced.summary.none') : values.join(', ');
}

/** The one quiet line a closed group shows: its settings' words, the empty ones left out. */
export function groupSummary(translate: Translator, group: ShownGroup, advanced: FontAdvancedView): string {
  const words = group.shown.map((key) => settingWords(translate, key, advanced)).filter((each) => each.length > 0);
  const line = words.length === 0 ? translate('fonts.advanced.summary.none') : words.join(SEPARATOR);
  assert(line.length > 0, 'A summary always says something');
  return line;
}

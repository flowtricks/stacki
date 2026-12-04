// Variant rules: which props a component allows, requires or forbids for each
// option of the prop that switches them (its controller, `variant` in
// `type Kind = { variant?: "main"; label?: never } | { variant: "play"; label?: string }`).
//
// Main reads them from the component's `Props` union (electron/properties/variantRuleModel.ts)
// and writes each edit as a minimal text change to that union
// (electron/properties/variantRuleEdits.ts); the Properties panel draws and edits them
// without the designer writing TypeScript. This file is the contract between the
// two: the read-only model the panel draws, the edits it may ask for, and the
// boundary parsers for both. docs/props-variant-rules.md describes the model.
import { assert } from '../core/assert';
import { boolean, count, list, object, text } from '../core/boundary';
import { PLATFORM_LIMITS } from '../core/limits';
import { toRecord } from '../core/record';

/**
 * A component's options, groups, props and their text are user content (AGENTS.md rule 11): a component may offer
 * any number of options of any length, combine any number of unions, and rule any number of props. So each of those
 * bounds is the platform's own ceiling (PLATFORM_LIMITS), never a size chosen for the panel. Only `editDepthMax` is
 * structural: it counts how often one edit re-applies itself, which the code fixes, not the component.
 */
export const VARIANT_LIMITS = {
  /** Options one controller may have. */
  optionsMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Discriminated unions one component's props may combine, and the props that could key a new one. */
  groupsMax: PLATFORM_LIMITS.arrayLengthMax,
  /** An option's characters, written as a string literal. */
  valueCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** Props one group may rule: the props a component may have. */
  propsMax: PLATFORM_LIMITS.arrayLengthMax,
  /** A prop's name, and a type or default as code (PROPERTY_LIMITS.nameCharsMax, textCharsMax). */
  nameCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  codeCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** Times one edit applies itself again: a shape rewritten first (an interface to a type, a shared member split), then a switch's own steps. */
  editDepthMax: 4,
} as const satisfies Record<string, number>;

/** What an option says about a prop: it may be passed, must be passed, or may not be passed. */
export const VARIANT_RULE_STATES = ['optional', 'required', 'forbidden'] as const;
export type VariantRuleState = (typeof VARIANT_RULE_STATES)[number];

/**
 * Why a group is drawn but not edited, one word each in the panel. `shape`: a
 * member is not one object type beside attribute types; `nested`: a member holds
 * another union; `shared`: the type is exported, so other files read it;
 * `runtime`: the runtime type or destructure cannot be kept in step.
 */
export const VARIANT_GROUP_REASONS = ['shape', 'nested', 'shared', 'runtime'] as const;
export type VariantGroupReason = (typeof VARIANT_GROUP_REASONS)[number];

/**
 * One prop under one option. `listed` is false when the option's own member
 * does not name the prop: it then has it as the type `Props` intersects the
 * union with declares it (`Base & (A | B)`), or, declared nowhere else, not
 * at all (forbidden, as `never` would say). Absence alone never forbids.
 */
export interface VariantRule {
  readonly prop: string;
  readonly state: VariantRuleState;
  readonly listed: boolean;
  /** The prop's type as written in this option, or '' when the option forbids it. */
  readonly type: string;
  /** The prop's tooltip in this option (its declaration's doc comment), or '' when it has none. */
  readonly description: string;
}

/** One option of the controller. `fallback`: the option that applies when the controller is not passed (`variant?: "main"`). */
export interface VariantOption {
  readonly value: string;
  readonly fallback: boolean;
  /** One rule per prop of the group, in the group's prop order. */
  readonly rules: readonly VariantRule[];
}

/**
 * `candidate`: no group exists yet; the controller is a shared prop of
 * string options, and attaching a prop to it creates the group (rules empty).
 */
export type VariantGroupEditing =
  { readonly kind: 'editable' } | { readonly kind: 'readonly'; readonly reason: VariantGroupReason } | { readonly kind: 'candidate' };

export interface VariantGroup {
  /** The prop whose value picks the option. */
  readonly controller: string;
  /** Every prop an option names, the controller excluded, in first-written order. */
  readonly props: readonly string[];
  /** Props every option shares that this group could rule (`attachProp`): the panel offers them "Only for". */
  readonly attachable: readonly string[];
  readonly options: readonly VariantOption[];
  /** What the controller's options are: string literals, or `true` / `false`. */
  readonly optionKind: VariantOptionKind;
  readonly editing: VariantGroupEditing;
}

export const VARIANT_OPTION_KINDS = ['string', 'boolean'] as const;
export type VariantOptionKind = (typeof VARIANT_OPTION_KINDS)[number];

/**
 * The edits the panel can ask for. Each names its group by controller, and is
 * applied by main against the current source as one undoable batch.
 */
export type VariantRuleEdit =
  | { readonly kind: 'setRule'; readonly controller: string; readonly option: string; readonly prop: string; readonly state: VariantRuleState }
  | { readonly kind: 'addOption'; readonly controller: string; readonly value: string }
  | { readonly kind: 'renameOption'; readonly controller: string; readonly from: string; readonly to: string }
  | { readonly kind: 'removeOption'; readonly controller: string; readonly value: string }
  | { readonly kind: 'moveOption'; readonly controller: string; readonly value: string; readonly index: number }
  | { readonly kind: 'setFallback'; readonly controller: string; readonly value: string }
  | { readonly kind: 'addProp'; readonly controller: string; readonly prop: string; readonly type: string }
  | { readonly kind: 'removeProp'; readonly controller: string; readonly prop: string }
  | { readonly kind: 'attachProp'; readonly controller: string; readonly prop: string; readonly options: readonly string[] }
  | { readonly kind: 'detachProp'; readonly controller: string; readonly prop: string }
  | { readonly kind: 'switchController'; readonly controller: string; readonly to: string; readonly prop: string }
  /** The prop's type in `options` (each must allow it): the member declarations' type text. */
  | { readonly kind: 'setRuleType'; readonly controller: string; readonly prop: string; readonly options: readonly string[]; readonly type: string }
  /** The prop's tooltip in `options` (each must allow it): the member declarations' doc comments; '' removes them. */
  | {
      readonly kind: 'setRuleDescription';
      readonly controller: string;
      readonly prop: string;
      readonly options: readonly string[];
      readonly description: string;
    }
  /**
   * A prop's whole Visibility, as one write: for each controller that rules
   * it, the state of each option; a controller not listed no longer rules it.
   * `controller` is unused (the edit names its controllers in `rules`) and
   * kept '' so every edit has the field.
   */
  | { readonly kind: 'setVisibility'; readonly prop: string; readonly rules: readonly VisibilityRule[] }
  /** Each option's own tooltip for the prop, as one write: the Tooltip set by conditions on the controller. */
  | {
      readonly kind: 'setRuleDescriptions';
      readonly controller: string;
      readonly prop: string;
      readonly entries: readonly VariantDescriptionEntry[];
    }
  /**
   * A default set per option, written into the lookup table the component
   * already reads it from (`label ?? named[variant]`): `controller` names the
   * prop whose local keys the table, `entries` the whole table as it should be.
   * An entry whose code is unchanged keeps its bytes.
   */
  | { readonly kind: 'setDefaultTable'; readonly controller: string; readonly prop: string; readonly entries: readonly VariantDefaultEntry[] };

/** One controller's part of a Visibility: each of its options' state for the prop. */
export interface VisibilityRule {
  readonly controller: string;
  readonly states: readonly { readonly option: string; readonly state: VariantRuleState }[];
}

/** One option's tooltip for a prop: '' for none. */
export interface VariantDescriptionEntry {
  readonly option: string;
  readonly description: string;
}

/** One row of a default table: the option it is keyed by, and its value as code (`"Close"`, `pressed ? "Pause" : "Play"`). */
export interface VariantDefaultEntry {
  readonly option: string;
  readonly code: string;
}

/**
 * A default the component computes from another prop instead of declaring in
 * its destructure (main reads it, electron/properties/variantDefaults.ts):
 *
 * - `table`: `label ?? named[variant]` with `const named = { play: …, close: … }`
 *   in the frontmatter. `key` is the local the table is indexed by, read from
 *   the prop `controller`. The panel shows and edits it as conditions on that
 *   prop (src/features/componentProperties/conditionalDefault.ts).
 * - `computed`: any other `label ?? <code>`, shown read-only as its code.
 */
export type VariantDefault =
  | {
      readonly kind: 'table';
      readonly prop: string;
      readonly controller: string;
      readonly key: string;
      readonly table: string;
      readonly entries: readonly VariantDefaultEntry[];
    }
  | { readonly kind: 'computed'; readonly prop: string; readonly code: string };

/** The default `prop` is computed with, if the component computes one. */
export function variantDefaultOf(defaults: readonly VariantDefault[] | undefined, prop: string): VariantDefault | undefined {
  if (defaults === undefined) {
    return undefined;
  }
  assert(defaults.length <= VARIANT_LIMITS.propsMax, 'variantDefaultOf: defaults are bounded');
  return defaults.find((item) => item.prop === prop && item.kind === 'table') ?? defaults.find((item) => item.prop === prop);
}

/** The group that controls or rules `name`, if any (a candidate does neither yet). */
export function variantGroupOf(groups: readonly VariantGroup[] | undefined, name: string): VariantGroup | undefined {
  if (groups === undefined) {
    return undefined;
  }
  assert(groups.length <= VARIANT_LIMITS.groupsMax, 'variantGroupOf: groups are bounded');
  const real = groups.filter((group) => group.editing.kind !== 'candidate');
  return real.find((group) => group.controller === name) ?? real.find((group) => group.props.includes(name));
}

/** Every group that controls or rules `name`. */
export function variantGroupsOf(groups: readonly VariantGroup[] | undefined, name: string): readonly VariantGroup[] {
  if (groups === undefined) {
    return [];
  }
  assert(groups.length <= VARIANT_LIMITS.groupsMax, 'variantGroupsOf: groups are bounded');
  return groups.filter((group) => group.editing.kind !== 'candidate').filter((group) => group.controller === name || group.props.includes(name));
}

/**
 * An option as a designer may type it: written into a string literal as is, so
 * no quote, backslash or control character; trimmed, and within the limit.
 * Undefined when it cannot be one.
 */
export function variantOptionValue(input: string): string | undefined {
  const value = input.trim();
  if (value.length === 0) {
    return undefined;
  }
  if (value.length > VARIANT_LIMITS.valueCharsMax) {
    return undefined;
  }
  if (/["'`\\\u0000-\u001f\u007f]/.test(value)) {
    return undefined;
  }
  return value;
}

/** Parses the groups main sends with a component's properties. */
export function parseVariantGroups(input: unknown): readonly VariantGroup[] {
  const groups = list(parseVariantGroup)(input);
  if (groups.length > VARIANT_LIMITS.groupsMax) {
    throw new Error('Too many variant groups');
  }
  return groups;
}

function parseVariantGroup(input: unknown): VariantGroup {
  const value = object({
    controller: propertyName,
    props: (item) => boundedList(item, VARIANT_LIMITS.propsMax, propertyName),
    attachable: (item) => boundedList(item, VARIANT_LIMITS.propsMax, propertyName),
    options: (item) => boundedList(item, VARIANT_LIMITS.optionsMax, parseVariantOption),
    optionKind: parseVariantOptionKind,
    editing: parseVariantGroupEditing,
  })(input);
  if (new Set(value.props).size !== value.props.length) {
    throw new Error('Variant group props repeat');
  }
  if (value.props.includes(value.controller)) {
    throw new Error('A controller does not rule itself');
  }
  if (value.attachable.some((name) => name === value.controller || value.props.includes(name)) || new Set(value.attachable).size !== value.attachable.length) {
    throw new Error('An attachable prop is one the group does not rule yet');
  }
  if (new Set(value.options.map((option) => option.value)).size !== value.options.length) {
    throw new Error('Variant options repeat');
  }
  for (const option of value.options) {
    if (option.rules.length !== value.props.length) {
      throw new Error('Every variant option has one rule per prop');
    }
    option.rules.forEach((rule, index) => {
      if (rule.prop !== value.props[index]) {
        throw new Error('Variant rules follow the group prop order');
      }
    });
  }
  return value;
}

function parseVariantOption(input: unknown): VariantOption {
  return object({
    value: parseOptionValue,
    fallback: boolean,
    rules: (item) => boundedList(item, VARIANT_LIMITS.propsMax, parseVariantRule),
  })(input);
}

function parseVariantRule(input: unknown): VariantRule {
  const rule = object({ prop: propertyName, state: parseVariantRuleState, listed: boolean, type: propertyText, description: propertyText })(input);
  if (rule.state === 'forbidden') {
    if (rule.type !== '') {
      throw new Error('A forbidden prop has no type');
    }
    if (rule.description !== '') {
      throw new Error('A forbidden prop has no tooltip');
    }
  } else if (rule.type.trim() === '') {
    throw new Error('An allowed prop has a type');
  }
  assert(rule.type.length <= VARIANT_LIMITS.codeCharsMax, 'parseVariantRule: a type is bounded');
  assert(rule.description.length <= VARIANT_LIMITS.codeCharsMax, 'parseVariantRule: a tooltip is bounded');
  return rule;
}

function parseVariantGroupEditing(input: unknown): VariantGroupEditing {
  const value = toRecord(input);
  if (value?.['kind'] === 'editable') {
    return { kind: 'editable' };
  }
  if (value?.['kind'] === 'candidate') {
    return { kind: 'candidate' };
  }
  if (value?.['kind'] === 'readonly') {
    return { kind: 'readonly', reason: parseVariantGroupReason(value['reason']) };
  }
  throw new Error('Invalid variant group editing');
}

/** Parses an edit the renderer asks main to apply. */
export function parseVariantRuleEdit(input: unknown): VariantRuleEdit {
  const value = toRecord(input);
  const kind = value?.['kind'];
  switch (kind) {
    case 'setRule':
      return {
        kind,
        ...object({ controller: propertyName, option: parseOptionValue, prop: propertyName, state: parseVariantRuleState })(input),
      };
    case 'addOption':
    case 'removeOption':
    case 'setFallback':
      return { kind, ...object({ controller: propertyName, value: parseOptionValue })(input) };
    case 'renameOption': {
      const rename = object({ controller: propertyName, from: parseOptionValue, to: parseOptionValue })(input);
      if (rename.from === rename.to) {
        throw new Error('An option rename changes the value');
      }
      return { kind, ...rename };
    }
    case 'moveOption': {
      const move = object({ controller: propertyName, value: parseOptionValue, index: count })(input);
      if (move.index >= VARIANT_LIMITS.optionsMax) {
        throw new Error('Option index is out of bounds');
      }
      return { kind, ...move };
    }
    case 'addProp':
      return { kind, ...object({ controller: propertyName, prop: propertyName, type: parseTypeText })(input) };
    case 'removeProp':
    case 'detachProp':
      return { kind, ...object({ controller: propertyName, prop: propertyName })(input) };
    case 'switchController': {
      const change = object({ controller: propertyName, to: propertyName, prop: propertyName })(input);
      if (change.controller === change.to || change.prop === change.to) {
        throw new Error('A controller switch names another controller, never the prop');
      }
      return { kind, ...change };
    }
    case 'setRuleType': {
      const change = object({ controller: propertyName, prop: propertyName, options: parseOptionList, type: parseTypeText })(input);
      if (change.prop === change.controller) {
        throw new Error('A controller does not rule itself');
      }
      return { kind, ...change };
    }
    case 'setRuleDescription': {
      const change = object({ controller: propertyName, prop: propertyName, options: parseOptionList, description: propertyText })(input);
      if (change.prop === change.controller) {
        throw new Error('A controller does not rule itself');
      }
      return { kind, ...change };
    }
    case 'setVisibility': {
      const change = object({ prop: propertyName, rules: (item) => boundedList(item, VARIANT_LIMITS.groupsMax, parseVisibilityRule) })(input);
      if (new Set(change.rules.map((rule) => rule.controller)).size !== change.rules.length) {
        throw new Error('A controller appears once in a Visibility');
      }
      if (change.rules.some((rule) => rule.controller === change.prop)) {
        throw new Error('A prop does not control its own Visibility');
      }
      return { kind, ...change };
    }
    case 'setRuleDescriptions': {
      const change = object({
        controller: propertyName,
        prop: propertyName,
        entries: (item) => boundedList(item, VARIANT_LIMITS.optionsMax, parseDescriptionEntry),
      })(input);
      if (change.entries.length === 0 || new Set(change.entries.map((entry) => entry.option)).size !== change.entries.length) {
        throw new Error('Tooltips are given once for each of one or more options');
      }
      if (change.prop === change.controller) {
        throw new Error('A controller does not rule itself');
      }
      return { kind, ...change };
    }
    case 'setDefaultTable': {
      const change = object({
        controller: propertyName,
        prop: propertyName,
        entries: (item) => boundedList(item, VARIANT_LIMITS.optionsMax, parseDefaultEntry),
      })(input);
      if (new Set(change.entries.map((entry) => entry.option)).size !== change.entries.length) {
        throw new Error('A default table has one entry per option');
      }
      if (change.prop === change.controller) {
        throw new Error('A default table is keyed by another prop');
      }
      return { kind, ...change };
    }
    case 'attachProp': {
      const attach = object({
        controller: propertyName,
        prop: propertyName,
        options: (item) => boundedList(item, VARIANT_LIMITS.optionsMax, parseOptionValue),
      })(input);
      if (attach.options.length === 0 || new Set(attach.options).size !== attach.options.length) {
        throw new Error('A prop is attached for one or more distinct options');
      }
      return { kind, ...attach };
    }
    default:
      throw new Error('Unknown variant rule edit');
  }
}

/** Parses the defaults main sends with a component's properties. */
export function parseVariantDefaults(input: unknown): readonly VariantDefault[] {
  const defaults = boundedList(input, VARIANT_LIMITS.propsMax, parseVariantDefault);
  if (new Set(defaults.map((item) => `${item.kind}:${item.prop}`)).size !== defaults.length) {
    throw new Error('One default of each kind per prop');
  }
  assert(defaults.length <= VARIANT_LIMITS.propsMax, 'parseVariantDefaults: the defaults are bounded');
  return defaults;
}

function parseVariantDefault(input: unknown): VariantDefault {
  const value = toRecord(input);
  if (value?.['kind'] === 'table') {
    const table = object({
      prop: propertyName,
      controller: propertyName,
      key: propertyName,
      table: propertyName,
      entries: (item) => boundedList(item, VARIANT_LIMITS.optionsMax, parseDefaultEntry),
    })(input);
    if (table.prop === table.controller) {
      throw new Error('A default table is keyed by another prop');
    }
    assert(table.entries.length <= VARIANT_LIMITS.optionsMax, 'parseVariantDefault: a table has one entry per option at most');
    return { kind: 'table', ...table };
  }
  if (value?.['kind'] === 'computed') {
    return { kind: 'computed', ...object({ prop: propertyName, code: parseTypeText })(input) };
  }
  throw new Error('Unknown variant default');
}

function parseVisibilityRule(input: unknown): VisibilityRule {
  const rule = object({
    controller: propertyName,
    states: (item) => boundedList(item, VARIANT_LIMITS.optionsMax, (entry) => object({ option: parseOptionValue, state: parseVariantRuleState })(entry)),
  })(input);
  if (rule.states.length === 0 || new Set(rule.states.map((entry) => entry.option)).size !== rule.states.length) {
    throw new Error('A Visibility rule gives each of one or more options one state');
  }
  assert(rule.states.length <= VARIANT_LIMITS.optionsMax, 'parseVisibilityRule: the states are bounded');
  return rule;
}

function parseDescriptionEntry(input: unknown): VariantDescriptionEntry {
  const entry = object({ option: parseOptionValue, description: propertyText })(input);
  assert(entry.description.length <= VARIANT_LIMITS.codeCharsMax, 'parseDescriptionEntry: a tooltip is bounded');
  return entry;
}

function parseDefaultEntry(input: unknown): VariantDefaultEntry {
  const entry = object({ option: parseOptionValue, code: parseTypeText })(input);
  assert(entry.code.trim() !== '', 'parseDefaultEntry: an entry has code');
  assert(entry.option.length <= VARIANT_LIMITS.valueCharsMax, 'parseDefaultEntry: an option is a short value');
  return entry;
}

function parseOptionList(input: unknown): readonly string[] {
  const options = boundedList(input, VARIANT_LIMITS.optionsMax, parseOptionValue);
  if (options.length === 0) {
    throw new Error('An edit names one or more options');
  }
  if (new Set(options).size !== options.length) {
    throw new Error('Options repeat');
  }
  assert(options.length <= VARIANT_LIMITS.optionsMax, 'parseOptionList: the options are bounded');
  return options;
}

function parseOptionValue(input: unknown): string {
  const raw = text(input);
  const value = variantOptionValue(raw);
  if (value === undefined) {
    throw new Error('Variant option must be a short value without quotes');
  }
  if (value !== raw) {
    throw new Error('Variant option must be trimmed');
  }
  assert(value.length <= VARIANT_LIMITS.valueCharsMax, 'parseOptionValue: an option is a short value');
  return value;
}

// The same bounds as propertyEditing.ts's parsers, which import this file.
function propertyName(input: unknown): string {
  const value = text(input);
  if (value.length > VARIANT_LIMITS.nameCharsMax) {
    throw new Error('Property name exceeds limit');
  }
  if (!/^[A-Za-z_$][\w$]*$/.test(value)) {
    throw new Error('Use a TypeScript identifier for the property name');
  }
  assert(value.length > 0, 'propertyName: a name is never empty');
  return value;
}

function propertyText(input: unknown): string {
  const value = text(input);
  if (value.length > VARIANT_LIMITS.codeCharsMax) {
    throw new Error('Property text exceeds limit');
  }
  return value;
}

function parseTypeText(input: unknown): string {
  const value = propertyText(input);
  if (value.trim() === '') {
    throw new Error('A prop type is written');
  }
  return value;
}

function parseVariantRuleState(input: unknown): VariantRuleState {
  const state = VARIANT_RULE_STATES.find((candidate) => candidate === input);
  if (state === undefined) {
    throw new Error('Unknown variant rule state');
  }
  return state;
}

function parseVariantOptionKind(input: unknown): VariantOptionKind {
  const kind = VARIANT_OPTION_KINDS.find((candidate) => candidate === input);
  if (kind === undefined) {
    throw new Error('Unknown variant option kind');
  }
  return kind;
}

function parseVariantGroupReason(input: unknown): VariantGroupReason {
  const reason = VARIANT_GROUP_REASONS.find((candidate) => candidate === input);
  if (reason === undefined) {
    throw new Error('Unknown variant group reason');
  }
  return reason;
}

function boundedList<T>(input: unknown, max: number, parse: (value: unknown) => T): readonly T[] {
  const values = list(parse)(input);
  if (values.length > max) {
    throw new Error('Variant list exceeds limit');
  }
  return values;
}

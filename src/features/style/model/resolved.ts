// Resolved style model — re-projects the already-matched rules (from
// computeRuleModel) for ONE context (base / a query), ONE state (:hover/…), and
// ONE selected selector (the picked element tokens). It answers, per property:
// is it set by the SELECTED selector (blue) or only through ANOTHER selector
// (orange), which selectors contribute, and which one wins. Pure + synchronous
// so switching selector/context/state just re-derives — no re-scan.

import { compareCascade } from './cascade';
import type { LayerPosition } from './cascadeLayers';
import type { LossKind } from './cascadeResolve';
import type { MatchedRule, RuleModel } from './cascade';
import { assert } from '../../../../shared/core/assert';
import {
  canonicalCompound,
  compareSpecificity,
  normalizePseudoElement,
  parseSelectorList,
  selectorLayerOf,
  selectorListLayers,
  type SelectorLayer,
} from './selectors';
import { spacingSides } from './spacingShorthand';
import type { BreakpointId, ParsedDeclaration, ParsedRule, Specificity } from './styleTypes';
import type { InlineDeclaration } from '../../../../shared/engine/inlineStyle';
import { INLINE_STYLE_LABEL, INLINE_STYLE_SELECTOR } from './inlineTarget';
import { queryContextImplies } from './queryWidth';

export type ContextKey = string; // '' = Base; else the joined atContext
export type StateKey = '' | ':hover' | ':focus' | ':active';

/** Which layer an edit targets: the embed CSS or the native Webflow class style. */
export type SourceKey = 'embed' | 'native';

/** Where a contributed value comes from: a layer, or the element's own `style`
 *  attribute, which outranks every selector (model/inlineTarget.ts). */
export type ContributorOrigin = SourceKey | 'inline' | 'browser';

/** The selected element's inline declarations, folded in above every rule. */
export type InlineResolveInput = {
  readonly declarations: readonly InlineDeclaration[];
  /** The "Inline styles" chip is the edit target: its values are the selected ones. */
  readonly selected: boolean;
};

/**
 * A selectable context in the panel — Base, a Webflow breakpoint, an embed
 * `@media`/`@container`, or a breakpoint merged with an equivalent embed query.
 */
export type StyleContext = {
  /** Stable id used as the panel's `context` value. '' = Base. */
  key: string;
  label: string;
  /** The Webflow breakpoint native reads/writes target here, or undefined. */
  breakpoint: BreakpointId | undefined;
  /** The embed at-context to match embed rules against ('' = base), or undefined. */
  embedAtContext: string | undefined;
  /** The selector the query is nested inside (model/queryWrapper.ts), for a
   *  context keyed by a nested placement; absent for Base, breakpoints and
   *  top-level queries. */
  wrapper?: string;
  /** The key of the stylesheet the query's block is written in, for a context
   *  that names one (model/queryWrapper.ts); absent for Base, breakpoints and
   *  queries typed but not yet written. */
  source?: string;
};

/** One property value contributed by a native Webflow class style. */
export type NativeContribution = {
  /** Index into NativeModel.styles (0 = base class, then combos). */
  styleIndex: number;
  className: string;
  /** The full compiled selector for this style — the whole combo chain
   *  (`.test.is-2`), not just the leaf class. Used to name the winner. */
  selector: string;
  prop: string;
  value: string;
  isVariable: boolean;
  /** Number of classes producing this style (combo depth) — its class-specificity. */
  classDepth: number;
  /** Position in the breakpoint cascade (0 = base/main, higher = narrower). A
   *  narrower breakpoint's override wins a same-specificity tie over base. */
  bpTier: number;
  /** True when this value is set at the VIEW's interaction state (not inherited from
   *  the base state under a :hover/… view) — only these read as "set here" (blue). */
  atState: boolean;
};

/**
 * Which boxes the panel lists for the selection: one layer, or `every` for a
 * host whose navigator has no ::before and ::after rows, where a chip is the
 * only way to reach a pseudo-element's rules.
 */
export type PanelLayer = SelectorLayer | 'every';

export const STATES: readonly StateKey[] = ['', ':hover', ':focus', ':active'];
const INTERACTION_STATES = new Set<string>([':hover', ':focus', ':active']);

function isStateKey(value: string): value is Exclude<StateKey, ''> {
  return INTERACTION_STATES.has(value);
}

// Native class styles are ordered before any embed rule so embed CSS (injected
// into the page after Webflow's compiled stylesheet) wins on a cascade tie.
const NATIVE_ORDER_BASE = -1_000_000;

/** Extra data resolveStyle needs to fold native class styles into the model. */
export type NativeResolveInput = {
  source: SourceKey;
  /** Native contributions for the current context + state (already filtered). */
  contribs: NativeContribution[];
  /** The native style index that is the editable target (source==='native'), else undefined. */
  selectedIndex: number | undefined;
  /** In embed mode, the embed whose rule is the editable (blue) target — scopes
   *  `isSelected`/`selectedRule` to that one embed so each embed is edited on its
   *  own. Undefined → don't scope (any matching embed rule counts). */
  selectedEmbedKey?: string | undefined;
  /** The current breakpoint's cascade tier (top of the chain). A native value is
   *  "set here" (blue) only at this tier; a lower tier means it's inherited from a
   *  wider breakpoint (orange). Undefined → don't gate (Base / non-breakpoint). */
  currentTier?: number;
  /** The ::before or ::after layer picked in the navigator (`::after`). With no
   *  selector picked, the panel shows that box's styles, not the element's: the
   *  pseudo-element otherwise comes only from the active selector. */
  pseudoLayer?: string | undefined;
};

/** One declaration of the block a value comes from. */
export type BlockDeclaration = Pick<ParsedDeclaration, 'prop' | 'value' | 'important'>;

export type Contributor = {
  /** The matched selector's own text (e.g. '.a', '.parent .a', '.a:hover'). */
  selectorText: string;
  /** How a nested rule's selector reads as written (`.hero {.title}`); matching keeps `selectorText`. */
  display?: string;
  value: string;
  /** Every declaration of the block the value is written in, in order. The browser answers for the whole
   *  block (`gap: 1rem; row-gap: 2rem` is `gap: 2rem 1rem`), so the check against it needs the block too. */
  block?: readonly BlockDeclaration[];
  important: boolean;
  specificity: Specificity;
  /** Document order of the owning rule (ascending = earlier in the cascade). */
  order: number;
  ruleId: string;
  /** Where this value comes from: an embed rule, a native Webflow style, or the style attribute. */
  origin: ContributorOrigin;
  /** For native contributors: the NativeModel.styles index (else undefined). */
  styleIndex?: number;
  /** For native contributors: breakpoint cascade tier (0 = base; else undefined). */
  bpTier?: number;
  /** For native contributors: whether the value is set at the view's interaction
   *  state (vs inherited from base under a :hover/… view). */
  atState?: boolean;
  /** For embed contributors: the source embed — its key (canvas navigation), its
   *  display label (the chip text), and whether it lives in a component. */
  embedKey?: string;
  embedLabel?: string;
  fromComponent?: boolean;
  /** True when this contributor IS the selected selector's rule. */
  isSelected: boolean;
  /** True for the contributor whose value is the one being edited (the picked
   *  selector's) — the row the provenance list emphasizes. */
  editing?: boolean;
  /** True for the single cascade winner of this property. */
  winning: boolean;
  /** True when the selector can't be a token chip (combinator / :is / :has / …). */
  complexOnly: boolean;
  /** The cascade layer the rule is written in, absent when unlayered (model/cascadeLayers.ts). */
  layer?: LayerPosition | undefined;
  /** True for the element's own `style` attribute, which the cascade ranks above every rule. */
  inline?: boolean;
  /** Why this declaration is not the one in use, once the page has been asked (model/cascadeTruth.ts). */
  lossReason?: LossKind;
};

export type ResolvedProp = {
  prop: string;
  /** 'selected' → blue (set on the picked selector); 'other' → orange. */
  source: 'selected' | 'other';
  /** Which layer the editable (selected) value lives in — so writes/clears target
   *  the right place. 'native' when the Webflow class sets it, 'embed' when the
   *  picked embed does (native-first, embed-fallback). undefined when 'other'. */
  selectedOrigin?: ContributorOrigin;
  /** The selected selector's own value for this prop (source==='selected'). */
  selectedValue?: { value: string; important: boolean };
  /** The cascade winner across all contributors in this context/state. */
  winner: Contributor;
  /** True when the selected selector DOES set this prop but a more specific
   *  selector wins — the value is struck through and the winner named. */
  overridden: boolean;
  contributors: Contributor[];
};

export type ResolvedStyle = {
  props: Map<string, ResolvedProp>;
  /** The selected selector's last rule in this context/state, or undefined (create on
   *  edit). Use editableRuleFor to find where one property's edit goes. */
  selectedRule: ParsedRule | undefined;
  /** Every rule of the selected selector in this context/state, by rule id. */
  selectedRules: ReadonlyMap<string, ParsedRule>;
  /** Distinct contexts present for this element (Base first) — drives the switcher. */
  contexts: ContextKey[];
  states: readonly StateKey[];
};

/** The context key for a rule: '' for base, else the joined at-rule chain. */
export function contextKeyOf(rule: ParsedRule): ContextKey {
  return rule.atContext.length ? rule.atContext.join(' › ') : '';
}

/** The interaction state a selector targets (from its subject pseudo-classes). */
function stateOf(pseudoClasses: string[]): StateKey {
  for (const pseudo of pseudoClasses) {
    if (isStateKey(pseudo)) {
      return pseudo;
    }
  }
  return '';
}

export type ContextInfo = {
  key: ContextKey;
  /** The element has ≥1 applied declaration in this context (any selector). */
  hasStyles: boolean;
  /** Simple token-combos (chip-representable) with styles here, strongest first. */
  styledCombos: string[][];
  /** The strongest such combo — what to auto-select when switching here. */
  bestTokens: string[] | undefined;
  /** The selector this context's query is nested inside (model/queryWrapper.ts),
   *  the dropdown's first line. Absent for Base and top-level queries. */
  wrapper?: string;
  /** The selectors written inside this context's query (model/queryWrapper.ts),
   *  the dropdown's last line. Absent for Base and a query with none. */
  querySelectors?: readonly string[];
};

/**
 * Per-context summary across ALL the element's matched rules (any selector,
 * any state): does the context have applied styles (→ dropdown dot), and which
 * token-combos carry them (→ auto-highlight on switch). `contextKeys` may include
 * queries with no element styles (so the dropdown can offer them); those come
 * back with hasStyles=false.
 */
export function indexContexts(model: RuleModel, contextKeys: ContextKey[], layer: PanelLayer = ''): ContextInfo[] {
  const all = [...model.base, ...model.conditional];
  return contextKeys.map((key) => {
    let hasStyles = false;
    const combos: Array<{ tokens: string[]; specificity: Specificity }> = [];
    for (const matched of all) {
      if (contextKeyOf(matched.rule) !== key) {
        continue;
      }
      if (matched.rule.declarations.length === 0) {
        continue;
      }
      if (!ruleOnLayer(matched, layer)) {
        continue; // styles another box of this element
      }
      hasStyles = true;
      for (const selector of matched.matchedSelectors) {
        if (selector.pseudoElement !== undefined) {
          continue;
        } // styles a generated box, not the element
        const canon = canonicalCompound(selector.text);
        if (!canon.simple) {
          continue;
        }
        combos.push({ tokens: canon.tokens, specificity: selector.specificity });
      }
    }
    combos.sort((left, right) => compareSpecificity(right.specificity, left.specificity));
    // Dedup combos (by token set) keeping strongest-first order.
    const seen = new Set<string>();
    const styledCombos: string[][] = [];
    for (const combo of combos) {
      const id = [...combo.tokens].sort().join('|');
      if (seen.has(id)) {
        continue;
      }
      seen.add(id);
      styledCombos.push(combo.tokens);
    }
    return { key, hasStyles, styledCombos, bestTokens: styledCombos[0] };
  });
}

/** Whether a matched rule styles `layer` of the element, in at least one of its members. */
export function ruleOnLayer(matched: Pick<MatchedRule, 'matchedSelectors'>, layer: PanelLayer): boolean {
  return layer === 'every' || matched.matchedSelectors.some((selector) => selectorLayerOf(selector.pseudoElement) === layer);
}

/** A selector (subject = the element) that has styles — one chip in the picker. */
export type MatchedSelector = {
  /** The authored selector text, e.g. `.test:hover`, `.parent.is-active .test`. */
  text: string;
  specificity: Specificity;
  /** Interaction state encoded in the subject (:hover/:focus/:active), else ''. */
  state: StateKey;
  /** True for a lone tag/class/attr compound (chip-composable / native-eligible). */
  simple: boolean;
  /** True when at least one matching rule comes from a component's style tag. This
   *  says where an edit is saved; the chip's green follows inComponentMarkup. */
  fromComponent: boolean;
  /** True when every class and attribute the chip needs on the selected element is
   *  written in the open component's markup (model/componentMarkup.ts): the chip is
   *  the component's, and green, wherever its CSS lives. */
  inComponentMarkup?: boolean;
  /** True when the chip names a class the instance passed to the component open on
   *  the canvas (`column1Class="hero_copy"`): the page's class, not the component's
   *  (model/instanceClasses.ts). */
  fromInstance?: boolean;
  /** Normalized identity key (also used to dedupe + compare). */
  key: string;
  /** The box this chip's rule styles on the element. Set for chips made from a
   *  rule; a native or pending chip is read from its text (chipLayer). */
  layer?: SelectorLayer;
  /** Set for the active selector when no rule exists for it yet (a freshly picked /
   *  typed selector) — rendered as a pending chip until its first property lands. */
  pending?: boolean;
  /** False when this selector is styled only in OTHER contexts (dimmed in the
   *  picker); true/undefined when it has styles in the current context. */
  inContext?: boolean;
  /** Source-order index (first appearance in the embed CSS) — a tiebreaker so the
   *  picker keeps authored order, e.g. `:before` before `:after` when written first. */
  order?: number;
  /** Nested-source display (`.hero {.title}`) for a nested rule, else undefined —
   *  the chip label; matching still uses `text` (the resolved selector). */
  display?: string;
  /** Nested display with an `@` at the query's position (`.hero {@ .title}`), shown
   *  when viewing that query, else undefined. */
  queryDisplay?: string;
};

type MatchedSelectorCandidate = Omit<MatchedSelector, 'key' | 'order'>;

function listMatchedSelectorsCandidate(input: {
  readonly rule: ParsedRule;
  readonly text: string;
  readonly specificity: Specificity;
  readonly state: StateKey;
  readonly simple: boolean;
  readonly inContext: boolean;
  readonly layer: SelectorLayer;
  /** A chip for one member of the rule's list reads as itself, not as the whole list. */
  readonly member?: boolean;
}): MatchedSelectorCandidate {
  const display = input.member === true ? undefined : input.rule.nestedDisplay;
  const queryDisplay = input.member === true ? undefined : input.rule.queryDisplay;
  return {
    text: input.text,
    layer: input.layer,
    specificity: input.specificity,
    state: input.state,
    simple: input.simple,
    inContext: input.inContext,
    fromComponent: input.rule.fromComponent,
    ...(display === undefined ? {} : { display }),
    ...(queryDisplay === undefined ? {} : { queryDisplay }),
  };
}

const normalizeSelectorText = (text: string) =>
  text
    .replace(/\s*([>+~])\s*/g, ' $1 ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * A normalized identity for a selector so equal selectors compare equal: a simple
 * compound by its token SET + state (so `.a.b` === `.b.a`, `div.a` === `.a` + tag),
 * a complex selector by its whitespace-normalized text.
 */
export function selectorKey(text: string): string {
  const canon = canonicalCompound(text);
  const state = stateOf(canon.pseudoClasses);
  if (canon.simple) {
    return `s:${[...canon.tokens].sort().join('&')}|${state}`;
  }
  return `c:${normalizeSelectorText(text)}`;
}

/** Whether two selectors are the same target (subject compound / full selector). */
export function selectorsMatch(left: string, right: string): boolean {
  return selectorKey(left) === selectorKey(right);
}

/** The box a chip styles. A chip with no rule behind it says so in its text. */
export function chipLayer(chip: Pick<MatchedSelector, 'layer' | 'text'>): SelectorLayer {
  return chip.layer ?? selectorListLayers(chip.text)[0] ?? '';
}

/** The interaction state a selector targets, from its subject pseudo-classes. */
export function stateForSelector(text: string): StateKey {
  return stateOf(canonicalCompound(text).pseudoClasses);
}

/**
 * Every distinct selector that has styles and targets this element (subject match),
 * for the selector-chip picker — the element's own classes plus stateful (`.a:hover`)
 * and complex/ancestor (`.parent .a`, `:first-child`) selectors. Selectors from
 * EVERY context are returned; each is flagged `inContext` for `context` so the
 * picker can dim (rather than hide) the ones styled only in other queries. Ordered
 * least-specific first, then alphabetically.
 */
export function listMatchedSelectors(model: RuleModel, context: ContextKey): MatchedSelector[] {
  const all = [...model.base, ...model.conditional];
  const byKey = new Map<string, MatchedSelector>();
  let order = 0; // source-order rank, assigned on first appearance
  for (const matched of all) {
    if (matched.rule.declarations.length === 0) {
      continue;
    }
    const inContext = contextKeyOf(matched.rule) === context;
    for (const chip of chipsForRule(matched, { inContext })) {
      const key = selectorKey(chip.text);
      const existing = byKey.get(key);
      if (existing === undefined) {
        byKey.set(key, { ...chip, key, order: order++ });
        continue;
      }
      // A selector styled in several contexts is one chip. When a later match lives in
      // the viewed context, adopt its in-context flag AND its query display so the `@`
      // marker attaches even though an out-of-query rule (iterated first) created it.
      if (chip.inContext) {
        existing.inContext = true;
        if (chip.queryDisplay) {
          existing.queryDisplay = chip.queryDisplay;
        }
      }
      if (chip.fromComponent) {
        existing.fromComponent = true;
      }
    }
  }
  assert(order === byKey.size, 'listMatchedSelectors: one order rank per chip');
  return [...byKey.values()].sort((left, right) => compareSpecificity(left.specificity, right.specificity) || left.text.localeCompare(right.text));
}

// The chips one matched rule contributes. A splittable selector (`.card::before`) gets
// its own chip — editing it splits it out of the grouped rule. Complex matched
// selectors (`:not(.x) > :is(...)`, which can't be cleanly split) are folded into ONE
// chip showing the rule's FULL grouped selector, so it's clear that editing touches
// every selector/element it targets. A rule styling several boxes of the element
// is the exception: see chipsForMixedRule.
function chipsForRule(matched: MatchedRule, options: { readonly inContext: boolean }): MatchedSelectorCandidate[] {
  const { inContext } = options;
  const layers = new Set(matched.matchedSelectors.map((selector) => selectorLayerOf(selector.pseudoElement)));
  if (layers.size > 1) {
    return chipsForMixedRule(matched, options);
  }
  const [layer = ''] = layers;
  const chips: MatchedSelectorCandidate[] = [];
  let complexSpec: Specificity | undefined;
  for (const selector of matched.matchedSelectors) {
    const canon = canonicalCompound(selector.text);
    if (isBareSelector(canon)) {
      continue;
    }
    if (canon.splittable) {
      chips.push(
        listMatchedSelectorsCandidate({
          rule: matched.rule,
          text: selector.text,
          simple: canon.simple,
          state: stateOf(canon.pseudoClasses),
          specificity: selector.specificity,
          inContext,
          layer,
        }),
      );
    } else if (!complexSpec || compareSpecificity(selector.specificity, complexSpec) > 0) {
      complexSpec = selector.specificity;
    }
  }
  if (complexSpec) {
    const canon = canonicalCompound(matched.rule.selectorText);
    chips.push(
      listMatchedSelectorsCandidate({
        rule: matched.rule,
        text: matched.rule.selectorText,
        simple: false,
        state: stateOf(canon.pseudoClasses),
        specificity: complexSpec,
        inContext,
        layer,
      }),
    );
  }
  return chips;
}

// A rule that styles the element and its ::after (`.a .b, .a .b::after`) belongs in
// both lists, each showing its own part. So each member is a chip of its own, whatever
// its shape, and editing one splits it out (groupMemberToSplit) rather than changing
// the other box too. The nested display reads as the whole list, so a member shows
// its own resolved text instead.
function chipsForMixedRule(matched: MatchedRule, options: { readonly inContext: boolean }): MatchedSelectorCandidate[] {
  const chips = matched.matchedSelectors.flatMap((selector) => {
    const canon = canonicalCompound(selector.text);
    if (isBareSelector(canon)) {
      return [];
    }
    return [
      listMatchedSelectorsCandidate({
        rule: matched.rule,
        text: selector.text,
        simple: canon.simple,
        state: stateOf(canon.pseudoClasses),
        specificity: selector.specificity,
        inContext: options.inContext,
        layer: selectorLayerOf(selector.pseudoElement),
        member: true,
      }),
    ];
  });
  assert(chips.length <= matched.matchedSelectors.length, 'chipsForMixedRule: at most one chip per member');
  return chips;
}

/**
 * The member of `rule`'s written list to split out before editing for `active`, or
 * undefined to edit the rule whole. A splittable member is split as ever. So is any
 * member of a rule styling several boxes, since its chip stands for that member
 * alone (chipsForMixedRule): the written `&::after` is found through its resolved
 * text, and a list nested in a list resolves one written member per parent, in order.
 */
export function groupMemberToSplit(
  rule: Pick<ParsedRule, 'selectors'> & { readonly node: { readonly selectors?: readonly string[] } },
  active: string,
): number | undefined {
  const written = rule.node.selectors;
  if (written === undefined || written.length <= 1 || active.length === 0) {
    return undefined;
  }
  const splittable = written.findIndex((selector) => selectorsMatch(selector, active) && canonicalCompound(selector).splittable);
  if (splittable >= 0) {
    return splittable;
  }
  const layers = new Set(rule.selectors.map((selector) => selectorLayerOf(selector.pseudoElement)));
  const member = rule.selectors.findIndex((selector) => selectorsMatch(selector.text, active));
  if (layers.size < 2 || member < 0 || rule.selectors.length % written.length !== 0) {
    return undefined;
  }
  const index = member % written.length;
  assert(index < written.length, 'groupMemberToSplit: the member is one of the written ones');
  return index;
}

function isBareSelector(canon: ReturnType<typeof canonicalCompound>): boolean {
  // A BARE pseudo-element (`::before`, `*::before`) styles every element's box with
  // no element-specific selector — it'd pollute every element's list; skip it.
  if (canon.pseudoElement && canon.oneCompound && canon.tokens.length === 0 && !canon.functional) {
    return true;
  }
  // A lone universal (`*`) matches everything — too generic to be a useful chip on
  // its own. Skip it UNLESS it's part of a more specific selector (a combinator,
  // a state, or a pseudo-element makes it non-bare, so it isn't caught here).
  return canon.universal && canon.oneCompound && canon.tokens.length === 0 && !canon.pseudoElement && canon.pseudoClasses.length === 0;
}

export function resolveStyle(
  model: RuleModel,
  context: ContextKey,
  activeSelector: string,
  native?: NativeResolveInput,
  inline?: InlineResolveInput,
): ResolvedStyle {
  const all = [...model.base, ...model.conditional];

  // The panel views ONE interaction state and ONE pseudo-element target at a time,
  // both derived from the active selector: `.a:hover` → hover state, `.a::before` →
  // the ::before box. Picking a `::before` chip shows only that box's styles (not the
  // element's); picking the element (no pseudo-element) hides `::before`/`::after`.
  const activePseudo = activePseudoOf(activeSelector, native?.pseudoLayer);
  const view: ResolveView = {
    context,
    activeSelector,
    state: stateOfMember(activeSelector, activePseudo),
    activePseudo,
  };

  const byProp = new Map<string, Contributor[]>();
  // Every rule of the picked selector here, by id: a property is edited in the
  // rule its shown value comes from. A property none of them sets goes to the
  // LAST of them — a later rule wins a tie, so an earlier one (a grouped
  // `.a, .b {}` above `.a {}`) would take the value and show none of it.
  const selectedRules = new Map<string, ParsedRule>();
  let selectedRule: ParsedRule | undefined;
  for (const matched of all) {
    const folded = foldEmbedRule(matched, view);
    if (folded === undefined) {
      continue;
    }
    if (folded.isSelected) {
      selectedRules.set(matched.rule.ruleId, matched.rule);
      if (selectedRule === undefined || matched.rule.order > selectedRule.order) {
        selectedRule = matched.rule;
      }
    }
    for (const contributor of folded.contributors) {
      const list = byProp.get(contributor.prop) ?? [];
      list.push(contributor.contributor);
      byProp.set(contributor.prop, list);
    }
  }

  // Fold native Webflow class-style values in as extra contributors. They carry a
  // class-chain specificity (combos outrank the base class) and sort before embed
  // rules on a cascade tie (embed CSS is injected after Webflow's stylesheet).
  // Skip them entirely for a pseudo-element view — native class styles belong to the
  // element, not its generated `::before`/`::after` box.
  for (const contribution of view.activePseudo ? [] : (native?.contribs ?? [])) {
    const list = byProp.get(contribution.prop) ?? [];
    list.push(nativeContributor(contribution));
    byProp.set(contribution.prop, list);
  }

  // The style attribute applies to the element in every query and state, above any
  // selector, and never to its ::before or ::after box.
  for (const [prop, contributor] of view.activePseudo ? [] : inlineContributors(inline)) {
    const list = byProp.get(prop) ?? [];
    list.push(contributor);
    byProp.set(prop, list);
  }

  const props = new Map<string, ResolvedProp>();
  byProp.forEach((list, prop) => {
    props.set(prop, resolveProp(prop, list, native));
  });
  assert(props.size === byProp.size, 'resolveStyle: one resolved entry per property');
  assert(selectedRule === undefined || selectedRules.has(selectedRule.ruleId), 'resolveStyle: the selected rule is one of the picked selector’s rules');
  return { props, selectedRule, selectedRules, contexts: contextsOf(all), states: STATES };
}

/** Every rule of the picked selector that sets `prop` here — what clearing it
 *  removes it from, so a value it also sets in an earlier rule doesn't surface. */
export function selectedRulesSetting(resolved: ResolvedStyle, prop: string): ParsedRule[] {
  const contributors = resolved.props.get(prop)?.contributors ?? [];
  const rules = contributors.flatMap((contributor) => {
    if (contributor.origin !== 'embed' || !contributor.isSelected) {
      return [];
    }
    const rule = resolved.selectedRules.get(contributor.ruleId);
    assert(rule !== undefined, 'selectedRulesSetting: a selected value comes from a picked rule');
    return [rule];
  });
  assert(rules.length <= resolved.selectedRules.size, 'selectedRulesSetting: rules are picked');
  return rules;
}

/** The rule an edit of `prop` goes to: the picked selector's rule that sets the
 *  value the panel shows, else the picked selector's last rule (undefined when
 *  it has none here — the edit creates one). Writing anywhere else puts the value
 *  where the cascade ignores it, and the panel keeps showing the old one. */
export function editableRuleFor(resolved: ResolvedStyle, prop: string): ParsedRule | undefined {
  const shown = resolved.props.get(prop);
  const setHere = shown?.contributors.find((contributor) => contributor.origin === 'embed' && contributor.editing === true);
  if (setHere === undefined) {
    return resolved.selectedRule;
  }
  const rule = resolved.selectedRules.get(setHere.ruleId);
  assert(rule !== undefined, 'editableRuleFor: the edited value comes from a picked rule');
  assert(rule.ruleId === setHere.ruleId, 'editableRuleFor: the rule is the one named');
  return rule;
}

// The box the panel views. A picked pseudo-element selector names its own target.
// Otherwise, on a navigator ::after layer, that box is the target: with no chip
// picked the active selector falls back to the element's own (`.faq_summary`), whose
// view showed the element's styles and none of the ::after's. A list's first member
// does not speak for it: a list holding the box in view stays on that box.
function activePseudoOf(activeSelector: string, pseudoLayer: string | undefined): string {
  const members = parseSelectorList(activeSelector).map((selector) => normalizePseudoElement(selector.pseudoElement));
  const named = members.filter((member) => member !== '');
  if (pseudoLayer !== undefined && pseudoLayer !== '') {
    return named.includes(pseudoLayer) ? pseudoLayer : (named[0] ?? pseudoLayer);
  }
  return members.includes('') ? '' : (named[0] ?? '');
}

// The interaction state of the active list's member that styles the box in view.
function stateOfMember(activeSelector: string, activePseudo: string): StateKey {
  const members = parseSelectorList(activeSelector);
  const member = members.find((selector) => normalizePseudoElement(selector.pseudoElement) === activePseudo) ?? members[0];
  return stateOf(canonicalCompound(member?.text ?? activeSelector).pseudoClasses);
}

/** What resolveStyle is looking at: the context, the active selector, and its view. */
type ResolveView = {
  readonly context: ContextKey;
  readonly activeSelector: string;
  readonly state: StateKey;
  readonly activePseudo: string;
};

// Distinct contexts (Base first, others in first-appearance order).
function contextsOf(all: readonly MatchedRule[]): ContextKey[] {
  const contexts: ContextKey[] = [];
  for (const matched of all) {
    const key = contextKeyOf(matched.rule);
    if (!contexts.includes(key)) {
      contexts.push(key);
    }
  }
  contexts.sort((left, right) => (left === '' ? -1 : right === '' ? 1 : 0));
  return contexts;
}

type ViewSelector = { text: string; specificity: Specificity; simple: boolean; tokens: string[] };

// Pick this rule's strongest selector that applies in the view state: the base
// state ('') always applies, and under a :hover/… view the state's own selectors
// apply on top — so both fold in (base shows as inherited/orange). Other
// interaction states (viewing :hover → a :focus rule) don't apply.
function strongestInView(matched: MatchedRule, view: ResolveView): ViewSelector | undefined {
  let best: ViewSelector | undefined;
  for (const selector of matched.matchedSelectors) {
    // Only fold selectors targeting the SAME pseudo-element box as the view: the
    // element itself ('') hides `::before`/`::after`, and a `::before` view shows
    // only `::before` selectors.
    if (normalizePseudoElement(selector.pseudoElement) !== view.activePseudo) {
      continue;
    }
    const canon = canonicalCompound(selector.text);
    const selectorState = stateOf(canon.pseudoClasses);
    if (selectorState !== '' && selectorState !== view.state) {
      continue;
    }
    if (!best || compareSpecificity(selector.specificity, best.specificity) > 0) {
      best = {
        text: selector.text,
        specificity: selector.specificity,
        simple: canon.simple,
        tokens: canon.tokens,
      };
    }
  }
  return best;
}

type FoldedRule = {
  readonly isSelected: boolean;
  readonly contributors: ReadonlyArray<{
    readonly prop: string;
    readonly contributor: Contributor;
  }>;
};

// One embed rule's contributors in this view, or undefined when the rule does not
// apply to it.
function foldEmbedRule(matched: MatchedRule, view: ResolveView): FoldedRule | undefined {
  const ruleContext = contextKeyOf(matched.rule);
  // Show the current context's OWN rules plus every rule that applies wherever it does —
  // base (''), any ancestor query it nests inside, and a sibling width query that holds
  // across the whole of its width range (`width < 48rem` in a `width < 30rem` view) — as
  // inherited/orange, ranked by the real cascade, so the panel shows what the page
  // renders. A query that holds for only part of the range doesn't apply
  // (model/queryWidth.ts queryContextImplies says which do, and guesses at nothing).
  const atContext = ruleContext === view.context;
  const inherited = !atContext && queryContextImplies(view.context, ruleContext);
  if (!atContext && !inherited) {
    return undefined;
  }
  const winner = strongestInView(matched, view);
  if (!winner) {
    return undefined;
  }
  const isSelected = atContext && isSelectedRule(matched, view);

  const contributors = [...declaredByProp(matched.rule)].map(([prop, decl]) => ({
    prop,
    contributor: {
      selectorText: winner.text,
      ...(matched.rule.nestedDisplay === undefined ? {} : { display: matched.rule.nestedDisplay }),
      value: decl.value,
      block: matched.rule.declarations,
      important: decl.important,
      specificity: winner.specificity,
      order: matched.rule.order,
      ruleId: matched.rule.ruleId,
      origin: 'embed' as const,
      embedKey: matched.rule.embedKey,
      embedLabel: matched.rule.embedLabel,
      fromComponent: matched.rule.fromComponent,
      isSelected,
      winning: false,
      complexOnly: !winner.simple,
      ...(matched.rule.layer === undefined ? {} : { layer: matched.rule.layer }),
    },
  }));
  return { isSelected, contributors };
}

// One value per property of a rule: the last declaration wins, unless an earlier
// one is `!important` and it is not. A box shorthand also counts for each side it
// sets, which is where the spacing box reads it (`padding: 1rem 2rem` fills the
// four padding fields). The shorthand stays a property of its own, so it is still
// edited and cleared whole, and reading never rewrites the source.
function declaredByProp(rule: ParsedRule): ReadonlyMap<string, Declared> {
  const declared = new Map<string, Declared>();
  const declare = (prop: string, value: Declared): void => {
    if (declared.get(prop)?.important === true && !value.important) {
      return;
    }
    declared.set(prop, value);
  };
  for (const decl of rule.declarations) {
    declare(decl.prop, { value: decl.value, important: decl.important });
    for (const [side, value] of spacingSides(decl.prop, decl.value)) {
      declare(side, { value, important: decl.important });
    }
  }
  assert(declared.size >= Math.min(rule.declarations.length, 1), 'declaredByProp: none dropped');
  return declared;
}

/** A declaration's value and whether it is `!important`. */
type Declared = { readonly value: string; readonly important: boolean };

// A rule is "selected" (blue, editable) when it carries a matched selector — in
// the active state — equal to the active selector (by selector identity: `.a.b`
// == `.b.a`, complex by text). This is NOT scoped to the source dropdown: the
// dropdown only picks where NEW styles go, while an existing rule is edited in
// whichever embed it already lives in (selectedRule carries that embed). So the
// active selector shows blue regardless of which embed defines it.
// Also selected when the active selector IS this rule's full grouped selector —
// that's the single chip we show for a rule of complex (non-splittable) selectors.
// Only a rule IN the current context is editable-here (blue) / the selectedRule.
// An inherited (base/ancestor) rule shows as orange; editing it creates an override
// in the current context rather than mutating the inherited rule.
function isSelectedRule(matched: MatchedRule, view: ResolveView): boolean {
  return (
    selectorsMatch(matched.rule.selectorText, view.activeSelector) ||
    matched.matchedSelectors.some(
      (selector) =>
        normalizePseudoElement(selector.pseudoElement) === view.activePseudo &&
        stateOf(canonicalCompound(selector.text).pseudoClasses) === view.state &&
        selectorsMatch(selector.text, view.activeSelector),
    )
  );
}

// Above any selector's (no selector has a million ids), so the cascade ranks the
// style attribute first, below only an `!important` rule over a plain declaration.
const INLINE_SPECIFICITY: Specificity = [1_000_000, 0, 0];
const INLINE_ORDER = Number.MAX_SAFE_INTEGER;

// One contributor per property the attribute sets, read as a rule's declarations
// are (declaredByProp): the last wins unless an earlier one is `!important`, and a
// box shorthand also counts for each side.
function inlineContributors(inline: InlineResolveInput | undefined): ReadonlyMap<string, Contributor> {
  const contributors = new Map<string, Contributor>();
  if (inline === undefined) {
    return contributors;
  }
  const block = inline.declarations.map((declaration) => ({ prop: declaration.property, value: declaration.value, important: declaration.important }));
  const declare = (prop: string, value: Declared): void => {
    if (contributors.get(prop)?.important === true && !value.important) {
      return;
    }
    contributors.set(prop, {
      selectorText: INLINE_STYLE_SELECTOR,
      display: INLINE_STYLE_LABEL,
      value: value.value,
      block,
      important: value.important,
      specificity: INLINE_SPECIFICITY,
      order: INLINE_ORDER,
      ruleId: `inline:${prop}`,
      origin: 'inline',
      isSelected: inline.selected,
      winning: false,
      complexOnly: false,
      inline: true,
    });
  };
  for (const declaration of inline.declarations) {
    declare(declaration.property, { value: declaration.value, important: declaration.important });
    for (const [side, value] of spacingSides(declaration.property, declaration.value)) {
      declare(side, { value, important: declaration.important });
    }
  }
  assert(contributors.size >= Math.min(inline.declarations.length, 1), 'inlineContributors: none dropped');
  return contributors;
}

function nativeContributor(contribution: NativeContribution): Contributor {
  return {
    selectorText: contribution.selector,
    value: contribution.value,
    important: false,
    specificity: [0, contribution.classDepth, 0],
    // A narrower breakpoint's value (higher bpTier) wins the same-specificity
    // tie over the inherited base value; both stay below any embed rule.
    order: NATIVE_ORDER_BASE + contribution.bpTier * 1_000 + contribution.styleIndex,
    ruleId: `native:${contribution.styleIndex}:${contribution.bpTier}:` + `${contribution.atState ? 's' : 'b'}:${contribution.prop}`,
    origin: 'native',
    styleIndex: contribution.styleIndex,
    bpTier: contribution.bpTier,
    atState: contribution.atState,
    isSelected: false,
    winning: false,
    complexOnly: false,
  };
}

// Rank one property's contributors and mark its winner and its editable one.
function resolveProp(prop: string, list: Contributor[], native: NativeResolveInput | undefined): ResolvedProp {
  const source = native?.source ?? 'embed';
  list.sort((left, right) => compareCascade(left, right, left.order, right.order));
  const winner = list[0];
  if (winner === undefined) {
    throw new Error(`Resolved style invariant failed: ${prop} has no contributors`);
  }
  winner.winning = true;
  // The editable (blue) contributor depends on the chosen source: the picked
  // native style when editing natively, else the picked embed selector. A native
  // value only counts as "set here" at the current breakpoint tier — a value
  // carried down from a wider breakpoint stays orange (inherited).
  // Native-first, embed-fallback: when editing natively, the picked native
  // style is the editable value; but if it doesn't set this prop, the picked
  // embed's value (a fallback write, or a pre-existing embed rule) is editable
  // too. In embed-only mode (no native layer) the picked embed is the target.
  // A native value is editable-here only at the current breakpoint tier AND the
  // view's interaction state — a base-state value shown under a :hover view is
  // inherited (orange), and editing it creates the :hover override.
  const nativeSelected = list.find(
    (contribution) =>
      contribution.origin === 'native' &&
      contribution.styleIndex === native?.selectedIndex &&
      (native?.currentTier === undefined || contribution.bpTier === native.currentTier) &&
      contribution.atState !== false,
  );
  const embedSelected = list.find((contribution) => contribution.origin === 'embed' && contribution.isSelected);
  // The "Inline styles" chip picked: the attribute is the target, whatever layer is chosen.
  const inlineSelected = list.find((contribution) => contribution.origin === 'inline' && contribution.isSelected);
  const layerSelected = source === 'native' ? (nativeSelected ?? embedSelected) : embedSelected;
  const selected = inlineSelected ?? layerSelected;
  // Mark the contributor whose value is the one being edited (the picked selector's)
  // so the provenance list can highlight it rather than the cascade winner.
  if (selected) {
    selected.editing = true;
  }
  return {
    prop,
    source: selected ? 'selected' : 'other',
    ...(selected === undefined ? {} : { selectedOrigin: selected.origin }),
    ...(selected === undefined ? {} : { selectedValue: { value: selected.value, important: selected.important } }),
    winner,
    // The picked selector sets it, but a more specific selector wins the cascade.
    overridden: selected !== undefined && winner !== selected,
    contributors: list,
  };
}

// Rules a live preview adds to the page (shared/properties/liveRuleCreation.ts): built where the save will
// write them, and taken out again whole. frameLiveRules.ts decides when; this file only edits stylesheets.

import { assert } from '../../shared/core/assert';
import { scopedSelector, type LiveRuleCreation, type ScopeText } from '../../shared/properties/liveRuleCreation';
import { normalizeAtRule, type LiveRuleTarget } from '../../shared/properties/liveRules';

/** One rule of ours: the style rule, and the outermost thing that was inserted to hold it. */
export interface CreatedRule {
  readonly rule: CSSStyleRule;
  readonly inserted:
    { readonly kind: 'rule'; readonly rule: CSSRule; readonly container: RuleContainer } | { readonly kind: 'element'; readonly element: Element };
}

type RuleContainer = CSSStyleSheet | CSSGroupingRule;

export interface CreationPlace {
  /** The block's sheet on the page; undefined when the save adds the tag, or the page does not show it. */
  readonly sheet: CSSStyleSheet | undefined;
  /** The grouped rule the new one goes right after. */
  readonly after: CSSStyleRule | undefined;
  /** The file's scope as a selector; undefined when the page shows none. */
  readonly scope: string | undefined;
}

const created = new WeakSet<CSSRule>();

/** Whether a preview put this rule (or the at-rule around it) on the page. */
export function isCreatedRule(rule: CSSRule): boolean {
  return created.has(rule);
}

/** An empty rule for `target`, where the save will put it; undefined when the browser refuses the selector. */
export function createRule(target: LiveRuleTarget, create: LiveRuleCreation, place: CreationPlace): CreatedRule | undefined {
  const selector = pageSelector(target.selector, create, place.scope);
  if (place.after !== undefined) {
    const container = containerOf(place.after);
    if (container !== undefined) {
      return insert(container, indexIn(container, place.after) + 1, { selector, wrappers: [] });
    }
  }
  if (place.sheet !== undefined) {
    const { container, missing } = descend(place.sheet, target.context);
    return insert(container, container.cssRules.length, { selector, wrappers: missing });
  }
  // The save adds a tag to a page that has none for it: ours stands last in <head>, where a page's own comes.
  const element = document.createElement('style');
  document.head.append(element);
  const { sheet } = element;
  assert(sheet !== null, 'createRule: a connected style element has a sheet');
  const inserted = insert(sheet, 0, { selector, wrappers: target.context });
  if (inserted === undefined) {
    element.remove();
    return undefined;
  }
  return { rule: inserted.rule, inserted: { kind: 'element', element } };
}

export function removeCreatedRule({ inserted }: CreatedRule): void {
  if (inserted.kind === 'element') {
    inserted.element.remove();
    return;
  }
  const at = indexIn(inserted.container, inserted.rule);
  if (at >= 0) {
    inserted.container.deleteRule(at);
  }
}

// What the saved rule will match, as a selector the page can answer now. An element whose class the save adds is
// found by its path: an attribute weighs what a class weighs. A scope the page does not show yet weighs the same,
// and only the selected element is known to be the file's own.
function pageSelector(selector: string, create: LiveRuleCreation, scope: string | undefined): string {
  const atPath = `[data-avb-p~="${create.path}"]`;
  const subject = create.subject === 'element' ? atPath : selector;
  if (create.compiled === 'global') {
    return subject;
  }
  const text: ScopeText = scope === undefined ? { subject: atPath, other: ':not([data-avb-p=""])' } : { subject: scope, other: scope };
  return scopedSelector(subject, text);
}

// The innermost at-rule of `sheet` that already is the start of `wrappers`, and the ones still to be made.
function descend(sheet: CSSStyleSheet, wrappers: readonly string[]): { readonly container: RuleContainer; readonly missing: readonly string[] } {
  let container: RuleContainer = sheet;
  for (const [depth, wrapper] of wrappers.entries()) {
    const wanted = normalizeAtRule(wrapper);
    const found: CSSRule | undefined = Array.from(container.cssRules).find((rule) => {
      const prelude = isCreatedRule(rule) ? undefined : groupingPrelude(rule);
      return prelude !== undefined && normalizeAtRule(prelude) === wanted;
    });
    if (!(found instanceof CSSGroupingRule)) {
      return { container, missing: wrappers.slice(depth) };
    }
    container = found;
  }
  return { container, missing: [] };
}

function insert(container: RuleContainer, index: number, text: { readonly selector: string; readonly wrappers: readonly string[] }): CreatedRule | undefined {
  assert(index >= 0, 'insert: a place in the container');
  assert(index <= container.cssRules.length, 'insert: a place in the container');
  const css = text.wrappers.reduceRight((body, wrapper) => `${wrapper} { ${body} }`, `${text.selector} {}`);
  try {
    container.insertRule(css, index);
  } catch {
    return undefined;
  }
  const outer = container.cssRules.item(index);
  assert(outer !== null, 'insert: the rule is where it was put');
  let rule: CSSRule | undefined = outer;
  for (let depth = 0; depth < text.wrappers.length && rule instanceof CSSGroupingRule; depth += 1) {
    created.add(rule);
    rule = rule.cssRules.item(0) ?? undefined;
  }
  const inserted = { kind: 'rule', rule: outer, container } as const;
  if (rule === undefined || !isStyleRule(rule)) {
    container.deleteRule(index); // An at-rule or a selector this browser drops: nothing to preview.
    return undefined;
  }
  created.add(rule);
  return { rule, inserted };
}

function containerOf(rule: CSSRule): RuleContainer | undefined {
  const parent = rule.parentRule;
  return parent instanceof CSSGroupingRule ? parent : (rule.parentStyleSheet ?? undefined);
}

function indexIn(container: RuleContainer, rule: CSSRule): number {
  return Array.from(container.cssRules).indexOf(rule);
}

// Rule kinds by their standard type names, so the frame's own window decides and a test
// window (jsdom) that lacks a class has no such rules either.
export function isStyleRule(rule: CSSRule): rule is CSSStyleRule {
  return rule.constructor.name === 'CSSStyleRule' && 'selectorText' in rule && 'style' in rule;
}

export function groupingPrelude(rule: CSSRule): string | undefined {
  switch (rule.constructor.name) {
    case 'CSSMediaRule':
      return 'media' in rule && rule.media instanceof Object && 'mediaText' in rule.media ? `@media ${String(rule.media.mediaText)}` : undefined;
    case 'CSSSupportsRule':
      return 'conditionText' in rule ? `@supports ${String(rule.conditionText)}` : undefined;
    case 'CSSContainerRule':
      return 'conditionText' in rule ? `@container ${String(rule.conditionText)}` : undefined;
    case 'CSSLayerBlockRule':
      return 'name' in rule ? `@layer ${String(rule.name)}` : undefined;
    default:
      return undefined;
  }
}

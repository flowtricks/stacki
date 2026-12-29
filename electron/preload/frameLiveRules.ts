// The frame's half of live rule previews (shared/properties/liveRules.ts), shared
// by Desktop's preload (frameQueries.ts) and Studio's preview client: sets the
// edited declaration on the matching rules of the stylesheet compiled from the
// rule's own source file, remembers what each rule held before, and puts that
// back when the edit did not land or when the settle window runs out.
//
// An in-place CSSOM change outlives a failed save: no re-render arrives, and
// refreshDevStyles (electron/previewClient/morphAssets.ts) leaves a stylesheet
// whose text did not change alone, so a patch nobody restores would stay on the
// canvas. Every patch here therefore ends one of three ways: the page replaces
// the sheet with one that holds the value itself (settled), the app says the
// edit did not land (restored), or `settleFramesMax` frames pass (restored).

import { assert } from '../../shared/core/assert';
import { err, ok, type Result } from '../../shared/core/result';
import { elementsWithPath } from './frameRegions';
import { createRule, groupingPrelude, isCreatedRule, isStyleRule, removeCreatedRule, type CreatedRule } from './frameCreatedRules';
import type { LiveRuleCreation } from '../../shared/properties/liveRuleCreation';
import {
  HOVER_STYLE_LIMITS,
  LIVE_RULE_LIMITS,
  isConditionAtRule,
  liveRuleKey,
  normalizeAtRule,
  parseHoverStyleMessage,
  parseLiveRuleMessage,
  scopeTextOf,
  selectorKeyOf,
  sheetBlockOf,
  sheetPathIsAstroStyle,
  sheetPathIsSource,
  sheetScopeOf,
  sourceSelectorKey,
  type HoverDeclaration,
  type LiveRuleEdit,
  type LiveRuleTarget,
} from '../../shared/properties/liveRules';

/** One rule this module changed, and what it held before. */
interface Patch {
  readonly rule: CSSStyleRule;
  readonly value: string;
  readonly priority: string;
}

interface Override {
  readonly rule: LiveRuleTarget;
  readonly edit: LiveRuleEdit;
  /** Where the rule goes while the page has none (liveRuleCreation.ts); undefined for an edit of a rule it has. */
  readonly create: LiveRuleCreation | undefined;
  /** Set once the save landed: the edit the page's own sheet must hold before this goes. */
  readonly until: LiveRuleEdit | undefined;
  readonly framesWaited: number;
}

/** Why a stylesheet could not be searched. */
export interface LiveRuleProblem {
  readonly code: 'rules-over-cap';
  readonly message: string;
}

const overrides = new Map<string, Override>();
// The rules each preview changed, by the preview's key. Owned by this module alone, which
// is the one place that writes the CSSOM; patches of sheets the page has replaced are pruned.
const patchesByKey = new Map<string, readonly Patch[]>();
// The rules this module put on the page itself, for previews whose rule the save has yet to create.
const createdByKey = new Map<string, CreatedRule>();
let settleScheduled = false;

/** Applies an app message if it is one (a rule preview or a hover preview); false when it was something else. */
export function receiveLiveRules(input: unknown): boolean {
  if (receiveHoverStyle(input)) {
    return true;
  }
  const message = parseLiveRuleMessage(input);
  if (message === undefined) {
    return false;
  }
  const key = liveRuleKey(message.rule);
  switch (message.op) {
    case 'set': {
      if (!overrides.has(key)) {
        makeRoom();
      }
      overrides.delete(key); // Re-inserted last, so the map stays in edit order.
      const override: Override = { rule: message.rule, edit: message.edit, create: message.create, until: undefined, framesWaited: 0 };
      overrides.set(key, override);
      show(key, override);
      watchSheets();
      break;
    }
    case 'drop': {
      const override = overrides.get(key);
      if (override === undefined) {
        break;
      }
      if (message.until === undefined) {
        restore(key, override.rule.property);
        overrides.delete(key);
      } else {
        overrides.set(key, { ...override, edit: message.until, until: message.until, framesWaited: 0 });
        scheduleSettle();
      }
      break;
    }
    default: {
      const exhaustive: never = message;
      return exhaustive;
    }
  }
  assert(overrides.size <= LIVE_RULE_LIMITS.entriesMax, 'receiveLiveRules: previews stay bounded');
  assert(patchesByKey.size <= overrides.size, 'receiveLiveRules: patches belong to held previews');
  assert(createdByKey.size <= overrides.size, 'receiveLiveRules: created rules belong to held previews');
  return true;
}

// ───────────────────────────── Hover style ─────────────────────────────

/** One element a hover preview set, and its own inline declarations before it. */
interface HoverEntry {
  readonly element: ElementCSSInlineStyle & Element;
  /** Each previewed property's own inline value and priority, and what the preview left there, in declaration order. */
  readonly own: readonly { readonly property: string; readonly value: string; readonly priority: string; readonly set: string }[];
  /** Whether the element had a style attribute at all: one the preview added goes again. */
  readonly hadStyle: boolean;
}

/** A settling preview: kept until the page computes each previewed value without it. */
interface HoverSettle {
  readonly framesWaited: number;
  /** What each element computes with the preview on, per property: the values the save must reach. */
  readonly wanted: readonly (readonly string[])[];
}

// The hover preview that is up, if any. A look, never a write: nothing here reaches the
// project, and taking it away leaves each element's style attribute exactly as it was.
let hover:
  | {
      readonly declarations: readonly HoverDeclaration[];
      readonly entries: readonly HoverEntry[];
      readonly settle: HoverSettle | undefined;
    }
  | undefined = undefined;
let hoverFrameScheduled = false;

function receiveHoverStyle(input: unknown): boolean {
  const message = parseHoverStyleMessage(input);
  if (message === undefined) {
    return false;
  }
  switch (message.op) {
    case 'clear':
      clearHoverStyle();
      break;
    case 'settle':
      settleHoverStyle();
      break;
    case 'keep':
      hover = undefined; // The declarations are the element's own now; there is nothing to put back.
      break;
    case 'show':
      clearHoverStyle();
      showHoverStyle(message.path, message.declarations);
      break;
    default: {
      const exhaustive: never = message;
      return exhaustive;
    }
  }
  assert(hover === undefined || hover.entries.length <= HOVER_STYLE_LIMITS.elementsMax, 'receiveHoverStyle: bounded');
  return true;
}

function showHoverStyle(path: string, declarations: readonly HoverDeclaration[]): void {
  assert(hover === undefined, 'showHoverStyle: the last preview is gone first');
  const entries: HoverEntry[] = [];
  for (const element of elementsWithPath(path)) {
    if (entries.length >= HOVER_STYLE_LIMITS.elementsMax) {
      break; // Loop copies past the bound keep their own look; the selected one is among the first.
    }
    if (!hasInlineStyle(element)) {
      continue;
    }
    const hadStyle = element.hasAttribute('style');
    const before = declarations.map(({ property }) => ({
      property,
      value: element.style.getPropertyValue(property),
      priority: element.style.getPropertyPriority(property),
    }));
    for (const { property, value, important } of declarations) {
      element.style.setProperty(property, value, important ? 'important' : '');
    }
    const own = before.map((declared) => ({ ...declared, set: element.style.getPropertyValue(declared.property) }));
    entries.push({ element, own, hadStyle });
  }
  hover = { declarations, entries, settle: undefined };
}

// Puts each element's own inline declarations back, newest first, and forgets the preview. Idempotent.
function clearHoverStyle(): void {
  const shown = hover;
  hover = undefined;
  if (shown === undefined) {
    return;
  }
  for (let index = shown.entries.length - 1; index >= 0; index -= 1) {
    const entry = shown.entries[index];
    assert(entry !== undefined, 'clearHoverStyle: index within entries');
    putOwnStyleBack(entry);
  }
}

function putOwnStyleBack(entry: HoverEntry): void {
  for (let index = entry.own.length - 1; index >= 0; index -= 1) {
    const own = entry.own[index];
    assert(own !== undefined, 'putOwnStyleBack: index within declarations');
    // A render can write the style while the preview is on: its value stands, not the one from before.
    if (entry.element.style.getPropertyValue(own.property) !== own.set) {
      continue;
    }
    if (own.value === '') {
      entry.element.style.removeProperty(own.property);
    } else {
      entry.element.style.setProperty(own.property, own.value, own.priority);
    }
  }
  if (!entry.hadStyle) {
    if (entry.element.style.length === 0) {
      entry.element.removeAttribute('style');
    }
  }
}

// A pick is being saved: the preview stays until the page shows the same thing without it.
function settleHoverStyle(): void {
  const shown = hover;
  if (shown === undefined) {
    return;
  }
  if (shown.settle !== undefined) {
    return; // Already settling: the first settle's wanted values stand.
  }
  const wanted = shown.entries.map((entry) => computedOf(entry, shown.declarations));
  hover = { ...shown, settle: { framesWaited: 0, wanted } };
  scheduleHoverFrame();
}

function scheduleHoverFrame(): void {
  if (hoverFrameScheduled) {
    return;
  }
  hoverFrameScheduled = true;
  requestAnimationFrame(hoverFrame);
}

// Once per frame, before paint: take the preview off and read what the page computes. Where it is
// what the preview showed, the save has landed and the preview is gone; where not, it goes back on
// within the same task, so no frame paints the old value. The window bounds a save that never lands.
function hoverFrame(): void {
  hoverFrameScheduled = false;
  const shown = hover;
  if (shown === undefined) {
    return;
  }
  const settle = shown.settle;
  if (settle === undefined) {
    return; // Cleared or shown again since the frame was asked for.
  }
  let agrees = true;
  for (let index = 0; index < shown.entries.length; index += 1) {
    const entry = shown.entries[index];
    assert(entry !== undefined, 'hoverFrame: index within entries');
    putOwnStyleBack(entry);
    const now = computedOf(entry, shown.declarations);
    if (now.join('\n') !== (settle.wanted[index] ?? []).join('\n')) {
      agrees = false;
    }
  }
  if (agrees) {
    hover = undefined;
    return;
  }
  if (settle.framesWaited + 1 >= HOVER_STYLE_LIMITS.settleFramesMax) {
    hover = undefined; // The save never showed: the page's own value, as a failed rule save does.
    return;
  }
  for (const entry of shown.entries) {
    for (const { property, value, important } of shown.declarations) {
      entry.element.style.setProperty(property, value, important ? 'important' : '');
    }
  }
  hover = { ...shown, settle: { ...settle, framesWaited: settle.framesWaited + 1 } };
  scheduleHoverFrame();
}

function computedOf(entry: HoverEntry, declarations: readonly HoverDeclaration[]): readonly string[] {
  const view = entry.element.ownerDocument.defaultView;
  if (view === null) {
    return [];
  }
  const style = view.getComputedStyle(entry.element);
  return declarations.map(({ property }) => style.getPropertyValue(property));
}

function hasInlineStyle(element: Element): element is ElementCSSInlineStyle & Element {
  return 'style' in element && element.style instanceof Object && 'setProperty' in element.style;
}

/** The elements a hover preview is set on now: for tests, which check that `clear` leaves none. */
export function hoverStyleCount(): number {
  return hover?.entries.length ?? 0;
}

/** How many previews are held: for tests, which check that nothing outlives its window. */
export function liveRuleCount(): number {
  return overrides.size;
}

// Full: the oldest edit is the one least likely still under a finger, and its rules get their own values back.
function makeRoom(): void {
  if (overrides.size < LIVE_RULE_LIMITS.entriesMax) {
    return;
  }
  const [oldestKey, oldest] = overrides.entries().next().value ?? [];
  assert(oldestKey !== undefined, 'makeRoom: a full map has an oldest entry');
  assert(oldest !== undefined, 'makeRoom: the oldest entry has a value');
  restore(oldestKey, oldest.rule.property);
  overrides.delete(oldestKey);
}

// Shows a preview: on the rules the page has, or, where it has none, on one put where the save will put it.
function show(key: string, { rule, edit, create }: Override): void {
  if (create === undefined) {
    patch(key, rule, edit);
    return;
  }
  // A rule split out of a group is a new rule even when the page has another of the same selector.
  if (create.after === undefined) {
    const found = matchingRules(document, rule);
    if (found.ok && reached(found.value, create)) {
      dropCreated(key);
      patch(key, rule, edit);
      return;
    }
  }
  const shown = createdByKey.get(key);
  if (shown !== undefined) {
    if (attached(shown.rule)) {
      write(shown.rule, rule.property, edit);
      return;
    }
    dropCreated(key); // It went with a sheet the page replaced.
  }
  const created = createRule(rule, create, creationPlace(rule, create));
  if (created === undefined) {
    return; // A selector the browser refuses: the save shows it, if it shows at all.
  }
  write(created.rule, rule.property, edit);
  createdByKey.set(key, created);
}

function dropCreated(key: string): void {
  const created = createdByKey.get(key);
  if (created !== undefined) {
    removeCreatedRule(created);
    createdByKey.delete(key);
  }
}

// Where on the page a rule of `create` goes: its block's sheet when the page has it, the grouped rule it is
// split from, and the scope the block compiles with.
function creationPlace(target: LiveRuleTarget, create: LiveRuleCreation): Parameters<typeof createRule>[2] {
  const sheets = sheetsOf(document, (sheetPath) => sheetPathIsSource(sheetPath, target.source));
  const block = sheets.find(({ sheetPath }) => sheetBlockOf(sheetPath) === create.block);
  let after: CSSStyleRule | undefined = undefined;
  if (create.after !== undefined) {
    const group = matchingRules(document, { ...target, selector: create.after });
    after = group.ok ? group.value.at(-1) : undefined;
  }
  return {
    sheet: block?.sheet,
    after,
    scope: create.compiled === 'scoped' ? scopeOnPage([...(block === undefined ? [] : [block]), ...sheets], create.path) : undefined,
  };
}

// The file's scope as the page spells it: from any of its scoped sheets, else off the selected element when it
// carries exactly one. Undefined when nothing on the page is scoped to the file yet.
function scopeOnPage(sheets: readonly { readonly sheet: CSSStyleSheet; readonly sheetPath: string }[], path: string): string | undefined {
  for (const { sheet, sheetPath } of sheets) {
    const index = sheetIndex(sheet, sheetPath);
    if (index?.kind === 'indexed' && index.scopeText !== undefined) {
      return index.scopeText;
    }
  }
  const [element] = elementsWithPath(path);
  const scopes = element?.getAttributeNames().filter((name) => name.startsWith('data-astro-cid-')) ?? [];
  return scopes.length === 1 ? `[${scopes[0]}]` : undefined;
}

// A held preview outlives the sheet it was set on: the page swaps a sheet mid-drag when an earlier save renders,
// and a patch of the page can take a rule of ours out of <head>. Told of the swap by the DOM, before the frame
// paints, each preview is shown again; the observer goes with the last preview.
let sheetWatch: MutationObserver | undefined = undefined;

function watchSheets(): void {
  if (sheetWatch !== undefined) {
    return;
  }
  sheetWatch = new MutationObserver(() => {
    if (overrides.size === 0) {
      sheetWatch?.disconnect();
      sheetWatch = undefined;
      return;
    }
    for (const [key, override] of overrides) {
      if (override.until === undefined) {
        show(key, override); // A released preview is the settle loop's, which knows what the save wrote.
      }
    }
  });
  sheetWatch.observe(document.head, { childList: true, subtree: true, characterData: true });
}

// Sets `edit` on every matching rule, recording each rule's own value the first time it is touched.
function patch(key: string, target: LiveRuleTarget, edit: LiveRuleEdit): void {
  const patches = [...livePatches(key)];
  const found = matchingRules(document, target);
  if (!found.ok) {
    reportOnce(found.error);
    return;
  }
  for (const rule of found.value) {
    if (!patches.some((entry) => entry.rule === rule)) {
      if (patches.length < LIVE_RULE_LIMITS.patchesMax) {
        patches.push({ rule, value: rule.style.getPropertyValue(target.property), priority: rule.style.getPropertyPriority(target.property) });
      } else {
        continue; // Unrecorded rules are never written: every change here must be restorable.
      }
    }
    write(rule, target.property, edit);
  }
  assert(patches.length <= LIVE_RULE_LIMITS.patchesMax, 'patch: patches stay bounded');
  setPatches(key, patches);
}

// Puts back what each still-attached rule held, newest first, takes a rule of ours away, and forgets both.
function restore(key: string, property: string): void {
  dropCreated(key);
  const patches = livePatches(key);
  for (let index = patches.length - 1; index >= 0; index -= 1) {
    const entry = patches[index];
    assert(entry !== undefined, 'restore: index within patches');
    if (entry.value === '') {
      entry.rule.style.removeProperty(property);
    } else {
      entry.rule.style.setProperty(property, entry.value, entry.priority);
    }
  }
  patchesByKey.delete(key);
}

// The patches of `key` whose rules are still on the page; the rest went with their sheets.
function livePatches(key: string): readonly Patch[] {
  const patches = patchesByKey.get(key) ?? [];
  const live = patches.filter((entry) => attached(entry.rule));
  setPatches(key, live);
  return live;
}

function setPatches(key: string, patches: readonly Patch[]): void {
  if (patches.length === 0) {
    patchesByKey.delete(key);
  } else {
    patchesByKey.set(key, patches);
  }
}

function write(rule: CSSStyleRule, property: string, edit: LiveRuleEdit): void {
  switch (edit.kind) {
    case 'value':
      rule.style.setProperty(property, edit.value, edit.important ? 'important' : '');
      return;
    case 'removed':
      rule.style.removeProperty(property);
      return;
    default: {
      const exhaustive: never = edit;
      return exhaustive;
    }
  }
}

// A rule still in the document: its sheet is the one its owner element shows. Replacing a
// <style>'s text gives the element a new sheet and detaches the old one with its rules.
function attached(rule: CSSStyleRule): boolean {
  const sheet = rule.parentStyleSheet;
  if (sheet === null) {
    return false;
  }
  const owner = sheet.ownerNode;
  if (owner === null) {
    return false;
  }
  if (!owner.isConnected) {
    return false;
  }
  return 'sheet' in owner && owner.sheet === sheet;
}

// ───────────────────────────── Settling ─────────────────────────────

function scheduleSettle(): void {
  if (settleScheduled) {
    return;
  }
  settleScheduled = true;
  requestAnimationFrame(settle);
}

// Each released preview is checked once per frame, before the frame paints. It goes when every
// matching rule is the page's own (none patched) and holds the written value. Until then, a
// fresh sheet that does not hold it yet (an older save's render) is patched again, so the swap
// never shows the old value; and once the window is spent, the page's own values come back.
function settle(): void {
  settleScheduled = false;
  for (const [key, override] of [...overrides]) {
    const until = override.until;
    if (until === undefined) {
      continue;
    }
    const patches = livePatches(key);
    const found = matchingRules(document, override.rule);
    const rules = found.ok ? found.value : [];
    if (patches.length === 0) {
      if (settled(rules, { ...override, until })) {
        dropCreated(key);
        overrides.delete(key); // Settled, or the rule is gone: nothing of ours is left on the page.
        continue;
      }
    }
    if (override.framesWaited + 1 >= LIVE_RULE_LIMITS.settleFramesMax) {
      restore(key, override.rule.property);
      overrides.delete(key);
      continue;
    }
    const waiting = { ...override, edit: until, framesWaited: override.framesWaited + 1 };
    overrides.set(key, waiting);
    show(key, waiting);
  }
  if ([...overrides.values()].some((override) => override.until !== undefined)) {
    scheduleSettle();
  }
}

// Whether the page's own rules show the save. A rule the save created has to be there first, and to reach the
// element: its stylesheet and the class it needs arrive as two changes, and letting go between them would show
// the element without the style for a frame.
function settled(rules: readonly CSSStyleRule[], override: Override & { readonly until: LiveRuleEdit }): boolean {
  const holding = rules.filter((rule) => holds(rule, override.rule.property, override.until));
  if (override.create === undefined) {
    return holding.length === rules.length;
  }
  return reached(holding, override.create);
}

// Whether `rules` are on the page and style the element a creation is for. A rule whose class the save adds
// reaches it only once that class is there.
function reached(rules: readonly CSSStyleRule[], create: LiveRuleCreation): boolean {
  if (rules.length === 0) {
    return false;
  }
  if (create.subject === 'selector') {
    return true;
  }
  return elementsWithPath(create.path).every((element) => rules.some((rule) => element.matches(rule.selectorText)));
}

// Whether a rule the page itself wrote already holds `edit`, compared in the browser's own
// serialization (`#F00` and `rgb(255, 0, 0)` are the same color).
function holds(rule: CSSStyleRule, property: string, edit: LiveRuleEdit): boolean {
  const value = rule.style.getPropertyValue(property);
  switch (edit.kind) {
    case 'removed':
      return value === '';
    case 'value': {
      if (value !== canonicalValue(property, edit.value)) {
        return false;
      }
      return (rule.style.getPropertyPriority(property) === 'important') === edit.important;
    }
    default: {
      const exhaustive: never = edit;
      return exhaustive;
    }
  }
}

let scratch: CSSStyleDeclaration | undefined = undefined;

function canonicalValue(property: string, value: string): string {
  scratch ??= document.createElement('div').style;
  scratch.removeProperty(property);
  scratch.setProperty(property, value);
  const canonical = scratch.getPropertyValue(property);
  scratch.removeProperty(property);
  return canonical === '' ? value.trim() : canonical;
}

// ───────────────────────────── Finding rules ─────────────────────────────

const reported = new WeakSet<CSSStyleSheet>();
const problems: LiveRuleProblem[] = [];

// A sheet too large to index is skipped, loudly: once per sheet in the console, and in
// `liveRuleProblems` for tests. The save still shows the edit, at the old speed.
function reportOnce(problem: LiveRuleProblem & { readonly sheet: CSSStyleSheet }): void {
  if (reported.has(problem.sheet)) {
    return;
  }
  reported.add(problem.sheet);
  if (problems.length < LIVE_RULE_LIMITS.entriesMax) {
    problems.push({ code: problem.code, message: problem.message });
  }
  console.warn(`Stacki live rule preview: ${problem.message}`);
}

/** The problems reported so far, oldest first. */
export function liveRuleProblems(): readonly LiveRuleProblem[] {
  return problems;
}

/**
 * The rules `target` names in `page`: style rules in the stylesheets compiled from its source
 * file, under the same conditions, with the same selector. A sheet over `sheetRulesMax` rules
 * is an error rather than a partial answer, which would silently miss rules.
 */
export function matchingRules(page: Document, target: LiveRuleTarget): Result<readonly CSSStyleRule[], LiveRuleProblem & { readonly sheet: CSSStyleSheet }> {
  const context = target.context.filter(isConditionAtRule).map(normalizeAtRule).join('\n');
  const wanted = sourceSelectorKey(target.selector);
  const rules: CSSStyleRule[] = [];
  const own = sheetsOf(page, (sheetPath) => sheetPathIsSource(sheetPath, target.source));
  // A stylesheet another one imports (`@import "./patterns.css" layer(patterns)` in global.css) is
  // not on the page as itself: Vite inlines it into the importing sheet, whose path is the importer's.
  // Its rules are then looked for in the page's other plain stylesheets, and a preview is shown only
  // when exactly one rule there fits, so a selector two files share is never previewed on the wrong one.
  const imported = own.length === 0 && isPlainStylesheet(target.source);
  const sheets = imported ? sheetsOf(page, (sheetPath) => isPlainStylesheet(sheetPath)) : own;
  for (const { sheet, sheetPath } of sheets) {
    const index = sheetIndex(sheet, sheetPath);
    if (index === undefined) {
      continue;
    }
    if (index.kind === 'over-cap') {
      const message = `${target.source} has more than ${LIVE_RULE_LIMITS.sheetRulesMax} rules in one stylesheet; edits show once saved.`;
      return err({ code: 'rules-over-cap', message, sheet });
    }
    const scope = index.scoped ? wanted.scope : 'global';
    for (const rule of index.rules.get(indexKey(context, scope, wanted.selector)) ?? []) {
      if (rule.parentStyleSheet === sheet) {
        rules.push(rule); // A rule deleted through the CSSOM since indexing has no sheet.
      }
    }
  }
  assert(rules.length <= LIVE_RULE_LIMITS.sheetRulesMax, 'matchingRules: bounded by the index');
  if (imported) {
    return ok(rules.length === 1 ? rules : []);
  }
  return ok(rules);
}

// The page's stylesheets with a path `accepts`, in document order. Bounded by the page's own list.
function sheetsOf(page: Document, accepts: (sheetPath: string) => boolean): readonly { readonly sheet: CSSStyleSheet; readonly sheetPath: string }[] {
  const found: { readonly sheet: CSSStyleSheet; readonly sheetPath: string }[] = [];
  for (let sheetAt = 0; sheetAt < page.styleSheets.length; sheetAt += 1) {
    const sheet = page.styleSheets.item(sheetAt);
    if (sheet === null) {
      continue;
    }
    const sheetPath = sheetPathOf(sheet);
    if (sheetPath === undefined) {
      continue;
    }
    if (accepts(sheetPath)) {
      found.push({ sheet, sheetPath });
    }
  }
  assert(found.length <= page.styleSheets.length, 'sheetsOf: a subset of the page sheets');
  return found;
}

// A stylesheet file of its own (`.css`, `.scss`, …), not a block compiled from an .astro file.
function isPlainStylesheet(path: string): boolean {
  const queryAt = path.indexOf('?');
  const file = queryAt < 0 ? path : path.slice(0, queryAt);
  return /\.(?:css|scss|sass|less|styl|pcss|postcss)$/i.test(file);
}

// The file a stylesheet was compiled from: Vite's id for a dev <style>, or a link's path.
function sheetPathOf(sheet: CSSStyleSheet): string | undefined {
  const owner = sheet.ownerNode;
  if (owner === null || !('getAttribute' in owner)) {
    return undefined;
  }
  const devId = owner.getAttribute('data-vite-dev-id');
  if (devId !== null) {
    return devId;
  }
  if (sheet.href === null) {
    return undefined;
  }
  try {
    return decodeURIComponent(new URL(sheet.href).pathname);
  } catch {
    return undefined; // A malformed href names no file of the project.
  }
}

// ───────────────────────────── The index ─────────────────────────────

// Rules indexed by context and selector, per stylesheet. A scrub sends a message per tick;
// walking every rule of every sheet and normalizing each selector per tick costs time in
// proportion to the whole site's CSS. The index is built once per sheet object and kept in
// a WeakMap: replacing a <style>'s text (a save landing, Vite's hot update) gives it a new
// sheet object, so a stale index is never consulted and the old one is collected with its
// sheet. Rules added later through the CSSOM (insertRule) are not seen until the sheet is
// replaced; the save then shows them at the old speed.
type SheetIndex =
  | { readonly kind: 'indexed'; readonly scoped: boolean; readonly scopeText: string | undefined; readonly rules: ReadonlyMap<string, readonly CSSStyleRule[]> }
  | { readonly kind: 'over-cap' };

const indexes = new WeakMap<CSSStyleSheet, SheetIndex>();

function indexKey(context: string, scope: 'scoped' | 'global', selector: string): string {
  return `${context}\n\n${scope}\n${selector}`;
}

function sheetIndex(sheet: CSSStyleSheet, sheetPath: string): SheetIndex | undefined {
  const known = indexes.get(sheet);
  if (known !== undefined) {
    return known;
  }
  let list: CSSRuleList;
  try {
    list = sheet.cssRules;
  } catch {
    return undefined; // A cross-origin sheet cannot be read, and holds none of the project's rules.
  }
  const collected = collectStyleRules(list);
  if (collected === undefined) {
    indexes.set(sheet, { kind: 'over-cap' });
    return { kind: 'over-cap' };
  }
  // Only a block compiled from an .astro file has a scope of its own. In a plain stylesheet a
  // scope attribute is something the author wrote, and stays part of the selector.
  const ownScope = sheetPathIsAstroStyle(sheetPath) ? sheetScopeOf(collected.map((entry) => entry.rule.selectorText)) : undefined;
  const index = buildIndex(collected, ownScope);
  indexes.set(sheet, index);
  return index;
}

interface Collected {
  readonly rule: CSSStyleRule;
  readonly context: string;
}

// Iterative, bounded by sheetRulesMax visits and contextMax depth. Descends only into the
// at-rules that wrap rules without changing what they match (@media, @supports, @container,
// @layer); a rule nested in another style rule is resolved differently in source and is left
// to the save. Undefined when the sheet has more rules than the cap.
function collectStyleRules(list: CSSRuleList): readonly Collected[] | undefined {
  const collected: Collected[] = [];
  const pending: { readonly rules: CSSRuleList; readonly chain: readonly string[] }[] = [{ rules: list, chain: [] }];
  let visited = 0;
  while (pending.length > 0) {
    const entry = pending.pop();
    assert(entry !== undefined, 'collectStyleRules: stack underflow');
    for (let ruleAt = 0; ruleAt < entry.rules.length; ruleAt += 1) {
      const rule = entry.rules.item(ruleAt);
      if (rule === null) {
        continue;
      }
      visited += 1;
      if (visited > LIVE_RULE_LIMITS.sheetRulesMax) {
        return undefined;
      }
      if (isCreatedRule(rule)) {
        continue; // A preview of ours, not a rule the page wrote.
      }
      if (isStyleRule(rule)) {
        collected.push({ rule, context: entry.chain.join('\n') });
        continue;
      }
      const prelude = groupingPrelude(rule);
      if (prelude === undefined) {
        continue;
      }
      if (!(rule instanceof CSSGroupingRule)) {
        continue;
      }
      if (entry.chain.length < LIVE_RULE_LIMITS.contextMax) {
        const chain = isConditionAtRule(prelude) ? [...entry.chain, normalizeAtRule(prelude)] : entry.chain;
        pending.push({ rules: rule.cssRules, chain });
      }
    }
  }
  assert(visited <= LIVE_RULE_LIMITS.sheetRulesMax, 'collectStyleRules: visits stay under the cap');
  return collected;
}

function buildIndex(collected: readonly Collected[], ownScope: string | undefined): SheetIndex {
  const rules = new Map<string, CSSStyleRule[]>();
  for (const entry of collected) {
    const key = selectorKeyOf(entry.rule.selectorText, ownScope);
    const indexed = indexKey(entry.context, key.scope, key.selector);
    const bucket = rules.get(indexed);
    if (bucket === undefined) {
      rules.set(indexed, [entry.rule]);
    } else {
      bucket.push(entry.rule);
    }
  }
  assert(rules.size <= collected.length, 'buildIndex: one key per rule at most');
  const scopeText = ownScope === undefined ? undefined : collected.map((entry) => scopeTextOf(entry.rule.selectorText)).find((text) => text !== undefined);
  return { kind: 'indexed', scoped: ownScope !== undefined, scopeText, rules };
}

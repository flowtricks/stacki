// The panel's winner, checked against the page's own.
//
// The panel reads the project's CSS and ranks it (cascadeResolve.ts). That reading can miss what
// the browser knows: which stylesheet loads first, a rule its parser could not place, a value set
// by script. So after ranking, the canvas is asked which declaration it actually applies
// (shared/properties/cascadeOrigin.ts) and each property is settled one of three ways:
//   confirmed: the browser's winner is the listed winner (or says the same value): nothing changes;
//   corrected: the browser's winner is another listed rule: that rule is crowned, the document
//              order the browser reports replaces the guess, and every loser says why it lost;
//   unlisted:  no listed rule explains the browser's winner: the used value gets a row of its own
//              ("source not listed") and no listed rule is crowned, because a badge on a rule that
//              does not produce the used value is a lie.
// Two things say a listed rule is the browser's winner. Its value: both spelled by one parser
// (declaredValue.ts), because the browser never answers with the text the file holds. Or its place:
// the only listed rule and the only page rule with that selector in that file are the same rule,
// whatever each says. A preprocessor (`$brand`), a rewritten address or an edit still on its way to the
// page changes the value and not which rule wins, and "overridden" is a claim that ANOTHER rule wins.
// Only the resting state of the element in the base context is checked: the browser answers for
// the element as it renders now, not for a hover state or a ::before box.

import { assert } from '../../../../shared/core/assert';
import type { CascadeOrigin, CascadeProperty } from '../../../../shared/properties/cascadeOrigin';
import { compareCascade } from './cascade';
import { explainLoss } from './cascadeResolve';
import type { Contributor, ResolvedProp, ResolvedStyle } from './resolved';
import { createDeclaredValues, type DeclaredValues } from './declaredValue';
import { selectorListMembers } from './selectors';

/** How one property was settled against the browser. */
export type TruthVerdict = 'confirmed' | 'corrected' | 'unlisted';

// The scope Astro adds to a compiled selector, which no source writes: `[data-astro-cid-x]` or `:where(.astro-x)`.
const ASTRO_SCOPE = /\[data-astro-cid-[a-z0-9]+(?:=(?:""|''))?\]|:where\(\.astro-[a-z0-9]+\)/gi;

// A selector spelled one way: the browser serializes `[a=b]` as `[a="b"]` and puts one space around combinators.
export function normalizeSelectorText(text: string): string {
  return text
    .replace(ASTRO_SCOPE, '')
    .replace(/['"]/g, '')
    .replace(/\s*([>+~])\s*/g, ' $1 ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Whether a listed selector is one the browser's rule names (a rule's selector list holds it). */
export function sameSelector(listed: string, browser: string): boolean {
  const wanted = normalizeSelectorText(listed);
  return selectorListMembers(browser).some((member) => normalizeSelectorText(member.text) === wanted) || normalizeSelectorText(browser) === wanted;
}

// Whether a listed declaration says what the browser's rule says, alone or read with its whole block.
function saysSame(prop: string, contributor: Contributor, origin: CascadeOrigin, values: DeclaredValues): boolean {
  if (origin.value !== '' && values.same(prop, contributor.value, origin.value)) {
    return true;
  }
  const held = contributor.block === undefined ? undefined : values.heldBy(contributor.block, prop);
  if (held === undefined) {
    return false;
  }
  // Both '' is a longhand each side sets through a shorthand holding a `var()`.
  return held === origin.value || (held !== '' && values.same(prop, held, origin.value));
}

function explains(prop: string, contributor: Contributor, origin: CascadeOrigin, values: DeclaredValues): boolean {
  if (contributor.important !== origin.important) {
    return false;
  }
  if (origin.selector === 'style') {
    return contributor.origin === 'inline' && saysSame(prop, contributor, origin, values);
  }
  if (contributor.origin !== 'embed' || !sameSelector(contributor.selectorText, origin.selector)) {
    return false;
  }
  return saysSame(prop, contributor, origin, values) || values.sameServed(prop, contributor.value, origin.value);
}

// The file an embed's key names (webflow.ts styleSources): `file:<path>`, `astro:<path>` or `node:<path>:<node>`.
function fileOfKey(embedKey: string): string | undefined {
  const match = /^(?:file|astro):(.+)$/s.exec(embedKey) ?? /^node:(.+):[^:]*$/s.exec(embedKey);
  return match?.[1]?.replace(/\\/g, '/');
}

// A sheet's file as the browser names it, without the query of an Astro style block and its percent-encoding.
function sheetFile(file: string): string {
  const path = file.replace(/[?#].*$/, '').replace(/\\/g, '/');
  try {
    return decodeURIComponent(path);
  } catch {
    return path; // A plain path holding a `%` of its own.
  }
}

// Whether the browser's sheet is the listed file: the same path, or the one path ending in the other from
// the root the dev server serves (`/src/a.css`, or `public/a.css` as `/a.css`; a project-relative listing).
function sameFile(embedKey: string | undefined, file: string | undefined): boolean {
  const listed = embedKey === undefined ? undefined : fileOfKey(embedKey);
  if (listed === undefined || file === undefined) {
    return false;
  }
  const served = sheetFile(file);
  if (served === listed || served === `/${listed}`) {
    return true;
  }
  if (listed.endsWith(`/public${served}`)) {
    return true;
  }
  if (served.startsWith('/src/')) {
    return listed.endsWith(served);
  }
  return !listed.startsWith('/') && listed.startsWith('src/') && served.endsWith(`/${listed}`);
}

// The listed rule that is the browser's winner by its place alone. Proven only when there is nothing to
// confuse it with: one listed and one page rule with the selector, the file and the importance. A winner
// inside a condition is another rule than any listed here, because only the base context is checked, and
// the `style` attribute has no place of its own: a script may have written it.
function soleRule(contributors: readonly Contributor[], truth: CascadeProperty): Contributor | undefined {
  const winner = truth.winner;
  if (winner === undefined || winner.selector === 'style' || winner.conditions.length > 0) {
    return undefined;
  }
  const listed = contributors.filter(
    (contributor) =>
      contributor.origin === 'embed' &&
      contributor.important === winner.important &&
      sameSelector(contributor.selectorText, winner.selector) &&
      sameFile(contributor.embedKey, winner.file),
  );
  const onPage = truth.candidates.filter(
    (candidate) =>
      candidate.conditions.length === 0 &&
      candidate.important === winner.important &&
      candidate.file === winner.file &&
      normalizeSelectorText(candidate.selector) === normalizeSelectorText(winner.selector),
  );
  return listed.length === 1 && onPage.length === 1 ? listed[0] : undefined;
}

// The listed contributor for each browser candidate, each used once, in the browser's document order.
function mapCandidates(
  prop: string,
  contributors: readonly Contributor[],
  candidates: readonly CascadeOrigin[],
  values: DeclaredValues,
): Map<CascadeOrigin, Contributor> {
  const taken = new Set<Contributor>();
  const mapped = new Map<CascadeOrigin, Contributor>();
  for (const candidate of candidates) {
    // Equal text pairs up in order: the browser's n-th such declaration is the n-th listed one.
    const match = [...contributors]
      .sort((left, right) => left.order - right.order)
      .find((contributor) => !taken.has(contributor) && explains(prop, contributor, candidate, values));
    if (match !== undefined) {
      taken.add(match);
      mapped.set(candidate, match);
    }
  }
  assert(mapped.size <= candidates.length, 'mapCandidates: no candidate maps twice');
  return mapped;
}

function describeConditions(origin: CascadeOrigin): string | undefined {
  return origin.conditions.length === 0 ? undefined : origin.conditions.join(' › ');
}

// The row for a used value no listed rule explains.
function usedValueContributor(prop: string, truth: CascadeProperty): Contributor {
  const origin = truth.winner;
  const condition = origin === undefined ? undefined : describeConditions(origin);
  return {
    selectorText: origin?.selector ?? '',
    ...(condition === undefined ? {} : { display: condition }),
    value: truth.used,
    important: origin?.important ?? false,
    specificity: [0, 0, 0],
    order: Number.MAX_SAFE_INTEGER,
    ruleId: `browser:${prop}`,
    origin: 'browser',
    isSelected: false,
    winning: true,
    complexOnly: false,
  };
}

function settle(
  prop: string,
  resolved: ResolvedProp,
  truth: CascadeProperty,
  values: DeclaredValues,
): { readonly next: ResolvedProp; readonly verdict: TruthVerdict } {
  const browserWinner = truth.winner;
  if (browserWinner === undefined) {
    return { next: resolved, verdict: 'confirmed' };
  }
  const mapped = mapCandidates(prop, resolved.contributors, truth.candidates, values);
  // The winner arrives as a copy of its candidate, so it is found by its place in the document.
  const placed = [...mapped].find(([candidate]) => candidate.order === browserWinner.order && candidate.selector === browserWinner.selector)?.[1];
  const crowned =
    placed ?? resolved.contributors.find((contributor) => explains(prop, contributor, browserWinner, values)) ?? soleRule(resolved.contributors, truth);
  if (crowned === undefined) {
    // The listed winner may still say the browser's value (a rule the matcher could not tie to the browser's text).
    if (browserWinner.value !== '' && resolved.winner.important === browserWinner.important && saysSame(prop, resolved.winner, browserWinner, values)) {
      return { next: resolved, verdict: 'confirmed' };
    }
    const used = usedValueContributor(prop, truth);
    const losers = resolved.contributors.map((contributor) => ({ ...contributor, winning: false, lossReason: 'other' as const }));
    const contributors = [used, ...losers];
    return { next: { ...resolved, winner: used, overridden: resolved.selectedValue !== undefined, contributors }, verdict: 'unlisted' };
  }
  // The browser's document order replaces the panel's guess for every rule it could place.
  const ordered = resolved.contributors.map((contributor) => {
    const hit = [...mapped.entries()].find(([, listed]) => listed === contributor);
    return hit === undefined ? { ...contributor } : { ...contributor, order: hit[0].order };
  });
  const winner = ordered.find(
    (contributor) => contributor.ruleId === crowned.ruleId && contributor.origin === crowned.origin && contributor.selectorText === crowned.selectorText,
  );
  assert(winner !== undefined, 'settle: the crowned rule is among the contributors');
  const rest = ordered.filter((contributor) => contributor !== winner).sort((left, right) => compareCascade(left, right, left.order, right.order));
  const contributors = [
    { ...winner, winning: true },
    ...rest.map((contributor) => ({ ...contributor, winning: false, lossReason: explainLoss({ ...contributor }, { ...winner }) ?? ('other' as const) })),
  ];
  const first = contributors[0];
  assert(first !== undefined, 'settle: the winner leads');
  const editing = contributors.find((contributor) => contributor.editing === true);
  const verdict: TruthVerdict = first.ruleId === resolved.winner.ruleId && first.selectorText === resolved.winner.selectorText ? 'confirmed' : 'corrected';
  return { next: { ...resolved, winner: first, overridden: editing !== undefined && editing.ruleId !== first.ruleId, contributors }, verdict };
}

/**
 * The resolved style with each property the page answered for checked against its winner.
 * Properties the page did not answer for keep the panel's own reading.
 */
export function applyCascadeTruth(resolved: ResolvedStyle, truth: ReadonlyMap<string, CascadeProperty>): ResolvedStyle {
  if (truth.size === 0) {
    return resolved;
  }
  const props = new Map(resolved.props);
  const values = createDeclaredValues();
  let changed = false;
  for (const [prop, answer] of truth) {
    const current = props.get(prop);
    if (current !== undefined) {
      const { next } = settle(prop, current, answer, values);
      if (next !== current) {
        props.set(prop, next);
        changed = true;
      }
    }
  }
  assert(props.size === resolved.props.size, 'applyCascadeTruth: no property appears or vanishes');
  return changed ? { ...resolved, props } : resolved;
}

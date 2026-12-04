// Which redirect an address meets, and where following the redirects takes a visitor: the "Test an address" tool's
// answer, worked out without running a server. Both ways of writing a pattern are read: a host's (`/news/*` with
// `:splat`, `/posts/:slug`) and Astro's (`/posts/[slug]`, `/docs/[...path]`). A captured part is put into the new
// address where it names it. Matching follows the host's order: `_redirects` uses the first rule that matches;
// Astro's config prefers an exact address over a pattern, then the last entry. An address of any number of parts is
// matched (AGENTS.md rule 11), in time that grows with it; a visit is bounded by the list: past its length it has looped.
import { assert } from '../../core/assert';
import { PLATFORM_LIMITS } from '../../core/limits';

/** One part of a pattern: written as is, one part of the address, or the rest of it. */
type PatternPart =
  { readonly kind: 'literal'; readonly text: string } | { readonly kind: 'one'; readonly name: string } | { readonly kind: 'rest'; readonly name: string };

export interface MatchedRule {
  readonly from: string;
  readonly to: string;
  readonly status: number | undefined;
}

export interface TraceStep {
  /** The rule's position in the list. */
  readonly index: number;
  readonly from: string;
  readonly to: string;
  readonly status: number;
}

export type TraceEnd =
  | { readonly kind: 'page'; readonly address: string }
  | { readonly kind: 'external'; readonly address: string }
  | { readonly kind: 'missing'; readonly address: string }
  | { readonly kind: 'loop'; readonly address: string };

export interface Trace {
  readonly steps: readonly TraceStep[];
  readonly end: TraceEnd;
}

export interface TraceContext {
  /** Static page addresses. */
  readonly pages: readonly string[];
  /** Pages made from a pattern (`/blog/[slug]`): an address they could make counts as a page. */
  readonly routes: readonly string[];
  readonly winner: 'first' | 'last';
}

// Parts of one address: as many as an array holds.
const SEGMENTS_MAX = PLATFORM_LIMITS.arrayLengthMax;

/** An address as compared: without its query, hash or a closing slash (`/` stays `/`). */
export function comparable(address: string): string {
  const bare = address.replace(/[?#].*$/, '');
  return bare.length > 1 ? bare.replace(/\/+$/, '') : bare;
}

function partsOf(pattern: string): readonly PatternPart[] | undefined {
  const segments = comparable(pattern)
    .split('/')
    .filter((segment) => segment.length > 0);
  if (segments.length > SEGMENTS_MAX) {
    return undefined;
  }
  return segments.map((segment, index): PatternPart => {
    const last = index === segments.length - 1;
    if (last && segment === '*') {
      return { kind: 'rest', name: 'splat' };
    }
    const spread = /^\[\.\.\.([A-Za-z0-9_]+)\]$/.exec(segment);
    if (last && spread?.[1] !== undefined) {
      return { kind: 'rest', name: spread[1] };
    }
    const bracket = /^\[([A-Za-z0-9_]+)\]$/.exec(segment);
    if (bracket?.[1] !== undefined) {
      return { kind: 'one', name: bracket[1] };
    }
    const colon = /^:([A-Za-z0-9_]+)$/.exec(segment);
    if (colon?.[1] !== undefined) {
      return { kind: 'one', name: colon[1] };
    }
    return { kind: 'literal', text: segment };
  });
}

/** Whether an address is a pattern rather than one address. */
export function isPattern(address: string): boolean {
  return (partsOf(address) ?? []).some((part) => part.kind !== 'literal');
}

/** The parts of `address` that `pattern` captures, by name, or undefined when it does not match. */
export function matchAddress(pattern: string, address: string): ReadonlyMap<string, string> | undefined {
  const parts = partsOf(pattern);
  const segments = comparable(address)
    .split('/')
    .filter((segment) => segment.length > 0);
  if (parts === undefined || segments.length > SEGMENTS_MAX) {
    return undefined;
  }
  const captured = new Map<string, string>();
  for (const [index, part] of parts.entries()) {
    if (part.kind === 'rest') {
      assert(index === parts.length - 1, 'A rest part ends its pattern');
      captured.set(part.name, segments.slice(index).join('/'));
      return captured;
    }
    const segment = segments[index];
    if (segment === undefined) {
      return undefined;
    }
    if (part.kind === 'literal') {
      if (part.text !== segment) {
        return undefined;
      }
    } else {
      captured.set(part.name, segment);
    }
  }
  return segments.length === parts.length ? captured : undefined;
}

/** The new address with each captured part put where it is named (`:splat`, `:slug`, `[slug]`, `[...path]`). */
export function fillAddress(target: string, captured: ReadonlyMap<string, string>): string {
  const filled = target.replace(
    /\[\.\.\.([A-Za-z0-9_]+)\]|\[([A-Za-z0-9_]+)\]|:([A-Za-z0-9_]+)/g,
    (whole, spread: unknown, bracket: unknown, colon: unknown) => {
      const name = [spread, bracket, colon].find((each): each is string => typeof each === 'string');
      return name === undefined ? whole : (captured.get(name) ?? whole);
    },
  );
  // An empty rest leaves `/news/`: the same address as `/news`.
  return filled.replace(/([^:/])\/{2,}/g, '$1/');
}

function internal(address: string): boolean {
  return address.startsWith('/') && !address.startsWith('//');
}

/** The rule an address meets, by the host's own order, or undefined when none does. */
export function ruleFor(rules: readonly MatchedRule[], address: string, winner: 'first' | 'last'): { readonly index: number; readonly to: string } | undefined {
  const order = winner === 'first' ? rules.map((_, index) => index) : rules.map((_, index) => rules.length - 1 - index);
  let pattern: { readonly index: number; readonly to: string } | undefined;
  for (const index of order) {
    const rule = rules[index];
    assert(rule !== undefined, 'An index from the list names a rule');
    const captured = matchAddress(rule.from, address);
    if (captured === undefined) {
      continue;
    }
    const found = { index, to: fillAddress(rule.to, captured) };
    if (winner === 'first' || !isPattern(rule.from)) {
      return found;
    }
    pattern ??= found;
  }
  return pattern;
}

function isPage(address: string, context: TraceContext): boolean {
  const key = comparable(address);
  if (context.pages.some((page) => comparable(page) === key)) {
    return true;
  }
  return context.routes.some((route) => matchAddress(route, address) !== undefined);
}

/** Where a visitor who opens `address` ends up, through every redirect on the way. */
export function traceRedirects(rules: readonly MatchedRule[], address: string, context: TraceContext): Trace {
  assert(address.startsWith('/'), 'A traced address is a path on this site');
  const steps: TraceStep[] = [];
  const passed = new Set<string>();
  let current = address;
  // A visit that meets more redirects than the list holds has met one twice: bounded by the list itself.
  for (let step = 0; step <= rules.length; step += 1) {
    const key = comparable(current);
    if (passed.has(key)) {
      return { steps, end: { kind: 'loop', address: current } };
    }
    passed.add(key);
    const found = ruleFor(rules, current, context.winner);
    if (found === undefined) {
      return { steps, end: isPage(current, context) ? { kind: 'page', address: current } : { kind: 'missing', address: current } };
    }
    const rule = rules[found.index];
    assert(rule !== undefined, 'A found rule is in the list');
    steps.push({ index: found.index, from: current, to: found.to, status: rule.status ?? 301 });
    if (!internal(found.to)) {
      return { steps, end: { kind: 'external', address: found.to } };
    }
    current = found.to;
  }
  assert(false, 'A visit longer than the list has passed an address twice');
  return { steps, end: { kind: 'loop', address: current } };
}

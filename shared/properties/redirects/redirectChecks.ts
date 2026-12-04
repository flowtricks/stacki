// What may be wrong with a list of redirects, found without running anything: loops (an address that leads
// back to itself), chains (a redirect that lands on another redirect), the same old address twice, an old
// address that hides a real page, a new address with no page behind it, and old addresses whose ending slash
// or capital letters may stop them matching. Each problem names the rule it is about; the screen shows it as a
// short tag with the explanation in a tip. A list of any length is checked (AGENTS.md rule 11), in time that grows with
// the list: each address's chain is followed once and its answer kept.
import { assert } from '../../core/assert';

export const REDIRECT_PROBLEM_CODES = ['loop', 'chain', 'duplicate', 'page-hidden', 'no-page', 'slash', 'case'] as const;
export type RedirectProblemCode = (typeof REDIRECT_PROBLEM_CODES)[number];

export interface RedirectProblem {
  /** The rule's position in the list checked. */
  readonly index: number;
  readonly code: RedirectProblemCode;
  /** An address the problem points at: the rule it chains to, the other rule, the page. */
  readonly detail: string;
}

export interface CheckedRule {
  readonly from: string;
  readonly to: string;
}

export interface RedirectContext {
  /** The site's page addresses (static pages only); empty when they are not known. */
  readonly pages: readonly string[];
  /** Astro's `trailingSlash`, which decides whether an old address must end in a slash to match. */
  readonly trailingSlash: 'always' | 'never' | 'ignore';
  /** `_redirects` uses the first rule for an address; astro.config's object keeps the last. */
  readonly winner: 'first' | 'last';
}

/** An address as compared: without its query, hash or a closing slash (`/` stays `/`). */
export function comparable(address: string): string {
  const bare = address.replace(/[?#].*$/, '');
  return bare.length > 1 ? bare.replace(/\/+$/, '') : bare;
}

function hasPattern(address: string): boolean {
  return /[*:[\]]/.test(address);
}

function internal(address: string): boolean {
  return address.startsWith('/') && !address.startsWith('//');
}

// Whether following each old address leads round in a loop, for every address that decides a rule (`targets`).
// Each address is entered once: a walk stops at an address already answered, so the whole list costs one pass.
function loopingAddresses(targets: ReadonlyMap<string, number>, rules: readonly CheckedRule[]): ReadonlySet<string> {
  const looping = new Set<string>();
  const answered = new Set<string>();
  const nextOf = (key: string): string | undefined => {
    const rule = rules[targets.get(key) ?? -1];
    const to = rule !== undefined && internal(rule.to) ? comparable(rule.to) : undefined;
    return to !== undefined && targets.has(to) ? to : undefined;
  };
  for (const start of targets.keys()) {
    const path: string[] = [];
    const onPath = new Set<string>();
    let current: string | undefined = start;
    // Each step enters an address not yet answered nor on this path, so a walk takes at most one step per address.
    for (let step = 0; current !== undefined && !answered.has(current) && !onPath.has(current); step += 1) {
      assert(step <= targets.size, 'A walk enters each address once');
      path.push(current);
      onPath.add(current);
      current = nextOf(current);
    }
    // The walk came back to its own path, or reached an address that loops: everything on it loops.
    const loops = current !== undefined && (onPath.has(current) || looping.has(current));
    for (const key of path) {
      answered.add(key);
      if (loops) {
        looping.add(key);
      }
    }
  }
  assert(answered.size === targets.size, 'Every address is answered');
  return looping;
}

// Where following rule `start` leads: 'loop' when it comes back to an address already passed. A rule that decides its
// address has its answer already; a duplicate the host never uses is followed on its own, at most once per address.
function follow(start: number, targets: ReadonlyMap<string, number>, rules: readonly CheckedRule[], looping: ReadonlySet<string>): 'loop' | 'ends' {
  const first = rules[start];
  assert(first !== undefined, 'A followed rule is in the list');
  const own = comparable(first.from);
  if (targets.get(own) === start) {
    return looping.has(own) ? 'loop' : 'ends';
  }
  const passed = new Set<string>([own]);
  let to = internal(first.to) ? comparable(first.to) : undefined;
  for (let step = 0; to !== undefined && targets.has(to); step += 1) {
    assert(step <= targets.size, 'A chain passes each address once');
    if (passed.has(to) || looping.has(to)) {
      return 'loop';
    }
    passed.add(to);
    const rule = rules[targets.get(to) ?? -1];
    to = rule !== undefined && internal(rule.to) ? comparable(rule.to) : undefined;
  }
  return 'ends';
}

export function checkRedirects(rules: readonly CheckedRule[], context: RedirectContext): readonly RedirectProblem[] {
  assert(Number.isSafeInteger(rules.length), 'A checked list has a length');
  const problems: RedirectProblem[] = [];
  // The rule that decides each old address, by the host's own order.
  const targets = new Map<string, number>();
  const order = context.winner === 'first' ? rules.map((_, index) => index) : rules.map((_, index) => rules.length - 1 - index);
  for (const index of order) {
    const rule = rules[index];
    assert(rule !== undefined, 'An index from the list names a rule');
    const key = comparable(rule.from);
    const winner = targets.get(key);
    if (winner === undefined) {
      targets.set(key, index);
    } else {
      problems.push({ index, code: 'duplicate', detail: rules[winner]?.from ?? '' });
    }
  }
  const pages = new Set(context.pages.map(comparable));
  const looping = loopingAddresses(targets, rules);
  for (const [index, rule] of rules.entries()) {
    const from = comparable(rule.from);
    const to = internal(rule.to) ? comparable(rule.to) : undefined;
    if (follow(index, targets, rules, looping) === 'loop') {
      problems.push({ index, code: 'loop', detail: rule.to });
    } else if (to !== undefined && targets.has(to)) {
      const next = rules[targets.get(to) ?? -1];
      problems.push({ index, code: 'chain', detail: next?.to ?? '' });
    }
    if (pages.has(from)) {
      problems.push({ index, code: 'page-hidden', detail: rule.from });
    }
    if (to !== undefined && pages.size > 0 && !hasPattern(rule.to) && !pages.has(to) && !targets.has(to)) {
      problems.push({ index, code: 'no-page', detail: rule.to });
    }
    const slashed = rule.from.length > 1 && rule.from.replace(/[?#].*$/, '').endsWith('/');
    if (!hasPattern(rule.from) && rule.from !== '/') {
      if (context.trailingSlash === 'always' && !slashed) {
        problems.push({ index, code: 'slash', detail: `${rule.from}/` });
      } else if (context.trailingSlash === 'never' && slashed) {
        problems.push({ index, code: 'slash', detail: from });
      }
    }
    if (/[A-Z]/.test(rule.from.replace(/[?#].*$/, ''))) {
      problems.push({ index, code: 'case', detail: rule.from.toLowerCase() });
    }
  }
  return problems;
}

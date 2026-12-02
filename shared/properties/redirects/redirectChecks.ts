// What may be wrong with a list of redirects, found without running anything: loops (an address that leads
// back to itself), chains (a redirect that lands on another redirect), the same old address twice, an old
// address that hides a real page, a new address with no page behind it, and old addresses whose ending slash
// or capital letters may stop them matching. Each problem names the rule it is about; the screen shows it as a
// short tag with the explanation in a tip. Bounded: a chain is followed at most `chainStepsMax` steps.
import { assert } from '../../core/assert';
import { REDIRECT_LIMITS } from './redirectLimits';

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

// Where following `start` leads: 'loop' when it comes back to an address already passed.
function follow(start: number, targets: ReadonlyMap<string, number>, rules: readonly CheckedRule[]): 'loop' | 'ends' {
  const passed = new Set<string>();
  let current = rules[start];
  for (let step = 0; step < REDIRECT_LIMITS.chainStepsMax && current !== undefined; step += 1) {
    const from = comparable(current.from);
    if (passed.has(from)) {
      return 'loop';
    }
    passed.add(from);
    const next = internal(current.to) ? targets.get(comparable(current.to)) : undefined;
    if (next === undefined) {
      return 'ends';
    }
    current = rules[next];
  }
  // A chain longer than the bound is reported as a loop: it is never what anyone meant.
  return current === undefined ? 'ends' : 'loop';
}

export function checkRedirects(rules: readonly CheckedRule[], context: RedirectContext): readonly RedirectProblem[] {
  assert(rules.length <= REDIRECT_LIMITS.rulesMax, 'A checked list is bounded');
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
  for (const [index, rule] of rules.entries()) {
    if (problems.length >= REDIRECT_LIMITS.problemsMax) {
      break;
    }
    const from = comparable(rule.from);
    const to = internal(rule.to) ? comparable(rule.to) : undefined;
    if (follow(index, targets, rules) === 'loop') {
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
  return problems.slice(0, REDIRECT_LIMITS.problemsMax);
}

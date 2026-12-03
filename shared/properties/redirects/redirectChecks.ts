// What may be wrong with a list of redirects, found without running anything: loops (an address that leads
// back to itself), chains (a redirect that lands on another redirect), the same old address twice, an old
// address that hides a real page, a new address with no page behind it, and old addresses whose ending slash
// or capital letters may stop them matching. Each problem names the rule it is about; the screen shows it as a
// short tag with the explanation in a tip. Every rule is followed once, so a list of any length is checked in one pass.
import { assert } from '../../core/assert';
import { comparable, matchAddress } from './redirectMatch';

export { comparable } from './redirectMatch';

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
  /** Pages made from a pattern (`/blog/[slug]`): a new address one of them could make is not "no page". */
  readonly routes: readonly string[];
  /** Astro's `trailingSlash`, which decides whether an old address must end in a slash to match. */
  readonly trailingSlash: 'always' | 'never' | 'ignore';
  /** `_redirects` uses the first rule for an address; astro.config's object keeps the last. */
  readonly winner: 'first' | 'last';
}

function hasPattern(address: string): boolean {
  return /[*:[\]]/.test(address);
}

function internal(address: string): boolean {
  return address.startsWith('/') && !address.startsWith('//');
}

/** Where following a rule leads: round in a loop, or to the new address of the last redirect on the way. */
type Walk = { readonly kind: 'loop' } | { readonly kind: 'ends'; readonly end: string };

// Every rule's walk, in one pass over the list: each rule is followed once, and a walk that reaches a rule already
// worked out takes its answer, so a 40,000-rule list (or one long chain) costs one visit a rule, never a walk a rule.
// Iterative, with a path as long as the list at most: a walk that meets a rule still on its own path has looped.
function walks(rules: readonly CheckedRule[], targets: ReadonlyMap<string, number>): readonly Walk[] {
  const done: (Walk | undefined)[] = rules.map(() => undefined);
  const onPath = new Set<number>();
  const nextOf = (index: number): number | undefined => {
    const to = rules[index]?.to ?? '';
    return internal(to) ? targets.get(comparable(to)) : undefined;
  };
  for (const [first] of rules.entries()) {
    const path: number[] = [];
    let current: number | undefined = first;
    let found: Walk | undefined;
    while (current !== undefined && found === undefined) {
      const known: Walk | undefined = done[current];
      if (known !== undefined) {
        found = known;
      } else if (onPath.has(current)) {
        found = { kind: 'loop' };
      } else {
        onPath.add(current);
        path.push(current);
        assert(path.length <= rules.length, 'A walk visits each rule at most once');
        current = nextOf(current);
      }
    }
    // The last rule on the path is the one that leaves the list (or reaches an answer); each before it inherits.
    // Every rule on the path ends where the walk ended (or loops with it).
    const answer: Walk = found ?? { kind: 'ends', end: rules[path[path.length - 1] ?? first]?.to ?? '' };
    for (let step = path.length - 1; step >= 0; step -= 1) {
      const index = path[step];
      assert(index !== undefined, 'A path step names a rule');
      done[index] = answer;
      onPath.delete(index);
    }
  }
  return done.map((walk) => {
    assert(walk !== undefined, 'Every rule was walked');
    return walk;
  });
}

function madeByRoute(address: string, routes: readonly string[]): boolean {
  return routes.some((route) => matchAddress(route, address) !== undefined);
}

export function checkRedirects(rules: readonly CheckedRule[], context: RedirectContext): readonly RedirectProblem[] {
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
  const walked = walks(rules, targets);
  for (const [index, rule] of rules.entries()) {
    const from = comparable(rule.from);
    const to = internal(rule.to) ? comparable(rule.to) : undefined;
    const walk = walked[index];
    assert(walk !== undefined, 'Every rule was walked');
    if (walk.kind === 'loop') {
      problems.push({ index, code: 'loop', detail: rule.to });
    } else if (to !== undefined && targets.has(to)) {
      problems.push({ index, code: 'chain', detail: walk.end });
    }
    if (pages.has(from)) {
      problems.push({ index, code: 'page-hidden', detail: rule.from });
    }
    if (to !== undefined && pages.size > 0 && !hasPattern(rule.to) && !pages.has(to) && !targets.has(to) && !madeByRoute(rule.to, context.routes)) {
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

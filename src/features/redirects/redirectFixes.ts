// The one-click fix for what is wrong with a redirect, worked out from the problem alone. Most fixes are one edit the
// list can write at once (point a chain straight at its end, use the address the site's ending slash expects, drop the
// second of two rules for one address); the rest need a person to choose (a loop, a page that is gone), so they open
// the redirect's window instead. Pure: it takes the rule and its problem and returns what to do.
import { assert } from '../../../shared/core/assert';
import type { RedirectProblem } from '../../../shared/properties/redirects/redirectChecks';
import { REDIRECT_LIMITS } from '../../../shared/properties/redirects/redirectLimits';
import type { RedirectStatus } from '../../../shared/properties/redirects/redirectValues';
import type { RedirectEdit, RedirectView } from '../../../shared/properties/redirects/redirectsContract';

export type RedirectFix = { readonly kind: 'write'; readonly edit: RedirectEdit } | { readonly kind: 'open' };

/** The two types the list writes; a rule kept as written is never offered a fix that writes it. */
export function editableStatus(status: number | undefined): RedirectStatus {
  return status === 302 ? 302 : 301;
}

export function fixFor(rule: RedirectView, problem: RedirectProblem): RedirectFix {
  assert(problem.detail.length <= REDIRECT_LIMITS.addressCharsMax, 'A problem names a bounded address');
  if (rule.lock !== undefined) {
    // Only its own file can change a rule kept as written; its window says why.
    return { kind: 'open' };
  }
  const status = editableStatus(rule.status);
  switch (problem.code) {
    case 'chain':
      assert(problem.detail.length > 0, 'A chain names where it ends');
      return { kind: 'write', edit: { kind: 'update', id: rule.id, rule: { from: rule.from, to: problem.detail, status } } };
    case 'slash':
    case 'case':
      assert(problem.detail.startsWith('/'), 'A suggested old address is a path');
      return { kind: 'write', edit: { kind: 'update', id: rule.id, rule: { from: problem.detail, to: rule.to, status } } };
    case 'duplicate':
    case 'page-hidden':
      return { kind: 'write', edit: { kind: 'remove', id: rule.id } };
    case 'loop':
    case 'no-page':
      return { kind: 'open' };
    default: {
      const exhaustive: never = problem.code;
      return exhaustive;
    }
  }
}

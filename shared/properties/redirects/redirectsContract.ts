// The Redirects screen's contract between the screen and whoever holds the project's files (Electron's main
// process on Desktop). The host says where this site's redirects are kept (a `_redirects` file the host serves,
// or astro.config's `redirects`), lists them, and lists rules other hosting files hold, read-only. The screen
// sends back one edit at a time: add, change or remove one rule, by its place in the list it was shown. The
// file written follows from the project, never from the request. Replies are parsed in redirectsReplies.ts.
import { count, digest, list, record, text } from '../../core/boundary';
import type { Digest } from '../../core/brand';
import type { Result } from '../../core/result';
import type { ChangePreview } from '../siteSettings/changePreview';
import { newAddress, oldAddress, redirectStatus, type RedirectStatus } from './redirectValues';

export const REDIRECT_HOSTS = ['cloudflare', 'netlify', 'existing'] as const;
/** Why the list saves to `_redirects`: the site publishes to a host that reads it, or the file is already there. */
export type RedirectHost = (typeof REDIRECT_HOSTS)[number];

export const REDIRECT_ADAPTERS = ['cloudflare', 'netlify', 'vercel', 'other', 'none'] as const;
export type RedirectAdapter = (typeof REDIRECT_ADAPTERS)[number];

export const TRAILING_SLASHES = ['always', 'never', 'ignore'] as const;
export type TrailingSlash = (typeof TRAILING_SLASHES)[number];

export const REDIRECT_TARGET_BLOCKS = ['config-missing', 'config-unreadable', 'config-code', 'file-unreadable'] as const;
export type RedirectTargetBlock = (typeof REDIRECT_TARGET_BLOCKS)[number];

export type RedirectsTarget =
  | { readonly kind: 'file'; readonly file: string; readonly host: RedirectHost }
  | { readonly kind: 'config'; readonly file: string; readonly adapter: RedirectAdapter }
  /** Nothing can be saved here: the list is look-only, and the `{}` view shows what there is. */
  | { readonly kind: 'none'; readonly file: string | undefined; readonly block: RedirectTargetBlock };

export const REDIRECT_LOCKS = ['code', 'status', 'force', 'query', 'conditions', 'outside'] as const;
/** Why one rule is shown as it is and not edited here. */
export type RedirectLock = (typeof REDIRECT_LOCKS)[number];

export interface RedirectView {
  /** The rule's place in its source: a line of `_redirects`, an entry of astro.config. */
  readonly id: number;
  readonly from: string;
  readonly to: string;
  /** Undefined when the rule names none (the host's default, 301). */
  readonly status: number | undefined;
  readonly lock: RedirectLock | undefined;
}

export const OTHER_REDIRECT_SOURCES = ['astro-config', 'redirects-file', 'vercel', 'netlify', 'htaccess'] as const;
export type OtherRedirectSource = (typeof OTHER_REDIRECT_SOURCES)[number];

/** Rules another file holds, shown read-only: hosts may apply them as well as, or instead of, the list. */
export interface OtherRedirects {
  readonly source: OtherRedirectSource;
  readonly file: string;
  readonly rules: readonly RedirectView[];
  /** The file is there but could not be read as rules. */
  readonly unreadable: boolean;
}

// What redirectChecks.ts can find. Declared here, not beside the checks, because Studio carries this contract and
// runs no check: importing the type from there made its release ship the checker and the matcher as well.
export const REDIRECT_PROBLEM_CODES = ['loop', 'chain', 'duplicate', 'page-hidden', 'no-page', 'slash', 'case'] as const;
export type RedirectProblemCode = (typeof REDIRECT_PROBLEM_CODES)[number];

export interface RedirectProblem {
  /** The rule's position in the list checked. */
  readonly index: number;
  readonly code: RedirectProblemCode;
  /** An address the problem points at: the rule it chains to, the other rule, the page. */
  readonly detail: string;
}

export interface RedirectsState {
  readonly revision: Digest;
  readonly target: RedirectsTarget;
  readonly rules: readonly RedirectView[];
  readonly problems: readonly RedirectProblem[];
  readonly others: readonly OtherRedirects[];
  /** Static page addresses, for the page chooser and the "no page there" check. */
  readonly pages: readonly string[];
  /** Pages made from a pattern (`/blog/[slug]`), so an address one of them makes is a page too. */
  readonly routes: readonly string[];
  /** Astro's `trailingSlash`, which decides whether an old address must end in a slash to match. */
  readonly trailingSlash: TrailingSlash;
  /** The config's redirects, without a hosting adapter, are small pages that forward visitors, not real 301s. */
  readonly forwarding: boolean;
}

export const REDIRECT_ERROR_CODES = [
  'changed',
  'invalid',
  'not-editable',
  'exists',
  'blocked',
  'needs-permission',
  'needs-code',
  'unusual-config',
  'unreadable',
  'not-found',
  'too-large',
  'undo-gone',
  'filesystem',
] as const;
export type RedirectErrorCode = (typeof REDIRECT_ERROR_CODES)[number];

export interface RedirectError {
  readonly code: RedirectErrorCode;
}

export type RedirectsResult<T> = Result<T, RedirectError>;

export interface RedirectRule {
  readonly from: string;
  readonly to: string;
  readonly status: RedirectStatus;
}

export type RedirectEdit =
  | { readonly kind: 'add'; readonly rule: RedirectRule }
  /** A pasted list, added as one step: every rule or none. */
  | { readonly kind: 'add-many'; readonly rules: readonly RedirectRule[] }
  | { readonly kind: 'update'; readonly id: number; readonly rule: RedirectRule }
  | { readonly kind: 'remove'; readonly id: number }
  /** `_redirects` only, where order decides which rule wins: the rule goes before `before`, or last when undefined. */
  | { readonly kind: 'move'; readonly id: number; readonly before: number | undefined };

export interface RedirectsChangeRequest {
  readonly revision: Digest;
  readonly edit: RedirectEdit;
}

export interface RedirectsPlan {
  readonly change: ChangePreview;
}

export interface RedirectsChanged {
  readonly state: RedirectsState;
  readonly undo: string | undefined;
}

export interface RedirectsRevertRequest {
  readonly token: string;
  readonly direction: 'undo' | 'redo';
}

export interface RedirectsSource {
  readonly file: string;
  /** Empty for a `_redirects` file that is not there yet. */
  readonly text: string;
  readonly revision: Digest;
  readonly writable: boolean;
}

export interface RedirectsSaveRequest {
  readonly revision: Digest;
  readonly text: string;
}

// ---------------------------------------------------------------------------
// Request parsers
// ---------------------------------------------------------------------------

function parseRule(input: unknown): RedirectRule {
  const value = record(input);
  return { from: oldAddress(value['from']), to: newAddress(value['to']), status: redirectStatus(value['status']) };
}

// A rule's place in its source; the host refuses one it did not list ("not-found").
function ruleId(input: unknown): number {
  return count(input);
}

function parseEdit(input: unknown): RedirectEdit {
  const value = record(input);
  switch (value['kind']) {
    case 'add':
      return { kind: 'add', rule: parseRule(value['rule']) };
    case 'update':
      return { kind: 'update', id: ruleId(value['id']), rule: parseRule(value['rule']) };
    case 'remove':
      return { kind: 'remove', id: ruleId(value['id']) };
    case 'add-many': {
      const rules = list(parseRule)(value['rules']);
      if (rules.length === 0) {
        throw new Error('A pasted list adds at least one rule');
      }
      return { kind: 'add-many', rules };
    }
    case 'move': {
      const before = value['before'] === undefined ? undefined : ruleId(value['before']);
      return { kind: 'move', id: ruleId(value['id']), before };
    }
    default:
      throw new Error('An edit adds, changes or removes one rule');
  }
}

export function parseRedirectsChangeRequest(input: unknown): RedirectsChangeRequest {
  const value = record(input);
  return { revision: digest(value['revision']), edit: parseEdit(value['edit']) };
}

export function parseRedirectsRevertRequest(input: unknown): RedirectsRevertRequest {
  const value = record(input);
  const token = text(value['token']);
  if (!/^[A-Za-z0-9-]{1,64}$/.test(token)) {
    throw new Error('Unknown undo step');
  }
  const direction = value['direction'];
  if (direction !== 'undo' && direction !== 'redo') {
    throw new Error('An undo step runs back or forward');
  }
  return { token, direction };
}

export function parseRedirectsSaveRequest(input: unknown): RedirectsSaveRequest {
  const value = record(input);
  const source = value['text'];
  // The person's own file, saved whole however long (never capped).
  if (typeof source !== 'string') {
    throw new Error('The saved text is text');
  }
  return { revision: digest(value['revision']), text: source };
}

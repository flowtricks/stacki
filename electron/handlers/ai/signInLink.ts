// The sign-in page an agent's CLI prints, read whole or not at all.
//
// Why this is careful (issue 123): the CLI's output reaches Stacki in pseudo-terminal reads of about a kilobyte, and
// Claude Code 2.1.261 to 2.1.322 print a sign-in address of about 500 characters (twice: as an OSC 8 link and as
// text). A read that ended inside the address was taken for the whole of it, so the browser opened a page cut after
// `response_type=code&`. The page still loaded and took the person's email, and the emailed link then came back to
// an authorize request without its `redirect_uri`: "Invalid OAuth Request: missing redirect_uri parameter".
//
// So an address counts only once it is known to be whole:
// - An OSC 8 link (`ESC ] 8 ; params ; URL BEL`) carries the full address and its own terminator: read first.
// - A printed address is whole once something other than its own line breaks follows it, a blank line follows it,
//   or the CLI has gone quiet (`printing: 'quiet'`). An address that ends where the output ends may still be
//   arriving.
// - A terminal that wraps long lines by printing line breaks splits the address: while it is not yet a whole sign-in
//   address, the lines after it that are one unbroken run of address characters are joined back on.
// - A sign-in request (`…/authorize` with OAuth parameters) must carry every parameter the provider needs
//   (OAUTH_PARAMETERS_REQUIRED); one without them is never opened. Claude Code 2.1.332's short form
//   (`/oauth/authorize?z-…`) names none of them and is taken as printed.
// Only https on the agent's own hosts, without a user name or password, is ever a sign-in page.
import { assert } from '../../../shared/core/assert';
import { stripTerminalCodes } from './terminalText';

export const SIGN_IN_LINK_LIMITS = {
  /** The most of the output read, from its end. */
  outputCharsMax: 64 * 1024,
  /** The longest address taken; Claude's is about 500 characters. */
  urlCharsMax: 8 * 1024,
  /** Addresses looked at in one reading. */
  candidatesMax: 32,
  /** Wrapped lines joined back onto one address. */
  wrappedLinesMax: 16,
} as const satisfies Record<string, number>;

/** Whether the CLI may still be printing (`ongoing`), or has printed nothing for a while (`quiet`). */
export type SignInPrinting = 'ongoing' | 'quiet';

/**
 * What the output holds: a whole sign-in page; an address on an allowed host that is not known to be whole yet
 * (`pending`: wait for more, and give up when the CLI goes quiet with it still unfinished); or nothing.
 */
export type SignInLinkReading = { readonly kind: 'link'; readonly url: string } | { readonly kind: 'pending' } | { readonly kind: 'none' };

/** The parameters an OAuth authorization request cannot go without (RFC 6749 §4.1.1, PKCE RFC 7636 §4.3). */
export const OAUTH_PARAMETERS_REQUIRED: readonly string[] = ['client_id', 'response_type', 'redirect_uri', 'code_challenge', 'state'];

/** Any of these in an authorize address marks it as a full OAuth request, which then needs every required one. */
const OAUTH_PARAMETERS_KNOWN: readonly string[] = [...OAUTH_PARAMETERS_REQUIRED, 'code', 'scope', 'code_challenge_method'];

const ADDRESS = /https:\/\/[^\s"'<>\x00-\x1f]+/g;
/** An OSC 8 hyperlink opening: its target ends at its terminator, so a match is always whole. */
const HYPERLINK = /\x1b\]8;[^;\x07\x1b]*;([^\x07\x1b]*)(?:\x07|\x1b\\)/g;
/** The next line, when the whole of it (after any indent) is one run of address characters. */
const WRAPPED_LINE = /^\r?\n[ \t]*([^\s"'<>\x00-\x1f]+)(?=\r?\n|$)/;
const FOLLOWED_BY_TEXT = /^\s*\S/;
const FOLLOWED_BY_BLANK_LINE = /^[ \t]*\r?\n[ \t]*\r?\n/;

/** The first whole sign-in page in `raw` (escape codes included) on one of `hosts`. */
export function readSignInLink(raw: string, hosts: readonly string[], printing: SignInPrinting): SignInLinkReading {
  assert(hosts.length > 0, 'readSignInLink: some host is allowed');
  const output = raw.slice(-SIGN_IN_LINK_LIMITS.outputCharsMax);
  let pending = false;
  let looked = 0;
  for (const candidate of [...hyperlinkTargets(output), ...printedAddresses(stripTerminalCodes(output), hosts, printing)]) {
    looked += 1;
    if (looked > SIGN_IN_LINK_LIMITS.candidatesMax) {
      break;
    }
    const checked = checkSignInLink(candidate.text, hosts);
    if (checked.kind === 'refused') {
      continue;
    }
    if (checked.kind === 'link' && candidate.whole) {
      assert(checked.url.startsWith('https://'), 'readSignInLink: only https is opened');
      return checked;
    }
    pending = true;
  }
  return pending ? { kind: 'pending' } : { kind: 'none' };
}

/** One address as printed, and whether it is known to be whole. */
interface Candidate {
  readonly text: string;
  readonly whole: boolean;
}

/** OSC 8 targets, in order: whole by construction. */
function hyperlinkTargets(output: string): readonly Candidate[] {
  const targets: Candidate[] = [];
  for (const match of output.matchAll(HYPERLINK)) {
    const target = match[1] ?? '';
    if (target.startsWith('https://')) {
      targets.push({ text: target, whole: true });
    }
    if (targets.length >= SIGN_IN_LINK_LIMITS.candidatesMax) {
      break;
    }
  }
  assert(targets.length <= SIGN_IN_LINK_LIMITS.candidatesMax, 'hyperlinkTargets: bounded');
  return targets;
}

/** Addresses in the printed text, wrapped lines joined back on, each with whether it is known to be whole. */
function printedAddresses(text: string, hosts: readonly string[], printing: SignInPrinting): readonly Candidate[] {
  const candidates: Candidate[] = [];
  for (const match of text.matchAll(ADDRESS)) {
    let address = match[0];
    let end = match.index + address.length;
    for (let joined = 0; joined < SIGN_IN_LINK_LIMITS.wrappedLinesMax; joined++) {
      // Only an address that is not a whole sign-in yet can have been cut by a wrap; a whole one stays as it is.
      if (checkSignInLink(withoutTrailingPunctuation(address), hosts).kind !== 'partial') {
        break;
      }
      const line = WRAPPED_LINE.exec(text.slice(end, end + SIGN_IN_LINK_LIMITS.urlCharsMax));
      if (line === null) {
        break;
      }
      address += line[1] ?? '';
      end += line[0].length;
    }
    const rest = text.slice(end, end + SIGN_IN_LINK_LIMITS.urlCharsMax);
    const whole = printing === 'quiet' || FOLLOWED_BY_TEXT.test(rest) || FOLLOWED_BY_BLANK_LINE.test(rest);
    candidates.push({ text: withoutTrailingPunctuation(address), whole });
    if (candidates.length >= SIGN_IN_LINK_LIMITS.candidatesMax) {
      break;
    }
  }
  assert(candidates.length <= SIGN_IN_LINK_LIMITS.candidatesMax, 'printedAddresses: bounded');
  return candidates;
}

/** A sentence's full stop or closing bracket is not part of the address. */
function withoutTrailingPunctuation(address: string): string {
  return address.replace(/[).,;]+$/, '');
}

/**
 * Whether `text` is a sign-in page Stacki may open: `link` (its normalised address), `partial` (on an allowed host,
 * but an OAuth request missing a parameter it needs), or `refused` (anything else, never opened).
 */
export function checkSignInLink(
  text: string,
  hosts: readonly string[],
): { readonly kind: 'link'; readonly url: string } | { readonly kind: 'partial' } | { readonly kind: 'refused' } {
  if (text.length > SIGN_IN_LINK_LIMITS.urlCharsMax) {
    return { kind: 'refused' };
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { kind: 'refused' };
  }
  if (url.protocol !== 'https:') {
    return { kind: 'refused' };
  }
  if (url.username !== '' || url.password !== '') {
    return { kind: 'refused' };
  }
  if (!hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) {
    return { kind: 'refused' };
  }
  if (isAuthorizationRequest(url) && !OAUTH_PARAMETERS_REQUIRED.every((name) => (url.searchParams.get(name) ?? '') !== '')) {
    return { kind: 'partial' };
  }
  assert(url.protocol === 'https:', 'checkSignInLink: https only');
  return { kind: 'link', url: url.href };
}

/** An authorize page asked with OAuth parameters, as opposed to a short link that names none. */
function isAuthorizationRequest(url: URL): boolean {
  if (!url.pathname.endsWith('/authorize')) {
    return false;
  }
  return OAUTH_PARAMETERS_KNOWN.some((name) => url.searchParams.has(name));
}

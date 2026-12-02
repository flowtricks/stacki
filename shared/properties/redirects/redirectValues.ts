// The addresses a person types into the Redirects list, each parsed once where it enters. An old address is a
// path on this site (`/old-page`, with Astro's `[slug]` or a host's `*` and `:slug`); a new address is a path or a
// full http(s) address. Neither may hold a space, a quote or a control character: a `_redirects` line is split on
// spaces, and a config key is written in quotes.
import { text } from '../../core/boundary';
import { hasControlCharacter } from '../seo/seoValues';
import { REDIRECT_LIMITS } from './redirectLimits';

export const REDIRECT_STATUSES = [301, 302] as const;
/** Permanent (301) or temporary (302): the two the list offers. Others stay as written, in code. */
export type RedirectStatus = (typeof REDIRECT_STATUSES)[number];

function addressText(input: unknown): string {
  const raw = text(input);
  if (hasControlCharacter(raw)) {
    throw new Error('An address cannot hold a line break or a control character');
  }
  const value = raw.trim();
  if (value.length === 0) {
    throw new Error('An address cannot be empty');
  }
  if (value.length > REDIRECT_LIMITS.addressCharsMax) {
    throw new Error('An address is too long');
  }
  if (/[\s"'`<>\\]/.test(value)) {
    throw new Error('An address cannot hold spaces, quotes, angle brackets or backslashes');
  }
  return value;
}

/** An old address: a path on this site. */
export function oldAddress(input: unknown): string {
  const value = addressText(input);
  if (!value.startsWith('/') || value.startsWith('//')) {
    throw new Error('An old address starts with one /');
  }
  return value;
}

/** A new address: a path on this site or a full web address. */
export function newAddress(input: unknown): string {
  const value = addressText(input);
  if (value.startsWith('/') && !value.startsWith('//')) {
    return value;
  }
  // A full address with a host and no sign-in details (`user@`) before its path.
  if (/^https?:\/\/[^/?#@\s]+(?:[/?#]|$)/i.test(value)) {
    return value;
  }
  throw new Error('A new address starts with / or https://');
}

export function redirectStatus(input: unknown): RedirectStatus {
  const found = REDIRECT_STATUSES.find((status) => status === input);
  if (found === undefined) {
    throw new Error('A redirect is permanent (301) or temporary (302)');
  }
  return found;
}

/** Whether a typed old address would be accepted. */
export function isOldAddress(value: string): boolean {
  try {
    oldAddress(value);
    return true;
  } catch {
    return false;
  }
}

/** Whether a typed new address would be accepted. */
export function isNewAddress(value: string): boolean {
  try {
    newAddress(value);
    return true;
  } catch {
    return false;
  }
}

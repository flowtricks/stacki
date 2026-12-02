// The values a person types into either editor, each parsed once where it enters. Both files are line- or
// markup-based, so a value that carries a line break or a control character could write more than the gesture
// owns (a second directive, a second element); every parser here refuses those.
import { assert } from '../../core/assert';
import { text } from '../../core/boundary';
import { SEO_LIMITS } from './seoLimits';

// C0 controls, DEL, C1 controls and the two Unicode line separators.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

export function hasControlCharacter(value: string): boolean {
  assert(!CONTROL.global, 'The test keeps no position between values');
  return CONTROL.test(value);
}

/** One line of at most `charsMax` characters, trimmed, never empty. */
export function lineValue(input: unknown, charsMax: number): string {
  const raw = text(input);
  if (hasControlCharacter(raw)) {
    throw new Error('A value cannot hold a line break or a control character');
  }
  const value = raw.trim();
  if (value.length === 0) {
    throw new Error('A value cannot be empty');
  }
  if (value.length > charsMax) {
    throw new Error('A value is too long');
  }
  assert(!hasControlCharacter(value), 'A parsed value stays one line');
  return value;
}

/** A robots.txt path rule: it starts with `/` (or the `*` wildcard) and holds no space or comment mark. */
export function robotsPath(input: unknown): string {
  const value = lineValue(input, SEO_LIMITS.pathCharsMax);
  if (!value.startsWith('/') && !value.startsWith('*')) {
    throw new Error('A path starts with /');
  }
  if (/[\s#]/.test(value)) {
    throw new Error('A path cannot hold a space or #');
  }
  return value;
}

/** A crawler's name as robots.txt writes it: `*`, or a token with no space, colon or comment mark. */
export function crawlerName(input: unknown): string {
  const value = lineValue(input, SEO_LIMITS.agentCharsMax);
  if (value !== '*' && !/^[A-Za-z0-9._\-/]+(?: [A-Za-z0-9._\-/]+)*$/.test(value)) {
    throw new Error('A crawler name uses letters, numbers, dots, hyphens and underscores');
  }
  return value;
}

/** A full http or https address, without credentials. The text is kept as written, so a file stays as typed. */
export function webAddress(input: unknown): string {
  const value = lineValue(input, SEO_LIMITS.urlCharsMax);
  if (/[\s<>"`]/.test(value)) {
    throw new Error('An address cannot hold spaces, quotes or angle brackets');
  }
  const match = /^https?:\/\/([^/?#]+)/i.exec(value);
  const authority = match?.[1];
  if (authority === undefined || authority.includes('@')) {
    throw new Error('An address starts with https:// or http:// and has no sign-in details');
  }
  if (!/^(?:\[[0-9a-fA-F:.]+\]|[^\s:[\]\\]+)(?::\d{1,5})?$/.test(authority)) {
    throw new Error('The address has no valid host');
  }
  return value;
}

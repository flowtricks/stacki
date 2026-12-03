// The `_redirects` file Cloudflare and Netlify read from the published folder, parsed line by line and edited
// one line at a time. The reader is tolerant: comments, blank lines, splats (`*`, `:splat`), placeholders
// (`:slug`), status codes with Netlify's force mark (`301!`), query matching (`/store id=:id /x 301`) and
// conditions (`Country=us`) are all read; a line it cannot read is kept exactly as written. Only a plain rule
// (old address, new address, 301 or 302, nothing else) is offered for editing; every other line stays as it is.
import { assert } from '../../core/assert';
import { REDIRECT_LIMITS } from './redirectLimits';

export interface FileRule {
  readonly from: string;
  readonly to: string;
  /** Undefined when the line names none: both hosts then use 301. */
  readonly status: number | undefined;
  /** Netlify's `!`: the rule applies even where a file exists. */
  readonly force: boolean;
  /** `key=value` tokens between the old and new address (Netlify's query matching). */
  readonly query: readonly string[];
  /** Tokens after the status (Netlify's `Country=`, `Language=`, `Role=` conditions). */
  readonly conditions: readonly string[];
}

export type RedirectsLine =
  | { readonly kind: 'blank'; readonly text: string }
  | { readonly kind: 'comment'; readonly text: string }
  | { readonly kind: 'unreadable'; readonly text: string }
  | { readonly kind: 'rule'; readonly text: string; readonly rule: FileRule };

export interface RedirectsFile {
  readonly lines: readonly RedirectsLine[];
  readonly eol: '\n' | '\r\n';
  /** The text ends with a line break. */
  readonly closed: boolean;
  /** More lines than are read; such a file is edited only in code. */
  readonly truncated: boolean;
}

const STATUS = /^([1-5]\d\d)(!?)$/;

function isAddress(token: string): boolean {
  return token.startsWith('/') || /^https?:\/\//i.test(token);
}

/** One line as a rule, or undefined when it is not one this reader understands. */
export function parseRuleLine(text: string): FileRule | undefined {
  const tokens = text.trim().split(/\s+/);
  const from = tokens[0];
  if (from === undefined || !isAddress(from) || text.length > REDIRECT_LIMITS.lineCharsMax) {
    return undefined;
  }
  let index = 1;
  const query: string[] = [];
  for (; index < tokens.length; index += 1) {
    const token = tokens[index] ?? '';
    if (isAddress(token)) {
      break;
    }
    if (!token.includes('=')) {
      return undefined;
    }
    query.push(token);
  }
  const to = tokens[index];
  if (to === undefined) {
    return undefined;
  }
  const rest = tokens.slice(index + 1);
  const status = rest[0] === undefined ? undefined : STATUS.exec(rest[0]);
  if (rest.length > 0 && status === null) {
    return undefined;
  }
  return {
    from,
    to,
    status: status?.[1] === undefined ? undefined : Number(status[1]),
    force: status?.[2] === '!',
    query,
    conditions: rest.slice(1),
  };
}

export function parseRedirectsFile(text: string): RedirectsFile {
  assert(text.length <= REDIRECT_LIMITS.fileCharsMax, 'A redirects file is read within its bound');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const closed = text.endsWith('\n');
  const body = closed ? text.slice(0, text.endsWith('\r\n') ? -2 : -1) : text;
  const raw = body.length === 0 ? [] : body.split(/\r?\n/);
  const lines = raw.slice(0, REDIRECT_LIMITS.linesMax).map((line): RedirectsLine => {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      return { kind: 'blank', text: line };
    }
    if (trimmed.startsWith('#')) {
      return { kind: 'comment', text: line };
    }
    const rule = parseRuleLine(line);
    return rule === undefined ? { kind: 'unreadable', text: line } : { kind: 'rule', text: line, rule };
  });
  return { lines, eol, closed, truncated: raw.length > lines.length };
}

/** A rule the list can edit: an old and a new address and a 301 or 302, nothing else on the line. */
export function isPlainRule(rule: FileRule): boolean {
  const status = rule.status ?? 301;
  return rule.from.startsWith('/') && !rule.force && rule.query.length === 0 && rule.conditions.length === 0 && (status === 301 || status === 302);
}

/** A rule's line, spaced like the line it replaces (or with two spaces for a new one). */
export function ruleText(rule: { readonly from: string; readonly to: string; readonly status: number }, like: string | undefined): string {
  assert(!/\s/.test(rule.from), 'An old address holds no space');
  assert(!/\s/.test(rule.to), 'A new address holds no space');
  const indent = like === undefined ? '' : (/^\s*/.exec(like)?.[0] ?? '');
  const gap = like === undefined ? '  ' : (/\S(\s+)\S/.exec(like.trim())?.[1] ?? '  ');
  return `${indent}${rule.from}${gap}${rule.to}${gap}${rule.status}`;
}

export type FileEdit =
  | { readonly kind: 'add'; readonly line: string }
  | { readonly kind: 'replace'; readonly index: number; readonly line: string }
  | { readonly kind: 'remove'; readonly index: number }
  /** The line at `index` goes just before the line at `before` (both as the file is now), or last when undefined. */
  | { readonly kind: 'move'; readonly index: number; readonly before: number | undefined };

/** The file's text with one line added, replaced or removed; every other line stays byte for byte. */
export function editedRedirects(text: string, edit: FileEdit): string {
  const file = parseRedirectsFile(text);
  assert(!file.truncated, 'Only a file read whole is edited');
  const lines = file.lines.map((line) => line.text);
  switch (edit.kind) {
    case 'add':
      lines.push(edit.line);
      break;
    case 'replace':
      assert(edit.index >= 0, 'A replaced line is in the file');
      assert(edit.index < lines.length, 'A replaced line exists');
      lines[edit.index] = edit.line;
      break;
    case 'remove':
      assert(edit.index >= 0, 'A removed line is in the file');
      assert(edit.index < lines.length, 'A removed line exists');
      lines.splice(edit.index, 1);
      break;
    case 'move': {
      assert(edit.index >= 0, 'A moved line is in the file');
      assert(edit.index < lines.length, 'A moved line exists');
      assert(edit.before === undefined || (edit.before >= 0 && edit.before < lines.length), 'A move lands before a line of the file');
      const [moved] = lines.splice(edit.index, 1);
      assert(moved !== undefined, 'The moved line was taken out');
      // Taking the line out shifts every later line up by one.
      const landing = edit.before === undefined ? lines.length : edit.before > edit.index ? edit.before - 1 : edit.before;
      lines.splice(landing, 0, moved);
      break;
    }
    default: {
      const exhaustive: never = edit;
      return exhaustive;
    }
  }
  // A new file, or one that ended with a line break, ends with one; a file that did not, still does not,
  // unless a line was added after its last.
  const closed = file.closed || edit.kind === 'add' || edit.kind === 'move' || lines.length === 0;
  const joined = lines.join(file.eol);
  return closed && lines.length > 0 ? `${joined}${file.eol}` : joined;
}

// A pasted list of redirects (the "Import a list" window): one redirect a line, its old address, its new address and,
// optionally, its type, separated by spaces, tabs or commas, the way a spreadsheet, a `_redirects` file or another
// tool's export writes them. A header row ("from,to,status") and comments are passed over. Read kindly: a missing
// leading slash is added and a full address on any domain keeps only its path, each said on the row; a type may be
// written as 301/308 or "permanent", 302/307 or "temporary". A line that cannot be read, repeats an old address or
// would replace one already in the list is kept out, with why. Bounded by size only: `importCharsMax`
// characters, which the paste field enforces; every line within it is read (never cut to a count).
import { assert } from '../../core/assert';
import { comparable } from './redirectMatch';
import { REDIRECT_LIMITS } from './redirectLimits';
import { newAddress, oldAddress, type RedirectStatus } from './redirectValues';
import type { RedirectRule } from './redirectsContract';

export const IMPORT_NOTES = ['slash-added', 'domain-removed'] as const;
/** What was changed to read a row. */
export type ImportNote = (typeof IMPORT_NOTES)[number];

export const IMPORT_SKIPS = ['columns', 'from', 'to', 'status', 'repeated', 'exists'] as const;
/** Why a row is kept out. */
export type ImportSkip = (typeof IMPORT_SKIPS)[number];

export type ImportRow =
  | { readonly kind: 'ok'; readonly line: number; readonly rule: RedirectRule; readonly note: ImportNote | undefined }
  | { readonly kind: 'skip'; readonly line: number; readonly text: string; readonly reason: ImportSkip };

const PERMANENT = new Set(['301', '308', 'permanent', 'true']);
const TEMPORARY = new Set(['302', '307', 'temporary', 'false']);
const HEADER_WORDS = /^(from|source|old|old[ _-]?(url|address|path)|redirect[ _-]?from)$/i;
const LINE_CHARS_MAX = REDIRECT_LIMITS.lineCharsMax;

function cellsOf(line: string): readonly string[] {
  const separated = /[,\t;]/.test(line) ? line.split(/[,\t;]/) : line.trim().split(/\s+/);
  return separated
    .map((cell) =>
      cell
        .trim()
        .replace(/^"(.*)"$/, '$1')
        .trim(),
    )
    .filter((cell, index, cells) => cell.length > 0 || index < cells.length - 1);
}

function statusOf(cell: string | undefined): RedirectStatus | undefined {
  if (cell === undefined || cell.length === 0) {
    return 301;
  }
  const word = cell.toLowerCase();
  if (PERMANENT.has(word)) {
    return 301;
  }
  return TEMPORARY.has(word) ? 302 : undefined;
}

// The old address as the list keeps it: a path. `https://example.com/old?x` keeps `/old?x`; `old-page` gains its `/`.
function fromOf(cell: string): { readonly from: string; readonly note: ImportNote | undefined } {
  const full = /^https?:\/\/[^/?#\s]+(.*)$/i.exec(cell);
  if (full !== null) {
    const path = full[1] ?? '';
    return { from: path.startsWith('/') ? path : `/${path}`, note: 'domain-removed' };
  }
  if (!cell.startsWith('/') && /^[A-Za-z0-9._~%[\]:*-]/.test(cell)) {
    return { from: `/${cell}`, note: 'slash-added' };
  }
  return { from: cell, note: undefined };
}

function parsed<T>(parse: (input: unknown) => T, input: string): T | undefined {
  try {
    return parse(input);
  } catch {
    return undefined;
  }
}

function rowOf(line: number, text: string, taken: ReadonlySet<string>, seen: ReadonlySet<string>): ImportRow {
  const cells = cellsOf(text);
  if (cells.length < 2 || cells.length > 3) {
    return { kind: 'skip', line, text, reason: 'columns' };
  }
  const [fromCell = '', toCell = '', statusCell] = cells;
  const { from: fromText, note } = fromOf(fromCell);
  const from = parsed(oldAddress, fromText);
  if (from === undefined) {
    return { kind: 'skip', line, text, reason: 'from' };
  }
  // A bare word gains its slash; anything that names a scheme is read as written, so `ftp://` is refused, not made a path.
  const to = parsed(newAddress, toCell.startsWith('/') || toCell.includes('://') ? toCell : `/${toCell}`);
  if (to === undefined) {
    return { kind: 'skip', line, text, reason: 'to' };
  }
  const status = statusOf(statusCell);
  if (status === undefined) {
    return { kind: 'skip', line, text, reason: 'status' };
  }
  const key = comparable(from);
  if (taken.has(key)) {
    return { kind: 'skip', line, text, reason: 'exists' };
  }
  if (seen.has(key)) {
    return { kind: 'skip', line, text, reason: 'repeated' };
  }
  return { kind: 'ok', line, rule: { from, to, status }, note };
}

/** Each line of a pasted list as a redirect to add or a line kept out, in order; `existing` are the list's old addresses. */
export function readImport(text: string, existing: readonly string[]): readonly ImportRow[] {
  assert(existing.length <= REDIRECT_LIMITS.rulesMax, 'The list beside an import is bounded');
  const bounded = text.slice(0, REDIRECT_LIMITS.importCharsMax);
  const taken = new Set(existing.map(comparable));
  const seen = new Set<string>();
  const rows: ImportRow[] = [];
  let accepted = 0;
  for (const [index, raw] of bounded.split(/\r?\n/).entries()) {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      continue;
    }
    const line = index + 1;
    const text = trimmed.slice(0, LINE_CHARS_MAX);
    // A header names its columns: its first cell is a word, not an address.
    if (rows.length === 0 && HEADER_WORDS.test(cellsOf(text)[0] ?? '')) {
      continue;
    }
    const row = rowOf(line, text, taken, seen);
    if (row.kind === 'ok') {
      accepted += 1;
      seen.add(comparable(row.rule.from));
    }
    rows.push(row);
  }
  assert(accepted <= REDIRECT_LIMITS.importRowsMax, 'An import adds at most its bound');
  return rows;
}

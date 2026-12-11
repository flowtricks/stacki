// What a project's own disable comments silence, read from a file's text (docs/lint-audits.md, "Silencing"): every
// `eslint-disable…`, `oxlint-disable…` and `stylelint-disable…` comment, whoever wrote it (Stacki, a person or an AI),
// one silence per rule it names. And the two text edits the panel makes with them: the comment that silences one rule
// (directiveText), and taking one rule out of the comments that silence it (withoutSilence). Pure: main reads the files
// and places new comments (electron/project/lintAudits/lintSilenceWrite.ts); the tests read fixtures.
//
// The comment forms each tool reads, checked against the real tools (ESLint 10.16 with eslint-plugin-astro 3.2,
// Oxlint 1.97, Stylelint 18.2):
//   - `-disable-next-line` and `-disable-line` in a block comment (`/* … */`, `{/* … */}` in Astro markup) or a line
//     comment (`// …`); `-disable` and `-enable` only in a block comment (ESLint passes over `// eslint-disable`);
//   - an HTML comment (`<!-- eslint-disable … -->`) is read too, since a person may have written one;
//   - the rules are a comma-separated list after the directive, and ` -- ` starts the reason.
// A disable comment inside a string is rare enough that the text is scanned for comments, not parsed as code.
import { assert } from '../../core/assert';
import { err, ok, type Result } from '../../core/result';
import type { LintSilence, LintSilenceKind, LintSilenceTool } from './lintAuditsTypes';

export type LintDirectiveVerb = 'disable' | 'enable' | 'disable-next-line' | 'disable-line';
export type LintCommentForm = 'block' | 'line' | 'html';

/** One disable or enable comment as written. */
export interface LintDirective {
  readonly tool: LintSilenceTool;
  readonly verb: LintDirectiveVerb;
  readonly form: LintCommentForm;
  /** The rules it names, in order; empty: every rule. */
  readonly rules: readonly string[];
  readonly reason: string | undefined;
  /** UTF-16 offsets of the comment, `{` and `}` included when Astro markup wraps it in braces. */
  readonly start: number;
  readonly end: number;
  /** 1-based lines of the comment's first and last characters. */
  readonly line: number;
  readonly lineLast: number;
}

// The three comment forms, each with the directive at its start. A block comment's body stops at the first `*/`, an
// HTML comment's at the first `-->` or `--!>` (the HTML standard ends a comment at either).
const DIRECTIVE_COMMENTS =
  /\/\*\s*(eslint|oxlint|stylelint)-(disable-next-line|disable-line|disable|enable)\b((?:[^*]|\*(?!\/))*)\*\/|\/\/[ \t]*(eslint|oxlint|stylelint)-(disable-next-line|disable-line|disable|enable)\b([^\r\n]*)|<!--\s*(eslint|oxlint|stylelint)-(disable-next-line|disable-line|disable|enable)\b((?:[^-]|-(?!-!?>))*)--!?>/g;

/** Every disable and enable comment of the three tools in `text`, in the order they are written. */
export function lintDirectives(text: string): readonly LintDirective[] {
  const lines = lineStarts(text);
  const found: LintDirective[] = [];
  DIRECTIVE_COMMENTS.lastIndex = 0;
  // Each match moves the search past itself, so the loop ends within the text's length.
  for (let match = DIRECTIVE_COMMENTS.exec(text); match !== null; match = DIRECTIVE_COMMENTS.exec(text)) {
    const form: LintCommentForm = match[1] !== undefined ? 'block' : match[4] !== undefined ? 'line' : 'html';
    const tool = toolOf(match[1] ?? match[4] ?? match[7]);
    const verb = verbOf(match[2] ?? match[5] ?? match[8]);
    if (tool === undefined || verb === undefined) {
      continue;
    }
    if (form === 'line') {
      if (verb === 'disable' || verb === 'enable') {
        continue; // The tools read `-disable` and `-enable` only in a block comment.
      }
    }
    const { rules, reason } = directiveBody(match[3] ?? match[6] ?? match[9] ?? '');
    const span = bracedSpan(text, match.index, match.index + match[0].length, form);
    found.push({ tool, verb, form, rules, reason, start: span.start, end: span.end, line: lineAt(lines, span.start), lineLast: lineAt(lines, span.end - 1) });
  }
  return found;
}

/**
 * What `tool`'s comments in `file` silence, one entry per rule. A `-disable` reaches its `-enable`, or the end of the
 * file; one at the start of the file is the whole file, together with the ones at the start of each `<script>` or
 * `<style>` block an .astro file holds for the same rule (the tools read those blocks apart).
 */
export function silencesIn(text: string, file: string, tool: LintSilenceTool): readonly LintSilence[] {
  const directives = lintDirectives(text).filter((directive) => directive.tool === tool);
  const silences: LintSilence[] = [];
  // A whole-file silence per rule ('' for every rule), so a block's own start joins it.
  const wholeFile = new Map<string, number>();
  for (const [index, directive] of directives.entries()) {
    if (directive.verb === 'enable') {
      continue;
    }
    const names: readonly (string | undefined)[] = directive.rules.length === 0 ? [undefined] : directive.rules;
    for (const ruleId of names) {
      const base = { tool, file, ...(ruleId === undefined ? {} : { ruleId }), ...(directive.reason === undefined ? {} : { reason: directive.reason }) };
      if (directive.verb === 'disable-next-line' || directive.verb === 'disable-line') {
        const target = directive.verb === 'disable-line' ? directive.line : directive.lineLast + 1;
        silences.push({ ...base, kind: 'spot', lines: [directive.line], fromLine: target, toLine: target });
        continue;
      }
      const enable = directives
        .slice(index + 1)
        .find((later) => later.verb === 'enable' && (later.rules.length === 0 || (ruleId !== undefined && later.rules.includes(ruleId))));
      if (enable !== undefined) {
        // A bare `-enable` may close other rules too: it stays, and the silence is only its `-disable`.
        const lines = enable.rules.length === 0 ? [directive.line] : [directive.line, enable.line];
        silences.push({ ...base, kind: 'range', lines, fromLine: directive.line, toLine: enable.line });
        continue;
      }
      const key = ruleId ?? '';
      const joined = wholeFile.get(key);
      if (joined !== undefined && atBlockStart(text, directive.start)) {
        const whole = silences[joined];
        assert(whole !== undefined, 'silencesIn: a whole-file silence is listed');
        silences[joined] = { ...whole, lines: [...whole.lines, directive.line] };
        continue;
      }
      const kind: LintSilenceKind = atFileStart(text, directive.start) ? 'file' : 'rest';
      if (kind === 'file') {
        wholeFile.set(key, silences.length);
      }
      silences.push({ ...base, kind, lines: [directive.line], fromLine: kind === 'file' ? 1 : directive.line });
    }
  }
  return silences;
}

/** The comment's text, without its delimiters: `eslint-disable-next-line astro/jsx-a11y/alt-text -- Decorative`. */
export function directiveText(tool: LintSilenceTool, verb: LintDirectiveVerb, rules: readonly string[], reason: string | undefined): string {
  const named = rules.length === 0 ? '' : ` ${rules.join(', ')}`;
  return `${tool}-${verb}${named}${reason === undefined ? '' : ` -- ${reason}`}`;
}

/**
 * A reason as a comment can hold it: one line, trimmed, with nothing that would end the comment early. Undefined for
 * an empty one. The person's words are kept whole: only line breaks become spaces and a comment's closing marks are
 * split, so the text reads the same.
 */
export function silenceReason(input: string): string | undefined {
  const line = input
    .replace(/[\r\n\u2028\u2029]+/g, ' ')
    .replace(/\*\//g, '* /')
    .replace(/--(!?)>/g, '- -$1>')
    .trim();
  return line.length === 0 ? undefined : line;
}

/**
 * `text` with `ruleId` taken out of `tool`'s disable comments on `lines` (1-based): a comment that names no other rule
 * goes, with its line when nothing else is on it; else the rule leaves its list. Without `ruleId`, the comments on
 * `lines` that name no rule go. `missing` when a line holds no such comment (the file changed since it was read).
 */
export function withoutSilence(
  text: string,
  silence: { readonly tool: LintSilenceTool; readonly ruleId?: string | undefined; readonly lines: readonly number[] },
): Result<string, 'missing'> {
  const directives = lintDirectives(text);
  const edits: { readonly start: number; readonly end: number; readonly replacement: string }[] = [];
  for (const line of new Set(silence.lines)) {
    const directive = directives.find(
      (candidate) =>
        candidate.line === line &&
        candidate.tool === silence.tool &&
        (silence.ruleId === undefined ? candidate.rules.length === 0 : candidate.rules.includes(silence.ruleId)),
    );
    if (directive === undefined) {
      return err('missing');
    }
    const rest = directive.rules.filter((rule) => rule !== silence.ruleId);
    edits.push(rest.length === 0 ? removal(text, directive) : { start: directive.start, end: directive.end, replacement: rewritten(text, directive, rest) });
  }
  // From the end, so each edit's offsets still hold.
  const ordered = [...edits].sort((first, second) => second.start - first.start);
  let result = text;
  for (const edit of ordered) {
    result = result.slice(0, edit.start) + edit.replacement + result.slice(edit.end);
  }
  assert(result.length <= text.length, 'withoutSilence: only text is taken out');
  return ok(result);
}

// ----- helpers -----

function toolOf(value: string | undefined): LintSilenceTool | undefined {
  return value === 'eslint' || value === 'oxlint' || value === 'stylelint' ? value : undefined;
}

function verbOf(value: string | undefined): LintDirectiveVerb | undefined {
  return value === 'disable' || value === 'enable' || value === 'disable-next-line' || value === 'disable-line' ? value : undefined;
}

/** The rules and the reason after the directive: ` a, b -- why`. ESLint starts the reason at two or more dashes between spaces. */
function directiveBody(body: string): { readonly rules: readonly string[]; readonly reason: string | undefined } {
  const split = /\s-{2,}\s/.exec(` ${body} `);
  const named = split === null ? body : ` ${body} `.slice(0, split.index);
  const reasonText = split === null ? '' : ` ${body} `.slice(split.index + split[0].length).trim();
  const rules = named
    .split(',')
    .map((rule) => rule.trim())
    .filter((rule) => rule.length > 0);
  return { rules, reason: reasonText.length === 0 ? undefined : reasonText };
}

/** A block comment Astro markup wraps in braces (`{/* … *\/}`) spans the braces too: removing it leaves no `{}`. */
function bracedSpan(text: string, start: number, end: number, form: LintCommentForm): { readonly start: number; readonly end: number } {
  if (form !== 'block') {
    return { start, end };
  }
  let before = start - 1;
  while (before >= 0 && (text.charAt(before) === ' ' || text.charAt(before) === '\t')) {
    before -= 1;
  }
  let after = end;
  while (after < text.length && (text.charAt(after) === ' ' || text.charAt(after) === '\t')) {
    after += 1;
  }
  return text.charAt(before) === '{' && text.charAt(after) === '}' ? { start: before, end: after + 1 } : { start, end };
}

/** Offsets where each line starts; the bound of every line lookup is the text's own length. */
function lineStarts(text: string): readonly number[] {
  const starts = [0];
  for (let index = text.indexOf('\n'); index >= 0; index = text.indexOf('\n', index + 1)) {
    starts.push(index + 1);
  }
  return starts;
}

/** The 1-based line of an offset, by binary search over the line starts. */
function lineAt(starts: readonly number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const start = starts[middle];
    assert(start !== undefined, 'lineAt: a line start is in range');
    if (start <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low + 1;
}

// What may come before a whole-file disable: space, comments, the frontmatter fence, a block's opening tag, a
// shebang and `@charset`. Anything else is the file's own content, so the comment reaches only the rest.
const LEADING_TRIVIA =
  /^(?:\s+|\/\*(?:[^*]|\*(?!\/))*\*\/|\{\s*\/\*(?:[^*]|\*(?!\/))*\*\/\s*\}|\/\/[^\n]*|<!--(?:[^-]|-(?!-!?>))*--!?>|---|<(?:style|script)\b[^>]*>|#![^\n]*|@charset[^;]*;)/i;

/** Whether only trivia comes before `offset`: the comment is at the start of the file. */
function atFileStart(text: string, offset: number): boolean {
  return onlyTrivia(text.slice(0, offset).replace(/^\uFEFF/, ''));
}

/** Whether only trivia comes between the nearest `<script>` or `<style>` opening tag and `offset`. */
function atBlockStart(text: string, offset: number): boolean {
  const before = text.slice(0, offset);
  // HTML tag names ignore case. Searched in the text itself: a lowercased copy can differ in length.
  const opening = [...before.matchAll(/<(?:script|style)/gi)].at(-1);
  if (opening === undefined) {
    return false;
  }
  return onlyTrivia(before.slice(opening.index));
}

/** Whether `prefix` is nothing but trivia. Each step removes at least one character, so it ends within the prefix's length. */
function onlyTrivia(prefix: string): boolean {
  let rest = prefix;
  while (rest.length > 0) {
    const match = LEADING_TRIVIA.exec(rest);
    if (match === null || match[0].length === 0) {
      return false;
    }
    rest = rest.slice(match[0].length);
  }
  return true;
}

/** The edit that takes a whole comment out: its line too when nothing else is on it, else the comment and the space before it. */
function removal(text: string, directive: LintDirective): { readonly start: number; readonly end: number; readonly replacement: string } {
  const lineStart = text.lastIndexOf('\n', directive.start - 1) + 1;
  const newline = text.indexOf('\n', directive.end);
  const lineEnd = newline < 0 ? text.length : newline;
  const alone = text.slice(lineStart, directive.start).trim().length === 0 && text.slice(directive.end, lineEnd).trim().length === 0;
  if (alone) {
    return { start: lineStart, end: newline < 0 ? text.length : newline + 1, replacement: '' };
  }
  let start = directive.start;
  while (start > lineStart && (text.charAt(start - 1) === ' ' || text.charAt(start - 1) === '\t')) {
    start -= 1;
  }
  return { start, end: directive.end, replacement: '' };
}

/** The comment again, naming only `rules`, in its own form and wrapping. */
function rewritten(text: string, directive: LintDirective, rules: readonly string[]): string {
  const inner = directiveText(directive.tool, directive.verb, rules, directive.reason);
  const original = text.slice(directive.start, directive.end);
  switch (directive.form) {
    case 'block':
      return original.startsWith('{') ? `{/* ${inner} */}` : `/* ${inner} */`;
    case 'line':
      return `// ${inner}`;
    case 'html':
      return `<!-- ${inner} -->`;
    default: {
      const exhaustive: never = directive.form;
      return exhaustive;
    }
  }
}

// A piece of code an editor shows that is not a whole file: the Style panel's CSS rules or declarations, a frontmatter
// or script block, an expression in a popup. A formatter formats files, so a fragment is given the path of a file of its
// own language beside the file it belongs to (the project's config and overrides then apply as they would to that
// file), and declarations and expressions are wrapped into a rule or a statement and unwrapped after
// (docs/formatting.md, "The shared service").

import { assert } from '../../core/assert';
import { err, ok, type Result } from '../../core/result';
import { extensionOf } from './formatterRegistry';

/** `file`: the whole file at the path; the others are fragments formatted as their own language. */
export type FormatFragment = 'file' | 'css' | 'declarations' | 'script' | 'expression';
export const FORMAT_FRAGMENTS: readonly FormatFragment[] = ['file', 'css', 'declarations', 'script', 'expression'];

export interface WrappedFragment {
  /** Project-relative path the formatter is told the text has. */
  readonly path: string;
  readonly text: string;
}

const EXPRESSION_HEAD = 'const __stackiExpression = ';
const RULE_HEAD = '.__stackiDeclarations {';
const FRAGMENT_EXTENSIONS: Readonly<Record<Exclude<FormatFragment, 'file'>, string>> = {
  css: '.css',
  declarations: '.css',
  script: '.ts',
  expression: '.tsx',
};

/** The file the formatter sees for `text`, shown in an editor of `path`. */
export function wrapFragment(fragment: FormatFragment, path: string, text: string): WrappedFragment {
  if (fragment === 'file') {
    return { path, text };
  }
  const extension = extensionOf(path);
  const stem = extension === '' ? path : path.slice(0, path.length - extension.length);
  let wrapped = text;
  if (fragment === 'expression') {
    wrapped = `${EXPRESSION_HEAD}(\n${text}\n);\n`;
  } else if (fragment === 'declarations') {
    wrapped = `${RULE_HEAD}\n${text}\n}\n`;
  }
  assert(stem.length > 0, 'wrapFragment: a fragment has a path to stand beside');
  assert(wrapped.includes(text), 'wrapFragment: the wrapped text holds the fragment');
  return { path: `${stem}${FRAGMENT_EXTENSIONS[fragment]}`, text: wrapped };
}

/** The fragment back out of what the formatter answered, keeping the original's trailing line break or its absence. */
export function unwrapFragment(fragment: FormatFragment, original: string, formatted: string): Result<string, 'unwrap'> {
  if (fragment === 'file') {
    return ok(formatted);
  }
  let body: string | undefined = formatted;
  if (fragment === 'expression') {
    body = unwrapExpression(formatted);
  } else if (fragment === 'declarations') {
    body = unwrapDeclarations(formatted);
  }
  if (body === undefined) {
    return err('unwrap');
  }
  const trimmed = body.replace(/\n+$/, '');
  const ending = /\n$/.test(original) ? '\n' : '';
  return ok(`${trimmed}${ending}`);
}

// `const __stackiExpression = (…);` or the same with the parentheses or the semicolon dropped, as a formatter may
// write it (Prettier's `semi: false` has no semicolon).
function unwrapExpression(formatted: string): string | undefined {
  if (!formatted.startsWith(EXPRESSION_HEAD)) {
    return undefined;
  }
  let body = formatted.slice(EXPRESSION_HEAD.length).trimEnd();
  if (body.endsWith(';')) {
    body = body.slice(0, -1);
  }
  if (body.startsWith('(\n') && body.endsWith('\n)')) {
    body = dedent(body.slice(2, -2));
  }
  return body.length === 0 ? undefined : body;
}

// The inside of `.__stackiDeclarations { … }`, dedented to column 0.
function unwrapDeclarations(formatted: string): string | undefined {
  if (!formatted.startsWith(RULE_HEAD)) {
    return undefined;
  }
  const close = formatted.trimEnd().lastIndexOf('}');
  if (close < RULE_HEAD.length) {
    return undefined;
  }
  return dedent(
    formatted
      .slice(RULE_HEAD.length, close)
      .replace(/^\n/, '')
      .replace(/\n[ \t]*$/, ''),
  );
}

function dedent(text: string): string {
  const lines = text.split('\n');
  const indents = lines.filter((line) => line.trim().length > 0).map((line) => /^[ \t]*/.exec(line)?.[0].length ?? 0);
  // A reduce, not Math.min(...indents): a spread of a long text's lines can exceed the call stack.
  const common = indents.reduce((least, width) => Math.min(least, width), indents[0] ?? 0);
  return lines.map((line) => line.slice(Math.min(common, line.length - line.trimStart().length))).join('\n');
}

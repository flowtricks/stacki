// A font's main CSS variable renamed (`--font-a` → `--font-b`) in the files that name it, as exact token swaps and
// nothing else: `var(--font-a)` wherever it is read (stylesheets, `<style>` blocks, inline `style` attributes), a
// stylesheet's own `--font-a:` declaration, and the `cssVariable="--font-a"` of a `<Font>` tag. A longer name
// that starts the same (`--font-a-bold`) is never touched, and no selector, value or other property changes.
// Each rewritten file is checked afterwards: no reference to the old name is left, every swap now names the new
// one, and a stylesheet that parsed before still parses. The astro.config entry is edited by configFontEdit.ts;
// this module only rewrites the site's own files, and never writes: the plan is shown first (fontChangePlan.ts).
import postcss from 'postcss';
import { escapeRegExp } from '../../../shared/core/regExpText';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import { isCssVariable } from '../../../shared/properties/fonts/fontNames';
import { isNewFontVariable } from '../../../shared/properties/fonts/fontRename';
import type { FontChangeView, FontError } from '../../../shared/properties/fonts/fontsContract';
import { styleBlocks } from './fontCss';
import type { FontScan } from './fontScan';

/** One file the rename rewrites, with the lines it changes as the review shows them. */
export interface RenamedFile {
  readonly kind: Extract<FontChangeView['kind'], 'edit-css' | 'edit-head'>;
  readonly file: string;
  readonly before: string;
  readonly after: string;
  readonly added: string;
  readonly removed: string;
}

/** Characters that may continue a custom property's name: a match must not be followed by one. */
const NAME_TAIL = '(?![A-Za-z0-9_-])';

function escaped(variable: string): string {
  assert(isCssVariable(variable), 'Only a CSS variable is searched for');
  return escapeRegExp(variable);
}

/** `var(--x` read anywhere: the name only, so a fallback after it stays as written. */
function readPattern(variable: string): RegExp {
  return new RegExp(`(var\\(\\s*)${escaped(variable)}${NAME_TAIL}`, 'g');
}

/** `--x:` declared at the start of a declaration (after `{`, `;` or whitespace). */
function declarationPattern(variable: string): RegExp {
  return new RegExp(`(^|[{;\\s])${escaped(variable)}(?=\\s*:)`, 'g');
}

/** `cssVariable="--x"`, `'--x'` or `{"--x"}` on a `<Font>` tag. */
function tagPattern(variable: string): RegExp {
  return new RegExp(`(\\bcssVariable\\s*=\\s*\\{?\\s*["'\`])${escaped(variable)}(["'\`])`, 'g');
}

interface Swapped {
  readonly text: string;
  readonly count: number;
}

/** Swaps every match of `pattern` in `text` for its first group plus `to` (plus a closing second group, if any). */
function swap(text: string, pattern: RegExp, to: string): Swapped {
  let count = 0;
  const written = text.replace(pattern, (_match: string, lead: string, close: unknown) => {
    count += 1;
    return `${lead}${to}${typeof close === 'string' && close.length === 1 ? close : ''}`;
  });
  assert(count <= text.length, 'Swaps are bounded by the text');
  return { text: written, count };
}

function countOf(text: string, pattern: RegExp): number {
  return [...text.matchAll(pattern)].length;
}

/** Declarations swapped inside CSS only: a stylesheet whole, or each `<style>` block of an `.astro` file. */
function swapDeclarations(file: string, text: string, from: string, to: string): Swapped {
  if (file.endsWith('.css')) {
    return swap(text, declarationPattern(from), to);
  }
  let count = 0;
  let written = '';
  let at = 0;
  // Blocks are found in the original text and in order, so their offsets hold while the text is rebuilt.
  for (const block of styleBlocks(file, text)) {
    const swapped = swap(block.css, declarationPattern(from), to);
    written += text.slice(at, block.offset) + swapped.text;
    at = block.offset + block.css.length;
    count += swapped.count;
  }
  return { text: written + text.slice(at), count };
}

/** Every changed line of a same-length rewrite, before and after, as the review shows them. */
function changedLines(before: string, after: string): { readonly added: string; readonly removed: string } {
  const old = before.split('\n');
  const fresh = after.split('\n');
  assert(old.length === fresh.length, 'A token swap keeps every line');
  const added: string[] = [];
  const removed: string[] = [];
  for (let index = 0; index < old.length; index += 1) {
    const was = old[index] ?? '';
    const now = fresh[index] ?? '';
    if (was !== now) {
      removed.push(was.trim());
      added.push(now.trim());
    }
  }
  return { added: added.join('\n'), removed: removed.join('\n') };
}

function parses(css: string): boolean {
  try {
    postcss.parse(css);
    return true;
  } catch {
    return false;
  }
}

/**
 * One file with `from` renamed to `to`; undefined when it names `from` only in ways that are not references (a
 * comment's prose, a longer name), and refused when the result does not check out.
 */
export function renameVariableIn(file: string, text: string, from: string, to: string): Result<RenamedFile | undefined, FontError> {
  assert(isNewFontVariable(to), 'A font is renamed to a variable Stacki may write');
  assert(from !== to, 'A rename changes the name');
  const css = file.endsWith('.css');
  const reads = swap(text, readPattern(from), to);
  const declared = swapDeclarations(file, reads.text, from, to);
  const tags = css ? { text: declared.text, count: 0 } : swap(declared.text, tagPattern(from), to);
  const swaps = reads.count + declared.count + tags.count;
  if (swaps === 0) {
    return ok(undefined);
  }
  const after = tags.text;
  // Afterwards: no reference to the old name is left, and each swap now names the new one.
  const left = countOf(after, readPattern(from)) + countOf(after, tagPattern(from)) + (css ? countOf(after, declarationPattern(from)) : 0);
  const named = countOf(after, readPattern(to)) + countOf(after, tagPattern(to));
  const namedBefore = countOf(text, readPattern(to)) + countOf(text, tagPattern(to));
  if (left !== 0 || named - namedBefore !== reads.count + tags.count) {
    return err({ code: 'set-in-code' });
  }
  if (css && parses(text) && !parses(after)) {
    return err({ code: 'set-in-code' });
  }
  assert(after.length === text.length + swaps * (to.length - from.length), 'Only the name changed, once per swap');
  const lines = changedLines(text, after);
  return ok({ kind: tags.count > 0 ? 'edit-head' : 'edit-css', file, before: text, after, ...lines });
}

/** Every variable the project already has, which a font's new variable must not be. */
export function takenVariables(scan: Pick<FontScan, 'css' | 'inlineVariables' | 'variableFiles'>, roles: readonly string[]): ReadonlySet<string> {
  const taken = new Set<string>([...scan.css.definitions.keys(), ...scan.inlineVariables, ...scan.variableFiles.keys(), ...roles]);
  for (const use of scan.css.fontVariables) {
    taken.add(use.variable);
  }
  return taken;
}

/** The site's files with the variable renamed, from the files the scan saw naming it, however many they are. */
export function renameVariableFiles(
  files: readonly string[],
  rename: { readonly from: string; readonly to: string },
  readText: (file: string) => string | undefined,
): Result<readonly RenamedFile[], FontError> {
  const renamed: RenamedFile[] = [];
  for (const file of files) {
    if (!file.endsWith('.css') && !file.endsWith('.astro')) {
      continue;
    }
    const text = readText(file);
    if (text === undefined) {
      return err({ code: 'not-found' });
    }
    const one = renameVariableIn(file, text, rename.from, rename.to);
    if (!one.ok) {
      return one;
    }
    if (one.value !== undefined) {
      renamed.push(one.value);
    }
  }
  assert(renamed.length <= files.length, 'Only the files named are rewritten');
  return ok(renamed);
}

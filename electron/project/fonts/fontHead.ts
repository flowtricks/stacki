// Adds `<Font cssVariable="…" />` to the component that writes a page's `<head>`, and Astro's import of it
// when the file has none, as two small insertions: every other byte stays as it was. Placement follows what is
// already there: after the last `<Font>` tag, else after `<meta charset>`, else after `<head>`. A file where
// none of those is plain, or where the name `Font` already means something else, is refused, and the screen
// gives the person the line to add instead.
import { assert } from '../../../shared/core/assert';
import { escapeRegExp } from '../../../shared/core/regExpText';
import { isCssVariable } from '../../../shared/properties/fonts/fontNames';
import { fontComponentNames, fontTagsOf, frontmatterOf } from './fontAstro';

export interface HeadTag {
  readonly cssVariable: string;
  /** Preload the regular upright face only (the approved default for the font of the text seen first). */
  readonly preload: boolean;
}

/** The tag as the screen shows it, and as it is written. */
export function fontTagCode(tag: HeadTag, name = 'Font'): string {
  assert(isCssVariable(tag.cssVariable), 'A tag names a CSS variable');
  const preload = tag.preload ? ` preload={[{ weight: 400, style: 'normal' }]}` : '';
  return `<${name} cssVariable="${tag.cssVariable}"${preload} />`;
}

export const FONT_IMPORT = "import { Font } from 'astro:assets';";

function lineEnd(text: string, at: number): number {
  const end = text.indexOf('\n', at);
  return end === -1 ? text.length : end;
}

function indentAt(text: string, at: number): string {
  const start = text.lastIndexOf('\n', at - 1) + 1;
  return /^[ \t]*/.exec(text.slice(start))?.[0] ?? '';
}

// Where the new tag goes: the end of an anchor line, with that line's indentation.
function anchorOf(text: string, from: number, names: readonly string[]): { readonly at: number; readonly indent: string } | undefined {
  const template = text.slice(from);
  let last: number | undefined;
  for (const name of names) {
    for (const match of template.matchAll(new RegExp(`<${name}\\b[^>]*?/?>`, 'g'))) {
      last = Math.max(last ?? 0, from + match.index + match[0].length);
    }
  }
  if (last !== undefined) {
    return { at: lineEnd(text, last), indent: indentAt(text, last) };
  }
  const meta = /<meta\s+charset[^>]*>/i.exec(template);
  if (meta !== null) {
    return { at: lineEnd(text, from + meta.index), indent: indentAt(text, from + meta.index) };
  }
  const head = /<head(?:\s[^>]*)?>/i.exec(template);
  if (head !== null) {
    const at = from + head.index;
    return { at: lineEnd(text, at), indent: `${indentAt(text, at)}  ` };
  }
  return undefined;
}

export type HeadEdit = { readonly kind: 'written'; readonly text: string; readonly added: string } | { readonly kind: 'refused' };

export function addFontTag(text: string, tag: HeadTag): HeadEdit {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const names = fontComponentNames(text);
  const front = frontmatterOf(text);
  let importEdit: { readonly at: number; readonly text: string } | undefined;
  if (names.length === 0) {
    // `Font` must be free: a component or variable of that name would be shadowed or clash.
    if (/\bFont\b/.test(front.body)) {
      return { kind: 'refused' };
    }
    if (front.end === 0) {
      importEdit = { at: 0, text: `---${eol}${FONT_IMPORT}${eol}---${eol}` };
    } else {
      const imports = [...front.body.matchAll(/^import\s[^\n]*$/gm)].at(-1);
      const bodyStart = text.indexOf('\n', text.indexOf('---')) + 1;
      importEdit =
        imports === undefined
          ? { at: bodyStart, text: `${FONT_IMPORT}${eol}` }
          : { at: lineEnd(text, bodyStart + imports.index), text: `${eol}${FONT_IMPORT}` };
    }
  }
  const name = names[0] ?? 'Font';
  const anchor = anchorOf(text, front.end, names.length === 0 ? ['Font'] : names);
  if (anchor === undefined) {
    return { kind: 'refused' };
  }
  const added = fontTagCode(tag, name);
  const insertions = [{ at: anchor.at, text: `${eol}${anchor.indent}${added}` }, ...(importEdit === undefined ? [] : [importEdit])];
  const written = insertions.sort((first, second) => second.at - first.at).reduce((out, each) => out.slice(0, each.at) + each.text + out.slice(each.at), text);
  // The result must read back with exactly one more tag, for this variable.
  const before = fontTagsOf({ file: 'head.astro', text }).filter((each) => each.cssVariable === tag.cssVariable).length;
  const after = fontTagsOf({ file: 'head.astro', text: written }).filter((each) => each.cssVariable === tag.cssVariable).length;
  return after === before + 1 ? { kind: 'written', text: written, added } : { kind: 'refused' };
}

/**
 * Takes out the `<Font>` tags that load one variable, each with its own line when it stands alone. Astro's import
 * stays: other tags or code may use it, and an unused import builds fine. Refused when a tag for the variable is
 * written in a way the reader does not recognise (it would be left behind).
 */
export function removeFontTags(text: string, cssVariable: string): HeadEdit {
  assert(isCssVariable(cssVariable), 'Tags are removed by CSS variable');
  const names = fontComponentNames(text);
  const front = frontmatterOf(text);
  const cuts: { start: number; end: number }[] = [];
  const removed: string[] = [];
  for (const name of names) {
    const pattern = new RegExp(`<${escapeRegExp(name)}\\b([^>]*?)/?>`, 'g');
    pattern.lastIndex = front.end;
    for (let match = pattern.exec(text); match !== null && cuts.length < 64; match = pattern.exec(text)) {
      const literal = /\bcssVariable\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*["'`]([^"'`$]*)["'`]\s*\})/.exec(match[1] ?? '');
      if ((literal?.[1] ?? literal?.[2] ?? literal?.[3]) !== cssVariable) {
        continue;
      }
      let start = match.index;
      let end = match.index + match[0].length;
      const lineStart = text.lastIndexOf('\n', start - 1) + 1;
      const after = /^[ \t]*\r?\n/.exec(text.slice(end))?.[0];
      if (/^[ \t]*$/.test(text.slice(lineStart, start)) && after !== undefined) {
        start = lineStart;
        end += after.length;
      }
      cuts.push({ start, end });
      removed.push(match[0]);
    }
  }
  if (cuts.length === 0) {
    return { kind: 'refused' };
  }
  const written = cuts.sort((first, second) => second.start - first.start).reduce((out, cut) => out.slice(0, cut.start) + out.slice(cut.end), text);
  const left = fontTagsOf({ file: 'head.astro', text: written }).filter((tag) => tag.cssVariable === cssVariable).length;
  return left === 0 ? { kind: 'written', text: written, added: removed.join('\n') } : { kind: 'refused' };
}

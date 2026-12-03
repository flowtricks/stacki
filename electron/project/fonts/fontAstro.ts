// What a site's `.astro` files say about fonts, read as text and never run: the `<Font>` tags (Astro's own
// component, imported from `astro:assets` under any name), which files write a page's `<head>`, and which pages
// reach those files through their imports. A tag whose `cssVariable` is an expression is "built by code":
// reported, never guessed.
import * as path from 'node:path';
import { escapeRegExp } from '../../../shared/core/regExpText';
import { assert } from '../../../shared/core/assert';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';

export interface FontTag {
  readonly file: string;
  /** 1-based. */
  readonly line: number;
  /** Undefined when the variable is an expression. */
  readonly cssVariable: string | undefined;
}

export interface AstroFile {
  /** Project-relative. */
  readonly file: string;
  readonly text: string;
}

/** The frontmatter between the opening `---` fences; empty when there is none. */
export function frontmatterOf(text: string): { readonly body: string; readonly end: number } {
  const match = /^(?:﻿)?\s*---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  return match === null ? { body: '', end: 0 } : { body: match[1] ?? '', end: match[0].length };
}

/** The names a file gives Astro's `Font` component (`import { Font as Type } from 'astro:assets'`). */
export function fontComponentNames(text: string): readonly string[] {
  const names: string[] = [];
  const imports = /import\s*\{([^}]*)\}\s*from\s*['"]astro:assets['"]/g;
  const body = frontmatterOf(text).body;
  for (let match = imports.exec(body); match !== null; match = imports.exec(body)) {
    for (const part of (match[1] ?? '').split(',')) {
      const named = /^\s*Font(?:\s+as\s+([A-Za-z_$][\w$]*))?\s*$/.exec(part);
      if (named !== null) {
        names.push(named[1] ?? 'Font');
      }
    }
    if (names.length >= 8) {
      break;
    }
  }
  return names;
}

function lineAt(text: string, index: number): number {
  let line = 1;
  for (let at = text.indexOf('\n'); at !== -1 && at < index; at = text.indexOf('\n', at + 1)) {
    line += 1;
  }
  return line;
}

export function fontTagsOf(source: AstroFile): readonly FontTag[] {
  assert(!source.file.startsWith('/'), 'A scanned file is project-relative');
  const names = fontComponentNames(source.text);
  const tags: FontTag[] = [];
  const template = frontmatterOf(source.text).end;
  for (const name of names) {
    const pattern = new RegExp(`<${escapeRegExp(name)}\\b([^>]*?)/?>`, 'g');
    pattern.lastIndex = template;
    for (let match = pattern.exec(source.text); match !== null && tags.length < FONT_LIMITS.usesMax; match = pattern.exec(source.text)) {
      const attributes = match[1] ?? '';
      const literal = /\bcssVariable\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*["'`]([^"'`$]*)["'`]\s*\})/.exec(attributes);
      tags.push({
        file: source.file,
        line: lineAt(source.text, match.index),
        cssVariable: literal === null ? undefined : (literal[1] ?? literal[2] ?? literal[3]),
      });
    }
  }
  return tags;
}

/** A file that writes a page's `<head>`, or the part of it components such as `BaseHead.astro` hold. */
export function writesHead(text: string): boolean {
  const template = text.slice(frontmatterOf(text).end);
  return /<head[\s>]/i.test(template) || /<meta\s+charset/i.test(template);
}

/** Import prefixes the project maps to folders (`@/` → `src/`), from its tsconfig `paths`. */
export type ImportAliases = ReadonlyMap<string, string>;

/** The project files a `.astro` file imports by a relative path or a mapped prefix. */
export function relativeImports(source: AstroFile, aliases: ImportAliases): readonly string[] {
  const found: string[] = [];
  const pattern = /import\s+(?:[\w$*{}\s,]+\s+from\s+)?['"]([^'"]+)['"]/g;
  const body = frontmatterOf(source.text).body;
  for (let match = pattern.exec(body); match !== null && found.length < 200; match = pattern.exec(body)) {
    const specifier = match[1] ?? '';
    const alias = [...aliases].find(([prefix]) => specifier.startsWith(prefix));
    const joined = specifier.startsWith('.')
      ? path.posix.normalize(path.posix.join(path.posix.dirname(source.file), specifier))
      : alias === undefined
        ? undefined
        : path.posix.normalize(`${alias[1]}/${specifier.slice(alias[0].length)}`);
    if (joined !== undefined && !joined.startsWith('../') && !joined.startsWith('/')) {
      found.push(joined);
    }
  }
  return found;
}

/** For each head file, how many pages reach it through imports, following at most FONT_LIMITS.importDepthMax steps. */
export function pagesReaching(
  files: readonly AstroFile[],
  pages: readonly string[],
  heads: readonly string[],
  aliases: ImportAliases,
): ReadonlyMap<string, number> {
  assert(new Set(heads).size === heads.length, 'Each head file is counted once');
  const imports = new Map(files.map((source) => [source.file, relativeImports(source, aliases)]));
  const reached = new Map(heads.map((head) => [head, 0]));
  for (const page of pages) {
    const seen = new Set<string>([page]);
    let frontier = [page];
    for (let depth = 0; depth < FONT_LIMITS.importDepthMax && frontier.length > 0; depth += 1) {
      const next: string[] = [];
      for (const file of frontier) {
        for (const target of imports.get(file) ?? []) {
          if (!seen.has(target) && seen.size < FONT_LIMITS.filesScannedMax) {
            seen.add(target);
            next.push(target);
          }
        }
      }
      frontier = next;
    }
    for (const head of heads) {
      if (seen.has(head)) {
        reached.set(head, (reached.get(head) ?? 0) + 1);
      }
    }
  }
  return reached;
}

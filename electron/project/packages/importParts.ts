// Which parts of a package a source file uses, read from its text and never by running it (owner, 2026-12-02: "should
// things like SplitText show up in here?"). A part is a subpath the file imports (`gsap/SplitText`), a name it
// imports from the package or a subpath (`{ gsap }`, `SplitText`, a default or a namespace's local name), or, for
// GSAP, a plugin it registers (`gsap.registerPlugin(SplitText, ScrollTrigger)`). Pure and bounded: one pass of a few
// regular expressions over text the uses scan has already read. `astro:*` modules belong to no package.
import { assert } from '../../../shared/core/assert';
import type { PartKind } from '../../../shared/properties/packages/packagesContract';
import { packageOfSpecifier } from '../../../shared/properties/packages/packageNames';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';

export interface FoundPart {
  readonly packageName: string;
  readonly name: string;
  readonly kind: PartKind;
  /** Where in the text the part is named, in reading order: the subpath's specifier or the name itself (bounded). */
  readonly offsets: readonly number[];
}

/** A static import or re-export with its clause, a dynamic import or a require with a string literal, a side-effect import. */
const STATEMENTS =
  /\bimport\s+([\w$*{}\s,]{0,600}?)\s*from\s*['"]([^'"\n]{1,256})['"]|\bexport\s+(\{[^}]{0,600}\}|\*(?:\s+as\s+[\w$]+)?)\s*from\s*['"]([^'"\n]{1,256})['"]|\bimport\s*\(\s*['"]([^'"\n]{1,256})['"]\s*\)|\brequire\s*\(\s*['"]([^'"\n]{1,256})['"]\s*\)|\bimport\s+['"]([^'"\n]{1,256})['"]/g;
const REGISTER = /\bgsap\s*\.\s*registerPlugin\s*\(([^)]{0,600})\)/g;
const IDENTIFIER = /^[A-Za-z_$][\w$]{0,119}$/;
/** Statements read from one file: a real file has tens; past this the rest is left. */
const STATEMENTS_MAX = 400;

/** The names an import clause brings in: `X`, `* as N`, `{ a, b as c }`, `X, { a }`. Imported names, not aliases. */
export function clauseNames(clause: string): readonly string[] {
  const names: string[] = [];
  const braces = /\{([^}]*)\}/.exec(clause);
  const outside = clause.replace(/\{[^}]*\}/, ' ').replace(/^\s*type\s+/, '');
  for (const piece of outside.split(',')) {
    const trimmed = piece.trim();
    const namespace = /^\*\s+as\s+([\w$]+)$/.exec(trimmed);
    const name = namespace === null ? trimmed : namespace[1];
    if (name !== undefined && IDENTIFIER.test(name)) {
      names.push(name);
    }
  }
  for (const piece of (braces?.[1] ?? '').split(',')) {
    const imported =
      piece
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/)[0]
        ?.trim() ?? '';
    if (IDENTIFIER.test(imported) && imported !== 'default') {
      names.push(imported);
    }
  }
  assert(
    names.every((name) => IDENTIFIER.test(name)),
    'clauseNames: only identifiers',
  );
  return names;
}

/** The plugins a file registers with `gsap.registerPlugin(...)`: identifiers only; a spread is skipped. */
export function registeredPlugins(text: string): readonly string[] {
  const plugins: string[] = [];
  for (const each of registeredPluginNames(text)) {
    if (!plugins.includes(each.name)) {
      plugins.push(each.name);
    }
  }
  return plugins;
}

/** Each plugin name registered, with where it is written, in reading order (a name registered twice is listed twice). */
function registeredPluginNames(text: string): readonly { readonly name: string; readonly offset: number }[] {
  const found: { readonly name: string; readonly offset: number }[] = [];
  for (const match of text.matchAll(REGISTER)) {
    const list = match[1] ?? '';
    // The arguments start right after the call's opening parenthesis, the last character before them.
    const listOffset = match.index + match[0].length - list.length - 1;
    let start = 0;
    for (const argument of list.split(',')) {
      const name = argument.trim();
      if (IDENTIFIER.test(name)) {
        found.push({ name, offset: listOffset + start + argument.indexOf(name) });
      }
      start += argument.length + 1;
    }
  }
  return found;
}

/** Where `word` is first written in `chunk` as a whole identifier, or -1. */
export function wordOffset(chunk: string, word: string): number {
  assert(word.length > 0, 'wordOffset: a word has characters');
  for (let index = chunk.indexOf(word); index >= 0; index = chunk.indexOf(word, index + 1)) {
    const before = chunk[index - 1] ?? ' ';
    const after = chunk[index + word.length] ?? ' ';
    if (!/[\w$]/.test(before) && !/[\w$]/.test(after)) {
      return index;
    }
  }
  return -1;
}

function part(packageName: string, name: string, kind: PartKind, offset: number): FoundPart | undefined {
  if (name.length === 0 || name.length > PACKAGES_LIMITS.partCharsMax || /[\s'"`]/.test(name)) {
    return undefined;
  }
  assert(offset >= 0, 'part: a part is named somewhere in its file');
  return { packageName, name, kind, offsets: [offset] };
}

/** The parts one file uses, of any package, each once (a subpath wins over a binding of the same name). */
export function importParts(text: string): readonly FoundPart[] {
  const found = new Map<string, FoundPart>();
  const add = (candidate: FoundPart | undefined): void => {
    if (candidate === undefined) {
      return;
    }
    const key = `${candidate.packageName}\u0000${candidate.name}`;
    const known = found.get(key);
    if (known === undefined) {
      found.set(key, candidate);
    } else if (known.offsets.length < PACKAGES_LIMITS.spotsPerFileMax) {
      // The same part named again in the file: one more place to step to, kept in reading order.
      found.set(key, { ...known, offsets: [...known.offsets, ...candidate.offsets].sort((left, right) => left - right) });
    }
  };
  let gsapImported = false;
  let seen = 0;
  for (const match of text.matchAll(STATEMENTS)) {
    seen += 1;
    if (seen > STATEMENTS_MAX) {
      break;
    }
    const specifier = match[2] ?? match[4] ?? match[5] ?? match[6] ?? match[7] ?? '';
    const packageName = packageOfSpecifier(specifier);
    if (packageName === undefined) {
      continue;
    }
    gsapImported ||= packageName === 'gsap';
    const statement = match[0];
    if (specifier.length > packageName.length) {
      add(part(packageName, specifier.slice(packageName.length + 1), 'subpath', match.index + statement.lastIndexOf(specifier)));
    }
    const clause = match[1] ?? match[3] ?? '';
    for (const name of clause.startsWith('*') ? [] : clauseNames(clause)) {
      const at = wordOffset(statement, name);
      add(part(packageName, name, 'binding', match.index + Math.max(0, at)));
    }
  }
  if (gsapImported) {
    for (const plugin of registeredPluginNames(text)) {
      add(part('gsap', plugin.name, 'plugin', plugin.offset));
    }
  }
  return [...found.values()];
}

/**
 * Whether the installed package ships `subpath`, from its package.json `exports` (exact keys and one-star
 * patterns) or, without `exports`, from its files. `exists` answers for a path inside the package folder.
 */
export function shipsSubpath(manifest: unknown, subpath: string, exists: (relative: string) => boolean): boolean {
  assert(subpath.length > 0, 'shipsSubpath: a subpath names something');
  assert(!subpath.startsWith('/'), 'shipsSubpath: a subpath is relative');
  const exportsField: unknown = typeof manifest === 'object' && manifest !== null ? Reflect.get(manifest, 'exports') : undefined;
  if (typeof exportsField === 'object' && exportsField !== null && !Array.isArray(exportsField)) {
    const keys = Object.keys(exportsField);
    if (!keys.some((key) => key.startsWith('.'))) {
      return false; // Conditions only: the package exports its root and nothing else.
    }
    const wanted = `./${subpath}`;
    return keys.some((key) => {
      if (key === wanted) {
        return true;
      }
      const star = key.indexOf('*');
      if (star < 0) {
        return false;
      }
      const prefix = key.slice(0, star);
      const suffix = key.slice(star + 1);
      return wanted.length >= prefix.length + suffix.length && wanted.startsWith(prefix) && wanted.endsWith(suffix);
    });
  }
  if (typeof exportsField === 'string') {
    return false; // A single export: the root only.
  }
  const candidates = [subpath, `${subpath}.js`, `${subpath}.mjs`, `${subpath}.cjs`, `${subpath}/index.js`, `${subpath}/package.json`, `${subpath}.d.ts`];
  return candidates.some(exists);
}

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
  for (const match of text.matchAll(REGISTER)) {
    for (const argument of (match[1] ?? '').split(',')) {
      const name = argument.trim();
      if (IDENTIFIER.test(name) && !plugins.includes(name)) {
        plugins.push(name);
      }
    }
  }
  return plugins;
}

function part(packageName: string, name: string, kind: PartKind): FoundPart | undefined {
  if (name.length === 0 || name.length > PACKAGES_LIMITS.partCharsMax || /[\s'"`]/.test(name)) {
    return undefined;
  }
  return { packageName, name, kind };
}

/** The parts one file uses, of any package, each once (a subpath wins over a binding of the same name). */
export function importParts(text: string): readonly FoundPart[] {
  const found = new Map<string, FoundPart>();
  const add = (candidate: FoundPart | undefined): void => {
    if (candidate === undefined) {
      return;
    }
    const key = `${candidate.packageName}\u0000${candidate.name}`;
    if (!found.has(key)) {
      found.set(key, candidate);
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
    if (specifier.length > packageName.length) {
      add(part(packageName, specifier.slice(packageName.length + 1), 'subpath'));
    }
    const clause = match[1] ?? match[3] ?? '';
    for (const name of clause.startsWith('*') ? [] : clauseNames(clause)) {
      add(part(packageName, name, 'binding'));
    }
  }
  if (gsapImported) {
    for (const plugin of registeredPlugins(text)) {
      add(part('gsap', plugin, 'plugin'));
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

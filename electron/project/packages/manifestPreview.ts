// What package.json will say after a change, for "Review changes" before anything runs. npm writes package.json
// itself: it keeps the file's indentation and line ending, sorts each dependency list by name and writes the
// version as a `^` range unless the entry was exact before. pnpm does the same but keeps a `~`, and writes a newly
// added version exactly. Bun writes as pnpm does, but keeps the list's order on an update, drops a list left empty and
// keeps a short array on its line. The caller says which (packageChange.ts), so the review shows the lines that will be written;
// the lockfile's changes are left to the manager and are not predicted.
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import type { PackageChange, PackageSection } from '../../../shared/properties/packages/packagesContract';

/** What is written before the version: `''` for an exact one. */
export type VersionPrefix = '^' | '~' | '';

function indentOf(text: string): string | number {
  const match = /^\{\r?\n([ \t]+)"/.exec(text);
  return match?.[1] ?? 2;
}

function sorted(entries: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(entries).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)));
}

/** Where each array of a JSON text starts and ends, in the order they start. Strings are stepped over. */
function arraySpans(text: string): readonly { readonly start: number; readonly end: number }[] {
  const spans: { readonly start: number; end: number }[] = [];
  const open: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      for (index += 1; index < text.length && text[index] !== '"'; index += 1) {
        if (text[index] === '\\') {
          index += 1;
        }
      }
    } else if (character === '[') {
      open.push(spans.length);
      spans.push({ start: index, end: text.length });
    } else if (character === ']') {
      const span = spans[open.pop() ?? -1];
      if (span !== undefined) {
        span.end = index + 1;
      }
    }
  }
  return spans;
}

/**
 * `written` with every array on one line that is on one line in `text`, as Bun prints them; JSON.stringify gives each
 * item a line. The two texts hold the same arrays in the same order, because a change only touches lists of versions.
 */
function withShortArrays(written: string, text: string): string {
  const [before, after] = [arraySpans(text), arraySpans(written)];
  assert(before.length === after.length, 'A package change adds and removes no array');
  let result = written;
  for (let index = after.length - 1; index >= 0; index -= 1) {
    const [was, is] = [before[index], after[index]];
    if (was === undefined || is === undefined || /[\n{]/.test(text.slice(was.start, was.end)) || text.slice(was.start + 1, was.end).includes('[')) {
      continue;
    }
    const items: unknown = JSON.parse(result.slice(is.start, is.end));
    assert(Array.isArray(items), 'An array span holds an array');
    result = `${result.slice(0, is.start)}[${items.map((item: unknown) => JSON.stringify(item)).join(', ')}]${result.slice(is.end)}`;
  }
  return result;
}

/** Stands for the version of a package the manager picks itself (an integration's own packages). */
const NEWEST = '(newest)';

/** One text for the same JSON value, whatever the order of its keys; `trustedDependencies` left out. */
function unordered(manifest: Readonly<Record<string, unknown>>): string {
  return JSON.stringify({ ...manifest, trustedDependencies: undefined }, (_key, value: unknown) => {
    const record = Array.isArray(value) ? undefined : toRecord(value);
    return record === undefined ? value : sorted(record);
  });
}

/**
 * The reviewed package.json, with the versions the manager picked filled in, when `written` says the same: the same
 * keys and values in any order and layout, `trustedDependencies` aside (bunInstall.ts). Undefined when the manager
 * wrote anything the review did not show.
 */
export function settledManifest(reviewed: string, written: string): string | undefined {
  const [wanted, got] = [toRecord(JSON.parse(reviewed)), toRecord(JSON.parse(written))];
  assert(wanted !== undefined, 'A reviewed package.json is an object');
  if (got === undefined) {
    return undefined;
  }
  let settled = reviewed;
  for (const section of ['dependencies', 'devDependencies'] as const) {
    const [reviewedList, listed] = [toRecord(wanted[section]) ?? {}, toRecord(got[section]) ?? {}];
    const picked = Object.entries(reviewedList).filter(([, version]) => version === NEWEST);
    for (const [name] of picked) {
      const version = listed[name];
      if (typeof version !== 'string') {
        return undefined;
      }
      settled = settled.replace(`${JSON.stringify(name)}: "${NEWEST}"`, `${JSON.stringify(name)}: ${JSON.stringify(version)}`);
    }
  }
  const asked = toRecord(JSON.parse(settled));
  assert(asked !== undefined, 'Filling in a version keeps package.json an object');
  return unordered(asked) === unordered(got) ? settled : undefined;
}

/** Who writes package.json: npm and pnpm sort each list; Bun sorts one only when it adds to it. */
export type ManifestWriter = 'sorts' | 'bun-add' | 'bun-update' | 'bun-remove';

/** package.json's text after `change`, or undefined when the file is not a JSON object. */
export function predictedManifest(
  text: string,
  change: Exclude<PackageChange, { readonly kind: 'update-many' }>,
  options: { readonly section: PackageSection; readonly prefix: VersionPrefix; readonly extras: readonly string[]; readonly writer?: ManifestWriter },
): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  const manifest = toRecord(parsed);
  if (manifest === undefined) {
    return undefined;
  }
  const writer = options.writer ?? 'sorts';
  let next: Record<string, unknown> = { ...manifest };
  const list = (section: PackageSection): Record<string, unknown> => ({ ...(toRecord(next[section]) ?? {}) });
  switch (change.kind) {
    case 'add':
    case 'update': {
      const entries = list(options.section);
      entries[change.name] = `${options.prefix}${change.version}`;
      for (const extra of options.extras) {
        // An integration's own packages: the manager picks their newest versions, shown as such.
        entries[extra] = entries[extra] ?? NEWEST;
      }
      next[options.section] = writer === 'bun-update' ? entries : sorted(entries);
      break;
    }
    case 'remove': {
      for (const section of ['dependencies', 'devDependencies'] as const) {
        const entries = list(section);
        if (Object.hasOwn(entries, change.name)) {
          const left = Object.entries(entries).filter(([name]) => name !== change.name);
          if (left.length === 0 && writer === 'bun-remove') {
            next = Object.fromEntries(Object.entries(next).filter(([key]) => key !== section));
          } else {
            next[section] = Object.fromEntries(left);
          }
        }
      }
      break;
    }
    default: {
      const exhaustive: never = change;
      return exhaustive;
    }
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const printed = JSON.stringify(next, null, indentOf(text));
  const written = (writer === 'sorts' ? printed : withShortArrays(printed, text)).split('\n').join(eol);
  assert(written.startsWith('{'), 'A predicted package.json is an object');
  return text.endsWith('\n') ? `${written}${eol}` : written;
}

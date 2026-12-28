// What package.json will say after a change, for "Review changes" before anything runs. npm writes package.json
// itself: it keeps the file's indentation and line ending, sorts each dependency list by name and writes the
// version as a `^` range unless the entry was exact before. pnpm does the same but keeps a `~`, and writes a newly
// added version exactly. The caller says which (packageChange.ts), so the review shows the lines that will be written;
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

/** package.json's text after `change`, or undefined when the file is not a JSON object. */
export function predictedManifest(
  text: string,
  change: Exclude<PackageChange, { readonly kind: 'update-many' }>,
  options: { readonly section: PackageSection; readonly prefix: VersionPrefix; readonly extras: readonly string[] },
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
  const next: Record<string, unknown> = { ...manifest };
  const list = (section: PackageSection): Record<string, unknown> => ({ ...(toRecord(next[section]) ?? {}) });
  switch (change.kind) {
    case 'add':
    case 'update': {
      const entries = list(options.section);
      entries[change.name] = `${options.prefix}${change.version}`;
      for (const extra of options.extras) {
        // An integration's own packages: the manager picks their newest versions, shown as such.
        entries[extra] = entries[extra] ?? '(newest)';
      }
      next[options.section] = sorted(entries);
      break;
    }
    case 'remove': {
      for (const section of ['dependencies', 'devDependencies'] as const) {
        const entries = list(section);
        if (Object.hasOwn(entries, change.name)) {
          next[section] = Object.fromEntries(Object.entries(entries).filter(([name]) => name !== change.name));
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
  const written = JSON.stringify(next, null, indentOf(text)).split('\n').join(eol);
  assert(written.startsWith('{'), 'A predicted package.json is an object');
  return text.endsWith('\n') ? `${written}${eol}` : written;
}

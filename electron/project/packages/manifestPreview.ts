// What package.json will say after a change, for "Review changes" before anything runs. npm writes package.json
// itself: it keeps the file's indentation and line ending, sorts each dependency list by name and writes the
// version as a `^` range unless the entry was exact before. This prediction follows those rules so the review
// shows the lines npm will write; the lockfile's changes are left to npm and are not predicted.
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import type { PackageChange, PackageSection } from '../../../shared/properties/packages/packagesContract';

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
  options: { readonly section: PackageSection; readonly exact: boolean; readonly extras: readonly string[] },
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
      entries[change.name] = options.exact ? change.version : `^${change.version}`;
      for (const extra of options.extras) {
        // An integration's own packages: npm picks their newest versions, shown as such.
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

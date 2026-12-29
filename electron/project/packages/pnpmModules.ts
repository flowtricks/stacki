// Repairs node_modules after a pnpm run that did not finish. pnpm links packages first and writes down what it linked
// last (node_modules/.pnpm/lock.yaml), and its next install trusts that record: stopped in between, it says all is
// up to date while node_modules still holds the new versions. Seen on pnpm 9 to 12; pnpm 12 even kept the updated
// package itself. So the put back makes pnpm forget its record, which makes it link everything again, and then takes
// out the entries the stopped run added, which no record names. Two simpler ways were tried and left: `--force` also
// installs the packages meant for other computers, and forgetting `.modules.yaml` too makes pnpm delete node_modules
// before it knows it can fill it again.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';

const RECORDS = ['.pnpm/lock.yaml', '.pnpm-workspace-state-v1.json', '.pnpm-workspace-state.json'] as const;

function namesIn(folder: string): readonly string[] {
  try {
    return fs.readdirSync(folder);
  } catch {
    return []; // Not there: nothing is installed yet.
  }
}

/** Every package and program directly in node_modules, by its path there: `astro`, `@astrojs/mdx`, `.bin/astro`. */
export function moduleEntries(root: string): ReadonlySet<string> {
  assert(path.isAbsolute(root), 'moduleEntries: an absolute project folder');
  const modules = path.join(root, 'node_modules');
  const entries = namesIn(modules).flatMap((name) => {
    if (name === '.bin' || name.startsWith('@')) {
      return namesIn(path.join(modules, name)).map((inner) => `${name}/${inner}`);
    }
    return name.startsWith('.') ? [] : [name]; // Other dot folders are caches and pnpm's own.
  });
  return new Set(entries);
}

/** Makes pnpm's next install look at every package, not only at what it wrote down before it was stopped. */
export function forgetPnpmRecords(root: string): void {
  for (const record of RECORDS) {
    fs.rmSync(path.join(root, 'node_modules', record), { force: true });
  }
}

/** Takes out what is in node_modules now and was not `before`; a link is removed, never what it points to. */
export function removeStrayEntries(root: string, before: ReadonlySet<string>): void {
  for (const entry of moduleEntries(root)) {
    if (!before.has(entry)) {
      fs.rmSync(path.join(root, 'node_modules', entry), { recursive: true, force: true });
    }
  }
}

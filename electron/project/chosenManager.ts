// A new site belongs to the package manager the person chose, whatever the template or repository it was copied from
// was used with. Three things in a copied project name a manager, and Stacki, the manager itself and a host all read
// them (packageManager.ts): the lockfiles, package.json's `packageManager` and `devEngines.packageManager` fields, and
// pnpm's settings file. Left behind, they made Stacki treat a site made with Bun as a pnpm one, and npm and pnpm refuse
// to install a project whose field names the other.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { assert } from '../../shared/core/assert';
import { toRecord } from '../../shared/core/record';
import { LOCKFILES_BY_MANAGER, PACKAGE_MANAGERS, parsePackageManagerField, type PackageManager } from '../../shared/properties/packageManager';

const PNPM_SETTINGS_FILE = 'pnpm-workspace.yaml';

/** Takes out of a new site what names a manager other than `manager`. The chosen one's own files are never touched. */
export function keepChosenManager(directory: string, manager: PackageManager): void {
  assert(path.isAbsolute(directory), 'keepChosenManager: the site folder is absolute');
  for (const other of PACKAGE_MANAGERS) {
    if (other !== manager) {
      for (const file of LOCKFILES_BY_MANAGER[other]) {
        fs.rmSync(path.join(directory, file), { force: true });
      }
    }
  }
  if (manager !== 'pnpm') {
    dropPnpmSettings(path.join(directory, PNPM_SETTINGS_FILE));
  }
  dropManagerFields(path.join(directory, 'package.json'), manager);
}

// The file is read by pnpm alone. One that lists workspace packages, or the versions of a catalog, holds what the
// person needs to carry over, so it stays; one that holds only pnpm's own settings has no reader left.
function dropPnpmSettings(file: string): void {
  let settings: unknown;
  try {
    settings = parseYaml(fs.readFileSync(file, 'utf8'));
  } catch {
    return; // Not there, or not YAML: nothing Stacki understands well enough to remove.
  }
  const record = toRecord(settings) ?? {};
  if (!['packages', 'catalog', 'catalogs'].some((key) => record[key] !== undefined)) {
    fs.rmSync(file, { force: true });
  }
}

function dropManagerFields(file: string, manager: PackageManager): void {
  let source: string;
  let manifest: Record<string, unknown> | undefined;
  try {
    source = fs.readFileSync(file, 'utf8');
    const parsed: unknown = JSON.parse(source);
    manifest = toRecord(parsed);
  } catch {
    return; // Missing or unreadable: the install says so.
  }
  if (manifest === undefined) {
    return;
  }
  const next = Object.fromEntries(
    Object.entries(manifest).flatMap(([key, value]): readonly (readonly [string, unknown])[] => {
      if (key === 'packageManager') {
        return namesOther(value, manager) ? [] : [[key, value]];
      }
      if (key === 'devEngines') {
        const kept = withoutOtherManager(value, manager);
        return kept === undefined ? [] : [[key, kept]];
      }
      return [[key, value]];
    }),
  );
  if (JSON.stringify(next) !== JSON.stringify(manifest)) {
    const indent = /\n([ \t]+)"/.exec(source)?.[1] ?? '  ';
    fs.writeFileSync(file, `${JSON.stringify(next, undefined, indent)}${source.endsWith('\n') ? '\n' : ''}`, 'utf8');
  }
}

function namesOther(field: unknown, manager: PackageManager): boolean {
  const named = parsePackageManagerField(field);
  return named !== undefined && named !== manager;
}

// `devEngines.packageManager` is one `{ name, version }` or a list of them; every other engine is kept.
function withoutOtherManager(devEngines: unknown, manager: PackageManager): unknown {
  const engines = toRecord(devEngines);
  const listed = engines?.['packageManager'];
  if (engines === undefined || listed === undefined) {
    return devEngines;
  }
  const entries: readonly unknown[] = Array.isArray(listed) ? listed : [listed];
  if (!entries.some((entry) => namesOther(toRecord(entry)?.['name'], manager))) {
    return devEngines;
  }
  const kept = entries.filter((entry) => !namesOther(toRecord(entry)?.['name'], manager));
  const others = Object.fromEntries(Object.entries(engines).filter(([key]) => key !== 'packageManager'));
  const next = kept.length === 0 ? others : { ...others, packageManager: kept };
  return Object.keys(next).length === 0 ? undefined : next;
}

// What a project's own Bun settings mean for a change made from Stacki. Every answer comes from trying Bun 1.3 to 1.5
// on real projects (test/electron/project/packages/bunProject.test.ts runs one of them), and is read from files as
// data: bunfig.toml, .npmrc and package.json. The registry, scopes, linker, minimum release age and cache folder are
// Bun's to read when it runs; only what changes the words of the review is read here.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse as parseToml } from 'smol-toml';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import { BUN_VERSION_MIN } from '../../../shared/properties/packageManager';
import { compareVersions, parseVersion } from '../../../shared/properties/packages/semver';
import { ancestorsOf } from '../packageManager';

export const BUN_SETTINGS_FILE = 'bunfig.toml';

/** Whether this Bun is older than the oldest one the changes were tried on. */
export function bunTooOld(version: string): boolean {
  const [installed, oldest] = [parseVersion(version), parseVersion(BUN_VERSION_MIN)];
  assert(oldest !== undefined, 'The oldest Bun is a version');
  return installed !== undefined && compareVersions(installed, oldest) < 0;
}

function textOf(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined; // Not there, or not readable: Bun says so itself when it runs.
  }
}

/** The person's own Bun settings: Bun looks in XDG_CONFIG_HOME when that is set, else in the home folder. */
function globalSettingsFile(homePath: string): string {
  const configured = process.env['XDG_CONFIG_HOME'];
  return path.join(configured !== undefined && configured.length > 0 ? configured : homePath, '.bunfig.toml');
}

function bunfigExact(file: string): boolean | undefined {
  const text = textOf(file);
  if (text === undefined) {
    return undefined;
  }
  try {
    const exact = toRecord(toRecord(parseToml(text))?.['install'])?.['exact'];
    return typeof exact === 'boolean' ? exact : undefined;
  } catch {
    return undefined; // A broken settings file: Bun refuses it when it runs, and says why in the output.
  }
}

function npmrcExact(file: string): boolean | undefined {
  const value = /^\s*save-exact\s*=\s*"?(true|false)\b/m.exec(textOf(file) ?? '')?.[1];
  return value === undefined ? undefined : value === 'true';
}

/**
 * Whether Bun writes every version it changes exactly (`exact` in bunfig.toml, `save-exact` in .npmrc). bunfig.toml
 * goes before .npmrc, and the project's file before the person's own. Bun 1.3 orders the two kinds of file the other
 * way round; where that matters, what it wrote is not what was reviewed and the change is put back.
 */
export function bunWritesExact(root: string, homePath: string = os.homedir()): boolean {
  assert(path.isAbsolute(root), 'bunWritesExact: an absolute project folder');
  return (
    bunfigExact(path.join(root, BUN_SETTINGS_FILE)) ??
    bunfigExact(globalSettingsFile(homePath)) ??
    npmrcExact(path.join(root, '.npmrc')) ??
    npmrcExact(path.join(homePath, '.npmrc')) ??
    false
  );
}

/** How Bun writes an updated package's version in package.json. */
export type BunUpdateStyle = '^' | '~' | 'exact';

/**
 * How an update of an entry written as `wanted` is asked of Bun, and how the version is written afterwards. `keeps`:
 * `bun update <name>@<version>` keeps the entry's own style on every Bun tried. The rest (`*`, `1.x`, `>=1`, `latest`,
 * a prerelease) is written as a `^` range by some versions and exactly by others, so it goes through `bun add` of the
 * version, which always writes it exactly.
 */
export function bunUpdateStyle(
  wanted: string,
  version: string,
  writes: { readonly exact: boolean },
): { readonly keeps: boolean; readonly style: BunUpdateStyle } {
  if (version.includes('-') || wanted.includes('-')) {
    return { keeps: false, style: 'exact' };
  }
  if (/^\d+\.\d+\.\d+$/.test(wanted)) {
    return { keeps: true, style: 'exact' };
  }
  if (/^\^\d+(?:\.\d+){0,2}$/.test(wanted)) {
    return { keeps: true, style: writes.exact ? 'exact' : '^' };
  }
  if (/^~\d+\.\d+\.\d+$/.test(wanted)) {
    return { keeps: true, style: writes.exact ? 'exact' : '~' };
  }
  return { keeps: false, style: 'exact' };
}

/** package.json's `workspaces`: a list of folder patterns, or an object that holds one. */
function workspacePatterns(manifestText: string | undefined): readonly string[] {
  if (manifestText === undefined) {
    return [];
  }
  try {
    const manifest: unknown = JSON.parse(manifestText);
    const workspaces = toRecord(manifest)?.['workspaces'];
    const listed: unknown = Array.isArray(workspaces) ? workspaces : toRecord(workspaces)?.['packages'];
    return Array.isArray(listed) ? listed.filter((each: unknown): each is string => typeof each === 'string') : [];
  } catch {
    return [];
  }
}

function patternCovers(pattern: string, folder: string): boolean {
  const bare = pattern.replace(/^\.\//, '').replace(/\/+$/, '');
  const source = bare
    .split(/(\*\*|\*)/)
    .map((part) => (part === '**' ? '.*' : part === '*' ? '[^/]*' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')))
    .join('');
  return new RegExp(`^${source}$`).test(folder);
}

/**
 * Whether Bun would take the project for a part of a workspace above it. Bun looks for a package.json whose
 * `workspaces` name the project in every folder up to the top of the disk, past the repository and the home folder
 * where Stacki stops looking (installFolders), and then writes that folder's lockfile: files outside the project.
 */
export function bunWorkspaceAbove(root: string): boolean {
  const [own, ...above] = ancestorsOf(root);
  assert(own !== undefined, 'bunWorkspaceAbove: the project itself');
  if (workspacePatterns(textOf(path.join(own, 'package.json'))).length > 0) {
    return false; // The root of a workspace of its own.
  }
  return above.some((folder) => {
    const member = path.relative(folder, own).split(path.sep).join('/');
    return workspacePatterns(textOf(path.join(folder, 'package.json'))).some((pattern) => patternCovers(pattern, member));
  });
}

const SECRET_SETTING = /(?:token|password|_auth)["']?\s*=\s*["']?([^"'\s,}]{4,})/gi;

/**
 * Bun's output without the project's secrets. Bun up to 1.4 names a registry's whole address when it fails, with the
 * user and password written into it; tokens and passwords from bunfig.toml and .npmrc are taken out as well.
 */
export function withoutSecrets(root: string, homePath: string = os.homedir()): (text: string) => string {
  const files = [path.join(root, BUN_SETTINGS_FILE), globalSettingsFile(homePath), path.join(root, '.npmrc'), path.join(homePath, '.npmrc')];
  const secrets = files
    .flatMap((file) => [...(textOf(file) ?? '').matchAll(SECRET_SETTING)].map((match) => match[1] ?? ''))
    .filter((each) => !each.startsWith('$'));
  return (text) => secrets.reduce((current, secret) => current.split(secret).join('***'), text.replace(/(\w+:\/\/)[^\s/@]+@/g, '$1***@'));
}

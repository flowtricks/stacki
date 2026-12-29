// What a project's own pnpm settings mean for a change made from Stacki. Every answer comes from trying pnpm 9 to 12
// on real projects (test/electron/project/packages/pnpmProject.test.ts runs one of them), and is read from the
// project's files as data: pnpm-workspace.yaml, .npmrc and package.json.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import { ancestorsOf } from '../packageManager';

export const PNPM_WORKSPACE_FILE = 'pnpm-workspace.yaml';

export interface PnpmProject {
  /** The project's folder has a pnpm-workspace.yaml: its settings, and maybe other packages of a workspace. */
  readonly workspaceFile: boolean;
  /** `catalogMode` strict or prefer: pnpm would move the package's version out of package.json into its catalog. */
  readonly catalogMode: boolean;
  /** pnpm-workspace.yaml lists which packages may run install scripts. */
  readonly workspaceBuildList: boolean;
  /** package.json itself lists which packages may run install scripts (pnpm 10 refuses to be told otherwise). */
  readonly ownBuildList: boolean;
}

export const PLAIN_PNPM_PROJECT: PnpmProject = { workspaceFile: false, catalogMode: false, workspaceBuildList: false, ownBuildList: false };

function textOf(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined; // Not there, or not readable: pnpm says so itself when it runs.
  }
}

function recordOf(text: string | undefined, parse: (source: string) => unknown): Readonly<Record<string, unknown>> {
  if (text === undefined) {
    return {};
  }
  try {
    return toRecord(parse(text)) ?? {};
  } catch {
    return {}; // A broken settings file: pnpm refuses it when it runs, and says why in the output.
  }
}

const BUILD_LISTS = ['onlyBuiltDependencies', 'onlyBuiltDependenciesFile', 'neverBuiltDependencies', 'ignoredBuiltDependencies', 'allowBuilds'] as const;

export function readPnpmProject(root: string): PnpmProject {
  assert(path.isAbsolute(root), 'readPnpmProject: an absolute project folder');
  const workspaceText = textOf(path.join(root, PNPM_WORKSPACE_FILE));
  const workspace = recordOf(workspaceText, (source): unknown => parseYaml(source));
  const mode = workspace['catalogMode'];
  const settings = textOf(path.join(root, '.npmrc')) ?? '';
  const manifest = recordOf(textOf(path.join(root, 'package.json')), (source): unknown => JSON.parse(source));
  const own = toRecord(manifest['pnpm']) ?? {};
  return {
    workspaceFile: workspaceText !== undefined,
    catalogMode: mode === 'strict' || mode === 'prefer' || /^\s*catalog-mode\s*=\s*(?:strict|prefer)\b/m.test(settings),
    workspaceBuildList: BUILD_LISTS.some((key) => workspace[key] !== undefined),
    ownBuildList: BUILD_LISTS.some((key) => own[key] !== undefined),
  };
}

/**
 * Whether pnpm would take the project for a part of a workspace whose file is above it. pnpm looks for
 * pnpm-workspace.yaml in every folder up to the top of the disk, past the repository and the home folder where
 * Stacki stops looking (installFolders), and then writes that folder's lockfile: a change to files outside the project.
 */
export function pnpmWorkspaceAbove(root: string): boolean {
  const [own, ...above] = ancestorsOf(root);
  assert(own !== undefined, 'pnpmWorkspaceAbove: the project itself');
  if (fs.existsSync(path.join(own, PNPM_WORKSPACE_FILE))) {
    return false;
  }
  return above.some((folder) => fs.existsSync(path.join(folder, PNPM_WORKSPACE_FILE)));
}

/** How pnpm writes an updated package's version in package.json. */
export type PnpmUpdateStyle = '^' | '~' | 'exact';

/**
 * How an update of an entry written as `wanted` is asked of pnpm, and how the version is written afterwards.
 * `keeps`: `pnpm update <name>@<version>` installs exactly that version and keeps the entry's own style, on every
 * pnpm tried. Any other entry (`>=1`, `latest`, `1.x`, a prerelease) is not: pnpm 12 leaves `>=1.0.0` as it is and
 * installs the newest version instead of the reviewed one. Those go through `pnpm add` and become exact.
 */
export function pnpmUpdateStyle(wanted: string, version: string): { readonly keeps: boolean; readonly style: PnpmUpdateStyle } {
  if (version.includes('-') || wanted.includes('-')) {
    return { keeps: false, style: 'exact' };
  }
  if (/^\d+\.\d+\.\d+$/.test(wanted)) {
    return { keeps: true, style: 'exact' };
  }
  // `7` and `*` allow any newer minor, as `^` does; `7.1` and `7.x` become `~`, pnpm's own reading of them.
  if (/^\^\d+(?:\.\d+){0,2}$/.test(wanted) || /^(?:\d+|\*)$/.test(wanted)) {
    return { keeps: true, style: '^' };
  }
  if (/^~\d+(?:\.\d+){0,2}$/.test(wanted) || /^\d+\.(?:\d+|x|\*)$/.test(wanted)) {
    return { keeps: true, style: '~' };
  }
  return { keeps: false, style: 'exact' };
}

/** pnpm found node_modules made by another pnpm, with another store or layout, and asks for an install first. */
export function needsFreshModules(message: string): boolean {
  return /ERR_PNPM_(?:UNEXPECTED_STORE|UNEXPECTED_VIRTUAL_STORE|(?:PUBLIC_)?HOIST_PATTERN_DIFF|NODE_LINKER_DIFF|INCLUDED_DEPS_CONFLICT|MODULES_BREAKING_CHANGE|VIRTUAL_STORE_DIR_MAX_LENGTH_DIFF)/.test(
    message,
  );
}

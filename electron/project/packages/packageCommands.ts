// The package manager commands Stacki runs, made here and nowhere else: a fixed program and an argument list, never
// a shell string, from checked names only (packageNames.ts). Install scripts are blocked unless the person allowed
// them for this one run (plan, decision 15): `--ignore-scripts` for npm, pnpm, Yarn classic and Bun, and Yarn's
// own setting for the newer Yarn, which has no such flag. Every option that matters is written out rather than left
// to the manager's defaults: where the package is listed, how its version is written, no audit, no funding notes.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import type { PackageManager } from '../../../shared/properties/packageManager';
import { exactVersion, packageName } from '../../../shared/properties/packages/packageNames';
import type { PackageSection, ScriptsChoice } from '../../../shared/properties/packages/packagesContract';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { PNPM_TOLERATE_IGNORED_BUILDS } from '../packageManager';

/** `name` or `name@1.2.3`, checked. */
export type InstallTarget = string;

export function installTarget(name: string, version: string | undefined): InstallTarget {
  const checked = packageName(name);
  return version === undefined ? checked : `${checked}@${exactVersion(version)}`;
}

export type ManagerAction =
  | {
      readonly kind: 'add';
      readonly targets: readonly InstallTarget[];
      readonly section: PackageSection;
      /** package.json keeps the exact version (it was written exact before), else a `^` range. */
      readonly exact: boolean;
    }
  | { readonly kind: 'remove'; readonly names: readonly string[] }
  /** Puts node_modules back in line with package.json and the lockfile (after a restore). */
  | { readonly kind: 'install' };

export interface ManagerCommand {
  readonly program: string;
  readonly args: readonly string[];
  /** Variables for this run only. */
  readonly env: Readonly<Record<string, string>>;
}

/** Newer Yarn (2 and later) is told apart by its settings file or package.json's field; it has no `--ignore-scripts`. */
export function isModernYarn(installFolders: readonly string[], packageManagerField: string | undefined): boolean {
  if (packageManagerField !== undefined && /^yarn@(\d+)/.test(packageManagerField)) {
    return Number.parseInt(/^yarn@(\d+)/.exec(packageManagerField)?.[1] ?? '1', 10) >= 2;
  }
  return installFolders.some((folder) => fs.existsSync(path.join(folder, '.yarnrc.yml')));
}

function checkedTargets(action: ManagerAction): readonly string[] {
  switch (action.kind) {
    case 'add':
      return action.targets;
    case 'remove':
      return action.names.map((name) => packageName(name));
    case 'install':
      return [];
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

/**
 * Every argument a manager command may carry. On Windows the runner starts a manager through cmd.exe, which finds
 * `npm.cmd`, `pnpm.cmd` or `bun.exe` by PATH and PATHEXT (commandNeedsShell) and reads `^ & | < > % ! " ( )` and
 * spaces as its own syntax; an argument from this alphabet reaches the manager exactly as written on every platform.
 */
export const COMMAND_ARGUMENT = /^[A-Za-z0-9@._~/:=+-]+$/;

export function managerCommand(
  manager: PackageManager,
  action: ManagerAction,
  options: { readonly scripts: ScriptsChoice; readonly modernYarn: boolean },
): ManagerCommand {
  const targets = checkedTargets(action);
  assert(targets.length <= Math.max(PACKAGES_LIMITS.changeNamesMax, PACKAGES_LIMITS.updateCommandNamesMax), 'One command names a bounded number of packages');
  assert(
    targets.every((target) => !target.startsWith('-')),
    'A target can never be read as an option',
  );
  const command = managerCommandUnchecked(manager, action, targets, options);
  for (const argument of command.args) {
    assert(COMMAND_ARGUMENT.test(argument), `A manager argument holds nothing cmd.exe reads as syntax: ${JSON.stringify(argument)}`);
  }
  return command;
}

function managerCommandUnchecked(
  manager: PackageManager,
  action: ManagerAction,
  targets: readonly string[],
  options: { readonly scripts: ScriptsChoice; readonly modernYarn: boolean },
): ManagerCommand {
  const blocked = options.scripts === 'blocked';
  const ignore = blocked ? ['--ignore-scripts'] : [];
  switch (manager) {
    case 'npm': {
      const quiet = ['--no-audit', '--no-fund'];
      if (action.kind === 'add') {
        const section = action.section === 'devDependencies' ? '--save-dev' : '--save-prod';
        // The `^` prefix goes in npm's own variable, never on the command line: on Windows the line passes through
        // cmd.exe (commandNeedsShell), which reads `^` as its escape character and drops it, so npm was told
        // `--save-prefix=` and wrote an exact version where the review promised a range.
        if (action.exact) {
          return { program: 'npm', args: ['install', ...targets, section, '--save-exact', ...quiet, ...ignore], env: {} };
        }
        return { program: 'npm', args: ['install', ...targets, section, ...quiet, ...ignore], env: { npm_config_save_prefix: '^' } };
      }
      if (action.kind === 'remove') {
        return { program: 'npm', args: ['uninstall', ...targets, ...quiet, ...ignore], env: {} };
      }
      return { program: 'npm', args: ['install', '--prefer-offline', ...quiet, ...ignore], env: {} };
    }
    case 'pnpm': {
      if (action.kind === 'add') {
        const section = action.section === 'devDependencies' ? '--save-dev' : '--save-prod';
        return {
          program: 'pnpm',
          args: ['add', ...targets, section, ...(action.exact ? ['--save-exact'] : []), PNPM_TOLERATE_IGNORED_BUILDS, ...ignore],
          env: {},
        };
      }
      if (action.kind === 'remove') {
        return { program: 'pnpm', args: ['remove', ...targets, PNPM_TOLERATE_IGNORED_BUILDS, ...ignore], env: {} };
      }
      return { program: 'pnpm', args: ['install', '--prefer-offline', PNPM_TOLERATE_IGNORED_BUILDS, ...ignore], env: {} };
    }
    case 'yarn': {
      // Newer Yarn reads its scripts switch from the environment; classic Yarn takes the flag.
      const env: Record<string, string> = options.modernYarn ? { YARN_ENABLE_SCRIPTS: blocked ? 'false' : 'true' } : {};
      const flags = options.modernYarn ? [] : ignore;
      if (action.kind === 'add') {
        return {
          program: 'yarn',
          args: ['add', ...targets, ...(action.section === 'devDependencies' ? ['--dev'] : []), ...(action.exact ? ['--exact'] : []), ...flags],
          env,
        };
      }
      if (action.kind === 'remove') {
        return { program: 'yarn', args: ['remove', ...targets, ...flags], env };
      }
      return { program: 'yarn', args: ['install', ...flags], env };
    }
    case 'bun': {
      if (action.kind === 'add') {
        return {
          program: 'bun',
          args: ['add', ...targets, ...(action.section === 'devDependencies' ? ['--dev'] : []), ...(action.exact ? ['--exact'] : []), ...ignore],
          env: {},
        };
      }
      if (action.kind === 'remove') {
        return { program: 'bun', args: ['remove', ...targets, ...ignore], env: {} };
      }
      return { program: 'bun', args: ['install', ...ignore], env: {} };
    }
    default: {
      const exhaustive: never = manager;
      return exhaustive;
    }
  }
}

/** The command as the review shows it, character for character what runs. */
export function commandText(command: ManagerCommand): string {
  const variables = Object.entries(command.env).map(([name, value]) => `${name}=${value} `);
  return `${variables.join('')}${command.program} ${command.args.join(' ')}`;
}

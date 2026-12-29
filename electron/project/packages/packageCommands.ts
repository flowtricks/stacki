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
import { PLAIN_PNPM_PROJECT, type PnpmProject } from './pnpmProject';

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
  /**
   * pnpm and Bun: `update <name>@<version>`, which keeps each entry's own section and version style. Their `add` of an
   * exact version drops the `^`, so it is used only where no style is to be kept (pnpmProject.ts, bunProject.ts).
   */
  | { readonly kind: 'update'; readonly targets: readonly InstallTarget[] }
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
    case 'update':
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

export interface CommandOptions {
  readonly scripts: ScriptsChoice;
  readonly modernYarn: boolean;
  /** The project's own pnpm settings; a plain project when left out. */
  readonly pnpm?: PnpmProject;
}

export function managerCommand(manager: PackageManager, action: ManagerAction, options: CommandOptions): ManagerCommand {
  assert(action.kind !== 'update' || manager === 'pnpm' || manager === 'bun', 'Only pnpm and Bun update with a command of their own');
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

function managerCommandUnchecked(manager: PackageManager, action: ManagerAction, targets: readonly string[], options: CommandOptions): ManagerCommand {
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
    case 'pnpm':
      return pnpmCommand(action, targets, { blocked, project: options.pnpm ?? PLAIN_PNPM_PROJECT });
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
    case 'bun':
      return { program: 'bun', args: bunArguments(action, targets, options.scripts), env: {} };
    default: {
      const exhaustive: never = manager;
      return exhaustive;
    }
  }
}

/**
 * pnpm's commands, each option tried on pnpm 9 to 12:
 * - `--config.<setting>` sets a setting for one run and is taken by every command; a flag is refused by the commands
 *   that do not list it (`pnpm remove --ignore-scripts` stops with "Unknown option").
 * - The range style is pnpm's to write: an update keeps the entry's, an added version is exact (manifestPreview.ts).
 * - Allowed scripts: since pnpm 10 leaving `--ignore-scripts` out is not enough, because pnpm blocks every package
 *   its project has not listed. The switch for one run lifts that without writing a list into the project's files.
 *   Emptying the workspace file's own list goes with it, only where there is one: pnpm 10 refuses
 *   the two together, and pnpm 9 reads an empty list as "no scripts". A list in package.json
 *   cannot be emptied that way, so there the project's own list decides which scripts run.
 */
function pnpmCommand(action: ManagerAction, targets: readonly string[], options: { readonly blocked: boolean; readonly project: PnpmProject }): ManagerCommand {
  const { blocked, project } = options;
  const allow = project.ownBuildList
    ? []
    : ['--config.dangerously-allow-all-builds=true', ...(project.workspaceBuildList ? ['--config.only-built-dependencies='] : [])];
  const scripts = blocked ? ['--ignore-scripts'] : allow;
  const settings = [PNPM_TOLERATE_IGNORED_BUILDS, ...(project.catalogMode ? ['--config.catalog-mode=manual'] : [])];
  switch (action.kind) {
    case 'add': {
      const section = action.section === 'devDependencies' ? '--save-dev' : '--save-prod';
      // The add is refused by pnpm 9 in a folder with a workspace file unless told the root is meant.
      const root = project.workspaceFile ? ['--config.ignore-workspace-root-check=true'] : [];
      return { program: 'pnpm', args: ['add', ...targets, section, ...(action.exact ? ['--save-exact'] : []), ...settings, ...root, ...scripts], env: {} };
    }
    case 'update':
      return { program: 'pnpm', args: ['update', ...targets, ...settings, ...scripts], env: {} };
    case 'remove':
      return { program: 'pnpm', args: ['remove', ...targets, ...settings, ...(blocked ? ['--config.ignore-scripts=true'] : allow)], env: {} };
    case 'install':
      // Used to put things back. Since pnpm 11 an install with unchanged files answers "Already up to date" without
      // looking at node_modules, which a stopped change left half done; and with CI set an install refuses a lockfile
      // that was already behind package.json, though the kept one is written back afterwards.
      return {
        program: 'pnpm',
        args: ['install', '--prefer-offline', '--no-frozen-lockfile', '--config.optimistic-repeat-install=false', ...settings, ...scripts],
        env: {},
      };
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

/**
 * Only checks that pnpm-lock.yaml and package.json agree: it writes neither and installs nothing. pnpm 9 and 10 can
 * update a package past the project's `overrides` and leave a lockfile that a clean install, such as the one before
 * a deploy, then refuses.
 */
export const PNPM_AGREEMENT_CHECK: ManagerCommand = {
  program: 'pnpm',
  args: ['install', '--frozen-lockfile', '--lockfile-only', '--ignore-scripts', '--config.optimistic-repeat-install=false'],
  env: {},
};

/**
 * Bun's commands, each option tried on Bun 1.3 to 1.5. Without `--ignore-scripts` Bun runs only the install scripts
 * of the packages it trusts: the project's `trustedDependencies`, or a list of its own. `--trust` runs those of the
 * named packages; it also writes them into package.json, which the installer takes out again (bunInstall.ts), because
 * the switch is for this one install.
 */
function bunArguments(action: ManagerAction, targets: readonly string[], choice: ScriptsChoice): readonly string[] {
  const scripts = choice === 'blocked' ? ['--ignore-scripts'] : ['--trust'];
  const block = choice === 'blocked' ? scripts : []; // Bun takes `--trust` only where packages are named to install.
  switch (action.kind) {
    case 'add':
      return ['add', ...targets, ...(action.section === 'devDependencies' ? ['--dev'] : []), ...(action.exact ? ['--exact'] : []), ...scripts];
    case 'update':
      return ['update', ...targets, ...scripts];
    case 'remove':
      return ['remove', ...targets, ...block];
    case 'install':
      return ['install', ...block];
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

/** Only checks that Bun can read its lockfile and that it agrees with package.json: it writes and installs nothing. */
export const BUN_AGREEMENT_CHECK: ManagerCommand = {
  program: 'bun',
  args: ['install', '--frozen-lockfile', '--lockfile-only', '--ignore-scripts'],
  env: {},
};

/** The command as the review shows it, character for character what runs. */
export function commandText(command: ManagerCommand): string {
  const variables = Object.entries(command.env).map(([name, value]) => `${name}=${value} `);
  return `${variables.join('')}${command.program} ${command.args.join(' ')}`;
}

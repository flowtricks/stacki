// Adding a package to the project for the sitemap setup and for the server adapter a page built on each visit
// needs (shared/properties/pageRendering.ts), through the one safe installer the Packages screen uses
// too (packages/packageInstaller.ts): a fixed program and argument list made from a fixed name, install scripts
// blocked, and on failure package.json, the lockfiles and node_modules put back as they were. Before it shared
// that path, this installer restored only package.json and the lockfiles, and let install scripts run.
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import { ADAPTER_PACKAGE_NAMES } from '../../../shared/properties/pageRendering';
import { packageNameOf } from '../../../shared/properties/packages/packageNames';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { packageManagerOf } from '../packageManager';
import { installTarget, type ManagerAction } from '../packages/packageCommands';
import { runInstall, type CommandRunner } from '../packages/packageInstaller';

export const SEO_INSTALL_LIMITS = {
  runMsMax: 5 * 60_000,
} as const satisfies Record<string, number>;

const PACKAGES: ReadonlySet<string> = new Set(['@astrojs/sitemap', ...ADAPTER_PACKAGE_NAMES]);

/** `version`: the exact release a setup chose (packages/testedInstall.ts); undefined takes the newest. package.json keeps a `^` range either way. */
export interface SetupPackage {
  readonly name: string;
  readonly version: string | undefined;
}

export async function installPackage(root: string, { name, version }: SetupPackage, run: CommandRunner): Promise<Result<void, string>> {
  assert(PACKAGES.has(name), 'Only the packages the editors set up are installed');
  return runManager(root, { kind: 'add', targets: [installTarget(name, version)], section: 'dependencies', exact: false }, name, run);
}

/**
 * Removes a package the Site settings screen took out of astro.config (an adapter, an add-on), when the person asked
 * for that too (it is kept by default). The caller checks it is one of the project's dependencies; the name is
 * checked again here. The same safe runner: on failure every package file is put back.
 */
export async function removePackage(root: string, name: string, run: CommandRunner): Promise<Result<void, string>> {
  assert(packageNameOf(name) === name, 'Only a checked package name is removed');
  return runManager(root, { kind: 'remove', names: [name] }, name, run);
}

async function runManager(root: string, action: ManagerAction, name: string, run: CommandRunner): Promise<Result<void, string>> {
  assert(SEO_INSTALL_LIMITS.runMsMax <= PACKAGES_LIMITS.installMsMax, 'The sitemap install stays within the installer bound');
  const manager = packageManagerOf(root).manager;
  const outcome = await runInstall({ root, manager, run, onLog: () => undefined }, action, {
    scripts: 'blocked',
    signal: AbortSignal.timeout(SEO_INSTALL_LIMITS.runMsMax),
    timeoutMs: SEO_INSTALL_LIMITS.runMsMax,
  });
  switch (outcome.kind) {
    case 'done':
      return ok(undefined);
    case 'refused':
      return err(`The project's package files could not be read (${outcome.reason}).`);
    case 'failed':
      return err(outcome.restore.kind === 'restored' ? `Changing ${name} failed (${outcome.reason}).` : `Changing ${name} failed and some files differ.`);
    default: {
      const exhaustive: never = outcome;
      return exhaustive;
    }
  }
}

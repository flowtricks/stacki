// Adding a package to the project for the sitemap setup and for the server adapter a page built on each visit
// needs (shared/properties/pageRendering.ts), through the one safe installer the Packages screen uses
// too (packages/packageInstaller.ts): a fixed program and argument list made from a fixed name, install scripts
// blocked, and on failure package.json, the lockfiles and node_modules put back as they were. Before it shared
// that path, this installer restored only package.json and the lockfiles, and let install scripts run.
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import { ADAPTER_PACKAGE_NAMES } from '../../../shared/properties/pageRendering';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { packageManagerOf } from '../packageManager';
import { installTarget } from '../packages/packageCommands';
import { runInstall, type CommandRunner } from '../packages/packageInstaller';

export const SEO_INSTALL_LIMITS = {
  runMsMax: 5 * 60_000,
} as const satisfies Record<string, number>;

const PACKAGES: ReadonlySet<string> = new Set(['@astrojs/sitemap', ...ADAPTER_PACKAGE_NAMES]);

export async function installPackage(root: string, name: string, run: CommandRunner): Promise<Result<void, string>> {
  assert(PACKAGES.has(name), 'Only the packages the editors set up are installed');
  assert(SEO_INSTALL_LIMITS.runMsMax <= PACKAGES_LIMITS.installMsMax, 'The sitemap install stays within the installer bound');
  const manager = packageManagerOf(root).manager;
  const outcome = await runInstall(
    { root, manager, run, onLog: () => undefined },
    { kind: 'add', targets: [installTarget(name, undefined)], section: 'dependencies', exact: false },
    { scripts: 'blocked', signal: AbortSignal.timeout(SEO_INSTALL_LIMITS.runMsMax), timeoutMs: SEO_INSTALL_LIMITS.runMsMax },
  );
  switch (outcome.kind) {
    case 'done':
      return ok(undefined);
    case 'refused':
      return err(`The project's package files could not be read (${outcome.reason}).`);
    case 'failed':
      return err(outcome.restore.kind === 'restored' ? `Installing ${name} failed (${outcome.reason}).` : `Installing ${name} failed and some files differ.`);
    default: {
      const exhaustive: never = outcome;
      return exhaustive;
    }
  }
}

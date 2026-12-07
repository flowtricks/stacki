// Installing a tool and the plugins its recommended audits need (docs/lint-audits.md, "Installing"): never silent.
// The plan names each package at its exact pinned version (lintRecommended.ts) as a dev dependency, and the command the
// project's own package manager would run; the install runs only on an explicit apply, through the app's one safe
// installer (packageInstaller.ts: install scripts blocked, package.json and lockfiles put back on failure).
import * as os from 'node:os';
import type { LintInstallPlan, LintPackage, LintTool } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import { packagesFor, type RecommendedAudit } from '../../../shared/properties/lintAudits/lintRecommended';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { packageManagerOf } from '../packageManager';
import { installTarget, type ManagerAction } from '../packages/packageCommands';
import { commandFor, runInstall, type CommandRunner, type InstallOutcome } from '../packages/packageInstaller';
import { installedVersion } from './lintDetect';

/**
 * The packages these entries (and the tool itself) need that the project has not installed, and the command. The tool
 * is `toolPackage` when it runs through another package (Oxlint in a Vite+ project: vite-plus).
 */
export function lintInstallPlan(
  root: string,
  tool: LintTool,
  entries: readonly RecommendedAudit[],
  options: { readonly homePath?: string; readonly toolPackage?: string } = {},
): LintInstallPlan {
  const homePath = options.homePath ?? os.homedir();
  const manager = packageManagerOf(root, homePath).manager;
  const packages: readonly LintPackage[] = packagesFor(tool, entries, options.toolPackage).filter(
    (entry) => installedVersion(root, entry.name, homePath) === undefined,
  );
  if (packages.length === 0) {
    return { manager, section: 'devDependencies', packages, command: '' };
  }
  const command = commandFor({ root, manager, run: rejectRun, onLog: () => undefined, homePath }, addAction(packages), 'blocked');
  return { manager, section: 'devDependencies', packages, command: [command.program, ...command.args].join(' ') };
}

function addAction(packages: readonly LintPackage[]): ManagerAction {
  return { kind: 'add', targets: packages.map((entry) => installTarget(entry.name, entry.version)), section: 'devDependencies', exact: true };
}

// The plan only names the command; nothing runs while planning.
const rejectRun: CommandRunner = () => Promise.reject(new Error('Planning runs nothing'));

/** Runs the plan's install: scripts blocked, everything put back on failure, stopped after the installer's bound. */
export function runLintInstall(
  root: string,
  plan: LintInstallPlan,
  run: CommandRunner,
  options: { readonly signal: AbortSignal; readonly homePath?: string },
): Promise<InstallOutcome> {
  return runInstall({ root, manager: plan.manager, run, onLog: () => undefined, homePath: options.homePath ?? os.homedir() }, addAction(plan.packages), {
    scripts: 'blocked',
    signal: options.signal,
    timeoutMs: PACKAGES_LIMITS.installMsMax,
  });
}

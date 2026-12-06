// Installs a project's dependencies when it opens without them (shared/ipc/dependencyInstall.ts): one install per
// project at a time, with the project's own package manager and the same flags a new site is installed with
// (installArguments). Every caller that needs the packages joins the install already running instead of starting a
// second one: the preview's start (handlers/devServers.ts) waits on it, and two package managers in one node_modules
// would fight.
//
// Module state, like installActivity.ts: main has one app window, and the dev server, the IPC handlers and the
// watchers all reach here. Main names the listeners once, at startup (setDependencyInstallHost).
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import {
  DEPENDENCY_INSTALL_LIMITS,
  failureDetail,
  type DependencyFailure,
  type DependencyInstallState,
  type DependencyStateNotice,
} from '../../../shared/ipc/dependencyInstall';
import type { PackageManager } from '../../../shared/properties/packageManager';
import { installArguments, detectPackageManager } from '../packageManager';
import { checkDependencies, type DependencyCheck } from './dependencyCheck';

export const DEPENDENCY_INSTALLS_LIMITS = {
  /** Projects remembered; an app window opens one at a time, and a few recent ones are plenty. */
  projectsMax: 16,
} as const satisfies Record<string, number>;

/**
 * Runs the package manager, streaming its output; rejects with the reason when it fails. Main's runs it through
 * trackInstall (preview/installActivity.ts), so the preview is never restarted halfway through an install.
 */
export type InstallRun = (
  manager: PackageManager,
  argumentsList: readonly string[],
  directory: string,
  onLog: (text: string) => void,
  options: { readonly timeoutMs: number },
) => Promise<unknown>;

export interface DependencyInstallHost {
  readonly notify: (notice: DependencyStateNotice) => void;
  readonly run: InstallRun;
  /** The packages under the project changed: whatever read them before reads them again. */
  readonly changed: (projectPath: string) => void;
  readonly detect?: (projectPath: string) => PackageManager;
  readonly check?: (projectPath: string, manager: PackageManager) => DependencyCheck;
}

interface Entry {
  state: DependencyInstallState;
  log: string;
  running: Promise<void> | undefined;
}

export class DependencyInstalls {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly host: DependencyInstallHost) {}

  /** The state now, starting the install when one is needed and none is running. Answers at once. */
  ensure(projectPath: string): DependencyInstallState {
    assert(path.isAbsolute(projectPath), 'DependencyInstalls.ensure: the project folder is absolute');
    const entry = this.entries.get(projectPath);
    if (entry?.running !== undefined) {
      return entry.state;
    }
    const manager = (this.host.detect ?? detectPackageManager)(projectPath);
    const check = (this.host.check ?? checkDependencies)(projectPath, manager);
    switch (check.kind) {
      case 'ready':
      case 'no-manifest':
        return this.settle(projectPath, { kind: 'ready' }).state;
      case 'needs-install':
        return this.start(projectPath, manager, check.need).state;
      default: {
        const exhaustive: never = check;
        return exhaustive;
      }
    }
  }

  /** Starts the install again whatever the check says: Try again after a failure. */
  retry(projectPath: string): DependencyInstallState {
    assert(path.isAbsolute(projectPath), 'DependencyInstalls.retry: the project folder is absolute');
    const entry = this.entries.get(projectPath);
    if (entry?.running !== undefined) {
      return entry.state;
    }
    const manager = (this.host.detect ?? detectPackageManager)(projectPath);
    return this.start(projectPath, manager, 'missing').state;
  }

  /** The state last known, without checking or starting anything; undefined for a project not seen yet. */
  state(projectPath: string): DependencyInstallState | undefined {
    return this.entries.get(projectPath)?.state;
  }

  output(projectPath: string): { readonly log: string; readonly running: boolean } {
    const entry = this.entries.get(projectPath);
    return { log: entry?.log ?? '', running: entry?.running !== undefined };
  }

  /** Resolves once no install runs for the project, however the running one ended. */
  async settled(projectPath: string): Promise<void> {
    await this.entries.get(projectPath)?.running;
  }

  /** Installs when needed, joining a running install; throws with the reason when the install fails. */
  async install(projectPath: string): Promise<void> {
    const state = this.ensure(projectPath);
    if (state.kind === 'ready') {
      // The check found nothing missing, but the caller found something it needs: install all the same.
      this.retry(projectPath);
    }
    await this.settled(projectPath);
    const after = this.entries.get(projectPath)?.state;
    assert(after !== undefined, 'DependencyInstalls.install: a finished install leaves its state');
    if (after.kind === 'failed') {
      throw new Error(after.detail || `${after.manager} install failed.`);
    }
  }

  private start(projectPath: string, manager: PackageManager, need: 'missing' | 'outdated'): Entry {
    const entry: Entry = { state: { kind: 'installing', manager, need }, log: '', running: undefined };
    this.remember(projectPath, entry);
    this.host.notify({ projectPath, state: entry.state });
    const append = (text: string): void => {
      entry.log = (entry.log + text).slice(-DEPENDENCY_INSTALL_LIMITS.logCharsMax);
    };
    append(`> ${manager} ${installArguments(manager).join(' ')}\n\n`);
    entry.running = this.host.run(manager, installArguments(manager), projectPath, append, { timeoutMs: DEPENDENCY_INSTALL_LIMITS.installMsMax }).then(
      () => {
        entry.running = undefined;
        entry.state = { kind: 'installed', manager };
        this.host.changed(projectPath);
        this.host.notify({ projectPath, state: entry.state });
      },
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        append(`\n${message}\n`);
        entry.running = undefined;
        entry.state = { kind: 'failed', manager, failure: classifyFailure(`${message}\n${entry.log}`), detail: failureDetail(message) };
        this.host.notify({ projectPath, state: entry.state });
      },
    );
    return entry;
  }

  private settle(projectPath: string, state: DependencyInstallState): Entry {
    const entry: Entry = { state, log: this.entries.get(projectPath)?.log ?? '', running: undefined };
    this.remember(projectPath, entry);
    return entry;
  }

  private remember(projectPath: string, entry: Entry): void {
    this.entries.delete(projectPath);
    this.entries.set(projectPath, entry);
    for (const [oldest, old] of this.entries) {
      if (this.entries.size <= DEPENDENCY_INSTALLS_LIMITS.projectsMax) {
        break;
      }
      // A running install is never forgotten: its end still has to be told.
      if (old.running === undefined) {
        this.entries.delete(oldest);
      }
    }
  }
}

// What a package manager prints when the network is not there, across npm, pnpm, Yarn and Bun.
const OFFLINE_PATTERN = /\b(ENOTFOUND|EAI_AGAIN|ENETUNREACH|ECONNREFUSED|ECONNRESET|ETIMEDOUT|network request|getaddrinfo|ConnectionRefused|offline)\b/i;
const MANAGER_MISSING_PATTERN = /could not be found\. Install|command not found|is not recognized as an internal or external command/i;

/** Why an install failed, from what the package manager and the run said. */
export function classifyFailure(output: string): DependencyFailure {
  if (MANAGER_MISSING_PATTERN.test(output)) {
    return 'manager-missing';
  }
  if (OFFLINE_PATTERN.test(output)) {
    return 'offline';
  }
  return 'failed';
}

let installs: DependencyInstalls | undefined;

/** Main's one service, made once the window can be told (main.ts). */
export function setDependencyInstallHost(host: DependencyInstallHost): DependencyInstalls {
  installs = new DependencyInstalls(host);
  return installs;
}

/** The service; undefined only before main made it (a test of another module, a Studio host). */
export function dependencyInstalls(): DependencyInstalls | undefined {
  return installs;
}

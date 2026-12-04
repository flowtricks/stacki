// The one safe way Stacki changes a project's packages: the Packages screen, and the sitemap and robots.txt setup
// (plan 4.2 found the sitemap installer restored package.json and the lockfiles but neither the installed files nor
// turned install scripts off). A run:
//
// 1. copies package.json and every lockfile of the project and its workspace root (installFolders: never above the
//    workspace, the repository or the home folder), bounded in size;
// 2. runs the package manager's command (packageCommands.ts), scripts blocked unless allowed for this run, bounded
//    in time and cancellable;
// 3. on failure, a cancel or a timeout, writes the copies back and runs the manager's install with scripts blocked,
//    so node_modules matches the old files again. If that does not finish, the files that differ are named and the
//    caller shows the person what to run. A restore cannot undo what an install script already did (plan 4.2).
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { assert } from '../../../shared/core/assert';
import type { PackageManager } from '../../../shared/properties/packageManager';
import type { FailureReason, ScriptsChoice } from '../../../shared/properties/packages/packagesContract';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { installFolders } from '../../lib/installFolders';
import { LOCKFILE_NAMES } from './lockfiles';
import { isModernYarn, managerCommand, type ManagerAction, type ManagerCommand } from './packageCommands';

/** Runs a program to the end: its output to `onLog`, stopped by `signal` or after `timeoutMs`; rejects on failure. */
export type CommandRunner = (
  program: string,
  args: readonly string[],
  cwd: string,
  onLog: (text: string) => void,
  options: { readonly signal: AbortSignal; readonly timeoutMs: number; readonly env: Readonly<Record<string, string>> },
) => Promise<string>;

/** The message a runner rejects with when its signal stopped it (starter.ts RUN_CANCELLED). */
export const CANCELLED_MESSAGE = 'The command was cancelled.';

export const INSTALLER_LIMITS = {
  /** package.json and lockfiles kept for a restore, all together. */
  snapshotBytesMax: 96 * 1024 * 1024,
  /** Files kept: package.json and six lockfile names, in the project and its workspace root. */
  snapshotFilesMax: 32,
  /**
   * Commands one install runs: "Update all" needs one per package.json section and version style (four), each split
   * into commands of updateCommandNamesMax names.
   */
  commandsMax: 4 * Math.ceil(PACKAGES_LIMITS.updateNamesMax / PACKAGES_LIMITS.updateCommandNamesMax),
  /** Putting node_modules back after a failure. */
  restoreMsMax: PACKAGES_LIMITS.installMsMax,
} as const satisfies Record<string, number>;

const MANIFEST_NAMES = ['package.json', ...LOCKFILE_NAMES] as const;

interface KeptFile {
  readonly file: string;
  /** Undefined: the file was not there, and a restore removes it. */
  readonly bytes: Buffer | undefined;
}

export interface Snapshot {
  readonly root: string;
  readonly files: readonly KeptFile[];
}

/** package.json and lockfiles of the project and its workspace root. Throws only for a programmer error. */
export function takeSnapshot(root: string, homePath: string = os.homedir()): Snapshot | 'too-large' | 'unreadable' {
  assert(path.isAbsolute(root), 'A snapshot starts from an absolute project folder');
  const files: KeptFile[] = [];
  let total = 0;
  for (const folder of installFolders(root, homePath)) {
    for (const name of MANIFEST_NAMES) {
      const file = path.join(folder, name);
      let bytes: Buffer | undefined;
      try {
        const status = fs.lstatSync(file);
        if (!status.isFile()) {
          return 'unreadable';
        }
        bytes = fs.readFileSync(file);
      } catch (error: unknown) {
        const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
        if (code !== 'ENOENT') {
          return 'unreadable';
        }
        bytes = undefined;
      }
      total += bytes?.length ?? 0;
      if (total > INSTALLER_LIMITS.snapshotBytesMax) {
        return 'too-large';
      }
      files.push({ file, bytes });
    }
  }
  assert(files.length <= INSTALLER_LIMITS.snapshotFilesMax, 'A snapshot keeps a bounded number of files');
  return { root, files };
}

/** Files whose bytes differ from the snapshot, project-relative (`../../pnpm-lock.yaml` for a workspace root's). */
export function changedSince(snapshot: Snapshot): readonly string[] {
  const changed: string[] = [];
  for (const kept of snapshot.files) {
    let now: Buffer | undefined;
    try {
      now = fs.readFileSync(kept.file);
    } catch {
      now = undefined;
    }
    const same = now === undefined || kept.bytes === undefined ? now === kept.bytes : now.equals(kept.bytes);
    if (!same) {
      changed.push(path.relative(snapshot.root, kept.file).split(path.sep).join('/'));
    }
  }
  return changed;
}

function writeAtomically(file: string, bytes: Buffer): void {
  const temporary = `${file}.stacki-${randomUUID()}.tmp`;
  try {
    const mode = fs.existsSync(file) ? fs.statSync(file).mode : undefined;
    fs.writeFileSync(temporary, bytes, { flag: 'wx', ...(mode === undefined ? {} : { mode }) });
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

/** Writes every kept file back (and removes one that was not there); returns the files that could not be. */
export function restoreFiles(snapshot: Snapshot): readonly string[] {
  const failed: string[] = [];
  for (const kept of snapshot.files) {
    try {
      if (kept.bytes === undefined) {
        fs.rmSync(kept.file, { force: true });
      } else if (!fs.existsSync(kept.file) || !fs.readFileSync(kept.file).equals(kept.bytes)) {
        writeAtomically(kept.file, kept.bytes);
      }
    } catch {
      failed.push(path.relative(snapshot.root, kept.file).split(path.sep).join('/'));
    }
  }
  return failed;
}

export interface InstallerContext {
  readonly root: string;
  readonly manager: PackageManager;
  readonly run: CommandRunner;
  readonly onLog: (text: string) => void;
  readonly homePath?: string;
  /** package.json's `packageManager`, which tells the newer Yarn apart. */
  readonly packageManagerField?: string | undefined;
}

export type RestoreOutcome = { readonly kind: 'restored' } | { readonly kind: 'recovery'; readonly files: readonly string[] };

export type InstallOutcome =
  | { readonly kind: 'done'; readonly snapshot: Snapshot }
  | { readonly kind: 'failed'; readonly reason: FailureReason; readonly restore: RestoreOutcome }
  | { readonly kind: 'refused'; readonly reason: 'too-large' | 'unreadable' };

export function commandFor(context: InstallerContext, action: ManagerAction, scripts: ScriptsChoice): ManagerCommand {
  const folders = installFolders(context.root, context.homePath ?? os.homedir());
  return managerCommand(context.manager, action, { scripts, modernYarn: isModernYarn(folders, context.packageManagerField) });
}

function failureOf(error: unknown, signal: AbortSignal): FailureReason {
  const message = error instanceof Error ? error.message : String(error);
  if (signal.aborted || message === CANCELLED_MESSAGE) {
    return 'cancelled';
  }
  return /took over \d+ minutes/.test(message) ? 'timeout' : 'install-failed';
}

/**
 * Puts the snapshot's files back and node_modules in line with them: the manager's install, scripts blocked, with
 * its own time bound (a cancelled run's signal is not reused). What still differs afterwards is named.
 */
export async function restoreProject(context: InstallerContext, snapshot: Snapshot): Promise<RestoreOutcome> {
  context.onLog('\n> Putting the previous packages back\n');
  const unwritten = restoreFiles(snapshot);
  if (unwritten.length > 0) {
    return { kind: 'recovery', files: unwritten };
  }
  const command = commandFor(context, { kind: 'install' }, 'blocked');
  try {
    context.onLog(`> ${command.program} ${command.args.join(' ')}\n`);
    await context.run(command.program, command.args, context.root, context.onLog, {
      signal: AbortSignal.timeout(INSTALLER_LIMITS.restoreMsMax),
      timeoutMs: INSTALLER_LIMITS.restoreMsMax,
      env: command.env,
    });
  } catch {
    return { kind: 'recovery', files: changedSince(snapshot) };
  }
  // The install may rewrite the lockfile it was given (a newer manager's format): the kept bytes win.
  const rewritten = restoreFiles(snapshot);
  const differs = changedSince(snapshot);
  return rewritten.length === 0 && differs.length === 0 ? { kind: 'restored' } : { kind: 'recovery', files: [...rewritten, ...differs] };
}

/** Runs one manager action under a snapshot; on failure everything is put back (see the file's comment). */
export function runInstall(
  context: InstallerContext,
  action: ManagerAction,
  options: { readonly scripts: ScriptsChoice; readonly signal: AbortSignal; readonly timeoutMs: number },
): Promise<InstallOutcome> {
  return runInstalls(context, [action], options);
}

/**
 * Runs several manager actions in order under one snapshot ("Update all": one command per package.json section and
 * version style, since one npm command writes one of each). The time bound covers them all; when any fails, is
 * cancelled or runs out of time, everything is put back to the snapshot taken before the first.
 */
export async function runInstalls(
  context: InstallerContext,
  actions: readonly ManagerAction[],
  options: { readonly scripts: ScriptsChoice; readonly signal: AbortSignal; readonly timeoutMs: number },
): Promise<InstallOutcome> {
  assert(options.timeoutMs > 0, 'An install has a time bound');
  assert(options.timeoutMs <= PACKAGES_LIMITS.installMsMax, 'An install stays within the stated bound');
  assert(actions.length > 0, 'An install runs at least one command');
  assert(actions.length <= INSTALLER_LIMITS.commandsMax, 'An install runs a bounded number of commands');
  const snapshot = takeSnapshot(context.root, context.homePath ?? os.homedir());
  if (snapshot === 'too-large' || snapshot === 'unreadable') {
    return { kind: 'refused', reason: snapshot };
  }
  const deadline = Date.now() + options.timeoutMs;
  try {
    for (const action of actions) {
      const command = commandFor(context, action, options.scripts);
      const timeoutMs = Math.max(1, deadline - Date.now());
      context.onLog(`> ${command.program} ${command.args.join(' ')}\n\n`);
      await context.run(command.program, command.args, context.root, context.onLog, { signal: options.signal, timeoutMs, env: command.env });
    }
    return { kind: 'done', snapshot };
  } catch (error: unknown) {
    const reason = failureOf(error, options.signal);
    return { kind: 'failed', reason, restore: await restoreProject(context, snapshot) };
  }
}

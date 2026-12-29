// The one safe way Stacki changes a project's packages: the Packages screen, and the sitemap and robots.txt setup
// (plan 4.2 found the sitemap installer restored package.json and the lockfiles but neither the installed files nor
// turned install scripts off). A run:
//
// 1. copies package.json, every lockfile and pnpm's settings file of the project and its workspace root
//    (installFolders: never above the workspace, the repository or the home folder), bounded in size;
// 2. runs the package manager's command (packageCommands.ts), scripts blocked unless allowed for this run, bounded
//    in time and cancellable; pnpm and Bun are first asked to start at all, and are held to what was reviewed after
//    (Bun's steps are in bunInstall.ts);
// 3. on failure, a cancel or a timeout, writes the copies back and runs the manager's install with scripts blocked,
//    so node_modules matches the old files again (Bun's strays are taken out: bunModules.ts). If that does not finish, the files that differ are named and the
//    caller shows the person what to run. A restore cannot undo what an install script already did (plan 4.2).
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import { LOCKFILES_BY_MANAGER, packageManagerLabel, type PackageManager } from '../../../shared/properties/packageManager';
import type { FailureReason, ScriptsChoice } from '../../../shared/properties/packages/packagesContract';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { installFolders } from '../../lib/installFolders';
import { checkBunCanStart, settleBunRun, type BunRun } from './bunInstall';
import { bunEntries, forgetStoreCopies, removeBunStrays } from './bunModules';
import { BUN_SETTINGS_FILE, withoutSecrets } from './bunProject';
import { LOCKFILE_NAMES } from './lockfiles';
import { isModernYarn, managerCommand, PNPM_AGREEMENT_CHECK, type ManagerAction, type ManagerCommand } from './packageCommands';
import { forgetPnpmRecords, moduleEntries, removeStrayEntries } from './pnpmModules';
import { needsFreshModules, PNPM_WORKSPACE_FILE, readPnpmProject } from './pnpmProject';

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
  /**
   * Files kept: package.json, six lockfile names and the manager's settings, in the project and each folder up to its
   * workspace root (at most 16, installFolders). A runaway guard, ten times what a deep workspace needs.
   */
  snapshotFilesMax: 1_440,
  /**
   * Commands one install runs: "Update all" needs one per package.json section and version style (four), each split
   * into commands of updateCommandNamesMax names.
   */
  commandsMax: 4 * Math.ceil(PACKAGES_LIMITS.updateNamesMax / PACKAGES_LIMITS.updateCommandNamesMax),
  /** Putting node_modules back after a failure. */
  restoreMsMax: PACKAGES_LIMITS.installMsMax,
} as const satisfies Record<string, number>;

// The settings file is kept too, because pnpm writes into it as it installs.
const MANIFEST_NAMES = ['package.json', ...LOCKFILE_NAMES, PNPM_WORKSPACE_FILE] as const;

interface KeptFile {
  readonly file: string;
  /** Undefined: the file was not there, and a restore removes it. */
  readonly bytes: Buffer | undefined;
}

export interface Snapshot {
  readonly root: string;
  readonly files: readonly KeptFile[];
  /** In a Bun project, everything that was in node_modules (bunModules.ts); undefined for the other managers. */
  readonly modules: ReadonlySet<string> | undefined;
}

/** package.json and lockfiles of the project and its workspace root. Throws only for a programmer error. */
export function takeSnapshot(root: string, homePath: string = os.homedir()): Snapshot | 'too-large' | 'unreadable' {
  assert(path.isAbsolute(root), 'A snapshot starts from an absolute project folder');
  const files: KeptFile[] = [];
  let total = 0;
  const folders = installFolders(root, homePath);
  const usesBun = folders.some((folder) => LOCKFILES_BY_MANAGER.bun.some((name) => fs.existsSync(path.join(folder, name))));
  // Bun's settings are kept only where Bun installs: an undo is refused when a kept file changed since.
  const names = usesBun ? [...MANIFEST_NAMES, BUN_SETTINGS_FILE] : MANIFEST_NAMES;
  for (const folder of folders) {
    for (const name of names) {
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
  return { root, files, modules: usesBun ? bunEntries(folders) : undefined };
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
  /** package.json as the person was shown it; a Bun run that writes anything else is put back (bunInstall.ts). */
  readonly reviewedManifest?: string | undefined;
}

export type RestoreOutcome = { readonly kind: 'restored' } | { readonly kind: 'recovery'; readonly files: readonly string[] };

export type InstallOutcome =
  | { readonly kind: 'done'; readonly snapshot: Snapshot }
  | { readonly kind: 'failed'; readonly reason: FailureReason; readonly restore: RestoreOutcome }
  | { readonly kind: 'refused'; readonly reason: 'too-large' | 'unreadable' };

export function commandFor(context: InstallerContext, action: ManagerAction, scripts: ScriptsChoice): ManagerCommand {
  const folders = installFolders(context.root, context.homePath ?? os.homedir());
  return managerCommand(context.manager, action, {
    scripts,
    modernYarn: isModernYarn(folders, context.packageManagerField),
    ...(context.manager === 'pnpm' ? { pnpm: readPnpmProject(context.root) } : {}),
  });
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
 * `unfinished` is node_modules as it was before a pnpm run that did not end well: its records cannot be trusted
 * (pnpmModules.ts).
 */
export async function restoreProject(given: InstallerContext, snapshot: Snapshot, unfinished?: ReadonlySet<string>): Promise<RestoreOutcome> {
  const context = quietContext(given);
  context.onLog('\n> Putting the previous packages back\n');
  const unwritten = restoreFiles(snapshot);
  if (unwritten.length > 0) {
    return { kind: 'recovery', files: unwritten };
  }
  const command = commandFor(context, { kind: 'install' }, 'blocked');
  try {
    if (unfinished !== undefined) {
      forgetPnpmRecords(context.root);
    }
    context.onLog(`> ${command.program} ${command.args.join(' ')}\n`);
    await runManager(context, command, { signal: AbortSignal.timeout(INSTALLER_LIMITS.restoreMsMax), timeoutMs: INSTALLER_LIMITS.restoreMsMax });
    if (unfinished !== undefined) {
      removeStrayEntries(context.root, unfinished);
    }
    if (context.manager === 'bun' && snapshot.modules !== undefined) {
      removeBunStrays(installFolders(context.root, context.homePath ?? os.homedir()), snapshot.modules);
    }
  } catch {
    return { kind: 'recovery', files: changedSince(snapshot) };
  }
  // The install may rewrite the lockfile it was given (a newer manager's format): the kept bytes win.
  const rewritten = restoreFiles(snapshot);
  const differs = changedSince(snapshot);
  return rewritten.length === 0 && differs.length === 0 ? { kind: 'restored' } : { kind: 'recovery', files: [...rewritten, ...differs] };
}

/** The context with a log that never shows a registry's token or password, which Bun up to 1.4 prints. */
function quietContext(context: InstallerContext): InstallerContext {
  if (context.manager !== 'bun') {
    return context;
  }
  const hide = withoutSecrets(context.root, context.homePath ?? os.homedir());
  return { ...context, onLog: (text) => context.onLog(hide(text)) };
}

interface RunBounds {
  readonly signal: AbortSignal;
  readonly timeoutMs: number;
}

// Node.js ships pnpm and Yarn as Corepack shims, and some Corepack versions write a `packageManager` line into a
// package.json that has none. That is a change nobody reviewed, so it is switched off for the run.
const COREPACK_KEEPS_MANIFEST = { COREPACK_ENABLE_AUTO_PIN: '0' } as const;

function runManager(context: InstallerContext, command: ManagerCommand, bounds: RunBounds): Promise<string> {
  const env = context.manager === 'npm' ? command.env : { ...command.env, ...COREPACK_KEEPS_MANIFEST };
  return context.run(command.program, command.args, context.root, context.onLog, { ...bounds, env });
}

/**
 * Runs one of pnpm's commands, and once more after an install when pnpm says node_modules was made by another pnpm
 * (a different major version, store or layout): it refuses to change such a folder and names that install itself.
 */
async function runPnpm(context: InstallerContext, command: ManagerCommand, bounds: () => RunBounds): Promise<void> {
  try {
    await runManager(context, command, bounds());
  } catch (error: unknown) {
    if (!needsFreshModules(error instanceof Error ? error.message : String(error))) {
      throw error;
    }
    const install = commandFor(context, { kind: 'install' }, 'blocked');
    context.onLog(`\n> ${install.program} ${install.args.join(' ')}\n\n`);
    await runManager(context, install, bounds());
    context.onLog(`\n> ${command.program} ${command.args.join(' ')}\n\n`);
    await runManager(context, command, bounds());
  }
}

/** The version of `name` the project finds: its own node_modules, where pnpm links direct packages, then its workspace's. */
function linkedVersion(context: InstallerContext, name: string): string | undefined {
  for (const folder of installFolders(context.root, context.homePath ?? os.homedir())) {
    try {
      const manifest: unknown = JSON.parse(fs.readFileSync(path.join(folder, 'node_modules', ...name.split('/'), 'package.json'), 'utf8'));
      const version = toRecord(manifest)?.['version'];
      return typeof version === 'string' ? version : undefined;
    } catch {
      continue; // Not in this folder's node_modules.
    }
  }
  return undefined;
}

/**
 * pnpm and Bun can finish and still not have done what was reviewed: a project's `overrides` hold a package at
 * another version, and pnpm 12 installs the newest version for some ranges. Such a run counts as failed and is put back.
 */
function assertReviewedVersions(context: InstallerContext, actions: readonly ManagerAction[]): void {
  for (const action of actions) {
    for (const target of action.kind === 'add' || action.kind === 'update' ? action.targets : []) {
      const at = target.indexOf('@', 1);
      if (at === -1) {
        continue; // No version was asked for: pnpm picked one.
      }
      const [name, wanted] = [target.slice(0, at), target.slice(at + 1)];
      const installed = linkedVersion(context, name);
      if (installed !== wanted) {
        const label = packageManagerLabel(context.manager);
        const message = `${label} finished, but ${name} is at ${installed ?? 'no version'} instead of ${wanted}. The project's ${label} settings (such as overrides) may hold it there.`;
        context.onLog(`\n${message}\n`);
        throw new Error(message);
      }
    }
  }
}

/**
 * Settings pnpm added to pnpm-workspace.yaml on its own are taken out again. It lists a version published in the
 * last day there (`minimumReleaseAgeExclude`); installs work without that line, from the lockfile, and the review
 * never showed it. Nothing the person wrote is lost: the file goes back to the bytes it had when the run started.
 */
function keepPnpmSettings(snapshot: Snapshot): void {
  const files = snapshot.files.filter((kept) => path.basename(kept.file) === PNPM_WORKSPACE_FILE);
  const unwritten = restoreFiles({ ...snapshot, files });
  if (unwritten.length > 0) {
    throw new Error(`Could not put ${unwritten.join(', ')} back.`);
  }
}

function bunRun(context: InstallerContext, bounds: () => RunBounds): BunRun {
  return {
    root: context.root,
    onLog: context.onLog,
    run: (command) => runManager(context, command, bounds()),
    reviewedManifest: context.reviewedManifest,
    installedVersion: (name) => linkedVersion(context, name),
  };
}

/** The text of one of the project's own files as it was kept. */
function keptText(snapshot: Snapshot, name: string): string | undefined {
  return snapshot.files.find((kept) => kept.file === path.join(snapshot.root, name))?.bytes?.toString('utf8');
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
  given: InstallerContext,
  actions: readonly ManagerAction[],
  options: { readonly scripts: ScriptsChoice; readonly signal: AbortSignal; readonly timeoutMs: number },
): Promise<InstallOutcome> {
  const context = quietContext(given);
  assert(options.timeoutMs > 0, 'An install has a time bound');
  assert(options.timeoutMs <= PACKAGES_LIMITS.installMsMax, 'An install stays within the stated bound');
  assert(actions.length > 0, 'An install runs at least one command');
  assert(actions.length <= INSTALLER_LIMITS.commandsMax, 'An install runs a bounded number of commands');
  const snapshot = takeSnapshot(context.root, context.homePath ?? os.homedir());
  if (snapshot === 'too-large' || snapshot === 'unreadable') {
    return { kind: 'refused', reason: snapshot };
  }
  const deadline = Date.now() + options.timeoutMs;
  const bounds = (): RunBounds => ({ signal: options.signal, timeoutMs: Math.max(1, deadline - Date.now()) });
  if (context.manager === 'pnpm') {
    // `pnpm root` only prints a path, but to run at all pnpm must be found and, when package.json pins another
    // version, fetch that one. When it cannot (offline, no such version), nothing was touched, and putting back would
    // need the same pnpm, so the run ends here rather than reporting files that could not be put back.
    try {
      context.onLog('> pnpm root\n');
      await runManager(context, { program: 'pnpm', args: ['root'], env: {} }, bounds());
    } catch (error: unknown) {
      return { kind: 'failed', reason: failureOf(error, options.signal), restore: { kind: 'restored' } };
    }
  }
  if (context.manager === 'bun') {
    // Nothing was touched yet, so a Bun that cannot start or read the lockfile leaves nothing to put back.
    try {
      await checkBunCanStart(bunRun(context, bounds));
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      context.onLog(`\n${message.split('\n', 1)[0] ?? message}\n`); // Bun's own output is above it already.
      return { kind: 'failed', reason: failureOf(error, options.signal), restore: { kind: 'restored' } };
    }
  }
  const entries = context.manager === 'pnpm' ? moduleEntries(context.root) : undefined;
  try {
    for (const action of actions) {
      const command = commandFor(context, action, options.scripts);
      if (context.manager === 'bun' && options.scripts === 'allowed' && (action.kind === 'add' || action.kind === 'update')) {
        forgetStoreCopies(installFolders(context.root, context.homePath ?? os.homedir()), action.targets);
      }
      context.onLog(`> ${command.program} ${command.args.join(' ')}\n\n`);
      if (context.manager === 'pnpm') {
        await runPnpm(context, command, bounds);
      } else {
        await runManager(context, command, bounds());
      }
    }
    if (context.manager === 'pnpm') {
      assertReviewedVersions(context, actions);
      keepPnpmSettings(snapshot);
      context.onLog(`\n> ${PNPM_AGREEMENT_CHECK.program} ${PNPM_AGREEMENT_CHECK.args.join(' ')}\n`);
      await runManager(context, PNPM_AGREEMENT_CHECK, bounds());
    }
    if (context.manager === 'bun') {
      assertReviewedVersions(context, actions);
      const manifest = keptText(snapshot, 'package.json');
      assert(manifest !== undefined, 'A Bun change starts from a package.json');
      await settleBunRun(bunRun(context, bounds), { manifest, lock: keptText(snapshot, 'bun.lock') });
    }
    return { kind: 'done', snapshot };
  } catch (error: unknown) {
    const reason = failureOf(error, options.signal);
    return { kind: 'failed', reason, restore: await restoreProject(context, snapshot, entries) };
  }
}

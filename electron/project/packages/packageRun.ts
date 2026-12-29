// A reviewed package change, run in the background (owner's addendum, "Update button is safe by default"):
//
// 1. Save point: earlier unsaved work is saved as one commit first, through the app's own commit path, so the
//    change is one step back in History. package.json and the lockfile must already be clean (decision 16).
// 2. The package manager runs, install scripts blocked unless allowed (packageInstaller.ts).
// 3. The project's own files that go with it are written through the text port (the document actors on Desktop): an
//    integration switched on in astro.config, and what a new version needs (companionEdits.ts).
// 4. A test build: the change is kept only if the site still builds.
// 5. On a failure, a cancel or a timeout, everything is put back — astro.config, package.json, the lockfile and
//    node_modules — and, when the build failed, the site is built once more without the change, so the person
//    hears whether the change broke it or it was broken before. If putting back does not finish, the files that
//    differ are named.
//
// A kept change is one undo step: undo puts the earlier files back and node_modules in line with them; redo does
// the reverse. Neither can reverse what an install script did (plan 4.2), and the screen says so.
import { randomUUID } from 'node:crypto';
import { assert } from '../../../shared/core/assert';
import { changeNames, type FailedBuild, type FailureReason, type JobOutcome } from '../../../shared/properties/packages/packagesContract';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { applyTextStep, revertTextStep, type TextChange } from '../changeSteps/textSteps';
import { buildError } from './buildError';
import type { JobControl } from './packageJobs';
import { changedSince, restoreProject, runInstalls, takeSnapshot, type InstallerContext, type Snapshot } from './packageInstaller';
import type { PlannedChange } from './packageChange';
import type { PackagesHostDeps } from './packagesHost';
import { testBuild } from './testBuild';

export interface UndoStep {
  readonly root: string;
  /** The first package the change named, and how many it named, for the undo run's label. */
  readonly name: string;
  readonly count: number;
  readonly before: Snapshot;
  readonly after: Snapshot;
  readonly edits: readonly TextChange[];
  readonly context: Omit<InstallerContext, 'onLog'>;
}

/** The kept changes a host can undo, the oldest dropped past the bound. */
export class PackageUndoStore {
  private readonly steps = new Map<string, UndoStep>();

  record(step: UndoStep): string {
    const token = randomUUID();
    this.steps.set(token, step);
    for (const oldest of this.steps.keys()) {
      if (this.steps.size <= PACKAGES_LIMITS.undoEntriesMax) {
        break;
      }
      this.steps.delete(oldest);
    }
    assert(this.steps.size <= PACKAGES_LIMITS.undoEntriesMax, 'The undo store is bounded');
    return token;
  }

  get(token: string): UndoStep | undefined {
    return this.steps.get(token);
  }
}

function buildFailure(error: unknown, signal: AbortSignal): FailureReason {
  if (signal.aborted) {
    return 'cancelled';
  }
  const message = error instanceof Error ? error.message : String(error);
  return /took over \d+ minutes/.test(message) ? 'timeout' : 'build-failed';
}

async function builds(
  root: string,
  deps: PackagesHostDeps,
  control: JobControl,
  build: { readonly site: FailedBuild['site']; readonly signal: AbortSignal },
): Promise<'passed' | FailureReason> {
  let output = '';
  const log = (text: string): void => {
    output = (output + text).slice(-PACKAGES_LIMITS.logReplyCharsMax);
    control.log(text);
  };
  try {
    await testBuild(root, { run: deps.run, cli: deps.cli, ...(deps.homePath === undefined ? {} : { homePath: deps.homePath }) }, build.signal, log);
    return 'passed';
  } catch (error: unknown) {
    const reason = buildFailure(error, build.signal);
    const message = error instanceof Error ? error.message : String(error);
    const failure = message.split('\n', 1)[0] ?? message; // A failed run repeats its output after this line.
    if (reason === 'build-failed') {
      // What the build printed says why; one that never started printed nothing past its own command line.
      const printed = output.split('\n').some((line) => line.length > 0 && !line.startsWith('> '));
      control.failedBuild({
        site: build.site,
        error: printed ? buildError(output) : failure,
        output: `${output.trim()}\n\n${failure}`.trim().slice(-PACKAGES_LIMITS.logReplyCharsMax),
      });
    }
    control.log(`\n${failure}\n`);
    return reason;
  }
}

// Everything back as it was: the project's own files first (they were written last), then the package files and node_modules.
async function putBack(
  installer: InstallerContext,
  snapshot: Snapshot,
  edits: readonly TextChange[],
  deps: PackagesHostDeps,
  control: JobControl,
): Promise<{ readonly kind: 'restored' } | { readonly kind: 'recovery'; readonly files: readonly string[] }> {
  control.phase('restoring');
  const unreverted: string[] = [];
  if (edits.length > 0) {
    const reverted = revertTextStep(deps.textPort(installer.root), edits);
    if (!reverted.ok) {
      unreverted.push(...edits.map((edit) => edit.file));
    }
  }
  const restored = await restoreProject(installer, snapshot);
  if (restored.kind === 'recovery' || unreverted.length > 0) {
    return { kind: 'recovery', files: [...unreverted, ...(restored.kind === 'recovery' ? restored.files : [])] };
  }
  return restored;
}

async function failed(
  reason: FailureReason,
  installer: InstallerContext,
  snapshot: Snapshot,
  edits: readonly TextChange[],
  deps: PackagesHostDeps,
  control: JobControl,
): Promise<JobOutcome> {
  const back = await putBack(installer, snapshot, edits, deps, control);
  if (back.kind === 'recovery') {
    return { kind: 'recovery', reason, files: back.files };
  }
  if (reason !== 'build-failed') {
    return { kind: 'restored', reason, buildBefore: 'not-checked' };
  }
  control.phase('checking');
  control.log('\n> Building once more without the change\n');
  const before = await builds(installer.root, deps, control, { site: 'unchanged', signal: AbortSignal.timeout(PACKAGES_LIMITS.buildMsMax) });
  return { kind: 'restored', reason, buildBefore: before === 'passed' ? 'passed' : 'failed' };
}

/** Runs a planned change to its end; see the file's comment. Never throws for an expected failure. */
export async function runChange(
  planned: PlannedChange,
  input: {
    readonly installer: Omit<InstallerContext, 'onLog'>;
    readonly unsaved: boolean | undefined;
    readonly deps: PackagesHostDeps;
    readonly undo: PackageUndoStore;
  },
  control: JobControl,
): Promise<JobOutcome> {
  const { deps } = input;
  const installer: InstallerContext = { ...input.installer, onLog: control.log };
  const names = changeNames(planned.plan.change);
  const name = names.length === 1 ? (names[0] ?? '') : `${String(names.length)} packages`;
  assert(name.length > 0, 'runChange: a change names its packages');
  if (input.unsaved === true) {
    control.phase('saving');
    control.log(`> Saving your work before changing ${name}\n`);
    try {
      await deps.history.savePoint(installer.root, `Save point before changing ${name}`);
    } catch {
      return { kind: 'restored', reason: 'save-failed', buildBefore: 'not-checked' };
    }
  }
  control.phase('installing');
  const installed = await runInstalls(installer, planned.actions, {
    scripts: planned.scripts,
    signal: control.signal,
    timeoutMs: PACKAGES_LIMITS.installMsMax,
  });
  if (installed.kind === 'refused') {
    return { kind: 'restored', reason: 'install-failed', buildBefore: 'not-checked' };
  }
  if (installed.kind === 'failed') {
    return installed.restore.kind === 'restored'
      ? { kind: 'restored', reason: installed.reason, buildBefore: 'not-checked' }
      : { kind: 'recovery', reason: installed.reason, files: installed.restore.files };
  }
  const snapshot = installed.snapshot;
  if (planned.edits.length > 0) {
    control.phase('configuring');
    const written = applyTextStep(deps.textPort(installer.root), planned.edits);
    if (!written.ok) {
      return failed('config-failed', installer, snapshot, [], deps, control);
    }
  }
  control.phase('building');
  const built = await builds(installer.root, deps, control, { site: 'changed', signal: control.signal });
  if (built !== 'passed') {
    return failed(built, installer, snapshot, planned.edits, deps, control);
  }
  const after = takeSnapshot(installer.root, installer.homePath);
  if (after === 'too-large' || after === 'unreadable') {
    // Kept, but too large to undo: said by a missing undo step, never by pretending one exists.
    deps.restartPreview(installer.root);
    return { kind: 'kept', undo: undefined, build: 'passed' };
  }
  const token = input.undo.record({
    root: installer.root,
    name: names[0] ?? name,
    count: names.length,
    before: snapshot,
    after,
    edits: planned.edits,
    context: input.installer,
  });
  deps.restartPreview(installer.root);
  return { kind: 'kept', undo: token, build: 'passed' };
}

/** Undo (back to `before`) or redo (forward to `after`) of a kept change; refused when the files moved since. */
export async function runRevert(step: UndoStep, direction: 'undo' | 'redo', deps: PackagesHostDeps, control: JobControl): Promise<JobOutcome> {
  const installer: InstallerContext = { ...step.context, onLog: control.log };
  const from = direction === 'undo' ? step.after : step.before;
  const to = direction === 'undo' ? step.before : step.after;
  control.phase('restoring');
  if (changedSince(from).length > 0) {
    control.log('\n> package.json or the lockfile changed since, so nothing was put back.\n');
    return { kind: 'recovery', reason: 'install-failed', files: changedSince(from) };
  }
  if (step.edits.length > 0) {
    const port = deps.textPort(step.root);
    const moved = direction === 'undo' ? revertTextStep(port, step.edits) : applyTextStep(port, step.edits);
    if (!moved.ok) {
      return { kind: 'recovery', reason: 'config-failed', files: step.edits.map((edit) => edit.file) };
    }
  }
  const restored = await restoreProject(installer, to);
  if (restored.kind === 'recovery') {
    return { kind: 'recovery', reason: 'install-failed', files: restored.files };
  }
  deps.restartPreview(step.root);
  return { kind: 'reverted' };
}

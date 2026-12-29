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
// 6. When the site was already broken, the person is asked whether to keep the change anyway (keepOffers.ts); keeping
//    it makes it again.
//
// A kept change is one undo step: undo puts the earlier files back and node_modules in line with them; redo does
// the reverse. Neither can reverse what an install script did (plan 4.2), and the screen says so.
import { randomUUID } from 'node:crypto';
import { assert } from '../../../shared/core/assert';
import { changeNames, type FailedBuild, type FailureReason, type JobOutcome } from '../../../shared/properties/packages/packagesContract';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { applyTextStep, revertTextStep, type TextChange } from '../changeSteps/textSteps';
import { buildError, sameBuildError } from './buildError';
import type { KeepOffer, KeepOffers } from './keepOffers';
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

function buildFailure(message: string, signal: AbortSignal): FailureReason {
  if (signal.aborted) {
    return 'cancelled';
  }
  return /took over \d+ minutes/.test(message) ? 'timeout' : 'build-failed';
}

type BuildResult =
  | { readonly kind: 'passed' }
  /** The build ran to its end and said the site is broken: the only proof that it is. */
  | { readonly kind: 'broken'; readonly build: FailedBuild }
  /** It was stopped, ran out of time or never ran, so whether the site builds is not known. */
  | { readonly kind: 'unknown'; readonly reason: FailureReason };

async function builds(
  root: string,
  deps: PackagesHostDeps,
  control: JobControl,
  build: { readonly site: FailedBuild['site']; readonly signal: AbortSignal },
): Promise<BuildResult> {
  let output = '';
  const log = (text: string): void => {
    output = (output + text).slice(-PACKAGES_LIMITS.logReplyCharsMax);
    control.log(text);
  };
  try {
    await testBuild(root, { run: deps.run, cli: deps.cli, ...(deps.homePath === undefined ? {} : { homePath: deps.homePath }) }, build.signal, log);
    return { kind: 'passed' };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    const failure = message.split('\n', 1)[0] ?? message; // A failed run repeats its output after this line.
    const reason = buildFailure(failure, build.signal);
    let result: BuildResult = { kind: 'unknown', reason };
    if (reason === 'build-failed') {
      // What the build printed says why; one that never started printed nothing past its own command line.
      const printed = output.split('\n').some((line) => line.length > 0 && !line.startsWith('> '));
      const failed: FailedBuild = {
        site: build.site,
        error: printed ? buildError(output) : failure,
        output: `${output.trim()}\n\n${failure}`.trim().slice(-PACKAGES_LIMITS.logReplyCharsMax),
      };
      control.failedBuild(failed);
      // A build that could not be started, or was ended by the computer, has no exit code of its own.
      if (/ exited with code \d+\.$/.test(failure)) {
        result = { kind: 'broken', build: failed };
      }
    }
    control.log(`\n${failure}\n`);
    return result;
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

/** What a run works with; `installer` logs to the run. */
interface Run {
  readonly planned: PlannedChange;
  readonly installer: InstallerContext;
  readonly deps: PackagesHostDeps;
  readonly control: JobControl;
}

export interface ChangeInput {
  readonly installer: Omit<InstallerContext, 'onLog'>;
  readonly unsaved: boolean | undefined;
  readonly deps: PackagesHostDeps;
  readonly undo: PackageUndoStore;
  readonly offers: KeepOffers;
}

/** The save point, the install and the project's own edits; every way this ends early has put everything back. */
async function makeChange(
  { planned, installer, deps, control }: Run,
  { unsaved }: Pick<ChangeInput, 'unsaved'>,
): Promise<{ readonly kind: 'made'; readonly snapshot: Snapshot } | { readonly kind: 'ended'; readonly outcome: JobOutcome }> {
  const ended = (outcome: JobOutcome) => ({ kind: 'ended', outcome }) as const;
  const label = changeLabel(planned);
  if (unsaved === true) {
    control.phase('saving');
    control.log(`> Saving your work before changing ${label}\n`);
    try {
      await deps.history.savePoint(installer.root, `Save point before changing ${label}`);
    } catch {
      return ended({ kind: 'restored', reason: 'save-failed', buildBefore: 'not-checked' });
    }
  }
  control.phase('installing');
  const installed = await runInstalls(installer, planned.actions, {
    scripts: planned.scripts,
    signal: control.signal,
    timeoutMs: PACKAGES_LIMITS.installMsMax,
  });
  if (installed.kind === 'refused') {
    return ended({ kind: 'restored', reason: 'install-failed', buildBefore: 'not-checked' });
  }
  if (installed.kind === 'failed') {
    return ended(
      installed.restore.kind === 'restored'
        ? { kind: 'restored', reason: installed.reason, buildBefore: 'not-checked' }
        : { kind: 'recovery', reason: installed.reason, files: installed.restore.files },
    );
  }
  if (planned.edits.length > 0) {
    control.phase('configuring');
    if (!applyTextStep(deps.textPort(installer.root), planned.edits).ok) {
      const back = await putBack(installer, installed.snapshot, [], deps, control);
      return ended(
        back.kind === 'recovery'
          ? { kind: 'recovery', reason: 'config-failed', files: back.files }
          : { kind: 'restored', reason: 'config-failed', buildBefore: 'not-checked' },
      );
    }
  }
  return { kind: 'made', snapshot: installed.snapshot };
}

function changeLabel(planned: PlannedChange): string {
  const names = changeNames(planned.plan.change);
  const label = names.length === 1 ? (names[0] ?? '') : `${String(names.length)} packages`;
  assert(label.length > 0, 'A change names its packages');
  return label;
}

/** Records the made change as one undo step and has the preview start again. */
function keepChange({ planned, installer, deps }: Run, snapshot: Snapshot, input: ChangeInput, build: 'passed' | 'failed'): JobOutcome {
  const after = takeSnapshot(installer.root, installer.homePath);
  deps.restartPreview(installer.root);
  if (after === 'too-large' || after === 'unreadable') {
    // Kept, but too large to undo: said by a missing undo step, never by pretending one exists.
    return { kind: 'kept', undo: undefined, build };
  }
  const names = changeNames(planned.plan.change);
  const undo = input.undo.record({
    root: installer.root,
    name: names[0] ?? changeLabel(planned),
    count: names.length,
    before: snapshot,
    after,
    edits: planned.edits,
    context: input.installer,
  });
  return { kind: 'kept', undo, build };
}

/**
 * Puts everything back after a test build that did not pass and, when it failed, builds the site as it was. Only when
 * both builds ran to their end and failed is the person asked whether to keep the change: the site is then no worse
 * for it. The question is asked with the site put back, so not answering it is the safe answer.
 */
async function afterBuild(run: Run, snapshot: Snapshot, input: ChangeInput, built: Exclude<BuildResult, { readonly kind: 'passed' }>): Promise<JobOutcome> {
  const { planned, installer, deps, control } = run;
  const reason = built.kind === 'broken' ? 'build-failed' : built.reason;
  const back = await putBack(installer, snapshot, planned.edits, deps, control);
  if (back.kind === 'recovery') {
    return { kind: 'recovery', reason, files: back.files };
  }
  if (reason !== 'build-failed') {
    return { kind: 'restored', reason, buildBefore: 'not-checked' };
  }
  control.phase('checking');
  control.log('\n> Building once more without the change\n');
  // A stop is safe here, because everything is already back: it only leaves the question unanswered.
  const signal = AbortSignal.any([control.signal, AbortSignal.timeout(PACKAGES_LIMITS.buildMsMax)]);
  const before = await builds(installer.root, deps, control, { site: 'unchanged', signal });
  if (before.kind !== 'broken') {
    return { kind: 'restored', reason, buildBefore: before.kind === 'passed' ? 'passed' : 'not-checked' };
  }
  if (built.kind !== 'broken') {
    return { kind: 'restored', reason, buildBefore: 'failed' };
  }
  const offer = input.offers.open({ planned, before: snapshot, installer: input.installer });
  return { kind: 'broken-before', offer, error: sameBuildError(before.build.error, built.build.error) ? 'same' : 'different' };
}

/** Runs a planned change to its end; see the file's comment. Never throws for an expected failure. */
export async function runChange(planned: PlannedChange, input: ChangeInput, control: JobControl): Promise<JobOutcome> {
  const { deps } = input;
  const run: Run = { planned, installer: { ...input.installer, onLog: control.log }, deps, control };
  const made = await makeChange(run, input);
  if (made.kind === 'ended') {
    return made.outcome;
  }
  control.phase('building');
  const built = await builds(run.installer.root, deps, control, { site: 'changed', signal: control.signal });
  return built.kind === 'passed' ? keepChange(run, made.snapshot, input, 'passed') : afterBuild(run, made.snapshot, input, built);
}

/**
 * Makes a change again that the person chose to keep on a site that was already broken: the same commands and edits, as
 * reviewed. It is not built again, since both answers are known; anything else that fails puts everything back.
 */
export async function runKeep(offer: KeepOffer, input: ChangeInput, control: JobControl): Promise<JobOutcome> {
  const run: Run = { planned: offer.planned, installer: { ...input.installer, onLog: control.log }, deps: input.deps, control };
  const made = await makeChange(run, input);
  return made.kind === 'ended' ? made.outcome : keepChange(run, made.snapshot, input, 'failed');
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

// What a run in a Bun project does around Bun's own commands, each step because of something real Bun does
// (docs/packages.md, Bun):
//
// 1. Before: Bun must be able to read its lockfile. Given one it cannot read (written by a newer Bun), it prints a
//    note, forgets every locked version, installs the newest of everything and still ends well.
// 2. After: package.json must say what the review said. It is written back in the reviewed layout and line endings,
//    without the `trustedDependencies` that `--trust` adds for the one run that may run install scripts.
// 3. Then node_modules, bun.lock and package.json must agree. Bun ends well when `overrides` held a package at another
//    version, and when a patch the project made no longer applies to the version it installed.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import { LOCKFILES_BY_MANAGER } from '../../../shared/properties/packageManager';
import { readLockfile, type LockfileRead } from './lockfiles';
import { settledManifest } from './manifestPreview';
import { BUN_AGREEMENT_CHECK, commandText, type ManagerCommand } from './packageCommands';

export interface BunRun {
  readonly root: string;
  readonly onLog: (text: string) => void;
  readonly run: (command: ManagerCommand) => Promise<unknown>;
  /** package.json as reviewed, when the change came from the Packages screen. */
  readonly reviewedManifest: string | undefined;
  /** The version of a direct package the project finds in its node_modules. */
  readonly installedVersion: (name: string) => string | undefined;
}

/** Whether bun.lock still lists a package as trusted that package.json no longer does. */
type Settled = 'as-written' | 'trust-removed';

/** Rejects when this Bun cannot run, or cannot read the project's lockfile. Nothing is changed. */
export async function checkBunCanStart(run: BunRun): Promise<void> {
  if (!LOCKFILES_BY_MANAGER.bun.some((name) => fs.existsSync(path.join(run.root, name)))) {
    return; // No lockfile here: Bun makes one.
  }
  run.onLog(`> ${commandText(BUN_AGREEMENT_CHECK)}\n`);
  try {
    await run.run(BUN_AGREEMENT_CHECK);
  } catch (error: unknown) {
    // A lockfile a little behind package.json is read and brought up to date by the change, as npm and pnpm do. Bun
    // says the same of one it could not read, after saying that it ignores it.
    const message = error instanceof Error ? error.message : String(error);
    const behind = /lockfile had changes/.test(message);
    if (!behind || /ignoring lockfile|invalidlockfile|lockfile version/i.test(message)) {
      throw error;
    }
  }
}

/** The error that puts a finished run back. The output window shows the reason; Bun itself reported success. */
function refusal(run: BunRun, message: string): Error {
  run.onLog(`\n${message}\n`);
  return new Error(message);
}

function trustedIn(text: string): unknown {
  const manifest: unknown = JSON.parse(text);
  return toRecord(manifest)?.['trustedDependencies'];
}

/** Writes package.json as it was reviewed; throws when Bun wrote something else. */
function settleManifest(run: BunRun, before: string): Settled {
  const file = path.join(run.root, 'package.json');
  const written = fs.readFileSync(file, 'utf8');
  const trusted = JSON.stringify(trustedIn(before)) !== JSON.stringify(trustedIn(written));
  if (run.reviewedManifest === undefined) {
    assert(!trusted, 'Only a reviewed change may trust a package');
    return 'as-written';
  }
  const settled = settledManifest(run.reviewedManifest, written);
  if (settled === undefined) {
    throw refusal(run, 'Bun finished, but wrote something else into package.json than was reviewed.');
  }
  if (settled !== written) {
    fs.writeFileSync(file, settled);
  }
  return trusted ? 'trust-removed' : 'as-written';
}

function readLock(root: string, specs: ReadonlyMap<string, string>): LockfileRead | undefined {
  const file = path.join(root, 'bun.lock');
  return fs.existsSync(file) ? readLockfile('bun.lock', fs.readFileSync(file, 'utf8'), { specs, importer: '' }) : undefined;
}

function specsIn(text: string): { readonly specs: ReadonlyMap<string, string>; readonly patched: readonly string[] } {
  const parsed: unknown = JSON.parse(text);
  const manifest = toRecord(parsed) ?? {};
  const listed = [...Object.entries(toRecord(manifest['devDependencies']) ?? {}), ...Object.entries(toRecord(manifest['dependencies']) ?? {})];
  return {
    specs: new Map(listed.flatMap(([name, spec]) => (typeof spec === 'string' ? [[name, spec] as const] : []))),
    patched: Object.keys(toRecord(manifest['patchedDependencies']) ?? {}),
  };
}

const holds = (lock: LockfileRead | undefined, key: string): boolean =>
  lock?.kind === 'read' && lock.all.some((each) => `${each.name}@${each.version}` === key);

/** Checks what Bun left behind and brings the lockfile in line; throws when it is not what was reviewed. */
export async function settleBunRun(run: BunRun, before: { readonly manifest: string; readonly lock: string | undefined }): Promise<void> {
  if (settleManifest(run, before.manifest) === 'trust-removed') {
    const install: ManagerCommand = { program: 'bun', args: ['install', '--ignore-scripts'], env: {} };
    run.onLog(`\n> ${commandText(install)}\n`);
    await run.run(install);
  }
  const { specs, patched } = specsIn(fs.readFileSync(path.join(run.root, 'package.json'), 'utf8'));
  const lock = readLock(run.root, specs);
  if (lock?.kind === 'read') {
    for (const [name, locked] of lock.direct) {
      const installed = run.installedVersion(name);
      // Not there at all: a package for another kind of computer, which Bun leaves out.
      if (installed !== undefined && installed !== locked) {
        throw refusal(run, `Bun finished, but ${name} is installed at ${installed} and bun.lock says ${locked}.`);
      }
    }
    const lockBefore = before.lock === undefined ? undefined : readLockfile('bun.lock', before.lock, { specs, importer: '' });
    const lost = patched.find((key) => holds(lockBefore, key) && !holds(lock, key));
    if (lost !== undefined) {
      throw refusal(
        run,
        `This project has a patch for ${lost}, which this change would leave unused. Make a new patch with "bun patch", or remove the old one first.`,
      );
    }
  }
  if (LOCKFILES_BY_MANAGER.bun.some((name) => fs.existsSync(path.join(run.root, name)))) {
    run.onLog(`\n> ${commandText(BUN_AGREEMENT_CHECK)}\n`);
    await run.run(BUN_AGREEMENT_CHECK);
  }
}

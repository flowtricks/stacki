// Whether the full gate passed on this machine for the code a release would ship.
//
// Since 1.4.25 the full suite no longer runs on GitHub for every push (check.yml is the static
// checks and the Windows risk set; suite.yml runs the rest nightly and on demand). The proof that
// the code passed the full suite is therefore local: the pre-push gate writes a marker for every
// tree it passed (scripts/gate/gateMarker.ts, keyed by the tree hash, the Node version and the
// platform), and release:ship refuses to bump or tag a commit without one. A bump commit
// (`chore(release): version X.Y.Z`) changes only version lines, so its parent's marker proves it,
// provided the diff between them is version files only.
//
// The decision is pure over a probe (tested in test/scripts/release/localGate.test.ts); the system
// probe asks git through the read-only runner and the compiled gate marker for the marker.

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { assert } from '../policy/assert.mts';
import type { CommandRunner } from './releaseCommands.mts';
import { ok, type Result } from './releaseResult.mts';
import { versionOnlyDelta } from './releaseStatus.mts';

export const LOCAL_GATE_LIMITS = {
  markerTimeoutMs: 120_000,
} as const satisfies Record<string, number>;

export type LocalGate = { readonly kind: 'proven'; readonly detail: string } | { readonly kind: 'missing'; readonly reason: string };

export const PREFLIGHT_NEXT_STEP =
  'Run `npm run release:preflight` on an up-to-date clone of main: it runs the full gate on exactly this tree (or finds its marker) and the Windows risk scan. Then run release:ship again.';

export interface LocalGateProbe {
  // The marker line when this commit's tree passed the full gate here; undefined when it did not.
  readonly marker: (commit: string) => string | undefined;
  readonly commitKnown: (commit: string) => boolean;
  readonly subject: (commit: string) => Result<string>;
  readonly parent: (commit: string) => Result<string>;
  readonly changedPaths: (from: string, to: string) => Result<readonly string[]>;
}

const BUMP_SUBJECT = /^chore\(release\): version \d{1,6}\.\d{1,6}\.\d{1,6}$/;
const FULL_SHA = /^[0-9a-f]{40}$/;

/** Proven when the commit's tree, or a version-only bump's parent tree, passed the full gate here. */
export function proveLocalGate(commit: string, probe: LocalGateProbe): LocalGate {
  assert(FULL_SHA.test(commit), 'proveLocalGate: a full SHA');
  if (!probe.commitKnown(commit)) {
    return { kind: 'missing', reason: `this clone does not have ${commit.slice(0, 8)} (run git fetch), so its local gate cannot be checked` };
  }
  const own = probe.marker(commit);
  if (own !== undefined) {
    return { kind: 'proven', detail: `${commit.slice(0, 8)}: ${own}` };
  }
  const subject = probe.subject(commit);
  if (!subject.ok || !BUMP_SUBJECT.test(subject.value)) {
    return { kind: 'missing', reason: `the full gate has not passed on ${commit.slice(0, 8)}'s tree on this machine` };
  }
  const parent = probe.parent(commit);
  if (!parent.ok) {
    return { kind: 'missing', reason: `the parent of bump ${commit.slice(0, 8)} could not be read` };
  }
  assert(FULL_SHA.test(parent.value), 'proveLocalGate: the parent is a full SHA');
  assert(parent.value !== commit, 'proveLocalGate: a commit is not its own parent');
  const delta = probe.changedPaths(parent.value, commit);
  if (!delta.ok) {
    return { kind: 'missing', reason: `the bump ${commit.slice(0, 8)} could not be compared with its parent` };
  }
  const versionOnly = versionOnlyDelta(delta.value);
  if (!versionOnly.allowed) {
    return { kind: 'missing', reason: `bump ${commit.slice(0, 8)} changes more than version files (${versionOnly.offending.slice(0, 5).join(', ')})` };
  }
  const parentMarker = probe.marker(parent.value);
  if (parentMarker === undefined) {
    return { kind: 'missing', reason: `the full gate has not passed on ${parent.value.slice(0, 8)}'s tree (the code under bump ${commit.slice(0, 8)}) on this machine` };
  }
  return { kind: 'proven', detail: `${parent.value.slice(0, 8)} under bump ${commit.slice(0, 8)}: ${parentMarker}` };
}

/** The probe a real run uses: git through the read-only runner, the marker through the compiled gate. */
export function systemLocalGateProbe(root: string, runner: CommandRunner): LocalGateProbe {
  const git = (argumentsList: readonly string[]): Result<string> => {
    const result = runner({ command: 'git', argumentsList });
    return result.ok ? ok(result.value.trim()) : result;
  };
  return {
    marker: (commit) => {
      // dist/ is built by `npm test` and by release:preflight; without it there is no marker to read.
      const result = spawnSync(process.execPath, [path.join(root, 'dist/scripts/gate/gateMarker.js'), 'check', commit], {
        cwd: root,
        encoding: 'utf8',
        shell: false,
        timeout: LOCAL_GATE_LIMITS.markerTimeoutMs,
        windowsHide: true,
      });
      return result.status === 0 ? result.stdout.trim() : undefined;
    },
    commitKnown: (commit) => git(['rev-parse', '--verify', '--quiet', `${commit}^{commit}`]).ok,
    subject: (commit) => git(['log', '-1', '--format=%s', commit]),
    parent: (commit) => git(['rev-parse', '--verify', `${commit}^1`]),
    changedPaths: (from, to) => {
      const text = git(['diff', '--name-only', from, to]);
      return text.ok ? ok(text.value.split('\n').filter((line) => line.length > 0)) : text;
    },
  };
}

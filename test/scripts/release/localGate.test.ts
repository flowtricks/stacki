// Goal: release:ship bumps and tags only code that passed the full gate on this machine, now that
// the full suite no longer runs on GitHub for every push: the commit's own tree marker, or, for a
// version bump, its parent's marker with a version-only diff. Everything else is missing, with a
// reason a person can act on.
// Methodology: proveLocalGate runs against scripted probes: the commit's own marker, a bump on a
// proven parent, a bump that changed code, a bump whose parent never passed, an ordinary commit
// without a marker, a commit this clone does not have, and failed git reads; then the assertions.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { proveLocalGate, type LocalGateProbe } from '../../../scripts/release/localGate.mts';
import { fail, ok } from '../../../scripts/release/releaseResult.mts';

const BUMP = 'b'.repeat(40);
const CODE = 'c'.repeat(40);

interface ProbeOptions {
  readonly markers?: ReadonlySet<string>;
  readonly subject?: string;
  readonly subjectFails?: true;
  readonly paths?: readonly string[];
  readonly pathsFail?: true;
  readonly unknown?: true;
  readonly parentFails?: true;
}

function probe(options: ProbeOptions): LocalGateProbe {
  const markers = options.markers ?? new Set<string>();
  return {
    marker: (commit) => (markers.has(commit) ? `valid: tree of ${commit.slice(0, 4)}` : undefined),
    commitKnown: () => options.unknown === undefined,
    subject: () => (options.subjectFails === undefined ? ok(options.subject ?? 'chore(release): version 1.4.25') : fail('command-failed', 'git log failed')),
    parent: () => (options.parentFails === undefined ? ok(CODE) : fail('command-failed', 'no parent')),
    changedPaths: () => (options.pathsFail === undefined ? ok(options.paths ?? ['package.json', 'docs/releases.md']) : fail('command-failed', 'git diff failed')),
  };
}

test('the commit’s own marker proves it', () => {
  const verdict = proveLocalGate(CODE, probe({ markers: new Set([CODE]), subject: 'fix: x' }));
  assert.deepEqual(verdict, { kind: 'proven', detail: 'cccccccc: valid: tree of cccc' });
});

test('a version bump is proven by its parent, only when the diff is version files', () => {
  assert.equal(proveLocalGate(BUMP, probe({ markers: new Set([CODE]) })).kind, 'proven');
  const code = proveLocalGate(BUMP, probe({ markers: new Set([CODE]), paths: ['package.json', 'src/app.ts'] }));
  assert.ok(code.kind === 'missing' && code.reason.includes('changes more than version files (src/app.ts)'));
  const parentRed = proveLocalGate(BUMP, probe({}));
  assert.ok(parentRed.kind === 'missing' && parentRed.reason.includes('the code under bump bbbbbbbb'));
});

test('missing: an ordinary commit without a marker, a commit this clone lacks, a failed read', () => {
  const plain = proveLocalGate(CODE, probe({ subject: 'feat: something' }));
  assert.ok(plain.kind === 'missing' && plain.reason.includes('has not passed on cccccccc'));
  const absent = proveLocalGate(CODE, probe({ unknown: true, markers: new Set([CODE]) }));
  assert.ok(absent.kind === 'missing' && absent.reason.includes('git fetch'), 'an unknown commit is never proven, even by a stray marker');
  assert.equal(proveLocalGate(BUMP, probe({ subjectFails: true })).kind, 'missing');
  assert.equal(proveLocalGate(BUMP, probe({ markers: new Set([CODE]), parentFails: true })).kind, 'missing');
  assert.equal(proveLocalGate(BUMP, probe({ markers: new Set([CODE]), pathsFail: true })).kind, 'missing');
  // A subject that only looks like a bump is not one.
  assert.equal(proveLocalGate(BUMP, probe({ markers: new Set([CODE]), subject: 'chore(release): version 1.4.25 and a fix' })).kind, 'missing');
});

test('the probe answers are checked', () => {
  assert.throws(() => proveLocalGate('main', probe({})), /Assertion failed: proveLocalGate: a full SHA/);
  const selfParent: LocalGateProbe = { ...probe({ markers: new Set([CODE]) }), parent: () => ok(BUMP) };
  assert.throws(() => proveLocalGate(BUMP, selfParent), /a commit is not its own parent/);
});

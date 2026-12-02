// Goal: pin the outcome guard that closes C-01 — a gate file changed by a tool
// call that named no file (`git checkout -- .`, `git restore .`, `rm -rf
// scripts/policy`). Method: the comparison and the state parser are pure and are
// fed their positive and negative space directly; the snapshot is exercised in a
// throwaway git repository, where every gate pattern gets a file so the pathspec
// list and POLICY_PATTERNS cannot drift apart without a failure. The end-to-end
// hook path (a real call, a real report) is pinned in agentPolicy.test.ts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { isGuardedPath } from '../../../scripts/agent/core.mts';
import {
  changedGuarded,
  clearGuardState,
  guardReport,
  parseGuardState,
  readGuardState,
  rememberGuardSnapshot,
  snapshotGuarded,
  takeGuardSnapshot,
  type GuardSnapshot,
  type GuardState,
} from '../../../scripts/agent/guardState.mts';
import { POLICY_LIMITS } from '../../../scripts/policy/limits.mts';

const digest = (letter: string): string => letter.repeat(64);

function snapshotOf(files: Readonly<Record<string, string>>): GuardSnapshot {
  return { files };
}

// One git repository per test, removed even when an assertion fails.
function withRepository(files: Readonly<Record<string, string>>, run: (root: string) => void): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-guard-'));
  try {
    runGit(root, ['init', '-q']);
    for (const [file, content] of Object.entries(files)) {
      const full = path.join(root, file);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content);
    }
    runGit(root, ['add', '-A']);
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function runGit(root: string, argumentsList: readonly string[]): void {
  const result = spawnSync('git', [...argumentsList], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, `git ${argumentsList.join(' ')}: ${result.stderr}`);
}

// One file per POLICY_PATTERNS shape, plus two files the guard must ignore.
const GATE_FILES = {
  'AGENTS.md': 'agents',
  'CLAUDE.md': 'claude',
  'eslint.config.mjs': 'eslint',
  '.prettierrc.json': '{}',
  '.prettierignore': 'dist',
  'tsconfig.json': '{}',
  'electron/tsconfig.preload.json': '{}',
  'scripts/eslintPlugin/index.mts': 'rule',
  'scripts/policy/scan.mts': 'scan',
  'scripts/agent/core.mts': 'core',
  '.githooks/pre-commit': 'hook',
  '.claude/settings.json': '{}',
  '.codex/hooks.json': '{}',
  '.pi/extensions/stacki-policy/index.ts': 'policy',
  '.github/workflows/check.yml': 'jobs',
  'shared/core/limits.ts': 'limits',
  'shared/style/limits.ts': 'limits',
  'docs/enforcement.md': 'map',
  'src/notGuarded.ts': 'app',
  'docs/other.md': 'prose',
} as const;

test('the snapshot watches every guarded pattern and nothing else', () => {
  withRepository(GATE_FILES, (root) => {
    const snapshot = snapshotGuarded(root);
    const watched = Object.keys(snapshot.files).sort();
    const expected = Object.keys(GATE_FILES)
      .filter((file) => isGuardedPath(file))
      .sort();
    assert.deepEqual(watched, expected);
    // Every digest is a sha256, so a change to any watched file is visible.
    for (const hash of Object.values(snapshot.files)) {
      assert.match(hash, /^[0-9a-f]{64}$/);
    }
  });
});

test('a call that declares nothing reports every kind of gate-file change', () => {
  withRepository(GATE_FILES, (root) => {
    const before = snapshotGuarded(root);
    fs.writeFileSync(path.join(root, 'AGENTS.md'), 'changed');
    fs.rmSync(path.join(root, 'tsconfig.json'));
    fs.writeFileSync(path.join(root, '.pi/new-rule.ts'), 'new');
    const changes = changedGuarded(before, snapshotGuarded(root), []);
    assert.deepEqual(changes, ['.pi/new-rule.ts', 'AGENTS.md', 'tsconfig.json']);
  });
});

test('a declared path is the call’s own edit and is not reported', () => {
  withRepository(GATE_FILES, (root) => {
    const before = snapshotGuarded(root);
    fs.writeFileSync(path.join(root, 'scripts/policy/scan.mts'), 'edited');
    const after = snapshotGuarded(root);
    assert.deepEqual(changedGuarded(before, after, ['scripts/policy/scan.mts']), []);
    // Only the declared path is exempt; a second change still reports.
    fs.writeFileSync(path.join(root, 'AGENTS.md'), 'swept');
    assert.deepEqual(changedGuarded(before, snapshotGuarded(root), ['scripts/policy/scan.mts']), ['AGENTS.md']);
  });
});

test('the comparison is pure and covers add, modify, and delete', () => {
  const before = snapshotOf({ 'AGENTS.md': digest('a'), 'docs/enforcement.md': digest('b') });
  const after = snapshotOf({ 'AGENTS.md': digest('a'), '.pi/x.ts': digest('c') });
  assert.deepEqual(changedGuarded(before, after, []), ['.pi/x.ts', 'docs/enforcement.md']);
  assert.deepEqual(changedGuarded(before, before, []), []);
  assert.deepEqual(changedGuarded(snapshotOf({}), before, []), ['AGENTS.md', 'docs/enforcement.md']);
});

test('the report names each file and says nothing was blocked', () => {
  const report = guardReport(['.pi/x.ts', 'AGENTS.md']);
  assert.match(report, /^stacki: a gate file changed in a call that did not declare it \(observe only; nothing was blocked\):/);
  assert.match(report, /^ {2}\.pi\/x\.ts$/m);
  assert.match(report, /^ {2}AGENTS\.md$/m);
  assert.throws(() => guardReport([]), /Assertion failed: guardReport: there is a change/);
  assert.throws(() => guardReport(['src/app.ts']), /Assertion failed: guardReport: every reported path/);
});

test('a stored snapshot round-trips per session and call, and is bounded', () => {
  withRepository(GATE_FILES, (root) => {
    const snapshot = snapshotGuarded(root);
    rememberGuardSnapshot(root, 'test-session', 'call-1', snapshot);
    assert.deepEqual(readGuardState(root, 'test-session'), { calls: [{ callId: 'call-1', snapshot }] });
    // Taking it removes it: a finished call leaves no state behind.
    assert.deepEqual(takeGuardSnapshot(root, 'test-session', 'call-1'), snapshot);
    assert.equal(takeGuardSnapshot(root, 'test-session', 'call-1'), undefined);
    // The same call id replaces rather than duplicates.
    rememberGuardSnapshot(root, 'test-session', 'call-1', snapshot);
    rememberGuardSnapshot(root, 'test-session', 'call-1', snapshot);
    assert.equal(readGuardState(root, 'test-session').calls.length, 1);
    // More calls than the bound keep the newest ones only.
    for (let index = 0; index < POLICY_LIMITS.guardCallsMax + 5; index += 1) {
      rememberGuardSnapshot(root, 'test-session', `call-${index}`, snapshot);
    }
    const calls = readGuardState(root, 'test-session').calls;
    assert.equal(calls.length, POLICY_LIMITS.guardCallsMax);
    assert.equal(calls.at(-1)?.callId, `call-${POLICY_LIMITS.guardCallsMax + 4}`);
    clearGuardState(root, 'test-session');
    assert.deepEqual(readGuardState(root, 'test-session'), { calls: [] });
  });
});

test('a corrupt state file costs one comparison and does not throw', () => {
  withRepository(GATE_FILES, (root) => {
    const directory = path.join(root, '.git', 'stacki-agent');
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'guard-test-session.json'), '{not json');
    assert.deepEqual(readGuardState(root, 'test-session'), { calls: [] });
  });
});

test('the state parser accepts every written shape and refuses each bad one', () => {
  const good: GuardState = {
    calls: [{ callId: 'call-1:2', snapshot: snapshotOf({ 'AGENTS.md': digest('a') }) }],
  };
  const stored: unknown = JSON.parse(JSON.stringify(good));
  assert.deepEqual(parseGuardState(stored), good);
  const empty: GuardState = { calls: [] };
  // A stored file can hold JSON null; it arrives the way the reader sees it.
  const storedNull: unknown = JSON.parse('null');
  const nullEntry: unknown = JSON.parse('[null]');
  const bad: readonly unknown[] = [
    storedNull,
    'x',
    [],
    { calls: 'x' },
    { calls: nullEntry },
    { calls: [{ callId: '', snapshot: snapshotOf({}) }] },
    { calls: [{ callId: 'a/b', snapshot: snapshotOf({}) }] },
    { calls: [{ callId: 'call-1', snapshot: snapshotOf({ 'src/app.ts': digest('a') }) }] },
    { calls: [{ callId: 'call-1', snapshot: snapshotOf({ 'AGENTS.md': 'short' }) }] },
    { calls: [{ callId: 'call-1', snapshot: snapshotOf({ 'AGENTS.md': digest('a'), 'docs/enforcement.md': 'short' }) }] },
  ];
  for (const input of bad) {
    assert.deepEqual(parseGuardState(input), empty, JSON.stringify(input));
  }
  // One bad entry drops that entry, not the whole state.
  assert.deepEqual(
    parseGuardState({
      calls: [nullEntry, { callId: 'call-2', snapshot: snapshotOf({ 'AGENTS.md': digest('b') }) }],
    }),
    { calls: [{ callId: 'call-2', snapshot: snapshotOf({ 'AGENTS.md': digest('b') }) }] },
  );
});

test('the parser bounds the call count and the files per call', () => {
  const call = { callId: 'call-1', snapshot: snapshotOf({ 'AGENTS.md': digest('a') }) };
  const many = parseGuardState({ calls: Array.from({ length: POLICY_LIMITS.guardCallsMax + 7 }, () => call) });
  assert.equal(many.calls.length, POLICY_LIMITS.guardCallsMax);
  const files: Record<string, string> = {};
  for (let index = 0; index <= POLICY_LIMITS.guardedFilesMax; index += 1) {
    files[`scripts/policy/file-${index}.mts`] = digest('a');
  }
  assert.deepEqual(parseGuardState({ calls: [{ callId: 'call-1', snapshot: { files } }] }), { calls: [] });
});

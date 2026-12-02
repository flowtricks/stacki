// The outcome guard (corrections.md C-01): a tool call can change a gate file
// without naming one — `git checkout -- .`, `git restore .`, `rm -rf
// scripts/policy` — and the command check (core.mts) reads names, so it has
// nothing to read. This module judges the outcome instead: hash every gate file
// before the call, hash them again after, and report the ones that changed when
// the call did not declare them.
//
// Observe only (dx-plan.md A0a): the report is printed, never blocked, so two
// days of sessions can show whether it has false positives. A0b turns the same
// comparison into a prompt.
//
// A snapshot is kept per session and tool call inside the git directory, for the
// same reason the stop state is (stopState.mts): per clone and per worktree,
// never tracked, never seen by tools that walk the working tree.
//
// What this is not: it cannot see a change made and reverted inside one call,
// and a corrupt state file costs one call its comparison. The hooks are guard
// rails; CI remains the gate that cannot be talked around (dx-plan.md §10).

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assert } from '../policy/assert.mts';
import { runChild } from '../policy/child.mts';
import { POLICY_LIMITS } from '../policy/limits.mts';
import { isGuardedPath } from './core.mts';
import { sessionIdIsSafe, sessionStateDirectory } from './stopState.mts';

export interface GuardSnapshot {
  // Repository-relative path → sha256 of its content. An absent file has no key.
  readonly files: Readonly<Record<string, string>>;
}

export interface GuardCall {
  readonly callId: string;
  readonly snapshot: GuardSnapshot;
}

export interface GuardState {
  readonly calls: readonly GuardCall[];
}

const EMPTY: GuardState = { calls: [] };
const DIGEST = /^[0-9a-f]{64}$/;
const CALL_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const FILE_NAME_CHARS_MAX = 1_024;

// The pathspecs `git ls-files` needs to list the gate files without walking the
// whole index through JavaScript. They must cover POLICY_PATTERNS exactly; the
// snapshot test creates one file per pattern and fails if one is missed, so the
// two lists cannot drift apart unnoticed.
const GUARDED_PATHSPECS = [
  'AGENTS.md',
  'CLAUDE.md',
  'eslint.config.mjs',
  '.prettierrc.json',
  '.prettierignore',
  ':(glob)**/tsconfig*.json',
  'scripts/eslintPlugin',
  'scripts/policy',
  'scripts/agent',
  '.githooks',
  '.claude/settings.json',
  '.codex',
  '.pi',
  '.github/workflows',
  ':(glob)shared/**/limits.ts',
  'docs/enforcement.md',
] as const;

// Hashes of every gate file that exists, read in one git call.
export function snapshotGuarded(root: string): GuardSnapshot {
  assert(path.isAbsolute(root), 'snapshotGuarded: the root is absolute');
  const listed = runChild('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...GUARDED_PATHSPECS], {
    cwd: root,
  });
  assert(listed.status === 0, `snapshotGuarded: git could not list the gate files: ${listed.stderr}`);
  const files = [...new Set(listed.stdout.split('\0'))].filter((file) => file.length > 0 && isGuardedPath(file)).sort();
  assert(files.length <= POLICY_LIMITS.guardedFilesMax, 'snapshotGuarded: the guarded file limit is exceeded');
  const hashes: Record<string, string> = {};
  for (const file of files) {
    // A file that vanished between the listing and the read is absent, which is
    // itself a change the comparison reports.
    const hash = fileHash(root, file);
    if (hash !== undefined) {
      hashes[file] = hash;
    }
  }
  return { files: hashes };
}

// The gate files whose content differs between two snapshots, excluding the
// paths the call declared (an edit tool declares its file; a shell declares
// nothing). Sorted so the report is stable. Pure, so the comparison is tested
// without a repository.
export function changedGuarded(before: GuardSnapshot, after: GuardSnapshot, declaredPaths: readonly string[]): readonly string[] {
  assert(before.files !== undefined, 'changedGuarded: the before snapshot has files');
  assert(after.files !== undefined, 'changedGuarded: the after snapshot has files');
  const declared = new Set(declaredPaths);
  const changed: string[] = [];
  for (const file of new Set([...Object.keys(before.files), ...Object.keys(after.files)])) {
    if (declared.has(file)) {
      continue;
    }
    if (before.files[file] !== after.files[file]) {
      changed.push(file);
    }
  }
  return changed.sort();
}

export function guardReport(changed: readonly string[]): string {
  assert(changed.length > 0, 'guardReport: there is a change to report');
  assert(
    changed.every((file) => isGuardedPath(file)),
    'guardReport: every reported path is a gate file',
  );
  const shown = changed.slice(0, POLICY_LIMITS.violationsPrintedMax);
  const hidden = changed.length - shown.length;
  const lines = shown.map((file) => `  ${file}`);
  if (hidden > 0) {
    lines.push(`  … and ${hidden} more`);
  }
  return [
    'stacki: a gate file changed in a call that did not declare it (observe only; nothing was blocked):',
    ...lines,
    'Review the change before committing.',
  ].join('\n');
}

// Reads the state written by rememberGuardSnapshot; a missing or corrupt file is
// an empty state, so a bad file costs one comparison instead of every tool call.
export function readGuardState(root: string, sessionId: string): GuardState {
  return readGuardStateFile(guardFile(root, sessionId));
}

export function rememberGuardSnapshot(root: string, sessionId: string, callId: string, snapshot: GuardSnapshot): void {
  assert(CALL_ID.test(callId), 'rememberGuardSnapshot: the call id is a safe key');
  assert(Object.keys(snapshot.files).length <= POLICY_LIMITS.guardedFilesMax, 'rememberGuardSnapshot: file limit exceeded');
  const file = guardFile(root, sessionId);
  const calls = readGuardStateFile(file).calls.filter((call) => call.callId !== callId);
  calls.push({ callId, snapshot });
  writeGuardStateFile(file, { calls: calls.slice(Math.max(0, calls.length - POLICY_LIMITS.guardCallsMax)) });
}

// Removes and returns the snapshot taken before this call, so a completed call
// leaves no state behind.
export function takeGuardSnapshot(root: string, sessionId: string, callId: string): GuardSnapshot | undefined {
  assert(CALL_ID.test(callId), 'takeGuardSnapshot: the call id is a safe key');
  const file = guardFile(root, sessionId);
  const state = readGuardStateFile(file);
  const call = state.calls.find((candidate) => candidate.callId === callId);
  if (call === undefined) {
    return undefined;
  }
  writeGuardStateFile(file, { calls: state.calls.filter((candidate) => candidate.callId !== callId) });
  return call.snapshot;
}

export function clearGuardState(root: string, sessionId: string): void {
  fs.rmSync(guardFile(root, sessionId), { force: true });
}

// Boundary parser: the state file is JSON on disk, so it is unknown until each
// field is checked. Entries with any bad field are dropped rather than trusted.
export function parseGuardState(input: unknown): GuardState {
  if (typeof input !== 'object' || input === null) {
    return EMPTY;
  }
  const raw: unknown = Reflect.get(input, 'calls');
  if (!Array.isArray(raw)) {
    return EMPTY;
  }
  const calls: GuardCall[] = [];
  for (const entry of raw) {
    if (calls.length >= POLICY_LIMITS.guardCallsMax) {
      break;
    }
    const call = parseGuardCall(entry);
    if (call !== undefined) {
      calls.push(call);
    }
  }
  return { calls };
}

function parseGuardCall(input: unknown): GuardCall | undefined {
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const callId: unknown = Reflect.get(input, 'callId');
  if (typeof callId !== 'string' || !CALL_ID.test(callId)) {
    return undefined;
  }
  const rawSnapshot: unknown = Reflect.get(input, 'snapshot');
  if (typeof rawSnapshot !== 'object' || rawSnapshot === null) {
    return undefined;
  }
  const rawFiles: unknown = Reflect.get(rawSnapshot, 'files');
  if (typeof rawFiles !== 'object' || rawFiles === null || Array.isArray(rawFiles)) {
    return undefined;
  }
  const names = Object.keys(rawFiles);
  if (names.length > POLICY_LIMITS.guardedFilesMax) {
    return undefined;
  }
  const files: Record<string, string> = {};
  for (const name of names) {
    // Validated before isGuardedPath, whose assertions must not be reachable
    // from a corrupt file.
    if (name.length === 0 || name.length > FILE_NAME_CHARS_MAX || name.includes('\\')) {
      return undefined;
    }
    if (!isGuardedPath(name)) {
      return undefined;
    }
    const digest: unknown = Reflect.get(rawFiles, name);
    if (typeof digest !== 'string' || !DIGEST.test(digest)) {
      return undefined;
    }
    files[name] = digest;
  }
  return { callId, snapshot: { files } };
}

function fileHash(root: string, file: string): string | undefined {
  assert(!file.startsWith('/'), 'fileHash: the path is repository-relative');
  try {
    return createHash('sha256')
      .update(fs.readFileSync(path.join(root, file)))
      .digest('hex');
  } catch (error: unknown) {
    if (isMissingFile(error)) {
      return undefined;
    }
    throw error;
  }
}

function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && Reflect.get(error, 'code') === 'ENOENT';
}

function readGuardStateFile(file: string): GuardState {
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (error: unknown) {
    if (isMissingFile(error)) {
      return EMPTY;
    }
    throw error;
  }
  assert(raw.length <= POLICY_LIMITS.fileBytesMax, 'readGuardState: the state file exceeds the size limit');
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    // A corrupt file costs at most one call's comparison; the next pre-tool
    // writes a fresh snapshot over it.
    return EMPTY;
  }
  return parseGuardState(input);
}

function writeGuardStateFile(file: string, state: GuardState): void {
  assert(state.calls.length <= POLICY_LIMITS.guardCallsMax, 'writeGuardState: the call limit is exceeded');
  for (const call of state.calls) {
    assert(CALL_ID.test(call.callId), 'writeGuardState: every call id is a safe key');
    assert(Object.keys(call.snapshot.files).length <= POLICY_LIMITS.guardedFilesMax, 'writeGuardState: the file limit is exceeded');
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(state)}\n`);
  // Paired with the reader: what was written reads back as the same state.
  assert(JSON.stringify(readGuardStateFile(file)) === JSON.stringify(state), 'writeGuardState: the state did not persist');
}

function guardFile(root: string, sessionId: string): string {
  assert(sessionIdIsSafe(sessionId), 'guard-state: the session id is a safe file name');
  assert(path.isAbsolute(root), 'guard-state: the root is absolute');
  return path.join(sessionStateDirectory(root), `guard-${sessionId}.json`);
}

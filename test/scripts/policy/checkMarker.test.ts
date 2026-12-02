// Goal: pin the idle-stop marker (dx-plan.md A1). A clean checkout whose check
// passed at the same HEAD with the same toolchain is not checked again; any of
// HEAD, the lockfile, the runtime, or dist's presence changing must send the
// caller back to a full check.
// Method: the decision and the parser are pure and fed their positive and
// negative space; the store is exercised in a throwaway directory, including a
// corrupt file, so a damaged cache reads as no cache rather than as a pass.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { canSkipCheck, parseCheckMarker, readCheckMarker, toolDigest, writeCheckMarker } from '../../../scripts/policy/checkMarker.mts';

const HEAD = 'a'.repeat(40);
const OTHER_HEAD = 'c'.repeat(40);
const TOOLS = 'b'.repeat(64);

function withTemporaryDirectory(run: (root: string) => void): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-marker-'));
  try {
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('the fast path needs the same head, the same tools, and a present dist', () => {
  assert.equal(canSkipCheck({ head: HEAD, tools: TOOLS }, HEAD, TOOLS, []), true);
  assert.equal(canSkipCheck(undefined, HEAD, TOOLS, []), false);
  assert.equal(canSkipCheck({ head: OTHER_HEAD, tools: TOOLS }, HEAD, TOOLS, []), false);
  assert.equal(canSkipCheck({ head: HEAD, tools: 'd'.repeat(64) }, HEAD, TOOLS, []), false);
  assert.equal(canSkipCheck({ head: HEAD, tools: TOOLS }, HEAD, TOOLS, ['shared']), false);
  assert.throws(() => canSkipCheck({ head: HEAD, tools: TOOLS }, 'short', TOOLS, []), /Assertion failed: canSkipCheck/);
  assert.throws(() => canSkipCheck({ head: HEAD, tools: TOOLS }, HEAD, 'short', []), /Assertion failed: canSkipCheck/);
});

test('the marker parses its written shape and refuses every bad one', () => {
  assert.deepEqual(parseCheckMarker({ head: HEAD, tools: TOOLS }), { head: HEAD, tools: TOOLS });
  assert.deepEqual(parseCheckMarker({ head: 'e'.repeat(64), tools: TOOLS }), { head: 'e'.repeat(64), tools: TOOLS });
  const storedNull: unknown = JSON.parse('null');
  for (const input of [storedNull, 'x', [], {}, { head: HEAD }, { head: 'short', tools: TOOLS }, { head: HEAD, tools: 'short' }]) {
    assert.equal(parseCheckMarker(input), undefined, JSON.stringify(input));
  }
});

test('the marker round-trips, and a corrupt or missing file is no marker', () => {
  withTemporaryDirectory((root) => {
    assert.equal(readCheckMarker(root), undefined);
    writeCheckMarker(root, { head: HEAD, tools: TOOLS });
    assert.deepEqual(readCheckMarker(root), { head: HEAD, tools: TOOLS });
    const file = path.join(root, 'node_modules', '.cache', 'stacki', 'check-marker.json');
    fs.writeFileSync(file, '{not json');
    assert.equal(readCheckMarker(root), undefined);
    fs.writeFileSync(file, JSON.stringify({ head: HEAD, tools: 'not a digest' }));
    assert.equal(readCheckMarker(root), undefined);
    assert.throws(() => writeCheckMarker(root, { head: 'short', tools: TOOLS }), /Assertion failed: writeCheckMarker/);
  });
});

test('the tool digest follows the lockfile and is absent without one', () => {
  withTemporaryDirectory((root) => {
    assert.equal(toolDigest(root), undefined);
    fs.writeFileSync(path.join(root, 'package-lock.json'), '{"lockfileVersion":3}\n');
    const first = toolDigest(root);
    assert.match(first ?? '', /^[0-9a-f]{64}$/);
    fs.writeFileSync(path.join(root, 'package-lock.json'), '{"lockfileVersion":3,"changed":true}\n');
    const second = toolDigest(root);
    assert.notEqual(first, second);
  });
});

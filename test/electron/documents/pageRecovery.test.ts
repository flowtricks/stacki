// Goal: a recovery copy (electron/documents/pageRecovery.ts) holds the page's exact bytes in the
// project's `.stacki/io/recovery/`, which the watcher and git leave alone, and the folder stays
// inside its bounds: a few copies per page, a fixed number in all, the oldest dropped first.
// Method: the real writer on a temporary project (package.json marks its root), at fixed times.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { PAGE_RECOVERY_LIMITS, keepRecoveryCopy, recoveryDirectoryOf } from '#dist/electron/documents/pageRecovery.js';

function project(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-recovery-'));
  fs.writeFileSync(path.join(root, 'package.json'), '{}');
  fs.mkdirSync(path.join(root, 'src', 'pages'), { recursive: true });
  return root;
}

test('a copy keeps the exact bytes under .stacki/io/recovery, named for the page and the time', () => {
  const root = project();
  try {
    const page = path.join(root, 'src', 'pages', 'index.astro');
    const bytes = new TextEncoder().encode('---\nconst a = 1;\n---\n<p>é</p>\n');
    const kept = keepRecoveryCopy(page, bytes, new Date('2026-12-02T08:59:43.000Z'));
    assert.ok(kept.ok);
    if (kept.ok) {
      assert.equal(path.dirname(kept.value), path.join(root, '.stacki', 'io', 'recovery'));
      assert.equal(path.basename(kept.value), 'src__pages__index.astro.2026-12-02T08-59-43-000Z.recovered');
      assert.deepEqual(new Uint8Array(fs.readFileSync(kept.value)), bytes);
    }
    assert.equal(recoveryDirectoryOf(page), path.join(root, '.stacki', 'io', 'recovery'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the folder is bounded per page and in all, the oldest copies dropped first', () => {
  const root = project();
  try {
    const bytes = new TextEncoder().encode('<p>x</p>\n');
    const at = (minute: number): Date => new Date(Date.UTC(2026, 11, 2, 8, 0, 0) + minute * 60_000);
    const home = path.join(root, 'src', 'pages', 'index.astro');
    for (let minute = 0; minute < PAGE_RECOVERY_LIMITS.copiesPerFileMax + 3; minute++) {
      assert.ok(keepRecoveryCopy(home, bytes, at(minute)).ok);
    }
    const own = fs.readdirSync(recoveryDirectoryOf(home));
    assert.equal(own.length, PAGE_RECOVERY_LIMITS.copiesPerFileMax);
    assert.ok(!own.some((name) => name.includes('T08-00-00')), 'the oldest copy went first');
    for (let index = 0; index < PAGE_RECOVERY_LIMITS.copiesMax + 5; index++) {
      assert.ok(keepRecoveryCopy(path.join(root, 'src', 'pages', `p${index}.astro`), bytes, at(100 + index)).ok);
    }
    assert.equal(fs.readdirSync(recoveryDirectoryOf(home)).length, PAGE_RECOVERY_LIMITS.copiesMax);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a copy that cannot be made is a value, never a throw', () => {
  const root = project();
  try {
    // A file where the folder should be: the copy fails and says so.
    fs.mkdirSync(path.join(root, '.stacki', 'io'), { recursive: true });
    fs.writeFileSync(path.join(root, '.stacki', 'io', 'recovery'), 'not a folder');
    const kept = keepRecoveryCopy(path.join(root, 'src', 'pages', 'index.astro'), new Uint8Array([60]));
    assert.equal(kept.ok, false);
    assert.throws(() => keepRecoveryCopy(path.join(root, 'src', 'pages', 'index.astro'), new Uint8Array([])), /Assertion failed/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

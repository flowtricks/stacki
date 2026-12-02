// Goal: a save whose rename is refused because another program holds the file
// (Windows: a virus scanner, a sync client, a reader) is retried a bounded number
// of times and then succeeds, without giving up any of the write protocol's
// promises: the retry stops at its bound with a plain sentence, never renames over
// a file someone else changed meanwhile, keeps other Stacki writers out with the
// lock for the whole wait, and never leaves a temporary or lock file behind
// (electron/documents/replaceRetry.ts, atomicWrite.ts).
// Method: real files in a temporary directory, with a stand-in for fs.renameSync
// that fails the first N renames with the code a held file reports. The module
// calls the shared `fs` object, so wrapping one function reaches it, and no
// Windows machine is needed. Primitive-level tests record the pauses through the
// module's seam; actor-level tests use the real host and the real pauses.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { protocolLeftovers, realHost, scratch, sha256 } = require('../../helpers/platformSupport.js');
const { repoPath } = require('../../helpers/sources');
const { measureSpeedFactor } = require('../../helpers/rendererModule')('test/helpers/scaleFixtures.ts');
const { replaceFileAtomic } = require('#dist/electron/documents/atomicWrite.js');
const { isHeldFileCode, RENAME_ATTEMPTS_MAX, RENAME_RETRY_DELAYS_MS } = require('#dist/electron/documents/replaceRetry.js');

const CHILD = repoPath('test/helpers/platformChild.js');

function codeError(code) {
  return Object.assign(new Error(`${code}: resource busy or locked, rename`), { code });
}

// Replace fs.renameSync while `run` runs: the first `failures` calls throw `code`
// (and call `during` first, when given); later calls rename for real.
function withHeldRenames({ failures, code = 'EBUSY', during = () => {} }, run) {
  const original = fs.renameSync;
  const calls = { count: 0 };
  fs.renameSync = (...argumentsList) => {
    // Only the save's own rename is held; the lock protocol's renames pass through.
    if (!path.basename(String(argumentsList[0])).startsWith('.stacki-write-')) {
      return original(...argumentsList);
    }
    calls.count += 1;
    if (calls.count <= failures) {
      during(calls.count);
      throw codeError(code);
    }
    return original(...argumentsList);
  };
  try {
    return run(calls);
  } finally {
    fs.renameSync = original;
  }
}

function recordingSeams(platform = process.platform) {
  const pauses = [];
  return { pauses, seams: { platform, pause: (milliseconds) => pauses.push(milliseconds) } };
}

test('the bound is six attempts and 620 ms of pauses', () => {
  assert.equal(RENAME_ATTEMPTS_MAX, 6);
  assert.deepEqual([...RENAME_RETRY_DELAYS_MS], [20, 40, 80, 160, 320]);
  assert.equal(
    RENAME_RETRY_DELAYS_MS.reduce((sum, delay) => sum + delay, 0),
    620,
  );
});

test('a held file is EBUSY anywhere, and EPERM or EACCES only on Windows', () => {
  for (const platform of ['win32', 'darwin', 'linux']) {
    assert.equal(isHeldFileCode('EBUSY', platform), true, platform);
    assert.equal(isHeldFileCode('ENOSPC', platform), false, platform);
    assert.equal(isHeldFileCode('EXDEV', platform), false, platform);
    assert.equal(isHeldFileCode(undefined, platform), false, platform);
  }
  assert.equal(isHeldFileCode('EPERM', 'win32'), true);
  assert.equal(isHeldFileCode('EACCES', 'win32'), true);
  assert.equal(isHeldFileCode('EPERM', 'darwin'), false, 'a real permission failure elsewhere');
  assert.equal(isHeldFileCode('EACCES', 'linux'), false, 'a real permission failure elsewhere');
});

test('a rename refused while the file is held succeeds on a retry', async () => {
  await scratch(os.tmpdir(), (root) => {
    const file = path.join(root, 'page.astro');
    fs.writeFileSync(file, 'old\n');
    for (const failures of [1, 3, RENAME_ATTEMPTS_MAX - 1]) {
      fs.writeFileSync(file, 'old\n');
      const { pauses, seams } = recordingSeams();
      const result = withHeldRenames({ failures }, (calls) => {
        const replaced = replaceFileAtomic(file, Buffer.from(`new ${failures}\n`), seams);
        assert.equal(calls.count, failures + 1, 'one more attempt than refusals');
        return replaced;
      });
      assert.deepEqual(result, { ok: true, value: undefined }, `after ${failures} refusals`);
      assert.equal(fs.readFileSync(file, 'utf8'), `new ${failures}\n`);
      assert.deepEqual(pauses, RENAME_RETRY_DELAYS_MS.slice(0, failures), 'a growing pause before each retry');
      assert.deepEqual(protocolLeftovers(root), [], 'no temporary file is left');
    }
  });
});

test('a hold that outlasts the bound stops, in plain words, with the file untouched', async () => {
  await scratch(os.tmpdir(), (root) => {
    const file = path.join(root, 'page.astro');
    fs.writeFileSync(file, 'old\n');
    for (const [platform, code] of [
      ['darwin', 'EBUSY'],
      ['win32', 'EPERM'],
      ['win32', 'EACCES'],
    ]) {
      const { pauses, seams } = recordingSeams(platform);
      const result = withHeldRenames({ failures: Number.MAX_SAFE_INTEGER, code }, (calls) => {
        const replaced = replaceFileAtomic(file, Buffer.from('new\n'), seams);
        assert.equal(calls.count, RENAME_ATTEMPTS_MAX, 'never more than the bound');
        return replaced;
      });
      assert.equal(result.ok, false);
      assert.equal(result.error.code, 'filesystem');
      assert.equal(result.error.message, 'Another program is using page.astro. Try again in a moment.');
      assert.doesNotMatch(result.error.message, /EBUSY|EPERM|EACCES/, 'no system code in the sentence');
      assert.deepEqual(pauses, [...RENAME_RETRY_DELAYS_MS]);
      assert.equal(fs.readFileSync(file, 'utf8'), 'old\n', 'the target is untouched');
      assert.deepEqual(protocolLeftovers(root), [], 'no temporary file is left');
    }
  });
});

test('a failure that is not a hold is not retried', async () => {
  await scratch(os.tmpdir(), (root) => {
    const file = path.join(root, 'page.astro');
    fs.writeFileSync(file, 'old\n');
    for (const [platform, code] of [
      ['darwin', 'EPERM'],
      ['linux', 'EACCES'],
      ['win32', 'ENOSPC'],
    ]) {
      const { pauses, seams } = recordingSeams(platform);
      const result = withHeldRenames({ failures: 1, code }, (calls) => {
        const replaced = replaceFileAtomic(file, Buffer.from('new\n'), seams);
        assert.equal(calls.count, 1, `${code} on ${platform} is tried once`);
        return replaced;
      });
      assert.equal(result.ok, false);
      assert.match(result.error.message, new RegExp(code), 'a real failure keeps its reason');
      assert.deepEqual(pauses, []);
      assert.equal(fs.readFileSync(file, 'utf8'), 'old\n');
      assert.deepEqual(protocolLeftovers(root), []);
    }
  });
});

test('a file changed by someone else during the wait is never overwritten', async () => {
  await scratch(os.tmpdir(), (root) => {
    const file = path.join(root, 'page.astro');
    fs.writeFileSync(file, 'old\n');
    const { pauses, seams } = recordingSeams();
    const during = () => fs.writeFileSync(file, 'theirs, written while ours waited\n');
    const result = withHeldRenames({ failures: 1, during }, (calls) => {
      const replaced = replaceFileAtomic(file, Buffer.from('ours\n'), seams);
      assert.equal(calls.count, 1, 'no rename after the change was seen');
      return replaced;
    });
    assert.equal(result.ok, false);
    assert.match(result.error.message, /page\.astro changed in another program while saving/);
    assert.deepEqual(pauses, [RENAME_RETRY_DELAYS_MS[0]]);
    assert.equal(fs.readFileSync(file, 'utf8'), 'theirs, written while ours waited\n', 'their bytes stand');
    assert.deepEqual(protocolLeftovers(root), []);
  });
});

test('through the actor: a held save applies on a retry, and the lock keeps other writers out meanwhile', async () => {
  await scratch(os.tmpdir(), (root) => {
    const file = path.join(root, 'page.astro');
    fs.writeFileSync(file, 'old\n');
    const documents = realHost();
    // Another Stacki, as a real second process, tries to save while this save waits.
    const competing = [];
    const during = () => {
      const child = spawnSync(process.execPath, [CHILD, JSON.stringify({ mode: 'cooperate', file, id: 'other', rounds: 1 })], {
        encoding: 'utf8',
        timeout: 20_000,
      });
      assert.equal(child.status, 0, child.stderr);
      competing.push(
        ...child.stdout
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line)),
      );
    };
    const report = withHeldRenames({ failures: 2, during }, () => documents.writeText(file, 'new\n', sha256('old\n')));
    assert.equal(report.tag, 'applied', JSON.stringify(report));
    assert.equal(report.checksum, sha256('new\n'), 'the actor verified the bytes it wrote');
    assert.equal(fs.readFileSync(file, 'utf8'), 'new\n', 'only this save landed');
    assert.equal(competing.length, 2);
    for (const refused of competing) {
      assert.notEqual(refused.tag, 'applied', `the other writer is kept out by the lock: ${JSON.stringify(refused)}`);
    }
    assert.deepEqual(protocolLeftovers(root), [], 'no temporary or lock file is left');
  });
});

test('through the actor: a hold that outlasts the bound is refused whole, and the next save applies', async () => {
  await scratch(os.tmpdir(), (root) => {
    const file = path.join(root, 'page.astro');
    fs.writeFileSync(file, 'old\n');
    const documents = realHost();
    const startedMs = Date.now();
    const report = withHeldRenames({ failures: Number.MAX_SAFE_INTEGER }, (calls) => {
      const refused = documents.writeText(file, 'new\n', sha256('old\n'));
      assert.equal(calls.count, RENAME_ATTEMPTS_MAX);
      return refused;
    });
    const waitedMs = Date.now() - startedMs;
    // The pauses are the module's own schedule; past it, only the six attempts' own work, which a slower machine is
    // given in proportion (scaleFixtures.ts).
    const pausesMs = RENAME_RETRY_DELAYS_MS.reduce((total, delayMs) => total + delayMs, 0);
    const waitedMsBound = pausesMs + Math.round(1_000 * measureSpeedFactor());
    assert.ok(waitedMs >= 600, `the pauses were real (${waitedMs} ms)`);
    assert.ok(waitedMs <= waitedMsBound, `the wait is bounded (${waitedMs} ms, bound ${waitedMsBound} ms)`);
    assert.equal(report.tag, 'rejected');
    assert.equal(report.reason, 'write-failed');
    assert.equal(report.message, 'Another program is using page.astro. Try again in a moment.');
    assert.equal(fs.readFileSync(file, 'utf8'), 'old\n');
    assert.deepEqual(protocolLeftovers(root), [], 'no temporary or lock file is left');
    const again = documents.writeText(file, 'new\n', sha256('old\n'));
    assert.equal(again.tag, 'applied', 'released, the same save goes through');
  });
});

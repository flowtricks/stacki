// Counting the uncommitted work's changed lines, for the reminder to commit (electron/git/gitHistory.ts, read by git:info).
//
//   node test/electron/git/changedLines.test.js
//
// Goal: the count is lines added plus lines deleted across every file, tracked or new, and it is bounded in every
// direction: a binary file counts as zero lines, a huge file or a crowd of new files is read only up to the limits in
// MAIN_LIMITS, a number past the cap is the cap, and anything git prints that is not a count fails loudly instead of
// producing a plausible wrong number. A failure of the read as a whole is "not counted" (undefined), never zero.
// Methodology: the pure parsers first, on hand-written output, then real repositories (staged, unstaged, new, binary,
// huge, before the first commit, in a subfolder, ignored and generated) with the same git runner shape the app uses.
// No timing is involved.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const loadRenderer = require('../../helpers/rendererModule');

const { parseNumstat, countTextLines, readChangedLines } = loadRenderer('electron/git/gitHistory.ts');
const { MAIN_LIMITS } = loadRenderer('electron/lib/mainLimits.ts');

const git = (cwd, args) =>
  new Promise((resolve, reject) => {
    execFile('git', args, { cwd, maxBuffer: 1 << 24 }, (error, stdout, stderr) => {
      if (error) {
        error.stdout = String(stdout);
        error.stderr = String(stderr);
        reject(error);
      } else {
        resolve({ stdout: String(stdout), stderr: String(stderr) });
      }
    });
  });
const sh = async (directory, ...args) => (await git(directory, args)).stdout.trim();

async function repository(context, name) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), `stacki-lines-${name}-`));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  await sh(directory, 'init', '-q', '-b', 'main', '.');
  await sh(directory, 'config', 'user.email', 'tim@example.com');
  await sh(directory, 'config', 'user.name', 'Tim Ricks');
  return directory;
}
const write = (directory, file, body) => {
  fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
  fs.writeFileSync(path.join(directory, file), body);
};
const linesOf = (count) => Array.from({ length: count }, (_, index) => `line ${index}\n`).join('');
const commitAll = async (directory) => {
  await sh(directory, 'add', '-A');
  await sh(directory, 'commit', '-qm', 'base');
};

test('numstat output is summed, binary counts zero, and the bounds hold', () => {
  assert.equal(parseNumstat('', 10), 0);
  assert.equal(parseNumstat('3\t1\tsrc/a.astro\0', 10), 4, 'added plus deleted');
  // NUL is written \x00 where a digit follows, since "\0" and a digit read as an octal escape.
  assert.equal(parseNumstat('3\t1\ta.astro\x00120\t0\tb.css\x00', 10), 124, 'across files');
  assert.equal(parseNumstat('-\t-\tpublic/logo.png\0', 10), 0, 'binary: no lines');
  assert.equal(parseNumstat('-\t-\tlogo.png\x005\t5\ta.astro\x00', 10), 10, 'binary beside text');
  assert.equal(parseNumstat('1\t1\ta\0'.repeat(5), 3), 6, 'only the first files are read: a lower bound');
  assert.equal(parseNumstat(`${MAIN_LIMITS.changedLinesMax}\t9\ta\0`, 10), MAIN_LIMITS.changedLinesMax, 'a number at the cap is the cap');
  assert.equal(parseNumstat(`99999999999999999999\t0\ta\0`, 10), MAIN_LIMITS.changedLinesMax, 'a number past the cap is the cap, never unsafe');
  assert.equal(parseNumstat(`${MAIN_LIMITS.changedLinesMax - 1}\t0\ta\0`, 10), MAIN_LIMITS.changedLinesMax - 1, 'one short of the cap stays exact');
  for (const bad of ['garbage\0', '1\t1\0', 'x\t1\ta\0', '-1\t1\ta\0', '1.5\t1\ta\0', '1 1 a\0']) {
    assert.throws(() => parseNumstat(bad, 10), /Git returned an unreadable line count/, `refuses ${JSON.stringify(bad)}`);
  }
  assert.throws(() => parseNumstat('', 0), /parseNumstat: the file bound is positive/);
  assert.throws(() => parseNumstat('', 1.5), /parseNumstat: the file bound is an integer/);
});

test('a new file counts its text lines, and binary counts none', () => {
  const bytes = (text) => new TextEncoder().encode(text);
  assert.equal(countTextLines(bytes('')), 0);
  assert.equal(countTextLines(bytes('one\n')), 1);
  assert.equal(countTextLines(bytes('one\ntwo')), 2, 'a last line without a newline still counts');
  assert.equal(countTextLines(bytes('\n\n\n')), 3);
  assert.equal(countTextLines(new Uint8Array([104, 105, 0, 10, 10])), 0, 'a NUL byte makes it binary');
});

test('tracked changes, staged or not, and new files add up', async (context) => {
  const directory = await repository(context, 'sum');
  write(directory, 'src/a.astro', linesOf(10));
  write(directory, 'src/b.astro', linesOf(10));
  await commitAll(directory);
  const runner = git;
  assert.equal(await readChangedLines(runner, directory, { born: true }), 0, 'nothing changed');
  write(directory, 'src/a.astro', linesOf(10) + linesOf(5)); // 5 added, unstaged
  write(directory, 'src/b.astro', linesOf(8)); // 2 deleted, staged
  await sh(directory, 'add', 'src/b.astro');
  write(directory, 'src/new.astro', linesOf(7)); // 7 new, untracked
  assert.equal(await readChangedLines(runner, directory, { born: true }), 5 + 2 + 7);
});

test('binary files, new or tracked, count as zero lines', async (context) => {
  const directory = await repository(context, 'binary');
  write(directory, 'public/old.png', Buffer.from([137, 80, 78, 71, 0, 1, 2, 3]));
  await commitAll(directory);
  write(directory, 'public/old.png', Buffer.from([137, 80, 78, 71, 0, 9, 9, 9, 9]));
  write(directory, 'public/new.png', Buffer.from([0, 0, 0, 1, 10, 10, 10]));
  write(directory, 'src/a.astro', linesOf(3));
  assert.equal(await readChangedLines(git, directory, { born: true }), 3, 'only the text file counts');
});

test('a huge new file and a crowd of new files are read only up to the limits', async (context) => {
  const directory = await repository(context, 'limits');
  write(directory, 'src/base.astro', 'x\n');
  await commitAll(directory);
  const huge = 'a line of ordinary text\n'.repeat(Math.ceil((MAIN_LIMITS.changedLinesFileBytesMax * 4) / 24));
  write(directory, 'src/huge.txt', huge);
  const lines = await readChangedLines(git, directory, { born: true });
  const perFile = Math.floor(MAIN_LIMITS.changedLinesFileBytesMax / 24);
  assert.ok(lines >= perFile - 1, `at least what the read covers (${lines})`);
  assert.ok(lines <= Math.ceil(MAIN_LIMITS.changedLinesFileBytesMax / 24) + 1, `no more than the bytes allow (${lines})`);
  // Many small new files: files past the bound add nothing, so the count is a lower bound that stays small.
  fs.rmSync(path.join(directory, 'src/huge.txt'));
  for (let index = 0; index < MAIN_LIMITS.changedLinesNewFilesMax + 25; index += 1) {
    write(directory, `src/many/f${index}.txt`, 'one\ntwo\n');
  }
  assert.equal(await readChangedLines(git, directory, { born: true }), MAIN_LIMITS.changedLinesNewFilesMax * 2, 'the first files only');
});

test('before the first commit, staged and new files count; a link is not followed; outside a repository it is not counted', async (context) => {
  const directory = await repository(context, 'unborn');
  write(directory, 'src/a.astro', linesOf(4));
  write(directory, 'src/b.astro', linesOf(6));
  await sh(directory, 'add', 'src/b.astro');
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-lines-outside-'));
  context.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  write(outside, 'secret.txt', linesOf(500));
  fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(directory, 'src/link.txt'));
  assert.equal(await readChangedLines(git, directory, { born: false }), 10, 'the staged file and the new one; the link adds nothing');
  assert.equal(await readChangedLines(git, outside, { born: true }), undefined, 'a failed read is not counted, never zero');
});

test('a project inside a larger repository counts only its own folder', async (context) => {
  const directory = await repository(context, 'subfolder');
  write(directory, 'site/src/a.astro', linesOf(2));
  write(directory, 'other/b.astro', linesOf(2));
  await commitAll(directory);
  write(directory, 'site/src/a.astro', linesOf(5));
  write(directory, 'other/b.astro', linesOf(50));
  write(directory, 'other/new.txt', linesOf(50));
  assert.equal(await readChangedLines(git, path.join(directory, 'site'), { born: true }), 3);
});

test('ignored and generated files are neither a change nor a line, so they never light the dot', async (context) => {
  const { ensureExcluded } = loadRenderer('electron/lib/projectExclusions.ts');
  const directory = await repository(context, 'ignored');
  write(directory, '.gitignore', 'dist/\n');
  write(directory, 'src/a.astro', linesOf(2));
  await commitAll(directory);
  assert.equal(ensureExcluded(directory), true, 'the generated folders are excluded, as on opening a project');
  write(directory, '.stacki/preview/page.html', linesOf(400));
  write(directory, 'dist/index.html', linesOf(400));
  // The same status read git:info makes for `dirty` (electron/handlers/gitHandlers.ts).
  assert.equal(await sh(directory, 'status', '--porcelain=v1', '-z', '--', '.'), '', 'nothing to commit: no dot');
  assert.equal(await readChangedLines(git, directory, { born: true }), 0, 'and no lines');
  write(directory, 'src/a.astro', linesOf(3));
  assert.notEqual(await sh(directory, 'status', '--porcelain=v1', '-z', '--', '.'), '', 'one real change: a change');
  assert.equal(await readChangedLines(git, directory, { born: true }), 1, 'one line: the grey dot, not the coloured one');
});

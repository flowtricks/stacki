// Goal: the Files editor compares with exactly what the last commit holds, and with nothing when there is nothing honest
// to compare with: a new or staged file, a repository with no commit, no repository, a folder, a link, a binary file, a
// file past the text bound, and `.git` itself. The text is HEAD's even after the file changed on disk, a project in a
// subfolder of a repository names its files from its own folder, and a name holding pathspec characters is literal.
//
// Method: real git in temporary repositories, run through the reader main uses (electron/git/gitCommittedText.ts), each
// answer passed through the wire parser (shared/ipc/fileExplorer.ts) as the renderer receives it. The size bound and
// malformed git output are checked on hand-written ls-tree records, and the parser on known-good and known-bad shapes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const { committedEntry, readCommittedText } = require('#dist/electron/git/gitCommittedText.js');
const { parseFileCommittedText, FILE_EXPLORER_LIMITS } = require('#dist/shared/ipc/fileExplorer.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const execFileAsync = promisify(execFile);
const environment = { ...process.env, GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' };
const git = (cwd, args) => execFileAsync('git', [...args], { cwd, env: environment, maxBuffer: 64 * 1024 * 1024 });
const run = (cwd, ...args) => execFileSync('git', args, { cwd, env: environment, stdio: 'pipe' });

function temporary(context) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-committed-'));
  context.after(() => removeFolder(folder));
  return folder;
}
function write(root, file, text) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
}
function repository(context) {
  const root = temporary(context);
  run(root, 'init', '-q', '-b', 'main');
  run(root, 'config', 'user.email', 'files@example.test');
  run(root, 'config', 'user.name', 'Files');
  run(root, 'config', 'commit.gpgsign', 'false');
  run(root, 'config', 'core.autocrlf', 'false');
  return root;
}
const commitAll = (root, message) => {
  run(root, 'add', '-A');
  run(root, 'commit', '-qm', message);
};
async function answerFor(project, file) {
  return parseFileCommittedText(structuredClone(await readCommittedText(git, project, file)));
}
const BLOB = 'a'.repeat(40);

test('a changed file answers the text HEAD holds, not the text on disk', async (context) => {
  const root = repository(context);
  write(root, 'src/page.astro', '<h1>Before</h1>\n<p>Kept</p>\n');
  commitAll(root, 'start');
  write(root, 'src/page.astro', '<h1>After</h1>\n<p>Kept</p>\n<p>New</p>\n');
  assert.deepEqual(await answerFor(root, 'src/page.astro'), { kind: 'text', text: '<h1>Before</h1>\n<p>Kept</p>\n' });
  // Staging the change does not move the comparison: it is against the last commit.
  run(root, 'add', '-A');
  assert.deepEqual(await answerFor(root, 'src/page.astro'), { kind: 'text', text: '<h1>Before</h1>\n<p>Kept</p>\n' });
});

test('a project below the repository root names its files from its own folder, spaces and accents included', async (context) => {
  const root = repository(context);
  const project = path.join(root, 'sites', 'my site ü');
  write(project, 'pages/été index.astro', 'committed\n');
  write(root, 'pages/été index.astro', 'the repository root has a file of the same name\n');
  commitAll(root, 'start');
  assert.deepEqual(await answerFor(project, 'pages/été index.astro'), { kind: 'text', text: 'committed\n' });
});

test('a new file, a file only staged and a path HEAD does not hold have nothing to compare with', async (context) => {
  const root = repository(context);
  write(root, 'kept.txt', 'kept\n');
  commitAll(root, 'start');
  write(root, 'untracked.txt', 'new\n');
  write(root, 'staged.txt', 'staged\n');
  run(root, 'add', 'staged.txt');
  assert.deepEqual(await answerFor(root, 'untracked.txt'), { kind: 'none' });
  assert.deepEqual(await answerFor(root, 'staged.txt'), { kind: 'none' });
  assert.deepEqual(await answerFor(root, 'missing/nowhere.txt'), { kind: 'none' });
});

test('no repository, and a repository with no commit yet, answer none', async (context) => {
  const outside = temporary(context);
  write(outside, 'page.astro', 'text\n');
  assert.deepEqual(await answerFor(outside, 'page.astro'), { kind: 'none' });
  const empty = repository(context);
  write(empty, 'page.astro', 'text\n');
  run(empty, 'add', '-A');
  assert.deepEqual(await answerFor(empty, 'page.astro'), { kind: 'none' });
});

test('a folder, a link, a binary file and .git itself have no text to compare with', async (context) => {
  const root = repository(context);
  write(root, 'folder/inside.txt', 'inside\n');
  write(root, 'image.bin', Buffer.from([0x89, 0x50, 0x00, 0x47]));
  if (process.platform !== 'win32') {
    fs.symlinkSync('folder/inside.txt', path.join(root, 'link.txt'));
  }
  commitAll(root, 'start');
  assert.deepEqual(await answerFor(root, 'folder'), { kind: 'none' });
  assert.deepEqual(await answerFor(root, 'image.bin'), { kind: 'none' });
  assert.deepEqual(await answerFor(root, '.git/config'), { kind: 'none' });
  if (process.platform !== 'win32') {
    assert.deepEqual(await answerFor(root, 'link.txt'), { kind: 'none' });
  }
  // The file inside the folder still answers: refusing the folder refused nothing else.
  assert.deepEqual(await answerFor(root, 'folder/inside.txt'), { kind: 'text', text: 'inside\n' });
});

test('the byte-order mark is left out, as the editor leaves it out, and line endings are kept as committed', async (context) => {
  const root = repository(context);
  write(root, 'bom.css', '﻿a { color: red; }\n');
  write(root, 'windows.txt', 'one\r\ntwo\r\n');
  commitAll(root, 'start');
  assert.deepEqual(await answerFor(root, 'bom.css'), { kind: 'text', text: 'a { color: red; }\n' });
  assert.deepEqual(await answerFor(root, 'windows.txt'), { kind: 'text', text: 'one\r\ntwo\r\n' });
});

test('a name holding pathspec characters is read literally', { skip: process.platform === 'win32' && 'Windows names cannot hold *' }, async (context) => {
  const root = repository(context);
  write(root, 'a*.txt', 'star\n');
  write(root, 'ab.txt', 'plain\n');
  commitAll(root, 'start');
  assert.deepEqual(await answerFor(root, 'a*.txt'), { kind: 'text', text: 'star\n' });
});

test('ls-tree records: a file past the text bound, a link, a tree and another path are refused; bad output throws', () => {
  const limit = FILE_EXPLORER_LIMITS.textBytesMax;
  assert.deepEqual(committedEntry(`100644 blob ${BLOB} ${String(limit).padStart(7)}\tpage.astro\0`, 'page.astro'), { object: BLOB, sizeBytes: limit });
  assert.deepEqual(committedEntry(`100755 blob ${BLOB}      12\tscript.sh\0`, 'script.sh'), { object: BLOB, sizeBytes: 12 });
  // Issue #127: a user's file may be any size; past the old 8 MiB editor bound it is read like any other.
  const large = 64 * 1024 * 1024;
  assert.deepEqual(committedEntry(`100644 blob ${BLOB} ${large}\tpage.astro\0`, 'page.astro'), { object: BLOB, sizeBytes: large });
  assert.equal(committedEntry(`100644 blob ${BLOB} ${limit + 1}\tpage.astro\0`, 'page.astro'), undefined);
  assert.equal(committedEntry(`120000 blob ${BLOB}      12\tlink.txt\0`, 'link.txt'), undefined);
  assert.equal(committedEntry(`040000 tree ${BLOB}       -\tfolder\0`, 'folder'), undefined);
  assert.equal(committedEntry(`160000 commit ${BLOB}       -\tsubmodule\0`, 'submodule'), undefined);
  assert.equal(committedEntry(`100644 blob ${BLOB}      12\tother.astro\0`, 'page.astro'), undefined);
  assert.equal(committedEntry('', 'page.astro'), undefined);
  assert.throws(() => committedEntry('not a record\0', 'page.astro'), /unexpected ls-tree record/);
  assert.throws(() => committedEntry(`100644 blob short 12\tpage.astro\0`, 'page.astro'), /unexpected ls-tree record/);
});

test('the wire parser accepts both answers and refuses every other shape', () => {
  assert.deepEqual(parseFileCommittedText({ kind: 'none' }), { kind: 'none' });
  assert.deepEqual(parseFileCommittedText({ kind: 'text', text: '' }), { kind: 'text', text: '' });
  assert.deepEqual(parseFileCommittedText({ kind: 'text', text: 'a\nb' }), { kind: 'text', text: 'a\nb' });
  assert.throws(() => parseFileCommittedText(undefined));
  assert.throws(() => parseFileCommittedText({ kind: 'text' }));
  assert.throws(() => parseFileCommittedText({ kind: 'text', text: 3 }));
  assert.throws(() => parseFileCommittedText({ kind: 'other' }), /unknown kind/);
  assert.throws(() => parseFileCommittedText({ kind: 'text', text: '﻿a' }), /byte-order mark/);
  // Issue #127: text past the old 8 MiB bound crosses the wire; only the platform's own string ceiling bounds it.
  const large = 'x'.repeat(9 * 1024 * 1024);
  assert.equal(parseFileCommittedText({ kind: 'text', text: large }).text, large);
});

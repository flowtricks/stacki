// What `git:info` says about uncommitted work, the input of the reminder to commit (src/features/git/useGitSession.ts):
// its dot on the rail's History tab and the title bar's branch chip shows once that work is an hour old or 200 lines.
//
//   node test/electron/git/gitInfoDirty.test.js
//
// Goal: `dirty`, `dirtyFiles` and `changedLines` describe exactly the project's own uncommitted, non-ignored files, in
// every repository shape a person can open: an edit to a tracked file, a new untracked file, a change git ignores (none),
// a detached HEAD, a repository with no commits yet, and a project folder inside a larger repository (a monorepo), where
// changes outside the folder are not the project's. A commit and a discard each clear it at once. If any of these were
// wrong, the reminder would stay quiet on real work or stay on after it was committed.
// Methodology: the built handler (dist/electron, `npm run build:runtime`) is registered on a stand-in ipcMain and asked
// about real temporary repositories, edited the way an outside tool or agent edits them: by writing files on disk.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { setToolPathHome } = require('#dist/electron/lib/nodeTools.js');
const { registerGitHandlers } = require('#dist/electron/handlers/gitHandlers.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

setToolPathHome(os.homedir());
const handlers = new Map();
registerGitHandlers({ ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) } });
const gitInfo = (projectPath) => handlers.get('git:info')({}, projectPath);

const sh = (directory, ...args) => execFileSync('git', args, { cwd: directory }).toString().trim();
const write = (directory, file, body) => {
  fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
  fs.writeFileSync(path.join(directory, file), body);
};
const commitAll = (directory) => {
  sh(directory, 'add', '-A');
  sh(directory, 'commit', '-qm', 'base');
};

function repository(context) {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-git-info-dirty-')));
  context.after(() => removeFolder(directory));
  sh(directory, 'init', '-q', '-b', 'main', '.');
  sh(directory, 'config', 'user.email', 'fixture@example.com');
  sh(directory, 'config', 'user.name', 'Fixture');
  return directory;
}

async function uncommitted(projectPath) {
  const info = await gitInfo(projectPath);
  assert.equal(info.isRepo, true, 'the fixture is a repository');
  return { dirty: info.dirty, files: info.dirtyFiles, lines: info.changedLines };
}

const CLEAN = { dirty: false, files: [], lines: 0 };

test('an edit, a new file and an ignored file, then a commit and a discard', async (context) => {
  const project = repository(context);
  write(project, '.gitignore', 'dist\n');
  write(project, 'src/pages/index.astro', '<h1>Home</h1>\n');
  commitAll(project);
  assert.deepEqual(await uncommitted(project), CLEAN);

  write(project, 'dist/index.html', '<h1>Built</h1>\n');
  assert.deepEqual(await uncommitted(project), CLEAN, 'an ignored file is not uncommitted work');

  write(project, 'src/pages/index.astro', '<h1>Welcome</h1>\n');
  assert.deepEqual(await uncommitted(project), { dirty: true, files: ['src/pages/index.astro'], lines: 2 }, 'an outside edit');

  write(project, 'src/pages/about.astro', '<h1>About</h1>\n<p>Us</p>\n');
  assert.deepEqual(
    await uncommitted(project),
    { dirty: true, files: ['src/pages/index.astro', 'src/pages/about.astro'], lines: 4 },
    'a new file, after the tracked edit as git lists it',
  );

  commitAll(project);
  assert.deepEqual(await uncommitted(project), CLEAN, 'a commit clears it');

  write(project, 'src/pages/index.astro', '<h1>Changed again</h1>\n');
  assert.equal((await uncommitted(project)).dirty, true);
  sh(project, 'checkout', '-q', '--', '.');
  assert.deepEqual(await uncommitted(project), CLEAN, 'a discard clears it');
});

test('a detached HEAD and a repository with no commits yet', async (context) => {
  const detached = repository(context);
  write(detached, 'a.astro', 'one\n');
  commitAll(detached);
  sh(detached, 'checkout', '-q', '--detach');
  write(detached, 'a.astro', 'two\n');
  assert.deepEqual(await uncommitted(detached), { dirty: true, files: ['a.astro'], lines: 2 }, 'detached');

  const unborn = repository(context);
  assert.deepEqual(await uncommitted(unborn), CLEAN, 'an empty new repository');
  write(unborn, 'a.astro', 'one\n');
  assert.deepEqual(await uncommitted(unborn), { dirty: true, files: ['a.astro'], lines: 1 }, 'a first file before the first commit');
});

test('a project folder inside a larger repository counts only its own files', async (context) => {
  const monorepo = repository(context);
  write(monorepo, 'README.md', 'Monorepo\n');
  write(monorepo, 'sites/web/src/pages/index.astro', '<h1>Home</h1>\n');
  commitAll(monorepo);
  const project = path.join(monorepo, 'sites/web');

  write(monorepo, 'README.md', 'Changed outside the project\n');
  write(monorepo, 'packages/tool.js', 'export {};\n');
  assert.deepEqual(await uncommitted(project), CLEAN, 'work outside the project folder is not the project’s');

  write(monorepo, 'sites/web/src/pages/index.astro', '<h1>Welcome</h1>\n');
  assert.deepEqual(await uncommitted(project), { dirty: true, files: ['src/pages/index.astro'], lines: 2 }, 'paths are project-relative');
});

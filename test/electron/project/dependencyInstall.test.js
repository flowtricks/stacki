// Goal: a project that opens without its packages, or with packages older than its lockfile, is installed with no
// button, once, with its own package manager; a failure says why (offline, manager missing, the manager's own words)
// and can be tried again; and when the packages change (Stacki's install, or one run in a terminal) the content
// config reader is restarted and the CMS panel told, with no reload (the reload bug: a terminal `npm install` and
// View › Reload kept Content Collections failing until the app quit).
// Method: checkDependencies over throwaway projects (none, missing, outdated npm lockfile, ready, workspace root,
// no manifest); DependencyInstalls with a fake package-manager run that the test settles, so what starts, what is
// joined and what is told is seen without a real install; dependencyAwareSend with a recording send; and the wire
// parsers over good and bad shapes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkDependencies } = require('#dist/electron/project/dependencies/dependencyCheck.js');
const { DependencyInstalls, classifyFailure } = require('#dist/electron/project/dependencies/dependencyInstalls.js');
const { dependencyAwareSend } = require('#dist/electron/handlers/dependencyHandlers.js');
const { parseDependencyInstallState, parseDependencyStateNotice, failureDetail } = require('#dist/shared/ipc/dependencyInstall.js');

const folders = [];
test.after(() => {
  for (const folder of folders) {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

function project(files) {
  const directory = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-deps-')));
  folders.push(directory);
  // A repository's top folder: detection and install folders stop here, never in the temporary folder above.
  fs.mkdirSync(path.join(directory, '.git'));
  for (const [file, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), typeof value === 'string' ? value : JSON.stringify(value));
  }
  return directory;
}

const manifest = { name: 'site', dependencies: { astro: '^6.0.0' }, devDependencies: { prettier: '^3.0.0' } };
const installed = (name, version) => ({ [`node_modules/${name}/package.json`]: { name, version } });

test('a project with no node_modules needs an install', () => {
  const check = checkDependencies(project({ 'package.json': manifest }), 'npm');
  assert.deepEqual(check, { kind: 'needs-install', need: 'missing', first: 'astro' });
});

test('a project missing one dependency needs an install', () => {
  const check = checkDependencies(project({ 'package.json': manifest, ...installed('astro', '6.1.0') }), 'npm');
  assert.deepEqual(check, { kind: 'needs-install', need: 'missing', first: 'prettier' });
});

test('every dependency installed is ready', () => {
  const directory = project({ 'package.json': manifest, ...installed('astro', '6.1.0'), ...installed('prettier', '3.3.0') });
  assert.deepEqual(checkDependencies(directory, 'npm'), { kind: 'ready' });
});

test('an npm lockfile that names another version than the installed one is outdated (a git pull)', () => {
  const lockfile = { lockfileVersion: 3, packages: { '': {}, 'node_modules/astro': { version: '6.2.0' }, 'node_modules/prettier': { version: '3.3.0' } } };
  const directory = project({ 'package.json': manifest, 'package-lock.json': lockfile, ...installed('astro', '6.1.0'), ...installed('prettier', '3.3.0') });
  assert.deepEqual(checkDependencies(directory, 'npm'), { kind: 'needs-install', need: 'outdated', first: 'astro' });
  // The same lockfile with the installed version is ready.
  fs.writeFileSync(path.join(directory, 'node_modules/astro/package.json'), JSON.stringify({ name: 'astro', version: '6.2.0' }));
  assert.deepEqual(checkDependencies(directory, 'npm'), { kind: 'ready' });
});

test('a pnpm project is checked by presence; its lockfile is not compared', () => {
  const directory = project({
    'package.json': manifest,
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    ...installed('astro', '6.1.0'),
    ...installed('prettier', '3.3.0'),
  });
  assert.deepEqual(checkDependencies(directory, 'pnpm'), { kind: 'ready' });
});

test('a package in a workspace is ready when the workspace root installed its dependencies', () => {
  const root = project({ 'package.json': { name: 'root', workspaces: ['site'] }, ...installed('astro', '6.1.0'), ...installed('prettier', '3.3.0') });
  const site = path.join(root, 'site');
  fs.mkdirSync(site);
  fs.writeFileSync(path.join(site, 'package.json'), JSON.stringify(manifest));
  assert.deepEqual(checkDependencies(site, 'npm'), { kind: 'ready' });
});

test('no package.json, or one that is not JSON, has nothing to install', () => {
  assert.deepEqual(checkDependencies(project({}), 'npm'), { kind: 'no-manifest' });
  assert.deepEqual(checkDependencies(project({ 'package.json': '{ not json' }), 'npm'), { kind: 'no-manifest' });
});

test('a dependency name that is a path out of node_modules is not looked up', () => {
  const directory = project({ 'package.json': { dependencies: { '../../etc': '1.0.0' } } });
  assert.deepEqual(checkDependencies(directory, 'npm'), { kind: 'ready' });
});

// A fake package-manager run the test settles by hand.
function fakeHost(projectPath, check) {
  const runs = [];
  const notices = [];
  const changed = [];
  const host = {
    notify: (notice) => notices.push(notice),
    changed: (changedPath) => changed.push(changedPath),
    detect: () => 'pnpm',
    check: () => check.current,
    run: (manager, argumentsList, directory, onLog) =>
      new Promise((resolve, reject) => {
        onLog('progress line\n');
        runs.push({ manager, argumentsList, directory, resolve, reject });
      }),
  };
  return { host, runs, notices, changed, projectPath };
}

test('a missing install starts once, with the project manager and the new-site flags, and is joined', async () => {
  const projectPath = project({});
  const check = { current: { kind: 'needs-install', need: 'missing', first: 'astro' } };
  const fake = fakeHost(projectPath, check);
  const installs = new DependencyInstalls(fake.host);
  assert.deepEqual(installs.ensure(projectPath), { kind: 'installing', manager: 'pnpm', need: 'missing' });
  // A second ask, and the preview's own install, join the running one.
  assert.equal(installs.ensure(projectPath).kind, 'installing');
  const joined = installs.install(projectPath);
  assert.equal(fake.runs.length, 1);
  assert.deepEqual(fake.runs[0].argumentsList, ['install', '--no-frozen-lockfile', '--config.strict-dep-builds=false']);
  assert.equal(installs.output(projectPath).running, true);
  assert.match(installs.output(projectPath).log, /> pnpm install[\s\S]*progress line/);
  check.current = { kind: 'ready' };
  fake.runs[0].resolve('');
  await joined;
  assert.deepEqual(fake.notices.at(-1), { projectPath, state: { kind: 'installed', manager: 'pnpm' } });
  assert.deepEqual(fake.changed, [projectPath], 'the content reader and the CMS panel are told once the packages are in');
  assert.equal(installs.output(projectPath).running, false);
  assert.deepEqual(installs.ensure(projectPath), { kind: 'ready' });
});

test('a ready project starts nothing', () => {
  const projectPath = project({});
  const fake = fakeHost(projectPath, { current: { kind: 'ready' } });
  const installs = new DependencyInstalls(fake.host);
  assert.deepEqual(installs.ensure(projectPath), { kind: 'ready' });
  assert.equal(fake.runs.length, 0);
  assert.equal(fake.notices.length, 0);
});

test('a failed install says why, the joiner throws, and Try again starts it again', async () => {
  const projectPath = project({});
  const fake = fakeHost(projectPath, { current: { kind: 'needs-install', need: 'outdated', first: 'astro' } });
  const installs = new DependencyInstalls(fake.host);
  installs.ensure(projectPath);
  const joined = installs.install(projectPath);
  fake.runs[0].reject(new Error('pnpm install exited with code 1.\n\nERR_PNPM_FETCH getaddrinfo ENOTFOUND registry.npmjs.org'));
  await assert.rejects(joined, /exited with code 1/);
  const failed = fake.notices.at(-1).state;
  assert.equal(failed.kind, 'failed');
  assert.equal(failed.failure, 'offline');
  assert.deepEqual(fake.changed, []);
  assert.equal(installs.retry(projectPath).kind, 'installing');
  assert.equal(fake.runs.length, 2);
  fake.runs[1].resolve('');
  await installs.settled(projectPath);
  assert.equal(fake.notices.at(-1).state.kind, 'installed');
});

test('failures are told apart: offline, a missing manager, anything else', () => {
  assert.equal(classifyFailure('npm ERR! code ENOTFOUND\nnpm ERR! network request to https://registry.npmjs.org failed'), 'offline');
  assert.equal(classifyFailure('getaddrinfo EAI_AGAIN registry.npmjs.org'), 'offline');
  assert.equal(classifyFailure('pnpm could not be found. Install it and try again.'), 'manager-missing');
  assert.equal(classifyFailure('npm ERR! ERESOLVE could not resolve'), 'failed');
});

test('a dependencies change from the watcher (a terminal install) restarts the reader and tells the panel', () => {
  const sent = [];
  const send = (channel, payload) => sent.push([channel, payload]);
  const watcherSend = dependencyAwareSend(send, '/project');
  watcherSend('dev:projectChange', { kind: 'trigger', triggers: ['astro-config'], atMs: 1 });
  assert.deepEqual(
    sent.map(([channel]) => channel),
    ['dev:projectChange'],
  );
  watcherSend('dev:projectChange', { kind: 'trigger', triggers: ['dependencies'], atMs: 2 });
  assert.deepEqual(
    sent.map(([channel]) => channel),
    ['dev:projectChange', 'cms:changed', 'dev:projectChange'],
  );
  watcherSend('dev:projectChange', { kind: 'activity' });
  assert.equal(sent.filter(([channel]) => channel === 'cms:changed').length, 1);
});

test('the install state crosses the wire only in its known shapes', () => {
  for (const good of [
    { kind: 'ready' },
    { kind: 'installing', manager: 'npm', need: 'missing' },
    { kind: 'installing', manager: 'bun', need: 'outdated' },
    { kind: 'installed', manager: 'yarn' },
    { kind: 'failed', manager: 'pnpm', failure: 'offline', detail: '' },
  ]) {
    assert.deepEqual(parseDependencyInstallState(good), good);
  }
  for (const bad of [
    undefined,
    JSON.parse('null'),
    {},
    { kind: 'done' },
    { kind: 'installing', manager: 'deno', need: 'missing' },
    { kind: 'installing', manager: 'npm' },
    { kind: 'failed', manager: 'npm', failure: 'lost', detail: '' },
    { kind: 'failed', manager: 'npm', failure: 'failed', detail: 'x'.repeat(401) },
  ]) {
    assert.throws(() => parseDependencyInstallState(bad));
  }
  assert.throws(() => parseDependencyStateNotice({ projectPath: '', state: { kind: 'ready' } }));
  assert.equal(failureDetail('x'.repeat(1000)).length, 400);
});

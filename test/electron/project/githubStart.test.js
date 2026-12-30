// Goal: Start from GitHub turns what a person types into a repository and branch, reads a repository's defaults
// without downloading it, and makes a new site from it: a copy of one branch with no history unless kept, installed
// through the steps every new site gets. A private repository without a GitHub connection, a missing branch, no
// network and a taken folder each come back as a reason the dialog can say.
// Method: the address parser over tables of good and bad input; inspectRepository against a fake GitHub API (a
// local HTTP server answering from per-repository fixtures), one repository per formatter and manager; and
// createFromGitHub cloning local fixture repositories (`file://`, no network) with a recording `finish`.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { parseGitHubSource, parseGitHubStartRequest, parseGitHubStartInspectReply, branchValid } = require('#dist/shared/ipc/githubStart.js');
const { inspectRepository } = require('#dist/electron/project/githubStart/githubStartInspect.js');
const { createFromGitHub, cloneArguments, cloneEnvironment, cloneProblem } = require('#dist/electron/project/githubStart/githubStartCreate.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const folders = [];
test.after(() => {
  for (const folder of folders) {
    removeFolder(folder);
  }
});
const temporary = (prefix) => {
  const folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  folders.push(folder);
  return folder;
};

test('a repository is read from owner/name, an address, a branch address and SSH', () => {
  const cases = [
    ['flowtricks/agency-template', { owner: 'flowtricks', name: 'agency-template', branch: undefined }],
    ['  flowtricks/agency-template  ', { owner: 'flowtricks', name: 'agency-template', branch: undefined }],
    ['flowtricks/agency-template#next', { owner: 'flowtricks', name: 'agency-template', branch: 'next' }],
    ['https://github.com/flowtricks/agency-template', { owner: 'flowtricks', name: 'agency-template', branch: undefined }],
    ['https://github.com/flowtricks/agency-template.git', { owner: 'flowtricks', name: 'agency-template', branch: undefined }],
    ['github.com/flowtricks/agency-template/', { owner: 'flowtricks', name: 'agency-template', branch: undefined }],
    ['https://www.github.com/flowtricks/agency-template/tree/feature/hero', { owner: 'flowtricks', name: 'agency-template', branch: 'feature/hero' }],
    ['https://github.com/flowtricks/agency-template?tab=readme', { owner: 'flowtricks', name: 'agency-template', branch: undefined }],
    ['git@github.com:flowtricks/agency-template.git', { owner: 'flowtricks', name: 'agency-template', branch: undefined }],
  ];
  for (const [input, expected] of cases) {
    assert.deepEqual(parseGitHubSource(input), expected, input);
  }
});

test('anything else is not a repository', () => {
  for (const bad of [
    '',
    'agency-template',
    'https://gitlab.com/a/b',
    'https://github.com/a',
    'a/b/c',
    '-owner/name',
    'owner/..',
    'owner/na me',
    'owner/name#-branch',
    'owner/name#a..b',
    'https://github.com/a/b/tree/x y',
    `${'o'.repeat(40)}/name`,
    'x'.repeat(401),
  ]) {
    assert.equal(parseGitHubSource(bad), undefined, bad);
  }
  assert.equal(branchValid('release/1.4'), true);
  for (const bad of ['', '-x', 'a..b', 'a b', 'x.lock', 'a~1', '/x', 'x/']) {
    assert.equal(branchValid(bad), false, bad);
  }
});

test('a create request crosses the wire only whole', () => {
  const good = {
    source: { owner: 'o', name: 'n', branch: undefined },
    parentPath: '/sites',
    name: 'client-site',
    packageManager: 'yarn',
    formatter: 'keep',
    keepHistory: false,
  };
  assert.deepEqual(parseGitHubStartRequest(good), good);
  for (const bad of [
    { ...good, packageManager: 'deno' },
    { ...good, formatter: 'dprint' },
    { ...good, name: '' },
    { ...good, source: { owner: '-o', name: 'n' } },
    { ...good, keepHistory: 'no' },
  ]) {
    assert.throws(() => parseGitHubStartRequest(bad));
  }
  assert.deepEqual(parseGitHubStartInspectReply({ ok: false, error: { code: 'private-needs-connection', detail: '404' } }), {
    ok: false,
    error: { code: 'private-needs-connection', detail: '404' },
  });
  assert.throws(() => parseGitHubStartInspectReply({ ok: false, error: { code: 'teapot', detail: '' } }));
});

// The fake GitHub: each repository is its default branch, privacy and root files (name to text).
const REPOSITORIES = {
  'agency/prettier-site': { files: { 'package.json': { devDependencies: { prettier: '^3' } }, '.prettierrc': '{}', 'package-lock.json': '{}' } },
  'agency/biome-site': { files: { 'package.json': { devDependencies: { '@biomejs/biome': '^2' } }, 'biome.json': '{}', 'pnpm-lock.yaml': '' } },
  'agency/vite-plus-site': { files: { 'package.json': {}, 'vite.config.ts': "import { defineConfig } from 'vite-plus';\n", 'bun.lock': '' } },
  'agency/dprint-site': { files: { 'package.json': {}, 'dprint.json': '{}', 'yarn.lock': '' } },
  'agency/deno-site': { files: { 'package.json': { packageManager: 'pnpm@9.12.0' }, 'deno.json': '{ "fmt": { "useTabs": true } }' } },
  'agency/plain-site': { files: { 'package.json': { dependencies: { astro: '^6' } } } },
  'agency/manifest-biome': { files: { 'package.json': { devDependencies: { '@biomejs/biome': '^2' } } } },
  'agency/secret-site': { private: true, files: { 'package.json': {} } },
};

function fakeGitHub() {
  const seen = [];
  const server = http.createServer((request, response) => {
    seen.push({ url: request.url, authorization: request.headers['authorization'] });
    const url = new URL(request.url, 'http://localhost');
    const match = /^\/repos\/([^/]+)\/([^/]+)(?:\/contents\/(.*))?$/.exec(url.pathname);
    const fullName = match === null ? '' : `${decodeURIComponent(match[1])}/${decodeURIComponent(match[2])}`;
    const repository = REPOSITORIES[fullName];
    const signedIn = request.headers['authorization'] === 'Bearer test-token-0123456789abcdef';
    if (fullName === 'agency/limited') {
      response.writeHead(403, { 'x-ratelimit-remaining': '0' });
      response.end('{}');
      return;
    }
    if (repository === undefined || (repository.private === true && !signedIn)) {
      response.writeHead(404);
      response.end('{"message":"Not Found"}');
      return;
    }
    const ref = url.searchParams.get('ref');
    if (match[3] !== undefined && ref !== null && ref !== 'main') {
      response.writeHead(404);
      response.end('{"message":"No commit found for the ref"}');
      return;
    }
    if (match[3] === undefined) {
      response.end(JSON.stringify({ default_branch: 'main', private: repository.private === true }));
      return;
    }
    if (match[3] === '') {
      response.end(JSON.stringify(Object.keys(repository.files).map((name) => ({ name, type: 'file' }))));
      return;
    }
    const file = repository.files[decodeURIComponent(match[3])];
    if (file === undefined) {
      response.writeHead(404);
      response.end('{}');
      return;
    }
    response.end(typeof file === 'string' ? file : JSON.stringify(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, seen, base: `http://127.0.0.1:${server.address().port}` })));
}

test('a repository’s defaults are read from its root listing and package.json, one per formatter and manager', async () => {
  const github = await fakeGitHub();
  try {
    const api = { fetch: globalThis.fetch, apiBase: github.base, token: undefined };
    const inspect = async (fullName, branch) => {
      const [owner, name] = fullName.split('/');
      const result = await inspectRepository(api, { owner, name, branch });
      assert.equal(result.ok, true, JSON.stringify(result));
      return result.value;
    };
    assert.deepEqual(await inspect('agency/prettier-site'), {
      defaultBranch: 'main',
      manager: 'npm',
      formatter: { kind: 'formatter', id: 'prettier' },
      isPrivate: false,
    });
    assert.deepEqual((await inspect('agency/biome-site')).formatter, { kind: 'formatter', id: 'biome' });
    assert.equal((await inspect('agency/biome-site')).manager, 'pnpm');
    assert.deepEqual((await inspect('agency/vite-plus-site')).formatter, { kind: 'formatter', id: 'vite-plus' });
    assert.equal((await inspect('agency/vite-plus-site')).manager, 'bun');
    assert.deepEqual((await inspect('agency/dprint-site')).formatter, { kind: 'other', name: 'dprint' });
    assert.equal((await inspect('agency/dprint-site')).manager, 'yarn');
    assert.deepEqual((await inspect('agency/deno-site')).formatter, { kind: 'other', name: 'deno' });
    assert.equal((await inspect('agency/deno-site')).manager, 'pnpm', 'the packageManager field wins');
    assert.deepEqual((await inspect('agency/plain-site')).formatter, { kind: 'none' });
    assert.equal((await inspect('agency/plain-site')).manager, undefined);
    assert.deepEqual((await inspect('agency/manifest-biome')).formatter, { kind: 'formatter', id: 'biome' }, 'a formatter in devDependencies alone counts');
    // Nothing was downloaded: only the API's repository, listing and file answers were asked for.
    assert.ok(github.seen.every((request) => request.url.startsWith('/repos/')));
  } finally {
    github.server.close();
  }
});

test('a private repository without a connection, a missing branch, a rate limit and no network are reasons', async () => {
  const github = await fakeGitHub();
  try {
    const signedOut = { fetch: globalThis.fetch, apiBase: github.base, token: undefined };
    const signedIn = { ...signedOut, token: 'test-token-0123456789abcdef' };
    assert.equal((await inspectRepository(signedOut, { owner: 'agency', name: 'secret-site', branch: undefined })).error.code, 'private-needs-connection');
    const seen = await inspectRepository(signedIn, { owner: 'agency', name: 'secret-site', branch: undefined });
    assert.equal(seen.ok, true);
    assert.equal(seen.value.isPrivate, true);
    assert.equal(github.seen.at(-1).authorization, 'Bearer test-token-0123456789abcdef', 'the connection’s token is sent');
    assert.equal((await inspectRepository(signedIn, { owner: 'agency', name: 'missing', branch: undefined })).error.code, 'not-found');
    assert.deepEqual((await inspectRepository(signedOut, { owner: 'agency', name: 'plain-site', branch: 'gone' })).error, {
      code: 'branch-missing',
      detail: 'gone',
    });
    assert.equal((await inspectRepository(signedOut, { owner: 'agency', name: 'limited', branch: undefined })).error.code, 'rate-limited');
  } finally {
    github.server.close();
  }
  const offline = { fetch: () => Promise.reject(new TypeError('fetch failed')), apiBase: 'http://127.0.0.1:9', token: undefined };
  assert.equal((await inspectRepository(offline, { owner: 'a', name: 'b', branch: undefined })).error.code, 'offline');
});

// A local repository with two commits on main and a `next` branch, as GitHub would serve it.
function fixtureRepositories() {
  const base = temporary('stacki-github-remote-');
  const work = path.join(base, 'work');
  fs.mkdirSync(work);
  const git = (...argumentsList) => execFileSync('git', argumentsList, { cwd: work, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'Test');
  fs.writeFileSync(path.join(work, 'package.json'), JSON.stringify({ name: 'agency-template', scripts: { dev: 'astro dev' } }));
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  fs.writeFileSync(path.join(work, 'README.md'), '# Template\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'second');
  git('checkout', '-q', '-b', 'next');
  fs.writeFileSync(path.join(work, 'NEXT.md'), 'next\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'next');
  git('checkout', '-q', 'main');
  fs.mkdirSync(path.join(base, 'agency'));
  execFileSync('git', ['clone', '-q', '--bare', work, path.join(base, 'agency', 'template.git')]);
  return `file://${base}`;
}

function createHost(cloneBase, finished) {
  return {
    cloneBase,
    token: undefined,
    git: (directory, argumentsList, options) =>
      new Promise((resolve, reject) => {
        require('node:child_process').execFile(
          'git',
          argumentsList,
          { cwd: directory, env: options.env, timeout: options.timeoutMs },
          (error, stdout, stderr) => (error ? reject(new Error(stderr || error.message)) : resolve(stdout)),
        );
      }),
    onLog: () => {},
    finish: async (projectPath, request) => {
      finished.push({ projectPath, request });
    },
  };
}

const request = (parentPath, overrides) => ({
  source: { owner: 'agency', name: 'template', branch: undefined },
  parentPath,
  name: 'client-site',
  packageManager: 'npm',
  formatter: 'keep',
  keepHistory: false,
  ...overrides,
});

test('a new site is the default branch with no history, renamed, and installed through finish', async () => {
  const cloneBase = fixtureRepositories();
  const parent = temporary('stacki-github-sites-');
  const finished = [];
  const result = await createFromGitHub(createHost(cloneBase, finished), request(parent));
  assert.equal(result.ok, true, JSON.stringify(result));
  const site = result.value.projectPath;
  assert.equal(site, path.join(parent, 'client-site'));
  assert.equal(fs.existsSync(path.join(site, '.git')), false, 'the repository’s history stays with the repository');
  assert.equal(fs.existsSync(path.join(site, 'README.md')), true);
  assert.equal(fs.existsSync(path.join(site, 'NEXT.md')), false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(site, 'package.json'), 'utf8')).name, 'client-site');
  assert.deepEqual(
    finished.map((entry) => entry.projectPath),
    [site],
    'the install (and the rest of a new site’s steps) runs once',
  );
});

test('Keep Git history keeps the branch’s commits; a chosen branch is the one copied', async () => {
  const cloneBase = fixtureRepositories();
  const parent = temporary('stacki-github-sites-');
  const kept = await createFromGitHub(createHost(cloneBase, []), request(parent, { name: 'kept', keepHistory: true }));
  assert.equal(kept.ok, true, JSON.stringify(kept));
  const count = execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: kept.value.projectPath }).toString().trim();
  assert.equal(count, '2');
  const branch = await createFromGitHub(
    createHost(cloneBase, []),
    request(parent, { name: 'next-site', source: { owner: 'agency', name: 'template', branch: 'next' } }),
  );
  assert.equal(branch.ok, true, JSON.stringify(branch));
  assert.equal(fs.existsSync(path.join(branch.value.projectPath, 'NEXT.md')), true);
});

test('a failed copy leaves no folder and says why; a taken folder is refused before anything is copied', async () => {
  const cloneBase = fixtureRepositories();
  const parent = temporary('stacki-github-sites-');
  const missing = await createFromGitHub(createHost(cloneBase, []), request(parent, { source: { owner: 'agency', name: 'gone', branch: undefined } }));
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, 'private-needs-connection');
  assert.equal(fs.existsSync(path.join(parent, 'client-site')), false, 'a clone that wrote nothing leaves no folder');
  const noBranch = await createFromGitHub(createHost(cloneBase, []), request(parent, { source: { owner: 'agency', name: 'template', branch: 'gone' } }));
  assert.deepEqual(noBranch.ok ? undefined : noBranch.error.code, 'branch-missing');
  fs.mkdirSync(path.join(parent, 'taken'));
  const finished = [];
  const taken = await createFromGitHub(createHost(cloneBase, finished), request(parent, { name: 'taken' }));
  assert.equal(taken.ok, false);
  assert.equal(taken.error.code, 'target-exists');
  assert.equal(finished.length, 0);
});

test('an install that fails still opens the copy, which installs again on open', async () => {
  const cloneBase = fixtureRepositories();
  const parent = temporary('stacki-github-sites-');
  const host = { ...createHost(cloneBase, []), finish: () => Promise.reject(new Error('npm install exited with code 1.')) };
  const result = await createFromGitHub(host, request(parent));
  assert.equal(result.ok, true);
});

test('the clone is shallow without history, names the branch, and keeps the token off the command line', () => {
  const plain = cloneArguments('https://github.com', request('/sites'));
  assert.deepEqual(plain, ['clone', '--single-branch', '--no-tags', '--depth', '1', '--', 'https://github.com/agency/template.git', '.']);
  const kept = cloneArguments('https://github.com', request('/sites', { keepHistory: true, source: { owner: 'agency', name: 'template', branch: 'next' } }));
  assert.deepEqual(kept, ['clone', '--single-branch', '--no-tags', '--branch', 'next', '--', 'https://github.com/agency/template.git', '.']);
  const environment = cloneEnvironment('https://github.com', 'secret-token-value');
  assert.equal(environment.GIT_CONFIG_KEY_0, 'http.https://github.com/.extraheader');
  assert.match(environment.GIT_CONFIG_VALUE_0, /^AUTHORIZATION: basic /);
  assert.ok(![...plain, ...kept].some((argument) => argument.includes('secret')));
  assert.equal(cloneEnvironment('https://github.com', undefined).GIT_CONFIG_COUNT, undefined);
  assert.equal(cloneProblem('fatal: unable to access: Could not resolve host: github.com', { connected: false, branch: undefined }).code, 'offline');
  assert.equal(cloneProblem('fatal: Remote branch gone not found in upstream origin', { connected: true, branch: 'gone' }).code, 'branch-missing');
  assert.equal(cloneProblem('remote: Repository not found.', { connected: true, branch: undefined }).code, 'not-found');
});

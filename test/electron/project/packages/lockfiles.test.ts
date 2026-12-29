// Goal: every lockfile Stacki reads gives the version locked for each direct package and every installed package
// with whether it came from the public registry, so the security check sends only public packages and the list
// shows what is installed even before node_modules exists. Method: one small lockfile per format, written the way
// each manager writes it (npm 1 and 3, pnpm 6 and 9, Yarn classic and 2+, Bun's text lock), read against the
// project's package.json specs; then damaged, binary and oversized files, which read as unreadable or incomplete,
// never as a guess. Detection of the manager is checked for conflicting lockfiles.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { parseJsonWithCommas, readLockfile } from '#dist/electron/project/packages/lockfiles.js';
import { packageManagerOf } from '#dist/electron/project/packageManager.js';

const SPECS = new Map([
  ['astro', '^7.4.0'],
  ['@astrojs/mdx', '^4.0.0'],
]);
const CONTEXT = { specs: SPECS, importer: '' };

function read(name: Parameters<typeof readLockfile>[0], text: string) {
  const result = readLockfile(name, text, CONTEXT);
  assert.equal(result.kind, 'read', `${name} reads`);
  return result.kind === 'read' ? result : assert.fail('unreachable');
}

test('npm 3: direct versions, every package, and which came from the public registry', () => {
  const lock = read(
    'package-lock.json',
    JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { dependencies: { astro: '^7.4.0', '@astrojs/mdx': '^4.0.0' } },
        'node_modules/astro': { version: '7.4.13', resolved: 'https://registry.npmjs.org/astro/-/astro-7.4.13.tgz' },
        'node_modules/@astrojs/mdx': { version: '4.3.0', resolved: 'https://registry.npmjs.org/@astrojs/mdx/-/mdx-4.3.0.tgz' },
        'node_modules/astro/node_modules/vite': { version: '7.1.0', resolved: 'https://registry.npmjs.org/vite/-/vite-7.1.0.tgz' },
        'node_modules/private-ui': { version: '1.0.0', resolved: 'https://npm.example.corp/private-ui/-/x.tgz' },
        'node_modules/linked': { link: true, resolved: '../linked' },
        'packages/member': { version: '0.0.1' },
      },
    }),
  );
  assert.deepEqual(Object.fromEntries(lock.direct), { astro: '7.4.13', '@astrojs/mdx': '4.3.0' });
  assert.deepEqual(
    lock.all.map((each) => `${each.name}@${each.version}:${each.registry}`),
    ['astro@7.4.13:true', '@astrojs/mdx@4.3.0:true', 'vite@7.1.0:true', 'private-ui@1.0.0:false'],
  );
  assert.equal(lock.complete, true);
});

test('pnpm 11 and 12: with a pinned pnpm the file starts with pnpm’s own document, and the project’s is read', () => {
  const own =
    "---\nlockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    packageManagerDependencies:\n      pnpm:\n        specifier: 12.31.0\n        version: 12.31.0\n";
  const project =
    "---\nlockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    dependencies:\n      astro:\n        specifier: ^7.4.0\n        version: 7.4.13\n\npackages:\n\n  astro@7.4.13:\n    resolution: {integrity: sha512-x}\n";
  const lock = read('pnpm-lock.yaml', `${own}\n${project}`);
  assert.deepEqual(Object.fromEntries(lock.direct), { astro: '7.4.13' });
  assert.deepEqual(
    lock.all.map((each) => each.name),
    ['astro'],
    'pnpm itself is not one of the project’s packages',
  );
  assert.equal(readLockfile('pnpm-lock.yaml', `${own}\n---\na: [unclosed`, CONTEXT).kind, 'unreadable');
  assert.equal(readLockfile('pnpm-lock.yaml', `${own}\n---\nbase: &a [1]\nother: *a\n`, CONTEXT).kind, 'unreadable', 'YAML aliases are refused');
});

test('npm 1: nested dependencies are walked', () => {
  const lock = read(
    'package-lock.json',
    JSON.stringify({
      lockfileVersion: 1,
      dependencies: {
        astro: {
          version: '7.4.13',
          resolved: 'https://registry.npmjs.org/astro/-/astro-7.4.13.tgz',
          dependencies: { vite: { version: '7.0.0', resolved: 'https://registry.npmjs.org/vite/-/v.tgz' } },
        },
      },
    }),
  );
  assert.equal(lock.direct.get('astro'), '7.4.13');
  assert.ok(lock.all.some((each) => each.name === 'vite' && each.version === '7.0.0'));
});

test('pnpm 9 and 6: importers give the direct versions, peers suffixes are dropped', () => {
  const current = read(
    'pnpm-lock.yaml',
    [
      "lockfileVersion: '9.0'",
      'importers:',
      '  .:',
      '    dependencies:',
      '      astro:',
      '        specifier: ^7.4.0',
      '        version: 7.4.13(@types/node@22.0.0)',
      '      local-thing:',
      '        specifier: link:../local',
      '        version: link:../local',
      'packages:',
      '  astro@7.4.13:',
      '    resolution: {integrity: sha512-abc}',
      '  tarball-thing@1.0.0:',
      '    resolution: {integrity: sha512-def, tarball: https://example.corp/t.tgz}',
      '',
    ].join('\n'),
  );
  assert.equal(current.direct.get('astro'), '7.4.13');
  assert.equal(current.direct.has('local-thing'), false);
  assert.deepEqual(
    current.all.map((each) => `${each.name}@${each.version}:${each.registry}`),
    ['astro@7.4.13:true', 'tarball-thing@1.0.0:false'],
  );
  const older = read(
    'pnpm-lock.yaml',
    ["lockfileVersion: '6.0'", 'packages:', '  /@astrojs/mdx@4.3.0:', '    resolution: {integrity: sha512-x}', ''].join('\n'),
  );
  assert.equal(older.all[0]?.name, '@astrojs/mdx');
});

test('Yarn classic and Yarn 2+', () => {
  const classic = read(
    'yarn.lock',
    [
      '# yarn lockfile v1',
      '',
      'astro@^7.4.0:',
      '  version "7.4.13"',
      '  resolved "https://registry.yarnpkg.com/astro/-/astro-7.4.13.tgz#abc"',
      '',
      '"@astrojs/mdx@^4.0.0", "@astrojs/mdx@^4.1.0":',
      '  version "4.3.0"',
      '  resolved "https://registry.yarnpkg.com/@astrojs/mdx/-/mdx-4.3.0.tgz"',
      '',
    ].join('\n'),
  );
  assert.deepEqual(Object.fromEntries(classic.direct), { astro: '7.4.13', '@astrojs/mdx': '4.3.0' });
  assert.ok(classic.all.every((each) => each.registry));
  const berry = read(
    'yarn.lock',
    [
      '__metadata:',
      '  version: 8',
      '',
      '"astro@npm:^7.4.0":',
      '  version: 7.4.13',
      '  resolution: "astro@npm:7.4.13"',
      '',
      '"site@workspace:.":',
      '  version: 0.0.0-use.local',
      '  resolution: "site@workspace:."',
      '',
    ].join('\n'),
  );
  assert.equal(berry.direct.get('astro'), '7.4.13');
  assert.equal(berry.all.length, 1, 'the workspace itself is not a package');
});

test('Bun’s text lock, with its trailing commas', () => {
  const lock = read(
    'bun.lock',
    `{
  "lockfileVersion": 1,
  "workspaces": { "": { "dependencies": { "astro": "^7.4.0", }, }, },
  "packages": {
    "astro": ["astro@7.4.13", "", {}, "sha512-x"],
    "astro/vite": ["vite@7.1.0", "", {}, "sha512-y"],
    "odd": "not a tuple",
  },
}`,
  );
  assert.equal(lock.direct.get('astro'), '7.4.13');
  assert.equal(lock.complete, false, 'an entry it could not place makes the read incomplete');
  assert.deepEqual(parseJsonWithCommas('{ "a": "x,]", "b": [1, 2,], }'), { a: 'x,]', b: [1, 2] });
});

test('pnpm’s packages from elsewhere have no version to ask about, and do not make the read incomplete', () => {
  // As pnpm 11 (format 9) and pnpm 8 (format 6) write a folder, a link, a packed file and Git; 12 writes Git as an address.
  const format9 = `lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      astro: { specifier: ^7.4.0, version: 7.4.13 }
      folder-lib: { specifier: 'file:./folder', version: 'file:folder' }
      git-lib: { specifier: 'github:a/b', version: 'git+https://github.com/a/b.git#abc' }
      linked-lib: { specifier: 'link:./linked', version: 'link:linked' }
packages:
  astro@7.4.13:
    resolution: { integrity: sha512-a }
  folder-lib@file:folder:
    resolution: { directory: folder, type: directory }
  git-lib@git+https://github.com/a/b.git#abc:
    resolution: { commit: abc, repo: 'https://github.com/a/b.git', type: git }
    version: 3.0.1
  hub-lib@https://codeload.github.com/a/b/tar.gz/abc:
    resolution: { tarball: 'https://codeload.github.com/a/b/tar.gz/abc' }
    version: 3.0.1
  tar-lib@file:tar-lib-1.0.0.tgz:
    resolution: { integrity: sha512-b, tarball: 'file:tar-lib-1.0.0.tgz' }
    version: 1.0.0
`;
  const format6 = `lockfileVersion: '6.0'
dependencies:
  astro: { specifier: ^7.4.0, version: 7.4.13 }
  folder-lib: { specifier: 'file:./folder', version: 'file:folder' }
packages:
  /astro@7.4.13:
    resolution: { integrity: sha512-a }
  file:folder:
    resolution: { directory: folder, type: directory }
    name: folder-lib
`;
  for (const [text, elsewhere] of [
    [format9, 4],
    [format6, 1],
  ] as const) {
    const lock = readLockfile('pnpm-lock.yaml', text, { specs: SPECS, importer: '' });
    assert.ok(lock.kind === 'read');
    assert.equal(lock.complete, true);
    assert.deepEqual([...lock.direct], [['astro', '7.4.13']], 'a folder or an address is never shown as a version');
    const sent = lock.all.filter((entry) => entry.registry).map((entry) => `${entry.name}@${entry.version}`);
    assert.deepEqual(sent, ['astro@7.4.13'], 'only packages of the public registry are ever sent');
    assert.equal(lock.all.length - sent.length, elsewhere, 'the others are counted as not checked');
  }
  const damaged = readLockfile('pnpm-lock.yaml', "lockfileVersion: '9.0'\npackages:\n  astro@nonsense: {}\n", { specs: SPECS, importer: '' });
  assert.ok(damaged.kind === 'read' && !damaged.complete, 'a version that is none of these is still a damaged entry');
});

test('Bun’s packages from elsewhere have no version to ask about, and do not make the read incomplete', () => {
  const lock = readLockfile(
    'bun.lock',
    `{
  "lockfileVersion": 3,
  "workspaces": { "": { "name": "top" }, "apps/web": { "name": "web", "dependencies": { "astro": "^7.4.0" } } },
  "packages": {
    "@astrojs/mdx": ["@astrojs/mdx@4.0.1", "https://packages.example.com/@astrojs/mdx/-/mdx-4.0.1.tgz", {}, "sha512-a"],
    "alias": ["real@1.0.0", "", {}, "sha512-b"],
    "astro": ["astro@6.0.0", "", {}, "sha512-c"],
    "web/astro": ["astro@7.4.13", "", {}, "sha512-d"],
    "folder": ["folder@file:folder", {}],
    "git-lib": ["git-lib@git+ssh://git@example.com/a/b.git#abc", {}, "abc"],
    "hub-lib": ["hub-lib@github:a/b#abc", {}, "a-b-abc", "sha512-e"],
    "tar-lib": ["tar-lib@./tar-lib.tgz", {}, "sha512-f"],
    "web": ["web@workspace:apps/web"],
  },
}`,
    { specs: new Map([...SPECS, ['alias', 'npm:real@1.0.0']]), importer: 'apps/web' },
  );
  assert.ok(lock.kind === 'read');
  assert.equal(lock.complete, true);
  assert.equal(lock.direct.get('astro'), '7.4.13', 'a workspace member’s own version goes before the shared one');
  assert.equal(lock.direct.get('alias'), '1.0.0');
  assert.equal(lock.entries.get('web/astro'), '7.4.13');
  const sent = lock.all.filter((entry) => entry.registry).map((entry) => `${entry.name}@${entry.version}`);
  assert.deepEqual(sent, ['real@1.0.0', 'astro@6.0.0', 'astro@7.4.13'], 'only packages of the public registry are ever sent');
  assert.equal(lock.all.filter((entry) => !entry.registry).length, 5, 'the others are counted as not checked');
});

test('damaged, binary and oversized lockfiles are said to be so', () => {
  assert.equal(readLockfile('package-lock.json', '{ nope', CONTEXT).kind, 'unreadable');
  assert.equal(readLockfile('package-lock.json', '[]', CONTEXT).kind, 'unreadable');
  assert.equal(readLockfile('pnpm-lock.yaml', 'a: [unclosed', CONTEXT).kind, 'unreadable');
  assert.equal(readLockfile('pnpm-lock.yaml', 'base: &a [1]\nother: *a\n', CONTEXT).kind, 'unreadable', 'YAML aliases are refused');
  assert.equal(readLockfile('bun.lockb', '\u0000binary', CONTEXT).kind, 'binary');
  assert.equal(readLockfile('package-lock.json', ' '.repeat(48 * 1024 * 1024 + 1), CONTEXT).kind, 'unreadable');
  const odd = readLockfile('package-lock.json', JSON.stringify({ packages: { 'node_modules/x': { version: 'not-semver' } } }), CONTEXT);
  assert.ok(odd.kind === 'read' && !odd.complete && odd.all.length === 0);
});

test('conflicting lockfiles are reported, and the stronger one still decides', (context) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-lock-conflict-')));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'package.json'), '{}');
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{}');
  fs.writeFileSync(path.join(root, 'yarn.lock'), '');
  assert.deepEqual(packageManagerOf(root), { manager: 'yarn', source: 'lockfile', folder: root, conflicts: ['npm'] });
  fs.writeFileSync(path.join(root, 'package.json'), '{ "packageManager": "npm@10.9.9" }');
  assert.deepEqual(packageManagerOf(root), { manager: 'npm', source: 'field', folder: root, conflicts: ['yarn'] });
});

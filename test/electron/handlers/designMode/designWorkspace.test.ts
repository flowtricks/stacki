// Goal: Design mode opens a site that is a member of a workspace, whichever package manager installed it, and its copy
// is as sealed as any other: nothing in it leads out, and the workspace is only ever read. The packages of such a site
// are links into the workspace root's store (pnpm, Bun isolated) or at the root alone (Bun hoisted). It was refused,
// or on macOS opened with links that led nowhere. A package that is really anywhere else is still refused.
// Method: a workspace is installed by the real pnpm and the real Bun from the tests' own registry, and copied by the
// function the mode calls; the copy is asked what Node and the app find in it, every link in it is followed, and the
// workspace is compared with itself before. What must be refused is laid out by hand, one folder outside each time.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { createSandbox, sandboxesRoot, type SandboxResult } from '#dist/electron/handlers/designMode/designSandbox.js';
import { isPathWithin } from '#dist/electron/lib/platform.js';
import { resolveAstroBin } from '#dist/electron/project/projectFiles.js';
import { bunSite } from '../../../helpers/bunSite.ts';
import { longTemporaryFolder } from '../../../helpers/longTemporaryFolder.ts';
import { pnpmSite } from '../../../helpers/pnpmSite.ts';

const PAGE = '<h1>Hello</h1>\n';
const LIBRARY = {
  astro: { '1.0.0': { manifest: { bin: { astro: 'index.js' }, dependencies: { vite: '1.0.0' } } } },
  vite: { '1.0.0': {} },
};
const MEMBERS = {
  'apps/site/package.json': '{"name":"site","private":true,"dependencies":{"astro":"1.0.0"}}',
  'apps/site/src/pages/index.astro': PAGE,
  'apps/other/package.json': '{"name":"other","version":"1.0.0"}',
};

const WORKSPACES = [
  {
    name: 'pnpm',
    install: (context: TestContext) =>
      pnpmSite(context, { library: LIBRARY, manifest: {}, files: { ...MEMBERS, 'pnpm-workspace.yaml': 'packages:\n  - apps/*\n' } }),
  },
  ...(['isolated', 'hoisted'] as const).map((layout) => ({
    name: `Bun ${layout}`,
    install: (context: TestContext) => bunSite(context, { layout, library: LIBRARY, manifest: { workspaces: ['apps/*'] }, files: MEMBERS }),
  })),
];

/** Every entry under `folder`: a file's text, and what a link says. Links are not followed, so the walk ends. */
function contents(folder: string): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  const pending = [folder];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    for (const entry of fs.readdirSync(next, { withFileTypes: true })) {
      const full = path.join(next, entry.name);
      if (entry.isSymbolicLink()) {
        found.set(full, `link ${fs.readlinkSync(full)}`);
      } else if (entry.isDirectory()) {
        pending.push(full);
      } else {
        found.set(full, fs.readFileSync(full, 'base64'));
      }
    }
  }
  return found;
}

/** Asserts that no link of the copy leads out of it; how many it has. */
function assertSealed(root: string): number {
  const links = [...contents(root)].filter(([, text]) => text.startsWith('link ')).map(([file]) => file);
  const real = fs.realpathSync.native(root);
  for (const link of links) {
    assert.ok(fs.existsSync(link), `${link} leads to a file of the copy`);
    assert.ok(isPathWithin(real, fs.realpathSync.native(link)), `${link} stays in the copy`);
  }
  return links.length;
}

for (const workspace of WORKSPACES) {
  test(`a site of a ${workspace.name} workspace is copied with the packages it runs on, sealed`, async (context) => {
    const { root, parent } = await workspace.install(context);
    const before = contents(root);
    const created = await createSandbox({ appDataRoot: path.join(parent, 'data'), realRoot: path.join(root, 'apps', 'site') });
    assert.ok(created.ok, JSON.stringify(created));
    const { live, root: sandbox } = created.sandbox;
    assert.equal(path.basename(live), 'site', 'the window names the person’s site');
    assert.equal(fs.readFileSync(path.join(live, 'src/pages/index.astro'), 'utf8'), PAGE);

    const real = fs.realpathSync.native(sandbox);
    const astro = createRequire(path.join(live, 'package.json')).resolve('astro');
    const vite = createRequire(astro).resolve('vite');
    for (const found of [astro, vite]) {
      assert.ok(isPathWithin(real, fs.realpathSync.native(found)), `${found} is the copy’s own`);
    }
    const command = resolveAstroBin(live);
    assert.ok(command !== undefined, 'the preview finds its astro command');
    assert.ok(isPathWithin(sandbox, command));

    assertSealed(sandbox);
    assert.equal(fs.existsSync(path.join(path.dirname(live), 'other')), false, 'no other project of the workspace is copied');
    assert.deepEqual(contents(root), before, 'the workspace is only read');
  });
}

interface Workspace {
  readonly appData: string;
  readonly outside: string;
  readonly site: string;
  readonly at: (relative: string) => string;
  readonly link: (target: string, relative: string) => void;
}

/** A workspace by hand: `apps/site`, whose astro is a link to the root's, beside a folder that is not the workspace's. */
function handWorkspace(context: TestContext): Workspace {
  const base = longTemporaryFolder('stacki-design-workspace-');
  context.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const at = (relative: string): string => path.join(base, 'workspace', ...relative.split('/'));
  const write = (file: string, text: string): void => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  // Whole paths, as every junction on Windows has: the copy's links must be made again on each system.
  const link = (target: string, relative: string): void => {
    fs.mkdirSync(path.dirname(at(relative)), { recursive: true });
    fs.symlinkSync(target, at(relative), 'junction');
  };
  const outside = path.join(base, 'outside');
  write(path.join(outside, 'package.json'), '{"name":"outside"}');
  write(at('package.json'), '{"private":true,"workspaces":["apps/*"]}');
  write(at('apps/site/package.json'), '{"name":"site","dependencies":{"astro":"1.0.0"}}');
  write(at('apps/site/src/pages/index.astro'), PAGE);
  write(at('node_modules/.pnpm/astro@1.0.0/node_modules/astro/package.json'), '{"name":"astro"}');
  link(at('node_modules/.pnpm/astro@1.0.0/node_modules/astro'), 'apps/site/node_modules/astro');
  return { appData: path.join(base, 'data'), outside, site: at('apps/site'), at, link };
}

const copyOf = (workspace: Workspace): Promise<SandboxResult> => createSandbox({ appDataRoot: workspace.appData, realRoot: workspace.site });

test('links written with whole paths name the copy’s own packages, and one a package has to elsewhere is left out', async (context) => {
  const workspace = handWorkspace(context);
  workspace.link(workspace.outside, 'node_modules/.pnpm/astro@1.0.0/node_modules/stray');
  const created = await copyOf(workspace);
  assert.ok(created.ok);
  const { live, root } = created.sandbox;
  assert.equal(assertSealed(root), 1, 'only the site’s link to astro');
  assert.equal(fs.readFileSync(path.join(live, 'node_modules/astro/package.json'), 'utf8'), '{"name":"astro"}');
});

const REFUSED: readonly { readonly name: string; readonly change: (workspace: Workspace) => void }[] = [
  { name: 'a package linked to a folder outside the workspace', change: ({ outside, link }) => link(outside, 'apps/site/node_modules/stray') },
  { name: 'a scoped package linked there', change: ({ outside, link }) => link(outside, 'apps/site/node_modules/@acme/stray') },
  {
    name: 'a link to the root’s node_modules that goes on to a folder outside',
    change: ({ outside, at, link }) => {
      link(outside, 'node_modules/stray');
      link(at('node_modules/stray'), 'apps/site/node_modules/stray');
    },
  },
  {
    name: 'a dependency the root keeps as a link to another project of the workspace',
    change: ({ at, link }) => {
      fs.mkdirSync(at('apps/ui'));
      fs.writeFileSync(at('apps/ui/package.json'), '{"name":"ui"}');
      fs.writeFileSync(at('apps/site/package.json'), '{"name":"site","dependencies":{"astro":"1.0.0","ui":"workspace:*"}}');
      link(at('apps/ui'), 'node_modules/ui');
    },
  },
  {
    name: 'a root whose whole node_modules is a link to a folder outside',
    change: ({ outside, at, link }) => {
      fs.renameSync(at('node_modules'), path.join(outside, 'node_modules'));
      link(path.join(outside, 'node_modules'), 'node_modules');
    },
  },
  {
    name: 'a site whose whole node_modules is a link to a folder outside',
    change: ({ outside, at, link }) => {
      fs.renameSync(at('apps/site/node_modules'), path.join(outside, 'node_modules'));
      link(path.join(outside, 'node_modules'), 'apps/site/node_modules');
    },
  },
];

for (const { name, change } of REFUSED) {
  test(`${name} is refused, and nothing is made`, async (context) => {
    const workspace = handWorkspace(context);
    change(workspace);
    assert.deepEqual(await copyOf(workspace), { ok: false, reason: 'outside-link' });
    assert.equal(fs.existsSync(sandboxesRoot(workspace.appData)), false);
  });
}

// A chain of configs: each file's text, by its place beside the workspace (`workspace/…`, `outside/…`).
interface ConfigCase {
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
  /** Links to make: the place, then what it leads to. */
  readonly links?: readonly (readonly [string, string])[];
  /** What the copy then holds above the site, packages and the workspace's own package.json aside. */
  readonly copied: readonly string[];
}

const extending = (...files: readonly string[]): string => JSON.stringify({ extends: files });

const CONFIG_CASES: readonly ConfigCase[] = [
  {
    name: 'every file of an extends chain in the workspace is copied, and nothing else a config mentions',
    files: {
      'workspace/apps/site/tsconfig.json':
        '{ // A comment, and no extension on the name.\n "extends": "../../config/base", "references": [{ "path": "../../other" }] }',
      'workspace/config/base.json': '{"extends":"../tsconfig.root.json","files":["../mentioned.json"],"compilerOptions":{"paths":{"@/*":["../mentioned/*"]}}}',
      'workspace/tsconfig.root.json': '{}',
      'workspace/mentioned.json': '{}',
      'workspace/mentioned/index.ts': '',
      'workspace/other/tsconfig.json': '{}',
      'workspace/tsconfig.json': '{}',
    },
    copied: ['config/base.json', 'tsconfig.root.json'],
  },
  {
    name: 'a chain that leads out of the workspace is copied up to there',
    files: {
      'workspace/apps/site/tsconfig.json': extending('../../tsconfig.base.json', '../../../outside/direct.json'),
      'workspace/tsconfig.base.json': extending('../outside/onward.json'),
      'outside/direct.json': '{}',
      'outside/onward.json': extending('../workspace/after.json'),
      'workspace/after.json': '{}',
    },
    copied: ['tsconfig.base.json'],
  },
  {
    name: 'a file or folder of the workspace that is a link to outside is not copied',
    files: {
      'workspace/apps/site/tsconfig.json': extending('../../linked/tsconfig.json'),
      'outside/tsconfig.json': '{}',
    },
    links: [['workspace/linked', 'outside']],
    copied: [],
  },
  {
    name: 'a file that may hold a secret is not copied, whatever extends it',
    files: {
      'workspace/apps/site/tsconfig.json': extending('../../.env.json', '../../.env', '../../.npmrc', '../../server.key'),
      'workspace/.env.json': '{}',
      'workspace/.env': '{}',
      'workspace/.npmrc': '{}',
      'workspace/server.key': '{}',
    },
    copied: [],
  },
  {
    name: 'a chain that comes back to itself ends',
    files: {
      'workspace/apps/site/tsconfig.json': extending('../../tsconfig.base.json'),
      'workspace/tsconfig.base.json': extending('./apps/site/tsconfig.json'),
    },
    copied: ['tsconfig.base.json'],
  },
];

for (const { name, files, links, copied } of CONFIG_CASES) {
  test(name, async (context) => {
    const workspace = handWorkspace(context);
    const base = path.dirname(workspace.outside);
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(base, file)), { recursive: true });
      fs.writeFileSync(path.join(base, file), text);
    }
    for (const [place, target] of links ?? []) {
      fs.symlinkSync(path.join(base, target), path.join(base, place), 'junction');
    }
    const created = await copyOf(workspace);
    assert.ok(created.ok, JSON.stringify(created));
    const { live, root } = created.sandbox;
    const top = path.resolve(live, '..', '..');
    const above = [...contents(top).keys()]
      .filter((file) => !isPathWithin(live, file))
      .map((file) => path.relative(top, file).split(path.sep).join('/'))
      .filter((file) => !file.startsWith('node_modules/') && file !== 'package.json');
    assert.deepEqual(above.sort(), [...copied].sort());
    for (const file of copied) {
      assert.equal(fs.readFileSync(path.join(top, file), 'utf8'), files[`workspace/${file}`]);
    }
    assertSealed(root);
  });
}

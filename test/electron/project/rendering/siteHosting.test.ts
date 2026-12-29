// Goal: Settings > Site's Hosting rows change astro.config's `output` and adapter only as reviewed. Each change is
// planned from disk with the exact config text before and after, the package it installs or may remove, and the pages
// it affects; every case Stacki cannot do safely is refused with a reason; the write installs first (nothing is written
// when the install fails or the config changed since the review), writes exactly the reviewed text, removes a freed
// package only when asked, and undoes byte for byte. The reply parsers refuse each malformed shape.
// Method: temporary Astro projects (no adapter, Vercel, Node, an adapter set by code, one Stacki does not install,
// an `output` set by code, pages built once, on each visit, dynamic with and without getStaticPaths). Every case
// snapshots the whole tree, so "nothing written" is checked over every file. The package manager is a stand-in that
// records its calls: no network, no npm.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { removeAdapter, setOutput, switchAdapter } from '#dist/electron/project/rendering/hostingConfig.js';
import { planHosting } from '#dist/electron/project/rendering/siteHosting.js';
import { applyHosting } from '#dist/electron/handlers/siteHostingHandlers.js';
import { stepOf } from '#dist/electron/project/rendering/renderingSteps.js';
import { applyRelocationStep, inverseStep } from '#dist/electron/project/pageRelocationWrite.js';
import { desktopRenameWriter } from '#dist/electron/project/pageRenameDesktop.js';
import { parseHostingApplyRequest, parseHostingChange, parseHostingPlan } from '#dist/shared/properties/siteHosting.js';

type Files = Readonly<Record<string, string>>;

function project(files: Files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-hosting-')));
  for (const [file, text] of Object.entries(files)) {
    const full = path.join(root, ...file.split('/'));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
  const read = (file: string) => fs.readFileSync(path.join(root, ...file.split('/')), 'utf8');
  const snapshot = (): Files => {
    const found: Record<string, string> = {};
    const pending = [''];
    for (let index = 0; index < pending.length && index < 1_000; index++) {
      const folder = pending[index] ?? '';
      for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
        const file = folder ? folder + '/' + entry.name : entry.name;
        if (file === '.stacki/io') {
          continue;
        }
        if (entry.isDirectory()) {
          pending.push(file);
        } else {
          found[file] = read(file);
        }
      }
    }
    return found;
  };
  return { root, read, snapshot, close: () => fs.rmSync(root, { recursive: true, force: true }) };
}

const PACKAGE = '{\n  "name": "site",\n  "dependencies": { "astro": "*" }\n}\n';
const PLAIN = "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({\n  site: 'https://example.com',\n});\n";
const VERCEL_SERVER =
  "import { defineConfig } from 'astro/config';\nimport vercel from '@astrojs/vercel';\n\nexport default defineConfig({\n  output: 'server',\n  adapter: vercel(),\n  site: 'https://example.com',\n});\n";
const NODE_STATIC =
  "import { defineConfig } from 'astro/config';\nimport node from '@astrojs/node';\n\nexport default defineConfig({\n  adapter: node({ mode: 'standalone' }),\n});\n";
// A spread may set the adapter and the mode: Stacki cannot tell what either is, so the config is code.
const ADAPTER_CODE =
  "import { defineConfig } from 'astro/config';\nimport { shared } from './hosts.mjs';\n\nexport default defineConfig({\n  ...shared,\n});\n";
// An adapter function of the project's own: present, but not one Stacki installs.
const ADAPTER_PICK =
  "import { defineConfig } from 'astro/config';\nimport { pick } from './hosts.mjs';\n\nexport default defineConfig({\n  adapter: pick(),\n});\n";
const ADAPTER_OTHER =
  "import { defineConfig } from 'astro/config';\nimport deno from '@deno/astro-adapter';\n\nexport default defineConfig({\n  adapter: deno(),\n});\n";
const OUTPUT_CODE = "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({\n  output: process.env.OUT,\n});\n";
const ABOUT = '---\nconst title = 1;\n---\n<h1>About</h1>\n';
const LIVE = '---\nexport const prerender = false;\n---\n<h1>Live</h1>\n';
const ONCE = '---\nexport const prerender = true;\n---\n<h1>Once</h1>\n';
const POST_BARE = '---\nconst { slug } = Astro.params;\n---\n<h1>{slug}</h1>\n';

function site(config: string, extra: Files = {}) {
  return project({ 'package.json': PACKAGE, 'astro.config.mjs': config, 'src/pages/about.astro': ABOUT, ...extra });
}

function stand() {
  const calls: string[] = [];
  const installOk = (root: string, name: string) => {
    calls.push('install:' + name);
    return Promise.resolve({ ok: true as const, value: undefined });
  };
  const removeOk = (root: string, name: string) => {
    calls.push('remove:' + name);
    return Promise.resolve({ ok: true as const, value: undefined });
  };
  const fails = (root: string, name: string) => {
    calls.push('fail:' + name);
    return Promise.resolve({ ok: false as const, error: 'stand-in failure' });
  };
  const installFails = (root: string, name: string) => {
    calls.push('fail:' + name);
    return Promise.resolve({ ok: false as const, error: { kind: 'failed' as const, detail: 'stand-in failure' } });
  };
  return { calls, installOk, installFails, removeOk, fails };
}

const writer = (root: string) => (plan: { readonly files: readonly { file: string; before: string; after: string }[] }) => {
  const step = stepOf(root, plan.files);
  const applied = applyRelocationStep(step, desktopRenameWriter());
  return applied.ok ? { ok: true as const, value: step } : applied;
};

test('config: output is taken out for "once", written for "each visit", and refused when code decides it', () => {
  assert.equal(setOutput(VERCEL_SERVER, 'static'), VERCEL_SERVER.replace("  output: 'server',\n", ''));
  assert.equal(setOutput(PLAIN, 'server'), PLAIN.replace('({\n', "({\n  output: 'server',\n"));
  assert.equal(setOutput(PLAIN, 'static'), PLAIN, 'already once: nothing changes');
  assert.equal(setOutput(PLAIN.replace("site: 'https://example.com'", "output: 'static'"), 'server')?.includes("output: 'server'"), true);
  assert.equal(setOutput(OUTPUT_CODE, 'static'), undefined);
  assert.equal(setOutput(OUTPUT_CODE, 'server'), undefined);
  assert.equal(setOutput('export default makeConfig();\n', 'server'), undefined, 'a config built by code is refused');
});

test('config: an adapter is taken out with its import, or switched, and refused when not one Stacki installs', () => {
  const removed = removeAdapter(NODE_STATIC);
  assert.equal(removed, "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({\n});\n");
  const kept = NODE_STATIC.replace('export default', 'console.log(node);\nexport default');
  assert.ok(removeAdapter(kept)?.includes("import node from '@astrojs/node';"), 'an import still used elsewhere stays');
  assert.equal(removeAdapter(ADAPTER_CODE), undefined);
  assert.equal(removeAdapter(ADAPTER_OTHER), undefined);
  assert.equal(removeAdapter(PLAIN), undefined);
  const switched = switchAdapter(NODE_STATIC, 'vercel');
  assert.ok(switched?.includes("import vercel from '@astrojs/vercel';"));
  assert.ok(switched?.includes('adapter: vercel()'));
  assert.ok(!switched?.includes('@astrojs/node'));
});

test('plan: each change names its package, its mode after and the pages it affects; refusals say why', () => {
  const plain = site(PLAIN, { 'src/pages/live.astro': LIVE, 'src/pages/once.astro': ONCE, 'src/pages/blog/[slug].astro': POST_BARE });
  const vercel = site(VERCEL_SERVER, { 'src/pages/live.astro': LIVE, 'src/pages/blog/[slug].astro': POST_BARE });
  try {
    const needs = planHosting(plain.root, { kind: 'mode', mode: 'server' }, undefined);
    assert.ok(!needs.ok);
    assert.equal(needs.error.code, 'needs-adapter');

    const add = planHosting(plain.root, { kind: 'adapter', adapter: 'netlify', then: 'server' }, 'netlify');
    assert.ok(add.ok);
    assert.equal(add.value.install, '@astrojs/netlify');
    assert.equal(add.value.fromHost, true);
    assert.equal(add.value.mode, 'server');
    assert.equal(add.value.removable, undefined);
    assert.deepEqual([...add.value.impact.followPages.names].sort(), ['about.astro', 'blog/[slug].astro']);
    assert.deepEqual(add.value.impact.serverPages.names, [], 'pages that already build on each visit are not news');

    const keep = planHosting(plain.root, { kind: 'adapter', adapter: 'node', then: 'keep-mode' }, 'netlify');
    assert.ok(keep.ok);
    assert.equal(keep.value.fromHost, false);
    assert.equal(keep.value.mode, 'static');
    assert.deepEqual(keep.value.impact.followPages.names, [], 'adding an adapter alone moves no page');

    const once = planHosting(vercel.root, { kind: 'mode', mode: 'static' }, undefined);
    assert.ok(once.ok);
    assert.equal(once.value.install, undefined);
    assert.deepEqual(once.value.impact.serverPages.names, ['live.astro']);
    assert.deepEqual(once.value.impact.needsPaths.names, ['blog/[slug].astro']);

    const none = planHosting(vercel.root, { kind: 'no-adapter' }, undefined);
    assert.ok(none.ok);
    assert.equal(none.value.removable, '@astrojs/vercel');
    assert.equal(none.value.mode, 'static', 'a site built on each visit is built once again without its adapter');
    assert.ok(!none.value.files[0]?.after.includes('vercel'));
    assert.ok(!none.value.files[0]?.after.includes("output: 'server'"));

    const same = planHosting(vercel.root, { kind: 'adapter', adapter: 'vercel', then: 'keep-mode' }, undefined);
    assert.ok(!same.ok);
    assert.equal(same.error.code, 'unchanged');
    const noneTwice = planHosting(plain.root, { kind: 'no-adapter' }, undefined);
    assert.ok(!noneTwice.ok);
  } finally {
    plain.close();
    vercel.close();
  }
  for (const [config, code] of [
    [ADAPTER_CODE, 'config-code'],
    [ADAPTER_OTHER, 'adapter-other'],
    [ADAPTER_PICK, 'adapter-other'],
    [OUTPUT_CODE, 'config-code'],
  ] as const) {
    const each = site(config);
    try {
      const planned = planHosting(each.root, { kind: 'adapter', adapter: 'node', then: 'keep-mode' }, undefined);
      assert.ok(!planned.ok, config);
      assert.equal(planned.error.code, code);
      assert.ok(planned.error.messageRef !== undefined, 'a refusal carries the words to show');
    } finally {
      each.close();
    }
  }
  const missing = project({ 'package.json': PACKAGE });
  try {
    const planned = planHosting(missing.root, { kind: 'mode', mode: 'server' }, undefined);
    assert.ok(!planned.ok);
    assert.equal(planned.error.code, 'no-config');
  } finally {
    missing.close();
  }
});

test('apply: installs first, writes the reviewed text, undoes byte for byte; the package stays after undo', async () => {
  const plain = site(PLAIN);
  const pm = stand();
  try {
    const before = plain.snapshot();
    const change = { kind: 'adapter', adapter: 'vercel', then: 'server' } as const;
    const planned = planHosting(plain.root, change, undefined);
    assert.ok(planned.ok);
    const written = await applyHosting(
      plain.root,
      { change, revision: planned.value.revision, removePackage: false },
      undefined,
      { install: pm.installOk, remove: pm.removeOk },
      writer(plain.root),
    );
    assert.ok(written.ok);
    assert.deepEqual(pm.calls, ['install:@astrojs/vercel']);
    assert.equal(plain.read('astro.config.mjs'), planned.value.files[0]?.after);
    assert.ok(applyRelocationStep(inverseStep(written.value.written), desktopRenameWriter()).ok);
    assert.deepEqual(plain.snapshot(), before);
  } finally {
    plain.close();
  }
});

test('apply: a failed install, a stale review or a refused plan writes nothing', async () => {
  const plain = site(PLAIN);
  const pm = stand();
  try {
    const before = plain.snapshot();
    const change = { kind: 'adapter', adapter: 'node', then: 'keep-mode' } as const;
    const planned = planHosting(plain.root, change, undefined);
    assert.ok(planned.ok);
    const failed = await applyHosting(
      plain.root,
      { change, revision: planned.value.revision, removePackage: false },
      undefined,
      { install: pm.installFails, remove: pm.removeOk },
      writer(plain.root),
    );
    assert.ok(!failed.ok);
    assert.equal(failed.error.code, 'install-failed');
    assert.deepEqual(plain.snapshot(), before);

    fs.writeFileSync(path.join(plain.root, 'astro.config.mjs'), PLAIN.replace('example.com', 'example.org'));
    const moved = plain.snapshot();
    const stale = await applyHosting(
      plain.root,
      { change, revision: planned.value.revision, removePackage: false },
      undefined,
      { install: pm.installOk, remove: pm.removeOk },
      writer(plain.root),
    );
    assert.ok(!stale.ok);
    assert.equal(stale.error.code, 'changed');
    assert.deepEqual(plain.snapshot(), moved);
    assert.deepEqual(pm.calls, ['fail:@astrojs/node'], 'nothing ran for the stale review');
  } finally {
    plain.close();
  }
});

test('apply: a freed package is removed only when asked, after the config; a failed removal keeps the write', async () => {
  for (const [removePackage, remove, expected] of [
    [false, 'ok', false],
    [true, 'ok', true],
    [true, 'fails', false],
  ] as const) {
    const vercel = site(VERCEL_SERVER);
    const pm = stand();
    try {
      const planned = planHosting(vercel.root, { kind: 'no-adapter' }, undefined);
      assert.ok(planned.ok);
      const written = await applyHosting(
        vercel.root,
        { change: { kind: 'no-adapter' }, revision: planned.value.revision, removePackage },
        undefined,
        { install: pm.installOk, remove: remove === 'ok' ? pm.removeOk : pm.fails },
        writer(vercel.root),
      );
      assert.ok(written.ok);
      assert.equal(written.value.packageRemoved, expected);
      assert.equal(vercel.read('astro.config.mjs'), planned.value.files[0]?.after);
      assert.deepEqual(pm.calls, removePackage ? [(remove === 'ok' ? 'remove:' : 'fail:') + '@astrojs/vercel'] : []);
    } finally {
      vercel.close();
    }
  }
});

test('contract: requests and plans are parsed, and each malformed shape is refused', () => {
  assert.deepEqual(parseHostingChange({ kind: 'mode', mode: 'server' }), { kind: 'mode', mode: 'server' });
  assert.throws(() => parseHostingChange({ kind: 'mode', mode: 'unknown' }));
  assert.throws(() => parseHostingChange({ kind: 'adapter', adapter: 'deno', then: 'server' }));
  assert.throws(() => parseHostingChange({ kind: 'adapter', adapter: 'node', then: 'later' }));
  assert.throws(() => parseHostingChange({ kind: 'drop' }));
  const revision = 'a'.repeat(64);
  assert.throws(() => parseHostingApplyRequest({ change: { kind: 'mode', mode: 'static' }, revision, removePackage: true }), /removes no package/);
  const plan = {
    change: { kind: 'adapter', adapter: 'node', then: 'keep-mode' },
    revision,
    adapter: 'node',
    fromHost: false,
    install: '@astrojs/node',
    removable: undefined,
    mode: 'static',
    files: [{ file: 'astro.config.mjs', before: 'a', after: 'b' }],
    impact: { serverPages: { names: [] }, followPages: { names: [] }, needsPaths: { names: [] } },
  };
  assert.equal(parseHostingPlan(plan).install, '@astrojs/node');
  assert.throws(() => parseHostingPlan({ ...plan, install: 'left-pad' }));
  assert.throws(() => parseHostingPlan({ ...plan, install: '@astrojs/vercel' }), /chosen adapter/);
  assert.throws(() => parseHostingPlan({ ...plan, files: [] }));
  assert.throws(() => parseHostingPlan({ ...plan, files: [{ file: '../x', before: 'a', after: 'b' }] }));
  assert.throws(() => parseHostingPlan({ ...plan, files: [{ file: 'astro.config.mjs', before: 'a', after: 'a' }] }));
  assert.throws(() => parseHostingPlan({ ...plan, change: { kind: 'mode', mode: 'static' } }), /installs and removes nothing/);
  const pages = Array.from({ length: 2_000 }, (_, index) => `page${index}.astro`);
  assert.equal(parseHostingPlan({ ...plan, impact: { ...plan.impact, followPages: { names: pages } } }).impact.followPages.names.length, 2_000);
});

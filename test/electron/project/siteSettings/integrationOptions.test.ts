// Goal: Settings > Site's Add-ons rows read astro.config's `integrations` array without running it: one entry per item,
// its package from the import, each option as plain data (editable), a nested group, or code (read-only, with its value
// when a top-level `const` of the file writes it plainly). An edit replaces only the one literal (same quote mark,
// nothing reformatted), keeps its kind, and is refused when it cannot be confirmed; a removal takes the item and its
// now-unused import out and keeps the list well formed. Through the handler: a stale review writes nothing, the
// package is removed only when asked and only when package.json lists it, and the step undoes byte for byte.
// Method: config texts in memory for the reader and editor; temporary projects for plan and apply, snapshotting
// every file. The package manager is a stand-in that records its calls: no network, no npm.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { editIntegrations, readIntegrations } from '#dist/electron/project/siteSettings/integrationOptions.js';
import { applyIntegration, planIntegration, readIntegrationsView } from '#dist/electron/handlers/siteIntegrationsHandlers.js';
import { stepOf } from '#dist/electron/project/rendering/renderingSteps.js';
import { applyRelocationStep, inverseStep } from '#dist/electron/project/pageRelocationWrite.js';
import { desktopRenameWriter } from '#dist/electron/project/pageRenameDesktop.js';
import { parseIntegrationApplyRequest, parseIntegrationEdit, parseIntegrationsView, type IntegrationEdit } from '#dist/shared/properties/siteIntegrations.js';
import { toDigest } from '#dist/shared/core/brand.js';

const CONFIG = [
  "import { defineConfig } from 'astro/config';",
  'import sitemap from "@astrojs/sitemap";',
  "import mdx from '@astrojs/mdx';",
  "import react from '@astrojs/react';",
  '',
  "const sitemapSettings = { extraUrls: ['https://example.com/a'] };",
  '',
  'export default defineConfig({',
  '  integrations: [',
  '    sitemap({',
  '      customPages: sitemapSettings.extraUrls,',
  '      filter: (page) => !page.includes("/draft/"),',
  "      changefreq: 'weekly',",
  '      priority: 0.7,',
  "      i18n: { defaultLocale: 'en', locales: { en: 'en-US' } },",
  '    }),',
  "    mdx({ gfm: true, remarkPlugins: ['a', 'b'] }),",
  '    react(),',
  '  ],',
  '});',
  '',
].join('\n');

test('read: one entry per item, options as data, groups or code, with values traced inside the file', () => {
  const { entries, more } = readIntegrations(CONFIG);
  assert.equal(more, 0);
  assert.deepEqual(
    entries.map((entry) => [entry.packageName, entry.direct]),
    [
      ['@astrojs/sitemap', true],
      ['@astrojs/mdx', true],
      ['@astrojs/react', true],
    ],
  );
  const option = (entry: number, key: string) => entries[entry]?.options.find((each) => each.key === key);
  assert.deepEqual(option(0, 'customPages'), {
    kind: 'code',
    key: 'customPages',
    path: ['customPages'],
    line: 11,
    code: 'sitemapSettings.extraUrls',
    resolved: '["https://example.com/a"]',
  });
  assert.deepEqual(option(0, 'filter'), {
    kind: 'code',
    key: 'filter',
    path: ['filter'],
    line: 12,
    code: '(page) => !page.includes("/draft/")',
    resolved: undefined,
  });
  assert.deepEqual(option(0, 'changefreq'), { kind: 'value', key: 'changefreq', path: ['changefreq'], line: 13, value: 'weekly' });
  assert.deepEqual(option(0, 'priority'), { kind: 'value', key: 'priority', path: ['priority'], line: 14, value: 0.7 });
  // One level of nesting is a group; deeper is shown as code.
  assert.deepEqual(option(0, 'i18n'), {
    kind: 'group',
    key: 'i18n',
    path: ['i18n'],
    line: 15,
    options: [
      { kind: 'value', key: 'defaultLocale', path: ['i18n', 'defaultLocale'], line: 15, value: 'en' },
      { kind: 'code', key: 'locales', path: ['i18n', 'locales'], line: 15, code: "{ en: 'en-US' }", resolved: undefined },
    ],
  });
  assert.deepEqual(option(1, 'remarkPlugins'), { kind: 'value', key: 'remarkPlugins', path: ['remarkPlugins'], line: 17, value: ['a', 'b'] });
  assert.deepEqual(entries[2]?.options, []);
  // The view the screen receives parses with the screen's own parser.
  assert.equal(parseIntegrationsView({ revision: 'a'.repeat(64), file: 'astro.config.mjs', entries, more }).entries.length, 3);
});

test('read: a conditional item is listed as not direct; an array built by code or no config lists nothing', () => {
  const conditional = CONFIG.replace('    react(),', '    ...(process.env.REACT ? [react()] : []),');
  const read = readIntegrations(conditional);
  assert.equal(read.entries.length, 3);
  assert.equal(read.entries[2]?.direct, false);
  assert.deepEqual(readIntegrations(CONFIG.replace(/integrations: \[[\s\S]*?\n  \],/, 'integrations: makeIntegrations(),')).entries, []);
  assert.deepEqual(readIntegrations('export default makeConfig();\n').entries, []);
});

test('edit: one literal is replaced in place, keeping its quote mark and kind; everything else stays', () => {
  const weekly = editIntegrations(CONFIG, { kind: 'set', index: 0, path: ['changefreq'], value: 'daily' });
  assert.equal(weekly, CONFIG.replace("changefreq: 'weekly'", "changefreq: 'daily'"));
  assert.equal(editIntegrations(CONFIG, { kind: 'set', index: 0, path: ['priority'], value: 0.5 }), CONFIG.replace('priority: 0.7', 'priority: 0.5'));
  assert.equal(editIntegrations(CONFIG, { kind: 'set', index: 1, path: ['gfm'], value: false }), CONFIG.replace('gfm: true', 'gfm: false'));
  assert.equal(editIntegrations(CONFIG, { kind: 'set', index: 1, path: ['remarkPlugins'], value: ['a'] }), CONFIG.replace("['a', 'b']", "['a']"));
  assert.equal(
    editIntegrations(CONFIG, { kind: 'set', index: 0, path: ['i18n', 'defaultLocale'], value: 'fr' }),
    CONFIG.replace("defaultLocale: 'en'", "defaultLocale: 'fr'"),
  );
  assert.equal(editIntegrations(CONFIG, { kind: 'set', index: 0, path: ['changefreq'], value: "it's" }), CONFIG.replace("'weekly'", "'it\\'s'"));
});

test('edit: code, a different kind, a missing path or entry, and a non-finite number are refused', () => {
  const refused: readonly IntegrationEdit[] = [
    { kind: 'set', index: 0, path: ['customPages'], value: ['x'] },
    { kind: 'set', index: 0, path: ['filter'], value: 'x' },
    { kind: 'set', index: 0, path: ['priority'], value: 'high' },
    { kind: 'set', index: 0, path: ['changefreq'], value: 3 },
    { kind: 'set', index: 0, path: ['missing'], value: 'x' },
    { kind: 'set', index: 9, path: ['changefreq'], value: 'x' },
    { kind: 'set', index: 0, path: ['priority'], value: Number.NaN },
  ];
  for (const edit of refused) {
    assert.equal(editIntegrations(CONFIG, edit), undefined, JSON.stringify(edit));
  }
});

test('edit: a removal takes the item and its unused import out and keeps the list well formed', () => {
  const noReact = editIntegrations(CONFIG, { kind: 'remove', index: 2 });
  assert.ok(noReact !== undefined);
  assert.ok(!noReact.includes('@astrojs/react'));
  assert.ok(!noReact.includes('react()'));
  assert.equal(readIntegrations(noReact).entries.length, 2);
  const noSitemap = editIntegrations(CONFIG, { kind: 'remove', index: 0 });
  assert.ok(noSitemap !== undefined);
  assert.ok(!noSitemap.includes('sitemap('));
  assert.ok(!noSitemap.includes('@astrojs/sitemap'));
  assert.ok(noSitemap.includes('const sitemapSettings'), 'the person’s own declarations stay');
  assert.deepEqual(
    readIntegrations(noSitemap).entries.map((entry) => entry.packageName),
    ['@astrojs/mdx', '@astrojs/react'],
  );
  const inline = "import { defineConfig } from 'astro/config';\nimport mdx from '@astrojs/mdx';\n\nexport default defineConfig({ integrations: [mdx()] });\n";
  assert.equal(
    editIntegrations(inline, { kind: 'remove', index: 0 }),
    "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({ integrations: [] });\n",
  );
  const used = CONFIG.replace('export default', 'console.log(react);\nexport default');
  assert.ok(editIntegrations(used, { kind: 'remove', index: 2 })?.includes("import react from '@astrojs/react';"), 'an import still used stays');
});

function project() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-addons-')));
  fs.writeFileSync(path.join(root, 'package.json'), '{ "name": "site", "dependencies": { "astro": "*", "@astrojs/mdx": "*" } }\n');
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), CONFIG);
  const snapshot = () => Object.fromEntries(['package.json', 'astro.config.mjs'].map((file) => [file, fs.readFileSync(path.join(root, file), 'utf8')]));
  return { root, snapshot, close: () => fs.rmSync(root, { recursive: true, force: true }) };
}

const writer = (root: string) => (plan: { readonly files: readonly { file: string; before: string; after: string }[] }) => {
  const step = stepOf(root, plan.files);
  const applied = applyRelocationStep(step, desktopRenameWriter());
  return applied.ok ? { ok: true as const, value: step } : applied;
};

test('apply: writes the reviewed text, undoes byte for byte; a stale review writes nothing', async () => {
  const site = project();
  const calls: string[] = [];
  const remove = (_root: string, name: string) => {
    calls.push(name);
    return Promise.resolve({ ok: true as const, value: undefined });
  };
  try {
    const before = site.snapshot();
    assert.equal(readIntegrationsView(site.root).entries.length, 3);
    const edit = { kind: 'set', index: 0, path: ['changefreq'], value: 'daily' } as const;
    const planned = planIntegration(site.root, edit);
    assert.ok(planned.ok);
    assert.equal(planned.value.removable, undefined);
    const written = await applyIntegration(site.root, { edit, revision: planned.value.revision, removePackage: false }, remove, writer(site.root));
    assert.ok(written.ok);
    assert.ok(site.snapshot()['astro.config.mjs']?.includes("changefreq: 'daily'"));
    assert.ok(applyRelocationStep(inverseStep(written.value.written), desktopRenameWriter()).ok);
    assert.deepEqual(site.snapshot(), before);

    const stale = await applyIntegration(site.root, { edit, revision: toDigest('b'.repeat(64)), removePackage: false }, remove, writer(site.root));
    assert.ok(!stale.ok);
    assert.equal(stale.error.code, 'changed');
    assert.deepEqual(site.snapshot(), before);
    assert.deepEqual(calls, []);
  } finally {
    site.close();
  }
});

test('apply: a removal offers only a listed package, and removes it only when asked', async () => {
  const site = project();
  const calls: string[] = [];
  const remove = (_root: string, name: string) => {
    calls.push(name);
    return Promise.resolve({ ok: true as const, value: undefined });
  };
  try {
    const notListed = planIntegration(site.root, { kind: 'remove', index: 2 });
    assert.ok(notListed.ok);
    assert.equal(notListed.value.removable, undefined, 'react is not in package.json: nothing to remove');
    const listed = planIntegration(site.root, { kind: 'remove', index: 1 });
    assert.ok(listed.ok);
    assert.equal(listed.value.removable, '@astrojs/mdx');
    const written = await applyIntegration(
      site.root,
      { edit: { kind: 'remove', index: 1 }, revision: listed.value.revision, removePackage: true },
      remove,
      writer(site.root),
    );
    assert.ok(written.ok);
    assert.equal(written.value.packageRemoved, true);
    assert.deepEqual(calls, ['@astrojs/mdx']);
  } finally {
    site.close();
  }
});

test('contract: each malformed edit or request is refused', () => {
  assert.throws(() => parseIntegrationEdit({ kind: 'set', index: 0, path: [], value: 'x' }));
  assert.throws(() => parseIntegrationEdit({ kind: 'set', index: 0, path: ['a', 'b', 'c'], value: 'x' }));
  assert.throws(() => parseIntegrationEdit({ kind: 'set', index: -1, path: ['a'], value: 'x' }));
  assert.throws(() => parseIntegrationEdit({ kind: 'set', index: 0, path: ['a'], value: { nested: true } }));
  assert.throws(() => parseIntegrationEdit({ kind: 'set', index: 0, path: ['a'], value: Number.POSITIVE_INFINITY }));
  assert.throws(() => parseIntegrationEdit({ kind: 'set', index: 0, path: ['a'], value: 'x'.repeat(2_001) }));
  assert.throws(() => parseIntegrationEdit({ kind: 'set', index: 0, path: ['a'], value: Array(101).fill('x') }));
  assert.throws(() => parseIntegrationEdit({ kind: 'rename', index: 0 }));
  assert.throws(() => parseIntegrationApplyRequest({ edit: { kind: 'set', index: 0, path: ['a'], value: 1 }, revision: 'a'.repeat(64), removePackage: true }));
  assert.deepEqual(parseIntegrationEdit({ kind: 'remove', index: 3 }), { kind: 'remove', index: 3 });
});

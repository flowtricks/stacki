// Goal: the Site settings service describes what astro.config says for every setting the screen offers (plain,
// code, not set, or written in a form it does not edit), previews a change as the exact lines it swaps and what
// it affects, writes it through the host's port as one step that reads back, and undoes and redoes it; a change
// over a file edited meanwhile, a port that fails, a setting decided by code, an untested Astro or a caller
// without permission all leave the project exactly as it was. Method: temporary projects (a stand-in installed
// Astro, no network), driven through the same service Desktop calls, with the whole folder compared before and
// after, and a port that fails on demand. Request and reply parsers get good and bad shapes.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { plainTextPort } from '#dist/electron/project/changeSteps/textFiles.js';
import type { TextFilePort } from '#dist/electron/project/changeSteps/textSteps.js';
import { SiteSettingsService } from '#dist/electron/project/siteSettings/siteSettingsService.js';
import {
  parseSiteChangeRequest,
  parseSiteSaveRequest,
  type SiteChange,
  type SiteSettingsState,
} from '#dist/shared/properties/siteSettings/siteSettingsContract.js';
import { parseSiteChanged, parseSitePlan, parseSiteResult, parseSiteSettingsState } from '#dist/shared/properties/siteSettings/siteSettingsReplies.js';

const ALL = { siteSettings: true, code: true };

const CONFIG = [
  "import { defineConfig } from 'astro/config';",
  "import sitemap from '@astrojs/sitemap';",
  "import cloudflare from '@astrojs/cloudflare';",
  '',
  'const port = Number(process.env.PORT ?? 4321);',
  '',
  '// Our site.',
  'export default defineConfig({',
  "  site: 'https://example.com',",
  "  output: 'static',",
  '  adapter: cloudflare(),',
  '  integrations: [sitemap()],',
  '  server: { port, host: "0.0.0.0" },',
  "  i18n: { defaultLocale: 'en', locales: ['en', 'fr'] },",
  "  redirects: { '/old': '/new' },",
  '  env: { schema: { API_URL: envField.string({ context: "server", access: "public" }) } },',
  '});',
  '',
].join('\n');

function project(files: Readonly<Record<string, string>> = {}): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-site-')));
  const all: Record<string, string> = {
    'package.json': '{ "dependencies": { "astro": "^7", "@astrojs/sitemap": "^3" } }\n',
    'node_modules/astro/package.json': '{ "name": "astro", "version": "7.4.13" }\n',
    'astro.config.mjs': CONFIG,
    'src/pages/index.astro': '<a href="/about">About</a>\n',
    'src/pages/about.astro': '<link rel="canonical" href="https://example.com/about/" />\n',
    'src/pages/blog/[slug].astro': '---\n---\n',
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

function snapshot(root: string): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const file = path.join(entry.parentPath, entry.name);
      out[path.relative(root, file)] = fs.readFileSync(file, 'utf8');
    }
  }
  return out;
}

// What a reply carries after the IPC boundary: the screen only ever sees parsed values.
function described(service: SiteSettingsService, root: string): SiteSettingsState {
  const read = parseSiteResult(JSON.parse(JSON.stringify(service.read(root, ALL))), parseSiteSettingsState);
  assert.ok(read.ok);
  return read.value;
}

function view(state: SiteSettingsState, field: string): unknown {
  return state.fields.find((each) => each.field === field);
}

test('every setting is described as the config writes it', (context) => {
  const root = project();
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const state = described(new SiteSettingsService({ port: plainTextPort }), root);
  assert.equal(state.block, undefined);
  assert.equal(state.configFile, 'astro.config.mjs');
  assert.deepEqual(view(state, 'site'), { field: 'site', state: 'value', value: 'https://example.com' });
  assert.deepEqual(view(state, 'base'), { field: 'base', state: 'unset' });
  assert.deepEqual(view(state, 'serverPort'), { field: 'serverPort', state: 'code' }, 'a variable is code');
  assert.deepEqual(view(state, 'serverHost'), { field: 'serverHost', state: 'unsupported', written: '"0.0.0.0"' }, 'a host name is shown as written');
  assert.deepEqual(view(state, 'i18nLocales'), { field: 'i18nLocales', state: 'value', value: ['en', 'fr'] });
  assert.deepEqual(state.output, { kind: 'value', value: 'static' });
  assert.deepEqual(state.adapter, { kind: 'value', value: '@astrojs/cloudflare' });
  assert.deepEqual(state.integrations, [{ name: '@astrojs/sitemap', direct: true }]);
  assert.equal(state.integrationsByCode, false);
  assert.deepEqual(state.envNames, { kind: 'names', names: ['API_URL'] });
  assert.equal(state.redirectsCount, 1);
});

test('a change is previewed as the lines it swaps and what it affects, then written, read back, undone and redone', (context) => {
  const root = project();
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new SiteSettingsService({ port: plainTextPort });
  const before = snapshot(root);
  const state = described(service, root);
  const request = parseSiteChangeRequest({
    revision: state.revision,
    changes: [
      { field: 'site', value: 'https://new.example.com' },
      { field: 'trailingSlash', value: 'never' },
    ],
  });
  const plan = parseSiteResult(JSON.parse(JSON.stringify(service.preview(root, request, ALL))), parseSitePlan);
  assert.ok(plan.ok);
  assert.deepEqual(plan.value.changes[0]?.removed, ["  site: 'https://example.com',"]);
  assert.deepEqual(plan.value.changes[0]?.added, ["  trailingSlash: 'never',", "  site: 'https://new.example.com',"]);
  assert.deepEqual(plan.value.impact.examples[0], { before: 'https://example.com/', after: 'https://new.example.com/' });
  assert.ok(plan.value.impact.examples.some((example) => example.before === 'https://example.com/about/' && example.after === 'https://new.example.com/about'));
  assert.deepEqual(plan.value.impact.files, [{ file: 'src/pages/about.astro', reason: 'site-address' }]);
  assert.equal(plan.value.impact.searchFiles, true);
  assert.deepEqual(snapshot(root), before, 'a preview writes nothing');

  const changed = parseSiteResult(JSON.parse(JSON.stringify(service.change(root, request, ALL))), parseSiteChanged);
  assert.ok(changed.ok);
  const config = fs.readFileSync(path.join(root, 'astro.config.mjs'), 'utf8');
  assert.equal(config, CONFIG.replace("  site: 'https://example.com',", "  trailingSlash: 'never',\n  site: 'https://new.example.com',"));
  assert.deepEqual(view(changed.value.state, 'trailingSlash'), { field: 'trailingSlash', state: 'value', value: 'never' });
  const token = changed.value.undo;
  assert.ok(token !== undefined);

  assert.ok(service.revert(root, { token, direction: 'undo' }, ALL).ok);
  assert.deepEqual(snapshot(root), before, 'undo puts every byte back');
  assert.ok(service.revert(root, { token, direction: 'redo' }, ALL).ok);
  assert.equal(fs.readFileSync(path.join(root, 'astro.config.mjs'), 'utf8'), config);
});

test('taking a setting out lets Astro’s default apply; turning languages off takes out i18n whole', (context) => {
  const root = project();
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new SiteSettingsService({ port: plainTextPort });
  const state = described(service, root);
  const off = service.change(
    root,
    {
      revision: state.revision,
      changes: [
        { field: 'i18nDefaultLocale', value: undefined },
        { field: 'i18nLocales', value: undefined },
      ],
    },
    ALL,
  );
  assert.ok(off.ok);
  assert.equal(fs.readFileSync(path.join(root, 'astro.config.mjs'), 'utf8'), CONFIG.replace("  i18n: { defaultLocale: 'en', locales: ['en', 'fr'] },\n", ''));
});

test('a language setup must keep its default among its languages', (context) => {
  const root = project();
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new SiteSettingsService({ port: plainTextPort });
  const before = snapshot(root);
  const state = described(service, root);
  const refused = service.change(root, { revision: state.revision, changes: [{ field: 'i18nLocales', value: ['fr', 'de'] }] }, ALL);
  assert.deepEqual(refused, { ok: false, error: { code: 'invalid' } });
  const half = service.change(root, { revision: state.revision, changes: [{ field: 'i18nLocales', value: undefined }] }, ALL);
  assert.deepEqual(half, { ok: false, error: { code: 'invalid' } });
  assert.deepEqual(snapshot(root), before);
});

test('refusals leave the project as it was', (context) => {
  const root = project();
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new SiteSettingsService({ port: plainTextPort });
  const before = snapshot(root);
  const state = described(service, root);
  const change = (changes: readonly SiteChange[], caller = ALL): unknown => service.change(root, { revision: state.revision, changes }, caller);
  assert.deepEqual(change([{ field: 'serverPort', value: 3000 }]), { ok: false, error: { code: 'set-in-code' } }, 'a port built by code');
  assert.deepEqual(change([{ field: 'base', value: '/docs' }], { siteSettings: true, code: false }), { ok: false, error: { code: 'needs-permission' } });
  assert.deepEqual(service.read(root, { siteSettings: false, code: true }), { ok: false, error: { code: 'needs-permission' } });
  assert.deepEqual(service.change(root, parseSiteChangeRequest({ revision: 'b'.repeat(64), changes: [{ field: 'base', value: '/docs' }] }), ALL), {
    ok: false,
    error: { code: 'changed' },
  });
  assert.deepEqual(snapshot(root), before);
});

test('a file edited after it was read is never written over, and a failing port puts everything back', (context) => {
  const root = project();
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const edited = 'export default {};\n';
  // The file changes between the plan and the write: the port's own check refuses it.
  const racing: (root: string) => TextFilePort = (folder) => {
    const plain = plainTextPort(folder);
    return {
      ...plain,
      writeText: (file, before, after) => {
        fs.writeFileSync(path.join(folder, file), edited);
        return plain.writeText(file, before, after);
      },
    };
  };
  const service = new SiteSettingsService({ port: racing });
  const state = described(service, root);
  const result = service.change(root, { revision: state.revision, changes: [{ field: 'base', value: '/docs' }] }, ALL);
  assert.deepEqual(result, { ok: false, error: { code: 'changed' } });
  assert.equal(fs.readFileSync(path.join(root, 'astro.config.mjs'), 'utf8'), edited);

  const second = project();
  context.after(() => fs.rmSync(second, { recursive: true, force: true }));
  const before = snapshot(second);
  const failing = new SiteSettingsService({ port: (folder) => ({ ...plainTextPort(folder), writeText: () => ({ ok: false, error: 'filesystem' }) }) });
  const fresh = described(failing, second);
  assert.deepEqual(failing.change(second, { revision: fresh.revision, changes: [{ field: 'base', value: '/docs' }] }, ALL), {
    ok: false,
    error: { code: 'filesystem' },
  });
  assert.deepEqual(snapshot(second), before);
});

test('an undo over a file changed since is refused; an unknown step is gone', (context) => {
  const root = project();
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new SiteSettingsService({ port: plainTextPort });
  const state = described(service, root);
  const changed = service.change(root, { revision: state.revision, changes: [{ field: 'base', value: '/docs' }] }, ALL);
  assert.ok(changed.ok);
  const token = changed.value.undo ?? '';
  fs.appendFileSync(path.join(root, 'astro.config.mjs'), '// edited by hand\n');
  const after = snapshot(root);
  assert.deepEqual(service.revert(root, { token, direction: 'undo' }, ALL), { ok: false, error: { code: 'changed' } });
  assert.deepEqual(snapshot(root), after);
  assert.deepEqual(service.revert(root, { token: 'nope', direction: 'undo' }, ALL), { ok: false, error: { code: 'undo-gone' } });
});

test('an Astro this was not tested with, or a config that is code, only looks', (context) => {
  const old = project({ 'node_modules/astro/package.json': '{ "version": "5.12.0" }\n' });
  const computed = project({ 'astro.config.mjs': "export default defineConfig(() => ({ site: 'https://a.com' }));\n" });
  const missing = project();
  fs.rmSync(path.join(missing, 'astro.config.mjs'));
  context.after(() => [old, computed, missing].forEach((root) => fs.rmSync(root, { recursive: true, force: true })));
  const service = new SiteSettingsService({ port: plainTextPort });
  assert.equal(described(service, old).block, 'astro-untested');
  assert.equal(described(service, computed).block, 'config-code');
  const none = described(service, missing);
  assert.equal(none.block, 'config-missing');
  assert.ok(
    none.fields.every((field) => field.state === 'unset'),
    'without a config every setting is Astro’s default',
  );
  const state = described(service, old);
  assert.deepEqual(service.change(old, { revision: state.revision, changes: [{ field: 'base', value: '/docs' }] }, ALL), {
    ok: false,
    error: { code: 'blocked' },
  });
});

test('the {} view saves only text that still reads as code, over the text it opened', (context) => {
  const root = project();
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new SiteSettingsService({ port: plainTextPort });
  const source = service.readSource(root, ALL);
  assert.ok(source.ok);
  assert.equal(source.value.text, CONFIG);
  assert.deepEqual(service.saveSource(root, { revision: source.value.revision, text: 'export default {' }, ALL), { ok: false, error: { code: 'invalid' } });
  assert.deepEqual(service.readSource(root, { siteSettings: true, code: false }), { ok: false, error: { code: 'needs-permission' } });
  const saved = service.saveSource(root, { revision: source.value.revision, text: `${CONFIG}// note\n` }, ALL);
  assert.ok(saved.ok);
  assert.deepEqual(service.saveSource(root, { revision: source.value.revision, text: CONFIG }, ALL), { ok: false, error: { code: 'changed' } });
  assert.ok(service.revert(root, { token: saved.value.undo ?? '', direction: 'undo' }, ALL).ok);
  assert.equal(fs.readFileSync(path.join(root, 'astro.config.mjs'), 'utf8'), CONFIG);
});

test('request parsers refuse every bad shape', () => {
  const revision = 'a'.repeat(64);
  assert.deepEqual(parseSiteChangeRequest({ revision, changes: [{ field: 'serverPort', value: 3000 }] }).changes, [{ field: 'serverPort', value: 3000 }]);
  assert.deepEqual(
    parseSiteChangeRequest({ revision, changes: [{ field: 'prefetch', value: { prefetchAll: true, defaultStrategy: 'viewport' } }] }).changes[0]?.value,
    {
      prefetchAll: true,
      defaultStrategy: 'viewport',
    },
  );
  for (const bad of [
    undefined,
    { revision, changes: [] },
    { revision, changes: [{ field: 'vite', value: {} }] },
    { revision, changes: [{ field: 'site', value: 'ftp://x' }] },
    { revision, changes: [{ field: 'site', value: 'https://user@x.com' }] },
    { revision, changes: [{ field: 'base', value: 'docs' }] },
    { revision, changes: [{ field: 'base', value: '/a b' }] },
    { revision, changes: [{ field: 'base', value: '/a//b' }] },
    { revision, changes: [{ field: 'trailingSlash', value: 'sometimes' }] },
    { revision, changes: [{ field: 'serverPort', value: 0 }] },
    { revision, changes: [{ field: 'serverPort', value: 70_000 }] },
    { revision, changes: [{ field: 'serverPort', value: '3000' }] },
    { revision, changes: [{ field: 'i18nLocales', value: [] }] },
    { revision, changes: [{ field: 'i18nLocales', value: ['en', 'en'] }] },
    { revision, changes: [{ field: 'i18nLocales', value: ['english language'] }] },
    { revision, changes: [{ field: 'imageDomains', value: ['https://cdn.com'] }] },
    { revision, changes: [{ field: 'prefetch', value: { prefetchAll: true, other: 1 } }] },
    { revision, changes: [{ field: 'prefetch', value: { defaultStrategy: 'always' } }] },
    { revision, changes: Array.from({ length: 9 }, () => ({ field: 'base', value: '/' })) },
    {
      revision,
      changes: [
        { field: 'base', value: '/' },
        { field: 'base', value: '/x' },
      ],
    },
    { revision: 'x', changes: [{ field: 'base', value: '/' }] },
  ]) {
    assert.throws(() => parseSiteChangeRequest(bad), String(JSON.stringify(bad)).slice(0, 120));
  }
  // A config of any size saves (AGENTS.md rule 11): past the old 1,000,000 characters.
  assert.equal(parseSiteSaveRequest({ revision, text: 'x'.repeat(2_000_000) }).text.length, 2_000_000);
  assert.throws(
    () => parseSiteSettingsState({ revision, fields: [{ field: 'site', state: 'value', value: 'not a url' }] }),
    'a reply with a bad value is refused',
  );
});

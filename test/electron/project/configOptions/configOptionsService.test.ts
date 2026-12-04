// Goal: the Config service reads every catalog option as astro.config writes it (plain, set in code, not set, or
// written in a shape the screen does not edit), and writes each control type's values as minimal text edits that
// read back exactly: switches, choices, text, numbers, lists, text-or-list, key/value maps and Site settings' own
// fields. Nested options are created where no parent exists (`vite.build.cssTarget` with no `vite`, beside an
// existing `vite` block, beside a `plugins` array) in the file's own quoting, indentation and trailing-comma style,
// and comments survive. Code is never rewritten, invalid values never reach the file, an option newer than the
// project's Astro is refused, and one undo puts every byte back. Method: temporary projects (a stand-in installed
// Astro package, no network) driven through the same service Desktop calls, with replies sent through JSON and the
// reply parsers as the IPC boundary does, and the whole folder compared before and after each refusal.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { plainTextPort } from '#dist/electron/project/changeSteps/textFiles.js';
import { ConfigOptionsService } from '#dist/electron/project/configOptions/configOptionsService.js';
import { parseConfigChangeRequest, type ConfigOptionsState, type OptionView } from '#dist/shared/properties/configOptions/configOptionsContract.js';
import { parseConfigChanged, parseConfigOptionsState, parseConfigPlan, parseConfigResult } from '#dist/shared/properties/configOptions/configOptionsReplies.js';
import { CONFIG_OPTIONS_LIMITS } from '#dist/shared/properties/configOptions/configOptionsLimits.js';
import { measureSpeedFactor } from '../../../helpers/scaleFixtures.ts';

const ALL = { config: true, code: true };

function project(config: string, files: Readonly<Record<string, string>> = {}, version = '7.4.13'): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-config-')));
  const all: Record<string, string> = {
    'package.json': '{ "dependencies": { "astro": "^7" } }\n',
    'node_modules/astro/package.json': `{ "name": "astro", "version": "${version}" }\n`,
    'astro.config.mjs': config,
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

function described(service: ConfigOptionsService, root: string): ConfigOptionsState {
  const read = parseConfigResult(JSON.parse(JSON.stringify(service.read(root, ALL))), parseConfigOptionsState);
  assert.ok(read.ok);
  return read.value;
}

function view(state: ConfigOptionsState, id: string): OptionView {
  return state.options.find((each) => each.id === id) ?? { id, state: 'unset' };
}

const configText = (root: string): string => fs.readFileSync(path.join(root, 'astro.config.mjs'), 'utf8');

/** Writes one set of changes through the request parser, as the IPC boundary does, and returns the reply. */
function write(service: ConfigOptionsService, root: string, changes: readonly { readonly id: string; readonly value?: unknown }[]) {
  const state = described(service, root);
  const request = parseConfigChangeRequest({ revision: state.revision, changes });
  return parseConfigResult(JSON.parse(JSON.stringify(service.change(root, request, ALL))), parseConfigChanged);
}

function scratch(context: { readonly after: (fn: () => void) => void }, config: string, files?: Readonly<Record<string, string>>, version?: string): string {
  const root = project(config, files, version);
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

const RICH = [
  "import { defineConfig } from 'astro/config';",
  "import tailwindcss from '@tailwindcss/vite';",
  '',
  'const SITE_URL = process.env.SITE ?? "https://example.com";',
  '',
  '// The site.',
  'export default defineConfig({',
  '  site: SITE_URL,',
  "  compressHTML: 'jsx',",
  '  server: { allowedHosts: true },',
  '  vite: {',
  '    // Tailwind runs as a Vite plugin.',
  '    plugins: [tailwindcss()],',
  "    resolve: { alias: { '@components': '/src/components' } },",
  '  },',
  '});',
  '',
].join('\n');

test('every option is described as the config writes it: plain, set in code, not set, or written another way', (context) => {
  const root = scratch(context, RICH);
  const state = described(new ConfigOptionsService({ port: plainTextPort }), root);
  assert.equal(state.block, undefined);
  assert.equal(state.astroVersion, '7.4.13');
  assert.deepEqual(view(state, 'site'), { id: 'site', state: 'code', code: 'site: SITE_URL' }, 'an expression is code, shown as written');
  assert.deepEqual(view(state, 'compressHTML'), { id: 'compressHTML', state: 'value', value: 'jsx', code: "compressHTML: 'jsx'" });
  assert.deepEqual(view(state, 'server.allowedHosts'), { id: 'server.allowedHosts', state: 'unsupported', code: 'allowedHosts: true' });
  assert.deepEqual(view(state, 'vite.resolve.alias'), {
    id: 'vite.resolve.alias',
    state: 'value',
    value: { '@components': '/src/components' },
    code: "alias: { '@components': '/src/components' }",
  });
  assert.deepEqual(view(state, 'vite.build.cssTarget'), { id: 'vite.build.cssTarget', state: 'unset' });
  assert.deepEqual(state.plugins, { kind: 'list', names: ['tailwindcss'] });
  assert.deepEqual(view(state, 'vite.plugins'), { id: 'vite.plugins', state: 'code', code: 'plugins: [tailwindcss()]' }, 'plugin calls are code, only listed');
});

test('vite.build.cssTarget is created where no vite block exists, in the file’s own style', (context) => {
  const config = 'import { defineConfig } from "astro/config"\n\nexport default defineConfig({\n\tsite: "https://example.com"\n})\n';
  const root = scratch(context, config);
  const service = new ConfigOptionsService({ port: plainTextPort });
  const written = write(service, root, [{ id: 'vite.build.cssTarget', value: 'safari15.4' }]);
  assert.ok(written.ok);
  assert.equal(
    configText(root),
    'import { defineConfig } from "astro/config"\n\nexport default defineConfig({\n\tvite: {\n\t\tbuild: { cssTarget: "safari15.4" }\n\t},\n\tsite: "https://example.com"\n})\n',
    'double quotes, tabs and no trailing comma, as the file writes them',
  );
  assert.deepEqual(view(written.value.state, 'vite.build.cssTarget'), {
    id: 'vite.build.cssTarget',
    state: 'value',
    value: 'safari15.4',
    code: 'cssTarget: "safari15.4"',
  });
});

test('vite.build.cssTarget joins an existing vite block with a plugins array, keeping comments and the plugins', (context) => {
  const root = scratch(context, RICH);
  const service = new ConfigOptionsService({ port: plainTextPort });
  const before = configText(root);
  const written = write(service, root, [{ id: 'vite.build.cssTarget', value: ['safari15.4', 'chrome100'] }]);
  assert.ok(written.ok);
  assert.equal(configText(root), before.replace('  vite: {\n', "  vite: {\n    build: { cssTarget: ['safari15.4', 'chrome100'] },\n"));
  assert.match(configText(root), /\/\/ Tailwind runs as a Vite plugin\.\n {4}plugins: \[tailwindcss\(\)\],/);
  // One target is written as text, as Vite takes either.
  const one = write(service, root, [{ id: 'vite.build.cssTarget', value: 'esnext' }]);
  assert.ok(one.ok);
  assert.match(configText(root), /build: \{ cssTarget: 'esnext' \},/);
  // An existing `build` object takes a sibling, never a second `build`.
  const sibling = write(service, root, [{ id: 'vite.build.sourcemap', value: 'hidden' }]);
  assert.ok(sibling.ok);
  assert.match(configText(root), /build: \{ sourcemap: 'hidden', cssTarget: 'esnext' \},/);
});

test('each control type writes and reads back: switch, choice, text, number, list, map, patterns and a Site settings field', (context) => {
  const root = scratch(context, "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({\n  site: 'https://example.com',\n});\n");
  const service = new ConfigOptionsService({ port: plainTextPort });
  const cases: readonly { readonly id: string; readonly value: unknown; readonly text: RegExp | string }[] = [
    { id: 'vite.css.devSourcemap', value: true, text: /css: \{ devSourcemap: true \}/ },
    { id: 'build.inlineStylesheets', value: 'never', text: /build: \{ inlineStylesheets: 'never' \}/ },
    { id: 'scopedStyleStrategy', value: 'class', text: /scopedStyleStrategy: 'class',/ },
    { id: 'outDir', value: './public-build', text: /outDir: '\.\/public-build',/ },
    { id: 'vite.build.assetsInlineLimit', value: 0, text: /assetsInlineLimit: 0/ },
    { id: 'vite.optimizeDeps.include', value: ['react', '@scope/pkg'], text: /optimizeDeps: \{ include: \['react', '@scope\/pkg'\] \}/ },
    {
      id: 'vite.resolve.alias',
      value: { '@lib': '/src/lib', '~': './src' },
      text: "resolve: {\n      alias: { '@lib': '/src/lib', '~': './src' },\n    }",
    },
    { id: 'i18n.fallback', value: { fr: 'en' }, text: /fallback: \{ fr: 'en' \}/ },
    { id: 'server.port', value: 4400, text: /server: \{ port: 4400 \}/ },
    { id: 'prefetch', value: { prefetchAll: true, defaultStrategy: 'viewport' }, text: /prefetch: \{ prefetchAll: true, defaultStrategy: 'viewport' \}/ },
    { id: 'experimental.incrementalBuild', value: true, text: /experimental: \{ incrementalBuild: true \}/ },
    { id: 'image.breakpoints', value: [640, 1280], text: /breakpoints: \[640, 1280\]/ },
    {
      id: 'image.remotePatterns',
      value: [{ protocol: 'https', hostname: '**.example.com', pathname: '/images/**' }, { hostname: 'cdn.example.com' }],
      text: /remotePatterns: \[\s*\{ protocol: 'https', hostname: '\*\*\.example\.com', pathname: '\/images\/\*\*' \},\s*\{ hostname: 'cdn\.example\.com' \},?\s*\]/,
    },
  ];
  for (const each of cases) {
    const written = write(service, root, [{ id: each.id, value: each.value }]);
    assert.ok(written.ok, each.id);
    if (typeof each.text === 'string') {
      assert.ok(configText(root).includes(each.text), each.id);
    } else {
      assert.match(configText(root), each.text, each.id);
    }
    const shown = view(written.value.state, each.id);
    assert.ok(shown.state === 'value', each.id);
    assert.deepEqual(shown.value, each.value, each.id);
  }
  // Reset to default takes the key out and nothing else; an emptied parent object stays as written.
  const before = configText(root);
  const reset = write(service, root, [{ id: 'scopedStyleStrategy' }]);
  assert.ok(reset.ok);
  assert.equal(configText(root), before.replace("  scopedStyleStrategy: 'class',\n", ''));
});

test('the language rules are Site settings’ own: languages and their default change together', (context) => {
  const root = scratch(context, "export default {\n  i18n: { defaultLocale: 'en', locales: ['en', 'fr'] },\n};\n");
  const service = new ConfigOptionsService({ port: plainTextPort });
  const before = snapshot(root);
  assert.deepEqual(write(service, root, [{ id: 'i18n.locales', value: ['fr', 'de'] }]), { ok: false, error: { code: 'invalid' } });
  assert.deepEqual(snapshot(root), before);
  const off = write(service, root, [{ id: 'i18n.locales' }, { id: 'i18n.defaultLocale' }]);
  assert.ok(off.ok);
  assert.equal(configText(root), 'export default {\n};\n');
});

test('code is never rewritten; invalid and unknown values never reach the file', (context) => {
  const root = scratch(context, RICH);
  const service = new ConfigOptionsService({ port: plainTextPort });
  const before = snapshot(root);
  assert.deepEqual(
    write(service, root, [{ id: 'site', value: 'https://new.example.com' }]),
    { ok: false, error: { code: 'set-in-code' } },
    'site: SITE_URL stays',
  );
  const refusedValues: readonly { readonly id: string; readonly value: unknown }[] = [
    { id: 'outDir', value: '../outside' },
    { id: 'outDir', value: '/etc' },
    { id: 'outDir', value: '.' },
    { id: 'publicDir', value: 'C:\\public' },
    { id: 'vite.resolve.alias', value: { '@up': '../../secrets' } },
    { id: 'vite.resolve.alias', value: { '@abs': '/Users/../etc' } },
    { id: 'vite.build.cssTarget', value: 'safari 15' },
    { id: 'vite.build.cssTarget', value: 'baseline-widely-available' },
    { id: 'vite.build.assetsInlineLimit', value: -1 },
    { id: 'vite.build.assetsInlineLimit', value: 1.5 },
    { id: 'vite.build.sourcemap', value: 'yes' },
    { id: 'compressHTML', value: 'jsx\nmore' },
    { id: 'build.concurrency', value: 0 },
    { id: 'image.objectPosition', value: 'center; color: red' },
    { id: 'vite.optimizeDeps.include', value: Array.from({ length: CONFIG_OPTIONS_LIMITS.listItemsMax + 1 }, (_, index) => `p${index}`) },
    { id: 'vite.optimizeDeps.include', value: ['react', 'react'] },
    { id: 'env.schema', value: { API_KEY: 'secret' } },
    { id: 'vite.plugins', value: [] },
    { id: 'output', value: 'server' },
    { id: 'not.an.option', value: true },
  ];
  for (const each of refusedValues) {
    assert.throws(() => parseConfigChangeRequest({ revision: 'a'.repeat(64), changes: [each] }), Error, `${each.id} = ${JSON.stringify(each.value)}`);
  }
  assert.throws(() => parseConfigChangeRequest({ revision: 'a'.repeat(64), changes: [] }));
  assert.throws(() =>
    parseConfigChangeRequest({
      revision: 'a'.repeat(64),
      changes: Array.from({ length: CONFIG_OPTIONS_LIMITS.changesMax + 1 }, (_, index) => ({ id: index % 2 === 0 ? 'outDir' : 'srcDir' })),
    }),
  );
  assert.deepEqual(snapshot(root), before);
});

test('an option newer than the project’s Astro is shown but refused; another Astro major only looks', (context) => {
  const older = scratch(context, 'export default {};\n', {}, '7.1.0');
  const service = new ConfigOptionsService({ port: plainTextPort });
  const before = snapshot(older);
  assert.deepEqual(
    write(service, older, [{ id: 'experimental.incrementalBuild', value: true }]),
    { ok: false, error: { code: 'newer-astro' } },
    'added in 7.2',
  );
  assert.ok(write(service, older, [{ id: 'experimental.collectionStorage', value: 'chunked' }]).ok, 'added in 7.1');
  const sixth = scratch(context, 'export default {};\n', {}, '6.3.0');
  assert.equal(described(service, sixth).block, 'astro-untested');
  assert.deepEqual(write(service, sixth, [{ id: 'outDir', value: './out' }]), { ok: false, error: { code: 'blocked' } });
  assert.notDeepEqual(snapshot(older), before);
});

test('a change is previewed as the lines it swaps, written as one step, undone and redone byte for byte', (context) => {
  const root = scratch(context, RICH);
  const service = new ConfigOptionsService({ port: plainTextPort });
  const before = snapshot(root);
  const state = described(service, root);
  const request = parseConfigChangeRequest({ revision: state.revision, changes: [{ id: 'vite.build.cssTarget', value: 'safari15.4' }] });
  const plan = parseConfigResult(JSON.parse(JSON.stringify(service.preview(root, request, ALL))), parseConfigPlan);
  assert.ok(plan.ok);
  assert.deepEqual(plan.value.changes[0]?.removed, []);
  assert.deepEqual(plan.value.changes[0]?.added, ["    build: { cssTarget: 'safari15.4' },"]);
  assert.deepEqual(snapshot(root), before, 'a preview writes nothing');
  const changed = parseConfigResult(JSON.parse(JSON.stringify(service.change(root, request, ALL))), parseConfigChanged);
  assert.ok(changed.ok);
  const after = configText(root);
  const token = changed.value.undo;
  assert.ok(token !== undefined);
  assert.ok(service.revert(root, { token, direction: 'undo' }, ALL).ok);
  assert.deepEqual(snapshot(root), before, 'undo puts every byte back');
  assert.ok(service.revert(root, { token, direction: 'redo' }, ALL).ok);
  assert.equal(configText(root), after);
  // A stale revision and a caller without Code permission are refused, and nothing changes.
  const now = snapshot(root);
  assert.deepEqual(service.change(root, request, ALL), { ok: false, error: { code: 'changed' } });
  assert.deepEqual(service.change(root, { ...request, revision: described(service, root).revision }, { config: true, code: false }), {
    ok: false,
    error: { code: 'needs-permission' },
  });
  assert.deepEqual(service.read(root, { config: false, code: true }), { ok: false, error: { code: 'needs-permission' } });
  assert.deepEqual(snapshot(root), now);
});

test('a config at the size bound is read; one past it only looks, and replies stay inside their bounds', (context) => {
  const filler = `// ${'x'.repeat(200)}\n`;
  const base = "export default {\n  outDir: './dist',\n};\n";
  const large = filler.repeat(Math.floor((1_000_000 - base.length) / filler.length)) + base;
  const root = scratch(context, large);
  const service = new ConfigOptionsService({ port: plainTextPort });
  // 5 s on the reference machine, scaled by how much slower this one runs the same fixed workload (scaleFixtures.ts).
  const readMsBound = Math.round(5_000 * measureSpeedFactor());
  const started = performance.now();
  const state = described(service, root);
  const readMs = performance.now() - started;
  assert.ok(readMs <= readMsBound, `a large config is read in bounded time (${Math.round(readMs)} ms, bound ${readMsBound} ms)`);
  assert.deepEqual(view(state, 'outDir'), { id: 'outDir', state: 'value', value: './dist', code: "outDir: './dist'" });
  const over = scratch(context, `${filler.repeat(5000)}${base}`);
  assert.equal(described(service, over).block, 'config-unreadable');
  // A huge expression is shown cut, never in full.
  const wide = scratch(context, `export default {\n  base: process.env.BASE ?? '${'a'.repeat(20_000)}',\n};\n`);
  const code = view(described(service, wide), 'base');
  assert.ok(code.state === 'code');
  assert.ok(code.code.length <= CONFIG_OPTIONS_LIMITS.snippetCharsMax);
  assert.ok(code.code.endsWith('…'));
});

test('reply parsers refuse what a host never sends', () => {
  const good = {
    revision: 'a'.repeat(64),
    block: undefined,
    options: [],
    integrations: [],
    integrationsByCode: false,
    output: { kind: 'unset' },
    adapter: { kind: 'value', value: '@astrojs/node' },
    plugins: { kind: 'none' },
    envNames: { kind: 'none' },
    envSchema: { kind: 'fields', fields: [{ kind: 'field', name: 'API_URL', type: 'string', context: 'server', access: 'secret', optional: false }] },
    validateSecrets: { kind: 'value', value: true },
  };
  assert.ok(parseConfigOptionsState(good));
  const bad: readonly unknown[] = [
    { ...good, options: [{ id: 'nope', state: 'unset' }] },
    { ...good, options: [{ id: 'outDir', state: 'value', value: '../up', code: '' }] },
    { ...good, options: [{ id: 'outDir', state: 'weird' }] },
    { ...good, options: [{ id: 'outDir', state: 'code', code: 'x'.repeat(CONFIG_OPTIONS_LIMITS.snippetCharsMax + 1) }] },
    {
      ...good,
      options: [
        { id: 'outDir', state: 'unset' },
        { id: 'outDir', state: 'unset' },
      ],
    },
    { ...good, plugins: { kind: 'list', names: Array.from({ length: CONFIG_OPTIONS_LIMITS.pluginsMax + 1 }, () => 'p') } },
    { ...good, block: 'nope' },
    { ...good, output: { kind: 'weird' } },
    { ...good, adapter: { kind: 'value' } },
    { ...good, integrationsByCode: 'yes' },
    { ...good, envSchema: { kind: 'fields', fields: [{ kind: 'field', name: 'A', type: 'date', optional: false }] } },
    {
      ...good,
      envSchema: {
        kind: 'fields',
        fields: [
          { kind: 'code', name: 'A' },
          { kind: 'code', name: 'A' },
        ],
      },
    },
    { ...good, validateSecrets: { kind: 'value', value: 'yes' } },
  ];
  for (const each of bad) {
    assert.throws(() => parseConfigOptionsState(each));
  }
  assert.throws(() => parseConfigResult({ ok: false, error: { code: 'unheard-of' } }, parseConfigOptionsState));
});

test('the old Site screen’s facts and address review now come with Config: hosting, add-ons and what an address change affects', (context) => {
  const config = [
    "import { defineConfig } from 'astro/config';",
    "import node from '@astrojs/node';",
    "import sitemap from '@astrojs/sitemap';",
    '',
    'export default defineConfig({',
    "  site: 'https://example.com',",
    "  output: 'server',",
    "  adapter: node({ mode: 'standalone' }),",
    '  integrations: [sitemap()],',
    '});',
    '',
  ].join('\n');
  const root = scratch(context, config, {
    'src/pages/index.astro': '<a href="/about">About</a>\n',
    'src/pages/about.astro': '<link rel="canonical" href="https://example.com/about/" />\n',
  });
  const service = new ConfigOptionsService({ port: plainTextPort });
  const state = described(service, root);
  assert.deepEqual(state.output, { kind: 'value', value: 'server' });
  assert.deepEqual(state.adapter, { kind: 'value', value: '@astrojs/node' });
  assert.equal(state.integrationsByCode, false);
  assert.deepEqual(
    state.integrations.map((each) => each.name),
    ['@astrojs/sitemap'],
  );
  // A new base path: a few addresses before and after, and the files that link from / and may miss it.
  const moved = parseConfigChangeRequest({ revision: state.revision, changes: [{ id: 'base', value: '/docs' }] });
  const plan = parseConfigResult(JSON.parse(JSON.stringify(service.preview(root, moved, ALL))), parseConfigPlan);
  assert.ok(plan.ok);
  assert.ok(plan.value.impact.examples.length > 0, JSON.stringify(plan.value.impact));
  assert.ok(plan.value.impact.examples.every((example) => example.after.includes('/docs')));
  assert.ok(plan.value.impact.files.some((file) => file.file === 'src/pages/index.astro' && file.reason === 'root-link'));
  // A change that does not touch addresses affects nothing worth listing.
  const quiet = parseConfigChangeRequest({ revision: state.revision, changes: [{ id: 'devToolbar.enabled', value: false }] });
  const quietPlan = parseConfigResult(JSON.parse(JSON.stringify(service.preview(root, quiet, ALL))), parseConfigPlan);
  assert.ok(quietPlan.ok);
  assert.deepEqual(quietPlan.value.impact, { examples: [], files: [], filesMore: 0, searchFiles: false });
  // The hosting rows write through their own reviewed step: a draft can never carry them.
  assert.throws(() => parseConfigChangeRequest({ revision: state.revision, changes: [{ id: 'adapter', value: '@astrojs/vercel' }] }));
});

test('languages picked by name round-trip to i18n.locales and defaultLocale; a bad code never reaches the file', (context) => {
  const root = scratch(context, "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({});\n");
  const service = new ConfigOptionsService({ port: plainTextPort });
  const state = described(service, root);
  const request = parseConfigChangeRequest({
    revision: state.revision,
    changes: [
      { id: 'i18n.locales', value: ['en', 'pt-BR', 'zh-Hant'] },
      { id: 'i18n.defaultLocale', value: 'pt-BR' },
    ],
  });
  assert.ok(parseConfigResult(JSON.parse(JSON.stringify(service.change(root, request, ALL))), parseConfigChanged).ok);
  const after = described(service, root);
  const locales = view(after, 'i18n.locales');
  const fallback = view(after, 'i18n.defaultLocale');
  assert.ok(locales.state === 'value' && fallback.state === 'value');
  assert.deepEqual(locales.value, ['en', 'pt-BR', 'zh-Hant']);
  assert.equal(fallback.value, 'pt-BR');
  assert.match(configText(root), /locales: \['en', 'pt-BR', 'zh-Hant'\]/);
  for (const bad of ['english', 'pt BR', '']) {
    assert.throws(() => parseConfigChangeRequest({ revision: after.revision, changes: [{ id: 'i18n.defaultLocale', value: bad }] }), bad);
  }
});

test('env.schema is read per variable for the Secrets screen, and "Check secrets on start" is written there', (context) => {
  const config = [
    "import { defineConfig, envField } from 'astro/config';",
    '',
    'export default defineConfig({',
    '  env: {',
    '    schema: {',
    "      API_URL: envField.string({ context: 'server', access: 'secret' }),",
    "      PUBLIC_SITE: envField.string({ context: 'client', access: 'public', optional: true }),",
    "      PORT: envField.number({ context: 'server', access: 'public' }),",
    '      ODD: makeField(),',
    '    },',
    '  },',
    '});',
    '',
  ].join('\n');
  const root = scratch(context, config);
  const service = new ConfigOptionsService({ port: plainTextPort });
  const state = described(service, root);
  assert.deepEqual(state.envSchema, {
    kind: 'fields',
    fields: [
      { kind: 'field', name: 'API_URL', type: 'string', context: 'server', access: 'secret', optional: false },
      { kind: 'field', name: 'PUBLIC_SITE', type: 'string', context: 'client', access: 'public', optional: true },
      { kind: 'field', name: 'PORT', type: 'number', context: 'server', access: 'public', optional: false },
      { kind: 'code', name: 'ODD' },
    ],
  });
  assert.deepEqual(state.validateSecrets, { kind: 'unset' });
  const request = parseConfigChangeRequest({ revision: state.revision, changes: [{ id: 'env.validateSecrets', value: true }] });
  assert.ok(service.change(root, request, ALL).ok);
  assert.deepEqual(described(service, root).validateSecrets, { kind: 'value', value: true });
  const spread = scratch(context, 'export default { env: { schema: { ...shared } } };\n');
  assert.deepEqual(described(service, spread).envSchema, { kind: 'code' }, 'a schema built by code stays code');
});

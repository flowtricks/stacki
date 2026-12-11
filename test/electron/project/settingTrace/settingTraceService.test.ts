// Goal: a setting written as code in astro.config is traced to where its value is written, statically and within
// bounds, and the one literal found there can be changed as one reviewed step that one undo reverses. Covers the
// owner's case (`site: SITE_URL`, imported from ./src/consts.ts), JSON with `with { type: 'json' }`, namespace
// imports, re-exports, keys of const objects, a path that continues inside an imported value (`vite: viteConfig`),
// environment variables (set, unset, and secret-looking names whose values never leave the host), and the
// negative space: cycles, the hop bound, missing files and names, packages, calls, `let`, oversized files, and a
// literal edit over a file changed meanwhile or of the wrong kind.
// Method: temporary projects on disk, driven through the same service Desktop's handlers call, with the plain
// text port; replies go through the renderer's own parsers, and every write is compared byte for byte.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { plainTextPort } from '#dist/electron/project/changeSteps/textFiles.js';
import { projectTraceFiles, SettingTraceService } from '#dist/electron/project/settingTrace/settingTraceService.js';
import { envLineOf } from '#dist/electron/project/settingTrace/traceEnv.js';
import { quotedAs } from '#dist/electron/project/settingTrace/literalEdit.js';
import { parseLiteralEditRequest, parseTracePath, type SettingTrace } from '#dist/shared/properties/settingTrace/settingTraceContract.js';
import { parseLiteralChanged, parseLiteralPlan, parseSettingTrace, parseTraceResult } from '#dist/shared/properties/settingTrace/settingTraceReplies.js';
import { SETTING_TRACE_LIMITS } from '#dist/shared/properties/settingTrace/settingTraceLimits.js';

const ALL = { code: true };

function project(files: Readonly<Record<string, string>>): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-trace-')));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

/** A value as it crosses IPC: JSON text, parsed back to unknown. */
function wire(value: unknown): unknown {
  const parsed: unknown = JSON.parse(JSON.stringify(value));
  return parsed;
}

function service(): SettingTraceService {
  return new SettingTraceService({ port: plainTextPort, files: projectTraceFiles });
}

function traced(root: string, settingPath: readonly string[]): SettingTrace {
  const reply = parseTraceResult(wire(service().trace(root, { path: settingPath }, ALL)), parseSettingTrace);
  assert.ok(reply.ok, `trace of ${settingPath.join('.')} answers`);
  return reply.value;
}

const OWNER_CONFIG = [
  "import { defineConfig } from 'astro/config';",
  "import { SITE_URL } from './src/consts.ts';",
  '',
  'export default defineConfig({',
  '  site: SITE_URL,',
  "  base: '/',",
  '});',
  '',
].join('\n');
const OWNER_CONSTS = ["export const SITE_TITLE = 'Blog';", '', 'export const SITE_URL = "https://example.com";', ''].join('\n');

test('the owner’s case: site → SITE_URL → src/consts.ts, its lines and its literal', () => {
  const root = project({ 'package.json': '{}', 'astro.config.mjs': OWNER_CONFIG, 'src/consts.ts': OWNER_CONSTS });
  const trace = traced(root, ['site']);
  assert.equal(trace.file, 'astro.config.mjs');
  assert.deepEqual(trace.span, { file: 'astro.config.mjs', line: 5, lineLast: 5 }, 'the property, key through value');
  assert.deepEqual(
    trace.hops.map((hop) => [hop.kind, hop.label, hop.span.file, hop.span.line]),
    [
      ['import', 'SITE_URL', 'astro.config.mjs', 2],
      ['name', 'SITE_URL', 'src/consts.ts', 3],
    ],
  );
  assert.equal(trace.value.kind, 'literal');
  assert.ok(trace.value.kind === 'literal');
  assert.equal(trace.value.value, 'https://example.com');
  assert.equal(trace.value.site?.original, '"https://example.com"');
});

test('a setting written over several lines spans them all', () => {
  const root = project({
    'package.json': '{}',
    'astro.config.mjs': ['export default {', '  i18n: {', '    locales: [', "      'en',", "      'fr',", '    ],', '  },', '};', ''].join('\n'),
  });
  const trace = traced(root, ['i18n', 'locales']);
  assert.deepEqual(trace.span, { file: 'astro.config.mjs', line: 3, lineLast: 6 });
  assert.deepEqual(trace.value, { kind: 'data', summary: '["en","fr"]' });
});

test('JSON with an import attribute, a key of a const object, a namespace import and a re-export', () => {
  const root = project({
    'package.json': '{}',
    'astro.config.ts': [
      "import site from './site.json' with { type: 'json' };",
      "import * as consts from './src/consts';",
      "import { PORT } from './src/index.js';",
      'export default {',
      '  site: site.address.home,',
      '  base: consts.LINKS.base,',
      '  server: { port: PORT },',
      '};',
    ].join('\n'),
    'site.json': '{\n  "address": {\n    "home": "https://json.example"\n  }\n}\n',
    'src/consts.ts': "export const LINKS = {\n  base: '/docs',\n} as const;\n",
    'src/index.ts': "export { PORT } from './ports.mjs';\n",
    'src/ports.mjs': 'const LOCAL = 4400;\nexport { LOCAL as PORT };\n',
  });
  const site = traced(root, ['site']);
  assert.deepEqual(site.value.kind === 'literal' ? site.value.value : undefined, 'https://json.example');
  assert.deepEqual(
    site.hops.map((hop) => `${hop.label}@${hop.span.file}:${hop.span.line}`),
    ['site@astro.config.ts:1', 'address@site.json:2', 'home@site.json:3'],
  );
  const base = traced(root, ['base']);
  assert.equal(base.value.kind === 'literal' ? base.value.value : undefined, '/docs');
  assert.deepEqual(
    base.hops.map((hop) => `${hop.kind}:${hop.label}`),
    ['import:consts', 'name:LINKS', 'property:base'],
  );
  const port = traced(root, ['server', 'port']);
  assert.equal(port.value.kind === 'literal' ? port.value.value : undefined, 4400);
  assert.deepEqual(
    port.hops.map((hop) => `${hop.label}@${hop.span.file}:${hop.span.line}`),
    ['PORT@astro.config.ts:3', 'PORT@src/index.ts:1', 'LOCAL@src/ports.mjs:1'],
  );
});

test('a path continues inside an imported value: vite: viteConfig → build.cssTarget', () => {
  const root = project({
    'package.json': '{}',
    'astro.config.mjs': "import { viteConfig } from './vite.mjs';\nexport default { vite: viteConfig };\n",
    'vite.mjs': "export const viteConfig = {\n  build: {\n    cssTarget: 'safari15.4',\n  },\n};\n",
  });
  const trace = traced(root, ['vite', 'build', 'cssTarget']);
  assert.deepEqual(trace.span, { file: 'astro.config.mjs', line: 2, lineLast: 2 });
  assert.equal(trace.value.kind === 'literal' ? trace.value.value : undefined, 'safari15.4');
  assert.equal(trace.hops.at(-1)?.span.line, 3);
});

test('environment variables: named, set or not, secret-looking values never sent', () => {
  const root = project({
    'package.json': '{}',
    'astro.config.mjs': [
      'export default {',
      '  site: import.meta.env.PUBLIC_SITE,',
      '  base: process.env.BASE_PATH,',
      "  trailingSlash: process.env['API_TOKEN'],",
      '};',
    ].join('\n'),
    '.env': '# comment\nPUBLIC_SITE="https://env.example" # the address\nAPI_TOKEN=sk-live-123456\n',
  });
  const site = traced(root, ['site']);
  assert.deepEqual(site.value, { kind: 'env', name: 'PUBLIC_SITE', set: true, masked: false, value: 'https://env.example' });
  assert.deepEqual(site.hops.at(-1), { kind: 'env', label: 'PUBLIC_SITE', span: { file: '.env', line: 2, lineLast: 2 } });
  const base = traced(root, ['base']);
  assert.deepEqual(base.value, { kind: 'env', name: 'BASE_PATH', set: false, masked: false, value: undefined });
  const secret = service().trace(root, { path: ['trailingSlash'] }, ALL);
  assert.ok(secret.ok);
  assert.deepEqual(secret.value.value, { kind: 'env', name: 'API_TOKEN', set: true, masked: true, value: undefined });
  assert.ok(!JSON.stringify(secret).includes('sk-live'), 'the secret never leaves the host');
  // A hostile reply carrying a secret is refused at the door.
  assert.throws(() =>
    parseSettingTrace({ file: 'astro.config.mjs', hops: [], value: { kind: 'env', name: 'API_TOKEN', set: true, masked: false, value: 'sk-live' } }),
  );
  assert.deepEqual(envLineOf('export A=1\nA = "two"\n', 'A'), { line: 2, value: 'two' }, 'the last line wins, quotes come off');
});

test('the negative space: cycles, calls, let, packages, missing files and names, large files, the hop bound', () => {
  const chain = Array.from({ length: SETTING_TRACE_LIMITS.hopsMax + 2 }, (_, index) => `const N${index} = N${index + 1};`);
  chain.push(`const N${SETTING_TRACE_LIMITS.hopsMax + 2} = 'end';`);
  const root = project({
    'package.json': '{}',
    'astro.config.mjs': [
      "import { A } from './a.mjs';",
      "import { gone } from './missing';",
      "import { nothing } from './b.mjs';",
      "import pkg from 'some-package';",
      "import { BIG } from './big.mjs';",
      'let mutable = "x";',
      ...chain,
      'export default {',
      '  site: A,',
      '  base: gone,',
      '  trailingSlash: nothing,',
      '  output: pkg,',
      '  adapter: makeAdapter(),',
      '  outDir: mutable,',
      '  root: BIG,',
      '  srcDir: N0,',
      '  publicDir: `${A}/x`,',
      '};',
    ].join('\n'),
    'a.mjs': "import { B } from './b.mjs';\nexport const A = B;\n",
    'b.mjs': "import { A } from './a.mjs';\nexport const B = A;\n",
    'big.mjs': `export const BIG = '${'x'.repeat(2_000_000)}';\n`,
  });
  const reason = (key: string): string | undefined => {
    const value = traced(root, [key]).value;
    return value.kind === 'unresolved' ? value.reason : value.kind;
  };
  assert.equal(reason('site'), 'cycle');
  assert.equal(reason('base'), 'missing-file');
  assert.equal(reason('trailingSlash'), 'missing-name');
  assert.equal(reason('output'), 'package');
  assert.equal(reason('adapter'), 'call');
  assert.equal(reason('outDir'), 'computed');
  assert.equal(reason('root'), 'literal', 'a source file of any size is read');
  assert.equal(reason('srcDir'), 'depth');
  assert.ok(traced(root, ['srcDir']).hops.length <= SETTING_TRACE_LIMITS.hopsMax);
  assert.equal(reason('publicDir'), 'computed');
  assert.equal(reason('cacheDir'), 'unset');
  assert.equal(traced(root, ['cacheDir']).span, undefined);
  // Every stop still says where the setting is written.
  assert.deepEqual(traced(root, ['adapter']).span?.line, chain.length + 12);
  const refused = service().trace(root, { path: ['site'] }, { code: false });
  assert.deepEqual(refused, { ok: false, error: { code: 'needs-permission' } });
  assert.throws(() => parseTracePath([]), /one to a few/);
  assert.equal(parseTracePath(['a', 'b', 'c', 'd', 'e', 'f', 'g']).length, 7);
  assert.throws(() => parseTracePath(['../x']), /property name/);
});

test('a literal edit replaces only its token, keeps the quote, is reviewed first and undone as one step', () => {
  const root = project({
    'package.json': '{}',
    'astro.config.mjs': OWNER_CONFIG,
    'src/consts.ts': OWNER_CONSTS.replace('"https://example.com"', "'https://example.com'"),
  });
  const trace = traced(root, ['site']);
  assert.ok(trace.value.kind === 'literal' && trace.value.site !== undefined);
  const site = trace.value.site;
  const traceService = service();
  const request = parseLiteralEditRequest(wire({ site, value: "https://new.example/it's" }));
  const before = fs.readFileSync(path.join(root, 'src/consts.ts'), 'utf8');
  const plan = parseTraceResult(wire(traceService.preview(root, request, ALL)), parseLiteralPlan);
  assert.ok(plan.ok);
  assert.deepEqual(plan.value.changes[0]?.removed, ["export const SITE_URL = 'https://example.com';"]);
  assert.deepEqual(plan.value.changes[0]?.added, ["export const SITE_URL = 'https://new.example/it\\'s';"]);
  assert.equal(fs.readFileSync(path.join(root, 'src/consts.ts'), 'utf8'), before, 'a preview writes nothing');
  const changed = parseTraceResult(wire(traceService.change(root, request, ALL)), parseLiteralChanged);
  assert.ok(changed.ok && changed.value.undo !== undefined);
  const after = fs.readFileSync(path.join(root, 'src/consts.ts'), 'utf8');
  assert.equal(after, before.replace("'https://example.com'", "'https://new.example/it\\'s'"), 'one token, every other byte kept');
  assert.equal(((value) => (value.kind === 'literal' ? value.value : undefined))(traced(root, ['site']).value), "https://new.example/it's");
  // The old site no longer matches: the file changed since it was shown.
  assert.deepEqual(traceService.change(root, request, ALL), { ok: false, error: { code: 'changed' } });
  assert.deepEqual(traceService.revert(root, { token: changed.value.undo, direction: 'undo' }, ALL), { ok: true, value: { undo: changed.value.undo } });
  assert.equal(fs.readFileSync(path.join(root, 'src/consts.ts'), 'utf8'), before, 'one undo puts it back');
  assert.deepEqual(traceService.revert(root, { token: changed.value.undo, direction: 'redo' }, ALL).ok, true);
  assert.equal(fs.readFileSync(path.join(root, 'src/consts.ts'), 'utf8'), after);
  assert.deepEqual(traceService.revert(root, { token: 'nope', direction: 'undo' }, ALL), { ok: false, error: { code: 'undo-gone' } });
});

test('a literal edit refuses the wrong kind, a moved token, environment files and packages', () => {
  const root = project({ 'package.json': '{}', 'astro.config.mjs': 'export default { server: { port: PORT } };\nconst PORT = 4321;\n', '.env': 'A=1\n' });
  const trace = traced(root, ['server', 'port']);
  assert.ok(trace.value.kind === 'literal' && trace.value.site !== undefined);
  const site = trace.value.site;
  const traceService = service();
  assert.deepEqual(traceService.preview(root, { site, value: 'text' }, ALL), { ok: false, error: { code: 'invalid' } });
  assert.deepEqual(traceService.preview(root, { site, value: -1 }, ALL), { ok: false, error: { code: 'invalid' } });
  assert.deepEqual(
    traceService.preview(root, { site: { ...site, start: site.start + 1, end: site.end + 1, original: 'x'.repeat(site.original.length) }, value: 4400 }, ALL)
      .ok,
    false,
  );
  assert.deepEqual(traceService.preview(root, { site: { ...site, file: '.env' }, value: 2 }, ALL), { ok: false, error: { code: 'not-literal' } });
  assert.deepEqual(traceService.preview(root, { site: { ...site, file: 'node_modules/x/index.js' }, value: 2 }, ALL), {
    ok: false,
    error: { code: 'not-literal' },
  });
  assert.deepEqual(traceService.change(root, { site, value: 4400 }, { code: false }), { ok: false, error: { code: 'needs-permission' } });
  const plan = traceService.preview(root, { site, value: 4400 }, ALL);
  assert.ok(plan.ok);
  assert.deepEqual(plan.value.changes[0]?.added, ['const PORT = 4400;']);
  assert.throws(() => parseLiteralEditRequest({ site: { ...site, original: 'x' }, value: 1 }), /as long as its span/);
  assert.throws(() => parseLiteralEditRequest({ site, value: 'two\nlines' }), /one line/);
  assert.equal(quotedAs('a`b${c}', '`'), '`a\\`b\\${c}`');
  assert.equal(quotedAs('say "hi"', '"'), '"say \\"hi\\""');
});

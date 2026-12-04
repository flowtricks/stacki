// Goal: every one of Astro's font providers is one row of one registry, and Stacki writes and reads each the way
// Astro 7.4 defines it: `fontProviders.adobe({ id })`, `fontProviders.npm()` with `options.package`, and
// `fontProviders.<name>()` for the rest; each written entry reads back as the same provider with the same values,
// and anything written as code (an ID from an environment variable, extra arguments, a custom provider) reads as
// code and is never rewritten. The catalog loaders turn recorded replies into families, page through Fontshare
// within its bound, and refuse a hostile reply; the npm provider's packages are read from the project only.
// Method: configs appended to and read back through the same functions Desktop calls; the registry tables compared
// with the registry's list; the loaders driven with a stand-in `get` that serves test/fixtures/fonts/ (no network);
// a throwaway project under the OS temp directory for the packages.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { readConfigTree } from '#dist/electron/project/astroConfig/configAst.js';
import { PROVIDER_CONFIG } from '#dist/electron/project/astroConfig/configFontProviders.js';
import { appendFont, readConfigFonts, type FontEntry } from '#dist/electron/project/astroConfig/configFonts.js';
import { CATALOG_LOADERS } from '#dist/electron/project/fonts/fontOnline.js';
import { familiesOfStylesheet, packageFontsOf } from '#dist/electron/project/fonts/fontPackages.js';
import { FONT_PROVIDER_SPECS, NETWORK_CATALOGS, PROVIDER_ORDER, SETTABLE_PROVIDERS } from '#dist/shared/properties/fonts/fontProviderRegistry.js';

const BASE = { cssVariable: '--font-a', weights: [400, 700], styles: ['normal'], subsets: [], fallbacks: ['sans-serif'], variants: [] } as const;
const EMPTY = "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({});\n";

function only(text: string) {
  const read = readConfigFonts(readConfigTree(text));
  assert.ok(read.kind === 'list');
  const entry = read.entries.at(-1);
  assert.ok(entry !== undefined && entry.kind === 'plain');
  return entry;
}

function appended(entry: FontEntry): string {
  const result = appendFont(EMPTY, entry);
  assert.ok(result.kind === 'written', JSON.stringify(result));
  return result.text;
}

test('the registry: every provider has a spec, a reader and writer, and a place in the lists; every network list a loader', () => {
  assert.deepEqual([...SETTABLE_PROVIDERS].sort(), Object.keys(FONT_PROVIDER_SPECS).sort());
  assert.deepEqual([...SETTABLE_PROVIDERS].sort(), Object.keys(PROVIDER_CONFIG).sort());
  assert.deepEqual([...SETTABLE_PROVIDERS].sort(), [...PROVIDER_ORDER].sort());
  assert.deepEqual([...NETWORK_CATALOGS].sort(), Object.keys(CATALOG_LOADERS).sort());
  for (const provider of SETTABLE_PROVIDERS) {
    const config = PROVIDER_CONFIG[provider];
    assert.equal(typeof config.read, 'function', provider);
    assert.equal(typeof config.argumentsCode, 'function', provider);
  }
  // The names are Astro's own: the installed Astro exports exactly these providers.
  const declarations = fs.readFileSync(path.resolve('studio/node_modules/astro/dist/assets/fonts/providers/index.d.ts'), 'utf8');
  const exported = /export declare const fontProviders: \{([^}]*)\}/.exec(declarations)?.[1] ?? '';
  const names = [...exported.matchAll(/(\w+): typeof/g)].map((match) => match[1]).sort();
  assert.deepEqual(names, [...SETTABLE_PROVIDERS].sort());
});

test('each provider is written as Astro takes it and reads back as the same provider and values', () => {
  const cases: readonly { readonly entry: FontEntry; readonly code: RegExp; readonly detail: unknown }[] = [
    {
      entry: { ...BASE, name: 'Roboto', provider: 'google', subsets: ['latin'] },
      code: /provider: fontProviders\.google\(\),[\s\S]*subsets: \['latin'\]/,
      detail: { kind: 'none' },
    },
    { entry: { ...BASE, name: 'Inter', provider: 'fontsource', subsets: ['latin'] }, code: /fontProviders\.fontsource\(\)/, detail: { kind: 'none' } },
    { entry: { ...BASE, name: 'Inter', provider: 'bunny', subsets: ['latin', 'latin-ext'] }, code: /fontProviders\.bunny\(\)/, detail: { kind: 'none' } },
    { entry: { ...BASE, name: 'Satoshi', provider: 'fontshare' }, code: /fontProviders\.fontshare\(\)/, detail: { kind: 'none' } },
    { entry: { ...BASE, name: 'Material Symbols Outlined', provider: 'googleicons' }, code: /fontProviders\.googleicons\(\)/, detail: { kind: 'none' } },
    {
      entry: { ...BASE, name: 'Proxima Nova', provider: 'adobe', project: 'nfx3ygt' },
      code: /provider: fontProviders\.adobe\(\{ id: 'nfx3ygt' \}\),/,
      detail: { kind: 'adobe', projects: ['nfx3ygt'] },
    },
    {
      entry: { ...BASE, name: 'Inter', provider: 'npm', package: '@fontsource/inter' },
      code: /provider: fontProviders\.npm\(\),[\s\S]*options: \{ package: '@fontsource\/inter' \},/,
      detail: { kind: 'npm', package: '@fontsource/inter' },
    },
  ];
  for (const { entry, code, detail } of cases) {
    const text = appended(entry);
    assert.match(text, code, entry.provider);
    const read = only(text);
    assert.equal(read.provider, entry.provider);
    assert.equal(read.name, entry.name);
    assert.deepEqual(read.detail, detail, entry.provider);
    // A provider that takes no subsets gets none written.
    assert.equal(/subsets:/.test(text), entry.subsets.length > 0, entry.provider);
  }
});

test('provider values written as code read as code, and Stacki leaves them alone', () => {
  const config = (provider: string, extra = ''): string =>
    `import { defineConfig, fontProviders } from 'astro/config';\nexport default defineConfig({\n  fonts: [{ name: 'A', cssVariable: '--font-a', provider: ${provider}${extra} }],\n});\n`;
  assert.deepEqual(only(config('fontProviders.adobe({ id: process.env.ADOBE_ID })')).detail, { kind: 'code' });
  assert.deepEqual(only(config("fontProviders.adobe({ id: ['abc1234', 'def5678'] })")).detail, { kind: 'adobe', projects: ['abc1234', 'def5678'] });
  assert.deepEqual(only(config("fontProviders.adobe({ id: 'NOT AN ID' })")).detail, { kind: 'code' });
  assert.deepEqual(only(config('fontProviders.npm()')).detail, { kind: 'npm', package: undefined });
  assert.deepEqual(only(config('fontProviders.npm()', ", options: { package: '@fontsource/inter', file: 'index.css' }")).detail, {
    kind: 'npm',
    package: '@fontsource/inter',
  });
  assert.deepEqual(only(config('fontProviders.npm({ remote: false }, extra)')).detail, { kind: 'code' });
  assert.deepEqual(only(config('fontProviders.google({ odd: true })')).detail, { kind: 'code' });
  const custom = only(config('fontProviders.custom()'));
  assert.equal(custom.provider, 'other');
  assert.deepEqual(custom.detail, { kind: 'code' });
  // Appending beside a code-valued Adobe entry keeps that entry byte for byte.
  const before = config('fontProviders.adobe({ id: process.env.ADOBE_ID })');
  const after = appendFont(before, { ...BASE, cssVariable: '--font-b', name: 'Satoshi', provider: 'fontshare' });
  assert.ok(after.kind === 'written');
  assert.ok(after.text.includes('provider: fontProviders.adobe({ id: process.env.ADOBE_ID })'));
});

type Fetched = { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly error: { readonly code: 'online-unreachable' } };

function serve(replies: Readonly<Record<string, unknown>>, asked: string[]): (url: string) => Promise<Fetched> {
  return (url) => {
    asked.push(url);
    return Promise.resolve(url in replies ? { ok: true, value: replies[url] } : { ok: false, error: { code: 'online-unreachable' } });
  };
}

function fixture(name: string): unknown {
  return JSON.parse(fs.readFileSync(path.resolve('test/fixtures/fonts', name), 'utf8'));
}

test('the loaders read recorded replies, ask only their own addresses, and refuse what is odd', async () => {
  const asked: string[] = [];
  const bunny = await CATALOG_LOADERS.bunny(serve({ 'https://fonts.bunny.net/list': fixture('bunnyList.json') }, asked), { catalog: 'bunny' });
  assert.ok(bunny.ok && bunny.value.some((family: { readonly family: string }) => family.family === 'Inter'));
  const adobe = await CATALOG_LOADERS['adobe-kit'](serve({ 'https://typekit.com/api/v1/json/kits/nfx3ygt/published': fixture('adobeProject.json') }, asked), {
    catalog: 'adobe-kit',
    project: 'nfx3ygt',
  });
  assert.ok(adobe.ok && adobe.value.length === 2);
  const missing = await CATALOG_LOADERS['adobe-kit'](serve({}, asked), { catalog: 'adobe-kit', project: 'zzzzzzz' });
  assert.deepEqual(missing, { ok: false, error: { code: 'online-unreachable' } });
  // Fontshare is read page by page while it says there is more.
  const page = fixture('fontshareFonts.json');
  assert.ok(typeof page === 'object' && page !== null);
  const pages = {
    'https://api.fontshare.com/v2/fonts?offset=0&limit=100': { ...page, has_more: true },
    'https://api.fontshare.com/v2/fonts?offset=100&limit=100': { has_more: false, fonts: [] },
  };
  const fontshare = await CATALOG_LOADERS.fontshare(serve(pages, asked), { catalog: 'fontshare' });
  assert.ok(fontshare.ok && fontshare.value.some((family: { readonly family: string }) => family.family === 'Satoshi'));
  assert.ok(
    asked.every((url) => /^https:\/\/(fonts\.bunny\.net|typekit\.com|api\.fontshare\.com)\//.test(url)),
    asked.join('\n'),
  );
  // A list that never ends is refused at the bound, not followed for ever.
  const endless = await CATALOG_LOADERS.fontshare(() => Promise.resolve({ ok: true, value: { ...page, has_more: true } }), { catalog: 'fontshare' });
  assert.deepEqual(endless, { ok: false, error: { code: 'online-unexpected' } });
  const hostile = await CATALOG_LOADERS.bunny(serve({ 'https://fonts.bunny.net/list': '<html>' }, []), { catalog: 'bunny' });
  assert.deepEqual(hostile, { ok: false, error: { code: 'online-unexpected' } });
});

test('the npm provider lists the project’s font packages and the families their stylesheets declare', (context) => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-font-packages-')));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file: string, text: string): void => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  write(
    'package.json',
    JSON.stringify({
      dependencies: { astro: '^7.4.0', '@fontsource/inter': '^5.0.0', 'my-brand-type': '1.0.0' },
      devDependencies: { 'typeface-missing': '1.0.0' },
    }),
  );
  write('node_modules/@fontsource/inter/package.json', JSON.stringify({ name: '@fontsource/inter' }));
  write(
    'node_modules/@fontsource/inter/index.css',
    "@font-face { font-family: 'Inter'; font-style: normal; font-weight: 400; src: url(x.woff2); }\n@font-face { font-family: 'Inter'; font-style: italic; font-weight: 100 900; src: url(y.woff2); }",
  );
  write('node_modules/my-brand-type/package.json', JSON.stringify({ name: 'my-brand-type', keywords: ['typeface'], style: './css/brand.css' }));
  write('node_modules/my-brand-type/css/brand.css', '@font-face { font-family: "Brand Sans"; font-weight: bold; }');
  write('node_modules/astro/package.json', JSON.stringify({ name: 'astro' }));
  const listed = packageFontsOf(root);
  assert.deepEqual(
    listed.packages.map((each) => [each.name, each.installed, each.families.map((family) => family.family)]),
    [
      ['@fontsource/inter', true, ['Inter']],
      ['my-brand-type', true, ['Brand Sans']],
      ['typeface-missing', false, []],
    ],
  );
  const inter = listed.packages[0]?.families[0];
  assert.deepEqual(inter, { family: 'Inter', weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], styles: ['normal', 'italic'] });
  // A stylesheet's odd family names are skipped, never passed on.
  assert.deepEqual(familiesOfStylesheet('@font-face { font-family: "<script>"; }'), []);
});

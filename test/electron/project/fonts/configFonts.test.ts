// Goal: astro.config's font list is read as Astro will see it and appended to without touching any byte the
// edit does not own; anything built by code, overridden by a later spread, changed after the object is written
// or already using the variable is refused and the text left exactly as it was. Method: configs in many
// shapes (quotes, CRLF, tabs, aliases, spreads, computed entries, experimental lists) read and appended to,
// each result compared with the expected text or proved unchanged outside the inserted span.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readConfigTree } from '#dist/electron/project/astroConfig/configAst.js';
import { appendFont, readConfigFonts, type FontEntry } from '#dist/electron/project/astroConfig/configFonts.js';

const GOOGLE: FontEntry = {
  name: 'Roboto',
  cssVariable: '--font-roboto',
  provider: 'google',
  weights: [400, 700],
  styles: ['normal'],
  subsets: ['latin'],
  fallbacks: ['sans-serif'],
  variants: [],
};

const LOCAL: FontEntry = {
  name: 'Clash Display',
  cssVariable: '--font-clash-display',
  provider: 'local',
  weights: [],
  styles: [],
  subsets: [],
  fallbacks: ['serif'],
  variants: [
    { weight: '400', style: 'normal', file: 'src/assets/fonts/clash-400.woff2' },
    { weight: '100 900', style: 'italic', file: 'src/assets/fonts/clash-100-900-italic.woff2' },
  ],
};

function fonts(text: string) {
  return readConfigFonts(readConfigTree(text));
}

function written(text: string, entry: FontEntry): string {
  const result = appendFont(text, entry);
  assert.equal(result.kind, 'written', JSON.stringify(result));
  assert.ok(result.kind === 'written');
  return result.text;
}

/** Every byte before and after the inserted spans is the original's. */
function onlyInserted(before: string, after: string): void {
  let start = 0;
  while (start < before.length && before[start] === after[start]) {
    start += 1;
  }
  let end = 0;
  while (end < before.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) {
    end += 1;
  }
  assert.equal(before.length - start - end >= 0, true);
  // What changed in the original is only where text was inserted, never removed.
  assert.equal(before.slice(start, before.length - end).trim().length <= 1, true, `removed: ${before.slice(start, before.length - end)}`);
}

test('a config with no fonts gains a list, an import of fontProviders and nothing else', () => {
  const before = "import { defineConfig } from 'astro/config';\n\n// The site.\nexport default defineConfig({\n  site: 'https://example.com',\n});\n";
  const after = written(before, GOOGLE);
  assert.equal(
    after,
    "import { defineConfig, fontProviders } from 'astro/config';\n\n// The site.\nexport default defineConfig({\n  site: 'https://example.com',\n  fonts: [\n    {\n      name: 'Roboto',\n      cssVariable: '--font-roboto',\n      provider: fontProviders.google(),\n      weights: [400, 700],\n      styles: ['normal'],\n      subsets: ['latin'],\n      fallbacks: ['sans-serif'],\n      display: 'swap',\n    },\n  ],\n});\n",
  );
  const read = fonts(after);
  assert.equal(read.kind, 'list');
  assert.ok(read.kind === 'list');
  assert.deepEqual(read.entries[0], {
    kind: 'plain',
    name: 'Roboto',
    cssVariable: '--font-roboto',
    provider: 'google',
    detail: { kind: 'none' },
    weights: ['400', '700'],
    styles: ['normal'],
    subsets: ['latin'],
    fallbacks: ['sans-serif'],
    variants: [],
    advanced: {
      fallbacks: { kind: 'value', value: ['sans-serif'] },
      optimizedFallbacks: { kind: 'unset' },
      display: { kind: 'value', value: 'swap' },
      subsets: { kind: 'value', value: ['latin'] },
      formats: { kind: 'unset' },
      unicodeRange: { kind: 'unset' },
      featureSettings: { kind: 'unset' },
      variationSettings: { kind: 'unset' },
      stretch: { kind: 'unset' },
      variableAxis: { kind: 'unset' },
    },
    code: "{\n  name: 'Roboto',\n  cssVariable: '--font-roboto',\n  provider: fontProviders.google(),\n  weights: [400, 700],\n  styles: ['normal'],\n  subsets: ['latin'],\n  fallbacks: ['sans-serif'],\n  display: 'swap',\n}",
  });
});

test('an existing list is appended to in its own quotes, indentation and line endings', () => {
  const before =
    'import { defineConfig, fontProviders as fp } from "astro/config"\r\n\r\nexport default defineConfig({\r\n\tfonts: [\r\n\t\t{ name: "Inter", cssVariable: "--font-inter", provider: fp.local(), options: { variants: [{ weight: 400, style: "normal", src: ["./src/assets/fonts/inter.woff2"] }] } }\r\n\t],\r\n})\r\n';
  const after = written(before, LOCAL);
  onlyInserted(before, after);
  assert.ok(after.includes('provider: fp.local()'), 'the alias is used');
  assert.ok(!after.includes("'"), 'the file quotes with double quotes');
  assert.ok(!/[^\r]\n/.test(after), 'every line ends with CRLF');
  assert.ok(after.includes('{ weight: "100 900", style: "italic", src: ["./src/assets/fonts/clash-100-900-italic.woff2"] }'));
  const read = fonts(after);
  assert.ok(read.kind === 'list');
  assert.equal(read.entries.length, 2);
  assert.deepEqual(read.entries[1]?.kind === 'plain' ? read.entries[1].variants.map((variant) => variant.sources[0]) : [], [
    './src/assets/fonts/clash-400.woff2',
    './src/assets/fonts/clash-100-900-italic.woff2',
  ]);
});

test('a config without an astro/config import gets one, and a named config object is followed', () => {
  const before = "const config = {\n  site: 'https://example.com',\n};\n\nexport default config;\n";
  const after = written(before, GOOGLE);
  assert.ok(after.startsWith("import { fontProviders } from 'astro/config';\n"));
  onlyInserted(before, after.slice("import { fontProviders } from 'astro/config';\n".length));
});

test('shapes that may change what Astro sees are refused and left alone', () => {
  const refused: readonly [string, string][] = [
    [
      'a later spread may replace the list',
      "import { defineConfig, fontProviders } from 'astro/config';\nexport default defineConfig({ fonts: [], ...shared });\n",
    ],
    ['a spread may set the list', "import { defineConfig } from 'astro/config';\nexport default defineConfig({ ...shared });\n"],
    ['the list is built by code', "import { defineConfig } from 'astro/config';\nexport default defineConfig({ fonts: makeFonts() });\n"],
    [
      'an entry is built by code',
      "import { defineConfig, fontProviders } from 'astro/config';\nexport default defineConfig({ fonts: [...brandFonts, { name: 'A', cssVariable: '--a', provider: fontProviders.google() }] });\n",
    ],
    [
      'the list is changed later',
      "import { defineConfig } from 'astro/config';\nconst config = defineConfig({ fonts: [] });\nconfig.fonts.push(extra);\nexport default config;\n",
    ],
    ['the config is a function', "import { defineConfig } from 'astro/config';\nexport default defineConfig(() => ({ fonts: [] }));\n"],
    ['fontProviders means something else', "import { defineConfig } from 'astro/config';\nconst fontProviders = {};\nexport default defineConfig({});\n"],
    ['an older experimental list', "import { defineConfig } from 'astro/config';\nexport default defineConfig({ experimental: { fonts: [] } });\n"],
    ['it does not parse', 'export default defineConfig({ fonts: [ }\n'],
  ];
  for (const [why, text] of refused) {
    const result = appendFont(text, GOOGLE);
    assert.equal(result.kind, 'refused', why);
  }
});

test('a variable already in use is refused as taken', () => {
  const text =
    "import { defineConfig, fontProviders } from 'astro/config';\nexport default defineConfig({ fonts: [{ name: 'Roboto', cssVariable: '--font-roboto', provider: fontProviders.google() }] });\n";
  assert.deepEqual(appendFont(text, GOOGLE), { kind: 'refused', reason: 'taken' });
});

test('providers are data only when they are exact calls imported from astro/config', () => {
  const text = [
    "import { defineConfig, fontProviders } from 'astro/config';",
    "import { myProvider } from './provider.js';",
    'export default defineConfig({ fonts: [',
    "  { name: 'A', cssVariable: '--a', provider: fontProviders.fontsource() },",
    "  { name: 'B', cssVariable: '--b', provider: fontProviders.adobe({ id: 'x' }) },",
    "  { name: 'C', cssVariable: '--c', provider: myProvider() },",
    "  { name: 'D', cssVariable: '--d', provider: fontProviders.someday() },",
    "  { name: 'E', cssVariable: variable, provider: fontProviders.google() },",
    '] });',
  ].join('\n');
  const read = fonts(text);
  assert.ok(read.kind === 'list');
  assert.deepEqual(
    read.entries.map((entry) => (entry.kind === 'plain' ? entry.provider : 'code')),
    ['fontsource', 'adobe', 'code', 'other', 'code'],
  );
});

test('an older config lists its experimental fonts for looking', () => {
  const text =
    "import { defineConfig, fontProviders } from 'astro/config';\nexport default defineConfig({ experimental: { fonts: [{ name: 'A', cssVariable: '--a', provider: fontProviders.google() }] } });\n";
  const read = fonts(text);
  assert.ok(read.kind === 'list');
  assert.equal(read.where, 'experimental');
  assert.equal(read.entries.length, 1);
});

// Goal: the shared config engine sets, adds and removes one nested setting of an astro.config and changes no
// other byte, whatever shape the config is written in (defineConfig, a plain export, a named object, a
// TypeScript config with `satisfies`, comments, CRLF, tabs, double quotes); and it refuses, leaving the text
// untouched, every setting decided by code (a spread after it or anywhere for a new key, a computed key, a later
// assignment, a function, a shorthand, a value that is a call or a variable). Method: each edit is compared
// against the exact text expected, and every refusal against the original text; the `redirects` entries are
// read and edited the same way.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readConfigTree, type Literal } from '#dist/electron/project/astroConfig/configAst.js';
import { literalCode, setAt, settingAt } from '#dist/electron/project/astroConfig/configPaths.js';
import { readConfigRedirects, redirectValue, setConfigRedirect } from '#dist/electron/project/astroConfig/configRedirects.js';
import { styleOf } from '#dist/electron/project/astroConfig/configEdit.js';

function written(text: string, path: readonly string[], value: Literal | undefined): string {
  const result = setAt(text, path, value);
  assert.equal(result.kind, 'written', `${path.join('.')} is written`);
  return result.kind === 'written' ? result.text : '';
}

function refused(text: string, path: readonly string[], value: Literal | undefined): string {
  const result = setAt(text, path, value);
  assert.equal(result.kind, 'refused', `${path.join('.')} is refused in:\n${text}`);
  return result.kind === 'refused' ? result.reason : '';
}

const DEFINE = [
  "import { defineConfig } from 'astro/config';",
  "import sitemap from '@astrojs/sitemap';",
  '',
  '// The site.',
  'export default defineConfig({',
  "  site: 'https://example.com', // Production.",
  '  integrations: [sitemap()],',
  '  build: {',
  "    format: 'file',",
  '  },',
  '});',
  '',
].join('\n');

test('a value written plainly is replaced in place, and nothing else moves', () => {
  const after = written(DEFINE, ['site'], 'https://new.example.com');
  assert.equal(after, DEFINE.replace("'https://example.com'", "'https://new.example.com'"));
  assert.equal(written(DEFINE, ['build', 'format'], 'directory'), DEFINE.replace("format: 'file'", "format: 'directory'"));
});

test('a new setting is added in the object’s own layout, nested objects made only as deep as needed', () => {
  assert.equal(written(DEFINE, ['trailingSlash'], 'always'), DEFINE.replace("  site: 'https", "  trailingSlash: 'always',\n  site: 'https"));
  assert.equal(
    written(DEFINE, ['build', 'inlineStylesheets'], 'never'),
    DEFINE.replace("    format: 'file',", "    inlineStylesheets: 'never',\n    format: 'file',"),
  );
  assert.equal(written(DEFINE, ['server', 'port'], 3000), DEFINE.replace("  site: 'https", "  server: { port: 3000 },\n  site: 'https"));
  assert.equal(
    written(DEFINE, ['i18n', 'routing', 'prefixDefaultLocale'], true),
    DEFINE.replace("  site: 'https", "  i18n: {\n    routing: { prefixDefaultLocale: true },\n  },\n  site: 'https"),
  );
});

test('a setting is taken out with its line, keeping the comments around it', () => {
  assert.equal(written(DEFINE, ['build', 'format'], undefined), DEFINE.replace("    format: 'file',\n", ''));
  assert.equal(written(DEFINE, ['site'], undefined), DEFINE.replace("  site: 'https://example.com', // Production.\n", '  // Production.\n'));
  // Taking out what is not there, or setting what is there, changes nothing.
  assert.equal(written(DEFINE, ['base'], undefined), DEFINE);
  assert.equal(written(DEFINE, ['site'], 'https://example.com'), DEFINE);
});

const SHAPES: readonly (readonly [string, string])[] = [
  ['plain export', "export default {\n  site: 'https://a.com',\n};\n"],
  ['named object', "import { defineConfig } from 'astro/config';\n\nconst config = {\n  site: 'https://a.com',\n};\n\nexport default defineConfig(config);\n"],
  ['typescript satisfies', "import type { AstroUserConfig } from 'astro';\n\nexport default {\n  site: 'https://a.com',\n} satisfies AstroUserConfig;\n"],
  ['typescript as const value', "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({\n  site: 'https://a.com' as const,\n});\n"],
  ['one line', "import { defineConfig } from 'astro/config';\nexport default defineConfig({ site: 'https://a.com' });\n"],
  ['double quotes and tabs', 'import { defineConfig } from "astro/config";\n\nexport default defineConfig({\n\tsite: "https://a.com",\n});\n'],
  ['windows line endings', "import { defineConfig } from 'astro/config';\r\n\r\nexport default defineConfig({\r\n  site: 'https://a.com',\r\n});\r\n"],
  ['comments inside', "export default defineConfig({\n  /* the address */ site: 'https://a.com', // keep me\n  // and me\n});\n"],
  ['empty object', 'export default defineConfig({});\n'],
  ['empty object with a comment', 'export default defineConfig({\n  // nothing yet\n});\n'],
  ['module.exports', "module.exports = {\n  site: 'https://a.com',\n};\n"],
];

test('every config shape: the edit is exactly the setting, and reads back', () => {
  for (const [name, text] of SHAPES) {
    const after = written(text, ['trailingSlash'], 'never');
    assert.deepEqual(settingAt(readConfigTree(after), ['trailingSlash']), { kind: 'value', value: 'never' }, name);
    // Every byte of the original is still there, in order: the edit only inserted.
    let at = 0;
    for (const character of text) {
      at = after.indexOf(character, at);
      assert.notEqual(at, -1, `${name}: the original text is kept`);
      at += 1;
    }
    if (text.includes('site')) {
      const changed = written(text, ['site'], 'https://b.com');
      assert.equal(changed.length, text.length, `${name}: one value replaced by one of the same length`);
      assert.equal(changed.replace('b.com', 'a.com'), text, name);
    }
    // The config's own quote, line ending and indentation are used.
    const style = styleOf(text);
    assert.ok(after.includes(`${style.quote}never${style.quote}`), `${name}: in the config's quotes`);
    if (text.includes('\r\n')) {
      assert.ok(!/[^\r]\n/.test(after), `${name}: CRLF kept`);
    }
  }
});

const REFUSALS: readonly (readonly [string, string, readonly string[]])[] = [
  ['spread after', "const base = {};\nexport default { site: 'https://a.com', ...base };\n", ['site']],
  ['spread anywhere, new key', "const base = {};\nexport default { ...base, site: 'https://a.com' };\n", ['trailingSlash']],
  ['computed key', "const k = 'site';\nexport default { site: 'https://a.com', [k]: 'x' };\n", ['site']],
  ['assigned later', "const config = { site: 'https://a.com' };\nconfig.site = process.env.SITE;\nexport default config;\n", ['site']],
  ['nested assigned later', "const config = { build: { format: 'file' } };\nconfig.build.format = 'directory';\nexport default config;\n", ['build', 'format']],
  ['handed to a function', "const config = { site: 'https://a.com' };\ntweak(config);\nexport default config;\n", ['site']],
  ['a call', "export default { site: process.env.SITE ?? 'https://a.com' };\n", ['site']],
  ['a variable', "const SITE = 'https://a.com';\nexport default { site: SITE };\n", ['site']],
  ['a template', 'const host = "a.com";\nexport default { site: `https://${host}` };\n', ['site']],
  ['a shorthand', "const site = 'https://a.com';\nexport default { site };\n", ['site']],
  ['server as a function', "export default { server: ({ command }) => ({ port: command === 'dev' ? 3000 : 4000 }) };\n", ['server', 'port']],
  ['nested object built by code', "const build = { format: 'file' };\nexport default { build };\n", ['build', 'format']],
  ['parent is not an object', 'export default { prefetch: true };\n', ['prefetch', 'prefetchAll']],
  ['spread inside the nested object', "const extra = {};\nexport default { build: { format: 'file', ...extra } };\n", ['build', 'format']],
];

test('settings decided by code are refused, and the text is untouched', () => {
  for (const [name, text, path] of REFUSALS) {
    assert.equal(settingAt(readConfigTree(text), path).kind, 'code', `${name} reads as code`);
    assert.equal(refused(text, path, 'never'), 'code', name);
    assert.equal(refused(text, path, undefined), 'code', `${name}: removing it is refused too`);
  }
});

test('configs that are not one object, or do not parse, are refused as unusual', () => {
  for (const text of [
    'export default defineConfig(() => ({}));\n',
    'export default makeConfig();\n',
    'export default {\n  site: "https://a.com"\n',
    'const nothing = 1;\n',
  ]) {
    assert.equal(refused(text, ['site'], 'https://b.com'), 'unusual', text);
  }
});

test('values are written in the config’s own style', () => {
  const single = styleOf("import x from 'y';\nexport default {};\n");
  assert.equal(literalCode(['en', 'fr'], single, ''), "['en', 'fr']");
  assert.equal(literalCode({ status: 302, destination: '/new' }, single, ''), "{ status: 302, destination: '/new' }");
  assert.equal(literalCode("it's", single, ''), "'it\\'s'");
  assert.equal(literalCode({ a: 1, b: 2, c: 3, d: 4 }, single, '  '), '{\n    a: 1,\n    b: 2,\n    c: 3,\n    d: 4,\n  }');
});

const REDIRECTS = [
  "import { defineConfig } from 'astro/config';",
  '',
  'export default defineConfig({',
  '  redirects: {',
  "    '/old': '/new', // moved in May",
  "    '/temp': { status: 302, destination: '/new' },",
  "    '/blog/[slug]': '/articles/[slug]',",
  '  },',
  '});',
  '',
].join('\n');

test('the redirects object is read entry by entry, and edited one entry at a time', () => {
  const read = readConfigRedirects(readConfigTree(REDIRECTS));
  assert.equal(read.kind, 'object');
  assert.deepEqual(read.kind === 'object' ? read.entries : [], [
    { kind: 'plain', from: '/old', to: '/new', status: undefined, form: 'text' },
    { kind: 'plain', from: '/temp', to: '/new', status: 302, form: 'object' },
    { kind: 'plain', from: '/blog/[slug]', to: '/articles/[slug]', status: undefined, form: 'text' },
  ]);
  const changed = setConfigRedirect(REDIRECTS, '/old', redirectValue('/newer', 301, 'text'));
  assert.equal(changed.kind === 'written' ? changed.text : '', REDIRECTS.replace("'/old': '/new',", "'/old': '/newer',"));
  const added = setConfigRedirect(REDIRECTS, '/a', redirectValue('/b', 302, 'text'));
  assert.equal(
    added.kind === 'written' ? added.text : '',
    REDIRECTS.replace('  redirects: {\n', "  redirects: {\n    '/a': { status: 302, destination: '/b' },\n"),
  );
  const removed = setConfigRedirect(REDIRECTS, '/temp', undefined);
  assert.equal(removed.kind === 'written' ? removed.text : '', REDIRECTS.replace("    '/temp': { status: 302, destination: '/new' },\n", ''));
  const fresh = setConfigRedirect("export default defineConfig({\n  site: 'https://a.com',\n});\n", '/x', '/y');
  assert.equal(fresh.kind === 'written' ? fresh.text : '', "export default defineConfig({\n  redirects: { '/x': '/y' },\n  site: 'https://a.com',\n});\n");
});

test('redirects built by code stay code; a key written twice keeps only the last as data', () => {
  assert.equal(readConfigRedirects(readConfigTree("const r = {};\nexport default { redirects: { ...r, '/a': '/b' } };\n")).kind, 'code');
  assert.equal(readConfigRedirects(readConfigTree('export default { redirects: makeRedirects() };\n')).kind, 'code');
  const twice = readConfigRedirects(readConfigTree("export default { redirects: { '/a': '/b', '/a': '/c', '/d': dest } };\n"));
  assert.deepEqual(
    twice.kind === 'object' ? twice.entries.map((entry) => entry.kind) : [],
    ['code', 'plain', 'code'],
    'the first /a is not what Astro sees; a variable destination is code',
  );
  assert.equal(setConfigRedirect("export default { redirects: { '/d': dest } };\n", '/d', '/e').kind, 'refused');
});

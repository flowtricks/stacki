// Goal: astro.config settings count as plain values only when what is written is what Astro will see. A later
// spread or computed key, a duplicate, or code that changes the config object afterwards must make a key
// "code", at the top level and inside nested options, and no edit may then write an ineffective value.
// Method: one config per way of overriding or mutating, read through the generic engine, then the same cases
// pushed through the edits to prove they are refused and the text is untouched.
import assert from 'node:assert/strict';
import test from 'node:test';
import { integrationCalls, readConfigTree, settingOf } from '#dist/electron/project/astroConfig/configAst.js';
import { addIntegration } from '#dist/electron/project/astroConfig/configEdit.js';
import { connectSitemap, setConfigAddresses, setSitemapOption } from '#dist/electron/project/seo/sitemapConfigEdit.js';
import { hostsIn } from '../../../helpers/urlHosts.js';
import { measureSpeedFactor } from '../../../helpers/scaleFixtures.ts';

function tree(text: string) {
  const read = readConfigTree(text);
  assert.ok(read !== undefined, 'the config parses');
  return read;
}

function setting(text: string, key = 'site') {
  const read = tree(text);
  return settingOf(read, read.options, key);
}

const plain = (value: unknown) => ({ kind: 'value', value });
const code = { kind: 'code' };
const unset = { kind: 'unset' };

test('a spread or computed key after a setting makes it code; one before it does not', () => {
  assert.deepEqual(setting("export default { site: 'a', ...other };"), code);
  assert.deepEqual(setting("export default { ...other, site: 'a' };"), plain('a'));
  assert.deepEqual(setting("export default { site: 'a', [name]: 'b' };"), code);
  assert.deepEqual(setting("export default { [name]: 'b', site: 'a' };"), plain('a'));
  assert.deepEqual(setting("export default { ...other, base: '/x' };"), code);
});

test('with duplicate keys the last one decides', () => {
  assert.deepEqual(setting("export default { site: 'a', site: 'b' };"), plain('b'));
  assert.deepEqual(setting("export default { site: 'a', site: env.SITE };"), code);
  assert.deepEqual(setting("export default { site: env.SITE, site: 'b' };"), plain('b'));
  assert.deepEqual(setting("export default { site: 'a', ...other, site: 'b' };"), plain('b'));
});

test('a nested object with a spread is code as a whole', () => {
  assert.deepEqual(setting("export default { build: { format: 'file', ...other } };", 'build'), code);
  assert.deepEqual(setting("export default { build: { format: 'file', format: 'directory' } };", 'build'), plain({ format: 'directory' }));
});

test('a named config object changed later counts as code for the keys changed', () => {
  const base = "const config = { site: 'a', base: '/b', integrations: [] };\n";
  const end = '\nexport default config;';
  for (const change of [
    "config.site = 'z';",
    "config['site'] = 'z';",
    "if (process.env.X) { config.site += '/x'; }",
    'delete config.site;',
    'rename(config.site);',
  ]) {
    assert.deepEqual(setting(base + change + end), code, change);
    assert.deepEqual(setting(base + change + end, 'base'), plain('/b'), change);
  }
  assert.deepEqual(setting(`${base}config.integrations.push(other());${end}`, 'integrations'), code);
  assert.deepEqual(setting(`${base}const list = config.integrations; list.push(other());${end}`, 'integrations'), code);
  assert.deepEqual(setting(`${base}config.trailingSlash = 'never';${end}`, 'trailingSlash'), code);
});

test('a whole config object that escapes or is changed by name makes every key code', () => {
  const base = "const config = { site: 'a' };\n";
  const end = '\nexport default defineConfig(config);';
  for (const change of [
    'Object.assign(config, extra);',
    'apply(config);',
    'const alias = config; alias.site = 1;',
    'config[key] = 1;',
    'export const x = [config];',
  ]) {
    assert.deepEqual(setting(base + change + end), code, change);
    assert.deepEqual(setting(base + change + end, 'base'), code, change);
  }
  assert.deepEqual(setting("let config = { site: 'a' };\nconfig = other;\nexport default config;"), code);
});

test('reading the config, exporting it and unrelated names change nothing', () => {
  for (const text of [
    "const config = { site: 'a' };\nconst home = `${config.site}/x`;\nif (config.site === 'a') {}\nexport default config;",
    "const config = { site: 'a' };\nexport default defineConfig(config);",
    "const config = defineConfig({ site: 'a' });\nexport default config;",
    "const config = { site: 'a' } satisfies Config;\nmodule.exports = config;",
    "const base = { site: 'x' };\nconst config = { site: 'a' };\nconst other = { ...config, config: 1 };\nbase.config = 2;\nexport default config;",
  ]) {
    assert.deepEqual(setting(text), plain('a'), text);
  }
  assert.deepEqual(setting('const config = {};\nexport default config;'), unset);
});

const HEAD = "import { defineConfig } from 'astro/config';\nimport sitemap from '@astrojs/sitemap';\n";

test('no edit writes a sitemap option that something else overrides', () => {
  for (const options of ["{ changefreq: 'weekly', ...shared }", "{ changefreq: 'weekly', [key]: 1 }", '{ ...shared }']) {
    const text = `${HEAD}export default defineConfig({ site: 'https://x.test', integrations: [sitemap(${options})] });\n`;
    assert.equal(setSitemapOption(text, 'changefreq', 'daily'), undefined, options);
    assert.equal(connectSitemap(text, { specifier: './src/sitemap.settings.json', language: 'javascript' }), undefined, options);
  }
  const after = `${HEAD}export default defineConfig({ integrations: [sitemap({ ...shared, changefreq: 'weekly' })] });\n`;
  assert.equal(setSitemapOption(after, 'changefreq', 'daily'), after.replace('weekly', 'daily'));
  const pages = `${HEAD}export default defineConfig({ integrations: [sitemap({ customPages: ['https://x.test/a'], ...shared })] });\n`;
  assert.equal(setConfigAddresses(pages, ['https://x.test/b'], []), undefined);
  const twice = `${HEAD}export default defineConfig({ integrations: [sitemap({ priority: 0.1, priority: 0.2 })] });\n`;
  assert.equal(setSitemapOption(twice, 'priority', 0.9), twice.replace('0.2', '0.9'));
  // Removing the later duplicate would bring the earlier one back, so it is refused.
  assert.equal(setSitemapOption(twice, 'priority', undefined), undefined);
});

test('no edit touches an integrations list that is overridden or changed later', () => {
  const overridden = [
    `${HEAD}export default defineConfig({ integrations: [sitemap()], ...shared });\n`,
    `${HEAD}const config = { integrations: [sitemap()] };\nconfig.integrations = [];\nexport default config;\n`,
    `${HEAD}const config = { integrations: [sitemap()] };\nconfig.integrations.push(more());\nexport default config;\n`,
  ];
  for (const text of overridden) {
    assert.ok(
      integrationCalls(tree(text)).every((call) => !call.direct),
      text,
    );
    assert.equal(setSitemapOption(text, 'priority', 0.5), undefined, text);
    assert.equal(connectSitemap(text, { specifier: './src/sitemap.settings.json', language: 'javascript' }), undefined, text);
  }
  const wanted = { module: '@astrojs/sitemap', name: 'sitemap', site: 'https://x.test', needsSite: true };
  assert.equal(addIntegration('export default { integrations: [], ...shared };\n', wanted), undefined);
  assert.equal(addIntegration('export default { ...shared };\n', wanted), undefined);
  assert.equal(addIntegration('const c = {};\nc.integrations = [];\nexport default c;\n', wanted), undefined);
  // A site that code may set is left to that code: no second `site` is written.
  const spreadSite = addIntegration("export default { integrations: [], site: 'https://y.test', ...shared, integrations: [] };\n", wanted);
  assert.equal(
    hostsIn(spreadSite ?? '').some((host) => host === 'x.test'),
    false,
  );
});

test('a config of any size is read, its settings plain, fast (AGENTS.md rule 11)', () => {
  // Past the old 1,000,000-character and 200,000-node bounds: a config with a large literal table beside its settings.
  const table = Array.from({ length: 80_000 }, (_, index) => `  ['/old-page-${index}', '/new-page-${index}'],`).join('\n');
  const text = `const table = [\n${table}\n];\nexport default { site: 'https://example.com', base: '/docs' };\n`;
  assert.ok(text.length > 2_000_000, 'the file is past 2 MB');
  const started = performance.now();
  const read = tree(text);
  assert.deepEqual(settingOf(read, read.options, 'site'), plain('https://example.com'));
  assert.deepEqual(settingOf(read, read.options, 'base'), plain('/docs'));
  assert.notEqual(read.changed, 'all', 'a large file is still read key by key, not all as code');
  const elapsedMs = performance.now() - started;
  // The bound on the reference machine, scaled by how much slower this one runs a fixed workload (scaleFixtures.ts).
  const readMsBound = Math.round(15_000 * measureSpeedFactor());
  assert.ok(elapsedMs < readMsBound, `read in ${elapsedMs.toFixed(0)} ms`);
});

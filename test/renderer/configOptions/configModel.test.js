// Goal: the Config screen's pure model holds what the screen promises. Folds: the stored list of open groups is
// parsed like any input from storage (not a list, an unknown group, a repeat or too many entries are refused, never
// trusted), a fold or unfold changes exactly one group and keeps catalog order, the first groups (Site and URLs,
// Build and output) are open when nothing is stored, and a link's group is opened on top of what is remembered.
// Search: it is the settings lists' one search, so an option is found by its label, its key, its group's name or a
// synonym, a query is bounded and lower-cased before it is used, and a group with no match is left out; "Changed"
// leaves only what the config decides, and each group counts what the config decides in it whatever the filter.
// Method: bundle the model, the folds and the shared query helpers with esbuild and call them on exact cases, valid
// and invalid, with a stand-in translator that returns the English words.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/config-model.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export * from './src/features/configOptions/configModel';",
      "export * from './src/features/configOptions/configFolds';",
      "export { settingsQueryOf, SETTINGS_QUERY_CHARS_MAX } from './src/ui/settingsList/settingsQuery';",
      "export { CONFIG_GROUPS } from './shared/properties/configOptions/configGroups';",
      "export { messages } from './shared/properties/i18n/messages/en/index';",
    ].join('\n'),
    resolveDir: repoPath('package.json').replace(/package\.json$/, ''),
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom'],
  logLevel: 'silent',
});
const model = require(output);

const translate = (key) => model.messages[key] ?? key;
const STATE = {
  revision: 'r1',
  configFile: 'astro.config.mjs',
  astroVersion: '7.1.0',
  options: [
    { id: 'site', state: 'code', code: 'site: SITE_URL' },
    { id: 'compressHTML', state: 'value', value: 'jsx', code: "compressHTML: 'jsx'" },
    { id: 'vite.resolve.alias', state: 'value', value: { '@c': '/src/c' }, code: "alias: { '@c': '/src/c' }" },
  ],
  plugins: { kind: 'none' },
  integrations: [],
  envNames: { kind: 'none' },
};
const shown = (query, changedOnly = false) =>
  model
    .visibleGroups(translate, STATE, { query: model.settingsQueryOf(query), changedOnly })
    .map((group) => [group.group, group.rows.map((row) => row.option.id)]);

test('a stored list of open groups is parsed, never trusted', () => {
  assert.deepEqual(model.parseOpenGroups([]), []);
  assert.deepEqual(model.parseOpenGroups(['vite', 'site']), ['site', 'vite'], 'kept in catalog order');
  for (const bad of [undefined, JSON.parse('null'), 'site', {}, [1], ['site', 'site'], ['nowhere'], [...model.CONFIG_GROUPS, 'site']]) {
    assert.equal(model.parseOpenGroups(bad), undefined, JSON.stringify(bad));
  }
});

test('the first groups start open, a link opens its group, a toggle changes one group', () => {
  assert.deepEqual(model.firstOpenGroups(undefined, undefined), ['site', 'build']);
  assert.deepEqual(model.firstOpenGroups([], 'site'), ['site'], 'a folded group a link asks for opens');
  assert.deepEqual(model.firstOpenGroups(['vite'], undefined), ['vite'], 'what is remembered wins over the first groups');
  assert.deepEqual(model.toggledGroup(['site', 'build'], 'site'), ['build']);
  assert.deepEqual(model.toggledGroup(['build'], 'site'), ['site', 'build']);
  assert.equal(model.CONFIG_FOLDS.storageKey, 'stacki.config.openGroups', 'Config keeps its folds under its own key');
});

test('search finds an option by label, key, group or synonym, bounded and lower-cased', () => {
  assert.deepEqual(shown('csstarget'), [['vite', ['vite.build.cssTarget']]], 'by its key');
  assert.ok(
    shown('MINIFY').some(([, rows]) => rows.includes('compressHTML')),
    'by a synonym, whatever the case',
  );
  assert.ok(
    shown('compress').some(([, rows]) => rows.includes('compressHTML')),
    'by its label',
  );
  assert.deepEqual(shown('zzzz'), [], 'a group with no match is left out');
  assert.equal(model.settingsQueryOf('x'.repeat(500)).length, model.SETTINGS_QUERY_CHARS_MAX, 'a query is bounded');
  assert.equal(model.isFiltering({ query: '', changedOnly: false }), false);
  assert.equal(model.isFiltering({ query: 'a', changedOnly: false }), true);
});

test('"Changed" leaves what the config decides; each group counts its own', () => {
  assert.deepEqual(shown('', true), [
    ['site', ['site', 'compressHTML']],
    ['vite', ['vite.resolve.alias']],
  ]);
  assert.equal(model.changedTotal(STATE), 3);
  const groups = model.visibleGroups(translate, STATE, { query: model.settingsQueryOf('compress'), changedOnly: false });
  assert.equal(groups.find((group) => group.group === 'site').changed, 2, 'the count ignores the search');
  assert.equal(model.isChanged({ id: 'base', state: 'unset' }), false);
});

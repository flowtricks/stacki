// Goal: the Config screen's pure model holds what the screen promises (docs/config-options.md).
// Sections: every option of the catalog is reachable exactly once, from its own group's dialog, either among the few
// rows a dialog leads with (never more than SECTION_PRIMARY_ROWS_MAX) or under "More options"; an option the list does
// not name still lands under "More options"; every section's writable options fit in one request, so Done and "Reset
// section" are always one review. Summaries: a section the config leaves alone reads "Default"; a set option reads in
// words (switches on/off, choices by label, lists by count or first item, code as "set in code"), at most two phrases
// and "+N more". Draft: an edit is held until Done, an edit back to what the config says leaves the draft, a reset
// drafts undefined, rows draw the drafted value, and "Reset section" covers only options set plainly that the screen
// writes. Lines: "Open as code" finds the first written option's line. Search: the settings lists' one search, by
// label, key, group or synonym, bounded and lower-cased, results in section order; "Changed" leaves only what the
// config decides.
// Method: bundle the model with esbuild and call it on exact cases, valid and invalid, with the real English
// translator (shared/core/i18n/catalog.ts) so plurals and placeholders are filled as the app fills them.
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
      "export * from './src/features/configOptions/configSummary';",
      "export * from './src/features/configOptions/configDraft';",
      "export * from './src/features/configOptions/configLines';",
      "export * from './shared/properties/configOptions/configSections';",
      "export { CONFIG_OPTIONS, isEditable } from './shared/properties/configOptions/configCatalog';",
      "export { CONFIG_OPTIONS_LIMITS } from './shared/properties/configOptions/configOptionsLimits';",
      "export { settingsQueryOf, SETTINGS_QUERY_CHARS_MAX } from './src/ui/settingsList/settingsQuery';",
      "export { CONFIG_GROUPS } from './shared/properties/configOptions/configGroups';",
      "export { createTranslator } from './shared/core/i18n/catalog';",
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

const translate = model.createTranslator({
  locale: 'en',
  catalog: model.messages,
  fallback: model.messages,
  onIssue: (issue) => {
    throw new Error(`i18n issue: ${JSON.stringify(issue)}`);
  },
});
const STATE = {
  revision: 'r1',
  configFile: 'astro.config.mjs',
  astroVersion: '7.1.0',
  options: [
    { id: 'site', state: 'code', code: 'site: SITE_URL' },
    { id: 'compressHTML', state: 'value', value: 'jsx', code: "compressHTML: 'jsx'" },
    { id: 'vite.resolve.alias', state: 'value', value: { '@c': '/src/c' }, code: "alias: { '@c': '/src/c' }" },
    { id: 'image.domains', state: 'value', value: ['a.example', 'b.example'], code: "domains: ['a.example', 'b.example']" },
    { id: 'image.responsiveStyles', state: 'value', value: true, code: 'responsiveStyles: true' },
    { id: 'image.layout', state: 'value', value: 'constrained', code: "layout: 'constrained'" },
  ],
  plugins: { kind: 'none' },
  integrations: [],
  envNames: { kind: 'none' },
};
const rows = model.allRowsById(STATE);
const ids = (results) => results.map((row) => row.option.id);
const find = (query, changedOnly = false) => ids(model.findResults(translate, STATE, { query: model.settingsQueryOf(query), changedOnly }));
const summaryOf = (group, state = STATE) => model.sectionSummary(translate, model.allRowsById(state), model.configSection(group));

test('every option is reachable exactly once, from its own section', () => {
  const reached = model.CONFIG_SECTIONS.flatMap((section) =>
    [...section.primary, ...section.more].flatMap((cluster) => cluster.options.map((id) => [section.group, id])),
  );
  assert.equal(reached.length, model.CONFIG_OPTIONS.length, 'one place per option');
  assert.equal(new Set(reached.map(([, id]) => id)).size, model.CONFIG_OPTIONS.length, 'no option twice');
  for (const option of model.CONFIG_OPTIONS) {
    const [group] = reached.find(([, id]) => id === option.id);
    assert.equal(group, option.group, `${option.id} sits in its own group's dialog`);
  }
  assert.deepEqual(
    model.CONFIG_SECTIONS.map((section) => section.group),
    [...model.CONFIG_GROUPS],
    'one section per group, in order',
  );
});

test('a dialog leads with a few rows and folds the rest', () => {
  for (const section of model.CONFIG_SECTIONS) {
    assert.ok(section.primary.length <= model.SECTION_PRIMARY_ROWS_MAX, `${section.group} leads with ${section.primary.length} rows`);
    for (const cluster of [...section.primary, ...section.more]) {
      assert.ok(cluster.options.length > 0, `${cluster.id} holds an option`);
      assert.equal(cluster.options.length > 1, cluster.label !== undefined, `${cluster.id}: a cluster of several is named, a single option is not`);
    }
  }
  const images = model.configSection('images');
  assert.deepEqual(
    images.primary.map((cluster) => cluster.options),
    [
      ['image.domains', 'image.remotePatterns'],
      ['image.layout', 'image.responsiveStyles', 'image.objectFit', 'image.objectPosition'],
    ],
    'Images leads with remote images and layout and fit, each one row',
  );
  assert.deepEqual(model.placeOfOption('images', 'image.dangerouslyProcessSVG').inMore, true, 'SVG handling is under More options');
  assert.deepEqual(model.placeOfOption('images', 'image.objectFit').cluster.id, 'layoutFit');
  assert.equal(model.placeOfOption('images', 'nowhere'), undefined, 'an unknown option has no place');
  assert.deepEqual(model.configSection('more').primary, [], 'Other options lists everything at once');
  assert.ok(
    model.configSection('more').more.some((cluster) => cluster.options.includes('session')),
    'an option the list does not name still lands under More options',
  );
});

test('every section’s writable options fit one request, so Done and Reset section are one review', () => {
  for (const section of model.CONFIG_SECTIONS) {
    const writable = [...section.primary, ...section.more].flatMap((cluster) => cluster.options).filter((id) => model.isEditable(rows.get(id).option));
    assert.ok(writable.length <= model.CONFIG_OPTIONS_LIMITS.changesMax, `${section.group}: ${writable.length} writable options`);
  }
});

test('a section the config leaves alone reads Default; a set one reads in words', () => {
  assert.deepEqual(summaryOf('server'), { text: 'Default', changed: 0 });
  assert.deepEqual(summaryOf('images'), { text: 'Remote images from 2 sites · Image layout: Constrained · +1 more', changed: 3 });
  assert.equal(summaryOf('site').text, 'Web address set in code · Compress HTML: Keep spaces between words');
  assert.equal(summaryOf('vite').text, 'Import shortcuts: 1 entry');
  const one = { ...STATE, options: [{ id: 'image.domains', state: 'value', value: ['a.example'], code: '' }] };
  assert.equal(summaryOf('images', one).text, 'Remote images from 1 site', 'plural by count');
  const flags = {
    ...STATE,
    options: [
      { id: 'markdown.gfm', state: 'value', value: false, code: '' },
      { id: 'i18n.locales', state: 'value', value: ['en', 'fr', 'de'], code: '' },
      { id: 'vite.build.cssTarget', state: 'value', value: ['safari15', 'chrome100'], code: '' },
    ],
  };
  assert.equal(summaryOf('markdown', flags).text, 'GitHub-style Markdown off');
  assert.equal(summaryOf('i18n', flags).text, '3 languages');
  assert.equal(summaryOf('vite', flags).text, 'CSS browser support: safari15 +1');
  const rowsOfCluster = model.configSection('images').primary[1].options.map((id) => rows.get(id));
  assert.equal(model.rowsSummary(translate, rowsOfCluster), 'Image layout: Constrained · Responsive image styles on', 'a cluster previews in words');
  assert.equal(model.optionPhrase(translate, rows.get('base').option, { id: 'base', state: 'unset' }), undefined, 'a default has no phrase');
});

test('a draft holds edits until Done, and drops an edit back to what the config says', () => {
  let draft = model.EMPTY_DRAFT;
  draft = model.draftWith(draft, rows, [{ id: 'base', value: '/docs' }]);
  draft = model.draftWith(draft, rows, [{ id: 'compressHTML', value: undefined }]);
  assert.deepEqual(model.draftChanges(draft), [
    { id: 'base', value: '/docs' },
    { id: 'compressHTML', value: undefined },
  ]);
  assert.deepEqual(model.draftedView(rows.get('base').view, draft), { id: 'base', state: 'value', value: '/docs', code: '' });
  assert.deepEqual(model.draftedView(rows.get('compressHTML').view, draft), { id: 'compressHTML', state: 'unset' }, 'a reset draws the default');
  assert.equal(model.draftedView(rows.get('trailingSlash').view, draft), rows.get('trailingSlash').view, 'an untouched row is as read');
  draft = model.draftWith(draft, rows, [{ id: 'compressHTML', value: 'jsx' }]);
  draft = model.draftWith(draft, rows, [{ id: 'base', value: undefined }]);
  assert.equal(draft.size, 0, 'edits back to the config leave nothing to review');
  assert.throws(() => model.draftWith(draft, rows, [{ id: 'nowhere', value: 1 }]), /Assertion failed: draftWith: nowhere is an option of the catalog/);
  assert.throws(() => model.draftWith(draft, rows, [{ id: 'redirects', value: {} }]), /Assertion failed: draftWith: redirects is an option the screen edits/);
  const tooMany = new Map(Array.from({ length: model.CONFIG_OPTIONS_LIMITS.changesMax + 1 }, (_, index) => [`x${index}`, 1]));
  assert.equal(model.draftFits(tooMany), false, 'past the request bound Done refuses with a toast');
  assert.equal(model.draftFits(model.EMPTY_DRAFT), true);
});

test('Reset section drafts only options set plainly that the screen writes', () => {
  const site = model.sectionRows(rows, model.configSection('site'));
  assert.deepEqual(model.sectionResets(site), [{ id: 'compressHTML', value: undefined }], 'code stays code');
  assert.deepEqual(model.sectionResets(model.sectionRows(rows, model.configSection('server'))), [], 'nothing set, nothing to reset');
  const output = { ...STATE, options: [{ id: 'output', state: 'value', value: 'server', code: "output: 'server'" }] };
  assert.deepEqual(
    model.sectionResets(model.sectionRows(model.allRowsById(output), model.configSection('build'))),
    [],
    'an option another screen owns is never reset here',
  );
});

test('"Open as code" finds the first written option’s line', () => {
  const source = ['export default defineConfig({', '  site: SITE_URL,', "  compressHTML: 'jsx',", '});'].join('\n');
  assert.equal(model.firstWrittenLine(source, [rows.get('base').view, rows.get('compressHTML').view]), 3);
  assert.equal(model.firstWrittenLine(source, [rows.get('site').view, rows.get('compressHTML').view]), 2, 'in the order asked');
  assert.equal(model.firstWrittenLine(source, [rows.get('base').view]), undefined, 'nothing written: the file opens at its top');
  assert.equal(model.firstWrittenLine('', [rows.get('compressHTML').view]), undefined, 'text not found: the file opens at its top');
});

test('Find a setting: by label, key, group or synonym, bounded and lower-cased, in section order', () => {
  assert.deepEqual(find('csstarget'), ['vite.build.cssTarget'], 'by its key');
  assert.ok(find('MINIFY').includes('compressHTML'), 'by a synonym, whatever the case');
  assert.ok(find('compress').includes('compressHTML'), 'by its label');
  assert.ok(find('images').includes('image.dangerouslyProcessSVG'), 'by its section, folded options too');
  assert.deepEqual(find('zzzz'), []);
  assert.equal(model.settingsQueryOf('x'.repeat(500)).length, model.SETTINGS_QUERY_CHARS_MAX, 'a query is bounded');
  assert.equal(model.isFiltering({ query: '', changedOnly: false }), false);
  assert.equal(model.isFiltering({ query: 'a', changedOnly: false }), true);
});

test('"Changed" leaves what the config decides, in section order', () => {
  assert.deepEqual(find('', true), ['site', 'compressHTML', 'image.domains', 'image.layout', 'image.responsiveStyles', 'vite.resolve.alias']);
  assert.equal(model.changedTotal(STATE), 6);
  assert.equal(model.isChanged({ id: 'base', state: 'unset' }), false);
});

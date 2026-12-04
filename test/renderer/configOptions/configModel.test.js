// Goal: the Config screen's pure model holds what the screen promises (docs/config-options.md).
// Sections: every option Config is home to is reachable exactly once, from its own group's dialog, either among the
// few rows a dialog leads with (never more than SECTION_PRIMARY_ROWS_MAX while it folds) or under "More options", which
// hides at least MORE_OPTIONS_FIELDS_MIN settings or none (they then show inline); an option the list does not name
// still lands in its section; options another panel owns (fonts, redirects) are no row, but the search finds them and
// names their panel; every section's writable options fit in one request, so Done and "Reset
// section" are always one review. Summaries: a section the config leaves alone reads "Default"; a set option reads in
// words (switches on/off, choices by label, lists by count or first item, code as "set in code"), at most two phrases
// and "+N more". Draft: an edit is held until Done, an edit back to what the config says leaves the draft, a reset
// drafts undefined, rows draw the drafted value, and "Reset section" covers only options set plainly that the screen
// writes. Search: the settings lists' one search, by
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
      "export * from './src/features/configOptions/configAddress';",
      "export { choiceText } from './src/features/configOptions/configText';",
      "export { configOption } from './shared/properties/configOptions/configCatalog';",
      "export * from './shared/properties/configOptions/configSections';",
      "export { CONFIG_OPTIONS, isEditable } from './shared/properties/configOptions/configCatalog';",
      "export { CONFIG_OPTIONS_LIMITS } from './shared/properties/configOptions/configOptionsLimits';",
      "export { settingsQueryOf, SETTINGS_QUERY_CHARS_MAX } from './src/ui/settingsList/settingsQuery';",
      "export { CONFIG_GROUPS } from './shared/properties/configOptions/configGroups';",
      "export { isConfigHomed } from './shared/properties/settingHomes';",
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
  envSchema: { kind: 'none' },
  validateSecrets: { kind: 'unset' },
  integrations: [],
  integrationsByCode: false,
  output: { kind: 'unset' },
  adapter: { kind: 'unset' },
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
  const homed = model.CONFIG_OPTIONS.filter((option) => model.isConfigHomed(option.id));
  assert.ok(homed.length < model.CONFIG_OPTIONS.length, 'some options are another panel’s');
  assert.equal(reached.length, homed.length, 'one place per option Config is home to');
  assert.equal(new Set(reached.map(([, id]) => id)).size, homed.length, 'no option twice');
  assert.ok(!reached.some(([, id]) => id === 'fonts' || id === 'redirects'), 'fonts and redirects are not rows here');
  for (const option of homed) {
    const [group] = reached.find(([, id]) => id === option.id);
    assert.equal(group, option.group, `${option.id} sits in its own group's dialog`);
  }
  assert.deepEqual(
    model.CONFIG_SECTIONS.map((section) => section.group),
    [...model.CONFIG_GROUPS],
    'one section per group, in order',
  );
});

test('a dialog leads with a few rows and folds the rest, or shows a short rest inline', () => {
  for (const section of model.CONFIG_SECTIONS) {
    if (section.more.length > 0) {
      assert.ok(section.primary.length <= model.SECTION_PRIMARY_ROWS_MAX, `${section.group} leads with ${section.primary.length} rows`);
      assert.ok(section.more.flatMap((cluster) => cluster.options).length >= model.MORE_OPTIONS_FIELDS_MIN, `${section.group} folds enough`);
    }
    for (const cluster of [...section.primary, ...section.more]) {
      assert.equal(cluster.options.length, 1, `${cluster.id}: one option per row, nothing to drill into`);
    }
  }
  const images = model.configSection('images');
  assert.deepEqual(
    images.primary.map((cluster) => cluster.id),
    ['image.domains', 'image.remotePatterns', 'image.layout', 'image.responsiveStyles', 'image.objectFit'],
    'Images leads with its five common settings, each its own row',
  );
  assert.equal(model.placeOfOption('images', 'image.dangerouslyProcessSVG').inMore, true, 'four rarer image settings fold');
  assert.ok(model.configSection('vite').more.length > 0, 'Vite folds its many rarer settings');
  assert.deepEqual(model.configSection('i18n').more, [], 'two rarer language settings are too few to fold: they show inline');
  assert.equal(model.placeOfOption('images', 'image.objectFit').cluster.id, 'image.objectFit');
  assert.equal(model.placeOfOption('images', 'nowhere'), undefined, 'an unknown option has no place');
  const other = model.configSection('more');
  assert.ok(
    [...other.primary, ...other.more].some((cluster) => cluster.options.includes('session')),
    'an option the list does not name still lands in its section',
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
  assert.equal(summaryOf('site').text, 'Web address set in code');
  assert.ok(summaryOf('building').text.includes('Compress HTML: Keep spaces between words'), 'how the build writes HTML is Building’s');
  assert.equal(summaryOf('vite').text, 'Import shortcuts: 1 entry');
  // The hosting rows read in their own words, never "set in code", for a value the row shows and changes.
  const hosting = {
    ...STATE,
    options: [],
    output: { kind: 'value', value: 'server' },
    adapter: { kind: 'value', value: '@astrojs/node' },
    integrations: [{ name: '@astrojs/sitemap', direct: true }],
  };
  assert.equal(summaryOf('hosting', hosting).text, 'Hosting mode: Build on each visit (SSR) · Hosting adapter: @astrojs/node · +1 more');
  const byCode = { ...STATE, options: [{ id: 'adapter', state: 'code', code: 'adapter: pick()' }], adapter: { kind: 'code' } };
  assert.equal(summaryOf('hosting', byCode).text, 'Hosting adapter set in code', 'code stays code');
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
  assert.equal(summaryOf('i18n', flags).text, '3 languages', 'every language setting is in Languages');
  assert.equal(summaryOf('vite', flags).text, 'CSS browser support: safari15 +1');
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
  assert.throws(() => model.draftWith(draft, rows, [{ id: 'output', value: 'server' }]), /Assertion failed: draftWith: output is an option the screen edits/);
  assert.throws(() => model.draftWith(draft, rows, [{ id: 'fonts', value: [] }]), /Assertion failed: draftWith: fonts is an option of the catalog/);
  const tooMany = new Map(Array.from({ length: model.CONFIG_OPTIONS_LIMITS.changesMax + 1 }, (_, index) => [`x${index}`, 1]));
  assert.equal(model.draftFits(tooMany), false, 'past the request bound Done refuses with a toast');
  assert.equal(model.draftFits(model.EMPTY_DRAFT), true);
});

test('Reset section drafts only options set plainly that the screen writes', () => {
  const site = model.sectionRows(rows, model.configSection('site'));
  assert.deepEqual(model.sectionResets(site), [], 'code stays code');
  const build = model.sectionRows(rows, model.configSection('building'));
  assert.deepEqual(model.sectionResets(build), [{ id: 'compressHTML', value: undefined }]);
  assert.deepEqual(model.sectionResets(model.sectionRows(rows, model.configSection('server'))), [], 'nothing set, nothing to reset');
  const output = { ...STATE, options: [{ id: 'output', state: 'value', value: 'server', code: "output: 'server'" }] };
  assert.deepEqual(
    model.sectionResets(model.sectionRows(model.allRowsById(output), model.configSection('hosting'))),
    [],
    'an option another screen owns is never reset here',
  );
});

test('Find a setting: by label, key, group or synonym, bounded and lower-cased, in section order', () => {
  assert.deepEqual(find('csstarget'), ['vite.build.cssTarget'], 'by its key');
  assert.ok(find('MINIFY').includes('compressHTML'), 'by a synonym, whatever the case');
  assert.ok(find('compress').includes('compressHTML'), 'by its label');
  assert.ok(find('images').includes('image.dangerouslyProcessSVG'), 'by its section, folded options too');
  assert.deepEqual(find('zzzz'), []);
  const elsewhere = (query) =>
    model.findElsewhere(translate, { query: model.settingsQueryOf(query), changedOnly: false }).map((result) => `${result.option.id}>${result.home}`);
  assert.deepEqual(elsewhere('font'), ['fonts>fonts'], 'fonts are found and lead to the Fonts panel');
  assert.deepEqual(elsewhere('redirect'), ['redirects>redirects']);
  assert.ok(!find('font').includes('fonts'), 'never as a row of Config');
  assert.deepEqual(model.findElsewhere(translate, { query: '', changedOnly: true }), [], '"Changed" lists Config’s own only');
  assert.equal(model.viewOfHome('secrets'), 'secrets');
  assert.throws(() => model.viewOfHome('mcp'), /Assertion failed/);
  assert.deepEqual(elsewhere('environment'), ['env.schema>secrets'], 'environment variables lead to Secrets');
  assert.ok(elsewhere('secret').includes('env.validateSecrets>secrets'));
  assert.ok(find('www').includes('site'), 'plain words find the web address');
  assert.ok(find('translate').includes('i18n.locales'), 'and the site’s languages');
  assert.ok(find('cache').includes('cacheDir'));
  assert.equal(model.settingsQueryOf('x'.repeat(500)).length, model.SETTINGS_QUERY_CHARS_MAX, 'a query is bounded');
  assert.equal(model.isFiltering({ query: '', changedOnly: false }), false);
  assert.equal(model.isFiltering({ query: 'a', changedOnly: false }), true);
});

test('"Changed" leaves what the config decides, in section order', () => {
  assert.deepEqual(find('', true), ['site', 'compressHTML', 'image.domains', 'image.layout', 'image.responsiveStyles', 'vite.resolve.alias']);
  assert.equal(model.changedTotal(STATE), 6);
  assert.equal(model.isChanged({ id: 'base', state: 'unset' }), false);
});

test('Page addresses reads as the address an About page gets, with what each choice does and Astro’s default marked', () => {
  const option = model.configOption('build.format');
  assert.equal(translate(option.curated.label), 'Page addresses');
  assert.equal(translate(option.curated.help), 'How your page addresses end once the site is published.');
  assert.deepEqual(
    ['directory', 'file', 'preserve'].map((choice) => [model.choiceText(translate, option, { choice }), translate(option.curated.choiceDescriptions[choice])]),
    [
      ['/about/', 'Each page gets its own folder'],
      ['/about.html', 'Addresses end in .html'],
      ['Match my file names', 'about.astro → /about.html, about/index.astro → /about/'],
    ],
  );
  assert.equal(option.fallback, 'directory', '/about/ is Astro’s default, marked in the menu');
  for (const word of ['url', 'address', '.html', 'folder']) {
    assert.ok(option.curated.synonyms.includes(word), word);
  }
});

test('the hint under Page addresses says the real address only when Ending slash disagrees', () => {
  const rowsWith = (options) => model.allRowsById({ ...STATE, options });
  const set = (id, value) => ({ id, state: 'value', value, code: '' });
  assert.equal(model.pageAddressNote(rowsWith([set('build.format', 'file'), set('trailingSlash', 'always')])), '/about.html');
  assert.equal(model.pageAddressNote(rowsWith([set('build.format', 'directory'), set('trailingSlash', 'never')])), '/about');
  assert.equal(model.pageAddressNote(rowsWith([set('build.format', 'file'), set('trailingSlash', 'never')])), undefined, 'they agree');
  assert.equal(model.pageAddressNote(rowsWith([])), undefined, 'defaults agree');
  assert.equal(
    model.pageAddressNote(rowsWith([{ id: 'trailingSlash', state: 'code', code: 'trailingSlash: pick()' }, set('build.format', 'file')])),
    undefined,
    'code decides: no guess',
  );
  assert.equal(translate('config.pageAddress.actual', { address: '/about.html' }), 'Pages will be at /about.html');
});

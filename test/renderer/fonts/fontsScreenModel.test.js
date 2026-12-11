// Goal: the redesigned Fonts screen's pure rules hold on their own. Advanced shows only the keys a provider
// takes (Google's variable axes on Google fonts only; none for a provider Stacki cannot name); an edit becomes
// a Review changes request for exactly that key of that font; drafts are refused when they are invalid (an axis
// whose low end is above its high end, a bad tag, a duplicate fallback, an unknown unicode range) and accepted
// when valid; usage groups by file with tags first, one row per file with its kinds of use, an icon role from its
// folder and a folder hint only when two names collide; a "not set up" row's off button
// says the project's, the person's or the files' reason, and nothing when it may act.
// Method: bundle the real modules with esbuild and call them over hand-made families and states.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/fonts-screen-model.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export * from './src/features/fonts/advanced/advancedModel';",
      "export { usageGroups } from './src/features/fonts/card/usageGroups';",
      "export { setupBlockedText } from './src/features/fonts/other/otherText';",
    ].join('\n'),
    resolveDir: repoPath('package.json').replace(/package\.json$/, ''),
    loader: 'tsx',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
  external: ['react', 'react-dom', '@codemirror/*', '@lezer/*'],
});
const model = require(output);

// Keys echo back with their values, so a test can see which words a rule chose.
const translate = (key, values) => (values === undefined ? key : `${key} ${JSON.stringify(values)}`);
const UNSET = { kind: 'unset' };
const ADVANCED = Object.fromEntries(
  ['fallbacks', 'optimizedFallbacks', 'display', 'subsets', 'formats', 'unicodeRange', 'featureSettings', 'variationSettings', 'stretch', 'variableAxis'].map(
    (key) => [key, UNSET],
  ),
);
const family = (provider) => ({
  kind: 'family',
  name: 'Fraunces',
  cssVariable: '--font-fraunces',
  provider,
  weights: ['300 700'],
  styles: undefined,
  subsets: undefined,
  fallbacks: undefined,
  faces: [],
  uses: [],
  roles: [],
  advanced: ADVANCED,
  code: undefined,
});
const STATE = { revision: 'f'.repeat(64), block: undefined, support: { kind: 'supported', version: '7.4.13' } };

test('advanced rows follow the provider', () => {
  assert.ok(model.advancedRows(family('google')).includes('variableAxis'));
  assert.ok(!model.advancedRows(family('fontsource')).includes('variableAxis'));
  const local = model.advancedRows(family('local'));
  assert.ok(!local.includes('subsets') && !local.includes('formats') && local.includes('fallbacks'));
  assert.deepEqual(model.advancedRows(family('other')), []);
  assert.deepEqual(model.advancedRows(family('google')).slice(0, 3), ['fallbacks', 'optimizedFallbacks', 'display']);
});

test('a row tip says what the setting does and which Astro reads it', () => {
  assert.equal(model.rowTip(translate, 'display', '7.4.13'), 'fonts.advanced.displayHelp fonts.advanced.supported {"version":"7.4.13"}');
  assert.equal(model.rowTip(translate, 'display', undefined), 'fonts.advanced.displayHelp');
});

test('an edit is a review of exactly that key of that font', () => {
  const context = { state: STATE };
  const edit = { key: 'variableAxis', value: [{ tag: 'opsz', min: 9, max: 144 }] };
  const action = model.advancedAction(translate, context, family('google'), edit);
  assert.equal(action.kind, 'review');
  assert.equal(action.deleteSwitch, false);
  assert.match(action.title, /fonts\.change\.advancedTitle/);
  assert.deepEqual(action.changeOf({ revision: 'a'.repeat(64) }, { deleteFiles: false }), {
    kind: 'advanced',
    revision: 'a'.repeat(64),
    cssVariable: '--font-fraunces',
    edit,
  });
  const reset = model.advancedAction(translate, context, family('google'), { key: 'display', value: undefined });
  assert.match(reset.title, /fonts\.change\.advancedResetTitle/);
});

test('drafts: valid passes, each invalid shape is refused', () => {
  assert.equal(
    model.axesDraftProblem([
      { tag: 'opsz', min: 9, max: 144 },
      { tag: 'SOFT', min: 0, max: 100 },
    ]),
    undefined,
  );
  assert.equal(model.axesDraftProblem([{ tag: 'opsz', min: 200, max: 144 }]), 'order');
  assert.equal(model.axesDraftProblem([{ tag: 'op', min: 0, max: 1 }]), 'invalid');
  assert.equal(model.axesDraftProblem([{ tag: 'opsz', min: Number.NaN, max: 1 }]), 'invalid');
  assert.equal(model.axesDraftProblem([{ tag: 'opsz', min: 0, max: 1e9 }]), 'invalid');
  assert.equal(
    model.axesDraftProblem([
      { tag: 'opsz', min: 0, max: 1 },
      { tag: 'opsz', min: 0, max: 1 },
    ]),
    'duplicate',
  );
  assert.equal(model.axesDraftProblem([]), 'empty');
  assert.equal(model.fallbacksDraftProblem(['Georgia', 'serif']), undefined);
  assert.equal(model.fallbacksDraftProblem([]), undefined);
  assert.equal(model.fallbacksDraftProblem(['Georgia', 'georgia']), 'duplicate');
  assert.equal(model.fallbacksDraftProblem(['"Georgia"']), 'invalid');
  assert.deepEqual(model.unicodeDraft('U+0000-00FF, U+0131'), { values: ['U+0000-00FF', 'U+0131'], problem: undefined });
  assert.equal(model.unicodeDraft('U+00FF-0000').problem, 'invalid');
  assert.equal(model.unicodeDraft('U+110000').problem, 'invalid');
  assert.equal(model.unicodeDraft('').problem, 'empty');
  assert.equal(model.unicodeDraft('U+0131 u+0131').problem, 'duplicate');
  assert.equal(
    model.tagSettingsProblem([
      { tag: 'liga', value: 1 },
      { tag: 'ss01', value: 0 },
    ]),
    undefined,
  );
  assert.equal(model.tagSettingsProblem([{ tag: 'li"a', value: 1 }]), 'invalid');
  assert.equal(
    model.tagSettingsProblem([
      { tag: 'liga', value: 1 },
      { tag: 'liga', value: 0 },
    ]),
    'duplicate',
  );
});

test('subset choices: the catalog, else the common list, plus what is written, names only', () => {
  assert.deepEqual(model.subsetChoices(['latin', 'greek'], ['vietnamese']), ['latin', 'greek', 'vietnamese']);
  assert.ok(model.subsetChoices(undefined, []).includes('latin-ext'));
  assert.ok(!model.subsetChoices(['Latin Ext'], []).includes('Latin Ext'));
});

test('usage groups by file, tags first, each file once with its kinds and first line', () => {
  const groups = model.usageGroups([
    { kind: 'css', file: 'src/styles/base.css', line: 82 },
    { kind: 'css', file: 'src/styles/base.css', line: 70 },
    { kind: 'css', file: 'src/styles/base.css', line: 70 },
    { kind: 'css', file: 'src/components/BaseHead.astro', line: 90 },
    { kind: 'tag', file: 'src/components/BaseHead.astro', line: 30 },
  ]);
  assert.deepEqual(
    groups.map((group) => [group.file, group.name, group.kinds, group.line, group.hint]),
    [
      ['src/components/BaseHead.astro', 'BaseHead.astro', ['tag', 'css'], 30, undefined],
      ['src/styles/base.css', 'base.css', ['css'], 70, undefined],
    ],
  );
  assert.deepEqual(model.usageGroups([]), []);
});

test('a row icon follows the folder Astro gives a template, else the file type', () => {
  const roles = model.usageGroups([
    { kind: 'css', file: 'src/pages/index.astro', line: 1 },
    { kind: 'css', file: 'src/pages/blog/post.md', line: 1 },
    { kind: 'css', file: 'src/layouts/Base.astro', line: 1 },
    { kind: 'css', file: 'src/components/Card.astro', line: 1 },
    { kind: 'css', file: 'src/styles/site.css', line: 1 },
    { kind: 'css', file: 'src/components/notes.md', line: 1 },
    { kind: 'css', file: 'src/pages/data.ts', line: 1 },
  ]);
  assert.deepEqual(Object.fromEntries(roles.map((group) => [group.file, group.role])), {
    'src/pages/index.astro': 'page',
    'src/pages/blog/post.md': 'page',
    'src/layouts/Base.astro': 'layout',
    'src/components/Card.astro': 'component',
    'src/styles/site.css': 'file',
    'src/components/notes.md': 'file',
    'src/pages/data.ts': 'file',
  });
});

test('a folder hint appears only when names collide, and is the shortest that tells them apart', () => {
  const groups = model.usageGroups([
    { kind: 'css', file: 'src/components/blog/Card.astro', line: 4 },
    { kind: 'css', file: 'src/components/shop/Card.astro', line: 9 },
    { kind: 'css', file: 'src/a/x/Hero.astro', line: 1 },
    { kind: 'css', file: 'src/b/x/hero.astro', line: 1 },
    { kind: 'css', file: 'src/styles/global.css', line: 2 },
  ]);
  const hints = Object.fromEntries(groups.map((group) => [group.file, group.hint]));
  assert.deepEqual(hints, {
    'src/components/blog/Card.astro': 'blog',
    'src/components/shop/Card.astro': 'shop',
    // The last folder is the same, so one more is read; names that differ only in case still collide.
    'src/a/x/Hero.astro': 'a/x',
    'src/b/x/hero.astro': 'b/x',
    'src/styles/global.css': undefined,
  });
  // A name at the project root collides with one in a folder: the root one has no folder to show.
  const root = model.usageGroups([
    { kind: 'css', file: 'global.css', line: 1 },
    { kind: 'css', file: 'src/global.css', line: 1 },
  ]);
  assert.deepEqual(
    root.map((group) => [group.file, group.hint]),
    [
      ['global.css', undefined],
      ['src/global.css', 'src'],
    ],
  );
});

test('usage grouping takes any number of uses and tells apart files however deep', () => {
  const many = Array.from({ length: 300 }, (_, index) => ({
    kind: Math.floor(index / 40) % 2 === 0 ? 'css' : 'tag',
    file: `src/styles/f${index % 40}.css`,
    line: index + 1,
  }));
  const groups = model.usageGroups(many);
  assert.equal(groups.length, 40);
  assert.ok(groups.every((group) => group.kinds.length === 2 && group.kinds[0] === 'tag'));
  const thousands = Array.from({ length: 5_000 }, (_, index) => ({ kind: 'css', file: `src/styles/s${index}.css`, line: 1 }));
  assert.equal(model.usageGroups(thousands).length, 5_000);
  const deep = (top) => `${top}/${'d/'.repeat(60)}site.css`;
  const hinted = model.usageGroups([deep('one'), deep('two')].map((file) => ({ kind: 'css', file, line: 1 })));
  assert.equal(new Set(hinted.map((group) => group.hint)).size, 2, 'the hints differ past sixty folders');
});

test('a "not set up" button says why it is off, and nothing when it may act', () => {
  const change = { kind: 'change' };
  assert.equal(model.setupBlockedText(translate, STATE, change, undefined), undefined);
  assert.equal(model.setupBlockedText(translate, STATE, change, 'format'), 'fonts.other.blockedFormat');
  assert.match(model.setupBlockedText(translate, STATE, { kind: 'look', missing: 'code' }, undefined), /fonts\.lookOnly\.code/);
  const blocked = { ...STATE, block: 'untested-astro', support: { kind: 'untested', version: '6.1.0' } };
  assert.match(model.setupBlockedText(translate, blocked, change, 'blocked'), /fonts\.block\.untestedHelp/);
});

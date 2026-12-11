// Goal: the redesigned Advanced section's pure rules hold on their own. Groups show only the keys a provider takes
// and never an empty group; a closed group's summary says the written values, Astro's defaults or "Set in code";
// the changed mark and the one reset follow what is written (code is never reset); a reset is one change with every
// written key. A disclosure exists only over four fields or more, or rare and risky ones. Axes get friendly names
// and spans that never refuse a written value, and suggestions for the registered axes only. Features are chosen as
// readers see them (checked when on, the ones fonts turn on by themselves checked while unwritten). Unicode presets add and take out their ranges and the character count counts
// overlaps once. Fallbacks reorder within bounds and the picker offers generic and system fonts not yet listed.
// Method: bundle the real modules with esbuild and call them over hand-made families, valid values and each shape
// that must be refused or left alone.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/fonts-advanced-models.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export * from './src/features/fonts/advanced/advancedGroups';",
      "export * from './src/features/fonts/advanced/axisModel';",
      "export * from './src/features/fonts/advanced/featureModel';",
      "export * from './src/features/fonts/advanced/unicodeModel';",
      "export * from './src/features/fonts/advanced/fallbackModel';",
      "export * from './src/features/fonts/advanced/fontChipModel';",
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

const translate = (key, values) => (values === undefined ? key : `${key} ${JSON.stringify(values)}`);
const UNSET = { kind: 'unset' };
const KEYS = [
  'fallbacks',
  'optimizedFallbacks',
  'display',
  'subsets',
  'formats',
  'unicodeRange',
  'featureSettings',
  'variationSettings',
  'stretch',
  'variableAxis',
];
const advanced = (written = {}) => ({ ...Object.fromEntries(KEYS.map((key) => [key, UNSET])), ...written });
const family = (provider, written = {}) => ({ kind: 'family', name: 'Fraunces', cssVariable: '--font-fraunces', provider, advanced: advanced(written) });
const group = (provider, id, written = {}) => model.groupsFor(family(provider, written)).find((each) => each.id === id);

test('groups show only the keys a provider takes, and never an empty group', () => {
  assert.deepEqual(
    model.groupsFor(family('google')).map((each) => [each.id, each.shown]),
    [
      ['fallbacks', ['fallbacks']],
      ['loading', ['display', 'optimizedFallbacks']],
      ['files', ['subsets', 'formats', 'unicodeRange']],
      ['axes', ['variableAxis']],
      ['features', ['featureSettings', 'variationSettings']],
      ['width', ['stretch']],
    ],
  );
  const local = model.groupsFor(family('local'));
  assert.equal(
    local.some((each) => each.id === 'axes'),
    false,
    'no axes group without variable axes',
  );
  assert.deepEqual(local.find((each) => each.id === 'files')?.shown, ['unicodeRange'], 'a local font is not asked for subsets or formats');
  assert.deepEqual(model.groupsFor(family('other')), [], 'a provider Stacki cannot name offers nothing');
});

test('a closed group says what is written, Astro’s default, or Set in code', () => {
  const written = {
    fallbacks: { kind: 'value', value: ['Georgia', 'serif'] },
    subsets: { kind: 'value', value: ['latin', 'latin-ext'] },
    unicodeRange: { kind: 'value', value: ['U+0000-00FF', 'U+0131'] },
    variableAxis: {
      kind: 'value',
      value: [
        { tag: 'opsz', min: 9, max: 144 },
        { tag: 'WONK', min: 1, max: 1 },
      ],
    },
    featureSettings: { kind: 'value', value: '"liga" 0, "smcp" 1' },
    stretch: { kind: 'code' },
  };
  const summary = (id) => model.groupSummary(translate, group('google', id, written), advanced(written));
  assert.equal(summary('fallbacks'), 'Georgia, serif');
  assert.equal(summary('loading'), 'fonts.advanced.defaultValue {"value":"swap"} · fonts.advanced.summary.optimized');
  assert.equal(summary('files'), 'latin, latin-ext · fonts.advanced.defaultValue {"value":"woff2"} · fonts.advanced.summary.ranges {"count":2}');
  assert.equal(summary('axes'), 'opsz 9–144, WONK 1');
  assert.equal(summary('features'), 'fonts.advanced.summary.features {"count":2}');
  assert.equal(summary('width'), 'fonts.advanced.setInCode');
  const empty = advanced({ fallbacks: { kind: 'value', value: [] } });
  assert.equal(model.groupSummary(translate, group('google', 'fallbacks'), empty), 'fonts.advanced.summary.none', 'no fallbacks says None');
  assert.equal(model.groupSummary(translate, group('google', 'features'), advanced()), 'fonts.advanced.summary.none', 'nothing written says None');
});

test('the changed mark and the reset follow what is written; code is never reset', () => {
  const written = { display: { kind: 'value', value: 'optional' }, optimizedFallbacks: { kind: 'value', value: false } };
  const loading = group('google', 'loading', written);
  assert.equal(model.groupStatus(loading, advanced(written)), 'changed');
  assert.equal(model.groupStatus(group('google', 'loading'), advanced()), 'default');
  const coded = { stretch: { kind: 'code' } };
  assert.equal(model.groupStatus(group('google', 'width', coded), advanced(coded)), 'code');
  assert.deepEqual(model.groupResetEdits(group('google', 'width', coded), advanced(coded)), [], 'code is the person’s, never reset');
  assert.deepEqual(model.groupResetEdits(loading, advanced(written)), [
    { key: 'display', value: undefined },
    { key: 'optimizedFallbacks', value: undefined },
  ]);
  const context = { state: { revision: 'r' } };
  const action = model.groupResetAction(translate, context, family('google', written), loading);
  assert.equal(action.kind, 'review');
  assert.match(action.title, /fonts\.change\.advancedGroupResetTitle/);
  assert.deepEqual(action.changeOf({ revision: 'a'.repeat(64) }, { deleteFiles: false }), {
    kind: 'advanced',
    revision: 'a'.repeat(64),
    cssVariable: '--font-fraunces',
    edit: { key: 'display', value: undefined },
    also: [{ key: 'optimizedFallbacks', value: undefined }],
  });
  const single = { display: { kind: 'value', value: 'optional' } };
  const one = model.groupResetAction(translate, context, family('google', single), group('google', 'loading', single));
  assert.equal('also' in one.changeOf({ revision: 'a'.repeat(64) }, { deleteFiles: false }), false, 'one setting is a plain one-key change');
  assert.equal(model.groupResetAction(translate, context, family('google'), group('google', 'loading')), undefined, 'nothing to reset');
});

test('axes: friendly names, spans that never clamp a written value, ends that never cross', () => {
  assert.equal(model.axisInfo('opsz')?.name, 'fonts.advanced.axisName.opsz');
  assert.equal(model.axisInfo('SOFT')?.name, 'fonts.advanced.axisName.softness');
  assert.equal(model.axisInfo('ZZZZ'), undefined);
  assert.deepEqual(model.axisSpan('opsz', [9, 144]), { min: 6, max: 144, step: 1 });
  assert.deepEqual(model.axisSpan('opsz', [2, 300]), { min: 2, max: 300, step: 1 }, 'widened to the written range');
  assert.deepEqual(model.axisSpan('ZZZZ', []), { min: 0, max: 1000, step: 1 }, 'an unknown axis gets a broad span');
  assert.equal(model.axisSpan('wght', [-1e9]).min, -100_000, 'never past the bound');
  assert.throws(() => model.axisSpan('wght', [1, 2, 3]), /Assertion failed/);
});

test('axes: suggestions are the registered axes not listed', () => {
  assert.deepEqual(
    model.axisSuggestions(['opsz', 'SOFT']).map((axis) => axis.tag),
    ['wght', 'wdth', 'slnt', 'ital'],
  );
  assert.deepEqual(model.suggestedRange(model.axisInfo('wght')), { tag: 'wght', min: 1, max: 1000 });
  assert.deepEqual(model.suggestedSetting(model.axisInfo('wght')), { tag: 'wght', value: 501 });
  assert.deepEqual(model.suggestedSetting(model.axisInfo('ital')), { tag: 'ital', value: 1 });
});

test('features are chosen as readers see them: on by default when fonts turn them on themselves, off written only then', () => {
  assert.equal(model.featureState([], 'smcp'), 'unset');
  assert.deepEqual(model.featuresOn([]), ['liga', 'kern', 'calt'], 'nothing written: the features fonts turn on themselves');
  assert.deepEqual(model.rowsWithFeatures([], ['liga', 'kern', 'calt', 'smcp']), [{ tag: 'smcp', value: 1 }], 'turning one on writes it on');
  assert.deepEqual(model.rowsWithFeatures([], ['kern', 'calt']), [{ tag: 'liga', value: 0 }], 'turning a default one off writes it off');
  assert.deepEqual(model.rowsWithFeatures([{ tag: 'liga', value: 0 }], ['liga', 'kern', 'calt']), [], 'turning it back on takes the row out');
  assert.deepEqual(model.rowsWithFeatures([{ tag: 'smcp', value: 1 }], ['liga', 'kern', 'calt']), [], 'turning one off takes it out');
  assert.equal(model.featureState([{ tag: 'smcp', value: 0 }], 'smcp'), 'off');
  const kept = [
    { tag: 'ss04', value: 1 },
    { tag: 'tnum', value: 1 },
  ];
  assert.deepEqual(model.rowsWithFeatures(kept, ['liga', 'kern', 'calt', 'tnum']), kept, 'an unchanged choice keeps every row, custom ones too');
  assert.deepEqual(model.customIndexes(kept), [0], 'only tags without a friendly name are custom rows');
  assert.throws(() => model.rowsWithFeatures([], ['ss04']), /Assertion failed: Only known features are chosen/);
  const many = Array.from({ length: 300 }, (_, index) => ({ tag: `x${String(index).padStart(3, '0')}`, value: 1 }));
  const added = model.rowsWithFeatures(many, ['liga', 'kern', 'calt', 'smcp']);
  assert.deepEqual(added.slice(0, 300), many, 'every custom row is kept');
  assert.deepEqual(added.slice(300), [{ tag: 'smcp', value: 1 }], 'a long list still takes another feature');
});

test('unicode presets add and take out their ranges; the count counts overlaps once', () => {
  const latin = model.UNICODE_PRESETS.find((each) => each.id === 'latin');
  const vietnamese = model.UNICODE_PRESETS.find((each) => each.id === 'vietnamese');
  const added = model.toggledPreset(['U+0131'], latin);
  assert.deepEqual(added, ['U+0131', 'U+0000-00FF']);
  assert.ok(model.presetOn(added, latin));
  assert.deepEqual(model.toggledPreset(added, latin), ['U+0131']);
  assert.ok(model.presetOn(['u+0000-00ff'], latin), 'case does not matter');
  assert.ok(!model.presetOn(['U+0102-0103'], vietnamese), 'a preset is on only with all its ranges');
  assert.equal(model.characterCount(['U+0000-00FF']), 256);
  assert.equal(model.characterCount(['U+0000-00FF', 'U+0080-017F']), 0x180, 'overlaps once');
  assert.equal(model.characterCount(['U+4??']), 256);
  assert.equal(model.characterCount(['U+0131', 'U+0131']), 1);
  assert.equal(model.characterCount(['nonsense', 'U+110000']), 0, 'invalid ranges count nothing');
  assert.deepEqual(model.rangeBounds('U+00FF-0000'), undefined, 'a backwards range is not a range');
  const letters = Array.from({ length: 1_000 }, (_, index) => `U+${(0x100 + index).toString(16)}`);
  assert.equal(model.characterCount(letters), 1_000, 'any number of ranges is counted');
});

test('fallbacks reorder within the list; the picker offers what is not listed yet', () => {
  assert.deepEqual(model.reordered(['Georgia', 'serif', 'Arial'], 0, 2), ['serif', 'Arial', 'Georgia']);
  assert.deepEqual(model.reordered(['Georgia', 'serif'], 1, 0), ['serif', 'Georgia']);
  const same = ['Georgia', 'serif'];
  assert.equal(model.reordered(same, 0, 5), same, 'a move outside the list changes nothing');
  assert.equal(model.reordered(same, -1, 0), same);
  const choices = model.fallbackChoices(['serif', 'georgia']);
  assert.ok(!choices.some((each) => each.name === 'serif' || each.name === 'Georgia'), 'listed names are not offered again');
  assert.equal(choices[0]?.kind, 'generic', 'generic families come first');
  assert.ok(choices.some((each) => each.kind === 'system' && each.name === 'Arial'));
  assert.equal(model.typedFallbackProblem(['Georgia'], 'georgia'), 'duplicate');
  assert.equal(model.typedFallbackProblem([], 'Bad"Name'), 'invalid');
  assert.equal(model.typedFallbackProblem([], 'Brand Sans'), undefined);
  const stack = Array.from({ length: 300 }, (_, index) => `Font ${String(index)}`);
  assert.equal(model.typedFallbackProblem(stack, 'Other'), undefined, 'any number of fallbacks is taken');
  assert.equal(model.fallbackStack(stack).split(', ').length, 300);
  assert.equal(model.fallbackStack(['Times New Roman', 'serif']), '"Times New Roman", serif');
});

test('chips: plain-words hints for common character sets, formats a provider serves', () => {
  assert.equal(model.subsetHint('latin'), 'fonts.advanced.subsetHint.latin');
  assert.equal(model.subsetHint('latin-ext'), 'fonts.advanced.subsetHint.latinExt');
  assert.equal(model.subsetHint('math'), undefined);
  assert.deepEqual(model.formatChoices('fontsource', ['woff2']), ['woff2', 'woff', 'ttf']);
  assert.deepEqual(model.formatChoices('fontsource', ['eot']), ['woff2', 'woff', 'ttf', 'eot'], 'a written format stays a choice');
  assert.deepEqual(model.formatChoices('google', []), ['woff2', 'woff', 'otf', 'ttf', 'eot']);
});

test('a disclosure hides four fields or more, or rare and risky ones; every Advanced group under four is shown in place', () => {
  assert.equal(model.DISCLOSURE_FIELDS_MIN, 4);
  assert.equal(model.needsDisclosure({ fieldCount: 3, rareAndRisky: false }), false);
  assert.equal(model.needsDisclosure({ fieldCount: 4, rareAndRisky: false }), true);
  assert.equal(model.needsDisclosure({ fieldCount: 1, rareAndRisky: true }), true, 'rare and risky fields may hide alone');
  assert.equal(model.needsDisclosure({ fieldCount: 0, rareAndRisky: true }), false, 'nothing to hide, nothing to disclose');
  assert.throws(() => model.needsDisclosure({ fieldCount: -1, rareAndRisky: false }), /Assertion failed: needsDisclosure: a count of fields/);
  for (const group of model.GROUPS) {
    assert.equal(
      model.needsDisclosure({ fieldCount: group.keys.length, rareAndRisky: false }),
      false,
      `${group.id} holds fewer than four fields, so it is shown in place`,
    );
  }
  const all = model.GROUPS.reduce((sum, group) => sum + group.keys.length, 0);
  assert.equal(model.needsDisclosure({ fieldCount: all, rareAndRisky: false }), true, 'Advanced as a whole hides enough to be one disclosure');
});

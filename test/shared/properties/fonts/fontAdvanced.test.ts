// Goal: a font's advanced settings cross the IPC boundary only in shapes Astro 7's font schema accepts, and the
// rules the reader, the screen and the request parser share say the same thing. Method: one known-good edit per
// key, then each known-bad shape (an axis range with min above max, a bad tag, duplicate fallbacks, an unknown
// subset form, a bad unicode range, settings that are not tag/value pairs, lists past their bound) asserted to
// throw; the view parser given each setting kind; the value helpers given typical and hostile text; a group reset's
// extra settings bounded and each key once.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ADVANCED_KEYS,
  advancedKeysFor,
  axisRangeProblem,
  entryCodeText,
  fallbacksProblem,
  isStretch,
  isUnicodeRange,
  parseAdvancedEdit,
  parseFontAdvancedView,
  parseTagSettings,
  tagSettingsText,
} from '#dist/shared/properties/fonts/fontAdvanced.js';
import { parseFontChangeRequest } from '#dist/shared/properties/fonts/fontChanges.js';

const GOOD: readonly unknown[] = [
  { key: 'fallbacks', value: ['Georgia', 'serif'] },
  { key: 'fallbacks', value: [] },
  { key: 'optimizedFallbacks', value: false },
  { key: 'display', value: 'optional' },
  { key: 'subsets', value: ['latin', 'latin-ext'] },
  { key: 'formats', value: ['woff2', 'woff'] },
  { key: 'unicodeRange', value: ['U+0000-00FF', 'U+0131', 'U+4??'] },
  { key: 'featureSettings', value: '"liga" 1, "ss01" on' },
  { key: 'variationSettings', value: '"SOFT" 50.5' },
  { key: 'stretch', value: '75% 125%' },
  {
    key: 'variableAxis',
    value: [
      { tag: 'opsz', min: 9, max: 144 },
      { tag: 'WONK', min: 1, max: 1 },
    ],
  },
  { key: 'display', value: undefined },
];

const BAD: readonly (readonly [string, unknown])[] = [
  ['unknown key', { key: 'preload', value: true }],
  ['axis min above max', { key: 'variableAxis', value: [{ tag: 'opsz', min: 144, max: 9 }] }],
  ['axis tag too short', { key: 'variableAxis', value: [{ tag: 'op', min: 1, max: 2 }] }],
  ['axis value not a number', { key: 'variableAxis', value: [{ tag: 'opsz', min: '9', max: 144 }] }],
  ['axis value too large', { key: 'variableAxis', value: [{ tag: 'opsz', min: 0, max: 1e9 }] }],
  ['axis ranges empty', { key: 'variableAxis', value: [] }],
  [
    'duplicate axis range',
    {
      key: 'variableAxis',
      value: [
        { tag: 'opsz', min: 9, max: 9 },
        { tag: 'opsz', min: 9, max: 9 },
      ],
    },
  ],
  ['duplicate fallbacks', { key: 'fallbacks', value: ['serif', 'serif'] }],
  ['fallback with a quote', { key: 'fallbacks', value: ['Bad"Name'] }],
  ['subset in capitals', { key: 'subsets', value: ['Latin'] }],
  ['subset with a space', { key: 'subsets', value: ['latin ext'] }],
  ['no subsets', { key: 'subsets', value: [] }],
  ['unknown format', { key: 'formats', value: ['svg'] }],
  ['unicode range reversed', { key: 'unicodeRange', value: ['U+00FF-0000'] }],
  ['unicode range past the code space', { key: 'unicodeRange', value: ['U+110000'] }],
  ['unicode range without U+', { key: 'unicodeRange', value: ['0000-00FF'] }],
  ['unknown display', { key: 'display', value: 'fast' }],
  ['settings without quotes', { key: 'featureSettings', value: 'liga 1' }],
  ['settings with a quote inside the tag', { key: 'featureSettings', value: `'ab"c' 1` }],
  ['stretch as a word', { key: 'stretch', value: 'wide' }],
  ['optimizedFallbacks as text', { key: 'optimizedFallbacks', value: 'true' }],
];

test('each advanced edit Astro accepts parses as it was sent', () => {
  for (const edit of GOOD) {
    assert.deepEqual(parseAdvancedEdit(edit), edit, JSON.stringify(edit));
  }
});

test('each bad advanced edit is refused at the boundary', () => {
  for (const [name, edit] of BAD) {
    assert.throws(() => parseAdvancedEdit(edit), Error, name);
  }
});

test('the view parser reads data, code and unset settings and refuses bad data', () => {
  const view = Object.fromEntries(ADVANCED_KEYS.map((key) => [key, { kind: 'unset' }]));
  const parsed = parseFontAdvancedView({
    ...view,
    fallbacks: { kind: 'value', value: ['Georgia', 'serif'] },
    variableAxis: { kind: 'value', value: [{ tag: 'SOFT', min: 0, max: 100 }] },
    display: { kind: 'code' },
  });
  assert.deepEqual(parsed.fallbacks, { kind: 'value', value: ['Georgia', 'serif'] });
  assert.deepEqual(parsed.display, { kind: 'code' });
  assert.deepEqual(parsed.subsets, { kind: 'unset' });
  assert.throws(() => parseFontAdvancedView({ ...view, display: { kind: 'value', value: 'fast' } }));
  assert.throws(() => parseFontAdvancedView({ ...view, display: { kind: 'maybe' } }));
  assert.throws(() => parseFontAdvancedView({ ...view, variableAxis: { kind: 'value', value: [{ tag: 'opsz', min: 2, max: 1 }] } }));
});

test('the value rules agree with the parsers', () => {
  assert.equal(fallbacksProblem(['Georgia', 'georgia']), 'duplicate');
  assert.equal(fallbacksProblem(['-apple-system', 'system-ui']), undefined);
  assert.equal(axisRangeProblem({ tag: 'wdth', min: 75, max: 100 }), undefined);
  assert.equal(axisRangeProblem({ tag: 'wdth', min: 100, max: 75 }), 'order');
  assert.equal(axisRangeProblem({ tag: '1abc', min: 0, max: 1 }), 'tag');
  assert.equal(axisRangeProblem({ tag: 'wdth', min: Number.NaN, max: 1 }), 'value');
  assert.equal(isUnicodeRange('U+10FFFF'), true);
  assert.equal(isUnicodeRange('U+?4'), false);
  assert.equal(isStretch('condensed'), true);
  assert.equal(isStretch('125% 75%'), false);
  assert.deepEqual(parseTagSettings('normal'), []);
  assert.deepEqual(parseTagSettings('"liga" off, "kern"'), [
    { tag: 'liga', value: 0 },
    { tag: 'kern', value: 1 },
  ]);
  assert.equal(tagSettingsText([{ tag: 'wght', value: 650 }]), '"wght" 650');
  assert.equal(parseTagSettings(tagSettingsText([{ tag: 'SOFT', value: 50 }]))?.[0]?.value, 50);
});

test('which keys each provider offers', () => {
  assert.ok(advancedKeysFor('google').includes('variableAxis'));
  assert.ok(!advancedKeysFor('fontsource').includes('variableAxis'));
  assert.ok(!advancedKeysFor('local').includes('subsets'));
  assert.deepEqual(advancedKeysFor('other'), []);
});

test('a list of any length parses whole', () => {
  const lists = [
    { key: 'fallbacks', value: Array.from({ length: 500 }, (_, index) => `Font ${index}`) },
    { key: 'subsets', value: Array.from({ length: 500 }, (_, index) => `set-${index}`) },
    { key: 'unicodeRange', value: Array.from({ length: 500 }, (_, index) => `U+${index.toString(16)}`) },
  ];
  for (const edit of lists) {
    assert.deepEqual(parseAdvancedEdit(edit), edit);
  }
  const settings = Array.from({ length: 500 }, (_, index) => ({ tag: `a${String(index).padStart(3, '0')}`, value: 1 }));
  assert.deepEqual(parseTagSettings(tagSettingsText(settings)), settings);
});

test('edited entry code is non-empty text of any length', () => {
  assert.equal(entryCodeText('{ name: "A" }'), '{ name: "A" }');
  assert.throws(() => entryCodeText('   '));
  assert.equal(entryCodeText('x'.repeat(200_000)).length, 200_000);
  assert.throws(() => entryCodeText(42));
});

test('an advanced change may reset more settings in the same step, each key once and bounded', () => {
  const base = { kind: 'advanced', revision: 'a'.repeat(64), cssVariable: '--font-fraunces', edit: { key: 'subsets', value: undefined } };
  const one = parseFontChangeRequest(base);
  assert.equal('also' in one, false, 'no extra settings when none are sent');
  const group = parseFontChangeRequest({ ...base, also: [{ key: 'formats' }, { key: 'unicodeRange' }] });
  assert.deepEqual(JSON.parse(JSON.stringify(group)), JSON.parse(JSON.stringify({ ...base, also: [{ key: 'formats' }, { key: 'unicodeRange' }] })));
  assert.throws(() => parseFontChangeRequest({ ...base, also: [{ key: 'subsets' }] }), 'the main key twice');
  assert.throws(() => parseFontChangeRequest({ ...base, also: [{ key: 'formats' }, { key: 'formats' }] }), 'a key twice');
  assert.throws(() => parseFontChangeRequest({ ...base, also: [{ key: 'weights' }] }), 'an unknown key');
  assert.throws(() => parseFontChangeRequest({ ...base, also: 'formats' }), 'not a list');
  const tooMany = ADVANCED_KEYS.map((key) => ({ key }));
  assert.throws(() => parseFontChangeRequest({ ...base, also: tooMany }), 'past the bound');
});

// Goal: a font entry's advanced settings are read key by key (data, code or not written) and each edit sets or
// removes exactly one key, leaving every other byte, comment and entry as it was; values written as code are
// never touched; edited entry code is written only when it reads back as the same plain font. Method: the
// owner's config shape (a Google font with fallbacks and `options.experimental.variableAxis`, a comment, a local
// font beside it) read, then each key set and removed through editFontEntry; every result read back and the
// text outside the edited span compared with the original; expressions, invalid data and hostile entry code
// asserted to be refused with nothing written.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readConfigTree } from '#dist/electron/project/astroConfig/configAst.js';
import { editFontEntry } from '#dist/electron/project/astroConfig/configFontEdit.js';
import { readConfigFonts } from '#dist/electron/project/astroConfig/configFonts.js';
import type { AdvancedEdit } from '#dist/shared/properties/fonts/fontAdvanced.js';

const OWNER = `import { defineConfig, fontProviders } from 'astro/config';

export default defineConfig({
  fonts: [
    // The display face: soft, wonky, optical sizes.
    {
      name: 'Fraunces',
      cssVariable: '--font-fraunces',
      provider: fontProviders.google(),
      weights: ["300 700"],
      styles: ["normal", "italic"],
      subsets: ["latin"],
      fallbacks: ["Georgia", "serif"],
      options: { experimental: { variableAxis: { opsz: [[9, 144]], SOFT: [[0, 100]], WONK: [[0, 1]] } } },
    },
    {
      name: 'Inter',
      cssVariable: '--font-inter',
      provider: fontProviders.local(),
      options: { variants: [{ weight: 400, style: 'normal', src: ['./src/assets/fonts/inter.woff2'] }] },
    },
  ],
});
`;

function entries(text: string) {
  const read = readConfigFonts(readConfigTree(text));
  assert.ok(read.kind === 'list');
  return read.entries;
}

function plain(text: string, index: number) {
  const entry = entries(text)[index];
  assert.ok(entry?.kind === 'plain', `entry ${index} is plain`);
  return entry;
}

function edited(text: string, edit: AdvancedEdit, cssVariable = '--font-fraunces'): string {
  const result = editFontEntry(text, cssVariable, { kind: 'advanced', edit });
  assert.equal(result.kind, 'written', JSON.stringify(edit));
  assert.ok(result.kind === 'written');
  return result.text;
}

/** The changed span of `after`, with everything around it the original's. */
function changedSpan(before: string, after: string): { readonly removed: string; readonly added: string } {
  let start = 0;
  while (start < before.length && before[start] === after[start]) {
    start += 1;
  }
  let end = 0;
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) {
    end += 1;
  }
  return { removed: before.slice(start, before.length - end), added: after.slice(start, after.length - end) };
}

test('the owner’s entry reads each advanced key as data, and the rest as not written', () => {
  const fraunces = plain(OWNER, 0);
  assert.deepEqual(fraunces.advanced.fallbacks, { kind: 'value', value: ['Georgia', 'serif'] });
  assert.deepEqual(fraunces.advanced.subsets, { kind: 'value', value: ['latin'] });
  assert.deepEqual(fraunces.advanced.variableAxis, {
    kind: 'value',
    value: [
      { tag: 'opsz', min: 9, max: 144 },
      { tag: 'SOFT', min: 0, max: 100 },
      { tag: 'WONK', min: 0, max: 1 },
    ],
  });
  for (const key of ['optimizedFallbacks', 'display', 'formats', 'unicodeRange', 'featureSettings', 'variationSettings', 'stretch'] as const) {
    assert.deepEqual(fraunces.advanced[key], { kind: 'unset' }, key);
  }
  assert.ok(fraunces.code?.startsWith("{\n  name: 'Fraunces',"), 'the code view shows the entry dedented');
  assert.ok(fraunces.code?.endsWith('\n}'));
  assert.deepEqual(plain(OWNER, 1).advanced.variableAxis, { kind: 'unset' });
});

test('an expression in one advanced key is code for that key only; elsewhere it still makes the entry code', () => {
  const computed = OWNER.replace('fallbacks: ["Georgia", "serif"]', 'fallbacks: FALLBACKS').replace(
    'options: { experimental: { variableAxis: { opsz: [[9, 144]], SOFT: [[0, 100]], WONK: [[0, 1]] } } },',
    'options: { experimental: { variableAxis: AXES } },',
  );
  const fraunces = plain(computed, 0);
  assert.deepEqual(fraunces.advanced.fallbacks, { kind: 'code' });
  assert.deepEqual(fraunces.advanced.variableAxis, { kind: 'code' });
  assert.equal(fraunces.fallbacks, undefined);
  assert.deepEqual(plain(OWNER.replace('weights: ["300 700"]', 'weights: [`300 700`]'), 0).weights, ['300 700']);
  assert.equal(entries(OWNER.replace('weights: ["300 700"]', 'weights: WEIGHTS'))[0]?.kind, 'code');
  // A local font's files are its options: written as code, the whole entry is code.
  assert.equal(
    entries(OWNER.replace("options: { variants: [{ weight: 400, style: 'normal', src: ['./src/assets/fonts/inter.woff2'] }] },", 'options: LOCAL,'))[1]?.kind,
    'code',
  );
  // Data Astro would refuse is code too: shown, never rewritten.
  assert.deepEqual(plain(OWNER.replace('subsets: ["latin"]', 'subsets: ["Latin Ext"]'), 0).advanced.subsets, { kind: 'code' });
  assert.deepEqual(plain(OWNER.replace('fallbacks: ["Georgia", "serif"]', 'fallbacks: ["serif", "serif"]'), 0).advanced.fallbacks, { kind: 'code' });
  assert.deepEqual(plain(OWNER.replace('WONK: [[0, 1]]', "WONK: ['0']"), 0).advanced.variableAxis, { kind: 'code' });
  assert.deepEqual(plain(OWNER.replace('WONK: [[0, 1]]', 'WONK: [[1, 0]]'), 0).advanced.variableAxis, { kind: 'code' });
});

test('setting each key reads back as set and changes nothing outside the entry', () => {
  const cases: readonly AdvancedEdit[] = [
    { key: 'fallbacks', value: ['Iowan Old Style', 'Georgia', 'serif'] },
    { key: 'optimizedFallbacks', value: false },
    { key: 'display', value: 'optional' },
    { key: 'subsets', value: ['latin', 'latin-ext'] },
    { key: 'formats', value: ['woff2', 'woff'] },
    { key: 'unicodeRange', value: ['U+0000-00FF', 'U+0131'] },
    { key: 'featureSettings', value: '"liga" 1, "ss01" 1' },
    { key: 'variationSettings', value: '"SOFT" 50' },
    { key: 'stretch', value: 'semi-condensed' },
    {
      key: 'variableAxis',
      value: [
        { tag: 'opsz', min: 9, max: 72 },
        { tag: 'SOFT', min: 0, max: 100 },
        { tag: 'wght', min: 400, max: 400 },
      ],
    },
  ];
  for (const edit of cases) {
    const after = edited(OWNER, edit);
    const read = plain(after, 0);
    assert.deepEqual(read.advanced[edit.key], { kind: 'value', value: edit.value }, edit.key);
    assert.deepEqual(entries(after)[1], entries(OWNER)[1], 'the other entry reads as before');
    assert.ok(after.includes('// The display face: soft, wonky, optical sizes.'), 'the comment stays');
    const span = changedSpan(OWNER, after);
    assert.ok(span.removed.length < 120, `${edit.key} removed only its own value: ${span.removed}`);
  }
  assert.ok(edited(OWNER, { key: 'display', value: 'optional' }).includes("      display: 'optional',\n    },"), 'a new key goes last, on its own line');
  assert.ok(
    edited(OWNER, cases[9] ?? { key: 'display', value: 'swap' }).includes('variableAxis: { opsz: [[9, 72]], SOFT: [[0, 100]], wght: [400] }'),
    'axes keep the config form',
  );
});

test('removing each key takes out its property and comma and nothing else', () => {
  const removedFallbacks = edited(OWNER, { key: 'fallbacks', value: undefined });
  assert.equal(changedSpan(OWNER, removedFallbacks).removed.trim(), 'fallbacks: ["Georgia", "serif"],');
  assert.deepEqual(plain(removedFallbacks, 0).advanced.fallbacks, { kind: 'unset' });
  const removedAxes = edited(OWNER, { key: 'variableAxis', value: undefined });
  assert.ok(!removedAxes.includes('options:') || removedAxes.indexOf('options:') > removedAxes.indexOf("name: 'Inter'"), 'the emptied options go with it');
  assert.deepEqual(plain(removedAxes, 0).advanced.variableAxis, { kind: 'unset' });
  assert.deepEqual(entries(removedAxes)[1], entries(OWNER)[1]);
  // With other experimental options beside it, only variableAxis goes.
  const glyphs = OWNER.replace('experimental: { variableAxis:', "experimental: { glyphs: ['A'], variableAxis:");
  const kept = edited(glyphs, { key: 'variableAxis', value: undefined });
  assert.ok(kept.includes("options: { experimental: { glyphs: ['A'] } },"), kept);
  // Removing a key that is not written is refused: there is nothing to change.
  assert.equal(editFontEntry(OWNER, '--font-fraunces', { kind: 'advanced', edit: { key: 'display', value: undefined } }).kind, 'refused');
});

test('variableAxis is added through the objects it needs, keeping a local font’s options', () => {
  const bare = OWNER.replace('      options: { experimental: { variableAxis: { opsz: [[9, 144]], SOFT: [[0, 100]], WONK: [[0, 1]] } } },\n', '');
  const added = edited(bare, { key: 'variableAxis', value: [{ tag: 'opsz', min: 9, max: 144 }] });
  assert.ok(added.includes('options: { experimental: { variableAxis: { opsz: [[9, 144]] } } },'), added);
  const withOptions = bare.replace('fallbacks: ["Georgia", "serif"],', 'fallbacks: ["Georgia", "serif"],\n      options: {},');
  assert.ok(
    edited(withOptions, { key: 'variableAxis', value: [{ tag: 'SOFT', min: 0, max: 50 }] }).includes(
      'options: { experimental: { variableAxis: { SOFT: [[0, 50]] } } },',
    ),
  );
});

test('a setting written as code, and keys the provider does not take, are refused with nothing written', () => {
  const computed = OWNER.replace('fallbacks: ["Georgia", "serif"]', 'fallbacks: FALLBACKS');
  assert.equal(editFontEntry(computed, '--font-fraunces', { kind: 'advanced', edit: { key: 'fallbacks', value: ['serif'] } }).kind, 'refused');
  const axes = OWNER.replace('options: { experimental: { variableAxis: { opsz', 'options: { ...shared, experimental: { variableAxis: { opsz');
  assert.equal(editFontEntry(axes, '--font-fraunces', { kind: 'advanced', edit: { key: 'variableAxis', value: undefined } }).kind, 'refused');
  // Other settings of an entry with a computed one stay editable.
  assert.deepEqual(plain(edited(computed, { key: 'display', value: 'swap' }), 0).advanced.fallbacks, { kind: 'code' });
});

test('edited entry code is written when it is the same plain font, else refused', () => {
  const fraunces = plain(OWNER, 0);
  assert.ok(fraunces.code !== undefined);
  const code = fraunces.code.replace('subsets: ["latin"],', 'subsets: ["latin", "latin-ext"],\n  display: "optional",');
  const result = editFontEntry(OWNER, '--font-fraunces', { kind: 'entry-code', code });
  assert.ok(result.kind === 'written');
  assert.ok(result.text.includes('      subsets: ["latin", "latin-ext"],\n      display: "optional",'), 'the code is indented at the entry');
  assert.deepEqual(plain(result.text, 0).advanced.display, { kind: 'value', value: 'optional' });
  assert.deepEqual(entries(result.text)[1], entries(OWNER)[1]);
  const refusedCodes = [
    fraunces.code.replace("cssVariable: '--font-fraunces'", "cssVariable: '--font-other'"),
    fraunces.code.replace('weights: ["300 700"]', 'weights: WEIGHTS'),
    `${fraunces.code}, { name: 'X', cssVariable: '--font-x', provider: fontProviders.google() }`,
    `${fraunces.code} /*`,
    `${fraunces.code}]}); import fs from 'node:fs'; ([{`,
    'not an object',
    // One brace doubled at the start: the entry no longer parses as one object.
    fraunces.code.replace(/^\{/, '{{'),
  ];
  for (const bad of refusedCodes) {
    assert.equal(editFontEntry(OWNER, '--font-fraunces', { kind: 'entry-code', code: bad }).kind, 'refused', bad);
  }
});

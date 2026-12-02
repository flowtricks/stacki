// Goal: font files nothing sets up are shown as the families a designer recognises, one row each with one
// "Set up", and a row that cannot be set up says why. Method: loose-file rows as the host describes them, grouped
// by guessFromName/groupLooseFiles: a family across naming styles, a single file, two families side by side, an
// unsupported format, a family larger than one setup batch, and the blocker for each reason a setup is refused.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FONT_LIMITS } from '#dist/shared/properties/fonts/fontLimits.js';
import { groupLooseFiles, guessFromName, LOOSE_LIMITS, setupBlocker } from '#dist/shared/properties/fonts/looseFiles.js';
import type { OtherSetup } from '#dist/shared/properties/fonts/fontsContract.js';

function loose(file: string, bytes: number | undefined = 40_000): OtherSetup {
  return { kind: 'loose-file', family: undefined, file, movable: false, code: undefined, bytes };
}

test('names say the family, weight and style in the usual spellings', () => {
  const cases: readonly (readonly [string, string, number | undefined, string])[] = [
    ['src/assets/fonts/inter-regular.woff2', 'Inter', 400, 'normal'],
    ['src/assets/fonts/Inter-Bold.woff2', 'Inter', 700, 'normal'],
    ['src/assets/fonts/Inter-BoldItalic.ttf', 'Inter', 700, 'italic'],
    ['src/assets/fonts/inter_700italic.woff', 'Inter', 700, 'italic'],
    ['public/fonts/Inter-Italic.ttf', 'Inter', 400, 'italic'],
    ['public/fonts/clash-display-extra-light.woff2', 'Clash Display', 200, 'normal'],
    ['public/fonts/ClashDisplay-Semibold.otf', 'Clash Display', 600, 'normal'],
    ['public/fonts/Fraunces-Variable.woff2', 'Fraunces', undefined, 'normal'],
    ['public/fonts/brand.woff2', 'Brand', undefined, 'normal'],
  ];
  for (const [file, family, weight, style] of cases) {
    const guess = guessFromName(file);
    assert.equal(guess.family, family, file);
    assert.equal(guess.weight, weight, file);
    assert.equal(guess.style, style, file);
  }
});

test('one family in several files is one row, in the order found', () => {
  const groups = groupLooseFiles([
    loose('src/assets/fonts/inter-regular.woff2'),
    loose('src/assets/fonts/inter-bold.woff2'),
    loose('src/assets/fonts/Inter-Italic.ttf'),
    loose('src/assets/fonts/inter_700italic.woff'),
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.family, 'Inter');
  assert.deepEqual(
    groups[0]?.files.map((each) => `${each.weight}/${each.style}`),
    ['400/normal', '700/normal', '400/italic', '700/italic'],
  );
});

test('a single file is its own row; two families stay apart; other kinds are left out', () => {
  const groups = groupLooseFiles([
    loose('public/fonts/brand.woff2'),
    loose('public/fonts/Lora-Regular.ttf'),
    { kind: 'google-link', family: 'Roboto', file: 'src/layouts/Base.astro', movable: true, code: '<link …>', bytes: undefined },
    loose('public/fonts/Lora-Bold.ttf'),
  ]);
  assert.deepEqual(
    groups.map((group) => `${group.family}:${group.files.length}`),
    ['Brand:1', 'Lora:2'],
  );
});

test('a family larger than one setup batch is split into rows that each fit', () => {
  const many = Array.from({ length: LOOSE_LIMITS.filesPerGroupMax + 3 }, (_, index) => loose(`public/fonts/inter-regular-copy${index}.woff2`));
  const groups = groupLooseFiles(many);
  assert.equal(groups.length, 2);
  assert.equal(groups[0]?.files.length, LOOSE_LIMITS.filesPerGroupMax);
  assert.equal(groups[1]?.files.length, 3);
  assert.ok(groups.every((group) => setupBlocker(group, { block: undefined }) === undefined));
});

test('rows past the bound are not drawn', () => {
  const many = Array.from({ length: LOOSE_LIMITS.groupsMax + 5 }, (_, index) =>
    loose(`public/fonts/family${String.fromCharCode(97 + (index % 26))}${index}.woff2`),
  );
  assert.equal(groupLooseFiles(many).length, LOOSE_LIMITS.groupsMax);
});

test('a row that cannot be set up says why', () => {
  const [ok] = groupLooseFiles([loose('public/fonts/inter-regular.woff2')]);
  assert.ok(ok !== undefined);
  assert.equal(setupBlocker(ok, { block: undefined }), undefined);
  assert.equal(setupBlocker(ok, { block: 'untested-astro' }), 'blocked');
  const [eot] = groupLooseFiles([loose('public/fonts/inter-regular.eot')]);
  assert.ok(eot !== undefined);
  assert.equal(setupBlocker(eot, { block: undefined }), 'format');
  const [collection] = groupLooseFiles([loose('public/fonts/inter.ttc')]);
  assert.ok(collection !== undefined);
  assert.equal(setupBlocker(collection, { block: undefined }), 'format');
  const [large] = groupLooseFiles([loose('public/fonts/inter-regular.woff2', FONT_LIMITS.fileBytesMax + 1)]);
  assert.ok(large !== undefined);
  assert.equal(setupBlocker(large, { block: undefined }), 'too-large');
  // Several files each under the limit but over one batch together.
  const heavy = groupLooseFiles(Array.from({ length: 6 }, (_, index) => loose(`public/fonts/inter-${(index + 1) * 100}.woff2`, FONT_LIMITS.fileBytesMax - 1)));
  assert.equal(heavy.length, 1);
  const [first] = heavy;
  assert.ok(first !== undefined);
  assert.equal(setupBlocker(first, { block: undefined }), 'too-many');
});

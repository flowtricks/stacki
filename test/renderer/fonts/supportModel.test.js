// Goal: the card's Advanced fields offer only what the font supports, and never hide what the config writes: a
// static font hides its axes, variations and width (unless written, then they stay, flagged); a font with a width
// axis keeps width; character sets come from the font's own list, else the card's catalog, else stay whole as
// unknown; Unicode presets come from the characters the font maps, else from its character sets; written values the
// font lacks are listed for removal; while checking or unknown nothing is hidden. Method: the pure model
// (src/features/fonts/advanced/supportModel.ts) bundled as the app bundles it, fed capabilities shaped as the host
// sends them.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadRenderer = require('../../helpers/rendererModule.js');

const model = loadRenderer('src/features/fonts/advanced/supportModel.ts');

const unset = { kind: 'unset' };
const advanced = (written = {}) => ({
  fallbacks: unset,
  optimizedFallbacks: unset,
  display: unset,
  subsets: unset,
  formats: unset,
  unicodeRange: unset,
  featureSettings: unset,
  variationSettings: unset,
  stretch: unset,
  variableAxis: unset,
  ...written,
});
const unknown = { kind: 'unknown' };
const capabilities = (parts = {}) => ({ subsets: unknown, axes: unknown, features: unknown, characters: unknown, ...parts });

test('a static font hides its axes, variations and width; written ones stay', () => {
  const support = model.fieldSupportOf(capabilities({ axes: { kind: 'known', value: [] } }), undefined);
  assert.deepEqual(model.hiddenFields(support, advanced()), ['variableAxis', 'variationSettings', 'stretch']);
  const written = advanced({ stretch: { kind: 'value', value: 'condensed' }, variableAxis: { kind: 'value', value: [{ tag: 'wght', min: 300, max: 700 }] } });
  assert.deepEqual(model.hiddenFields(support, written), ['variationSettings'], 'nothing the config writes is hidden');
});

test('a variable font keeps its fields, width only with a width axis, and offers its own axes with real defaults', () => {
  const axes = [
    { tag: 'wght', min: 100, max: 900, default: 400 },
    { tag: 'wdth', min: 75, max: 125, default: 100 },
    { tag: 'opsz', min: 8, max: 144, default: 14 },
  ];
  const support = model.fieldSupportOf(capabilities({ axes: { kind: 'known', value: axes } }), undefined);
  assert.deepEqual(model.hiddenFields(support, advanced()), []);
  assert.deepEqual(model.axisOf(support, 'opsz'), { tag: 'opsz', min: 8, max: 144, default: 14 });
  assert.equal(model.axisOf(support, 'slnt'), undefined);
  const noWidth = model.fieldSupportOf(capabilities({ axes: { kind: 'known', value: [axes[0]] } }), undefined);
  assert.deepEqual(model.hiddenFields(noWidth, advanced()), ['stretch']);
});

test('character sets and presets come from the font, then the catalog; written ones it lacks are listed', () => {
  const limited = model.fieldSupportOf(capabilities({ subsets: { kind: 'known', value: ['latin', 'latin-ext'] } }), ['latin', 'cyrillic']);
  assert.deepEqual(limited.subsets, { kind: 'known', values: ['latin', 'latin-ext'] }, 'the font’s own list wins over the card’s');
  assert.deepEqual(limited.presets, { kind: 'known', values: ['latin', 'numbers', 'latin-ext'] });
  assert.deepEqual(model.unsupportedOf(limited.subsets, ['latin', 'cyrillic']), ['cyrillic']);
  assert.deepEqual(model.offeredChoices(limited.subsets, ['latin', 'cyrillic', 'greek'], ['cyrillic']), ['latin', 'latin-ext', 'cyrillic']);
  const fromCatalog = model.fieldSupportOf(capabilities(), ['latin', 'greek']);
  assert.deepEqual(fromCatalog.subsets, { kind: 'known', values: ['latin', 'greek'] });
  // Mapped characters decide the presets for an uploaded font: Latin and Cyrillic, not Greek.
  const mapped = model.fieldSupportOf(
    capabilities({
      characters: {
        kind: 'known',
        value: [
          { first: 0x20, last: 0x24f },
          { first: 0x400, last: 0x4ff },
        ],
      },
    }),
    undefined,
  );
  assert.deepEqual(mapped.presets, { kind: 'known', values: ['latin', 'latin-ext', 'numbers', 'cyrillic'] });
});

test('while checking or unknown, nothing is hidden or flagged', () => {
  for (const support of [model.CHECKING, model.fieldSupportOf(capabilities(), undefined)]) {
    assert.deepEqual(model.hiddenFields(support, advanced()), []);
    assert.deepEqual(model.unsupportedOf(support.features, ['smcp']), []);
    assert.deepEqual(model.offeredChoices(support.subsets, ['latin'], ['cyrillic']), ['latin', 'cyrillic']);
  }
  assert.equal(model.fieldSupportOf(capabilities(), undefined).features.kind, 'unknown');
  assert.equal(model.CHECKING.features.kind, 'checking');
});

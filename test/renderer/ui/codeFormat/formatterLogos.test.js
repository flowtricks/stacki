// Goal: every formatter the registry offers draws a vendored brand mark (the app's one brand-logo set), so the wizard's
// Formatter field and Settings never show an empty tile; "No formatter" uses Central's block icon. The shortcut a
// field binds is Shift+Option+F read from the physical key, as the Files editor reads it.
// Method: the real registry, brand table and field module bundled with esbuild as the app bundles them, then each
// entry's logo checked against the table and the chord checked with and without each modifier.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { ROOT } = require('../../../helpers/sources.js');

const bundle = (() => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-formatter-logos-'));
  const output = path.join(directory, 'module.cjs');
  try {
    buildSync({
      stdin: {
        contents: `
          export { FORMATTERS, FORMATTER_IDS, CREATE_FORMATTERS } from './shared/properties/formatting/formatterRegistry';
          export { isBrandSlug } from './src/ui/brandLogos/brandLogoTable';
          export { isFormatChord } from './src/ui/codeFormat/fieldFormat';
        `,
        resolveDir: ROOT,
        loader: 'ts',
      },
      outfile: output,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      logLevel: 'silent',
      define: { 'window.avb': 'undefined' },
    });
    return require(output);
  } finally {
    delete require.cache[output];
    fs.rmSync(directory, { recursive: true, force: true });
  }
})();

test('every formatter draws a vendored brand mark', () => {
  for (const id of bundle.FORMATTER_IDS) {
    assert.ok(bundle.isBrandSlug(bundle.FORMATTERS[id].logo), `${id} has a mark`);
  }
  assert.ok(bundle.CREATE_FORMATTERS.includes('none'));
});

test('the field chord is Shift+Option+F on the physical key', () => {
  const press = (overrides) => ({ code: 'KeyF', shiftKey: true, altKey: true, ctrlKey: false, metaKey: false, ...overrides });
  assert.equal(bundle.isFormatChord({ ...press({}), key: 'Ï' }), true);
  assert.equal(bundle.isFormatChord(press({ shiftKey: false })), false);
  assert.equal(bundle.isFormatChord(press({ altKey: false })), false);
  assert.equal(bundle.isFormatChord(press({ metaKey: true })), false);
  assert.equal(bundle.isFormatChord(press({ ctrlKey: true })), false);
  assert.equal(bundle.isFormatChord(press({ code: 'KeyG' })), false);
});

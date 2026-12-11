// Goal: the Weights and Styles fields of an opened font card list only the weights a font comes in, say which the site
// loads, keeps the last weight, treats a variable range as read-only, and hides italic when the provider has
// none; an uploaded font's fields come from its files and a new choice leaves out the right ones. Method: bundle the pure model (src/features/fonts/weightsModel.ts) with esbuild and call it over
// hand-made entries and catalog rows, valid ones and each shape that must be refused or left alone.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/weights-model.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  entryPoints: [repoPath('src/features/fonts/weightsModel.ts')],
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
  external: ['react', 'react-dom'],
});
const model = require(output);

const CATALOG = { weights: [300, 400, 500, 700, 900], styles: ['normal', 'italic'] };
const strip = (written, extra = {}) => model.weightsStrip({ written, italic: false, catalog: CATALOG, canChange: true, ...extra });

test('a known catalog shows only the weights the font comes in, loaded ones marked', () => {
  const shown = strip(['400', '700']);
  assert.deepEqual(shown.offered, [300, 400, 500, 700, 900]);
  assert.deepEqual(shown.unknown, []);
  assert.deepEqual(shown.loaded, [400, 700]);
  assert.equal(shown.editable, true);
  assert.equal(model.isLoaded(shown, 700), true);
  assert.equal(model.isLoaded(shown, 300), false);
  assert.deepEqual(model.loadedSpan(shown), { low: 400, high: 700 });
});

test('an unknown catalog shows the loaded weights and keeps the other named weights behind one control', () => {
  const shown = strip(['400'], { catalog: undefined });
  assert.deepEqual(shown.offered, [400]);
  assert.deepEqual(shown.unknown, [100, 200, 300, 500, 600, 700, 800, 900]);
  assert.equal(shown.italic, 'off');
});

test('a loaded weight the catalog no longer lists still shows, so it can be taken out', () => {
  assert.deepEqual(strip(['400', '600']).offered, [300, 400, 500, 600, 700, 900]);
});

test('a press adds a weight in order and takes one out; the last weight cannot be taken out', () => {
  const shown = strip(['400', '700']);
  assert.deepEqual(model.toggledWeights(shown, 300), [300, 400, 700]);
  assert.deepEqual(model.toggledWeights(shown, 700), [400]);
  const single = strip(['400']);
  assert.equal(model.isLastWeight(single, 400), true);
  assert.equal(model.isLastWeight(single, 700), false);
  assert.throws(() => model.toggledWeights(single, 400), /Assertion failed: toggledWeights: the last weight stays/);
});

test('a variable range is shown as loaded and read-only', () => {
  const shown = strip(['300 700']);
  assert.deepEqual(shown.ranges, [{ low: 300, high: 700 }]);
  assert.equal(shown.editable, false);
  assert.equal(model.isLoaded(shown, 500), true);
  assert.equal(model.isLoaded(shown, 900), false);
  assert.equal(model.isLastWeight(shown, 300), false);
  assert.deepEqual(model.loadedSpan(shown), { low: 300, high: 700 });
  assert.throws(() => model.toggledWeights(shown, 900), /Assertion failed: toggledWeights: only an editable strip writes/);
});

test('without permission to change, the strip is read-only', () => {
  const shown = strip(['400'], { canChange: false });
  assert.equal(shown.editable, false);
  assert.throws(() => model.toggledWeights(shown, 700), /only an editable strip writes/);
});

test('italic follows the font: on, offered, or not available at all', () => {
  assert.equal(strip(['400'], { italic: true }).italic, 'on');
  assert.equal(strip(['400']).italic, 'off');
  assert.equal(strip(['400'], { catalog: { weights: [400], styles: ['normal'] } }).italic, 'unavailable');
  // Loaded italic stays visible even when the catalog says otherwise, so it can be turned off.
  assert.equal(strip(['400'], { italic: true, catalog: { weights: [400], styles: ['normal'] } }).italic, 'on');
});

test('the negative space: nothing written, unreadable weights and out-of-range values', () => {
  const empty = strip([]);
  assert.deepEqual(empty.loaded, []);
  assert.equal(empty.editable, false);
  assert.equal(model.loadedSpan(empty), undefined);
  const odd = strip(['bold', '0', '1200', '700 300', '400 500 600', '']);
  assert.deepEqual(odd.loaded, []);
  assert.deepEqual(odd.ranges, []);
  assert.deepEqual(strip([], { catalog: { weights: [0, 400, 5000, 1.5], styles: ['normal'] } }).offered, [400]);
  const every = Array.from({ length: 500 }, (_, index) => String(index + 1));
  assert.equal(strip(every).loaded.length, 500, 'every written weight is shown');
  assert.throws(() => model.toggledWeights(strip(['400', '700']), 0), /a weight is between 1 and 1000/);
});

test('an uploaded font is its files: its weights and styles, and the files a new choice leaves out', () => {
  const faces = [
    { file: 'a/Clash-Bold.woff2', weight: '700', style: 'normal' },
    { file: 'a/Clash-Regular.woff2', weight: '400', style: 'normal' },
    { file: 'a/Clash-Italic.woff2', weight: '400', style: 'italic' },
  ];
  assert.deepEqual(model.faceWeights(faces), ['400', '700'], 'each weight once, lightest first');
  assert.deepEqual(model.faceStyles(faces), ['normal', 'italic']);
  assert.deepEqual(model.droppedFiles(faces, ['400'], ['normal', 'italic']), ['a/Clash-Bold.woff2'], 'taking Bold out takes its file out');
  assert.deepEqual(model.droppedFiles(faces, ['400', '700'], ['normal']), ['a/Clash-Italic.woff2'], 'taking Italic out takes its file out');
  assert.deepEqual(model.droppedFiles(faces, ['400', '700'], ['normal', 'italic']), [], 'an unchanged choice leaves every file');
  assert.throws(() => model.droppedFiles(faces, [], ['normal']), /Assertion failed: droppedFiles: a font keeps at least one file/);
  assert.equal(model.isLastChoice(['400'], '400'), true, 'the last weight stays');
  assert.equal(model.isLastChoice(['400', '700'], '400'), false);
  assert.throws(() => model.isLastChoice([], '400'), /Assertion failed: isLastChoice: a field always holds a choice/);
});

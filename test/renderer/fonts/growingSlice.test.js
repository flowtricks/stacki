// Goal: "Used in N places" grows as it is scrolled instead of behind a "Show more" button, by the pure rule in
// src/features/fonts/card/growingSlice.ts: the first slice is one batch, each time the sentinel comes into reach one
// more batch is appended, it stops at the list's end and never passes the cap, and a new list starts over.
// Method: bundle the module with esbuild and step the rule by hand, as the hook's observer would, over lists
// shorter than a batch, longer than the cap, and counts that must be refused.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/growing-slice.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: ["export * from './src/features/fonts/card/growingSlice';", "export { USAGE_SLICE } from './src/features/fonts/card/usageGroups';"].join('\n'),
    resolveDir: repoPath('package.json').replace(/package\.json$/, ''),
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
  external: ['react', 'react-dom'],
});
const slice = require(output);
const BOUNDS = { batch: 12, rowsMax: 40 };

test('the slice starts at one batch and grows one batch each time the sentinel is reached', () => {
  let shown = slice.firstSliceCount(100, BOUNDS);
  assert.equal(shown, 12);
  shown = slice.nextSliceCount(shown, 100, BOUNDS);
  assert.equal(shown, 24);
  shown = slice.nextSliceCount(shown, 100, BOUNDS);
  assert.equal(shown, 36);
  shown = slice.nextSliceCount(shown, 100, BOUNDS);
  assert.equal(shown, 40, 'the cap holds however long the list is');
  assert.equal(slice.nextSliceCount(shown, 100, BOUNDS), 40, 'at the cap it stops');
});

test('it stops at the end of a short list, and a new list starts over from its first batch', () => {
  assert.equal(slice.firstSliceCount(5, BOUNDS), 5);
  assert.equal(slice.nextSliceCount(5, 5, BOUNDS), 5, 'nothing past the end');
  assert.equal(slice.firstSliceCount(0, BOUNDS), 0);
  assert.equal(slice.firstSliceCount(30, BOUNDS), 12, 'another font: one batch again');
});

test('impossible counts crash loudly', () => {
  assert.throws(() => slice.nextSliceCount(-1, 10, BOUNDS), /Assertion failed: nextSliceCount: a count of rows/);
  assert.throws(() => slice.nextSliceCount(11, 10, BOUNDS), /Assertion failed: nextSliceCount: never more rows than the list or the cap/);
  assert.throws(() => slice.firstSliceCount(10, { batch: 0, rowsMax: 10 }), /Assertion failed: firstSliceCount: a batch draws at least one row/);
  assert.throws(() => slice.firstSliceCount(10, { batch: 8, rowsMax: 4 }), /Assertion failed: firstSliceCount: the cap holds at least one batch/);
});

test('the usage list grows by a stated batch and reaches every use the host can describe (no display cap)', () => {
  assert.equal(slice.USAGE_SLICE.batch, 12);
  assert.equal(slice.USAGE_SLICE.rowsMax, 2000, 'the reply parser’s own bound on uses, not a smaller display cap');
});

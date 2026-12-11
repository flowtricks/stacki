// Goal: a long list grows as it is scrolled, by the pure rule in src/ui/growingSlice.ts: the first slice is one batch,
// each time the sentinel comes into reach one more batch is appended, and it stops only at the list's end, however
// long the list is (AGENTS.md rule 11: there is no most).
// Method: bundle the module with esbuild and step the rule by hand, as the hook's observer would, over lists
// shorter than a batch, far longer than any old cap, and counts that must be refused.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/growing-slice.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  entryPoints: [repoPath('src/ui/growingSlice.ts')],
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
  external: ['react', 'react-dom'],
});
const slice = require(output);

test('the slice starts at one batch and grows until every row of a huge list is drawn', () => {
  const total = 20_000;
  let shown = slice.firstSliceCount(total, 200);
  assert.equal(shown, 200);
  for (let step = 0; step < total && shown < total; step += 1) {
    shown = slice.nextSliceCount(shown, total, 200);
  }
  assert.equal(shown, total);
});

test('it stops at the end of a short list', () => {
  assert.equal(slice.firstSliceCount(5, 12), 5);
  assert.equal(slice.nextSliceCount(5, 5, 12), 5, 'nothing past the end');
  assert.equal(slice.firstSliceCount(0, 12), 0);
});

test('impossible counts crash loudly', () => {
  assert.throws(() => slice.nextSliceCount(-1, 10, 12), /Assertion failed: nextSliceCount: a count of rows/);
  assert.throws(() => slice.firstSliceCount(10, 0), /Assertion failed: firstSliceCount: a batch draws at least one row/);
});

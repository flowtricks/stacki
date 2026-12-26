// Goal: the marks along an editor's scrollbar sit where the thumb is when their change is in view, stay visible for a
// one-line change in a long file and small in a short one, never leave the track, and are joined when they touch, so their number follows the
// track's height and not the file's. A file that fits without scrolling has no marks.
// Method: the pure `overviewMarks` (fileChangeOverview.ts), bundled with esbuild and given plain spans.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

let overview;
before(async () => {
  const output = repoPath('node_modules/.stacki-test/file-change-overview.cjs');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  await build({
    entryPoints: [repoPath('src/features/files/fileChangeOverview.ts')],
    outfile: output,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    logLevel: 'silent',
  });
  overview = require(output);
});

const SIZE = { contentPx: 10_000, trackPx: 500 };
const span = (kind, topPx, bottomPx) => ({ kind, topPx, bottomPx });

test('a change is marked at its share of the track', () => {
  assert.deepEqual(overview.overviewMarks([span('modified', 5000, 6000)], SIZE), [span('modified', 250, 300)]);
});

test('in a file barely longer than the editor, a mark is half as tall as its change and centred on it', () => {
  const size = { contentPx: 1000, trackPx: 900 };
  assert.deepEqual(overview.overviewMarks([span('modified', 500, 520), span('added', 600, 800)], size), [span('modified', 454, 464), span('added', 580, 680)]);
});

test('a file of two screens or more keeps the full height of its changes', () => {
  assert.deepEqual(overview.overviewMarks([span('added', 200, 400)], { contentPx: 1000, trackPx: 500 }), [span('added', 100, 200)]);
});

test('a file that fits without scrolling has no marks', () => {
  assert.deepEqual(overview.overviewMarks([span('added', 0, 100)], { contentPx: 500, trackPx: 500 }), []);
  assert.equal(overview.overviewMarks([span('added', 0, 100)], { contentPx: 501, trackPx: 500 }).length, 1);
});

test('a hidden editor, which has no size, has no marks', () => {
  assert.deepEqual(overview.overviewMarks([span('added', 0, 100)], { contentPx: 0, trackPx: 0 }), []);
});

test('a small change and a deletion keep the least height, inside the track at both ends', () => {
  const least = overview.OVERVIEW_MARK_HEIGHT_PX_MIN;
  assert.deepEqual(overview.overviewMarks([span('deleted', 0, 0), span('added', 5000, 5018), span('deleted', 10_000, 10_000)], SIZE), [
    span('deleted', 0, least),
    span('added', 250, 250 + least),
    span('deleted', 500 - least, 500),
  ]);
});

test('touching marks of one kind are joined, and those of two kinds are not', () => {
  assert.deepEqual(overview.overviewMarks([span('added', 1000, 2000), span('added', 2000, 3000)], SIZE), [span('added', 50, 150)]);
  assert.equal(overview.overviewMarks([span('added', 1000, 2000), span('modified', 2000, 3000)], SIZE).length, 2);
});

test('the number of marks follows the track, not the number of changes, even when the kinds alternate', () => {
  const kinds = ['added', 'modified', 'deleted'];
  const spans = Array.from({ length: 60_000 }, (_unused, index) => span(kinds[index % 3], index * 20, index * 20 + (index % 3 === 2 ? 0 : 18)));
  const marks = overview.overviewMarks(spans, { contentPx: 1_200_000, trackPx: 500 });
  assert.ok(marks.length > 0);
  assert.ok(marks.length <= 3 * 500, `${marks.length} marks`);
});

test('a click goes to the middle of the nearest change, or to the clicked part of one taller than the editor', () => {
  const spans = [span('added', 100, 120), span('added', 1000, 3000)];
  assert.equal(overview.overviewTarget(spans, 105, 500), 110, 'inside a change');
  assert.equal(overview.overviewTarget(spans, 300, 500), 110, 'beside a change');
  assert.equal(overview.overviewTarget(spans, 2500, 500), 2500, 'inside a tall change');
  assert.equal(overview.overviewTarget(spans, 900, 500), 1000, 'just before a tall change');
  assert.equal(overview.overviewTarget([], 900, 500), undefined, 'no change is left');
});

test('a span that ends before it starts is a bug and crashes', () => {
  assert.throws(() => overview.overviewMarks([span('added', 20, 10)], SIZE), /a span keeps its order/);
});

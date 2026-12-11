// Goal: a canvas frame follows a page of any height, and stops following only a page whose height comes from the frame's
// own (frameHeightLoop.ts): real content that keeps arriving is never mistaken for that loop, however much there is.
//
// Method: the pure state machine, bundled with esbuild, driven the way a frame drives it. Each turn the frame takes the
// height last reported and the page, a function of that height and of the turn, answers with its content height.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const bundle = buildSync({ entryPoints: [repoPath('electron/preload/frameHeightLoop.ts')], bundle: true, write: false, format: 'cjs' });
const loaded = { exports: {} };
new Function('module', 'exports', bundle.outputFiles[0].text)(loaded, loaded.exports);
const { HEIGHT_LOOP_START, HEIGHT_LOOP_STEPS, heightToReport, nextHeightLoop } = loaded.exports;

const SCREEN_PX = 900;
// Enough turns for several rounds of suspicion and proof.
const TURNS = HEIGHT_LOOP_STEPS * 10;

function follow(page) {
  let state = HEIGHT_LOOP_START;
  let framePx = SCREEN_PX;
  for (let turn = 0; turn < TURNS; turn += 1) {
    // The frame answers once as soon as it is resized, then once the page has settled.
    for (const settled of [false, true]) {
      const pagePx = page(framePx, turn);
      state = nextHeightLoop(state, { viewportPx: framePx, pagePx, settled });
      if (settled) {
        framePx = heightToReport(state, pagePx);
      }
    }
  }
  return { framePx, kind: state.kind };
}

test('a very tall page is followed to its whole height', () => {
  assert.deepEqual(
    follow(() => 2_000_000),
    { framePx: 2_000_000, kind: 'following' },
  );
});

test('a section that tracks the frame holds the frame near its first height', () => {
  const grown = follow((framePx) => framePx + 500);
  assert.equal(grown.kind, 'held');
  assert.ok(grown.framePx <= SCREEN_PX + 2 * 500, `held at ${grown.framePx}`);
});

test('a section that outgrows the frame is held too', () => {
  const grown = follow((framePx) => Math.ceil(framePx * 1.1) + 500);
  assert.equal(grown.kind, 'held');
  assert.ok(grown.framePx < 5_000, `held at ${grown.framePx}`);
});

test('content that keeps arriving in equal pieces is followed to the end', () => {
  const pieces = HEIGHT_LOOP_STEPS * 4;
  const result = follow((_framePx, turn) => 1_000 + 800 * Math.min(turn, pieces));
  assert.deepEqual(result, { framePx: 1_000 + 800 * pieces, kind: 'following' });
});

test('a share of the frame that converges is never suspected', () => {
  assert.equal(follow((framePx) => 1_000 + Math.floor(framePx / 5)).kind, 'following');
});

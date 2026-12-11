// Goal: a prop hover preview on the canvas stays on show until it is cancelled or
// committed. On stacki.build the hero heading's hovered `variant` showed and then went
// back to the written value while the pointer still rested on the option: a pull the
// page made for its own reasons (a patch-now after selection, the dev server's
// page-changed) fetched the plain page and painted it over the preview. The same pull
// after a click, made as the write was applied while the dev server still rendered the
// old file, painted the previous value between the preview and the written rendering:
// a flash. A commit therefore keeps the option for pulls until the write has rendered.
// Method: the canvas half (electron/previewClient/morphVariant.ts), bundled with esbuild
// and run with a recorded fetch and host. Each case reads which header a show sends, the
// headers a pull of the page would carry while the preview is on show, and that cancel,
// commit and a malformed message leave pulls plain again. The single-flight cases swap in a
// fetch the test answers by hand, so they can count the renders on their way at any moment.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

function loadVariantModule() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-morph-variant-'));
  const output = path.join(directory, 'variant.cjs');
  try {
    buildSync({
      entryPoints: [repoPath('electron/previewClient/morphVariant.ts')],
      outfile: output,
      bundle: true,
      platform: 'browser',
      format: 'cjs',
      logLevel: 'silent',
    });
    return require(output);
  } finally {
    delete require.cache[output];
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

const { createVariantPreview } = loadVariantModule();
const { VARIANT_HEADER, variantHeaderValue } = require('#dist/shared/page/variantOverride.js');

const OVERRIDE = { component: 'src/components/typography/Heading.astro', target: '0.0.0.1', prop: 'variant', value: 'h3' };

function setup() {
  const timers = [];
  const fetched = [];
  const painted = [];
  let restored = 0;
  let superseded = 0;
  global.location = { href: 'http://127.0.0.1:4321/' };
  global.fetch = (url, init) => {
    fetched.push(init.headers[VARIANT_HEADER]);
    return Promise.resolve({ ok: true, text: () => Promise.resolve(`<h1 class="${fetched.length}"></h1>`) });
  };
  const preview = createVariantPreview({
    paint: (html) => painted.push(html),
    restore: () => {
      restored++;
    },
    supersede: () => {
      superseded++;
    },
    schedule: (delayMs, run) => {
      const job = { delayMs, run, live: true };
      timers.push(job);
      return () => {
        job.live = false;
      };
    },
  });
  const expire = () => {
    for (const job of timers.splice(0)) {
      if (job.live) {
        job.run();
      }
    }
  };
  return { preview, fetched, painted, restored: () => restored, superseded: () => superseded, timers, expire };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('a pull while a preview is on show asks for the previewed option, not the plain page', async () => {
  const { preview, fetched, painted } = setup();
  assert.deepEqual(preview.headers(), {}, 'no preview: a pull is plain');
  assert.equal(preview.receive({ type: 'avb:variant', override: OVERRIDE }), true);
  await settle();
  assert.deepEqual(fetched, [variantHeaderValue(OVERRIDE)]);
  assert.equal(painted.length, 1);
  assert.deepEqual(preview.headers(), { [VARIANT_HEADER]: variantHeaderValue(OVERRIDE) }, 'the pull keeps the preview');
  preview.forget();
  assert.deepEqual(preview.headers(), { [VARIANT_HEADER]: variantHeaderValue(OVERRIDE) }, 'a changed page still renders the hovered option');
});

test('cancel ends the preview, so pulls are plain again', async () => {
  const cancelled = setup();
  cancelled.preview.receive({ type: 'avb:variant', override: OVERRIDE });
  await settle();
  assert.equal(cancelled.preview.receive({ type: 'avb:variant-cancel' }), true);
  assert.deepEqual(cancelled.preview.headers(), {}, 'cancel: the written value renders');
  assert.equal(cancelled.restored(), 1, 'cancel puts the page back');
});

test('a commit holds the option for pulls until the write has rendered, then the page is pulled plain once', async () => {
  const { preview, painted, restored, superseded, timers, expire } = setup();
  const header = { [VARIANT_HEADER]: variantHeaderValue(OVERRIDE) };
  preview.receive({ type: 'avb:variant', override: OVERRIDE });
  await settle();
  assert.equal(painted.length, 1);
  preview.receive({ type: 'avb:variant-commit' });
  assert.equal(superseded(), 1, 'a plain pull already on its way predates the write and is dropped');
  assert.deepEqual(preview.headers(), header, 'the pull made as the write is applied still asks for the committed option');
  preview.forget();
  assert.deepEqual(preview.headers(), header, 'the dev server announcing the change asks for it too');
  assert.equal(restored(), 0, 'nothing plain is pulled while the write renders: no frame of the old value');
  assert.equal(timers.length, 1);
  assert.equal(timers[0].delayMs, 2500);
  expire();
  assert.deepEqual(preview.headers(), {}, 'after the hold the written page renders itself');
  assert.equal(restored(), 1, 'one plain pull settles a write that never landed');
});

test('a commit keeps a show that is still being fetched: the committed option lands', async () => {
  const { preview, painted, fetched } = setup();
  preview.receive({ type: 'avb:variant', override: OVERRIDE });
  preview.receive({ type: 'avb:variant-commit' });
  await settle();
  assert.equal(fetched.length, 1);
  assert.equal(painted.length, 1, 'the click came before the render did; the render is not thrown away');
});

test('cancel, a new show and the next pick end or replace a hold', async () => {
  const cancelled = setup();
  cancelled.preview.receive({ type: 'avb:variant', override: OVERRIDE });
  await settle();
  cancelled.preview.receive({ type: 'avb:variant-commit' });
  cancelled.preview.receive({ type: 'avb:variant-cancel' });
  assert.deepEqual(cancelled.preview.headers(), {}, 'an undo ends the hold: the page it restores is not hidden');
  assert.equal(cancelled.restored(), 1);
  cancelled.expire();
  assert.equal(cancelled.restored(), 1, 'the ended hold does not fire again');

  // A to B to C quickly: each pick replaces the held option; only the last is held.
  const quick = setup();
  const pick = async (value) => {
    quick.preview.receive({ type: 'avb:variant', override: { ...OVERRIDE, value } });
    quick.preview.receive({ type: 'avb:variant-commit' });
    await settle();
  };
  await pick('h1');
  await pick('h2');
  await pick('h3');
  assert.deepEqual(quick.preview.headers(), { [VARIANT_HEADER]: variantHeaderValue({ ...OVERRIDE, value: 'h3' }) });
  assert.equal(quick.restored(), 0, 'no plain rendering between the picks');
  assert.equal(quick.timers.filter((job) => job.live).length, 1, 'one hold, the last');
  quick.expire();
  assert.equal(quick.restored(), 1);
});

test('a malformed message is not a preview and changes nothing', () => {
  const { preview, fetched } = setup();
  assert.equal(preview.receive({ type: 'avb:variant', override: { ...OVERRIDE, prop: '' } }), false);
  assert.equal(preview.receive({ type: 'avb:something-else' }), false);
  assert.deepEqual(fetched, []);
  assert.deepEqual(preview.headers(), {});
});

// A fetch the test answers by hand: each request waits until `answer` is called for it.
function deferFetch() {
  const requests = [];
  global.fetch = (url, init) =>
    new Promise((resolve, reject) => {
      const request = { header: init.headers[VARIANT_HEADER], aborted: false, answered: false };
      init.signal.addEventListener('abort', () => {
        request.aborted = true;
        reject(new Error('aborted'));
      });
      request.answer = () => {
        request.answered = true;
        resolve({ ok: true, text: () => Promise.resolve(`<h1 class="${request.header}"></h1>`) });
      };
      requests.push(request);
    });
  const open = () => requests.filter((request) => !request.answered && !request.aborted);
  return { requests, open };
}
const showValue = (preview, value) => preview.receive({ type: 'avb:variant', override: { ...OVERRIDE, value } });

test('the pointer crossing seven options keeps one render on its way, and the last option is the one painted', async () => {
  const { preview, painted } = setup();
  const { requests, open } = deferFetch();
  const values = ['0', '1', '2', '3', '4', '5', '6'];
  for (const value of values) {
    showValue(preview, value);
    assert.ok(open().length <= 1, `at most one render on its way after ${value}`);
  }
  assert.equal(requests.length, 1, 'the options passed over are never asked for');
  requests[0].answer();
  await settle();
  assert.deepEqual(painted, [], 'the first option landed after the pointer moved on: not painted');
  assert.equal(requests.length, 2, 'the option the pointer rests on is asked for next');
  assert.equal(requests[1].header, variantHeaderValue({ ...OVERRIDE, value: '6' }), 'last wins');
  requests[1].answer();
  await settle();
  assert.equal(painted.length, 1);
  assert.match(painted[0], /%226%22/, 'the painted rendering is the last option');
  assert.equal(open().length, 0, 'nothing left on its way');
});

test('hovering back to the option on its way paints it when it lands, and asks for nothing more', async () => {
  const { preview, painted } = setup();
  const { requests } = deferFetch();
  showValue(preview, 'h1');
  showValue(preview, 'h3');
  showValue(preview, 'h1');
  requests[0].answer();
  await settle();
  assert.equal(requests.length, 1, 'h3 stopped waiting when the pointer came back');
  assert.equal(painted.length, 1, 'h1 is on show again, so its render is painted');
});

test('cancel stops the render on its way and the one waiting behind it', async () => {
  const { preview, painted, restored } = setup();
  const { requests, open } = deferFetch();
  showValue(preview, 'h1');
  showValue(preview, 'h3');
  preview.receive({ type: 'avb:variant-cancel' });
  assert.equal(requests[0].aborted, true, 'the render on its way is aborted');
  await settle();
  assert.equal(requests.length, 1, 'the waiting option is never asked for');
  assert.equal(open().length, 0);
  assert.deepEqual(painted, []);
  assert.equal(restored(), 0, 'nothing was painted, so nothing is put back');
  showValue(preview, 'h2');
  assert.equal(requests.length, 2, 'a new show after a cancel flies at once');
});

// Rendering the options of an opened dropdown ahead: a hover or a click then paints from the cache
// instead of waiting for the dev server to render the whole page (the measured cause of the delay).
const overrideFor = (value) => ({ ...OVERRIDE, value });

test('options sent ahead render one at a time, and a hover on a rendered one paints without a request', async () => {
  const { preview, painted } = setup();
  const { requests, open } = deferFetch();
  preview.receive({ type: 'avb:variant-prefetch', overrides: ['h1', 'h2', 'h3'].map(overrideFor) });
  assert.equal(requests.length, 1, 'one render ahead at a time');
  requests[0].answer();
  await settle();
  assert.equal(requests.length, 2);
  requests[1].answer();
  await settle();
  requests[2].answer();
  await settle();
  assert.equal(open().length, 0);
  assert.deepEqual(painted, [], 'rendering ahead paints nothing');
  showValue(preview, 'h2');
  assert.equal(requests.length, 3, 'a rendered option is not asked for again');
  assert.equal(painted.length, 1, 'it paints at once');
  assert.match(painted[0], /%22h2%22/);
});

test('a hover is not queued behind a render ahead, and one on its way paints when it lands', async () => {
  const { preview, painted } = setup();
  const { requests } = deferFetch();
  preview.receive({ type: 'avb:variant-prefetch', overrides: ['h1', 'h2'].map(overrideFor) });
  showValue(preview, 'h3');
  assert.equal(requests.length, 2, 'the hovered option flies beside the render ahead');
  assert.equal(requests[1].header, variantHeaderValue(overrideFor('h3')));
  showValue(preview, 'h1');
  assert.equal(requests.length, 2, 'h1 is already on its way ahead: it is not asked for twice');
  requests[0].answer();
  await settle();
  assert.equal(painted.length, 1, 'h1 is the option on show, so its render paints when it lands');
});

test('cancel and commit stop the renders ahead; a changed page keeps an old render out of the cache', async () => {
  const cancelled = setup();
  const first = deferFetch();
  cancelled.preview.receive({ type: 'avb:variant-prefetch', overrides: ['h1', 'h2'].map(overrideFor) });
  cancelled.preview.receive({ type: 'avb:variant-cancel' });
  assert.equal(first.requests[0].aborted, true, 'cancel aborts the render ahead');
  await settle();
  assert.equal(first.requests.length, 1, 'and asks for no more');

  const committed = setup();
  const second = deferFetch();
  committed.preview.receive({ type: 'avb:variant-prefetch', overrides: ['h1', 'h2', 'h3'].map(overrideFor) });
  showValue(committed.preview, 'h1');
  committed.preview.receive({ type: 'avb:variant-commit' });
  second.requests[0].answer();
  await settle();
  assert.equal(second.requests.length, 1, 'a pick ends the queue: the other options are not wanted');

  const changed = setup();
  const third = deferFetch();
  changed.preview.receive({ type: 'avb:variant-prefetch', overrides: ['h1'].map(overrideFor) });
  changed.preview.forget();
  third.requests[0].answer();
  await settle();
  showValue(changed.preview, 'h1');
  assert.equal(third.requests.length, 2, 'a render asked for before the page changed is asked for again');
});

// Goal: canvas selection and its outlines keep working as features are added (docs/canvas-selection.md). Each rule is a
// row of test/helpers/canvasSelectionRows.js: what is on the canvas before, where the person clicks, and exactly which outlines and
// name chips they must see. The report that started it: with a Card's heading selected, clicking the text beside it did
// not select it.
//   node test/electron/app/canvasSelection.test.js        (STACKI_SELECTION_ROWS=<id,id> runs only those rows)
// Method: the real built app on a real Astro dev server, one window for the whole table, real mouse and keyboard input
// (test/helpers/canvasSelectionApp.js). A row passes only when each state it names is reached and then holds still; no
// step waits a fixed time. Runs on macOS, like every real pointer probe, and needs Studio's packages.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { missingRequirement, openCanvasSelectionApp } = require('../../helpers/canvasSelectionApp.js');
const { waitFor } = require('../../helpers/waitFor.js');
const { ROWS } = require('../../helpers/canvasSelectionRows.js');

const isWords = (outline) => / (words|resting|body-hover)$/.test(outline);

async function step(app, [verb, ...input]) {
  const [first, second] = input;
  switch (verb) {
    case 'click':
    case 'doubleClick': {
      await app[verb](first, second);
      break;
    }
    case 'hover':
      await app.move(first, second);
      break;
    case 'pressAndDrift': {
      const [x, y] = await app.move(first);
      await app.window.mouse.down();
      await app.window.mouse.move(x + 2, y + 1);
      await app.window.mouse.up();
      break;
    }
    case 'tree':
      await app.treeRow(first, 0);
      break;
    case 'type':
      await app.type(first);
      break;
    case 'menu':
      await app.menu(first);
      return;
    case 'saved':
      await app.saved(first);
      return;
    case 'reverted':
      await app.reverted(first);
      return;
    case 'shows':
      assert.deepEqual(await app.reach(first), [...first].sort());
      return;
    case 'editing':
      assert.equal(await waitFor({ what: `the editor holds "${first}"`, read: app.editingText, until: (text) => text === first }), first);
      return;
    case 'unwritten':
      assert.doesNotMatch(app.source(), first);
      return;
    case 'written':
      assert.match(app.source(), first);
      return;
    case 'says':
      await waitFor({ what: `the app says ${first}`, read: app.appText, until: (text) => first.test(text) });
      return;
    case 'dashes':
      await waitFor({ what: `${first} dashed marks`, read: app.dashes, until: (count) => count === first });
      return;
    default:
      throw new Error(`Assertion failed: unknown step ${verb}`);
  }
  // The next action is the person's next one: it comes after the canvas has answered this one.
  await app.settled(`the canvas answered ${verb} ${first ?? ''}`);
}

// Nothing picked and nothing being typed: where every row starts, whatever the row before left.
async function reset(app) {
  await app.clickAway();
  await app.settled('no words are picked', (outlines) => !outlines.some(isWords));
  await waitFor({ what: 'no editor is open', read: app.editingText, until: (text) => text === '' });
}

const missing = missingRequirement();

test('canvas selection', { skip: missing ?? false, timeout: 240_000 }, async (context) => {
  const started = performance.now();
  const app = await openCanvasSelectionApp();
  context.after(async () => {
    await app.close();
  });
  const wanted = process.env.STACKI_SELECTION_ROWS?.split(',');
  const rows = wanted === undefined ? ROWS : ROWS.filter((row) => wanted.includes(row.id));
  assert.ok(rows.length > 0, 'the table has rows to run');
  assert.equal(new Set(ROWS.map((row) => row.id)).size, ROWS.length, 'every row has its own name');
  for (const row of rows) {
    await context.test(row.id, async () => {
      await reset(app);
      for (const [index, entry] of row.steps.entries()) {
        try {
          await step(app, entry);
        } catch (error) {
          error.message = `step ${index + 1} (${entry.slice(0, 2).map(String).join(' ')}): ${error.message}`;
          throw error;
        }
      }
    });
  }
  context.diagnostic(`${rows.length} rows in ${((performance.now() - started) / 1000).toFixed(1)} s, app start included`);
});

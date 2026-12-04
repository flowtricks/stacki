// Goal: the rich text toolbar's arithmetic and partition are right before any pixel is drawn: how many tools a row
// of a given width keeps, that the More button's room is reserved only when something overflows, that every tool is
// on the row or in the More menu exactly once, and that Undo and Redo exist only for a touch screen.
// Method: the pure functions of src/ui/richToolbarModel.ts, swept over every row width from nothing to past the
// widest toolbar, every count, and both kinds of device, plus the negative space (no room, a broken tool size, a
// count out of range), which must throw. The drawn row is checked in richToolbarChromium.test.js.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const load = require('../../helpers/rendererModule');
const { RICH_TOOLS, RICH_TOOL_SECTIONS, fitCount, richToolsFor, splitTools } = load('src/ui/richToolbarModel.ts');

const TOOL_PX = 28;
const GAP_PX = 2;

test('a keyboard device has no Undo or Redo; a touch screen has both', () => {
  for (const image of [false, true]) {
    const desktop = richToolsFor({ image, history: false });
    assert.ok(!desktop.includes('undo') && !desktop.includes('redo'));
    const touch = richToolsFor({ image, history: true });
    assert.ok(touch.includes('undo') && touch.includes('redo'));
    assert.equal(desktop.includes('image'), image);
    assert.equal(touch.includes('image'), image);
  }
});

test('the essentials come first, so a narrow row keeps them', () => {
  assert.deepEqual(richToolsFor({ image: false, history: false }).slice(0, 3), ['bold', 'italic', 'link']);
});

test('every tool is in exactly one More menu section', () => {
  const listed = RICH_TOOL_SECTIONS.flat();
  assert.equal(new Set(listed).size, listed.length, 'no tool is listed twice');
  assert.deepEqual([...listed].sort(), [...RICH_TOOLS].sort(), 'no tool is missing from the menu');
});

test('at every width, the row and the menu hold every tool exactly once and the kept tools fit', () => {
  for (const history of [false, true]) {
    for (const image of [false, true]) {
      const tools = richToolsFor({ image, history });
      let previous = 0;
      for (let roomPx = 0; roomPx <= 700; roomPx += 1) {
        const count = fitCount({ toolCount: tools.length, toolPx: TOOL_PX, gapPx: GAP_PX, roomPx });
        assert.ok(count >= previous, `a wider row never keeps fewer tools (${String(roomPx)}px)`);
        previous = count;
        const split = splitTools(tools, count);
        const hidden = split.sections.flat();
        assert.deepEqual([...split.inline, ...hidden].sort(), [...tools].sort(), `${String(roomPx)}px: nothing lost, nothing doubled`);
        const usedPx = (count + (hidden.length > 0 ? 1 : 0)) * (TOOL_PX + GAP_PX);
        if (count > 0 || hidden.length === 0) {
          assert.ok(usedPx <= roomPx + 0.5, `${String(roomPx)}px: the kept tools and the More button fit (${String(usedPx)}px)`);
        }
        assert.deepEqual(split.inline, tools.slice(0, count), 'the row keeps the most wanted tools, in order');
      }
      assert.equal(previous, tools.length, 'a wide enough row keeps every tool and shows no More button');
    }
  }
});

test('a row that fits everything shows no More button; one pixel less reserves its room', () => {
  const tools = richToolsFor({ image: false, history: false });
  const allPx = tools.length * (TOOL_PX + GAP_PX);
  assert.equal(fitCount({ toolCount: tools.length, toolPx: TOOL_PX, gapPx: GAP_PX, roomPx: allPx }), tools.length);
  assert.deepEqual(splitTools(tools, tools.length).sections, []);
  const short = fitCount({ toolCount: tools.length, toolPx: TOOL_PX, gapPx: GAP_PX, roomPx: allPx - 1 });
  assert.equal(short, tools.length - 2, 'the last tool and the one whose place the More button takes go to the menu');
});

test('a row with no room keeps nothing and the menu holds everything, grouped in order', () => {
  const tools = richToolsFor({ image: true, history: true, gfm: true, features: new Set(['codeBlock', 'html', 'component']) }); // A Markdown body: every tool there is.
  assert.equal(fitCount({ toolCount: tools.length, toolPx: TOOL_PX, gapPx: GAP_PX, roomPx: 0 }), 0);
  assert.equal(fitCount({ toolCount: tools.length, toolPx: TOOL_PX, gapPx: GAP_PX, roomPx: -40 }), 0);
  const split = splitTools(tools, 0);
  assert.deepEqual(split.inline, []);
  assert.deepEqual(split.sections, RICH_TOOL_SECTIONS);
});

test('GFM tools are offered only where the body has GFM', () => {
  const plain = richToolsFor({ image: true, history: false });
  for (const tool of ['table', 'taskList', 'footnote']) {
    assert.equal(plain.includes(tool), false, tool);
    assert.equal(richToolsFor({ image: false, history: false, gfm: true }).includes(tool), true, tool);
  }
});

test('the menu leaves out a group with nothing hidden', () => {
  const tools = richToolsFor({ image: false, history: false });
  const split = splitTools(tools, tools.indexOf('rule'));
  assert.deepEqual(split.sections, [['rule'], ['clear']]);
});

test('broken inputs are programmer errors and throw', () => {
  const tools = richToolsFor({ image: false, history: false });
  assert.throws(() => fitCount({ toolCount: tools.length, toolPx: 0, gapPx: GAP_PX, roomPx: 300 }), /a tool has a width/);
  assert.throws(() => fitCount({ toolCount: -1, toolPx: TOOL_PX, gapPx: GAP_PX, roomPx: 300 }), /no negative tool count/);
  assert.throws(() => fitCount({ toolCount: 1.5, toolPx: TOOL_PX, gapPx: GAP_PX, roomPx: 300 }), /a whole number of tools/);
  assert.throws(() => fitCount({ toolCount: RICH_TOOLS.length + 1, toolPx: TOOL_PX, gapPx: GAP_PX, roomPx: 300 }), /at most every tool/);
  assert.throws(() => fitCount({ toolCount: 3, toolPx: TOOL_PX, gapPx: -1, roomPx: 300 }), /no negative gap/);
  assert.throws(() => splitTools(tools, tools.length + 1), /no more kept than there are/);
  assert.throws(() => splitTools(tools, -1), /no negative count/);
});

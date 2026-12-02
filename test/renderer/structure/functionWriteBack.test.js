// Goal: markup a function in the template returns (a Code block) is edited like any markup and written back with
// exact bytes: a prop, the words, Wrap, Delete and Duplicate inside a returned root, a move out of the block that
// drops what its code declared, in an IIFE with an early return, after `cond &&`, in a `.then` callback, in a nested
// IIFE and inside a returned ternary. The code around the markup is never written. Gestures that would take a returned
// root or stand a sibling beside it (Delete, Duplicate, a move of the root) are refused with a toast and write nothing.
// Undo restores the page byte for byte after each.
// Method: mount the real app over a temporary Astro page, run each gesture through the captured panel callback, and
// compare the bytes on disk with the exact expected text.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { gesture, mountApp, nodeAt, select, undo } = require('../../helpers/appGestures.js');

// Each page declares only what its markup reads: a Delete prunes frontmatter nothing reads any more.
const FRONT = ['---', 'const items = [{ title: "a" }];', 'const a = 1;', '---'];

// An IIFE with an early return, typed code, and a root written across lines.
const EARLY = [
  ...FRONT,
  '<div class="box">',
  '  {(() => {',
  '    if (!a) return <p>none</p>;',
  '    const label: string = items[0].title;',
  '    return (',
  '      <section class="card"><h2>{label}</h2><span>Read</span></section>',
  '    );',
  '  })()}',
  '</div>',
  '<p>after</p>',
  '',
].join('\n');

const REFUSED = 'Code returns this markup, so it can’t be removed, moved or copied here. Change it in the Code panel.';

async function mounted(context, source, build) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-function-markup-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'src/pages'), { recursive: true });
  const file = path.join(root, 'src/pages/index.astro');
  fs.writeFileSync(file, source);
  const scan = { pages: [{ name: 'index.astro', path: file, route: '/' }], components: [], layouts: [], pageFolders: [] };
  const app = await mountApp(root, { scan }, build);
  context.after(app.unmount);
  return { app, disk: () => fs.readFileSync(file, 'utf8') };
}

const toasts = () => [...document.querySelectorAll('.toast, [role=status], [role=alert]')].map((element) => element.textContent ?? '');

test('a prop, the words and a wrap of returned markup write to the markup only', async (context) => {
  const { app, disk } = await mounted(context, EARLY, 'function-markup-props');
  const block = nodeAt([0, 0]);
  assert.equal(block.kind, 'function');
  assert.deepEqual(
    block.children.map((child) => child.name),
    ['p', 'section'],
  );
  await select(app, [0, 0, 1]);
  await gesture(app, () => __panels.PropsPanel.onSetProp('class', { type: 'string', value: 'card big' }));
  assert.equal(disk(), EARLY.replace('<section class="card">', '<section class="card big">'));
  await undo(app);
  assert.equal(disk(), EARLY);
  await select(app, [0, 0, 1, 1, 0]);
  await gesture(app, () => __panels.PropsPanel.onSetText('More'));
  assert.equal(disk(), EARLY.replace('<span>Read</span>', '<span>More</span>'));
  await undo(app);
  assert.equal(disk(), EARLY);
  await select(app, [0, 0, 0]);
  await gesture(app, () => __panels.PropsPanel.onSetProp('class', { type: 'string', value: 'empty' }));
  assert.equal(disk(), EARLY.replace('return <p>none</p>;', 'return <p class="empty">none</p>;'), 'the early return’s markup is a node too');
  await undo(app);
  assert.equal(disk(), EARLY);
  // A wrap opens where the root did and closes where it ended: the root and the code keep every byte.
  await gesture(app, () => __panels.StructurePanel.onWrapNode(nodeAt([0, 0, 1]).id, 'div'));
  assert.equal(
    disk(),
    EARLY.replace('      <section class="card">', '      <div>\n      <section class="card">').replace('</section>\n', '</section>\n      </div>\n'),
  );
  await undo(app);
  assert.equal(disk(), EARLY);
});

test('delete and duplicate inside a returned root keep the code', async (context) => {
  const { app, disk } = await mounted(context, EARLY, 'function-markup-structure');
  await gesture(app, () => __panels.StructurePanel.onDuplicateNode(nodeAt([0, 0, 1, 1]).id));
  assert.equal(disk(), EARLY.replace('<span>Read</span>', '<span>Read</span><span>Read</span>'));
  await undo(app);
  assert.equal(disk(), EARLY);
  await gesture(app, () => __panels.StructurePanel.onRemoveNode(nodeAt([0, 0, 1, 1]).id));
  assert.equal(disk(), EARLY.replace('<span>Read</span>', ''));
  await undo(app);
  assert.equal(disk(), EARLY);
});

test('taking a returned root, or copying one beside itself, is refused with a toast and writes nothing', async (context) => {
  const { app, disk } = await mounted(context, EARLY, 'function-markup-refused');
  for (const [name, run] of [
    ['delete', () => __panels.StructurePanel.onRemoveNode(nodeAt([0, 0, 1]).id)],
    ['duplicate', () => __panels.StructurePanel.onDuplicateNode(nodeAt([0, 0, 0]).id)],
    ['move out', () => __panels.StructurePanel.onMoveNode(nodeAt([0, 0, 1]).id, { parentId: undefined, index: 2 })],
  ]) {
    await gesture(app, run);
    assert.equal(disk(), EARLY, `${name} writes nothing`);
    assert.ok(
      toasts().some((text) => text.includes(REFUSED)),
      `${name} says why`,
    );
    assert.equal(nodeAt([0, 0]).children.length, 2, `${name} leaves both roots`);
    assert.ok(!toasts().some((text) => text.includes('from the frontmatter')), `${name} prunes nothing it did not remove`);
  }
});

test('a move out of a Code block drops the bindings its code declared', async (context) => {
  const { app, disk } = await mounted(context, EARLY, 'function-markup-move');
  await gesture(app, () => __panels.StructurePanel.onMoveNode(nodeAt([0, 0, 1, 0]).id, { parentId: undefined, index: 2 }));
  // The heading reads `label`, which only the block's code declares: outside it, the binding goes, as a loop's does.
  assert.equal(disk(), EARLY.replace('<h2>{label}</h2>', '').replace('<p>after</p>\n', '<p>after</p>\n<h2>content</h2>\n'));
  await undo(app);
  assert.equal(disk(), EARLY);
});

// The other shapes: after a condition, a `.then` callback, a nested IIFE, and a returned ternary.
const SHAPES = [
  '---',
  'const items = [{ title: "a" }];',
  'const show = true;',
  '---',
  '<div class="cond">{show && (() => { const n = items.length; return <p class="count">{n} items</p>; })()}</div>',
  '<div class="then">{await Promise.resolve(items).then((list) => { const first = list[0]; return <h3 class="first">{first.title}</h3>; })}</div>',
  '<div class="nested">{(() => { const x = 1; return (() => { const y = x + 1; return <em class="deep">{y}</em>; })(); })()}</div>',
  '<div class="ternary">{(() => { const on = show; return on ? <b class="on">On</b> : <i class="off">Off</i>; })()}</div>',
  '',
].join('\n');

test('edits inside the other shapes write to their markup only', async (context) => {
  const { app, disk } = await mounted(context, SHAPES, 'function-markup-shapes');
  // Paths: div / cond / then / function / p; div / function / h3; div / function / function / em; div / function / cond / then / b.
  assert.equal(nodeAt([0, 0, 0, 0]).kind, 'function');
  assert.equal(nodeAt([1, 0]).kind, 'function');
  assert.equal(nodeAt([2, 0, 0]).kind, 'function');
  assert.equal(nodeAt([3, 0, 0]).kind, 'cond');
  const cases = [
    [[0, 0, 0, 0, 0], 'class="count"', 'class="count big"'],
    [[1, 0, 0], 'class="first"', 'class="first big"'],
    [[2, 0, 0, 0], 'class="deep"', 'class="deep big"'],
    [[3, 0, 0, 0, 0], 'class="on"', 'class="on big"'],
    [[3, 0, 0, 1, 0], 'class="off"', 'class="off big"'],
  ];
  for (const [at, before, after] of cases) {
    await select(app, at);
    await gesture(app, () => __panels.PropsPanel.onSetProp('class', { type: 'string', value: after.slice('class="'.length, -1) }));
    assert.equal(disk(), SHAPES.replace(before, after), `the edit at ${at.join('/')} writes only its attribute`);
    await undo(app);
    assert.equal(disk(), SHAPES);
  }
  await select(app, [3, 0, 0, 0, 0, 0]);
  await gesture(app, () => __panels.PropsPanel.onSetText('Yes'));
  assert.equal(disk(), SHAPES.replace('<b class="on">On</b>', '<b class="on">Yes</b>'));
  await undo(app);
  assert.equal(disk(), SHAPES);
});

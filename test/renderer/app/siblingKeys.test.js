// Goal: Ctrl+[ moves the selection one place earlier among its siblings and Ctrl+] one place later (⌘ on a Mac),
// saved and undone like any edit, never out of the parent, and doing nothing at either end.
// Method: first the pure parts: which presses are a step, and where a step lands in trees whose rows are not their
// nodes (labels, whitespace, a condition's branches). Then the app is mounted over temporary Astro files and real
// KeyboardEvents are pressed on the document, the same press the canvas's forwarded chord is replayed as
// (appNodeEdits.ts); what is compared is the file on disk.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const load = require('../../helpers/rendererModule');
const { gesture, mountApp, nodeAt, select, undo } = require('../../helpers/appGestures.js');

const { parseSiblingStep, siblingStepOfPress, siblingStepPress } = load('src/editor/siblingShortcuts.ts');
const { siblingStepPlace } = load('src/app/model/siblingStep.ts');

const PRESS = { key: '[', code: 'BracketLeft', metaKey: false, ctrlKey: true, altKey: false, shiftKey: false };

test('a step is the bracket key with Ctrl or ⌘ alone', () => {
  assert.equal(siblingStepOfPress(PRESS), 'earlier');
  assert.equal(siblingStepOfPress({ ...PRESS, key: ']', code: 'BracketRight' }), 'later');
  assert.equal(siblingStepOfPress({ ...PRESS, ctrlKey: false, metaKey: true }), 'earlier');
  assert.equal(siblingStepOfPress({ ...PRESS, key: 'ü' }), 'earlier', 'a German keyboard: the same physical key');
  for (const miss of [{ ctrlKey: false }, { shiftKey: true }, { altKey: true }, { code: 'KeyP' }]) {
    assert.equal(siblingStepOfPress({ ...PRESS, ...miss }), undefined, JSON.stringify(miss));
  }
  for (const platform of ['darwin', 'win32', 'linux']) {
    assert.equal(siblingStepOfPress(siblingStepPress('later', platform)), 'later', platform);
  }
  assert.equal(parseSiblingStep('earlier'), 'earlier');
  for (const bad of [undefined, 1, '', 'toString', 'Earlier']) {
    assert.equal(parseSiblingStep(bad), undefined, String(bad));
  }
});

const element = (id, children) => ({ id, kind: 'element', name: 'div', props: {}, children });
const comment = (id) => ({ id, kind: 'comment', value: 'note' });
const space = (id) => ({ id, kind: 'text', value: '\n  ' });

test('a step counts rows: labels travel with their element and whitespace is skipped', () => {
  const nodes = [element('a'), space('s1'), comment('n'), element('b'), space('s2'), element('c')];
  const place = (id, step) => siblingStepPlace(nodes, id, step)?.index;
  assert.equal(place('a', 'earlier'), undefined, 'already first');
  assert.equal(place('a', 'later'), 4, 'past the label and its element');
  assert.equal(place('b', 'earlier'), 0);
  assert.equal(place('b', 'later'), 6);
  assert.equal(place('c', 'earlier'), 2, 'before the row above, which starts at its label');
  assert.equal(place('c', 'later'), undefined, 'already last');
  assert.equal(place('gone', 'later'), undefined);
  assert.equal(siblingStepPlace([space('s'), element('only'), space('t')], 'only', 'earlier'), undefined, 'whitespace is no sibling');
});

test('a step stays in its parent, and JavaScript lists keep their order', () => {
  const branch = (id, name, children) => ({ id, kind: 'branch', name, children });
  const condition = { id: 'if', kind: 'cond', test: 'x', children: [branch('then', 'then', [element('p'), element('q')]), branch('else', 'else', [])] };
  const loop = { id: 'loop', kind: 'map', head: '', bodyParts: [], children: [element('x'), element('y')] };
  const nodes = [element('wrapper', [condition, loop])];
  assert.deepEqual(siblingStepPlace(nodes, 'q', 'earlier'), { parentId: 'then', index: 0 });
  assert.equal(siblingStepPlace(nodes, 'q', 'later'), undefined, 'never on into the else');
  assert.equal(siblingStepPlace(nodes, 'else', 'earlier'), undefined, 'branches do not swap');
  assert.equal(siblingStepPlace(nodes, 'y', 'earlier'), undefined, 'each root is its own return');
  assert.deepEqual(siblingStepPlace(nodes, 'loop', 'earlier'), { parentId: 'wrapper', index: 0 }, 'the loop itself moves');
});

const page = (...lines) =>
  ['<section>', '  <nav>Menu</nav>', '  <div>', ...lines.map((line) => `    ${line}`), '  </div>', '  <footer>End</footer>', '</section>', ''].join('\n');
const HEADING = '<h1>One</h1>';
const BOX = '<div>Two</div>';
const MOVED = '<h4>Three</h4>';
const PARAGRAPH = '<p>Four</p>';

test('the keys move an h4 up and down inside its wrapper, save, undo and stop at the ends', async (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-sibling-keys-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'src/pages'), { recursive: true });
  const file = path.join(root, 'src/pages/index.astro');
  fs.writeFileSync(file, page(HEADING, BOX, MOVED, PARAGRAPH));
  const scan = { pages: [{ name: 'index.astro', path: file, route: '/' }], components: [], layouts: [], pageFolders: [] };
  const app = await mountApp(root, { scan }, 'sibling-keys');
  context.after(app.unmount);
  const disk = () => fs.readFileSync(file, 'utf8');
  const chord = (key, target = document) => {
    const code = key === '[' ? 'BracketLeft' : 'BracketRight';
    const event = new app.window.KeyboardEvent('keydown', { key, code, ctrlKey: true, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
  };
  const wrapper = nodeAt([0]).children.find((node) => node.name === 'div');
  const selected = () => __panels.StructurePanel.selectedId;
  const movedIndex = wrapper.children.findIndex((node) => node.name === 'h4');
  await select(app, [0, nodeAt([0]).children.indexOf(wrapper), movedIndex]);
  const id = selected();

  await gesture(app, () => chord(']'));
  assert.equal(disk(), page(HEADING, BOX, PARAGRAPH, MOVED));
  assert.equal(selected(), id, 'the moved element stays selected, so the next press moves it again');
  await gesture(app, () => chord(']'));
  assert.equal(disk(), page(HEADING, BOX, PARAGRAPH, MOVED), 'the last one stays, and never leaves the wrapper');

  // Three quick presses, none waiting for the save before it.
  await app.act(() => chord('['));
  await app.act(() => chord('['));
  await gesture(app, () => chord('['));
  assert.equal(disk(), page(MOVED, HEADING, BOX, PARAGRAPH));
  await gesture(app, () => chord('['));
  assert.equal(disk(), page(MOVED, HEADING, BOX, PARAGRAPH), 'the first one stays');
  await undo(app);
  assert.equal(disk(), page(HEADING, MOVED, BOX, PARAGRAPH), 'one undo takes back one step');

  const field = document.createElement('input');
  document.body.append(field);
  context.after(() => field.remove());
  await gesture(app, () => chord(']', field));
  assert.equal(disk(), page(HEADING, MOVED, BOX, PARAGRAPH), 'typed in a field, the keys are the field’s');
});

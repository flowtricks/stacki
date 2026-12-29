// Goal: a page edit re-renders the panels that show what it changed, and no other. Every editor panel used to render
// on every page edit, several times per edit (the gesture, the save starting, the reply), 300 to 600 ms at 6x CPU
// throttling on a large page (docs/perf/edit-latency.md, "Panel redraws"); a panel that renders again for nothing is
// how that comes back, one prop at a time.
// Method: the real App in jsdom over the gesture harness's bridge (test/helpers/appGestures.js), every panel stubbed by
// a component that counts its renders, with the inspector's own hold on its hidden tab (`keptTabs: 'held'`). Each
// representative edit (a style write, a text edit, a class added, a duplicate, a reorder, a delete, a prop in the
// Settings tab) runs through the panel callback a person's gesture reaches, then its save, and the file is read back
// so the edit is known to have happened; the renders of each panel during it are compared with the panels that show
// the page. A panel showing the page renders once per edit: for the gesture's model. The save's reply parses to the
// same tree (src/editor/shownTree.ts), which the panels keep.
// The hidden inspector tab renders not at all, and catches up once when it is shown again.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { gesture, mountApp, nodeAt, select, tick } = require('../../helpers/appGestures.js');

const PAGE = ['<main>', '  <h1 class="title">Heading</h1>', '  <p>Alpha</p>', '  <p>Bravo</p>', '  <p>Charlie</p>', '</main>', ''].join('\n');

// The panels that show the page, and how often each may render per edit: once, for the gesture's model. The canvas
// (PreviewPane) also follows the editor's other state (the save's progress, the overlays) and is not memoised.
const STYLE_TAB = { StructurePanel: 1, StylePanel: 1, PreviewPane: 3 };
const SETTINGS_TAB = { StructurePanel: 1, PropsPanel: 1, PreviewPane: 3 };
// A text edit's field shows the element's content as the file holds it, which is known once the file is written.
const SETTINGS_TAB_TEXT = { ...SETTINGS_TAB, PropsPanel: 2 };

// The Style panel waits for the canvas to report the selected element's rendered classes (AppPanes.tsx,
// useRenderedClassesKnown), and the canvas is a stub here. The test sends that report, as the canvas does once it has
// drawn the selection, so a new selection's chips settle before an edit is measured, not during it.
function renderedClassesOf(node) {
  const attribute = node?.props?.['class'];
  return attribute?.type === 'string' ? attribute.value.split(/\s+/).filter((name) => name.length > 0) : [];
}

// An element the canvas never reports is taken to have no classes after 600 ms (RENDERED_CLASSES_WAIT_MS in AppPanes.tsx,
// and the same wait in appPageOps.ts), which renders the Style panel once more. That render is the clock's, not the edit's:
// on a busy machine a duplicate and its save outlast the wait, and it was counted against the edit. The canvas here always
// reports, through `settle`, so the wait never has to run out: its timer is put past the end of the test, and the app clears it.
const RENDERED_CLASSES_WAIT_MS = 600;
const PAST_THE_TEST_MS = 3_600_000;

function holdRenderedClassesWait(context) {
  const setTimeoutReal = global.setTimeout;
  global.setTimeout = (run, delayMs, ...values) => setTimeoutReal(run, delayMs === RENDERED_CLASSES_WAIT_MS ? PAST_THE_TEST_MS : delayMs, ...values);
  context.after(() => {
    global.setTimeout = setTimeoutReal;
  });
}

async function settle(app) {
  await app.act(async () => {
    __panels.PreviewPane.onSelectedClasses(renderedClassesOf(__panels.StylePanel.node));
  });
  assert.equal(__panels.StylePanel.renderedClassesKnown, true, "the Style panel knows the selection's classes");
}

// Which panels rendered while `run` ran, how many times, and which props each render changed (for the failure message).
async function rendersDuring(app, run) {
  const before = { ...global.__renders };
  const changed = {};
  const previous = { ...global.__panels };
  global.__panelLog = (name, props) => {
    const last = previous[name] ?? {};
    const keys = Object.keys(props).filter((key) => props[key] !== last[key]);
    changed[name] = [...(changed[name] ?? []), keys.join(',')];
    previous[name] = props;
  };
  try {
    await gesture(app, run);
    await app.act(() => tick());
  } finally {
    global.__panelLog = undefined;
  }
  const rendered = {};
  for (const [name, count] of Object.entries(global.__renders)) {
    const added = count - (before[name] ?? 0);
    if (added > 0) {
      rendered[name] = added;
    }
  }
  return { rendered, changed };
}

// Fails on any panel outside `bounds`, and on one that rendered more often than its bound there.
function assertOnly({ rendered, changed }, bounds, what) {
  const detail = `${JSON.stringify(rendered)}; props changed per render: ${JSON.stringify(changed)}`;
  const unrelated = Object.keys(rendered).filter((name) => bounds[name] === undefined);
  assert.deepEqual(unrelated, [], `${what}: no unrelated panel renders (${detail})`);
  for (const [name, max] of Object.entries(bounds)) {
    assert.ok((rendered[name] ?? 0) <= max, `${what}: ${name} renders at most ${max} times (${detail})`);
  }
}

async function showTab(app, tab) {
  const button = document.querySelector(`[data-right-tab="${tab}"]`);
  assert.ok(button, `the ${tab} tab is drawn`);
  const before = { ...global.__renders };
  await app.act(async () => {
    button.dispatchEvent(new app.window.MouseEvent('click', { bubbles: true }));
    await tick();
  });
  const panel = tab === 'style' ? 'StylePanel' : 'PropsPanel';
  return (global.__renders[panel] ?? 0) - (before[panel] ?? 0);
}

test('a page edit re-renders only the panels that show it', async (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-panel-redraws-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'src/pages'), { recursive: true });
  const file = path.join(root, 'src/pages/index.astro');
  fs.writeFileSync(file, PAGE);
  const read = () => fs.readFileSync(file, 'utf8');
  const scan = { pages: [{ name: 'index.astro', path: file, route: '/' }], components: [], layouts: [], pageFolders: [] };
  holdRenderedClassesWait(context);
  const app = await mountApp(root, { scan }, 'panel-redraws', { keptTabs: 'held' });
  context.after(app.unmount);
  await select(app, [0, 1]);
  await settle(app);

  const style = await rendersDuring(app, () => __panels.StylePanel.onSetInlineStyle(nodeAt([0, 1]).id, { type: 'string', value: 'color: red' }));
  assert.match(read(), /<p style="color: red">Alpha<\/p>/, 'the style is written');
  assertOnly(style, STYLE_TAB, 'a style write');
  assert.equal(style.rendered['PropsPanel'], undefined, 'the hidden Settings tab does not render');

  const added = await rendersDuring(app, () => __panels.StylePanel.onAddClass('lead', 'end', nodeAt([0, 1]).id));
  assert.match(read(), /class="lead"/, 'the class is written');
  assertOnly(added, STYLE_TAB, 'a class added');

  const duplicate = await rendersDuring(app, () => __panels.StructurePanel.onDuplicateNode(nodeAt([0, 2]).id));
  assert.equal(read().match(/<p>Bravo<\/p>/g)?.length, 2, 'the paragraph is duplicated');
  assertOnly(duplicate, STYLE_TAB, 'a duplicate');
  await settle(app);

  const reorder = await rendersDuring(app, () => __panels.StructurePanel.onMoveNode(nodeAt([0, 4]).id, { parentId: nodeAt([0]).id, index: 0 }));
  assert.match(read(), /<main>\s*<p>Charlie<\/p>/, 'the paragraph is moved first');
  assertOnly(reorder, STYLE_TAB, 'a reorder');

  await select(app, [0, 3]);
  await settle(app);
  const removed = await rendersDuring(app, () => __panels.StructurePanel.onRemoveNode(nodeAt([0, 3]).id));
  assert.equal(read().match(/<p>Bravo<\/p>/g)?.length, 1, 'one copy is deleted');
  assertOnly(removed, STYLE_TAB, 'a delete');
  await settle(app);

  // The Settings tab catches up once when shown, and from then on the hidden Style panel is the one held. Its
  // handlers are the shown panel's: a hidden tab is never pressed, so it is never asked to act for an old selection.
  await select(app, [0, 2]);
  await settle(app);
  assert.equal(await showTab(app, 'settings'), 1, 'the Settings panel renders once when shown');
  const prop = await rendersDuring(app, () => __panels.PropsPanel.onSetProp('title', { type: 'string', value: 'Hint' }, true));
  assert.match(read(), /title="Hint"/, 'the prop is written');
  assertOnly(prop, SETTINGS_TAB, 'a prop edit in Settings');
  const text = await rendersDuring(app, () => __panels.PropsPanel.onSetContent('Alpha two'));
  assert.match(read(), /title="Hint">Alpha two<\/p>/, 'the text is written');
  assertOnly(text, SETTINGS_TAB_TEXT, 'a text edit');
  assert.equal(prop.rendered['StylePanel'], undefined, 'the hidden Style tab does not render');
  assert.equal(await showTab(app, 'style'), 1, 'the Style panel catches up once when shown');
});

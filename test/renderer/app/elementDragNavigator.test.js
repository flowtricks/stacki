// Goal: while a tile is dragged from the Add elements panel the Navigator is drawn over the panel, for a role
// that has the Navigator. A tile dropped in it that is really inserted leaves the Navigator as the left panel, the
// very same one (its scroll position and folded rows do not start over); any other end gives the panel back. And the
// panel is a rail tab of its own: its button opens on ⌥E, sits first in the default order, and a session reopens it.
// Methodology: walk the pure state machine through every transition for both roles, and read the rail's pure tables.
// Then the wiring: the real App with the real panel and the real Navigator in jsdom over a fixture page
// (test/helpers/appGestures.js), driven by the drag events a browser sends to a tile and to a Navigator gap. Every
// picture of the left panel between the drop and the end of the drag is recorded, so a flash of the panel shows.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { mountApp, tick } = require('../../helpers/appGestures.js');
const { waitFor } = require('../../helpers/waitFor.js');
const { sourceSpecifier } = require('../../helpers/sources.js');
const loadRenderer = require('../../helpers/rendererModule');
const machine = loadRenderer('src/app/state/elementDragNavigator.ts');
const shortcuts = loadRenderer('src/app/railShortcuts.ts');
const { DEFAULT_RAIL_ORDER } = loadRenderer('src/app/railDefaults.ts');
const { resolveRailOrder } = loadRenderer('src/app/railOrder.ts');
const { seededLeftTabOf } = loadRenderer('src/app/model/seededLeftTab.ts');

const { ELEMENT_DRAG_IDLE, nextElementDragState, navigatorShown } = machine;

test('a drag shows the Navigator over the panel and its end takes it away', () => {
  assert.equal(navigatorShown(ELEMENT_DRAG_IDLE), false, 'nothing is shown before a drag');
  const dragging = nextElementDragState(ELEMENT_DRAG_IDLE, { kind: 'start', navigator: 'allowed' });
  assert.deepEqual(dragging, { kind: 'dragging', navigator: 'overlay' });
  assert.equal(navigatorShown(dragging), true);
  assert.equal(nextElementDragState(dragging, { kind: 'start', navigator: 'allowed' }), dragging, 'a repeated start changes nothing');
  assert.equal(nextElementDragState(dragging, { kind: 'end' }), ELEMENT_DRAG_IDLE, 'the end restores the panel');
  assert.equal(nextElementDragState(ELEMENT_DRAG_IDLE, { kind: 'end' }), ELEMENT_DRAG_IDLE, 'a stray end is harmless');
});

test('a role without the Navigator drags without it', () => {
  const dragging = nextElementDragState(ELEMENT_DRAG_IDLE, { kind: 'start', navigator: 'denied' });
  assert.deepEqual(dragging, { kind: 'dragging', navigator: 'none' });
  assert.equal(navigatorShown(dragging), false);
  assert.equal(nextElementDragState(dragging, { kind: 'end' }), ELEMENT_DRAG_IDLE);
});

test('a tile inserted from the Navigator keeps it through the end of the drag, then switches', () => {
  const dragging = nextElementDragState(ELEMENT_DRAG_IDLE, { kind: 'start', navigator: 'allowed' });
  const landed = nextElementDragState(dragging, { kind: 'inserted' });
  assert.deepEqual(landed, { kind: 'landed' }, 'the switch waits: it would take the dragged tile out of the page');
  assert.equal(navigatorShown(landed), true);
  assert.equal(nextElementDragState(landed, { kind: 'inserted' }), landed);
  const arrived = nextElementDragState(landed, { kind: 'end' });
  assert.deepEqual(arrived, { kind: 'arrived' });
  assert.equal(navigatorShown(arrived), true, 'no frame without the Navigator before the switch');
  assert.equal(nextElementDragState(arrived, { kind: 'end' }), arrived, 'the tile and the window both report the end');
  assert.equal(nextElementDragState(arrived, { kind: 'switched' }), ELEMENT_DRAG_IDLE);
  assert.deepEqual(nextElementDragState(landed, { kind: 'start', navigator: 'allowed' }), dragging, 'a new drag starts over when an end was lost');
});

test('an insert that finishes after the drag switches then, and one without the Navigator never does', () => {
  assert.deepEqual(nextElementDragState(ELEMENT_DRAG_IDLE, { kind: 'inserted' }), { kind: 'arrived' });
  const denied = nextElementDragState(ELEMENT_DRAG_IDLE, { kind: 'start', navigator: 'denied' });
  assert.equal(nextElementDragState(denied, { kind: 'inserted' }), denied);
});

test('Add elements opens on ⌥E, first in the rail, and a session reopens it', () => {
  const press = (key, init = {}) =>
    shortcuts.railActionOf({ altKey: false, shiftKey: false, metaKey: false, ctrlKey: false, key, code: `Key${key.toUpperCase()}`, ...init });
  assert.equal(press('e', { altKey: true })?.action, 'elements');
  assert.equal(press('a')?.action, undefined, 'the plain letter it had opens nothing');
  assert.equal(press('e', { metaKey: true }), undefined, '⌘E is the insert palette');
  assert.equal(shortcuts.shortcutOf('elements'), 'Alt+E');
  assert.equal(DEFAULT_RAIL_ORDER.top[0], 'elements', 'at the top of the rail, as in Webflow');
  // A person who arranged the rail before the panel existed gets it at its default place, without losing their order.
  const stored = { top: ['navigator', 'pages'], bottom: ['ai'], settings: [] };
  const resolved = resolveRailOrder(DEFAULT_RAIL_ORDER, stored);
  assert.equal(resolved.top[0], 'elements');
  assert.ok(resolved.top.indexOf('navigator') < resolved.top.indexOf('pages'), 'the stored order of the rest holds');
  assert.deepEqual(seededLeftTabOf('elements'), { tab: 'elements', showInstructions: false });
});

const PAGE = '<main><p>One</p><p>Two</p></main>\n';

// The app on a one-page project with the Add elements panel open.
// `build` names the bundle: one with stubs of its own must not be another's, which `require` still holds.
async function openElements(context, { build = 'element-drag', ...options } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-element-drag-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'src/pages'), { recursive: true });
  const file = path.join(root, 'src/pages/index.astro');
  fs.writeFileSync(file, PAGE);
  const scan = { pages: [{ name: 'index.astro', path: file, route: '/' }], pageFolders: [], layouts: [], components: [] };
  const app = await mountApp(root, { scan }, build, { realPanels: ['StructurePanel', 'StructureTree'], ...options });
  context.after(app.unmount);
  await app.act(async () => {
    document.querySelector('[data-rail-id="elements"]').click();
    await tick();
  });
  assert.deepEqual(shown(), { tab: 'elements', panel: true, navigator: false });
  return { app, file };
}

function shown() {
  return {
    tab: document.querySelector('.rail-btn[aria-pressed="true"]')?.getAttribute('data-rail-id'),
    panel: document.querySelector('.add-elements') !== null,
    navigator: document.querySelector('.panel.left .navigator') !== null,
  };
}

// One drag, as the browser reports it: every event of it carries the same DataTransfer.
function dragOf(app, tileId) {
  const held = new Map();
  const dataTransfer = {
    effectAllowed: 'all',
    dropEffect: 'none',
    get types() {
      return [...held.keys()];
    },
    setData: (type, value) => held.set(type, value),
    getData: (type) => held.get(type) ?? '',
  };
  const tile = document.querySelector(`[data-tile-id="${tileId}"]`);
  assert.ok(tile, `the ${tileId} tile is drawn`);
  const send = (target, type) =>
    app.act(async () => {
      const event = new app.window.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
      target.dispatchEvent(event);
      await tick();
    });
  return {
    dataTransfer,
    start: () => send(tile, 'dragstart'),
    over: (target) => send(target, 'dragover'),
    drop: (target) => send(target, 'drop'),
    end: () => send(tile, 'dragend'),
  };
}

function gapIn(name, index) {
  const row = [...document.querySelectorAll('[data-node-id]')].find((candidate) => candidate.textContent.trim().startsWith(name));
  assert.ok(row, `a row for ${name}`);
  const gap = document.querySelector(`.nav-gap[data-drop-parent="${row.getAttribute('data-node-id')}"][data-drop-index="${index}"]`);
  assert.ok(gap, `a gap at ${index} in ${name}`);
  return gap;
}

// Each different picture of the left panel, in order, from here on.
function recordPictures(app, context) {
  const pictures = [shown()];
  const observer = new app.window.MutationObserver(() => {
    const picture = shown();
    if (JSON.stringify(picture) !== JSON.stringify(pictures.at(-1))) {
      pictures.push(picture);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true });
  context.after(() => observer.disconnect());
  return pictures;
}

const written = (file, text) =>
  waitFor({ what: `the page holds ${text}`, read: () => fs.readFileSync(file, 'utf8'), until: (source) => source.includes(text) });

for (const [tileId, markup] of [
  ['tag:section', '<section'],
  ['astro:image', '<Image'],
  ['astro:loop', '.map('],
]) {
  test(`the ${tileId} tile dropped in the Navigator leaves the Navigator open, with the new element selected`, async (context) => {
    const { app, file } = await openElements(context);
    const drag = dragOf(app, tileId);
    await drag.start();
    assert.deepEqual(shown(), { tab: 'elements', panel: true, navigator: true });
    const navigator = document.querySelector('.navigator');
    const pictures = recordPictures(app, context);
    await drag.over(gapIn('main', 1));
    await drag.drop(gapIn('main', 1));
    await drag.end();
    assert.deepEqual(shown(), { tab: 'navigator', panel: false, navigator: true });
    assert.equal(document.querySelector('.navigator'), navigator, 'the same Navigator, not a new one that starts over');
    assert.ok(
      pictures.every((picture) => picture.navigator),
      `the Navigator is in every picture: ${JSON.stringify(pictures)}`,
    );
    await app.act(() => written(file, markup));
    const selected = document.querySelector('.navigator [data-node-id].selected');
    assert.ok(selected, 'a row is selected');
    assert.equal(document.querySelectorAll('.navigator [data-node-id].selected').length, 1);
  });
}

test('a drag that inserts nothing gives the panel back', async (context) => {
  const { app, file } = await openElements(context);
  const back = { tab: 'elements', panel: true, navigator: false };
  // Escape and a release over nothing are the same to the page: the drag ends without a drop.
  const abandoned = dragOf(app, 'tag:section');
  await abandoned.start();
  await abandoned.over(gapIn('main', 1));
  await abandoned.end();
  assert.deepEqual(shown(), back, 'abandoned');
  // A payload the Navigator cannot read is refused at the drop.
  const unread = dragOf(app, 'tag:section');
  await unread.start();
  unread.dataTransfer.setData('avb/insert', '{"type":"element","tag":"not a tag"}');
  await unread.drop(gapIn('main', 1));
  await unread.end();
  assert.deepEqual(shown(), back, 'refused');
  assert.equal(fs.readFileSync(file, 'utf8'), PAGE);
  assert.deepEqual(app.calls.edits, []);
});

test('an insert the page does not take gives the panel back', async (context) => {
  // A role that may not insert: the drop reaches the insert, which refuses it with a toast.
  const stubs = {
    'src/lib/editorGate.ts': () => ({ contents: "export const editingOffFor = () => 'Writer';", loader: 'ts' }),
  };
  const { app, file } = await openElements(context, { build: 'element-drag-refused', stubs });
  const drag = dragOf(app, 'tag:section');
  await drag.start();
  await drag.drop(gapIn('main', 1));
  await drag.end();
  assert.deepEqual(shown(), { tab: 'elements', panel: true, navigator: false });
  assert.equal(fs.readFileSync(file, 'utf8'), PAGE);
});

test('a click on a tile and a drop on the canvas insert and stay on Add elements', async (context) => {
  const { app, file } = await openElements(context);
  const here = { tab: 'elements', panel: true, navigator: false };
  await app.act(async () => {
    document.querySelector('[data-tile-id="tag:article"]').click();
    await tick();
  });
  await app.act(() => written(file, '<article'));
  assert.deepEqual(shown(), here, 'after a click');
  const drag = dragOf(app, 'tag:section');
  await drag.start();
  const box = { x: 0, y: 0, w: 300, h: 40 };
  const levels = [{ path: '', box, content: box, flow: 'column', children: [{ path: '0', box }] }];
  const point = { source: 'native', x: 150, y: 39, outside: false };
  await app.act(async () => {
    __panels.PreviewPane.onCanvasDrag({ kind: 'drag-over', ...point, levels, dragged: [] }, () => undefined);
    __panels.PreviewPane.onCanvasDrag({ kind: 'drag-end', ...point }, () => undefined);
    await tick();
  });
  await drag.end();
  await app.act(() => written(file, '<section'));
  assert.deepEqual(shown(), here, 'after a canvas drop');
});

test('a role without the Navigator drags without it and stays on Add elements', async (context) => {
  const contents = `import { ADMIN_VIEW } from ${sourceSpecifier('shared/properties/projectRoles.ts')};
    const role = { ...ADMIN_VIEW, id: 'writer', name: 'Writer', isAdmin: false, features: new Set([...ADMIN_VIEW.features].filter((feature) => feature !== 'panel:navigator')) };
    export const useCurrentRole = () => role;
    export const useActualRole = () => role;`;
  const { app } = await openElements(context, { build: 'element-drag-role', stubs: { 'src/lib/useCurrentRole.ts': () => ({ contents, loader: 'ts' }) } });
  const drag = dragOf(app, 'tag:section');
  await drag.start();
  assert.deepEqual(shown(), { tab: 'elements', panel: true, navigator: false });
  await drag.end();
  assert.deepEqual(shown(), { tab: 'elements', panel: true, navigator: false });
});

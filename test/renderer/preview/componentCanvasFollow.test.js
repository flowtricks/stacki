// Goal: selecting another frame on the component canvas changes everything that speaks of the selection in ONE paint.
// The canvas state (the selected frame, its scope, what is picked) used to follow the editor's selection in an effect:
// the editor's outline and the Settings panel moved first and Frame settings a commit later, and the panel's fields,
// keyed by frame and scope, mounted twice. Recorded in the running app, that was the flicker the owner saw. The state
// now follows during render, so a selection change is one commit, and Frame settings keeps its elements and changes
// only their words.
//
// Method: the real hook (useDesktopComponentCanvas.ts useFrameFollowsEditor) and the real Frame settings panel
// (ComponentCanvasPanel.tsx), bundled as the app bundles them, render in jsdom over a canvas page parsed by the app's
// own parser. A harness stands in for the shell: it holds the editor's selection and the canvas state. Each commit
// records what the DOM says (useLayoutEffect, before paint) and a MutationObserver records every element removed, so a
// transient state or a remount between the old frame and the new one is caught. Selections cover an instance, a frame
// box and a group box; the negative space is a selection that names nothing on the canvas. Frame settings' Apply to
// (This frame, or All frames at the selected box's depth), its writes, the orange and blue labels, Layout on every box,
// and no frame settings for the component itself are driven through the same exports.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');
const { waitFor } = require('../../helpers/waitFor.js');
const { parsePage } = require('#dist/electron/parse/astroParser.js');
const { CANVAS_LIMITS: LIMITS } = require('#dist/shared/properties/componentCanvas.js');

const directory = repoPath('node_modules/.stacki-test/component-canvas-follow');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'component-canvas-follow.cjs');
buildSync({
  stdin: {
    contents: [
      "export { useFrameFollowsEditor, frameSettingChange, resetChange, valuesChange, rootClassesChange, withSettings, arrangementChange, arrangementShown, resizeReach, groupSizeTarget } from './src/app/state/useDesktopComponentCanvas';",
      "export { frameLayoutTargets } from './src/features/preview/componentCanvas/ComponentCanvasPanel';",
      "export { frameSettingsShown } from './src/features/preview/componentCanvas/componentCanvasSession';",
      "export { boxPlaces, heldBoxes, levelFrames, levelScope, startingBoxScope } from './src/features/preview/componentCanvas/canvasGroups';",
      "export { rootSettings } from './src/app/shell/canvasFrameSettings';",
      "export { ComponentCanvasPanel } from './src/features/preview/componentCanvas/ComponentCanvasPanel';",
      "export { noteComponentCanvas } from './src/features/preview/componentCanvas/componentCanvasSession';",
      "export { buildCanvasLayout } from './src/features/preview/componentCanvas/canvasModel';",
      "export { groupFrames, canvasLevels, layoutTargets, rootLayoutTargets } from './src/features/preview/componentCanvas/canvasGroups';",
      "export { sectionScopes } from './src/features/preview/componentCanvas/CanvasScopeControl';",
      "export { resolveFrame, scopeHolds, sharedOverrides } from './shared/properties/componentCanvas';",
      "export { canvasPageSource, canvasTreeOf } from './src/features/preview/componentCanvas/canvasPage';",
      "export { nodeAtPath } from './src/editor/editorTree';",
      "export { parseComponentCanvasSource, serializeComponentCanvas } from './shared/properties/componentCanvas';",
      "export { toEditorPageState } from './src/editor/pageState';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});

const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
for (const name of [
  'Node',
  'Element',
  'HTMLElement',
  'HTMLInputElement',
  'MutationObserver',
  'DOMRect',
  'Window',
  'KeyboardEvent',
  'MouseEvent',
  'PointerEvent',
  'FocusEvent',
]) {
  global[name] = dom.window[name];
}
global.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
global.ResizeObserver = dom.window.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
installPopupDOM(dom.window);
const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = React;
const canvas = require(output);

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const BUTTON = 'src/components/Button.astro';
// Past the segmented control's hover delay (SegmentedControl.tsx), by which its tip is up.
const TOOLTIP_WAIT_MS = 650;
const component = {
  file: BUTTON,
  name: 'Button',
  schema: [
    { name: 'variant', type: 'enum', optional: true, options: ['main', 'play'], default: 'main' },
    { name: 'emphasis', type: 'enum', optional: true, options: ['primary', 'secondary'], default: 'primary' },
  ],
};

// The canvas page as the app writes and parses it, and the canvas state opened on its first frame.
function openCanvas() {
  const layout = canvas.buildCanvasLayout(component, { split: ['variant', 'emphasis'] });
  const items = (list, depth = 0) => {
    assert.ok(depth <= LIMITS.splitPropsMax, 'groups nest no deeper than the split');
    return list.map((item) =>
      item.kind === 'frame'
        ? { kind: 'frame', key: item.key, caption: item.key }
        : { kind: 'group', key: item.key, header: item.key, children: items(item.children, depth + 1) },
    );
  };
  const source = canvas.canvasPageSource({
    id: ID,
    component: BUTTON,
    fallbackText: 'Button',
    theme: 'dark',
    snapshot: {
      catalog: [{ file: BUTTON, name: 'Button', props: ['variant', 'emphasis'], slots: [], slotText: false }],
      config: { version: 1, components: {} },
      missingAssets: [],
    },
    groups: items(canvas.groupFrames(layout.frames)),
    frames: layout.frames.map((frame) => ({ ...frame, label: frame.key, width: 'hug', height: 'hug', background: undefined })),
  });
  const parsed = parsePage(source);
  assert.equal(parsed.editable, true);
  const model = canvas.toEditorPageState({ editable: true, ...parsed, source }).model ?? parsed.model;
  const tree = canvas.canvasTreeOf(model.nodes);
  const first = tree.instances[0];
  const state = {
    kind: 'open',
    id: ID,
    component,
    settings: { version: 1, components: {} },
    layout,
    frame: first.key,
    scopes: { props: first.key, frame: first.key },
    rootScope: '*component',
    scale: 1,
    framePanel: 'shown',
    defaults: {},
    instances: tree.instances,
    boxes: tree.boxes,
    root: tree.root,
    subject: 'frame',
    picked: { kind: 'component' },
    resizing: undefined,
  };
  return { model, tree, state };
}

const noop = () => undefined;
const control = {
  setScope: noop,
  edit: noop,
  hideFramePanel: noop,
  showFramePanel: noop,
  coverRight: noop,
  zoom: noop,
  setSplit: noop,
  setArrangement: noop,
  editValues: noop,
  editRootClasses: noop,
};

test('a selection change reaches Frame settings in the same commit, with no element of it replaced', async (context) => {
  const { model, tree, state: opened } = openCanvas();
  const idAt = (path) => canvas.nodeAtPath(model.nodes, path.split('.').map(Number))?.id;
  const pathOf = new Map();
  // Every node's path, by an explicit stack: no recursion needs a depth bound.
  const pending = model.nodes.map((node, index) => ({ node, path: String(index) }));
  for (let step = 0; step < 10_000 && pending.length > 0; step += 1) {
    const { node, path } = pending.pop();
    pathOf.set(node.id, path);
    pending.push(...(node.children ?? []).map((child, index) => ({ node: child, path: `${path}.${index}` })));
  }
  const commits = [];
  let select;
  function Harness() {
    const [selectedId, setSelectedId] = React.useState(idAt(opened.instances[0].path));
    const [state, setState] = React.useState(opened);
    select = setSelectedId;
    canvas.noteComponentCanvas(state);
    canvas.useFrameFollowsEditor(state, { editStack: [{}], pathFor: (id) => pathOf.get(id), selectedId, model, setSelectedId }, setState);
    const panel = React.useRef(null);
    React.useLayoutEffect(() => {
      commits.push({
        selection: pathOf.get(selectedId),
        frame: state.frame,
        picked: state.picked.kind,
        scope: state.scopes.props,
        shared: state.scopes.frame,
        text: panel.current?.textContent ?? '',
      });
    });
    return React.createElement('div', { ref: panel }, React.createElement(canvas.ComponentCanvasPanel, { canvas: control, state }));
  }
  const host = document.getElementById('root');
  const root = createRoot(host);
  context.after(() => act(async () => root.unmount()));
  await act(async () => root.render(React.createElement(Harness)));
  const removed = [];
  const observer = new MutationObserver((records) =>
    records.forEach((record) => record.removedNodes.forEach((node) => node.nodeType === 1 && removed.push(node.className))),
  );
  observer.observe(host, { childList: true, subtree: true });
  const section = host.querySelector('.component-canvas-section');
  const steps = [
    { name: 'another frame’s instance', path: tree.instances[1].path, frame: tree.instances[1].key, picked: 'component', scope: tree.instances[1].key },
    {
      name: 'a frame box',
      path: tree.boxes.find((box) => box.kind === 'frame' && box.key === tree.instances[2].key).path,
      frame: tree.instances[2].key,
      picked: 'box',
      scope: tree.instances[2].key,
    },
    {
      name: 'a group box',
      path: tree.boxes.find((box) => box.kind === 'group' && box.key === 'variant=main').path,
      frame: tree.instances[0].key,
      picked: 'group',
      scope: 'variant=main',
    },
  ];
  for (const step of steps) {
    const before = commits.length;
    await act(async () => select(idAt(step.path)));
    const after = commits.slice(before);
    assert.ok(after.length > 0, `${step.name}: a commit`);
    // The follow is also queued after the commit (so a rebase cannot drop it); it gives back the same state, so any
    // commit after the first says exactly what the first did.
    assert.ok(
      after.every((later) => JSON.stringify(later) === JSON.stringify(after[0])),
      `${step.name}: the first commit already says it all, not the selection first and the canvas a commit later`,
    );
    const [commit] = after;
    assert.equal(commit.selection, step.path);
    assert.equal(commit.frame, step.frame, `${step.name}: the frame follows in that commit`);
    assert.equal(commit.picked, step.picked);
    assert.equal(commit.scope, step.scope);
    // Frame settings starts at All frames, every box at the selected one's depth (a frame's look is the canvas's, This
    // frame the override): on this even canvas that is every frame for a frame's box, and both groups for a group's.
    // The preview values start at the frame, or the group selected.
    assert.equal(commit.shared, '', `${step.name}: Frame settings’ one scope starts at All frames`);
  }
  observer.disconnect();
  assert.equal(host.querySelector('.component-canvas-section'), section, 'Frame settings keeps its section: it changes words, it is not mounted again');
  assert.deepEqual(
    removed.filter((name) => /component-canvas-(section|panel|length|color)|props-field/.test(String(name))),
    [],
    'no field of Frame settings is removed and drawn again',
  );
  // The negative space: a selection the canvas has no box or instance for changes nothing of the canvas's.
  const held = commits.at(-1);
  await act(async () => select(undefined));
  assert.equal(commits.at(-1).frame, held.frame);
  assert.equal(commits.at(-1).scope, held.scope);
  canvas.noteComponentCanvas({ kind: 'idle' });
});

// The owner's report: with All frames chosen, pressing Fixed did nothing. The field showed the selected frame's own
// value (a Hug an older This-frame default had stored), which wins on that frame, so the all-frames write never showed.
// The size fields now start Fixed at the frame's drawn size and write it at the scope only: the frame's own Hug survives
// and still wins there (frameSettingChange). Frames in scope that differ (one Hug, the others fixed) are said as they
// are: neither choice marked, the label orange, saying the frame keeps its own value, with a Reset that gives it this one.
test('Fixed at All frames writes from the drawn size, and frames that differ are said to be Mixed', async (context) => {
  const { state: opened } = openCanvas();
  const link = opened.layout.frames[1].key;
  const settings = { version: 1, components: { [BUTTON]: { split: ['variant', 'emphasis'], frames: { [link]: { width: 'hug' } } } } };
  const edits = [];
  const panelControl = { ...control, drawnSize: (box) => (box.key === link ? { width: 183, height: 96 } : undefined), edit: (edit) => edits.push(edit) };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  context.after(() => act(async () => root.unmount()));
  const draw = (state) => act(async () => root.render(React.createElement(canvas.ComponentCanvasPanel, { canvas: panelControl, state })));
  const base = { ...opened, settings, frame: link, scopes: { props: link, frame: '' }, picked: { kind: 'box' } };
  canvas.noteComponentCanvas(base);
  await draw(base);
  const width = () => host.querySelector('section[aria-label="Frame"]').querySelectorAll('.props-field')[0];
  const pressed = () => width().querySelector('[role="radio"][aria-checked="true"]')?.textContent;
  // A frame holds the component: not fixed, it fills its box (owner: a child offers Fill or Fixed, a parent Hug or Fixed).
  assert.equal(pressed(), 'Fill', 'nothing set at All frames: Fill');
  const fixed = [...width().querySelectorAll('[role="radio"]')].find((button) => button.textContent === 'Fixed');
  await act(async () => fixed.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  assert.deepEqual(edits, [{ kind: 'field', field: 'width', value: 183 }], 'Fixed starts at the frame’s drawn width, written to All frames');
  // A This-frame Hug chosen afterwards wins on that frame.
  const after = {
    ...base,
    settings: { ...settings, components: { [BUTTON]: { ...settings.components[BUTTON], frames: { '': { width: 183 }, [link]: { width: 'hug' } } } } },
  };
  await draw(after);
  assert.equal(pressed(), undefined, 'one frame hugs and the others are fixed: neither is marked');
  assert.equal(width().querySelector('input') ?? undefined, undefined, 'no one size to show');
  const label = width().querySelector('.prop-label');
  assert.match(label.className, /embed-editor_prop-orange/, 'frames that differ are said in orange');
  assert.match(
    label.getAttribute('data-tooltip'),
    /frames here show different values\. A value set here leaves each frame’s own value as it is\./,
    'and what a value set here does',
  );
  assert.match(
    label.getAttribute('data-tooltip'),
    /This frame has its own value\. 1 frame here keeps its own value\. Reset to give it this one\./,
    'and which, with Reset',
  );
  // Every frame fixed, at different sizes: Fixed, with the pixels left empty and saying Mixed.
  const sized = {
    ...base,
    settings: { ...settings, components: { [BUTTON]: { ...settings.components[BUTTON], frames: { '': { width: 183 }, [link]: { width: 240 } } } } },
  };
  await draw(sized);
  assert.equal(pressed(), 'Fixed');
  assert.equal(width().querySelector('input')?.value, '');
  assert.equal(width().querySelector('input')?.placeholder, 'Mixed');
  // Every frame the same: the value itself.
  const same = { ...base, settings: { ...settings, components: { [BUTTON]: { ...settings.components[BUTTON], frames: { '': { width: 183 } } } } } };
  await draw(same);
  assert.equal(pressed(), 'Fixed');
  assert.equal(width().querySelector('input')?.value, '183');
  canvas.noteComponentCanvas({ kind: 'idle' });
});

// The owner's request: the Layout choices are drawn with the Style panel's direction arrows, not words. Each segment's
// words are still its accessible name and its hover tip, and choosing one sets that arrangement.
test('Layout shows direction icons, named and tipped by their words', async (context) => {
  const { state } = openCanvas();
  const arrangements = [];
  const panelControl = { ...control, setArrangement: (_levels, next) => arrangements.push(next) };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  context.after(() => act(async () => root.unmount()));
  canvas.noteComponentCanvas(state);
  // A group selected: only a box around several frames has anything to lay out.
  const all = { ...state, picked: { kind: 'group', key: 'variant=main' }, scopes: { ...state.scopes, frame: '' } };
  await act(async () => root.render(React.createElement(canvas.ComponentCanvasPanel, { canvas: panelControl, state: all })));
  const group = host.querySelector('.component-canvas-arrangement');
  assert.equal(group.getAttribute('aria-label'), 'Layout');
  const segments = [...group.querySelectorAll('[role="radio"]')];
  assert.deepEqual(
    segments.map((segment) => segment.getAttribute('aria-label')),
    ['Row', 'Column', 'Wrap'],
  );
  for (const segment of segments) {
    assert.equal(segment.textContent, '', 'no visible words');
    assert.equal(segment.querySelectorAll('svg[aria-hidden="true"]').length, 1, 'one decorative icon');
  }
  assert.deepEqual(
    segments.map((segment) => segment.querySelector('svg').getAttribute('data-central-icon') ?? undefined),
    // The wrap icon is the direction bar's own drawing, which carries no Central name.
    ['arrowRight', 'arrowDown', undefined],
  );
  assert.equal(segments[2].querySelectorAll('svg path[opacity="0.4"]').length, 1, 'the direction bar’s wrap icon');
  assert.equal(segments[0].getAttribute('aria-checked'), 'true', 'side by side is what nobody arranged');
  await act(async () => segments[1].dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true })));
  await waitFor({
    what: 'the words as the hover tip',
    read: async () => {
      await act(async () => {});
      return document.querySelector('[role="tooltip"]')?.textContent ?? '';
    },
    until: (tip) => tip === 'Column',
  });
  await act(async () => segments[2].dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  assert.deepEqual(arrangements, ['wrap']);
  canvas.noteComponentCanvas({ kind: 'idle' });
});

// The owner's reports: "this dropdown isn't working, it just keeps switching only the selected frame", then "the all
// frames option should style all those inner children unless they have an override with the this-frame option". An
// edit at a scope reaches every frame it names except those with a value of their own, a narrower entry, which stays
// and is said in orange (componentCanvas.ts withScopeEdit). An entry of another axis that merges later (`variant=main`
// over `emphasis=primary`) is no choice for the frame, so the value still shows there. No frame outside the scope
// changes. Preview values keep their own rule: narrower ones survive a wider edit.
const STORED = (opened) => {
  const keys = opened.layout.frames.map((frame) => frame.key);
  return {
    version: 1,
    components: {
      [BUTTON]: {
        split: ['variant', 'emphasis'],
        frames: {
          'variant=main': { width: 'hug', background: 'green', props: { label: 'Main' } },
          [keys[2]]: { width: 200, height: 90, background: 'red', props: { label: 'Own' } },
        },
      },
    },
  };
};

test('every scope offered reaches the frames it counts, and each of them takes a size, Hug and a background', () => {
  const { state: opened } = openCanvas();
  const stored = STORED(opened);
  const frames = opened.layout.frames.map((frame) => frame.key);
  const shownBy = (file, key, setting) => canvas.resolveFrame(file.components[BUTTON], key)[setting];
  let weighed = 0;
  const narrower = (key, scope, setting) => {
    const from = canvas.resolveFrame(stored.components[BUTTON], key).origins.get(setting);
    return from !== undefined && from !== scope && canvas.scopeHolds(scope, from);
  };
  for (const frame of frames) {
    const selected = { ...opened, settings: stored, frame, picked: { kind: 'box' } };
    for (const scope of canvas.sectionScopes({ ...selected, scopes: { props: frame, frame } }, 'frame', (key, values) => `${key} ${values?.count ?? ''}`)) {
      const state = { ...selected, scopes: { props: frame, frame: scope.value } };
      assert.equal(scope.hint, `componentCanvas.panel.frames ${scope.frames.length}`, 'the count is the frames it reaches');
      const edits = [
        { kind: 'field', field: 'width', value: 321 },
        { kind: 'field', field: 'height', value: 123 },
        { kind: 'field', field: 'width', value: scope.value === '' ? undefined : 'hug' },
        { kind: 'background', value: 'blue' },
      ];
      for (const edit of edits) {
        const setting = edit.kind === 'field' ? edit.field : 'background';
        const next = canvas.frameSettingChange(state, edit)(stored);
        const wanted = edit.value ?? 'hug';
        for (const key of frames) {
          const kept = !scope.frames.includes(key) || narrower(key, scope.value, setting);
          const expected = kept ? shownBy(stored, key, setting) : wanted;
          assert.equal(shownBy(next, key, setting), expected, `${scope.value || 'all'} ${setting} on ${key}`);
          assert.deepEqual(canvas.resolveFrame(next.components[BUTTON], key).props, canvas.resolveFrame(stored.components[BUTTON], key).props);
        }
        assert.equal(canvas.parseComponentCanvasSource(canvas.serializeComponentCanvas(next)).ok, true);
        weighed += 1;
      }
    }
  }
  assert.ok(weighed > frames.length * 4, 'wider scopes than This frame were weighed');
});

test('a later This-frame value wins, the shared field says so, and Reset gives the whole scope one value again', () => {
  const { state: opened } = openCanvas();
  const frames = opened.layout.frames.map((frame) => frame.key);
  const scope = 'emphasis=primary';
  const primary = frames.filter((key) => canvas.scopeHolds(scope, key));
  const at = (settings, chosen, frame = primary[0]) => ({ ...opened, settings, frame, scopes: { props: frame, frame: chosen }, picked: { kind: 'box' } });
  const stored = STORED(opened);
  // A frame with its own width (frames[2], if primary) keeps it: the wider edit leaves it, and it is its override.
  const keeps = primary.filter((key) => stored.components[BUTTON].frames[key]?.width !== undefined);
  const wide = canvas.frameSettingChange(at(stored, scope), { kind: 'field', field: 'width', value: 300 })(stored);
  assert.deepEqual(canvas.sharedOverrides(wide.components[BUTTON], frames, scope, 'width'), keeps);
  assert.ok(
    primary.filter((key) => !keeps.includes(key)).every((key) => canvas.resolveFrame(wide.components[BUTTON], key).width === 300),
    'the others show it, `variant=main`’s Hug of another axis included',
  );
  const own = canvas.frameSettingChange(at(wide, primary[0]), { kind: 'field', field: 'width', value: 111 })(wide);
  assert.deepEqual(
    canvas.sharedOverrides(own.components[BUTTON], frames, scope, 'width'),
    [...new Set([primary[0], ...keeps])].sort((left, right) => frames.indexOf(left) - frames.indexOf(right)),
  );
  const reset = canvas.resetChange(at(own, scope), 'frame', 'width')(own);
  assert.ok(primary.every((key) => canvas.resolveFrame(reset.components[BUTTON], key).width === 300));
  // With nothing of its own at the scope, Reset takes what narrower entries say.
  const bare = canvas.resetChange(at(stored, ''), 'frame', 'height')(stored);
  assert.ok(frames.every((key) => canvas.resolveFrame(bare.components[BUTTON], key).height === 'hug'));
  assert.equal(bare.components[BUTTON].frames[frames[2]].width, 200, 'and only of that setting');
  // Preview values are the other choice’s: a wider value leaves a frame’s own.
  const labelled = canvas.valuesChange(at(stored, ''), '', [{ kind: 'prop', name: 'label', value: 'All' }])(stored);
  assert.deepEqual(labelled.components[BUTTON].frames[frames[2]].props, { label: 'Own' });
});

// Layout under the shared choice: every group of several whose frames are all in the set, while a group's box is
// selected. The owner's later rule: a frame whose only child is the component (a leaf) is a block and offers no Layout;
// boxes that hold other frames keep the arrows, with one always marked.
test('Layout arranges every group the chosen set holds, and a frame offers none', async (context) => {
  const { state: opened } = openCanvas();
  const tree = canvas.groupFrames(opened.layout.frames);
  const reached = (scope) => new Set(opened.layout.frames.map((frame) => frame.key).filter((key) => canvas.scopeHolds(scope, key)));
  assert.deepEqual(canvas.layoutTargets(tree, reached('')), ['variant=main', 'variant=play']);
  assert.deepEqual(canvas.layoutTargets(tree, reached('variant=play')), ['variant=play']);
  assert.deepEqual(canvas.layoutTargets(tree, reached('emphasis=primary')), [], 'no group is all primary');
  assert.deepEqual(canvas.layoutTargets(tree, reached(opened.layout.frames[0].key)), []);
  const both = canvas.arrangementChange(opened, ['variant=main', 'variant=play'], 'column')(opened.settings);
  assert.deepEqual(both.components[BUTTON].layouts, { 'variant=main': 'column', 'variant=play': 'column' });
  const calls = [];
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  context.after(() => act(async () => root.unmount()));
  const draw = (state) =>
    act(async () =>
      root.render(React.createElement(canvas.ComponentCanvasPanel, { canvas: { ...control, setArrangement: (...call) => calls.push(call) }, state })),
    );
  const dropdowns = () => host.querySelectorAll('button.dd-trigger').length;
  const box = { ...opened, picked: { kind: 'box' } };
  await draw(box);
  assert.equal(dropdowns(), 1, 'one Apply to');
  assert.deepEqual(canvas.frameLayoutTargets(box), [], 'a frame’s box has nothing to arrange');
  assert.equal(host.querySelector('section[aria-label="Layout"]') ?? undefined, undefined, 'This frame has nothing to arrange');
  // The owner's rule: a frame holds only its component, drawn as a block, so a frame selected (its component or its box)
  // offers no Layout even at All frames, which reaches every group.
  for (const picked of [{ kind: 'component' }, { kind: 'box' }]) {
    await draw({ ...opened, picked, scopes: { ...opened.scopes, frame: '' } });
    assert.equal(host.querySelector('section[aria-label="Layout"]') ?? undefined, undefined, `a frame selected by its ${picked.kind} has nothing to arrange`);
  }
  const mixed = { version: 1, components: { [BUTTON]: { layouts: { 'variant=main': 'column' } } } };
  await draw({ ...opened, settings: mixed, picked: { kind: 'group', key: 'variant=main' }, scopes: { ...opened.scopes, frame: '' } });
  assert.equal(dropdowns(), 1);
  const section = host.querySelector('section[aria-label="Layout"]');
  const checked = [...section.querySelectorAll('[role="radio"][aria-checked="true"]')].map((radio) => radio.getAttribute('aria-label'));
  assert.deepEqual(checked, ['Column'], 'groups arranged differently still mark one choice: the first group’s');
  assert.equal(section.querySelector('.component-canvas-changed') ?? undefined, undefined, 'no dot beside the heading');
  const label = section.querySelector('.component-canvas-heading-title .prop-label');
  assert.equal(label.textContent, 'Layout');
  assert.ok(label.classList.contains('embed-editor_prop-orange'), 'the Layout label itself is the Style panel’s orange while the groups differ');
  await act(async () => section.querySelectorAll('[role="radio"]')[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  assert.deepEqual(calls, [[['variant=main', 'variant=play'], 'row']]);
  // The marked choice is only the first group's: pressing it gives it to the groups that differ too.
  await act(async () => section.querySelectorAll('[role="radio"]')[1].dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  assert.deepEqual(calls.at(-1), [['variant=main', 'variant=play'], 'column']);
  // Chosen and the same everywhere: the label is the blue set label, never a dot.
  const chosen = { version: 1, components: { [BUTTON]: { layouts: { 'variant=main': 'column', 'variant=play': 'column' } } } };
  await draw({ ...opened, settings: chosen, picked: { kind: 'group', key: 'variant=main' }, scopes: { ...opened.scopes, frame: '' } });
  const set = host.querySelector('section[aria-label="Layout"] .component-canvas-heading-title .prop-label');
  assert.ok(set.classList.contains('set'), 'a Layout chosen here is the blue label');
  assert.ok(!set.classList.contains('embed-editor_prop-orange'));
});

// The canvas root's settings always start at this component; every component's is only ever the person's own pick,
// which holds while the canvas is open.
test('the canvas root’s settings start at This component, and a picked All components holds', async (context) => {
  const { model, tree, state: opened } = openCanvas();
  const rootPath = tree.root;
  const rootId = canvas.nodeAtPath(model.nodes, rootPath.split('.').map(Number)).id;
  const frameId = canvas.nodeAtPath(model.nodes, tree.instances[1].path.split('.').map(Number)).id;
  const held = {};
  function Harness({ initial }) {
    const [selectedId, setSelectedId] = React.useState(undefined);
    const [state, setState] = React.useState(initial);
    Object.assign(held, { state, setState, select: setSelectedId });
    canvas.noteComponentCanvas(state);
    const pathFor = (id) => (id === rootId ? rootPath : id === frameId ? tree.instances[1].path : undefined);
    canvas.useFrameFollowsEditor(state, { editStack: [{}], pathFor, selectedId, model, setSelectedId }, setState);
    return false;
  }
  const open = async (settings) => {
    const root = createRoot(document.createElement('div'));
    context.after(() => act(async () => root.unmount()));
    await act(async () => root.render(React.createElement(Harness, { initial: { ...opened, settings } })));
    await act(async () => held.select(rootId));
    assert.equal(held.state.subject, 'root', 'the canvas root is the subject');
  };
  const project = { version: 1, classes: ['theme-dark'], components: {} };
  const own = { ...project, components: { [BUTTON]: { root: { classes: ['theme-invert'] } } } };
  for (const settings of [project, own, { version: 1, components: {} }]) {
    await open(settings);
    assert.equal(held.state.scopes.frame, '*component');
  }
  // Picked by the person, All components comes back after a frame was selected in between.
  await act(async () => held.setState((state) => ({ ...state, rootScope: '*project', scopes: { ...state.scopes, frame: '*project' } })));
  await act(async () => held.select(frameId));
  assert.notEqual(held.state.scopes.frame, '*project');
  await act(async () => held.select(rootId));
  assert.equal(held.state.scopes.frame, '*project');
  canvas.noteComponentCanvas({ kind: 'idle' });
});

// The class field's writer, the change it makes and the open canvas over the new settings, as the app chains them.
function rootField(opened) {
  let state = opened;
  const field = () => {
    const control = {
      editRootClasses: (classes) => {
        state = canvas.withSettings(state, canvas.rootClassesChange(state, classes)(state.settings));
      },
    };
    return canvas.rootSettings(control, state, (key) => key);
  };
  return {
    // Orange is `inherited`; blue is a value with Reset; plain is neither.
    shown: () => {
      const { value } = field();
      const extra = field().extras('class');
      const label = extra?.provenance?.tone === 'inherited' ? 'orange' : extra?.reset !== undefined ? 'blue' : 'plain';
      return { value, label, scope: state.scopes.frame };
    },
    remove: () => field().onSetProp('class', undefined),
    type: (text) => field().onSetProp('class', { type: 'string', value: text }),
    reset: () => field().extras('class').reset(),
    settings: () => state.settings,
  };
}

const atRoot = (settings, scope = '*component') => {
  const { state } = openCanvas();
  return { ...state, settings, subject: 'root', rootScope: scope, scopes: { ...state.scopes, frame: scope } };
};

// The owner's reports: a theme-dark on screen that would not come off, under an orange label nobody expected.
test('at This component every removal shows, stays, and Reset gives back the shared class', () => {
  const settings = { version: 1, classes: ['theme-dark'], components: { [BUTTON]: { root: { classes: ['theme-invert'] } } } };
  const field = rootField(atRoot(settings));
  assert.deepEqual(field.shown(), { value: 'theme-invert', label: 'blue', scope: '*component' });
  field.remove();
  assert.deepEqual(field.shown(), { value: '', label: 'blue', scope: '*component' }, 'removed: no class here, and still this component');
  field.reset();
  assert.deepEqual(field.shown(), { value: 'theme-dark', label: 'orange', scope: '*component' }, 'Reset brings the shared one back');
  field.remove();
  assert.deepEqual(field.shown(), { value: '', label: 'blue', scope: '*component' }, 'a borrowed class comes off, never a no-op');
  assert.deepEqual(field.settings().classes, ['theme-dark'], 'All components is never changed from here');
  const saved = canvas.parseComponentCanvasSource(canvas.serializeComponentCanvas(field.settings()));
  assert.deepEqual(saved.value.components[BUTTON].root.classes, [], 'and it stays removed in the saved file');
  field.type('u-wide');
  assert.deepEqual(field.shown(), { value: 'u-wide', label: 'blue', scope: '*component' });
  field.reset();
  assert.equal(field.settings().components[BUTTON], undefined, 'nothing of its own is left behind');
});

test('with nothing shared a class is blue or nothing is plain; All components edits keep a component’s own', () => {
  const field = rootField(atRoot({ version: 1, components: {} }));
  assert.deepEqual(field.shown(), { value: undefined, label: 'plain', scope: '*component' });
  field.type('theme-brand');
  assert.deepEqual(field.shown(), { value: 'theme-brand', label: 'blue', scope: '*component' });
  field.remove();
  assert.deepEqual(field.shown(), { value: undefined, label: 'plain', scope: '*component' });
  assert.equal(field.settings().components[BUTTON], undefined);
  const own = { version: 1, classes: ['theme-dark'], components: { [BUTTON]: { root: { classes: ['theme-invert'] } } } };
  const wide = rootField(atRoot(own, '*project'));
  assert.deepEqual(wide.shown(), { value: 'theme-dark', label: 'blue', scope: '*project' });
  wide.remove();
  assert.equal(wide.settings().classes, undefined);
  assert.deepEqual(wide.settings().components[BUTTON].root.classes, ['theme-invert'], 'a wider edit drops nothing narrower');
});

test('a Layout choice is this component’s own, at its level only, whatever the root scope', () => {
  const state = atRoot({ version: 1, components: {} }, '*project');
  const [group] = state.boxes.filter((box) => box.kind === 'group').map((box) => box.key);
  const next = canvas.arrangementChange(state, ['*canvas'], 'row')(state.settings);
  assert.deepEqual(next.components[BUTTON].layouts, { '*canvas': 'row' });
  const both = canvas.arrangementChange({ ...state, settings: next }, [group], 'column')(next);
  assert.deepEqual(both.components[BUTTON].layouts, { '*canvas': 'row', [group]: 'column' });
  assert.deepEqual(canvas.arrangementChange({ ...state, settings: both }, ['*canvas'], undefined)(both).components[BUTTON].layouts, { [group]: 'column' });
});

// The owner's report: with the canvas root selected, Layout said Stacked, yet every variant's frames sat side by side,
// and choosing Stacked changed nothing. The root's Layout arranged its own level alone, whose default on a canvas with
// groups is already Stacked. It now arranges the whole canvas: it says Mixed while the levels differ, and a choice
// lays out the canvas and every group of several in it. A canvas with no groups has only its own level.
test('at the canvas root, Layout arranges the whole canvas and says Mixed while its levels differ', async (context) => {
  const { state: opened } = openCanvas();
  const tree = canvas.groupFrames(opened.layout.frames);
  const every = ['*canvas', 'variant=main', 'variant=play'];
  assert.deepEqual(canvas.rootLayoutTargets(tree), every, 'the canvas first, then every group of several');
  const flat = canvas.buildCanvasLayout(component, { split: ['variant'] });
  assert.deepEqual(canvas.rootLayoutTargets(canvas.groupFrames(flat.frames)), ['*canvas'], 'no groups: the canvas alone');
  const calls = [];
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  context.after(() => act(async () => root.unmount()));
  const draw = (settings) =>
    act(async () =>
      root.render(
        React.createElement(canvas.ComponentCanvasPanel, { canvas: { ...control, setArrangement: (...call) => calls.push(call) }, state: atRoot(settings) }),
      ),
    );
  const section = () => host.querySelector('section[aria-label="Layout"]');
  const checked = () => section().querySelector('[role="radio"][aria-checked="true"]')?.getAttribute('aria-label');
  // Nobody arranged it: the canvas goes down the page and each group across. The canvas's own is marked (owner report:
  // at This component no arrow was lit), and the orange Layout label says the groups differ.
  const empty = { version: 1, components: {} };
  await draw(empty);
  assert.equal(checked(), 'Column', 'the canvas’s own layout is marked');
  assert.equal(section().querySelectorAll('[role="radio"][aria-checked="true"]').length, 1, 'exactly one choice is marked');
  assert.equal(section().querySelector('.component-canvas-changed') ?? undefined, undefined, 'no dot beside the heading');
  assert.ok(section().querySelector('.component-canvas-heading-title .prop-label.embed-editor_prop-orange'), 'the Layout label itself is orange');
  const stackedRadio = section().querySelector('[role="radio"][aria-label="Column"]');
  await act(async () => stackedRadio.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  assert.deepEqual(calls, [[every, 'column']], 'Stacked reaches every level, so every frame goes down the page');
  // Written as the app writes it: every level is then Stacked, and the control says so.
  const stacked = canvas.arrangementChange(atRoot(empty), every, 'column')(empty);
  assert.deepEqual(stacked.components[BUTTON].layouts, { 'variant=main': 'column', 'variant=play': 'column' }, 'the canvas’s own default is no entry');
  const saved = canvas.parseComponentCanvasSource(canvas.serializeComponentCanvas(stacked));
  assert.equal(saved.ok, true, 'and it survives being saved and read again');
  await draw(saved.value);
  assert.equal(checked(), 'Column');
  for (const [name, value] of [
    ['Row', 'row'],
    ['Wrap', 'wrap'],
  ]) {
    await draw(canvas.arrangementChange(atRoot(saved.value), every, value)(saved.value));
    assert.equal(checked(), name, `${name} at every level is shown as ${name}`);
  }
  // A group arranged on its own afterwards makes the whole canvas Mixed again: the canvas's own stays marked, the label orange.
  await draw(canvas.arrangementChange(atRoot(saved.value), ['variant=play'], 'row')(saved.value));
  assert.equal(checked(), 'Column');
  assert.ok(section().querySelector('.component-canvas-heading-title .prop-label.embed-editor_prop-orange'));
});

// The canvas is told each level's layout the moment a choice is made (canvasChrome.ts `arrange`): it once waited for the
// dev server to render the rewritten page, and the frames stayed as they were for as long as that took.
// A resize drag on the canvas sizes, live, every frame the scope reaches that will show the saved size: never a frame
// whose own value wins there, nor any at the canvas root (canvasChrome.ts followers; the Chromium suite drives the drag).
test('a resize drag reaches the frames the scope gives its size to, less their own values', () => {
  const { state: opened } = openCanvas();
  const frames = opened.layout.frames.map((frame) => frame.key);
  const all = { ...opened, picked: { kind: 'box' }, scopes: { ...opened.scopes, frame: '' } };
  assert.deepEqual(canvas.resizeReach(all), { kind: 'frame', width: frames, height: frames }, 'All frames: every frame');
  const own = { version: 1, components: { [BUTTON]: { frames: { [frames[1]]: { width: 240 } } } } };
  const reach = canvas.resizeReach({ ...all, settings: own });
  assert.deepEqual(
    reach.width,
    frames.filter((key) => key !== frames[1]),
    'a frame with its own width keeps it',
  );
  assert.deepEqual(reach.height, frames, 'and still follows the height');
  const alone = canvas.resizeReach({ ...all, scopes: { ...opened.scopes, frame: frames[0] } });
  assert.deepEqual(alone, { kind: 'frame', width: [frames[0]], height: [frames[0]] }, 'This frame: the dragged frame alone');
  assert.deepEqual(canvas.resizeReach({ ...all, subject: 'root', scopes: { ...opened.scopes, frame: '*component' } }), {
    kind: 'frame',
    width: [],
    height: [],
  });
  // A group's box: the groups at its depth the scope reaches, less one keeping its own width.
  const group = { ...all, picked: { kind: 'group', key: 'variant=main' } };
  assert.deepEqual(canvas.resizeReach(group), { kind: 'group', width: ['variant=main', 'variant=play'], height: ['variant=main', 'variant=play'] });
  const kept = { version: 1, components: { [BUTTON]: { boxes: { 1: { 'variant=play': { width: 300 } } } } } };
  assert.deepEqual(canvas.resizeReach({ ...group, settings: kept }).width, ['variant=main']);
});

test('a Layout choice tells the canvas each level it reaches, and Reset tells it each level’s own default', () => {
  const { state: opened } = openCanvas();
  const every = canvas.rootLayoutTargets(canvas.groupFrames(opened.layout.frames));
  for (const value of ['row', 'column', 'wrap']) {
    assert.deepEqual(canvas.arrangementShown(opened, every, value), Object.fromEntries(every.map((level) => [level, value])), `${value} reaches every level`);
  }
  assert.deepEqual(
    canvas.arrangementShown(opened, every, undefined),
    { '*canvas': 'column', 'variant=main': 'row', 'variant=play': 'row' },
    'Reset: the canvas goes down, each group across',
  );
  assert.deepEqual(canvas.arrangementShown(opened, ['variant=play'], 'wrap'), { 'variant=play': 'wrap' }, 'a group alone');
  const flat = { layout: canvas.buildCanvasLayout(component, { split: ['variant'] }) };
  assert.deepEqual(canvas.arrangementShown(flat, ['*canvas'], undefined), { '*canvas': 'row' }, 'no groups: the canvas’s default is across');
});

// A borrowed background is only the empty field's placeholder: Backspace there must remove it here, never do nothing.
test('Backspace on a borrowed background removes it for this component, and only there', async (context) => {
  const borrowed = { version: 1, background: '#123456', components: {} };
  const edits = [];
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  context.after(() => act(async () => root.unmount()));
  const render = (state) =>
    act(async () => root.render(React.createElement(canvas.ComponentCanvasPanel, { canvas: { ...control, edit: (edit) => edits.push(edit) }, state })));
  const press = async () => {
    const input = host.querySelector('.component-canvas-color input');
    await act(async () => input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true })));
  };
  await render(atRoot(borrowed, '*project'));
  await press();
  assert.deepEqual(edits, [], 'at All components the field shows its own value: nothing borrowed to remove');
  await render(atRoot(borrowed));
  assert.equal(host.querySelector('.component-canvas-inherited').getAttribute('data-tooltip'), 'All components', 'orange says whose value it is');
  await press();
  assert.deepEqual(edits, [{ kind: 'background', value: 'transparent' }]);
});

// The owner: "when i have this frame selected, it should be just this frame. when i have all frames selected, it should
// be this frame and all frames" at its level: All frames reaches every box at the selected box's depth, whatever group
// each sits in, stored at the one key that reaches exactly their frames. Method: Apply to's rows for a frame's box and a
// group's box on the Button canvas (two groups of two), then levels of an uneven tree built by hand.
test('Apply to offers This frame and All frames at the selected box’s depth, with the frames each reaches', () => {
  const { state: opened } = openCanvas();
  const frames = opened.layout.frames.map((frame) => frame.key);
  const rows = (state) =>
    canvas.sectionScopes(state, 'frame', (key, values) => `${key} ${values?.count ?? ''}`).map((row) => [row.label, row.value, row.frames.length]);
  const box = { ...opened, frame: frames[1], picked: { kind: 'box' } };
  assert.deepEqual(rows(box), [
    ['componentCanvas.panel.scope.frame ', frames[1], 1],
    ['componentCanvas.panel.scope.all ', '', 4],
  ]);
  const group = { ...opened, frame: frames[0], picked: { kind: 'group', key: 'variant=main' } };
  assert.deepEqual(rows(group), [
    ['componentCanvas.panel.scope.frame ', 'variant=main', 2],
    ['componentCanvas.panel.scope.all ', '', 4],
  ]);
  // No per-value rows in Frame settings: a value's frames are a group box, selected on its own.
  assert.ok(rows(box).every(([label]) => !label.startsWith('componentCanvas.scope.valueFrames')));
  // Uneven depths: a=1 holds groups of frames (depth 3), a=2 holds frames (depth 2), a=3 like a=1.
  const leaf = (key) => ({ kind: 'frame', key, caption: [] });
  const deep = (top) => ({
    kind: 'group',
    key: `a=${top}`,
    header: [],
    children: [1, 2].map((second) => ({
      kind: 'group',
      key: `a=${top}&b=${second}`,
      header: [],
      children: [leaf(`a=${top}&b=${second}&c=1`), leaf(`a=${top}&b=${second}&c=2`)],
    })),
  });
  const shallow = { kind: 'group', key: 'a=2', header: [], children: [leaf('a=2&b=1'), leaf('a=2&b=2')] };
  const one = canvas.boxPlaces([deep(1), shallow]);
  const keys = one.filter((place) => place.kind === 'frame').map((place) => place.key);
  assert.equal(canvas.levelScope(one, keys, canvas.levelFrames(one, 1)), '', 'the top level holds every frame');
  assert.equal(canvas.levelScope(one, keys, canvas.levelFrames(one, 2)), '', 'so does the second, a=2’s frames among it');
  assert.deepEqual(canvas.levelFrames(one, 3), ['a=1&b=1&c=1', 'a=1&b=1&c=2', 'a=1&b=2&c=1', 'a=1&b=2&c=2']);
  assert.equal(canvas.levelScope(one, keys, canvas.levelFrames(one, 3)), 'a=1', 'the third is a=1’s alone: its key');
  const two = canvas.boxPlaces([deep(1), shallow, deep(3)]);
  const all = two.filter((place) => place.kind === 'frame').map((place) => place.key);
  assert.equal(canvas.levelScope(two, all, canvas.levelFrames(two, 3)), undefined, 'two branches: no one key, so no All frames');
  assert.deepEqual(
    one.filter((place) => place.depth === 3).map((place) => place.around),
    ['a=1&b=1', 'a=1&b=1', 'a=1&b=2', 'a=1&b=2'],
    'a frame’s box sits in its group of several',
  );
  // What a box holds: a group its boxes one level down, a frame nothing; a group around one frame holds one, so it has
  // no direction to choose (frameLayoutTargets).
  const lone = { kind: 'group', key: 'a=4', header: [], children: [leaf('a=4&b=1')] };
  const three = canvas.boxPlaces([deep(1), shallow, lone]);
  const place = (key) => three.find((candidate) => candidate.key === key);
  assert.deepEqual(
    canvas.heldBoxes(three, place('a=1')).map((held) => held.key),
    ['a=1&b=1', 'a=1&b=2'],
  );
  assert.deepEqual(
    canvas.heldBoxes(three, place('a=4')).map((held) => held.key),
    ['a=4&b=1'],
  );
  assert.deepEqual(canvas.heldBoxes(three, place('a=2&b=1')), []);
  // A new selection starts at All frames at its depth, the box itself where its level has no one key or only it.
  const threeKeys = three.filter((candidate) => candidate.kind === 'frame').map((candidate) => candidate.key);
  assert.equal(canvas.startingBoxScope(three, threeKeys, { kind: 'group', key: 'a=2' }), '', 'top level: every frame');
  assert.equal(canvas.startingBoxScope(one, keys, { kind: 'group', key: 'a=1&b=1' }), '', 'second level of one: every frame');
  assert.equal(canvas.startingBoxScope(one, keys, { kind: 'frame', key: 'a=1&b=1&c=1' }), 'a=1', 'third level: a=1’s key');
  assert.equal(canvas.startingBoxScope(two, all, { kind: 'frame', key: 'a=1&b=1&c=1' }), 'a=1&b=1&c=1', 'no one key: the box');
});

// The owner: "when i select the actual component itself, it shouldn't allow frame controls like bg color or width or
// alignment". Frame settings are a box's and the canvas root's; the component's are its props.
test('the component itself selected offers no frame settings and writes none', () => {
  const { state: opened } = openCanvas();
  assert.equal(canvas.frameSettingsShown(opened), false, 'the canvas opens on the component');
  assert.equal(canvas.frameSettingChange(opened, { kind: 'field', field: 'width', value: 300 }), undefined, 'a size is not written');
  assert.equal(canvas.frameSettingChange(opened, { kind: 'background', value: 'red' }), undefined, 'nor a background');
  for (const picked of [{ kind: 'box' }, { kind: 'group', key: 'variant=main' }]) {
    // Selected, a group starts at All frames at its depth (useDesktopComponentCanvas.ts scopesAfterSelect).
    const state = { ...opened, picked, scopes: { ...opened.scopes, frame: '' } };
    assert.equal(canvas.frameSettingsShown(state), true, `${picked.kind}: a box has frame settings`);
    assert.notEqual(canvas.frameSettingChange(state, { kind: 'field', field: 'width', value: 300 }), undefined);
  }
  assert.equal(canvas.frameSettingsShown({ ...opened, subject: 'root' }), true, 'the canvas root has its own');
});

// A group's box sizes the group itself (Hug or Fixed), stored apart from its frames' sizes: All frames reaches every
// group at its depth, This frame the group alone, and Reset gives the groups keeping their own the scope's value.
test('a group selected sizes the groups at its depth, never the frames inside them', () => {
  const { state: opened } = openCanvas();
  const all = { ...opened, picked: { kind: 'group', key: 'variant=main' }, scopes: { ...opened.scopes, frame: '' } };
  assert.deepEqual(canvas.groupSizeTarget(all), { depth: 1, groups: ['variant=main', 'variant=play'] });
  assert.equal(canvas.groupSizeTarget({ ...all, picked: { kind: 'box' } }), undefined, 'a frame’s box sizes the frame');
  const wide = canvas.frameSettingChange(all, { kind: 'field', field: 'width', value: 900 })(opened.settings);
  assert.deepEqual(wide.components[BUTTON], { boxes: { 1: { '': { width: 900 } } } }, 'no frame entry is written');
  const alone = { ...all, scopes: { ...all.scopes, frame: 'variant=main' } };
  assert.deepEqual(canvas.groupSizeTarget(alone), { depth: 1, groups: ['variant=main'] });
  const own = canvas.frameSettingChange(alone, { kind: 'field', field: 'width', value: 'hug' })(wide);
  assert.deepEqual(own.components[BUTTON].boxes, { 1: { '': { width: 900 }, 'variant=main': { width: 'hug' } } });
  const reset = canvas.resetChange(all, 'frame', 'width')(own);
  assert.deepEqual(reset.components[BUTTON].boxes, { 1: { '': { width: 900 } } }, 'Reset gives variant=main All frames’ width');
});

// The Style panel's colours: at This frame, a value All frames gives is orange (inherited, its tip saying where it is
// set); one set at This frame is blue. At All frames, a frame keeping its own makes the label orange with a Reset.
test('Frame settings labels say set here in blue and set at All frames in orange', async (context) => {
  const { state: opened } = openCanvas();
  const frames = opened.layout.frames.map((frame) => frame.key);
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  context.after(() => act(async () => root.unmount()));
  const label = async (frames$, scope) => {
    const state = {
      ...opened,
      frame: frames[0],
      picked: { kind: 'box' },
      settings: { version: 1, components: { [BUTTON]: { frames: frames$ } } },
      scopes: { props: frames[0], frame: scope },
    };
    canvas.noteComponentCanvas(state);
    await act(async () => root.render(React.createElement(canvas.ComponentCanvasPanel, { canvas: control, state })));
    const width = host.querySelector('section[aria-label="Frame"] .prop-label');
    return {
      tone: /prop-orange/.test(width.className) ? 'orange' : /\bset\b/.test(width.className) ? 'blue' : 'plain',
      tip: width.getAttribute('data-tooltip'),
    };
  };
  assert.deepEqual(await label({ '': { width: 300 } }, frames[0]), { tone: 'orange', tip: 'Set for all frames' }, 'inherited from All frames');
  assert.equal((await label({ '': { width: 300 }, [frames[0]]: { width: 120 } }, frames[0])).tone, 'blue', 'its own value');
  assert.equal((await label({ '': { width: 300 } }, '')).tone, 'blue', 'set at All frames');
  const kept = await label({ '': { width: 300 }, [frames[1]]: { width: 120 } }, '');
  assert.equal(kept.tone, 'orange', 'a frame keeps its own');
  assert.match(kept.tip, /1 frame here keeps its own value\. Reset to give it this one\./);
  assert.equal((await label({}, frames[0])).tone, 'plain', 'nothing set anywhere');
  canvas.noteComponentCanvas({ kind: 'idle' });
});

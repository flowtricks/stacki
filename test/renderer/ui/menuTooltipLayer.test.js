// Goal: no tooltip ever covers an open menu. The bug: the Frontmatter manager's row tip ("Provided by Astro itself…")
// was drawn over the row's own dots menu and hid the item the pointer was on. App-wide now, while a menu, dropdown or
// popover is open: tips from what lies under it (the row, the trigger) are not drawn; a tip already on screen goes when
// the menu opens; a menu item's own tip (a shortcut) is drawn beside the menu, never over its other items, and a
// submenu item's beside the submenu, not over it; and the document says a layer is open, so a tip drawn some other way
// is hidden by the stylesheet too.
//
// Method: the real GlobalTooltip, TipAnchor and MoreMenu, bundled with esbuild and mounted in jsdom. jsdom lays nothing
// out, so getBoundingClientRect is replaced by a fixed layout: a row across the window and the menu opened over the
// row's middle (the case the rect alone would get wrong), each item a row of the menu, and a tip at the place its
// style says, 120×24. Pointer moves are the browser's mouseover events; the mocked clock moves past the product's own delay. The
// placement rule (menuLayer.placeTip) is also driven directly, its negative space included.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');

const directory = repoPath('node_modules/.stacki-test/menu-tooltip-layer');
fs.mkdirSync(directory, { recursive: true });
const bundle = path.join(directory, 'menuTooltipLayer.cjs');
buildSync({
  stdin: {
    contents: [
      "export { default as GlobalTooltip } from './src/ui/GlobalTooltip';",
      "export { default as TipAnchor } from './src/ui/TipAnchor';",
      "export { default as MoreMenu } from './src/ui/MoreMenu';",
      "export { placeTip, overlapsMenu, openLayerBoxes, registerOpenLayer } from './src/ui/menuLayer';",
      "export { TOOLTIP_DELAY_MS } from './src/ui/delayedTooltip';",
    ].join('\n'),
    resolveDir: repoPath('.'),
    loader: 'ts',
  },
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
});

const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
global.navigator = dom.window.navigator;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'KeyboardEvent', 'MouseEvent', 'FocusEvent']) {
  global[name] = dom.window[name];
}
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
installPopupDOM(dom.window);
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { GlobalTooltip, TipAnchor, MoreMenu, placeTip, overlapsMenu, openLayerBoxes, registerOpenLayer, TOOLTIP_DELAY_MS } = require(bundle);

// The fixed layout: the row spans the window; the menu opens over its middle.
const ROW = { left: 10, top: 110, right: 600, bottom: 140 };
const MENU = { left: 200, top: 100, right: 400, bottom: 220 };
const TIP = { width: 120, height: 24 };
const rect = (box) => ({ ...box, x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top, toJSON: () => box });
dom.window.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
  if (this.classList.contains('rail-tooltip')) {
    const left = Number.parseFloat(this.style.left) || 0;
    const top = Number.parseFloat(this.style.top) || 0;
    return rect({ left, top, right: left + TIP.width, bottom: top + TIP.height });
  }
  if (this.classList.contains('more-menu')) {
    return rect(MENU);
  }
  if (this.classList.contains('more-menu-item')) {
    const index = [...this.parentElement.querySelectorAll('.more-menu-item')].indexOf(this);
    return rect({ left: MENU.left + 4, top: MENU.top + 4 + index * 30, right: MENU.right - 4, bottom: MENU.top + 34 + index * 30 });
  }
  return rect(ROW);
};

// The clock is driven, not waited on: once the tree is mounted the test takes over `setTimeout` (node:test's mock
// timers) and moves it past the product's own delays, so a loaded runner cannot show a tip late.
const advance = (context, ms) => act(async () => context.mock.timers.tick(ms));
const hover = (element) =>
  act(async () => {
    element.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }));
  });
const visibleTips = () => [...document.querySelectorAll('.rail-tooltip')].filter((tip) => tip.style.display !== 'none');
// What jsdom cannot apply itself: popup.css's rule that hides an unmarked tip while a layer is open.
const shownWithStylesheet = (tip) => !(document.documentElement.hasAttribute('data-layer-open') && tip.dataset.layerTip !== 'true');

function Row() {
  // The trigger with its own tip sits beside the row: inside TipAnchor, the row's tip is the only one (GlobalTooltip).
  return React.createElement(
    React.Fragment,
    undefined,
    React.createElement('button', { className: 'trigger-tip', 'data-tooltip': 'The trigger’s own tip' }, 'name'),
    React.createElement(
      TipAnchor,
      { text: 'Provided by Astro itself: there is no file to switch.' },
      React.createElement(
        'div',
        { className: 'row' },
        React.createElement(MoreMenu, {
          title: 'Actions',
          items: [
            { label: 'Edit code', shortcut: '⌘E', onSelect: () => undefined },
            { label: 'Delete', onSelect: () => undefined },
          ],
        }),
      ),
    ),
  );
}

test('an open menu: no tip from under it, the old tip gone, an item’s tip beside the menu', async (context) => {
  const root = createRoot(document.getElementById('root'));
  await act(async () => root.render(React.createElement(React.Fragment, undefined, React.createElement(GlobalTooltip), React.createElement(Row))));
  context.mock.timers.enable({ apis: ['setTimeout'] });
  // A tip on screen before the menu opens.
  await hover(document.querySelector('.trigger-tip'));
  await advance(context, TOOLTIP_DELAY_MS + 100);
  assert.equal(document.querySelectorAll('.global-tip').length, 1, 'The trigger’s tip shows before any menu');

  await act(async () => document.querySelector('.more-menu-button').dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  assert.ok(document.querySelector('.more-menu'), 'The menu opened');
  assert.ok(document.documentElement.hasAttribute('data-layer-open'), 'The document says a layer is open');
  assert.equal(document.querySelectorAll('.global-tip').length, 0, 'Opening the menu hides the tip on screen');

  // The row's own tip and the trigger's: asked for while the menu is open, neither is drawn over it.
  await hover(document.querySelector('.row'));
  await hover(document.querySelector('.trigger-tip'));
  await advance(context, TOOLTIP_DELAY_MS + 100);
  for (const tip of visibleTips().filter(shownWithStylesheet)) {
    assert.ok(!overlapsMenu(tip.getBoundingClientRect(), [{ kind: 'menu', rect: MENU }]), `No tip covers the menu: ${tip.textContent}`);
    assert.notEqual(tip.textContent, 'Provided by Astro itself: there is no file to switch.');
    assert.notEqual(tip.textContent, 'The trigger’s own tip');
  }

  // A menu item's own tip: beside the menu, at its row's height.
  const item = document.querySelector('.more-menu-item');
  await act(async () => item.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })));
  await act(async () => item.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: false })));
  await advance(context, TOOLTIP_DELAY_MS + 100);
  const itemTips = visibleTips().filter((tip) => tip.classList.contains('shortcut-tip'));
  assert.equal(itemTips.length, 1, 'The item’s shortcut tip shows');
  const placed = itemTips[0].getBoundingClientRect();
  assert.equal(itemTips[0].dataset.layerTip, 'true', 'It is marked as the layer’s own');
  assert.ok(placed.left >= MENU.right || placed.right <= MENU.left, `It sits beside the menu (left ${placed.left})`);
  assert.ok(!overlapsMenu(placed, [{ kind: 'menu', rect: MENU }]), 'It covers no item');

  await act(async () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  // Past the menu's closing motion.
  await advance(context, 400);
  await act(async () => root.unmount());
  assert.ok(!document.documentElement.hasAttribute('data-layer-open'), 'Closed and gone: no layer is open');
});

test('the placement rule: free, beside a menu, inside a popover, suppressed', () => {
  const anchor = { controlLeft: 220, controlWidth: 160, controlTop: 104, controlBottom: 134 };
  assert.deepEqual(placeTip(anchor, []), { kind: 'free', anchor }, 'No layer: as asked');
  const menu = { kind: 'menu', rect: MENU };
  const beside = placeTip(anchor, [menu]);
  assert.equal(beside.kind, 'beside');
  assert.deepEqual(
    beside.anchor,
    { controlLeft: MENU.left, controlWidth: MENU.right - MENU.left, controlTop: 104, controlBottom: 134 },
    'The whole menu’s width at the item’s height',
  );
  assert.equal(beside.preferred, 'right');
  const row = { controlLeft: 10, controlWidth: 590, controlTop: 110, controlBottom: 140 };
  assert.deepEqual(placeTip(row, [{ ...menu, holdsControl: false }]), { kind: 'suppressed' }, 'Under the menu, though its centre is covered');
  assert.equal(placeTip(row, [menu]).kind, 'beside', 'Without the control, the centre decides (the rect fallback)');
  assert.deepEqual(
    placeTip({ controlLeft: 700, controlWidth: 10, controlTop: 500, controlBottom: 510 }, [menu]),
    { kind: 'suppressed' },
    'Outside every layer',
  );
  const popover = { kind: 'popover', rect: { left: 600, top: 400, right: 900, bottom: 700 } };
  const inside = { controlLeft: 700, controlWidth: 10, controlTop: 500, controlBottom: 510 };
  assert.deepEqual(placeTip(inside, [popover]), { kind: 'free', anchor: inside }, 'A popover’s own tip is drawn as usual');
  assert.equal(overlapsMenu({ left: 401, top: 100, right: 500, bottom: 130 }, [menu]), false, 'Touching the edge is beside');
  assert.equal(overlapsMenu({ left: 390, top: 100, right: 500, bottom: 130 }, [menu]), true);
  assert.equal(overlapsMenu({ left: 390, top: 100, right: 500, bottom: 130 }, [popover]), false, 'Only menus are guarded this way');
});

// A submenu (Wrap in → div) is drawn inside its menu, so both hold the row the pointer is on. The tip goes beside the
// innermost: beside the outer menu it would land on the submenu itself and cover the row it names.
test('in a submenu, the tip goes beside the submenu, not the menu around it', () => {
  const anchor = { controlLeft: 450, controlWidth: 300, controlTop: 118, controlBottom: 146 };
  const outer = { kind: 'menu', rect: { left: 30, top: 20, right: 460, bottom: 400 }, holdsControl: true, depth: 0 };
  const inner = { kind: 'menu', rect: { left: 440, top: 110, right: 790, bottom: 230 }, holdsControl: true, depth: 1 };
  const besideInner = { controlLeft: 440, controlWidth: 350, controlTop: 118, controlBottom: 146 };
  for (const boxes of [
    [outer, inner],
    [inner, outer],
  ]) {
    const placement = placeTip(anchor, boxes);
    assert.equal(placement.kind, 'beside');
    assert.deepEqual(placement.anchor, besideInner, 'the submenu’s width at the row’s height, whatever the order');
  }
  assert.deepEqual(placeTip(anchor, [outer]).anchor.controlLeft, 30, 'a row of the outer menu alone stays beside it');
  assert.deepEqual(
    placeTip(anchor, [
      { ...outer, depth: undefined },
      { ...inner, holdsControl: false },
    ]).anchor.controlLeft,
    30,
    'a submenu without the row is not used',
  );
});

test('each open layer knows how many open layers it is drawn inside', () => {
  const menu = document.createElement('div');
  const submenu = document.createElement('div');
  const row = document.createElement('button');
  const other = document.createElement('div');
  submenu.append(row);
  menu.append(submenu);
  document.body.append(menu, other);
  const closers = [registerOpenLayer(menu, 'menu'), registerOpenLayer(submenu, 'menu'), registerOpenLayer(other, 'popover')];
  try {
    const boxes = openLayerBoxes(row);
    assert.deepEqual(
      boxes.map((box) => [box.kind, box.depth, box.holdsControl]),
      [
        ['menu', 0, true],
        ['menu', 1, true],
        ['popover', 0, false],
      ],
    );
  } finally {
    for (const close of closers) {
      close();
    }
    menu.remove();
    other.remove();
  }
});

test('the stylesheet hides an unmarked tip while a layer is open', () => {
  const css = fs.readFileSync(repoPath('src/ui/popup.css'), 'utf8');
  assert.match(css, /:root\[data-layer-open\] \.rail-tooltip:not\(\[data-layer-tip\]\)/);
  assert.match(css, /:root\[data-layer-open\] \.popup-tooltip/);
});

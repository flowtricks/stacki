// Goal: a "None" option (a row with no icon of its own) is drawn as a row exactly like its siblings, not as a heading.
// The bug: among options that carry an icon, "None" had none, so its label started one icon-width further left and
// looked like a group label. The dropdown now gives such a row an invisible copy of a sibling's icon.
// Method: the real Dropdown bundled as the app bundles it, rendered in jsdom and driven by DOM events. jsdom has no
// layout, so "same left offset, height and row box" is asserted as "same row element, same classes, same children in
// the same order, same icon element" (the CSS gives every `.dd-option` one height, padding and gap), and the
// stylesheet is read to prove nothing styles the spacer beyond hiding it. Mouse, keyboard and aria are exercised.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { act } = React;
const { repoPath, ROOT } = require('../../helpers/sources');
const output = repoPath('node_modules/.stacki-test/dropdown-none-row.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: { contents: "export { default as Dropdown } from './src/ui/Dropdown';", resolveDir: ROOT, loader: 'tsx' },
  outfile: output,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});

const swatch = () => React.createElement('span', { className: 'swatch' }, 'S');
const COLORS = ['moss', 'clay', 'ochre', 'sky'];

function fixture(context, withIcons) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
  require('../../helpers/popupDom').installPopupDOM(dom.window);
  global.window = dom.window;
  global.document = dom.window.document;
  global.navigator = dom.window.navigator;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  dom.window.Element.prototype.scrollIntoView = function scrollIntoView() {};
  const { createRoot } = require('react-dom/client');
  const root = createRoot(document.getElementById('root'));
  const { Dropdown } = require(output);
  context.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
  });
  const changes = [];
  const options = [
    { value: '', label: 'None', dim: true },
    ...COLORS.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1), ...(withIcons ? { icon: swatch() } : {}) })),
  ];
  const render = () => act(async () => root.render(React.createElement(Dropdown, { value: 'moss', options, onChange: (next) => changes.push(next) })));
  const press = (key) =>
    act(async () => {
      document.querySelector('.dd-popup, .dd-trigger').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true }));
    });
  return { dom, changes, render, press };
}

const rows = () => [...document.querySelectorAll('.dd-option')];
const shape = (row) => [...row.children].map((child) => child.className.replace(/\s*highlight|\s*selected/g, '').trim());

for (const withIcons of [true, false]) {
  test(`None is a row like the others (siblings ${withIcons ? 'have' : 'have no'} icons)`, async (context) => {
    const { render } = fixture(context, withIcons);
    await render();
    await act(async () => document.querySelector('.dd-trigger').click());
    const [none, moss] = rows();
    assert.equal(rows().length, 5);
    assert.equal(none.tagName, moss.tagName);
    assert.equal(none.getAttribute('role'), 'option');
    assert.equal(moss.getAttribute('role'), 'option');
    assert.equal(
      none.className
        .replace(/\s*dim/, '')
        .replace(/\s+/g, ' ')
        .trim(),
      'dd-option',
    );
    // The same children in the same order puts the label at the same left offset.
    assert.deepEqual(
      shape(none).filter((name) => name !== 'dd-icon dd-icon-spacer'),
      shape(moss).filter((name) => name !== 'dd-icon'),
    );
    if (withIcons) {
      assert.deepEqual(shape(none), ['dd-icon dd-icon-spacer', 'dd-option-label', 'dd-check']);
      assert.deepEqual(shape(moss), ['dd-icon', 'dd-option-label', 'dd-check']);
      const spacer = none.querySelector('.dd-icon-spacer');
      assert.equal(spacer.getAttribute('aria-hidden'), 'true');
      assert.equal(spacer.innerHTML.replace(/\s/g, ''), moss.querySelector('.dd-icon').innerHTML.replace(/\s/g, ''));
    } else {
      assert.deepEqual(shape(none), ['dd-option-label', 'dd-check']);
    }
    assert.equal(none.querySelector('.dd-check').children.length, 0, 'unselected: no check');
    assert.equal(Boolean(moss.querySelector('.dd-check svg')), true, 'selected: check at the row end');
    assert.equal(moss.getAttribute('aria-selected'), 'true');
    assert.equal(none.getAttribute('aria-selected'), 'false');
  });
}

test('None is chosen by mouse', async (context) => {
  const { render, changes, dom } = fixture(context, true);
  await render();
  await act(async () => document.querySelector('.dd-trigger').click());
  await act(async () => rows()[0].dispatchEvent(new dom.window.MouseEvent('mouseover', { bubbles: true })));
  await act(async () => rows()[0].click());
  assert.deepEqual(changes, ['']);
  assert.equal(Boolean(document.querySelector('.dd-popup')), false);
});

test('None is reached and chosen by keyboard', async (context) => {
  const { render, changes, press } = fixture(context, true);
  await render();
  await act(async () => document.querySelector('.dd-trigger').click());
  assert.equal(rows()[1].classList.contains('highlight'), true, 'opens on the selected row');
  await press('ArrowUp');
  assert.equal(rows()[0].classList.contains('highlight'), true, 'ArrowUp reaches None');
  await press('Enter');
  assert.deepEqual(changes, ['']);
});

test("the spacer only hides, so it keeps the icon's room", () => {
  const css = fs.readFileSync(repoPath('src/ui/dropdown.css'), 'utf8');
  const rule = /\.dd-icon-spacer\s*\{([^}]*)\}/.exec(css);
  assert.equal(Boolean(rule), true);
  assert.equal(rule[1].replace(/\s/g, ''), 'visibility:hidden;');
  assert.equal(/\.dd-icon-spacer[^{]*\{[^}]*display:\s*none/.test(css), false);
});

// Goal: a frontmatter list of records whose fields read imports and hold code (`features` in the owner's page:
// `icon: featureFocus`, `text: lorem.replace(…)`) is edited by the props panel's own list editor (ListField.tsx), not
// an editor of its own: rows named by the item's words ("User focused"), each with a grip to drag and no up or down
// arrow, + Add item under them, and a row that opens the Item dialog of regular fields. There heading is a text field,
// icon is the picture its import names, lorem the variable it reads (a chip), and the one expression the fields cannot model is shown as its code,
// never dropped. Every edit goes through the host's one writer as the whole new value.
//
// Method: the panel's own components, bundled with esbuild and rendered in jsdom with React against a page parsed by
// main's real parser and a fake host that records what it is asked to write. The disclosure and a row are opened by
// pressing them, a field is edited by typing, and the written value is read back as items.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');
const { parsePage } = require('#dist/electron/parse/astroParser.js');

const directory = repoPath('node_modules/.stacki-test/frontmatter-features-list');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'frontmatter-features-list.cjs');
buildSync({
  stdin: {
    contents: [
      "export { default as FrontmatterManager } from './src/features/props/frontmatter/FrontmatterManager';",
      "export { arrayItems } from './src/features/props/arrayValue';",
      "export { planManagerEdit } from './shared/engine/frontmatterManager/managerEdit';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/server'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});

const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'KeyboardEvent', 'MouseEvent', 'FocusEvent', 'CSS']) {
  if (dom.window[name] !== undefined) {
    global[name] = dom.window[name];
  }
}
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
global.ResizeObserver = dom.window.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
dom.window.Range.prototype.getBoundingClientRect = () => new dom.window.DOMRect();
dom.window.Range.prototype.getClientRects = () => [];
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
installPopupDOM(dom.window);
// Main's side: the listing of the project's files and the resolver of an import (importedAssetCard.test.js has its cases).
dom.window.avb = {
  listAssets: async () => ({ entries: [] }),
  onAssetsChanged: () => () => {},
  resolveSourcePath: async ({ spec }) => ({ ok: true, rel: spec.replace(/^@\//, 'src/') }),
};
global.avb = dom.window.avb;
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const modules = require(output);

const LIST = `[
  {
    heading: "User focused",
    icon: featureFocus,
    text: lorem.replace("dolor sit", "<strong>dolor sit</strong>"),
  },
  { heading: "Global", icon: featureGlobal, text: lorem },
  { heading: "Fast", icon: featureGlobal, text: lorem },
]`;

const PAGE = `---
import featureFocus from "@/assets/icons/focus.svg";
import featureGlobal from "@/assets/icons/global.svg";

const lorem = "Lorem ipsum dolor sit amet";
const features = ${LIST};
---
{features.map((feature) => <p>{feature.heading}{lorem}</p>)}
`;

const fileOf = (source) => {
  const parsed = parsePage(source, { locs: true });
  assert.equal(parsed.editable, true, parsed.reason);
  return { source, model: parsed.model };
};

// A host that writes as the app does: the edit is planned against the page, the page becomes the result, and the
// panel is drawn again from it.
function hostOf(file, written, redraw) {
  return {
    file,
    pagePath: 'src/pages/index.astro',
    components: [],
    apply: (operation) => {
      written.push(operation);
      const result = modules.planManagerEdit(file, operation);
      assert.equal(result.ok, true, JSON.stringify(result.problem));
      redraw(fileOf(result.text));
      return undefined;
    },
    resolve: undefined,
    readText: undefined,
    findFiles: undefined,
    thumbnailPath: undefined,
    openFile: () => undefined,
    openPackages: () => undefined,
    selectNode: undefined,
    openCode: undefined,
  };
}

const press = (element) =>
  act(() => {
    element.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }));
    element.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });

// The panel with `features` opened, as a person opens it from its row.
async function opened(written) {
  const container = document.getElementById('root');
  const root = createRoot(container);
  const draw = (file) => root.render(React.createElement(modules.FrontmatterManager, { host: hostOf(file, written, draw), projectPath: '/project' }));
  await act(async () => draw(fileOf(PAGE)));
  const variable = container.querySelector('.fm-variable[data-fm-variable="features"]');
  assert.ok(variable, 'features has a row');
  if (variable.querySelector('.list-field-row') === null) {
    const toggle = variable.querySelector('[aria-expanded]');
    assert.ok(toggle, 'features is a disclosure');
    await act(async () => toggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  }
  return { root, variable };
}

test('features is the list editor: rows named by their words, a grip each, Add item, never a code chip', async () => {
  const { root, variable } = await opened([]);
  assert.equal(variable.querySelector('.fm-code-expression') ?? undefined, undefined, 'the list is not shown as a code chip');
  assert.equal(variable.querySelector('.fm-records') ?? undefined, undefined, 'no editor of its own');
  const rows = [...variable.querySelectorAll('.list-field-row')];
  assert.deepEqual(
    rows.map((row) => row.querySelector('.list-field-text').textContent.trim()),
    ['User focused', 'Global', 'Fast'],
  );
  assert.equal(variable.querySelectorAll('.list-field-grip').length, 3, 'each row has a grip to drag');
  assert.ok(variable.querySelector('.list-field-add'), '+ Add item');
  assert.doesNotMatch(variable.innerHTML, /move up|move down|arrow-up|arrow-down/i, 'rows never move by arrows');
  await act(async () => root.unmount());
});

test('a row opens its fields: heading as words, the icon as its picture, the expression as code, and a typed word is written', async () => {
  const written = [];
  const { root, variable } = await opened(written);
  press(variable.querySelectorAll('.list-field-row .list-field-text')[0]);
  const editor = document.querySelector('.list-item-editor');
  assert.ok(editor, 'the Item dialog opens');
  const labels = [...editor.querySelectorAll('.prop-label')].map((label) => label.textContent.trim());
  assert.deepEqual(labels, ['heading', 'icon', 'text']);
  assert.equal(editor.querySelector('.html-field') ?? undefined, undefined, 'no rich text editor');
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  const icon = editor.querySelector('.af-card');
  assert.ok(icon, 'the icon is its imported picture');
  assert.match(icon.textContent, /focus\.svg/);
  assert.match(editor.textContent, /lorem/, 'a variable the text reads is named');
  assert.match(editor.textContent, /lorem\.replace\("dolor sit", "<strong>dolor sit<\/strong>"\)/, 'the expression is shown as written');
  const heading = editor.querySelector('input');
  assert.equal(heading.value, 'User focused');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(heading, 'People first');
    heading.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await act(async () => heading.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true })));
  await act(async () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  const last = written.at(-1);
  assert.ok(last, 'the edit was written');
  assert.ok(
    written.every((operation) => operation.text.includes('People first')),
    'no write puts the old words back',
  );
  assert.equal(last.kind, 'value');
  assert.equal(last.name, 'features');
  const items = modules.arrayItems(last.text, 0, 'bindable');
  assert.deepEqual(
    items[0].fields.map((field) => [field.key, field.text]),
    [
      ['heading', 'People first'],
      ['icon', 'featureFocus'],
      ['text', 'lorem.replace("dolor sit", "<strong>dolor sit</strong>")'],
    ],
    'only the heading changed; the name and the code are kept',
  );
  await act(async () => root.unmount());
});

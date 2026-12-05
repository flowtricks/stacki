// Goal: a frontmatter list of records whose fields read other names and hold code (`features` in the owner's page:
// `icon: featureFocus`, `text: lorem.replace(…)`) is drawn as the records editor, never as one code chip: a flat row
// per item named by its first words, each field typed by its own value (a text box, a picker of names, one code
// field for the one expression), a grip to drag and no up or down arrow, × and + Add item. Every edit goes through
// the host's one writer as the whole new value, with only the edited bytes changed.
//
// Method: the panel's own components, bundled with esbuild and rendered in jsdom with React against a page parsed by
// main's real parser and a fake host that records what it is asked to write. The disclosure is opened by its row,
// fields are edited as a person would (type, then leave the box), and the written value text is compared with the
// list as written. The stylesheet is read as text for any border or outline: the rows are set apart by fills only.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');
const { parsePage } = require('#dist/electron/parse/astroParser.js');

const directory = repoPath('node_modules/.stacki-test/frontmatter-records');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'frontmatter-records.cjs');
buildSync({
  stdin: {
    contents: ["export { default as FrontmatterManager } from './src/features/props/frontmatter/FrontmatterManager';"].join('\n'),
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
global.IS_REACT_ACT_ENVIRONMENT = true;
installPopupDOM(dom.window);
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
  { heading: "Global", icon: featureGlobal, text: lorem },
  { heading: "User focused", icon: featureFocus, text: lorem },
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

function hostOf(file, written) {
  return {
    file,
    pagePath: 'src/pages/index.astro',
    components: [],
    apply: (operation) => {
      written.push(operation);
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

// The panel with `features` opened, as a person opens it from its row.
async function opened(written) {
  const container = document.getElementById('root');
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(modules.FrontmatterManager, { host: hostOf(fileOf(PAGE), written), projectPath: '/project' })));
  const variable = container.querySelector('.fm-variable[data-fm-variable="features"]');
  assert.ok(variable, 'features has a row');
  if (variable.querySelector('.fm-records') === null) {
    const toggle = variable.querySelector('[aria-expanded]');
    assert.ok(toggle, 'features is a disclosure');
    await act(async () => toggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  }
  const records = variable.querySelector('.fm-records');
  assert.ok(records, 'features opens as the records editor');
  return { container, root, variable, records };
}

const fieldOf = (records, row, key) => records.querySelector(`.fm-record[data-fm-record="${row}"] .fm-record-field[data-fm-field="${key}"]`);

test('features is rows of typed fields, with one code field for its one expression', async () => {
  const { root, variable, records } = await opened([]);
  assert.equal(variable.querySelector('.fm-code-expression') ?? undefined, undefined, 'The list is not shown as a code chip');
  const names = [...records.querySelectorAll('.fm-record-name')].map((node) => node.textContent);
  assert.deepEqual(names, ['User focused', 'Global', 'Global', 'User focused']);
  assert.equal(fieldOf(records, 0, 'heading').querySelector('input').value, 'User focused');
  assert.equal(records.querySelectorAll('.fm-record-reference').length, 7, 'Every icon and every lorem is a name picker');
  assert.match(fieldOf(records, 0, 'icon').querySelector('.dd-label').textContent, /featureFocus/);
  assert.match(fieldOf(records, 1, 'text').querySelector('.dd-label').textContent, /lorem/);
  const code = records.querySelectorAll('.fm-record-code');
  assert.equal(code.length, 1, 'Only the expression is code');
  assert.ok(fieldOf(records, 0, 'text').querySelector('.fm-record-code'), 'It is the first row’s text');
  assert.match(code[0].textContent, /lorem\.replace\("dolor sit", "<strong>dolor sit<\/strong>"\)/);
  assert.equal(records.querySelectorAll('.fm-record-grip').length, 4, 'Each row has a grip to drag');
  assert.equal(records.querySelectorAll('select').length, 0, 'No native select');
  assert.doesNotMatch(records.innerHTML, /move up|move down|arrow-up|arrow-down/i, 'Rows never move by arrows');
  await act(async () => root.unmount());
});

test('a typed word writes the list with only that word changed', async () => {
  const written = [];
  const { root, records } = await opened(written);
  const input = fieldOf(records, 1, 'heading').querySelector('input');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(input, 'Worldwide');
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await act(async () => input.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true })));
  assert.equal(written.length, 1);
  assert.deepEqual(written[0], {
    kind: 'value',
    name: 'features',
    text: LIST.replace(
      '{ heading: "Global", icon: featureGlobal, text: lorem },\n  { heading: "Global"',
      '{ heading: "Worldwide", icon: featureGlobal, text: lorem },\n  { heading: "Global"',
    ),
  });
  await act(async () => root.unmount());
});

test('+ Add item writes a row shaped like the others; × removes its row', async () => {
  const written = [];
  const { root, records } = await opened(written);
  const add = records.querySelector('.fm-record-add');
  await act(async () => add.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  assert.equal(written[0].text, LIST.replace('text: lorem },\n]', 'text: lorem },\n{ heading: "", icon: featureFocus, text: lorem }]'));
  const remove = records.querySelector('.fm-record[data-fm-record="2"] .fm-record-remove');
  await act(async () => remove.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  assert.equal(written[1].text, LIST.replace('  { heading: "Global", icon: featureGlobal, text: lorem },\n  { heading: "User', '  { heading: "User'));
  await act(async () => root.unmount());
});

test('the records stylesheet sets rows apart by fills, never by borders or outlines', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/features/props/frontmatter/recordsField.css'), 'utf8');
  const declarations = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|[;{\s])(border(-[a-z-]+)?|outline|box-shadow)\s*:\s*[^;]+/g) ?? [];
  const drawn = declarations.filter((declaration) => !/:\s*(0|none)\s*$/.test(declaration.trim()) && !/border-radius/.test(declaration));
  assert.deepEqual(drawn, []);
});

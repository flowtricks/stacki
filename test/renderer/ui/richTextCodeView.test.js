// Goal: the rich text editor has no source button of its own, so every place that draws it offers a label's `{}`
// to see and edit the content as saved: content fields (a field, a list item, a record's value), project CMS fields
// and lists, and a connected CMS's text, Markdown and block fields. Opening or closing the code writes nothing, an
// edit writes exactly what was typed (line breaks, tabs and Windows line endings kept), and a role without code
// access is offered no `{}`.
// Method: the real components are bundled together, drawn with React in JSDOM, their `{}` pressed and their CodeMirror
// document read and edited; every write is recorded and compared byte for byte. No project is read.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');

const output = repoPath('node_modules/.stacki-test/rich-text-code-view.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: `export { FieldRow } from './src/features/content/ContentFields';
      export { default as CmsField } from './src/features/cms/CmsField';
      export { RemoteField } from './src/features/cms/RemoteField';
      export { default as HtmlField } from './src/ui/HtmlField';
      export { default as MarkdownField } from './src/ui/MarkdownField';
      export { CodeAccess } from './src/ui/CodeAccess';
      export { default as PropField } from './src/features/props/PropField';
      export { codeEdges } from './src/ui/RawCodeView';
      export { EditorView } from '@codemirror/view';`,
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
  'navigator',
  'Node',
  'Element',
  'HTMLElement',
  'HTMLInputElement',
  'MutationObserver',
  'DOMRect',
  'Window',
  'KeyboardEvent',
  'MouseEvent',
]) {
  Object.defineProperty(global, name, { value: dom.window[name], configurable: true, writable: true });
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
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
dom.window.Range.prototype.getBoundingClientRect = () => new dom.window.DOMRect();
dom.window.Range.prototype.getClientRects = () => [];
dom.window.document.execCommand = () => true;
installPopupDOM(dom.window);
window.avb = { listAssets: async () => ({ entries: [] }), onAssetsChanged: () => () => {} };

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const modules = require(output);

// As a site writes it: two lines, a tab, and markup the editor would respell (`<br />`, an entity).
const HTML = '<p>One&nbsp;<br />\n\t<strong>two</strong></p>\n';

const container = () => document.getElementById('root');
const codeButtons = () => [...container().querySelectorAll('button.prop-expr-toggle')];
const click = (element) => act(async () => element.click());
const editors = () => [...container().querySelectorAll('.rich-raw-code .cm-editor')].map((element) => modules.EditorView.findFromDOM(element));

// Draws a component that holds its own value, as its host does, and records every write.
async function withField(options, work) {
  const writes = [];
  let latest = options.value;
  function Host() {
    const [value, setValue] = React.useState(options.value);
    latest = value;
    const element = options.draw(value, (next) => {
      writes.push(next);
      setValue(next);
    });
    return options.code === 'none' ? React.createElement(modules.CodeAccess.Provider, { value: false }, element) : element;
  }
  const root = createRoot(container());
  try {
    await act(async () => root.render(React.createElement(Host)));
    await work({ writes, value: () => latest });
  } finally {
    await act(async () => root.unmount());
  }
}

// The one `{}` there is: pressed it shows the content as saved, pressed again the editor, and neither writes. Then an
// edit in the code writes exactly the typed text, and taking every tag out leaves the code open.
async function checkCodeView({ writes }, saved, edit) {
  assert.equal(codeButtons().length, 1, 'one {} for the one rich text value');
  const button = codeButtons()[0];
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  await click(button);
  const [view] = editors();
  assert.ok(view !== undefined, 'the {} shows a code editor');
  assert.ok(container().querySelector('.html-field') === null, 'in place of the rich text editor');
  // The line breaks around the content are kept but not shown (RawCodeView.tsx).
  assert.equal(view.state.doc.toString(), modules.codeEdges(saved).core.replaceAll('\r\n', '\n'), 'the code is the content as saved');
  await click(codeButtons()[0]);
  assert.ok(container().querySelector('.html-field') !== null, 'and the {} goes back to the editor');
  assert.deepEqual(writes, [], 'viewing the code writes nothing');
  await click(codeButtons()[0]);
  const [again] = editors();
  const at = again.state.doc.toString().indexOf(edit.find);
  assert.ok(at >= 0, 'the text to edit is in the code');
  await act(async () => again.dispatch({ changes: { from: at, to: at + edit.find.length, insert: edit.insert } }));
  assert.equal(writes.length, 1, 'one edit, one write');
  await act(async () => again.dispatch({ changes: { from: 0, to: again.state.doc.length, insert: 'plain' } }));
  assert.equal(editors().length, 1, 'code with no tag left stays open');
  assert.equal(codeButtons().length, 1);
}

test('the rich text toolbar has formatting only: no HTML, Markdown, Visual or Format button', async () => {
  for (const [component, value] of [
    [modules.HtmlField, HTML],
    [modules.MarkdownField, '# Title\n\nWords\n'],
  ]) {
    await withField({ value, draw: (current, onChange) => React.createElement(component, { value: current, label: 'Body', onChange }) }, ({ writes }) => {
      const words = [...container().querySelectorAll('.html-toolbar button')].map((button) => button.textContent.trim());
      for (const gone of ['HTML', 'Markdown', 'Visual', 'Format']) {
        assert.ok(!words.includes(gone), `no ${gone} button`);
      }
      assert.ok(container().querySelector('.html-toolbar [aria-label="Bold"]') !== null, 'the formatting buttons remain');
      assert.deepEqual(writes, [], 'opening writes nothing');
    });
  }
});

test('markup the editor cannot show locks it and says to edit it as code, with nothing written', async () => {
  const value = '<p>Keep</p><section>this</section>';
  await withField({ value, draw: (current, onChange) => React.createElement(modules.HtmlField, { value: current, onChange }) }, ({ writes }) => {
    assert.ok(container().querySelector('.html-toolbar-controls').disabled);
    assert.match(container().querySelector('.html-notice').textContent, /Edit it as code to keep it\./);
    assert.deepEqual(writes, []);
  });
});

const fieldContext = {
  projectPath: '/project',
  baseDir: 'src/content',
  parsed: false,
  parserNote: undefined,
  expanded: new Set(),
  expand() {},
  inFile: () => true,
  issueAt: () => undefined,
};
const textField = { key: 'body', label: 'Body', control: 'text', required: true, nullable: false, constraints: {} };
const contentRow = (field) => (value, onChange) => React.createElement(modules.FieldRow, { field, value, context: fieldContext, path: ['body'], onChange });

const contentPlaces = [
  { name: 'a content field', field: textField, wrap: (html) => html, read: (value) => value },
  {
    name: 'a content list item',
    field: { ...textField, control: 'list', item: { ...textField, label: undefined } },
    wrap: (html) => [html],
    read: (value) => value[0],
  },
  {
    name: 'a content record value',
    field: { ...textField, control: 'record', value: { ...textField, label: undefined } },
    wrap: (html) => ({ intro: html }),
    read: (value) => value.intro,
  },
];

for (const place of contentPlaces) {
  test(`${place.name} offers {} that shows and edits the source exactly`, async () => {
    const options = { value: place.wrap(HTML), draw: contentRow(place.field) };
    await withField(options, async (field) => {
      await checkCodeView(field, HTML, { find: 'two', insert: 'three' });
      assert.equal(place.read(field.writes[0]), HTML.replace('two', 'three'));
    });
    await withField({ ...options, code: 'none' }, ({ writes }) => {
      assert.ok(container().querySelector('.html-field') !== null);
      assert.equal(codeButtons().length, 0, 'a role without code access is offered no code');
      assert.deepEqual(writes, []);
    });
  });
}

test('content with Windows line endings keeps them through the code view', async () => {
  const windows = HTML.replaceAll('\n', '\r\n');
  await withField({ value: windows, draw: contentRow(textField) }, async (field) => {
    await checkCodeView(field, windows, { find: 'two', insert: 'three' });
    assert.equal(field.writes[0], windows.replace('two', 'three'));
  });
});

const cmsField = (type) => (value, onChange) =>
  React.createElement(modules.CmsField, { label: 'Body', type, value, onChange, projectPath: '/project', baseDir: 'src/data' });

for (const place of [
  { name: 'a project CMS field', type: 'text', wrap: (html) => html, read: (value) => value },
  { name: 'a project CMS list entry', type: 'list', wrap: (html) => [html], read: (value) => value[0] },
]) {
  test(`${place.name} offers {} that shows and edits the source exactly`, async () => {
    await withField({ value: place.wrap(HTML), draw: cmsField(place.type) }, async (field) => {
      await checkCodeView(field, HTML, { find: 'two', insert: 'three' });
      assert.deepEqual(place.read(field.writes[0]), HTML.replace('two', 'three'));
    });
  });
}

const remoteContext = { projectPath: '/project', connectionId: 'site', assets: new Map(), addAsset() {}, folder: '', file: undefined, depth: 0 };
const remoteField = (type) => (value, onChange) =>
  React.createElement(modules.RemoteField, {
    field: { name: 'body', title: 'Body', description: '', required: false, rules: [], type },
    value,
    context: remoteContext,
    onChange,
  });

for (const kind of ['string', 'text']) {
  test(`a connected CMS ${kind} field holding HTML offers {} that keeps its line breaks`, async () => {
    await withField({ value: HTML, draw: remoteField({ kind, options: [] }) }, async (field) => {
      await checkCodeView(field, HTML, { find: 'two', insert: 'three' });
      assert.equal(field.writes[0], HTML.replace('two', 'three'));
    });
  });
}

test('a connected CMS Markdown field offers {} with the Markdown as saved', async () => {
  const markdown = '#  Title\n\n*  one\n*  two\n';
  await withField({ value: markdown, draw: remoteField({ kind: 'text', options: [], format: 'markdown' }) }, async ({ writes }) => {
    assert.equal(codeButtons().length, 1);
    await click(codeButtons()[0]);
    assert.equal(editors()[0].state.doc.toString(), markdown.trimEnd(), 'the Markdown as saved, its closing newline kept but not shown');
    await click(codeButtons()[0]);
    assert.deepEqual(writes, []);
  });
});

test('a rich text item of a connected CMS list offers {} with its stored blocks', async () => {
  const blocks = [{ _type: 'block', _key: 'a', style: 'normal', markDefs: [], children: [{ _type: 'span', _key: 'b', text: 'Hello', marks: [] }] }];
  await withField({ value: [blocks], draw: remoteField({ kind: 'array', of: [{ kind: 'richText' }] }) }, async ({ writes }) => {
    await click(container().querySelector('.remote-cms-list-row.is-opens'));
    // The list's own `{}` (the whole list as code, structuredCodeField.test.js) comes first; the opened item's follows.
    assert.equal(codeButtons().length, 2, 'the list has its {}, and the opened item its own');
    await click(codeButtons()[1]);
    assert.deepEqual(JSON.parse(editors()[0].state.doc.toString()), blocks);
    await click(codeButtons()[1]);
    assert.deepEqual(writes, []);
  });
});

// A component's rich text prop keeps the {} every prop field has: the value as text, chips and all.
test('a rich text prop offers {} with the value as saved, and viewing it writes nothing', async () => {
  const draw = (value, onChange) =>
    React.createElement(modules.PropField, {
      field: { name: 'body', type: 'string', optional: true },
      value: { type: 'string', value },
      onChange: (next) => onChange(next?.value ?? ''),
    });
  await withField({ value: HTML, draw }, async ({ writes }) => {
    assert.ok(container().querySelector('.html-field') !== null);
    assert.equal(codeButtons().length, 1);
    await click(codeButtons()[0]);
    const input = container().querySelector('.bind-row [contenteditable="true"]');
    assert.equal(input.textContent, HTML);
    await click(codeButtons()[0]);
    assert.ok(container().querySelector('.html-field') !== null);
    assert.deepEqual(writes, []);
  });
});

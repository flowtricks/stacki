// Goal: a loop whose callback runs code before its markup shows that code as its first Navigator row, "Code",
// naming what it declares; a click on it selects the code, which the Code panel shows as exactly those lines of the
// file, nothing structural acts on, the Settings tab shows highlighted, and the data picker offers what it declares
// to the markup inside the loop. A loop written as markup has no such row, and an expression that runs code of its
// own reads as Code where it stands.
// Method: a fixture page parsed by the shipping parser with offsets, as the app reads one. The real StructurePanel
// renders in JSDOM with the row turned on, a row inside the loop selected so the loop is open; the row is clicked
// and double-clicked through the DOM. The pure rules the shell asks (the Code panel's range, structural selection,
// the panel's names, the data tree, loop scope) are bundled from their sources and called on the same model, and
// the Settings panel's view renders in JSDOM.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { parsePage } = require('#dist/electron/parse/astroParser.js');
const { repoPath } = require('../../helpers/sources.js');

const buildDirectory = repoPath('node_modules/.stacki-test');
const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

const PAGE = [
  '---',
  'const items = [{ title: "a", slug: "a" }];',
  'const cond = true;',
  'const typedItems: Item[] = [];',
  '---',
  '<ul class="declared">',
  '  {items.map((item) => {',
  '    const label = item.title.toUpperCase();',
  '    const href = `/x/${item.slug}`;',
  '    return (',
  '      <li><a href={href}>{label}</a></li>',
  '    );',
  '  })}',
  '</ul>',
  '<ul class="plain">{items.map((item) => (<li>{item.title}</li>))}</ul>',
  '<div class="iife">{(() => { const total = items.length; return <p>{total}</p>; })()}</div>',
  '<div class="nested">{cond && (() => { const top = items.slice(0, 2); return <ol>{top.map((item) => { const t = item.title; return <li>{t}</li>; })}</ol>; })()}</div>',
  '<ul class="early">{items.map((item) => { const t = item.title; if (t) { return <li>{t}</li>; } return <p>none</p>; })}</ul>',
  '<ul class="typed">{items.map((item) => { const label: string = item.title; let tags: string[] = []; const n = 1; return <li>{label}</li>; })}</ul>',
  '',
].join('\n');

const bundle = async (contents, name) => {
  const outfile = path.join(buildDirectory, name);
  await esbuild.build({
    stdin: { contents, resolveDir: repoPath('.'), loader: 'tsx' },
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
    loader: { '.css': 'empty' },
    logLevel: 'silent',
  });
  return require(outfile);
};

function installDom() {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
  global.window = dom.window;
  global.document = dom.window.document;
  global.navigator = dom.window.navigator;
  global.Element = dom.window.Element;
  global.HTMLElement = dom.window.HTMLElement;
  global.Node = dom.window.Node;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  dom.window.Element.prototype.scrollIntoView = function scrollIntoView() {};
  return dom;
}

function model() {
  const parsed = parsePage(PAGE, { locs: true });
  assert.equal(parsed.editable, true, 'the fixture parses');
  return parsed.model;
}

const byClass = (nodes, name) => nodes.find((node) => node.kind === 'element' && node.props?.class?.value === name);

function checkRules(app, page) {
  const declared = byClass(page.nodes, 'declared');
  const loop = declared.children[0];
  assert.equal(loop.kind, 'map');
  const codeId = app.templateCodeRowId(loop.id);
  assert.equal(app.templateCodeOwnerOf(codeId), loop.id);
  assert.equal(app.templateCodeOwnerOf(loop.id), undefined, 'a node id is no Code row');
  assert.throws(() => app.templateCodeRowId(''), /a Code row belongs to a loop/);
  // The Code panel shows exactly the declarations.
  const range = app.sourceRangeForSelection(page, codeId, PAGE.length);
  assert.equal(PAGE.slice(range.from, range.to), 'const label = item.title.toUpperCase();\n    const href = `/x/${item.slug}`;');
  // Nothing structural takes the row: Delete there must not delete the loop.
  assert.equal(app.structuralSelection(codeId, undefined), undefined);
  assert.equal(app.structuralSelection(loop.id, undefined), loop.id);
  // A plain loop has no code, and its row id selects nothing.
  const plain = byClass(page.nodes, 'plain').children[0];
  assert.equal(app.templateCodeOf(plain), undefined);
  assert.equal(app.templateCodeSelectionOf(page.nodes, app.templateCodeRowId(plain.id)), undefined);
  // The data picker offers what the code declares to the markup inside, with its kind, under its own heading.
  const anchor = loop.children[0].children[0];
  const ancestors = [declared, loop, loop.children[0], anchor];
  const scope = app.loopScopeOf(page, ancestors);
  assert.deepEqual(
    scope.ancestorCode.map((entry) => `${entry.name}:${entry.kind}`),
    ['label:text', 'href:text'],
  );
  const tree = app.dataTree(scope);
  const code = tree.filter((node) => node.section === 'loop-code');
  assert.deepEqual(
    code.map((node) => `${node.path}:${node.kind}`),
    ['href:text', 'label:text'],
  );
  assert.ok(tree.findIndex((node) => node.section === 'loop') < tree.findIndex((node) => node.section === 'loop-code'), 'the item comes first');
  assert.equal(app.sectionHeading('loop-code', undefined), 'Loop code');
  // Typed names carry their written type into the picker, and it wins over the value's kind.
  const typed = byClass(page.nodes, 'typed');
  const typedLoop = typed.children[0];
  const typedTree = app.dataTree(app.loopScopeOf(page, [typed, typedLoop, typedLoop.children[0]]));
  const typedCode = typedTree.filter((node) => node.section === 'loop-code');
  assert.deepEqual(
    typedCode.map((node) => [node.path, node.kind, node.declaredType, node.note]),
    [
      ['n', 'number', undefined, undefined],
      ['tags', 'list', 'string[]', 'string[]'],
      ['label', 'text', 'string', 'string'],
    ],
  );
  // The frontmatter's typed declarations are values too, with their type.
  const typedValue = typedTree.find((node) => node.path === 'typedItems');
  assert.equal(typedValue?.declaredType, 'Item[]');
  assert.equal(app.templateCodeNamesText(app.templateCodeOf(typedLoop).names), 'label: string, tags: string[], n');
  // Outside the loop nothing it declares is in scope.
  assert.deepEqual(app.loopScopeOf(page, [declared]).ancestorCode, []);
  // A move out of the loop drops bindings to the declared names, as to the item.
  assert.deepEqual(app.loopVarsAt(page.nodes, anchor.id, app.templateCodeNames).sort(), ['href', 'item', 'label']);
  return { loop, codeId };
}

async function checkNavigator(StructurePanel, page, loop, codeId) {
  const dom = installDom();
  const React = require('react');
  const { act } = require('react');
  const { createRoot } = require('react-dom/client');
  const container = dom.window.document.getElementById('root');
  const reactRoot = createRoot(container);
  const selected = [];
  const opened = [];
  const render = (selectedId) =>
    React.createElement(StructurePanel, {
      pageState: { editable: true, model: page, source: PAGE },
      layouts: [],
      currentLayoutName: '',
      selectedId,
      templateCodeRows: true,
      onSelect: (id) => selected.push(id),
      onOpenCode: (id) => opened.push(id),
      onChangeLayout: () => {},
      onDropComponent: () => {},
      onMoveNode: () => {},
      onRemoveNode: () => {},
      onCopyNode: () => {},
      onDuplicateNode: () => {},
      onPasteNode: () => {},
      onCodeChange: () => {},
      onOpenCodePanel: () => {},
      hasClipboard: false,
    });
  // A row inside the loop is selected, so the loop is open.
  await act(async () => {
    reactRoot.render(render(loop.children[0].id));
    await settle(20);
  });
  const rows = () => [...container.querySelectorAll('.structure-node.is-code')];
  assert.equal(rows().length, 1, 'only the open declaring loop draws a Code row');
  const row = rows()[0];
  assert.equal(row.dataset.codeOf, loop.id);
  assert.equal(row.querySelector('.label').textContent, 'Code');
  assert.equal(row.querySelector('.prop-preview').textContent, 'label, href');
  assert.equal(row.title, 'Code that runs before this loop’s items are drawn');
  // It is the loop's first row, above the markup it returns.
  const loopRow = container.querySelector(`.structure-node[data-node-id="${loop.id}"]`);
  const childRow = container.querySelector(`.structure-node[data-node-id="${loop.children[0].id}"]`);
  assert.ok(loopRow.compareDocumentPosition(row) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.ok(row.compareDocumentPosition(childRow) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.equal(row.hasAttribute('draggable'), false, 'the code is never dragged');
  await act(async () => {
    row.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    row.dispatchEvent(new dom.window.MouseEvent('dblclick', { bubbles: true }));
    await settle(10);
  });
  assert.deepEqual(selected, [codeId]);
  assert.deepEqual(opened, [codeId]);
  await act(async () => {
    reactRoot.render(render(codeId));
    await settle(20);
  });
  assert.ok(rows()[0].classList.contains('selected'), 'the selected Code row reads as selected');
  assert.ok(!loopRow.classList.contains('selected'), 'its loop is not the selection');
  // Every loop open: the plain loop and the nested one inside the expression stay without a row.
  await act(async () => {
    container.querySelector('.panel-header button').click();
    await settle(20);
  });
  assert.deepEqual(
    rows().map((entry) => entry.dataset.codeOf),
    [loop.id, byClass(page.nodes, 'early').children[0].id, byClass(page.nodes, 'typed').children[0].id],
  );
  // A typed name shows its type beside it, muted; the tooltip of the names reads them all.
  const typedPreview = rows()[2].querySelector('.prop-preview');
  assert.equal(typedPreview.textContent, 'label: string, tags: string[], n');
  assert.deepEqual(
    [...typedPreview.querySelectorAll('.template-code-type')].map((entry) => entry.textContent),
    [': string', ': string[]'],
  );
  assert.equal(typedPreview.title, 'label: string, tags: string[], n');
  assert.equal(rows()[1].title, 'Code that runs as this loop draws its items, and chooses what each one shows');
  // An expression that runs its own code reads as Code, with what it declares, where it stands.
  const iife = byClass(page.nodes, 'iife').children[0];
  const iifeRow = container.querySelector(`.structure-node[data-node-id="${iife.id}"]`);
  assert.equal(iifeRow.querySelector('.label').textContent, 'Code · total');
  assert.equal(iifeRow.querySelector('.label').title, 'Code that draws part of this page. Edit it in the Code panel.');
  const nested = byClass(page.nodes, 'nested').children[0];
  assert.equal(container.querySelector(`.structure-node[data-node-id="${nested.id}"] .label`).textContent, 'Code · top');
  await act(async () => reactRoot.unmount());
}

async function checkPanel(TemplateCodePanel, selection) {
  const dom = installDom();
  const React = require('react');
  const { act } = require('react');
  const { createRoot } = require('react-dom/client');
  const container = dom.window.document.getElementById('root');
  const reactRoot = createRoot(container);
  let opened = 0;
  await act(async () => {
    reactRoot.render(React.createElement(TemplateCodePanel, { selection, onOpenCodePanel: () => (opened += 1) }));
    await settle(20);
  });
  assert.equal(container.querySelector('.panel-header h2').textContent, 'Code');
  assert.equal(container.querySelector('.panel-header h2').title, 'Code that runs before this loop’s items are drawn');
  assert.equal(container.querySelector('.template-code-names code').textContent, 'label, href');
  // Read only and highlighted, the shared CodeBlock, with the lines as they read on their own.
  assert.equal(
    container.querySelector('.template-code-block pre.code-block').textContent,
    'const label = item.title.toUpperCase();\nconst href = `/x/${item.slug}`;',
  );
  assert.equal(container.querySelectorAll('textarea, input, [contenteditable]').length, 0, 'nothing in the panel edits the code');
  await act(async () => {
    container.querySelector('button.primary').click();
    await settle(5);
  });
  assert.equal(opened, 1, 'Edit code opens the Code panel');
  await act(async () => reactRoot.unmount());
}

(async () => {
  fs.mkdirSync(buildDirectory, { recursive: true });
  const app = await bundle(
    [
      "export { templateCodeNames, templateCodeNamesText, templateCodeOf, templateCodeOwnerOf, templateCodeRowId, templateCodeSelectionOf } from './src/editor/templateCodeRow';",
      "export { sourceRangeForSelection } from './src/features/code/codePanelModel';",
      "export { structuralSelection } from './src/app/model/selectionStructure';",
      "export { loopScopeOf } from './src/app/state/appViewModel';",
      "export { dataTree } from './src/editor/dataSuggest';",
      "export { sectionHeading } from './src/features/props/dataPickerModel';",
      "export { loopVarsAt } from './src/editor/loopBindings';",
    ].join('\n'),
    'template-code-rules.cjs',
  );
  const page = model();
  const { loop, codeId } = checkRules(app, page);
  const { default: StructurePanel } = await bundle("export { default } from './src/features/structure/StructurePanel';", 'template-code-navigator.cjs');
  await checkNavigator(StructurePanel, page, loop, codeId);
  const { TemplateCodePanel } = await bundle("export { TemplateCodePanel } from './src/features/props/TemplateCodePanel';", 'template-code-panel.cjs');
  await checkPanel(TemplateCodePanel, app.templateCodeSelectionOf(page.nodes, codeId));
  console.log('template-code-row: all checks passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});

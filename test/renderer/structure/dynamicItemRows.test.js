// Goal: a page built from CMS sections lists each loop item's `<Block>` in the Navigator as the component it renders
// (Hero, Section, Cta), in render order, with the item's type beside it; an item whose type the lookup does not have
// keeps the tag's own name, muted, with a tooltip saying why. A click selects the node as that copy of it, a double
// click opens the component, and the canvas's copies map onto the same rows (a copy that renders nothing is skipped).
// Settings shows the props the copy passes, and an edit is written to the data file at the place it was read from.
// Method: the fixture test/fixtures/pageBlocks is read by the shipping parser and dynamic-component reader; the
// renderer's helpers (src/features/dynamicBlocks, src/app/shell/dynamicBlocks.ts) are bundled from source and called
// on that answer; the real StructurePanel renders in JSDOM with the rows the shell builds, and the rows are clicked
// and double-clicked through the DOM.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { parsePage } = require('#dist/electron/parse/astroParser.js');
const { readDynamicTags } = require('#dist/electron/properties/dynamicComponents/pageDynamicTags.js');
const { projectModuleHost } = require('#dist/electron/properties/dynamicComponents/moduleHost.js');
const { repoPath } = require('../../helpers/sources.js');

const buildDirectory = repoPath('node_modules/.stacki-test');
const FIXTURE = repoPath('test/fixtures/pageBlocks');
const PAGE_FILE = path.join(FIXTURE, 'src/pages/index.astro');
// One task boundary: the render and its effects land inside act; the panels draw synchronously, so nothing is timed.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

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

function checkHelpers(helpers, source, reply) {
  const tags = helpers.indexDynamicTags(reply);
  const tag = tags.get('0.0.0');
  assert.ok(tag, 'the tag is indexed by its tree path');
  // Rows: every copy, in render order; the one that renders nothing has no place among the canvas's copies.
  const rows = helpers.dynamicRowsOf(tag);
  assert.deepEqual(
    rows.map((row) => [row.key, row.occurrence]),
    [
      ['0', 0],
      ['1', 1],
      ['2', 2],
      ['3', undefined],
    ],
  );
  // The canvas's third copy is the Cta; a click with no copy named is on the first.
  assert.equal(helpers.dynamicCopyAt({ dynamicTags: tags }, 'src/pages/index.astro|0.0.0', 2).copy.outcome.component.name, 'Cta');
  assert.equal(helpers.dynamicCopyAt({ dynamicTags: tags }, '0.0.0', undefined).copy.outcome.component.name, 'Hero');
  assert.equal(helpers.dynamicCopyAt({ dynamicTags: tags }, '0.0.0', 7), undefined, 'a copy the canvas does not draw names nothing');
  assert.equal(helpers.dynamicCopyAt({ dynamicTags: tags }, '0.1', 0), undefined, 'another node is no dynamic tag');
  // The props as the attributes Settings edits, and back.
  const hero = rows[0].copy;
  assert.deepEqual(helpers.copyAttrs(hero).title, { type: 'string', value: 'Build pages from blocks' });
  assert.deepEqual(helpers.dataOfAttr({ type: 'string', value: 'Hi' }), { ok: true, value: 'Hi' });
  assert.deepEqual(helpers.dataOfAttr({ type: 'expr', value: '3' }), { ok: true, value: 3 });
  assert.deepEqual(helpers.dataOfAttr({ type: 'expr', value: '["a", 1]' }), { ok: true, value: ['a', 1] });
  assert.deepEqual(helpers.dataOfAttr({ type: 'bare' }), { ok: true, value: true });
  assert.deepEqual(helpers.dataOfAttr(undefined), { ok: true, value: undefined });
  assert.deepEqual(helpers.dataOfAttr({ type: 'expr', value: 'title.toUpperCase()' }), { ok: false, error: 'code' });
  assert.deepEqual(helpers.dataOfAttr({ type: 'spread', value: 'rest' }), { ok: false, error: 'code' });
  // Where an edit is written: the prop's own place, or beside the item's other props for one it leaves out.
  assert.deepEqual(helpers.originOfProp(hero, 'title'), { file: 'src/content/home.json', pointer: ['sections', 0, 'title'] });
  assert.deepEqual(helpers.originOfProp(rows[1].copy, 'subtitle'), { file: 'src/content/home.json', pointer: ['sections', 1, 'subtitle'] });
  // A written value lands at that place in the file's data, and nowhere else.
  const data = JSON.parse(fs.readFileSync(path.join(FIXTURE, 'src/content/home.json'), 'utf8'));
  const written = helpers.dataWithPointer(data, helpers.originOfProp(hero, 'title').pointer, 'New title');
  assert.equal(written.sections[0].title, 'New title');
  assert.deepEqual(written.sections.slice(1), data.sections.slice(1));
  assert.ok(source.includes('{...(props as any)}'), 'the page’s markup is what it was: edits go to the data');
  return tags;
}

async function checkNavigator(StructurePanel, helpers, tags, page) {
  const dom = installDom();
  const React = require('react');
  const { act } = require('react');
  const { createRoot } = require('react-dom/client');
  const container = dom.window.document.getElementById('root');
  const reactRoot = createRoot(container);
  const loop = page.nodes[0].children[0];
  const block = loop.children[0];
  const picked = [];
  const opened = [];
  const render = (selectedId, occurrence) => {
    const canvasCopy = occurrence === undefined ? undefined : { nodeId: block.id, occurrence, copies: 3, iterations: undefined };
    const itemRows = helpers.dynamicItemRows({ dynamicTags: tags, model: page, selectedId, canvasCopy }, helpers.ENGLISH_TRANSLATE);
    return React.createElement(StructurePanel, {
      pageState: { editable: true, model: page, source: '' },
      layouts: [],
      currentLayoutName: 'BaseLayout',
      selectedId,
      itemRows,
      onSelectItem: (id, at) => picked.push([id, at]),
      onOpenItem: (id, at) => opened.push([id, at]),
      onSelect: () => {},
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
  };
  await act(async () => {
    reactRoot.render(render(block.id, 2));
    await settle();
  });
  const rows = () => [...container.querySelectorAll('.structure-node.is-item')];
  assert.deepEqual(
    rows().map((row) => row.querySelector('.label').textContent),
    ['Hero', 'Section', 'Cta', 'Block'],
    'each section is the component it renders; the unknown type keeps the tag',
  );
  assert.deepEqual(
    rows().map((row) => row.querySelector('.prop-preview')?.textContent),
    ['hero', 'section', 'cta', 'gallery'],
  );
  assert.ok(rows()[0].classList.contains('is-component'), 'a resolved item reads as a component');
  assert.ok(rows()[3].classList.contains('is-unresolved'), 'an unresolved item does not');
  assert.equal(rows()[3].getAttribute('data-tooltip'), 'No component is set for “gallery”, so this section isn’t shown on the page.');
  assert.equal(rows()[0].getAttribute('data-tooltip'), 'Hero, for the section “hero”. Double-click to edit the component.');
  assert.deepEqual(
    rows().map((row) => row.classList.contains('selected')),
    [false, false, true, false],
    'the canvas copy the selection is on is the selected row',
  );
  assert.equal(container.querySelectorAll(`.structure-node[data-node-id="${block.id}"]:not(.is-item)`).length, 0, 'the generic Block row is replaced');
  await act(async () => {
    rows()[1].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    rows()[1].dispatchEvent(new dom.window.MouseEvent('dblclick', { bubbles: true }));
    rows()[3].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    rows()[3].dispatchEvent(new dom.window.MouseEvent('dblclick', { bubbles: true }));
    await settle();
  });
  assert.deepEqual(picked, [
    [block.id, 1],
    [block.id, undefined],
  ]);
  assert.deepEqual(opened, [[block.id, 1]], 'only a resolved item opens a component');
  for (const row of rows()) {
    assert.equal(row.hasAttribute('draggable'), false, 'items come from data: never dragged');
  }
  await act(async () => reactRoot.unmount());
}

(async () => {
  const source = fs.readFileSync(PAGE_FILE, 'utf8');
  const reply = readDynamicTags({ source, file: PAGE_FILE, host: projectModuleHost(FIXTURE) });
  const parsed = parsePage(source, { locs: true });
  assert.equal(parsed.editable, true, 'the fixture parses');
  const helpers = await bundle(
    [
      "export * from './src/features/dynamicBlocks/dynamicCopies';",
      "export { dynamicCopyAt, dynamicItemRows } from './src/app/shell/dynamicBlocks';",
      "export { originOfProp } from './src/app/shell/dynamicSettings';",
      "export { dataWithPointer } from './shared/page/dynamicComponents';",
      "export { ENGLISH_TRANSLATE } from './shared/properties/i18n/englishTranslator';",
    ].join('\n'),
    'dynamic-item-rows-helpers.cjs',
  );
  const tags = checkHelpers(helpers, source, reply);
  const { default: StructurePanel } = await bundle("export { default } from './src/features/structure/StructurePanel';", 'dynamic-item-rows-navigator.cjs');
  await checkNavigator(StructurePanel, helpers, tags, parsed.model);
  console.log('dynamicItemRows: ok');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

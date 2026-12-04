// Goal: frontmatter variables read as code variables, and Stacki's own query lines are shown for what they are. The
// Variables section's header wears Central's `math-notes` mark, not the CSS variables' one (which the Variables panel
// keeps), as does the data picker's Frontmatter group. A line Stacki wrote for a prop, `const clinicsEastAustin = await
// getEntry('clinics', 'east-austin'); // stacki:query`, is listed as a read-only row named "East Austin clinic", with
// the collection mark, Open in CMS and Edit code, and no rename, delete or drag; a marked `getCollection` reads "All
// clinics"; the same call without the mark is an ordinary code variable. The label words and the refusals (no mark,
// another call, a value that is not a literal) are checked on their own.
//
// Method: the manager bundled with esbuild and rendered in jsdom against a page parsed by main's real parser, with a
// fake host recording what it is asked to open. Icons are compared by the `data-central-icon` name every Central icon
// carries. The pure helpers are called directly; the data picker's group mark is read from its source.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');
const { parsePage } = require('#dist/electron/parse/astroParser.js');

const directory = repoPath('node_modules/.stacki-test/frontmatter-query-variables');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'frontmatter-query-variables.cjs');
buildSync({
  stdin: {
    contents: [
      "export { default as FrontmatterManager } from './src/features/props/frontmatter/FrontmatterManager';",
      "export { markedQueryOf, markedQueryLabel, wordsOf, singularOf } from './src/features/props/frontmatter/markedQuery';",
      "export { VariableIcon, FrontmatterVariableIcon } from './src/ui/Icons';",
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
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'KeyboardEvent', 'MouseEvent', 'CSS', 'FocusEvent']) {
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
const { renderToStaticMarkup } = require('react-dom/server');
const modules = require(output);

const PAGE = `---
import SectionHours from "../components/SectionHours.astro";
import { getEntry, getCollection } from 'astro:content';
const clinicsEastAustin = await getEntry('clinics', 'east-austin'); // stacki:query
const clinics = await getCollection('clinics'); // stacki:query
const handWritten = await getEntry('clinics', 'north');
---
<SectionHours clinic={clinicsEastAustin} list={clinics} other={handWritten} />
`;

function hostOf(record) {
  const parsed = parsePage(PAGE, { locs: true });
  assert.equal(parsed.editable, true, parsed.reason);
  return {
    file: { source: PAGE, model: parsed.model },
    pagePath: 'src/pages/index.astro',
    components: [],
    apply: (operation) => {
      record.push(['apply', operation]);
      return undefined;
    },
    resolve: undefined,
    readText: undefined,
    findFiles: undefined,
    thumbnailPath: undefined,
    openFile: undefined,
    openPackages: undefined,
    selectNode: undefined,
    openCode: (at) => record.push(['openCode', at]),
    openCollection: (collection, entry) => record.push(['openCollection', collection, entry]),
  };
}

async function rendered(host) {
  const container = document.getElementById('root');
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(modules.FrontmatterManager, { host, projectPath: '/project' })));
  return { container, root };
}

const rowOf = (container, name) => container.querySelector(`[data-fm-variable="${name}"] .fm-row`);

async function menuOf(row) {
  await act(async () => row.querySelector('.fm-row-menu').dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  const menu = document.querySelector('.more-menu');
  assert.ok(menu, 'The menu opened');
  return menu;
}

const labels = (menu) => [...menu.querySelectorAll('.more-menu-item')].map((item) => item.textContent);

test('the Variables header wears the code variable mark; CSS variables keep theirs', async () => {
  const { container, root } = await rendered(hostOf([]));
  const header = [...container.querySelectorAll('.panel-block-toggle')].find((toggle) => /Variables/.test(toggle.textContent));
  assert.ok(header, 'The Variables section is drawn');
  assert.equal(header.querySelector('.panel-block-icon svg').getAttribute('data-central-icon'), 'mathNotes');
  assert.match(renderToStaticMarkup(React.createElement(modules.VariableIcon)), /data-central-icon="variables"/, 'The CSS variables mark is unchanged');
  assert.match(renderToStaticMarkup(React.createElement(modules.FrontmatterVariableIcon)), /data-central-icon="mathNotes"/);
  const picker = fs.readFileSync(repoPath('src/features/props/DataPicker.tsx'), 'utf8');
  assert.match(picker, /section === 'frontmatter'\) \{\s*return <FrontmatterVariableIcon/, 'The data picker’s Frontmatter group wears it too');
  await act(async () => root.unmount());
});

test('a marked entry query is a read-only row named for what it reads, opened in the CMS', async () => {
  const record = [];
  const { container, root } = await rendered(hostOf(record));
  const row = rowOf(container, 'clinicsEastAustin');
  assert.ok(row, 'The query line is listed');
  assert.equal(row.querySelector('.fm-row-detail').textContent, 'East Austin clinic');
  assert.equal(row.querySelector('.fm-row-grip svg') === null, true, 'Not dragged: Stacki keeps its place');
  const menu = await menuOf(row);
  assert.deepEqual(labels(menu), ['Open in CMS', 'Edit code'], 'No rename or delete');
  await act(async () => [...menu.querySelectorAll('.more-menu-item')][0].dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  assert.deepEqual(record[0], ['openCollection', 'clinics', 'east-austin']);
  await act(async () => root.unmount());
});

test('a marked collection query reads "All clinics"; an unmarked call stays an ordinary variable', async () => {
  const { container, root } = await rendered(hostOf([]));
  assert.equal(rowOf(container, 'clinics').querySelector('.fm-row-detail').textContent, 'All clinics');
  const plain = rowOf(container, 'handWritten');
  assert.equal(plain.querySelector('.fm-row-detail')?.textContent, undefined, 'No query label on a hand-written line');
  const menu = await menuOf(plain);
  assert.ok(labels(menu).includes('Rename variable'));
  assert.ok(labels(menu).includes('Delete'));
  await act(async () => root.unmount());
});

test('marked queries: the mark, the call and the words decide', () => {
  const marked = "const a = await getEntry('clinics', 'east-austin'); // stacki:query";
  assert.deepEqual(modules.markedQueryOf(marked, "await getEntry('clinics', 'east-austin')"), { kind: 'entry', collection: 'clinics', id: 'east-austin' });
  assert.deepEqual(modules.markedQueryOf('const b = await getCollection("posts"); // stacki:query', 'await getCollection("posts")'), {
    kind: 'collection',
    collection: 'posts',
  });
  assert.equal(modules.markedQueryOf("const a = await getEntry('clinics', 'x');", "await getEntry('clinics', 'x')"), undefined, 'No mark');
  assert.equal(modules.markedQueryOf('const a = await load(); // stacki:query', 'await load()'), undefined, 'Another call');
  assert.equal(modules.markedQueryOf('const a = await getEntry(name, id); // stacki:query', 'await getEntry(name, id)'), undefined, 'Not literal');
  assert.equal(modules.markedQueryOf(marked, undefined), undefined, 'No value');
  assert.equal(modules.wordsOf('east-austin'), 'East Austin');
  assert.equal(modules.wordsOf('eastAustin'), 'East Austin');
  assert.equal(modules.wordsOf('blog_post.v2'), 'Blog Post V2');
  assert.equal(modules.singularOf('clinics'), 'clinic');
  assert.equal(modules.singularOf('stories'), 'story');
  assert.equal(modules.singularOf('status'), 'status');
  assert.equal(modules.singularOf('team'), 'team');
});

// Goal: Pin the icon each CMS source row wears: the content collections row the coloured Astro logo, a page's data row the
// Pages icon (the rail's), a component or data file its own file-type icon.
// Methodology: Mount the panel with in-memory inventories for each row type and read the icon element each row renders.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/cms-source-icons.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  entryPoints: [repoPath('src/features/cms/CmsPanel.tsx')],
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  logLevel: 'silent',
});
const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
global.navigator = dom.window.navigator;
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const CmsPanel = require(output).default;

const rowFor = (label) => [...document.querySelectorAll('.cms-collection')].find((row) => row.textContent.includes(label));

async function mountPanel(files, currentFile) {
  window.avb = {
    listCms: async () => ({ files }),
    contentCollections: async () => ({ collections: [], covered: { files: [], dirs: [] } }),
    onCmsChanged: () => () => {},
  };
  const root = createRoot(document.getElementById('root'));
  await act(async () => {
    root.render(
      React.createElement(CmsPanel, {
        project: { path: '/project' },
        currentFile,
        refreshKey: 0,
        onSelect: () => {},
        onSelectContent: () => {},
        onOpenSettings: () => {},
        showToast: () => {},
      }),
    );
  });
  return root;
}

const file = (directory, name) => ({ rel: `${directory}#${name}`, name, dir: directory, data: [{ title: 'A' }] });

test('each source row wears the icon of its type', async () => {
  const files = [file('pages/index.astro', 'posts'), file('components/Card.astro', 'items'), file('consts.ts', 'links')];
  const root = await mountPanel(files, 'pages/index.astro');
  try {
    const collections = rowFor('Content Collections').querySelector('.file-type-icon');
    assert.equal(collections.getAttribute('data-file-type'), 'astro', 'content collections: the Astro logo');
    assert.equal(collections.getAttribute('data-file-hue'), 'astro', 'content collections: in its colour, not monochrome');

    const page = rowFor('Index.astro');
    assert.equal(page.querySelector('.file-type-icon') === null, true, 'a page is not drawn as an .astro file');
    assert.ok(page.querySelector('svg'), 'a page wears the Pages icon');

    const consts = rowFor('Consts.ts');
    assert.equal(consts.querySelector('.file-type-icon').getAttribute('data-file-type'), 'typescript', 'a data file: its type icon');
  } finally {
    await act(async () => root.unmount());
  }
});

test('a component that is open keeps the Astro file icon, not the page icon', async () => {
  const root = await mountPanel([file('components/Card.astro', 'items')], 'components/Card.astro');
  try {
    assert.equal(rowFor('Card.astro').querySelector('.file-type-icon').getAttribute('data-file-type'), 'astro');
  } finally {
    await act(async () => root.unmount());
  }
});

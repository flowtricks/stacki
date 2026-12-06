// Goal: a field whose value is an imported picture (`icon: featureGlobal`, with `import featureGlobal from
// "@/assets/icons/feature-global.svg"`) shows that file: its name and its thumbnail, an SVG included, never "not found
// in src/" for a file that is there (owner report, the Frontmatter features list). Main resolves the import through the
// project's aliases (tsconfig `paths`, the `@/` and `~/` conventions) and relative paths; the card trusts a file main
// found even when the asset listing does not hold it, says nothing while the listing is read, and says "not found"
// truthfully once it is read and nothing names the file.
//
// Method: main's own resolver (#dist importPaths) over a temporary project on disk, for an alias, a tsconfig alias of
// another name, `~/`, a relative import and a missing file. Then the real AssetField and the Frontmatter panel bundled
// with esbuild and rendered in jsdom, with a scripted bridge: an asset listing that lacks the file, one still being
// read, and a resolver answer; the card's name, thumbnail and note are read as a person sees them.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');
const { resolveImportPath } = require('#dist/electron/properties/importPaths.js');
const { parsePage } = require('#dist/electron/parse/astroParser.js');

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4"/></svg>';

test('main resolves an imported picture through aliases and relative paths, and finds no missing file', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-imported-asset-'));
  try {
    fs.mkdirSync(path.join(project, 'src/assets/icons'), { recursive: true });
    fs.mkdirSync(path.join(project, 'src/pages'), { recursive: true });
    fs.writeFileSync(path.join(project, 'src/assets/icons/feature-global.svg'), SVG);
    fs.writeFileSync(path.join(project, 'src/pages/index.astro'), '---\n---\n');
    const page = path.join(project, 'src/pages/index.astro');
    const rel = (spec) => {
      const abs = resolveImportPath(project, page, spec);
      return abs === undefined ? undefined : path.relative(project, abs).split(path.sep).join('/');
    };
    const want = 'src/assets/icons/feature-global.svg';
    // No tsconfig paths: `@/` and `~/` are the source folder by convention (an alias set in astro.config).
    assert.equal(rel('@/assets/icons/feature-global.svg'), want);
    assert.equal(rel('~/assets/icons/feature-global.svg'), want);
    assert.equal(rel('../assets/icons/feature-global.svg'), want, 'relative to the page');
    assert.equal(rel('@/assets/icons/missing.svg'), undefined, 'a missing file is not found');
    assert.equal(rel('./feature-global.svg'), undefined, 'relative to the page, not to the project');
    // The tsconfig `paths`: another alias name, and `@/` as it maps it, which wins over the convention.
    fs.writeFileSync(
      path.join(project, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { paths: { '@icons/*': ['./src/assets/icons/*'], '@/*': ['./src/*'] } } }),
    );
    assert.equal(rel('@icons/feature-global.svg'), want);
    assert.equal(rel('@/assets/icons/feature-global.svg'), want);
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
});

// The DOM half.
const directory = repoPath('node_modules/.stacki-test/imported-asset-card');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'imported-asset-card.cjs');
buildSync({
  stdin: {
    contents: [
      "export { default as AssetField } from './src/ui/AssetField';",
      "export { default as FrontmatterManager } from './src/features/props/frontmatter/FrontmatterManager';",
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
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');

// The bridge the card reads: the listing (an answer, or one never given) and main's resolver.
const bridge = { listing: async () => ({ entries: [] }), resolved: 'src/assets/icons/feature-global.svg' };
dom.window.avb = {
  listAssets: (...args) => bridge.listing(...args),
  onAssetsChanged: () => () => {},
  resolveSourcePath: async () => (bridge.resolved === undefined ? { ok: false } : { ok: true, rel: bridge.resolved }),
};
global.avb = dom.window.avb;
const modules = require(output);

async function card(props) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(modules.AssetField, { projectPath: '/project', onChange: () => undefined, ...props })));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  const text = container.querySelector('.af-card').textContent;
  const thumb = container.querySelector('.af-thumb .asset-thumb') !== null;
  await act(async () => root.unmount());
  container.remove();
  return { text, thumb };
}

test('a file main resolved is shown as itself, thumbnail and name, even when the listing leaves it out', async () => {
  bridge.listing = async () => ({ entries: [] });
  const shown = await card({ value: '', srcRel: 'src/assets/icons/feature-global.svg' });
  assert.match(shown.text, /feature-global\.svg/);
  assert.doesNotMatch(shown.text, /not found/i);
  assert.ok(shown.thumb, 'the picture is drawn, an SVG too');
});

test('missing is said only once the listing is read and nothing names the file', async () => {
  bridge.listing = async () => ({ entries: [] });
  const missing = await card({ value: '/images/missing.svg' });
  assert.match(missing.text, /not found in public\//, 'truthful once the files are read');
  assert.equal(missing.thumb, false);
  bridge.listing = () => new Promise(() => undefined);
  const reading = await card({ value: '/images/missing.svg' });
  assert.doesNotMatch(reading.text, /not found/i, 'never while the listing is still being read');
  const entry = {
    rel: 'public/images/here.svg',
    name: 'here.svg',
    parent: 'public/images',
    root: 'public',
    isDir: false,
    abs: '/project/public/images/here.svg',
    size: 120,
  };
  bridge.listing = async () => ({ entries: [entry] });
  const listed = await card({ value: '/images/here.svg' });
  assert.match(listed.text, /here\.svg/);
  assert.doesNotMatch(listed.text, /not found/i);
  assert.ok(listed.thumb);
});

test('a frontmatter list item’s icon shows its imported picture through the page’s import', async () => {
  const PAGE = `---
import featureGlobal from "@/assets/icons/feature-global.svg";
const features = [{ heading: "Global", icon: featureGlobal }, { heading: "Fast", icon: featureGlobal }];
---
{features.map((feature) => <p>{feature.heading}</p>)}
`;
  const parsed = parsePage(PAGE, { locs: true });
  assert.equal(parsed.editable, true, parsed.reason);
  bridge.listing = async () => ({ entries: [] });
  bridge.resolved = 'src/assets/icons/feature-global.svg';
  const host = {
    file: { source: PAGE, model: parsed.model },
    pagePath: 'src/pages/index.astro',
    components: [],
    apply: () => undefined,
    resolve: undefined,
    readText: undefined,
    findFiles: undefined,
    thumbnailPath: undefined,
    openFile: () => undefined,
    openPackages: () => undefined,
    selectNode: undefined,
    openCode: undefined,
  };
  const container = document.getElementById('root');
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(modules.FrontmatterManager, { host, projectPath: '/project' })));
  const variable = container.querySelector('.fm-variable[data-fm-variable="features"]');
  if (variable.querySelector('.list-field-row') === null) {
    await act(async () => variable.querySelector('[aria-expanded]').dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  }
  const words = variable.querySelector('.list-field-row .list-field-text');
  await act(async () => {
    words.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }));
    words.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  const editor = document.querySelector('.list-item-editor');
  assert.ok(editor, 'the item opens');
  const asset = editor.querySelector('.af-card');
  assert.ok(asset, 'the icon is the picture card, not a name');
  assert.match(asset.textContent, /feature-global\.svg/);
  assert.doesNotMatch(asset.textContent, /not found/i);
  await act(async () => root.unmount());
});

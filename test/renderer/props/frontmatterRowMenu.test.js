// Goal: the Frontmatter manager's row menu and its switches. The menu button is always shown and wears Central's
// vertical dots; how often the page uses a row (never, once, many times) heads the menu as one muted line, the count
// alone, and no tooltip on the row says it any more. A click on an asset row, and Switch
// asset… on an image, open the Assets panel to choose; Switch asset… on a non-image keeps the pop-up. Switch component…
// opens the Components panel through the component pick, and both picks write the same switch the pop-ups wrote.
// Rename reads "Rename variable", so nobody takes it for renaming the file.
//
// Method: the manager, the pick modules and the panel follower are bundled together with esbuild (one module instance,
// as in the app) and rendered in jsdom against pages parsed by main's real parser. A fake host records every write; the
// pick modules are listened to as the app shell listens, so a test sees exactly the request the shell would see. The
// pure parts (the presentation table, the panel follower) are driven directly, the invalid cases included.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');
const { parsePage } = require('#dist/electron/parse/astroParser.js');

const directory = repoPath('node_modules/.stacki-test/frontmatter-row-menu');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'frontmatter-row-menu.cjs');
buildSync({
  stdin: {
    contents: [
      "export { default as FrontmatterManager } from './src/features/props/frontmatter/FrontmatterManager';",
      "export { assetSwitchPresentation, assetSwitchRequest } from './src/features/props/frontmatter/assetSwitch';",
      "export { onAssetRequest, clearAssetRequest } from './src/ui/assetPick';",
      "export { onComponentRequest, requestComponent, answerComponentRequest, endComponentRequest, getPendingComponent, followComponentPicks } from './src/ui/componentPick';",
      "export { ComponentPickBanner, pickableFile } from './src/features/palette/ComponentPickBanner';",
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
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'KeyboardEvent', 'MouseEvent', 'CSS']) {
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

// One image read three times, one image never read, one PDF read once, one component drawn once.
const PAGE = `---
import Card from "@/components/Card.astro";
import hero from "@/assets/hero.png";
import spare from "@/assets/spare.png";
import guide from "@/assets/guide.pdf";
---
<Card><img src={hero.src} alt="" /><img src={hero.src} alt="" />{hero.width}<a href={guide}>Guide</a></Card>
`;

const fileOf = (source) => {
  const parsed = parsePage(source, { locs: true });
  assert.equal(parsed.editable, true, parsed.reason);
  return { source, model: parsed.model };
};

const RESOLVED = new Map([
  ['@/components/Card.astro', 'src/components/Card.astro'],
  ['@/assets/hero.png', 'src/assets/hero.png'],
  ['@/assets/spare.png', 'src/assets/spare.png'],
  ['@/assets/guide.pdf', 'src/assets/guide.pdf'],
]);

function hostOf(written, opened) {
  return {
    file: fileOf(PAGE),
    pagePath: 'src/pages/index.astro',
    components: [
      { name: 'Card', file: 'src/components/Card.astro', path: '/project/src/components/Card.astro', folder: '' },
      { name: 'Tile', file: 'src/components/Tile.astro', path: '/project/src/components/Tile.astro', folder: '' },
    ],
    apply: (operation) => {
      written.push(operation);
      return undefined;
    },
    resolve: async (spec) => RESOLVED.get(spec),
    readText: undefined,
    findFiles: undefined,
    thumbnailPath: undefined,
    openFile: (file) => opened.push(file),
    openPackages: undefined,
    openExternal: undefined,
    selectNode: () => undefined,
    openCode: undefined,
  };
}

async function rendered(host) {
  const container = document.getElementById('root');
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(modules.FrontmatterManager, { host, projectPath: '/project' })));
  return { container, root };
}

const rowNamed = (container, name) => [...container.querySelectorAll('.fm-row')].find((row) => row.getAttribute('aria-label') === name);

async function openMenu(row) {
  const button = row.querySelector('.fm-row-menu');
  assert.ok(button, 'Every row has its menu button');
  await act(async () => button.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  const menu = document.querySelector('.more-menu');
  assert.ok(menu, 'The menu opened');
  return menu;
}

async function choose(menu, label) {
  const item = [...menu.querySelectorAll('.more-menu-item')].find((candidate) => candidate.textContent === label);
  assert.ok(item, `The menu offers ${label}`);
  await act(async () => item.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  // The pick is sent after the host resolves the file in use; let that promise settle.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

function listenAssets() {
  const requests = [];
  const stop = modules.onAssetRequest((request) => {
    if (request !== undefined) {
      requests.push(request);
    }
  });
  return { requests, stop };
}

test('the menu button is always shown and wears Central’s vertical dots', async () => {
  const { container, root } = await rendered(hostOf([], []));
  const buttons = [...container.querySelectorAll('.fm-row .fm-row-menu')];
  assert.ok(buttons.length >= 4);
  for (const button of buttons) {
    assert.equal(button.querySelector('svg')?.getAttribute('data-central-icon'), 'moreVertical');
  }
  const css = fs.readFileSync(repoPath('src/features/props/frontmatter/frontmatterManager.css'), 'utf8');
  const rule = css.match(/\.fm-row \.fm-row-menu\s*\{([^}]*)\}/)?.[1] ?? '';
  assert.doesNotMatch(rule, /opacity/, 'The button is not hidden until hover');
  assert.doesNotMatch(css, /\.fm-row:hover \.fm-row-menu/, 'No hover rule reveals it');
  await act(async () => root.unmount());
});

test('usage heads the menu as one muted count line: many, once and never; no places, no filled box, no row tooltip', async () => {
  const { container, root } = await rendered(hostOf([], []));
  assert.equal(rowNamed(container, 'hero').closest('.fm-row-tip') ?? undefined, undefined, 'An asset row has no usage tooltip');

  const many = await openMenu(rowNamed(container, 'hero'));
  const header = many.querySelector('.more-menu-header');
  assert.ok(header, 'The menu opens on its usage line');
  assert.equal(header.textContent, 'Used 3 times', 'Only the count: no line numbers, no code');
  assert.equal(header.querySelectorAll('.fm-usage-line, code').length, 0, 'No place is listed');
  assert.equal(header.querySelector('button') ?? undefined, undefined, 'Nothing in the usage line is clickable');
  assert.equal(header.compareDocumentPosition(many.querySelector('.more-menu-item')) & window.Node.DOCUMENT_POSITION_FOLLOWING, 4, 'It sits above the rows');
  const css = fs.readFileSync(repoPath('src/app/styles.css'), 'utf8');
  const rule = css.match(/\.more-menu-header\s*\{([^}]*)\}/)?.[1] ?? '';
  assert.doesNotMatch(rule, /background/, 'The usage line is muted type on the menu, never a filled box inside it');
  await act(async () => document.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await act(async () => root.unmount());

  const again = await rendered(hostOf([], []));
  const once = await openMenu(rowNamed(again.container, 'Card'));
  assert.equal(once.querySelector('.more-menu-header').textContent, '1 instance');
  await act(async () => again.root.unmount());

  const third = await rendered(hostOf([], []));
  const never = await openMenu(rowNamed(third.container, 'spare'));
  assert.equal(never.querySelector('.more-menu-header').textContent, 'Not used on this page');
  await act(async () => third.root.unmount());
});

test('Rename reads Rename variable in the Components and Assets menus', async () => {
  const { container, root } = await rendered(hostOf([], []));
  const components = await openMenu(rowNamed(container, 'Card'));
  const labels = [...components.querySelectorAll('.more-menu-item')].map((item) => item.textContent);
  assert.ok(labels.includes('Rename variable'));
  assert.ok(!labels.includes('Rename'));
  await act(async () => root.unmount());
  const again = await rendered(hostOf([], []));
  const assets = await openMenu(rowNamed(again.container, 'hero'));
  assert.ok([...assets.querySelectorAll('.more-menu-item')].some((item) => item.textContent === 'Rename variable'));
  await act(async () => again.root.unmount());
});

test('a click on an asset row opens the Assets panel, never the file; the pick writes the switch', async () => {
  const written = [];
  const opened = [];
  const { requests, stop } = listenAssets();
  const { container, root } = await rendered(hostOf(written, opened));
  for (const name of ['hero', 'guide']) {
    const row = rowNamed(container, name);
    await act(async () => row.querySelector('.fm-row-name').dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  }
  const thumbnail = rowNamed(container, 'spare').querySelector('.fm-row-leading');
  await act(async () => thumbnail.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  assert.deepEqual(opened, [], 'A row click never opens the file');
  assert.deepEqual(
    requests.map((request) => [request.current, request.mediaKind, request.presentation]),
    [
      ['src/assets/hero.png', 'image', 'panel'],
      ['src/assets/guide.pdf', 'asset', 'panel'],
      ['src/assets/spare.png', 'image', 'panel'],
    ],
  );
  requests[0].onPick('src/assets/other.png');
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  assert.equal(written.length, 1);
  assert.equal(written[0].kind, 'switch-source');
  assert.equal(written[0].spec, '@/assets/other.png', 'The new path is written in the import’s own alias style');
  // The grip is not the row's click: it drags.
  const grip = rowNamed(container, 'hero').querySelector('.fm-row-grip');
  if (grip !== null) {
    await act(async () => grip.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
    assert.equal(requests.length, 3, 'A click on the grip asks for nothing');
  }
  stop();
  modules.clearAssetRequest();
  await act(async () => root.unmount());
});

test('Switch asset… opens the Assets panel for an image and the pop-up for anything else', async () => {
  const written = [];
  const { requests, stop } = listenAssets();
  const first = await rendered(hostOf(written, []));
  await choose(await openMenu(rowNamed(first.container, 'hero')), 'Switch asset…');
  await act(async () => first.root.unmount());
  const second = await rendered(hostOf(written, []));
  await choose(await openMenu(rowNamed(second.container, 'guide')), 'Switch asset…');
  await act(async () => second.root.unmount());
  assert.deepEqual(
    requests.map((request) => request.presentation),
    ['panel', 'overlay'],
  );
  requests[1].onPick('public/outside.pdf');
  assert.equal(written.length, 0, 'A file outside src/ is refused, not written');
  stop();
  modules.clearAssetRequest();
});

test('the presentation table: a row click is always the panel; the menu is the panel for images only', () => {
  const kinds = ['image', 'video', 'audio', 'asset'];
  assert.deepEqual(
    kinds.map((kind) => modules.assetSwitchPresentation(kind, 'row')),
    ['panel', 'panel', 'panel', 'panel'],
  );
  assert.deepEqual(
    kinds.map((kind) => modules.assetSwitchPresentation(kind, 'menu')),
    ['panel', 'overlay', 'overlay', 'overlay'],
  );
  assert.throws(
    () => modules.assetSwitchRequest({ mediaKind: 'image', current: '', origin: 'row', onPick: () => undefined }),
    /Assertion failed: A switched asset names its file/,
  );
});

test('Switch component… opens the Components panel through the component pick; the pick writes the switch', async () => {
  const written = [];
  const events = [];
  const stop = modules.onComponentRequest((event) => events.push(event));
  const { container, root } = await rendered(hostOf(written, []));
  await choose(await openMenu(rowNamed(container, 'Card')), 'Switch component…');
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'open');
  assert.equal(events[0].request.name, 'Card');
  assert.equal(events[0].request.current, 'src/components/Card.astro', 'The panel is told which component is in use');
  assert.equal(document.querySelector('.fm-picker') ?? undefined, undefined, 'No pop-up opens beside the row');
  await act(async () => modules.answerComponentRequest('src/components/Tile.astro'));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  assert.deepEqual(events[1], { kind: 'end', how: 'picked' });
  assert.equal(written.length, 1);
  assert.equal(written[0].kind, 'switch-source');
  assert.equal(written[0].spec, '@/components/Tile.astro');
  assert.equal(modules.getPendingComponent(), undefined, 'An answered request is closed');
  stop();
  await act(async () => root.unmount());
});

test('the component pick: answers, cancels and leaves, and the invalid requests', () => {
  const picked = [];
  modules.answerComponentRequest('src/components/Card.astro');
  assert.deepEqual(picked, [], 'Nothing open: an answer goes nowhere');
  modules.requestComponent({ name: 'Card', current: 'src/components/Card.astro', onPick: (file) => picked.push(file) });
  modules.endComponentRequest('cancelled');
  modules.answerComponentRequest('src/components/Tile.astro');
  assert.deepEqual(picked, [], 'A cancelled request takes no answer');
  assert.throws(() => modules.requestComponent({ name: 'Card', current: '', onPick: () => undefined }), /names the component in use/);
  modules.requestComponent({ name: 'Card', current: 'src/components/Card.astro', onPick: (file) => picked.push(file) });
  assert.throws(() => modules.answerComponentRequest(''), /a pick names a file/);
  modules.endComponentRequest('left');
  assert.equal(modules.getPendingComponent(), undefined);
  assert.equal(modules.pickableFile({ file: 'src/layouts/Base.astro', isLayout: true }), undefined, 'A layout cannot replace a component');
  assert.equal(modules.pickableFile({ file: undefined }), undefined);
  assert.equal(modules.pickableFile({ file: 'src/components/Card.astro' }), 'src/components/Card.astro');
});

test('a host panel follows the pick: open shows Components, a pick or Cancel goes back, leaving stays put', () => {
  // The same follower runs Desktop's left panel and Studio's sidebar; the panel here is a plain variable.
  for (const start of ['navigator', undefined]) {
    let panel = start;
    const setPanel = (update) => {
      panel = update(panel);
    };
    const stop = modules.followComponentPicks('components', setPanel);
    modules.requestComponent({ name: 'Card', current: 'src/components/Card.astro', onPick: () => undefined });
    assert.equal(panel, 'components');
    modules.answerComponentRequest('src/components/Tile.astro');
    assert.equal(panel, start, 'A pick goes back to what was showing, a closed panel included');

    modules.requestComponent({ name: 'Card', current: 'src/components/Card.astro', onPick: () => undefined });
    modules.endComponentRequest('cancelled');
    assert.equal(panel, start, 'A Cancel goes back too');

    modules.requestComponent({ name: 'Card', current: 'src/components/Card.astro', onPick: () => undefined });
    panel = 'assets';
    modules.endComponentRequest('left');
    assert.equal(panel, 'assets', 'Leaving for another panel is not undone');
    stop();
  }
});

test('the Components panel’s pick banner names the component and cancels', async () => {
  const container = document.getElementById('root');
  const root = createRoot(container);
  const request = { name: 'Card', current: 'src/components/Card.astro', onPick: () => undefined };
  modules.requestComponent(request);
  await act(async () => root.render(React.createElement(modules.ComponentPickBanner, { pick: request })));
  assert.match(container.textContent, /Choose the component that replaces Card/);
  const cancel = container.querySelector('button');
  await act(async () => cancel.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  assert.equal(modules.getPendingComponent(), undefined, 'Cancel ends the request');
  await act(async () => root.render(React.createElement(modules.ComponentPickBanner, { pick: undefined })));
  assert.equal(container.textContent, '', 'No request, no banner');
  const css = fs.readFileSync(repoPath('src/app/styles.css'), 'utf8');
  assert.match(css, /\.asset-picking\.component-picking\s*\{\s*border:\s*0;/, 'The prompt is set apart by its fill, never a rule');
  await act(async () => root.unmount());
});

// The row being replaced through a panel's pick wears the selected fill until the pick ends, by a pick, Cancel, Escape
// or leaving the panel (each ends the request: the Assets panel cancels on Escape and when it unmounts, the Components
// panel ends its request as 'left'); another row is never marked.
test('the row a pick replaces is selected while the pick is open, and only then', async () => {
  const { requests, stop } = listenAssets();
  const { container, root } = await rendered(hostOf([], []));
  const selected = () => [...container.querySelectorAll('.fm-row.is-selected')].map((row) => row.getAttribute('aria-label'));
  assert.deepEqual(selected(), [], 'Nothing is selected before a pick');
  await act(async () =>
    rowNamed(container, 'hero')
      .querySelector('.fm-row-name')
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true })),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  assert.equal(requests[0].replacing, 'hero', 'The Assets panel is told what is being replaced, for its banner');
  assert.deepEqual(selected(), ['hero'], 'The asking row is selected');
  assert.equal(rowNamed(container, 'hero').getAttribute('aria-selected'), 'true');
  await act(async () => modules.clearAssetRequest());
  assert.deepEqual(selected(), [], 'A pick, Cancel, Escape or leaving the panel clears it');
  for (const how of ['cancelled', 'left']) {
    await act(async () => modules.requestComponent({ name: 'Card', current: 'src/components/Card.astro', onPick: () => undefined }));
    assert.deepEqual(selected(), ['Card'], 'The component row is selected while the Components panel picks');
    await act(async () => modules.endComponentRequest(how));
    assert.deepEqual(selected(), [], `and clears when the pick is ${how}`);
  }
  await act(async () => modules.requestComponent({ name: 'Card', current: 'src/components/Card.astro', onPick: () => undefined }));
  await act(async () => modules.answerComponentRequest('src/components/Tile.astro'));
  assert.deepEqual(selected(), [], 'and when it is answered');
  stop();
  await act(async () => root.unmount());
});

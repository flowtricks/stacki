// Goal: an empty collection shows one card, the same in the list view and the table view, so switching between them
// moves nothing: the same words, box, icon, button and place on screen, at several window sizes and by touch. The table keeps the
// card centred while its columns scroll sideways, and in a very short window the card stays below the header row and
// can be scrolled to. A read-only collection offers no first item in either view. A search that matches nothing is a
// different state: neither view shows the card for it.
// Method: jsdom has no layout, so the real RemoteCmsView is bundled for the browser with its own styles (in the
// order it imports them, after the app's sheet) and mounted in ONE hidden Electron window (mock keychain, throwaway
// user data). `window.avb` answers as the content handlers do. The view is switched with its own toggle, and boxes
// are read once the view is drawn and settled, never after a fixed pause. Set STACKI_CMS_EMPTY_SHOTS to a folder to
// also write a PNG of each view.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { buildSync } = require('esbuild');
const { repoPath, sourceSpecifier } = require('../../helpers/sources.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

const SIZES = [
  { name: 'wide', width: 1500, height: 900 },
  { name: 'desk', width: 1000, height: 640 },
  { name: 'tablet', width: 660, height: 900 },
  { name: 'phone', width: 390, height: 844 },
];
const SHORT = { name: 'short', width: 1000, height: 300 };

const ENTRY = `
import ${sourceSpecifier('src/app/styles.css')};
import { createRoot } from 'react-dom/client';
import { RemoteCmsView } from ${sourceSpecifier('src/features/cms/RemoteCmsView.tsx')};
import { ASTRO_CONTENT_SOURCE } from ${sourceSpecifier('shared/properties/astroContent.ts')};

const collection = location.hash.slice(1);
const names = ['title', 'tagline', 'summary', 'city', 'phone', 'notes', 'author', 'color', 'price', 'season'];
const field = (name) => ({ name, title: name, description: '', required: name === 'title', rules: [], type: { kind: 'string', options: [] } });
const document_ = (id) => ({ id, type: collection, status: 'published', fields: names.map((name) => ({ ...field(name), ...(name === 'title' ? { value: 'Linen' } : {}) })), assets: [] });
const documents = collection === 'services' ? [{ id: 'services.linen', title: 'Linen', status: 'published', updatedAt: '2026-01-01T00:00:00Z' }] : [];
const source =
  collection === 'team'
    ? { kind: 'sheet-link', access: { kind: 'read', reason: 'web-source' }, skippedRows: 0 }
    : { kind: 'content-collection', access: { kind: 'edit' }, skippedRows: 0 };
const answers = {
  documents: () => ({ documents, orderable: false, source }),
  template: () => document_('new-item'),
  document: ({ id }) => document_(id),
};
window.avb = {
  contentRemoteRead: async ({ request }) => {
    const answer = answers[request.operation];
    return answer === undefined ? { ok: false, message: 'Not in this test.' } : { ok: true, value: answer(request) };
  },
  readProjectMetadata: async () => ({}),
  listAssets: async () => ({ entries: [] }),
  onAssetsChanged: () => () => undefined,
  onCmsChanged: () => () => undefined,
};
createRoot(document.getElementById('root')).render(
  <RemoteCmsView projectPath="/project" hidden={false} onSelect={() => undefined} selection={{ connection: ASTRO_CONTENT_SOURCE, collection, item: undefined }} />,
);
`;

// Runs in the page: what the view draws, as one JSON value.
const PAGE = String.raw`
window.look = {
  box(element) {
    if (element === null) return null;
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  },
  card() {
    const card = document.querySelector('.remote-cms-empty');
    if (card === null) return null;
    const style = getComputedStyle(card);
    return {
      words: card.innerText,
      markup: card.innerHTML,
      boxes: [card, ...card.querySelectorAll('*')].map((element) => this.box(element)),
      look: [style.backgroundColor, style.borderRadius, style.boxShadow, style.font, style.color].join(' | '),
      button: card.querySelector('button.primary') !== null,
    };
  },
  view(name) {
    return document.querySelector(name === 'table' ? '.cms-table-scroller' : '.remote-cms-table') !== null;
  },
  choose(name) {
    document.querySelectorAll('.cms-items-view-toggle button')[name === 'table' ? 1 : 0].click();
  },
  // How tall one line of the app's font is at the size a narrow window's search uses.
  lineHeight() {
    const line = document.createElement('div');
    line.style.cssText = 'position:absolute;visibility:hidden;font-size:16px;line-height:normal';
    line.textContent = 'Search';
    document.body.append(line);
    const { height } = line.getBoundingClientRect();
    line.remove();
    return height;
  },
  // A font of the computer's own, with lines taller than any platform's own font draws.
  tallFont() {
    const style = document.createElement('style');
    style.id = 'tall-font';
    style.textContent = "@font-face { font-family: TallLines; src: local('Arial'), local('Liberation Sans'), local('DejaVu Sans'), local('Segoe UI'); ascent-override: 115%; descent-override: 30%; line-gap-override: 0%; } :root { --font: TallLines, sans-serif; }";
    document.head.append(style);
  },
  search(words) {
    const input = document.querySelector('.cms-table-search input, .remote-cms-search input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, words);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  },
  short() {
    const scroller = document.querySelector('.cms-table-scroller');
    scroller.scrollTop = 0;
    const atTop = this.box(document.querySelector('.remote-cms-empty'));
    const head = this.box(document.querySelector('.cms-table-head'));
    const toolbar = this.box(document.querySelector('.cms-table-toolbar'));
    scroller.scrollTop = scroller.scrollHeight;
    const button = this.box(document.querySelector('.remote-cms-empty button.primary'));
    const atEnd = this.box(document.querySelector('.cms-table-head'));
    return { atTop, head, toolbar, button, atEnd, viewBottom: innerHeight };
  },
  sideways() {
    const scroller = document.querySelector('.cms-table-scroller');
    const before = this.box(document.querySelector('.remote-cms-empty'));
    scroller.scrollLeft = 100000;
    return { before, after: this.box(document.querySelector('.remote-cms-empty')), scrolled: scroller.scrollLeft };
  },
};
`;

const PROBE = `const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const { MOTION_SETTLED_EXPRESSION, waitFor } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
const path = require('path');
const fs = require('fs');
app.disableHardwareAcceleration();
app.on('window-all-closed', () => app.quit());
process.on('unhandledRejection', (error) => {
  console.error('probe failed: ' + String((error && error.stack) || error));
  app.exit(1);
});
const SIZES = ${JSON.stringify(SIZES)};
const SHORT = ${JSON.stringify(SHORT)};
app.whenReady().then(async () => {
  // Offscreen: a window that is only hidden gets about one frame a second under Linux's Xvfb, so every frame wait here
  // would crawl (test/renderer/lib/probeWindowsOffscreen.test.js).
  const win = new BrowserWindow({ show: false, width: 1500, height: 900, useContentSize: true, backgroundColor: '#191919', webPreferences: { backgroundThrottling: false, offscreen: true } });
  const js = (code) => win.webContents.executeJavaScript(code);
  const drawn = async (what, expression) => {
    await waitFor({ what, read: () => js(expression), until: (seen) => seen === true });
    await waitFor({ what: what + ', settled', read: () => js(MOTION_SETTLED_EXPRESSION), until: (settled) => settled });
  };
  const shot = async (name) => {
    const dir = process.env.STACKI_CMS_EMPTY_SHOTS;
    if (dir) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, name + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
    }
  };
  const size = async ({ width, height }) => {
    win.setContentSize(width, height);
    await drawn('a window of ' + width + ' by ' + height, 'innerWidth === ' + width + ' && innerHeight === ' + height);
  };
  const open = async (collection) => {
    await win.loadURL('file://' + path.join(__dirname, 'index.html') + '?case=' + Date.now() + '#' + collection);
    await drawn('the ' + collection + ' view', "document.querySelector('.cms-items-view-toggle') !== null");
  };
  const choose = async (view) => {
    await js("look.choose('" + view + "')");
    // The table's own columns come from the collection's template, read after the view opens; Name is always there.
    const columns = view === 'table' ? " && document.querySelectorAll('.cms-table-heading').length === 10" : '';
    await drawn('the ' + view, "look.view('" + view + "')" + columns);
  };
  const out = { sizes: {}, readOnly: {} };
  await open('products');
  for (const at of SIZES) {
    await size(at);
    await choose('list');
    const list = await js('look.card()');
    await shot(at.name + '-list');
    await choose('table');
    out.sizes[at.name] = { list, table: await js('look.card()') };
    await shot(at.name + '-table');
  }
  // A touch screen: the table's controls grow to a finger's 44px and the list's do not.
  win.webContents.debugger.attach();
  const touch = (enabled) => win.webContents.debugger.sendCommand('Emulation.setTouchEmulationEnabled', { enabled, maxTouchPoints: 5 });
  await touch(true);
  await drawn('a touch screen', "matchMedia('(pointer: coarse)').matches");
  for (const at of SIZES.filter(({ width }) => width > 600)) {
    await size(at);
    await choose('list');
    const list = await js('look.card()');
    await choose('table');
    out.sizes['touch ' + at.name] = { list, table: await js('look.card()') };
  }
  // The same by touch in a font with taller lines: a 16px line is 18px tall in macOS's font, 21px in Windows' Segoe UI
  // and 23px in this one, so a height that follows the font gives itself away on every platform.
  out.lineHeights = [await js('look.lineHeight()')];
  await js('look.tallFont()');
  await drawn('the taller font', "document.fonts.check('16px TallLines') && look.lineHeight() > " + out.lineHeights[0]);
  out.lineHeights.push(await js('look.lineHeight()'));
  for (const at of SIZES.filter(({ width }) => width > 600)) {
    await size(at);
    await choose('list');
    const list = await js('look.card()');
    await choose('table');
    out.sizes['touch, taller lines, ' + at.name] = { list, table: await js('look.card()') };
  }
  await js("document.getElementById('tall-font').remove()");
  await touch(false);
  await drawn('a mouse again', "!matchMedia('(pointer: coarse)').matches");
  await size(SIZES[1]);
  out.sideways = await js('look.sideways()');
  await size(SHORT);
  out.short = await js('look.short()');
  await shot('short-table');
  await size(SIZES[0]);
  await js("look.search('zzz')");
  await drawn('no match in the empty table', "document.querySelector('.cms-table-view .ui-empty-state') !== null");
  out.emptySearch = await js('({ card: look.card(), words: document.querySelector(".ui-empty-state").innerText })');
  await open('team');
  for (const view of ['list', 'table']) {
    await choose(view);
    out.readOnly[view] = await js('look.card()');
  }
  await open('services');
  await choose('table');
  out.filled = await js('look.card()');
  await js("look.search('zzz')");
  await drawn('no match in the table', "document.querySelector('.cms-table-view .ui-empty-state') !== null");
  out.search = await js('({ card: look.card(), words: document.querySelector(".ui-empty-state").innerText })');
  console.log(JSON.stringify(out));
  app.quit();
});`;

const near = (first, second) => Math.abs(first - second) <= 0.5;
const sameBox = (first, second) =>
  near(first.left, second.left) && near(first.top, second.top) && near(first.width, second.width) && near(first.height, second.height);

function checkSameCard(name, { list, table }) {
  check(`${name}: both views show the card`, list !== null && table !== null, JSON.stringify({ list, table }));
  if (list === null || table === null) {
    return;
  }
  check(`${name}: the same words`, list.words === table.words, JSON.stringify([list.words, table.words]));
  check(`${name}: the same parts`, list.markup === table.markup);
  check(`${name}: the same look`, list.look === table.look, JSON.stringify([list.look, table.look]));
  // Every part's box, the card's first: its size and its place in the window.
  const same = list.boxes.length === table.boxes.length && list.boxes.every((box, index) => sameBox(box, table.boxes[index]));
  check(`${name}: the same size and place`, same, JSON.stringify([list.boxes[0], table.boxes[0]]));
}

function checkAll(out) {
  for (const [name, views] of Object.entries(out.sizes)) {
    checkSameCard(name, views);
  }
  check('the taller font did draw taller lines', out.lineHeights[1] > out.lineHeights[0] + 1, JSON.stringify(out.lineHeights));
  const { list } = out.sizes.wide;
  check('the card names the collection and offers the first item', /^No products yet/.test(list.words) && list.button, list.words);
  check('sideways: the table did scroll', out.sideways.scrolled > 0, JSON.stringify(out.sideways));
  check('sideways: the card stays where it was', sameBox(out.sideways.before, out.sideways.after), JSON.stringify(out.sideways));
  const { atTop, head, toolbar, button, atEnd, viewBottom } = out.short;
  check('short: the header row stays under the toolbar', head.top >= toolbar.top + toolbar.height - 0.5, JSON.stringify(out.short));
  check('short: the card starts below the header row', atTop.top >= head.top + head.height - 0.5, JSON.stringify(out.short));
  check('short: scrolled to the end, the header row is still in place', sameBox(atEnd, head), JSON.stringify(out.short));
  check('short: the button can be scrolled to', button.top >= head.top + head.height && button.top + button.height <= viewBottom, JSON.stringify(out.short));
  checkSameCard('read-only', out.readOnly);
  check('read-only: no first item is offered', out.readOnly.table !== null && !out.readOnly.table.button, JSON.stringify(out.readOnly));
  check('a collection with items has no card', out.filled === null, JSON.stringify(out.filled));
  for (const [what, found] of [
    ['a search with no match', out.search],
    ['a search in an empty collection', out.emptySearch],
  ]) {
    check(`${what}: not the card`, found.card === null, JSON.stringify(found));
    check(`${what}: names what was searched`, found.words.includes('zzz'), found.words);
  }
}

(() => {
  const electronPath = (() => {
    try {
      return require('electron');
    } catch {
      return undefined;
    }
  })();
  if (typeof electronPath !== 'string') {
    console.log('cms-empty-collection-chromium: skipped  [needs a Chromium]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/cms-empty-collection-chromium');
  fs.mkdirSync(directory, { recursive: true });
  const entry = path.join(directory, 'entry.tsx');
  fs.writeFileSync(entry, ENTRY);
  buildSync({
    entryPoints: [entry],
    outfile: path.join(directory, 'entry.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    loader: { '.svg': 'dataurl', '.png': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  });
  fs.writeFileSync(
    path.join(directory, 'index.html'),
    `<!doctype html><meta charset=utf-8><link rel="stylesheet" href="entry.css"><style>*,*::before,*::after{transition:none!important;animation:none!important}</style><div id="root"></div><script>${PAGE}</script><script defer src="entry.js"></script>`,
  );
  fs.writeFileSync(path.join(directory, 'probe.js'), PROBE);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-cms-empty-'));
  // The variable must be absent, not empty: an empty value still makes Electron run as plain Node on Windows.
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [path.join(directory, 'probe.js'), '--use-mock-keychain', `--user-data-dir=${userData}`], {
    encoding: 'utf8',
    timeout: 120000,
    env: environment,
  });
  removeFolder(userData);
  const line = (run.stdout || '').split('\n').find((text) => text.trim().startsWith('{'));
  if (line === undefined) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 1200));
  } else {
    const out = JSON.parse(line);
    if (process.env.STACKI_CMS_EMPTY_SHOTS) {
      for (const [name, { list, table }] of Object.entries(out.sizes)) {
        console.log(name, JSON.stringify({ list: list?.boxes[0], table: table?.boxes[0] }));
      }
    }
    checkAll(out);
  }
  if (failures.length > 0) {
    console.error(`cms-empty-collection-chromium: ${failures.length} of ${checked} checks failed\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log(`cms-empty-collection-chromium: ${checked} checks passed`);
})();

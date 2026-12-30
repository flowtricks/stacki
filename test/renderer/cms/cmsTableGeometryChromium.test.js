// Goal: the CMS table measures right as drawn, the defects the owner kept finding one by one held as numbers:
// - a cell's editor is ONE surface: the focus ring's box is the editor's box (within 0.5px), the text box inside is
//   transparent and edgeless, no other fill shows around it; the in-cell input is exactly its cell;
// - the long-text box sits on its cell inside the table's viewport, below the header row, and ends at its cell's
//   bottom edge (growing upward) when there is no room below;
// - sideways scrolling never rests with a column half under the pinned title column, at a middle offset, at the far
//   end, or after the keyboard walks to the last column; the pinned edge's shadow shows only while scrolled;
// - header icons and names share a vertical centre (within 0.5px), and a required asterisk hugs its name;
// - nothing in the table carries a native `title` tooltip; cut text shows its full words in the table's own tip;
// - an empty collection shows its card with a New item button (where it sits: cmsEmptyCollectionChromium.test.js).
// Method: jsdom has no layout, so the table (helpers/clinicsTableHost.tsx) is bundled for the browser with the app's
// own sheets and mounted in ONE hidden Electron window (mock keychain, throwaway user data). Each case reloads the
// page; boxes are read once the table is drawn and settled, never after a fixed pause alone. Set
// STACKI_CMS_GEOMETRY_SHOTS to a folder to also write a PNG of each case.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { buildSync } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

const SHEETS = [
  'src/features/style/tokens.css',
  'src/app/styles.css',
  'src/ui/controls.css',
  'src/ui/popup.css',
  'src/ui/emptyState.css',
  'src/features/cms/remoteCms.css',
  'src/features/cms/table/cmsTable.css',
  'src/features/cms/table/view/viewBar.css',
];

const ENTRY = `
import { createRoot } from 'react-dom/client';
import { clinicsTable } from ${JSON.stringify(repoPath('test/helpers/clinicsTableHost.tsx'))};

const name = location.hash.slice(1);
window.avb = {};
createRoot(document.getElementById('root')).render(
  <div className="cms-view" style={{ width: 760, height: name === 'short' ? 300 : 420, display: 'flex', flexDirection: 'column' }}>{clinicsTable({ empty: name === 'empty' })}</div>,
);
`;

// Runs in the page: the measurements, as one JSON value per case.
const PAGE = String.raw`
window.geometry = {
  box(element) {
    if (!element) return null;
    const r = element.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  },
  row(index) {
    return document.querySelectorAll('.cms-table-row[aria-rowindex]:not(.cms-table-head)')[index];
  },
  cell(index, key) {
    return this.row(index).querySelector('[data-column="' + key + '"]');
  },
  open(index, key) {
    const target = this.cell(index, key);
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }));
    target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  },
  editor() {
    const panel = document.querySelector('.cms-grid-longtext');
    const area = panel && panel.querySelector('textarea');
    const scroller = document.querySelector('.cms-table-scroller');
    const head = document.querySelector('.cms-table-head');
    const style = panel && getComputedStyle(panel);
    const areaStyle = area && getComputedStyle(area);
    return {
      panel: this.box(panel),
      area: this.box(area),
      cell: this.box(document.querySelector('.cms-table-cell.is-edited')),
      outline: style && { width: style.outlineWidth, offset: style.outlineOffset, style: style.outlineStyle, color: style.outlineColor },
      fill: style && style.backgroundColor,
      areaFill: areaStyle && areaStyle.backgroundColor,
      areaOutline: areaStyle && areaStyle.outlineStyle,
      areaRadius: areaStyle && areaStyle.borderTopLeftRadius,
      viewport: { top: this.box(head).bottom, bottom: this.box(scroller).top + scroller.clientHeight, left: this.box(scroller).left, right: this.box(scroller).left + scroller.clientWidth },
    };
  },
  inline() {
    const input = document.querySelector('.cms-table-input');
    const style = input && getComputedStyle(input);
    return {
      input: this.box(input),
      cell: this.box(input && input.closest('.cms-table-cell')),
      outline: style && { width: style.outlineWidth, offset: style.outlineOffset },
      fill: style && style.backgroundColor,
    };
  },
  clipped() {
    // A scrolling column that rests partly under the pinned ones: its start is before their end, its end after it.
    const pins = [...document.querySelectorAll('.cms-table-head .cms-table-lead, .cms-table-head .cms-table-pinned')];
    const pinnedEnd = Math.max(...pins.map((pin) => pin.getBoundingClientRect().right));
    const scrolling = [...document.querySelectorAll('.cms-table-head .cms-table-cell:not(.cms-table-pinned)')];
    const cut = scrolling
      .map((cell) => ({ key: cell.dataset.column, left: cell.getBoundingClientRect().left, right: cell.getBoundingClientRect().right }))
      .filter((cell) => cell.left < pinnedEnd - 0.5 && cell.right > pinnedEnd + 0.5);
    const scroller = document.querySelector('.cms-table-scroller');
    return { pinnedEnd, cut, scrollLeft: scroller.scrollLeft, max: scroller.scrollWidth - scroller.clientWidth, scrolled: scroller.parentElement.hasAttribute('data-scrolled'), shadow: getComputedStyle(document.querySelector('.cms-table-head .is-pin-edge')).boxShadow };
  },
  header() {
    return [...document.querySelectorAll('.cms-table-head .cms-table-heading')].map((heading) => {
      const icon = heading.querySelector('.cms-table-heading-icon svg');
      const label = heading.querySelector('.cms-table-heading-label');
      const star = heading.querySelector('.cms-table-required');
      const centre = (element) => { const r = element.getBoundingClientRect(); return r.top + r.height / 2; };
      return {
        key: heading.dataset.column,
        iconCentre: icon ? centre(icon) : null,
        labelCentre: centre(label),
        starGap: star ? star.getBoundingClientRect().left - label.getBoundingClientRect().right : null,
        starCentre: star ? centre(star) : null,
      };
    });
  },
  titles() {
    return [...document.querySelectorAll('.cms-table-view [title]')].map((element) => element.outerHTML.slice(0, 80));
  },
};
`;

const PROBE = `const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const path = require('path');
const fs = require('fs');
app.disableHardwareAcceleration();
app.on('window-all-closed', () => app.quit());
const { MOTION_SETTLED_EXPRESSION, pollUntil } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
process.on('unhandledRejection', (error) => {
  console.error('probe failed: ' + String((error && error.stack) || error));
  app.exit(1);
});
let js;
let win;
const drawn = async (what, expression) => {
  await pollUntil({ what, read: () => js(expression), until: (seen) => seen === true });
  await pollUntil({ what: what + ', settled', read: () => js(MOTION_SETTLED_EXPRESSION), until: (settled) => settled });
};
// Setting scrollLeft moves the offset at once, but the scroll event that marks the frame (useColumnSnap.ts, and so the
// pinned edge's shadow) comes with the next frame, and a snap lands after frames of its own. A scroll rests once the
// page has heard a scroll event at the offset it now holds, in two reads that agree. Waiting on the offset alone read
// the frame before its event on Linux and Windows CI (run 47518432764: scrollLeft 200, no data-scrolled).
const SCROLL_HEARD = "(() => { const scroller = document.querySelector('.cms-table-scroller'); return JSON.stringify({ left: scroller.scrollLeft, heard: window.scrollHeard }); })()";
const scrollRest = async () => {
  let last;
  await pollUntil({
    what: 'the scroll rests, heard by the page',
    read: async () => {
      const now = JSON.parse(await js(SCROLL_HEARD));
      const rests = now.left === now.heard && last !== undefined && now.left === last.left;
      last = now;
      return { rests, now };
    },
    until: (seen) => seen.rests,
  });
};
// Records the offset of each scroll event the page hears, starting from the offset it holds now (a scroll to where it
// already is fires no event).
const HEAR_SCROLLS =
  "(() => { const scroller = document.querySelector('.cms-table-scroller'); if (scroller !== null) { window.scrollHeard = scroller.scrollLeft; scroller.addEventListener('scroll', () => { window.scrollHeard = scroller.scrollLeft; }, { passive: true }); } return true; })()";
const dir = process.env.STACKI_CMS_GEOMETRY_SHOTS;
const shot = async (name) => {
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'geometry-' + name + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
  }
};
const load = async (name) => {
  await win.loadURL('file://' + path.join(__dirname, 'index.html') + '?case=' + Date.now() + '#' + name);
  await drawn('the ' + name + ' table', "document.querySelector('.cms-table-head') !== null && window.geometry !== undefined");
  await js(HEAR_SCROLLS);
};
app.whenReady().then(async () => {
  // Offscreen: a window that is only hidden gets about one frame a second under Linux's Xvfb, so every frame wait here
  // would crawl (test/renderer/lib/probeWindowsOffscreen.test.js).
  win = new BrowserWindow({ show: false, width: 820, height: 480, backgroundColor: '#191919', webPreferences: { backgroundThrottling: false, offscreen: true } });
  js = (code) => win.webContents.executeJavaScript(code);
  const out = {};
  await load('full');
  out.header = await js('geometry.header()');
  out.titles = await js('geometry.titles()');
  out.rest = await js('geometry.clipped()');
  await js("geometry.open(0, 'summary')");
  await drawn('the long-text box', "document.querySelector('.cms-grid-longtext textarea') !== null");
  out.editor = await js('geometry.editor()');
  await shot('longtext');
  await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
  await drawn('the box closed', "document.querySelector('.cms-grid-longtext') === null");
  await js("geometry.open(1, 'tagline')");
  await drawn('the in-cell input', "document.querySelector('.cms-table-input') !== null");
  out.inline = await js('geometry.inline()');
  await shot('inline');
  await js("document.querySelector('.cms-table-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
  await drawn('the input closed', "document.querySelector('.cms-table-input') === null");
  // Sideways: a middle offset, then the far end.
  await js("document.querySelector('.cms-table-scroller').scrollLeft = 150");
  await scrollRest();
  out.middle = await js('geometry.clipped()');
  await shot('scrolled');
  await js("document.querySelector('.cms-table-scroller').scrollLeft = 100000");
  await scrollRest();
  out.end = await js('geometry.clipped()');
  await js("document.querySelector('.cms-table-scroller').scrollLeft = 0");
  await scrollRest();
  // The keyboard walks to the last column from the first cell.
  await js("geometry.cell(0, 'tagline').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))");
  for (let step = 0; step < 8; step++) {
    await js("document.querySelector('.cms-table-scroller').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))");
  }
  await scrollRest();
  out.walked = await js('({ ...geometry.clipped(), active: geometry.box(document.querySelector(".cms-table-cell.is-active")), viewRight: geometry.box(document.querySelector(".cms-table-scroller")).left + document.querySelector(".cms-table-scroller").clientWidth })');
  // A cut cell's full words in the table's own tip.
  await js("document.querySelector('.cms-table-scroller').scrollLeft = 0");
  await scrollRest();
  await js("geometry.cell(0, 'tagline').querySelector('.cms-table-text').dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }))");
  await drawn('the tip', "document.querySelector('.cms-table-tip') !== null");
  out.tip = await js("document.querySelector('.cms-table-tip').textContent");
  // A short table: the last row's box ends at its cell's bottom edge.
  await load('short');
  await js("geometry.open(3, 'summary')");
  await drawn('the long-text box', "document.querySelector('.cms-grid-longtext textarea') !== null");
  out.flipped = await js('geometry.editor()');
  await shot('flipped');
  await load('empty');
  out.empty = await js("({ state: document.querySelector('.cms-table-none .remote-cms-empty') !== null, action: document.querySelector('.cms-table-none .remote-cms-empty button.primary') !== null })");
  await shot('empty');
  console.log(JSON.stringify(out));
  app.quit();
});`;

(() => {
  const electronPath = (() => {
    try {
      return require('electron');
    } catch {
      return undefined;
    }
  })();
  if (typeof electronPath !== 'string') {
    console.log('cms-table-geometry-chromium: skipped  [needs a Chromium]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/cms-table-geometry-chromium');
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
    loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  });
  fs.writeFileSync(
    path.join(directory, 'index.html'),
    `<!doctype html><meta charset=utf-8>${SHEETS.map((file) => `<link rel="stylesheet" href="file://${path.join(ROOT, file)}">`).join('')}<style>body{margin:0;background:#191919;color:#f5f5f5;font:12px system-ui}*,*::before,*::after{transition:none!important;animation:none!important}#root{margin:20px}</style><div id="root"></div><script>${PAGE}</script><script defer src="entry.js"></script>`,
  );
  fs.writeFileSync(path.join(directory, 'probe.js'), PROBE);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-cms-geometry-'));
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
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 1200));
  } else {
    const out = JSON.parse(line);
    const shown = JSON.stringify;
    // A fill with no alpha: rgb(...) or a mixed color, color(srgb r g b), with no "/ alpha" part.
    const opaque = (fill) => /^rgb\(/.test(fill) || /^color\(srgb [\d.]+ [\d.]+ [\d.]+\)$/.test(fill);
    const near = (first, second) => Math.abs(first - second) <= 0.5;
    const sameBox = (first, second) =>
      first !== null &&
      second !== null &&
      near(first.left, second.left) &&
      near(first.top, second.top) &&
      near(first.right, second.right) &&
      near(first.bottom, second.bottom);
    // Header.
    for (const heading of out.header) {
      check(
        `header ${heading.key}: the icon and the name share a centre`,
        heading.iconCentre !== null && near(heading.iconCentre, heading.labelCentre),
        shown(heading),
      );
      if (heading.starGap !== null) {
        check(`header ${heading.key}: the asterisk hugs the name`, heading.starGap >= 0 && heading.starGap <= 2, shown(heading));
      }
    }
    check('no native title tooltip anywhere in the table', out.titles.length === 0, shown(out.titles));
    // Long text.
    const { editor } = out;
    check(
      'long text: the ring is the surface (2px solid, drawn inside its own edge)',
      editor.outline.width === '2px' && editor.outline.offset === '-2px' && editor.outline.style === 'solid',
      shown(editor.outline),
    );
    check('long text: the text box fills the surface exactly', sameBox(editor.panel, editor.area), shown(editor));
    check(
      'long text: the text box is transparent and edgeless',
      editor.areaFill === 'rgba(0, 0, 0, 0)' && editor.areaOutline === 'none' && editor.areaRadius === '0px',
      shown(editor),
    );
    check('long text: the surface is opaque', opaque(editor.fill), editor.fill);
    check('long text: the box sits on its cell', near(editor.panel.left, editor.cell.left) && near(editor.panel.top, editor.cell.top), shown(editor));
    check('long text: the box is at least as wide as its cell', editor.panel.width >= editor.cell.width - 0.5, shown(editor));
    check(
      'long text: the box stays inside the table, below the header',
      editor.panel.top >= editor.viewport.top - 0.5 && editor.panel.bottom <= editor.viewport.bottom + 0.5 && editor.panel.right <= editor.viewport.right + 0.5,
      shown(editor),
    );
    const { flipped } = out;
    check("long text near the bottom: the box ends at its cell's bottom edge", near(flipped.panel.bottom, flipped.cell.bottom), shown(flipped));
    check('long text near the bottom: still below the header', flipped.panel.top >= flipped.viewport.top - 0.5, shown(flipped));
    // Inline.
    check('in-cell input: the input is its cell', sameBox(out.inline.input, out.inline.cell), shown(out.inline));
    check('in-cell input: the ring is drawn inside its edge', out.inline.outline.offset === '-2px' && out.inline.outline.width === '2px', shown(out.inline));
    check('in-cell input: an opaque fill', opaque(out.inline.fill), out.inline.fill);
    // Scrolling.
    check('at rest: no shadow at the pinned edge', !out.rest.scrolled && out.rest.shadow === 'none', shown(out.rest));
    check('a middle offset rests on a column start', out.middle.cut.length === 0, shown(out.middle));
    check('scrolled: the pinned edge has its shadow', out.middle.scrolled && out.middle.shadow !== 'none', shown(out.middle));
    check('the far end rests on a column start too', out.end.cut.length === 0 && out.end.scrollLeft > 0, shown(out.end));
    check(
      'the keyboard reaches the last column whole',
      out.walked.cut.length === 0 && out.walked.active.right <= out.walked.viewRight + 0.5 && out.walked.active.left >= out.walked.pinnedEnd - 0.5,
      shown(out.walked),
    );
    check('a cut cell shows its full words in the tip', out.tip === 'Our first home, in a 1940s bungalow on the east side', out.tip);
    check('empty: the empty state with its New item button', out.empty.state && out.empty.action, shown(out.empty));
  }
  if (failures.length > 0) {
    console.error(`cms-table-geometry-chromium: ${failures.length} of ${checked} checks failed\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log(`cms-table-geometry-chromium: ${checked} checks passed`);
})();

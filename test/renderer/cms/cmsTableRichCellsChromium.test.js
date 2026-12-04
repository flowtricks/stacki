// Goal: the CMS table draws a long-text cell's markup as it reads (italic, bold, a link, code, the line-break mark, a
// component's chip) in real Chromium under the app's stylesheets, on one line with an ellipsis in short rows and
// wrapped in tall rows, every row the same height for its row-height setting; and drawing it so costs a 5,000-row
// table no more than the budget the plain words had: opening the table and scrolling it end to end stay within a
// bound scaled from the plain table timed in the same run, and the rows drawn stay bounded.
// Method: jsdom has no layout or paint, so the in-memory 5,000-row table (helpers/richTableHost.tsx) is bundled for
// the browser and mounted in ONE hidden Electron window (mock keychain, its own throwaway user data), once drawing
// the body as plain words (the table before formatted cells) and once formatted, alternated three times each; the
// median of each is compared, so a busy machine slows both alike. A first draw's CPU is timed in plain and formatted
// pairs inside each load, so a busy moment falls on both halves of a pair. Waits are on frames and on the state read, never a
// fixed pause. Set STACKI_CMS_RICH_SHOTS to a folder to also write a PNG of the short and tall formatted tables.
// The window renders offscreen: a window that is only hidden gets about one frame a second under Xvfb (and, by the
// same 240 s kill, on the Windows runner), so the six timed runs of 80 frame waits each overran the probe's timeout and it was killed with nothing to
// say. Offscreen rendering keeps its own 60 Hz frame clock on every platform. Every frame wait is also bounded
// (FRAME_WAIT_MS_MAX), so a frame that never comes fails the probe at once, saying so, instead of at the timeout.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { buildSync } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

const ROWS = 5_000;
// The formatted table may take this many times the plain table's median, plus one frame's worth of slack per step
// for the browser's own jitter: a regression that redraws or re-reads every row blows well past it.
const SLOWDOWN_RATIO_MAX = 1.6;
const SCROLL_STEPS = 40;
const MOUNT_ROUNDS = 10;
// The probe loads the table six times, plain and formatted alternately, and mounts the pairs on every load.
const TIMED_LOADS = 6;
// A frame is ~16 ms; one that has not come in this long is not coming (see the method above).
const FRAME_WAIT_MS_MAX = 5_000;

const SHEETS = [
  'src/features/style/tokens.css',
  'src/app/styles.css',
  'src/ui/richPreview/richPreview.css',
  'src/features/cms/table/cmsTable.css',
  'src/features/cms/table/view/viewBar.css',
];

const ENTRY = `
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { richTable } from ${JSON.stringify(repoPath('test/helpers/richTableHost.tsx'))};

const look = location.hash === '#plain' ? 'plain' : 'rich';
window.avb = {};
const root = createRoot(document.getElementById('root'));
const table = () => (
  <div className="cms-view" style={{ width: 1000, height: 600, display: 'flex', flexDirection: 'column' }}>{richTable(look, ${ROWS})}</div>
);
const started = performance.now();
root.render(table());
// Mounting the whole table synchronously, layout included: the CPU a first draw costs, which frame-paced timings
// hide while each step fits in its frame. The plain and the formatted table are mounted in pairs in the same page, the
// order alternating, so whatever else the machine is doing at that moment slows both halves of a pair alike: timed in
// separate page loads, a busy moment that fell on the formatted loads alone failed the budget on Linux CI (Check run
// 47094947943: 15.5 ms plain, 37.9 ms formatted) and reproduces under Docker with two CPUs and busy processes running
// only while the formatted table is measured.
const tableOf = (kind) => (
  <div className="cms-view" style={{ width: 1000, height: 600, display: 'flex', flexDirection: 'column' }}>{richTable(kind, ${ROWS})}</div>
);
const mountOnce = (kind) => {
  flushSync(() => root.render(null));
  const begun = performance.now();
  flushSync(() => root.render(tableOf(kind)));
  document.body.getBoundingClientRect();
  return performance.now() - begun;
};
window.mountPairs = (rounds) => {
  const pairs = [];
  for (let round = 0; round < rounds; round++) {
    if (round % 2 === 0) {
      const plain = mountOnce('plain');
      pairs.push({ plain, rich: mountOnce('rich') });
    } else {
      const rich = mountOnce('rich');
      pairs.push({ plain: mountOnce('plain'), rich });
    }
  }
  flushSync(() => root.render(table()));
  return pairs;
};
const frame = () =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no frame came in ${FRAME_WAIT_MS_MAX} ms: the window stopped drawing')), ${FRAME_WAIT_MS_MAX});
    requestAnimationFrame(() => {
      clearTimeout(timer);
      resolve();
    });
  });
window.frame = frame;
const bodyRows = () => document.querySelectorAll('.cms-table-row:not(.cms-table-head):not(.cms-table-group)');
// Opening ends on the first frame that shows body rows; 600 frames is ten seconds at 60 Hz.
(async () => {
  for (let count = 0; count < 600; count++) {
    await frame();
    if (bodyRows().length > 1) {
      window.openMs = performance.now() - started;
      return;
    }
  }
  window.openMs = -1;
})();
window.scrollRun = async (steps) => {
  const scroller = document.querySelector('.cms-table-scroller');
  const span = scroller.scrollHeight - scroller.clientHeight;
  const heights = new Set();
  let drawnMax = 0;
  const begun = performance.now();
  for (let step = 1; step <= steps; step++) {
    scroller.scrollTop = Math.floor((span * step) / steps);
    await frame();
    await frame();
    const rows = bodyRows();
    drawnMax = Math.max(drawnMax, rows.length);
    for (const row of rows) {
      heights.add(Math.round(row.getBoundingClientRect().height));
    }
  }
  return { scrollMs: performance.now() - begun, drawnMax, heights: [...heights], atEnd: scroller.scrollTop >= span - 2 };
};
`;

const PROBE = `const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const path = require('path');
const fs = require('fs');
app.disableHardwareAcceleration();
app.on('window-all-closed', () => app.quit());
const { pollUntil } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
process.on('unhandledRejection', (error) => {
  console.error('probe failed: ' + String((error && error.stack) || error));
  app.exit(1);
});
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1040, height: 660, backgroundColor: '#191919', webPreferences: { backgroundThrottling: false, offscreen: true } });
  const js = (code) => win.webContents.executeJavaScript(code);
  const dir = process.env.STACKI_CMS_RICH_SHOTS;
  const open = async (look) => {
    await win.loadURL('file://' + path.join(__dirname, 'index.html') + '?case=' + Date.now() + '#' + look);
    await pollUntil({ what: 'the ' + look + ' table opened', read: () => js('window.openMs'), until: (ms) => typeof ms === 'number' });
  };
  const timings = { plain: [], rich: [], pairs: [] };
  const hogs = [];
  for (const look of ['plain', 'rich', 'plain', 'rich', 'plain', 'rich']) {
    for (const hog of hogs.splice(0)) { hog.kill(); }
    if (look === 'rich' && process.env.HOG) { for (let i = 0; i < Number(process.env.HOG); i++) { hogs.push(require('child_process').spawn(process.execPath, ['-e', 'for(;;){}'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })); } }
    await open(look);
    const openMs = await js('window.openMs');
    const scroll = await js('window.scrollRun(${SCROLL_STEPS})');
    timings.pairs.push(...(await js('window.mountPairs(${MOUNT_ROUNDS})')));
    timings[look].push({ openMs, ...scroll });
  }
  for (const hog of hogs.splice(0)) { hog.kill(); }
  await open('rich');
  const look = await js(\`(() => {
    const cell = document.querySelector('.cms-table-row:not(.cms-table-head) [data-column="body"]');
    const rich = cell.querySelector('.cms-table-rich');
    const preview = cell.querySelector('.rich-preview');
    const plainCell = [...document.querySelectorAll('[data-column="body"]')].find((each) => each.querySelector('.cms-table-rich') === null && each.closest('.cms-table-head') === null);
    const em = cell.querySelector('em');
    const strong = cell.querySelector('strong');
    const code = cell.querySelector('code');
    const link = cell.querySelector('.rich-preview-link');
    const chip = cell.querySelector('.rich-preview-chip');
    const richStyle = getComputedStyle(rich);
    return {
      tags: cell.textContent.includes('<'), title: (preview.getAttribute('aria-label') || ''), ownTips: cell.querySelectorAll('[data-tooltip], [title]').length,
      italic: getComputedStyle(em).fontStyle, bold: Number(getComputedStyle(strong).fontWeight),
      codeFont: getComputedStyle(code).fontFamily, codeBorder: getComputedStyle(code).borderTopWidth, codeFill: getComputedStyle(code).backgroundColor,
      linkColor: getComputedStyle(link).color, textColor: getComputedStyle(cell).color, chip: chip && chip.textContent,
      chipBorder: chip && getComputedStyle(chip).borderTopWidth,
      breakMark: cell.querySelector('.rich-preview-break') !== null,
      ellipsis: richStyle.textOverflow, overflow: richStyle.overflowX,
      clipped: rich.scrollWidth > rich.clientWidth, oneLine: rich.getBoundingClientRect().height <= 24,
      plainText: plainCell ? plainCell.textContent : undefined, plainSpan: plainCell ? plainCell.querySelector('.cms-table-text') !== null : false,
      script: document.querySelectorAll('.cms-table-view script').length,
    };
  })()\`);
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'cms-rich-cells-short.png'), (await capturePageRetrying(win.webContents)).toPNG());
  }
  await js("document.querySelector('button[aria-label=\\"Row height\\"]').click()");
  await pollUntil({ what: 'the row height menu', read: () => js("[...document.querySelectorAll('[role^=menuitem]')].map((item) => item.textContent)"), until: (items) => items.some((text) => text.includes('Tall')) });
  await js("[...document.querySelectorAll('[role^=menuitem]')].find((item) => item.textContent.includes('Tall')).click()");
  await pollUntil({ what: 'tall rows', read: () => js("document.querySelector('.cms-table-view').classList.contains('is-rows-tall')"), until: (tall) => tall === true });
  const tall = await js(\`(async () => {
    await window.frame();
    await window.frame();
    const rich = document.querySelector('.cms-table-row:not(.cms-table-head) [data-column="body"] .cms-table-rich');
    const lineHeight = parseFloat(getComputedStyle(rich).lineHeight) || 18;
    const wraps = rich.getBoundingClientRect().height > lineHeight * 1.5;
    const whiteSpace = getComputedStyle(rich.querySelector('.rich-preview')).whiteSpace;
    const scroll = await window.scrollRun(6);
    return { wraps, whiteSpace, heights: scroll.heights };
  })()\`);
  if (dir) {
    await js("document.querySelector('.cms-table-scroller').scrollTop = 0");
    await pollUntil({ what: 'the top rows', read: () => js("document.querySelector('.cms-table-scroller').scrollTop"), until: (top) => top === 0 });
    await js('window.frame().then(() => window.frame())');
    fs.writeFileSync(path.join(dir, 'cms-rich-cells-tall.png'), (await capturePageRetrying(win.webContents)).toPNG());
  }
  console.log(JSON.stringify({ timings, look, tall }));
  app.quit();
});`;

const median = (values) => {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)];
};

(() => {
  const electronPath = (() => {
    try {
      return require('electron');
    } catch {
      return undefined;
    }
  })();
  if (typeof electronPath !== 'string') {
    console.log('cms-table-rich-cells-chromium: skipped  [needs a Chromium]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/cms-table-rich-cells-chromium');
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
    `<!doctype html><meta charset=utf-8>${SHEETS.map((file) => `<link rel="stylesheet" href="file://${path.join(ROOT, file)}">`).join('')}<style>body{margin:0;background:#191919}*,*::before,*::after{transition:none!important;animation:none!important}#root{margin:20px}</style><div id="root"></div><script defer src="entry.js"></script>`,
  );
  fs.writeFileSync(path.join(directory, 'probe.js'), PROBE);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-cms-rich-cells-'));
  // The variable must be absent, not empty: an empty value still makes Electron run as plain Node on Windows.
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [path.join(directory, 'probe.js'), '--use-mock-keychain', `--user-data-dir=${userData}`], {
    encoding: 'utf8',
    timeout: 240000,
    env: environment,
  });
  // Chromium's helper processes can hold the profile a moment after the main process exits (EBUSY on Windows).
  fs.rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  const line = (run.stdout || '').split('\n').find((text) => text.trim().startsWith('{'));
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 800));
  } else {
    const { timings, look, tall } = JSON.parse(line);
    const summary = (runs) => ({
      openMs: median(runs.map((each) => each.openMs)),
      scrollMs: median(runs.map((each) => each.scrollMs)),
      drawnMax: Math.max(...runs.map((each) => each.drawnMax)),
      heights: [...new Set(runs.flatMap((each) => each.heights))],
      atEnd: runs.every((each) => each.atEnd),
    });
    const plain = { ...summary(timings.plain), mountMs: median(timings.pairs.map((pair) => pair.plain)) };
    const rich = { ...summary(timings.rich), mountMs: median(timings.pairs.map((pair) => pair.rich)) };
    check('every load mounted both tables in pairs', timings.pairs.length === TIMED_LOADS * MOUNT_ROUNDS, String(timings.pairs.length));
    const detail = JSON.stringify({ plain, rich });
    check('both tables opened', plain.openMs > 0 && rich.openMs > 0, detail);
    const openBudgetMs = plain.openMs * SLOWDOWN_RATIO_MAX + 50;
    const scrollBudgetMs = plain.scrollMs * SLOWDOWN_RATIO_MAX + SCROLL_STEPS * 4;
    check(`the formatted table opens within the plain table's budget (${Math.round(openBudgetMs)} ms)`, rich.openMs <= openBudgetMs, detail);
    check(`the formatted table scrolls end to end within the plain table's budget (${Math.round(scrollBudgetMs)} ms)`, rich.scrollMs <= scrollBudgetMs, detail);
    // A first draw of the formatted cells costs more DOM than the words alone; the bound keeps it a small share.
    const mountBudgetMs = plain.mountMs * SLOWDOWN_RATIO_MAX + 2;
    check(`a first draw of the formatted table stays within the plain table's budget (${mountBudgetMs.toFixed(1)} ms)`, rich.mountMs <= mountBudgetMs, detail);
    check('both tables scrolled to the last row', plain.atEnd && rich.atEnd, detail);
    check('the formatted table draws a bounded number of rows', rich.drawnMax <= 170 && rich.drawnMax <= plain.drawnMax + 2, detail);
    check('every short row is one height, formatted or not', rich.heights.length === 1 && rich.heights[0] === plain.heights[0], detail);
    const lookDetail = JSON.stringify(look);
    check('no tag text shows in a formatted cell', look.tags === false, lookDetail);
    check('the tooltip is the plain words', look.title.startsWith('Row 1 is proper, bold, linked and coded') && !look.title.includes('<'), lookDetail);
    check('a formatted cell has no tip of its own beside the table tip', look.ownTips === 0, lookDetail);
    check('italic reads italic, bold reads bold', look.italic === 'italic' && look.bold >= 600, lookDetail);
    check('code is mono on a fill, never a border', /mono|Menlo|Mono|monospace/i.test(look.codeFont) && look.codeBorder === '0px', lookDetail);
    check('a link takes the link colour', look.linkColor !== look.textColor, lookDetail);
    check('a component is a chip with its name, a fill, never a border', look.chip === 'Badge' && look.chipBorder === '0px', lookDetail);
    check('a line break is the small mark', look.breakMark === true, lookDetail);
    check(
      'a short row keeps one line, cut with an ellipsis',
      look.oneLine && look.clipped && look.ellipsis === 'ellipsis' && look.overflow === 'hidden',
      lookDetail,
    );
    check(
      'a plain value keeps its plain line',
      look.plainSpan === true && typeof look.plainText === 'string' && look.plainText.startsWith('Plain words'),
      lookDetail,
    );
    check('nothing in a value adds a script', look.script === 0, lookDetail);
    const tallDetail = JSON.stringify(tall);
    check('a tall row wraps the formatted words', tall.wraps === true && tall.whiteSpace === 'normal', tallDetail);
    check('every tall row is one height', tall.heights.length === 1 && tall.heights[0] === 100, tallDetail);
    console.log(
      `cms-table-rich-cells-chromium: ${ROWS} rows, open ${Math.round(plain.openMs)} ms plain / ${Math.round(rich.openMs)} ms formatted, ` +
        `scroll ${Math.round(plain.scrollMs)} ms / ${Math.round(rich.scrollMs)} ms over ${SCROLL_STEPS} steps, ` +
        `mount ${plain.mountMs.toFixed(1)} ms / ${rich.mountMs.toFixed(1)} ms`,
    );
  }
  if (failures.length > 0) {
    console.error(`cms-table-rich-cells-chromium: ${failures.length} of ${checked} checks failed\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log(`cms-table-rich-cells-chromium: ${checked} checks passed`);
})();

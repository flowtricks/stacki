// Goal: a read-only CMS table looks right in real Chromium under the app's stylesheets: the Read-only marker and
// Refresh sit in the table's header row beside the search, the marker is a fill with no border, its text reads, an
// errored source tints the marker, no New item is drawn, and nothing is appended below the grid as a paragraph.
// Method: jsdom has no layout, so the fixed test adapter (helpers/readOnlyTableHost.tsx) is bundled for the browser
// and mounted in ONE hidden Electron window (mock keychain, its own throwaway user data) for a read-only and an
// errored case. Computed styles and boxes are read after each case is drawn and settled, never after a fixed pause.
// Set STACKI_CMS_SOURCE_SHOTS to a folder to also write a PNG of each case.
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
  'src/features/cms/table/cmsTable.css',
  'src/features/cms/table/view/viewBar.css',
  'src/features/cms/sources/sourceStatus.css',
];

const ENTRY = `
import { createRoot } from 'react-dom/client';
import { readOnlyTable } from ${JSON.stringify(repoPath('test/helpers/readOnlyTableHost.tsx'))};

const errored = location.hash === '#errored';
window.avb = {};
const access = {
  kind: 'read',
  reason: errored ? 'This file couldn’t be read: More than 2 rows.' : 'These rows come from the web. Change them where they live.',
  errored,
  // A web kind with no channel of its own here: an API source would add its Desktop-only note to the tooltip.
  refresh: { projectPath: '/project', collection: 'team', kind: errored ? 'csv-file' : 'sheet-link' },
};
createRoot(document.getElementById('root')).render(
  <div className="cms-view" style={{ width: 900, height: 360, display: 'flex', flexDirection: 'column' }}>{readOnlyTable(access, { calls: [] })}</div>,
);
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
const drawn = async (what, expression) => {
  await pollUntil({ what, read: () => js(expression), until: (seen) => seen === true });
  await pollUntil({ what: what + ', settled', read: () => js(MOTION_SETTLED_EXPRESSION), until: (settled) => settled });
};
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 940, height: 400, backgroundColor: '#191919', webPreferences: { backgroundThrottling: false } });
  js = (code) => win.webContents.executeJavaScript(code);
  const dir = process.env.STACKI_CMS_SOURCE_SHOTS;
  const out = {};
  for (const name of ['read', 'errored']) {
    await win.loadURL('file://' + path.join(__dirname, 'index.html') + '?case=' + Date.now() + '#' + name);
    await drawn('the ' + name + ' table', "document.querySelectorAll('.cms-table-row').length === 4 && document.querySelector('.cms-source-read-only') !== null");
    out[name] = await js(\`(() => {
      const marker = document.querySelector('.cms-source-read-only');
      const refresh = document.querySelector('.cms-source-refresh');
      const search = document.querySelector('.cms-table-search');
      const bar = document.querySelector('.cms-table-toolbar');
      const m = marker.getBoundingClientRect();
      const r = refresh.getBoundingClientRect();
      const s = search.getBoundingClientRect();
      const style = getComputedStyle(marker);
      return {
        markerText: marker.textContent, markerTitle: (marker.dataset.tooltip || ''), refreshTitle: (refresh.dataset.tooltip || ''),
        border: style.borderTopWidth + ' ' + style.borderTopStyle, background: style.backgroundColor, color: style.color,
        barBackground: getComputedStyle(bar).backgroundColor,
        sameRow: Math.abs((m.top + m.height / 2) - (s.top + s.height / 2)) < 4 && Math.abs((r.top + r.height / 2) - (s.top + s.height / 2)) < 4,
        markerHeight: m.height, refreshWidth: r.width, refreshHeight: r.height,
        newItem: document.querySelector('.cms-table-new') !== null,
        paragraphs: document.querySelectorAll('.cms-table-view p').length,
        readOnlyClass: document.querySelector('.cms-table-view').classList.contains('is-read-only'),
        gutter: getComputedStyle(document.querySelector('.cms-table-scroller')).scrollbarGutter,
      };
    })()\`);
    if (dir) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'cms-read-only-' + name + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
    }
  }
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
    console.log('cms-table-read-only-chromium: skipped  [needs a Chromium]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/cms-table-read-only-chromium');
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
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-cms-read-only-'));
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
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 800));
  } else {
    const result = JSON.parse(line);
    for (const [name, look] of Object.entries(result)) {
      check(`${name}: the table is marked read-only and offers no New item`, look.readOnlyClass && !look.newItem, JSON.stringify(look));
      check(`${name}: the marker and Refresh share the header row with the search`, look.sameRow, JSON.stringify(look));
      check(
        `${name}: the marker is a fill, never a border`,
        look.border.startsWith('0px') && !/rgba\(0, 0, 0, 0\)/.test(look.background),
        JSON.stringify(look),
      );
      check(`${name}: the marker says Read-only, its tooltip says why`, look.markerText === 'Read-only' && look.markerTitle.length > 0, JSON.stringify(look));
      check(`${name}: Refresh is a 28px button with a tooltip`, Math.round(look.refreshWidth) === 28 && look.refreshTitle.length > 0, JSON.stringify(look));
      check(`${name}: nothing is appended as a paragraph`, look.paragraphs === 0, JSON.stringify(look));
      check(`${name}: the grid keeps a stable scrollbar gutter`, look.gutter.includes('stable'), JSON.stringify(look));
    }
    check('read: a web source that was never fetched says so', result.read.refreshTitle === 'Not fetched yet', JSON.stringify(result.read));
    check(
      'errored: a local source says where its rows are',
      result.errored.refreshTitle === 'These rows are in your site’s files.',
      JSON.stringify(result.errored),
    );
    check(
      'errored: the marker is tinted, unlike the plain one',
      result.errored.background !== result.read.background,
      JSON.stringify([result.errored, result.read]),
    );
  }
  if (failures.length > 0) {
    console.error(`cms-table-read-only-chromium: ${failures.length} of ${checked} checks failed\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log(`cms-table-read-only-chromium: ${checked} checks passed`);
})();

// Goal: a choice cell in the CMS table shows a dropdown chevron before it is clicked, and it costs nothing: the chevron
// sits at the end of the cell (the left in a right-to-left page), is quiet until the cell is chosen, never changes a
// row's height, leaves a short value where it was, and cuts a long value with an ellipsis before it. A read-only table
// draws none, and neither does a text cell.
// Method: jsdom has no layout, so the fixed test adapter (helpers/readOnlyTableHost.tsx; its fourth column is the
// choice column) is bundled for the browser and mounted in ONE hidden Electron window (mock keychain, throwaway user
// data) for an editable, a read-only and a right-to-left case. Boxes and colors are read once the table is drawn and
// settled, never after a fixed pause. Set STACKI_CHOICE_CHEVRON_SHOTS to a folder to also write a PNG of each case.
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

const name = location.hash.slice(1);
if (name === 'rtl') {
  document.documentElement.dir = 'rtl';
}
window.avb = {};
const access =
  name === 'read'
    ? { kind: 'read', reason: 'Code in this site builds these rows.', errored: false, refresh: { projectPath: '/project', collection: 'team', kind: 'code-loader' } }
    : { kind: 'edit' };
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
const ROW = "document.querySelectorAll('.cms-table-row:not(.cms-table-head)')";
const MEASURE = \`(() => {
  const rows = [...document.querySelectorAll('.cms-table-row:not(.cms-table-head):not(.cms-table-group)')];
  const cell = (row, column) => rows[row].querySelectorAll('.cms-table-cell')[column];
  const chevron = (row) => cell(row, 3).querySelector('.cms-table-choice-chevron');
  const box = (element) => { const r = element.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, height: r.height }; };
  const text = cell(0, 3).querySelector('.cms-table-text');
  const target = chevron(0);
  return {
    chevrons: rows.map((row, index) => chevron(index) !== null),
    otherChevrons: rows.map((row, index) => cell(index, 0).querySelector('.cms-table-choice-chevron') !== null || cell(index, 1).querySelector('.cms-table-choice-chevron') !== null),
    rowHeights: rows.map((row) => row.getBoundingClientRect().height),
    cell: box(cell(0, 3)),
    chevron: target === null ? undefined : box(target),
    text: text === null ? undefined : box(text),
    rtl: document.documentElement.dir === 'rtl',
  };
})()\`;
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 940, height: 400, backgroundColor: '#191919', webPreferences: { backgroundThrottling: false } });
  js = (code) => win.webContents.executeJavaScript(code);
  const dir = process.env.STACKI_CHOICE_CHEVRON_SHOTS;
  const out = {};
  for (const name of ['edit', 'read', 'rtl']) {
    await win.loadURL('file://' + path.join(__dirname, 'index.html') + '?case=' + Date.now() + '#' + name);
    await drawn('the ' + name + ' table', "document.querySelectorAll('.cms-table-row').length === 4");
    out[name] = await js(MEASURE).catch((error) => {
      throw new Error(name + ' measure: ' + String(error));
    });
    if (dir) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'choice-chevron-' + name + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
    }
    if (name === 'edit') {
      out.lit = await js(\`(() => {
        const cell = \${ROW}[0].querySelectorAll('.cms-table-cell')[3];
        const quiet = getComputedStyle(cell.querySelector('.cms-table-choice-chevron')).color;
        cell.classList.add('is-active');
        return { quiet, lit: getComputedStyle(cell.querySelector('.cms-table-choice-chevron')).color };
      })()\`);
      out.longText = await js(\`(() => {
        const text = \${ROW}[0].querySelectorAll('.cms-table-cell')[3].querySelector('.cms-table-text');
        const before = text.getBoundingClientRect().left;
        text.textContent = 'A very long choice label that cannot fit in the column at all, not even close';
        const rect = text.getBoundingClientRect();
        return {
          before,
          after: rect.left,
          ellipsis: getComputedStyle(text).textOverflow,
          clipped: text.scrollWidth > text.clientWidth,
          textRight: rect.right,
          chevronLeft: document.querySelector('.cms-table-choice-chevron').getBoundingClientRect().left,
        };
      })()\`);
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
    console.log('cms-table-choice-chevron-chromium: skipped  [needs a Chromium]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/cms-table-choice-chevron-chromium');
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
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-choice-chevron-'));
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
    const { edit, read, rtl, longText, lit } = JSON.parse(line);
    const shown = JSON.stringify;
    check('edit: every choice cell, the empty one included, has a chevron', edit.chevrons.every(Boolean), shown(edit));
    check(
      'edit: no text or number cell has one',
      edit.otherChevrons.every((has) => !has),
      shown(edit),
    );
    check(
      'read: a read-only table has none',
      read.chevrons.every((has) => !has),
      shown(read),
    );
    check('edit: the chevron ends the cell', edit.cell.right - edit.chevron.right < 16 && edit.chevron.right <= edit.cell.right, shown(edit));
    check('edit: rows keep one height, with or without a chevron', new Set(edit.rowHeights.map(Math.round)).size === 1, shown(edit.rowHeights));
    check('edit: a short value starts where it would without a chevron', Math.round(edit.text.left - edit.cell.left) === 10, shown(edit));
    check('rtl: the chevron ends the cell on the left', rtl.rtl && rtl.chevron.left - rtl.cell.left < 16 && rtl.text.left > rtl.chevron.left, shown(rtl));
    check(
      'edit: a long value is cut with an ellipsis before the chevron',
      longText.ellipsis === 'ellipsis' && longText.clipped && longText.textRight <= longText.chevronLeft,
      shown(longText),
    );
    check('edit: a long value starts where a short one does', longText.before === longText.after, shown(longText));
    check('edit: the chevron is quiet until the cell is chosen', lit.quiet !== lit.lit, shown(lit));
  }
  if (failures.length > 0) {
    console.error(`cms-table-choice-chevron-chromium: ${failures.length} of ${checked} checks failed\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log(`cms-table-choice-chevron-chromium: ${checked} checks passed`);
})();

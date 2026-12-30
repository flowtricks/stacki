// Goal: the Pages panel's "From integrations" folder (the routes an Astro integration injected) shows its routes when it
// is opened, in real Chromium. Issue #157: the folder's container carried `vars-table`, a two-column grid, so the
// heading took the first column and the first route was laid into the second at zero width, and an opened folder
// looked empty. Here, closed, the folder draws no route rows; opened (a click on its heading), the heading reports
// aria-expanded="true" and every route is a full-width row stacked beneath the heading at the panel's left edge; a
// click on a row hands that route to the select callback.
//
//   node test/renderer/pages/injectedRoutesChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays the panel out. A harness bundles the real
// InjectedRoutes component with styles.css inside a `.panel-body` at the Pages panel's least width (280px), with two
// injected routes and a select callback that records calls. It is loaded in one hidden window (mock keychain, a
// temporary profile), driven by clicks, and closed. Each step polls once per animation frame (bounded) until its state
// is drawn, and boxes are read with getBoundingClientRect. A screenshot of the opened folder is written to
// node_modules/.stacki-test/injected-routes/.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const HARNESS = `
import { createRoot } from 'react-dom/client';
import './src/app/styles.css';
import { InjectedRoutes } from './src/features/pages/InjectedRoutes';

window.calls = [];
const routes = [
  { route: '/styleguide', entrypoint: 'src/styleguide/StyleGuide.astro', from: undefined, params: [] },
  { route: '/kit', entrypoint: undefined, from: undefined, params: [] },
];
createRoot(document.getElementById('root')).render(
  <div className="panel-body" id="panel" style={{ width: 280, background: 'var(--bg-panel)' }}>
    <InjectedRoutes routes={routes} currentPage={undefined} select={(route) => { window.calls.push(route.route); }} />
  </div>,
);
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="harness.css">' +
  '<style>html,body{margin:0;background:#111}</style></head><body><div id="root"></div>' +
  '<script>window.avb=new Proxy({},{get:()=>async()=>({ok:false,error:{code:"x",message:"x"}})});</script><script src="harness.js"></script></body></html>';

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
// Polls once per frame, at most 600 frames, until the expression yields a value.
const until = (expression) => \`new Promise((resolve) => {
  let frames = 0;
  const step = () => {
    frames += 1;
    const value = (() => { \${expression} })();
    if (value !== undefined) { resolve(value); return; }
    if (frames > 600) { resolve({ error: 'timed out: ' + \${JSON.stringify(expression)} }); return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})\`;
// The route rows are the folder's list items other than its heading.
const ROWS = "[...document.querySelectorAll('.pages-injected > .list-item:not(.pages-injected-head)')]";
const BOX = 'const box = (element) => { const r = element.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; };';
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const result = {};
  const win = new BrowserWindow({ show: false, width: 600, height: 400, webPreferences: { backgroundThrottling: false } });
  try {
    await win.loadFile(path.join(DIRECTORY, 'host.html'));
    result.closed = await win.webContents.executeJavaScript(until(\`
      const head = document.querySelector('.pages-injected-head');
      if (head === null || document.fonts.status !== 'loaded') { return undefined; }
      return { expanded: head.getAttribute('aria-expanded'), rows: \${ROWS}.length, label: head.textContent };
    \`));
    await win.webContents.executeJavaScript("(() => { document.querySelector('.pages-injected-head').click(); return true; })()");
    result.open = await win.webContents.executeJavaScript(until(\`
      \${BOX}
      const head = document.querySelector('.pages-injected-head');
      const rows = \${ROWS};
      if (head.getAttribute('aria-expanded') !== 'true' || rows.length < 2) { return undefined; }
      return { expanded: head.getAttribute('aria-expanded'), panel: box(document.getElementById('panel')), head: box(head),
        rows: rows.map((row) => ({ label: row.querySelector('.label')?.textContent ?? '', box: box(row),
          visible: getComputedStyle(row).visibility === 'visible' && getComputedStyle(row).display !== 'none' })) };
    \`));
    // Two frames, so the opened state has been painted before it is captured.
    await win.webContents.executeJavaScript('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    fs.writeFileSync(path.join(DIRECTORY, 'open.png'), (await capturePageRetrying(win.webContents)).toPNG());
    await win.webContents.executeJavaScript(\`(() => { \${ROWS}.find((row) => row.textContent.includes('/kit'))?.click(); return true; })()\`);
    result.calls = await win.webContents.executeJavaScript(until('return window.calls.length > 0 ? [...window.calls] : undefined;'));
    console.log('RESULT ' + JSON.stringify(result));
  } catch (error) {
    console.log('RESULT ' + JSON.stringify({ error: String(error && error.stack || error) }));
  }
  win.destroy();
  app.exit(0);
});
`;

function check(output) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) {
      failures.push(message);
    }
  };
  for (const key of ['closed', 'open', 'calls']) {
    if (output[key]?.error !== undefined) {
      failures.push(`${key}: ${output[key].error}`);
      return failures;
    }
  }
  expect(output.closed.expanded === 'false', `the folder starts closed: ${JSON.stringify(output.closed)}`);
  expect(output.closed.rows === 0, `a closed folder draws no route rows: ${JSON.stringify(output.closed)}`);
  expect(output.open.expanded === 'true', `a click on the heading opens the folder: ${output.open.expanded}`);
  expect(
    JSON.stringify(output.open.rows.map((row) => row.label)) === JSON.stringify(['/styleguide', '/kit']),
    `every route is listed in order: ${JSON.stringify(output.open.rows.map((row) => row.label))}`,
  );
  const panel = output.open.panel;
  let previousBottom = output.open.head.bottom;
  for (const row of output.open.rows) {
    const detail = `${row.label}: ${JSON.stringify(row.box)} panel ${JSON.stringify(panel)} heading ${JSON.stringify(output.open.head)}`;
    expect(row.visible, `${row.label} is visible`);
    expect(row.box.width > 200, `${row.label} spans the panel, not a zero-width grid column (issue #157): ${detail}`);
    expect(row.box.width <= panel.width + 0.5, `${row.label} stays inside the panel: ${detail}`);
    expect(row.box.height > 0, `${row.label} has height: ${detail}`);
    expect(row.box.top >= previousBottom - 0.5, `${row.label} is stacked beneath the row above it: ${detail}`);
    expect(row.box.left - panel.left <= 24, `${row.label} starts at the panel's left edge: ${detail}`);
    previousBottom = row.box.bottom;
  }
  expect(JSON.stringify(output.calls) === JSON.stringify(['/kit']), `a click on a row selects that route: ${JSON.stringify(output.calls)}`);
  return failures;
}

(async () => {
  let electronPath;
  try {
    electronPath = require('electron');
  } catch {
    electronPath = undefined;
  }
  if (typeof electronPath !== 'string') {
    console.log('injected-routes: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/injected-routes');
  removeFolder(directory);
  fs.mkdirSync(directory, { recursive: true });
  buildSync({
    stdin: { contents: HARNESS, resolveDir: repoPath('.'), loader: 'tsx', sourcefile: 'harness.tsx' },
    bundle: true,
    outfile: path.join(directory, 'harness.js'),
    platform: 'browser',
    format: 'iife',
    jsx: 'automatic',
    logLevel: 'silent',
    loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'file', '.png': 'file' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  fs.writeFileSync(path.join(directory, 'host.html'), HOST);
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  // A profile of its own, thrown away afterwards, and the mock keychain: the run never touches the person's Stacki.
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-injected-routes-'));
  const run = spawnSync(electronPath, [probe, '--use-mock-keychain', `--user-data-dir=${profile}`], {
    encoding: 'utf8',
    timeout: 120_000,
    env: environment,
    maxBuffer: 16 * 1024 * 1024,
  });
  removeFolder(profile);
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  const failures = [];
  if (line === undefined) {
    failures.push(`the browser probe ran\n    ${(run.stderr || run.stdout || '').slice(0, 1500)}`);
  } else {
    const output = JSON.parse(line.slice('RESULT '.length));
    if (output.error !== undefined) {
      failures.push(`the probe ran to the end\n    ${output.error}`);
    } else {
      failures.push(...check(output));
    }
  }
  if (failures.length > 0) {
    console.error(`injected-routes: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`injected-routes: passed  [screenshot in ${directory}]`);
  }
})();

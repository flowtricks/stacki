// Goal: with OpenCode's whole catalog (852 models from six providers, flowtricks/stacki#169), the model menu's
// "More models" lists every model, grouped under a heading per provider with the provider cut from each row, opens
// fast, opens scrolled to the checked model with focus on it (the check at the end of the row), steps over headings
// with the keyboard while keeping the focused row in view, keeps a stable scrollbar gutter, and choosing a row sends
// the full `provider/model` value.
//
//   node test/renderer/ai/modelMenuChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays out and scrolls. A harness bundles the real Menu,
// the real `moreModelEntries` (ModelMenu.tsx) and styles.css, and opens a menu whose "More models" row holds the
// catalog, as the composer's model chip does. The probe opens the submenu with the keyboard, reads the rows, headings,
// focus, scroll box and timings, steps with the arrow keys across a provider boundary, then chooses a row. Waits are
// for a condition, bounded. The open submenu is captured in node_modules/.stacki-test/model-menu-chromium/.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

// The catalog the issue reported: provider ids and how many models each connected provider lists.
const PROVIDERS = [
  ['kilo', 'Kilo', 446],
  ['openrouter', 'OpenRouter', 333],
  ['google-vertex', 'Google Vertex', 45],
  ['nvidia', 'NVIDIA', 17],
  ['opencode', 'OpenCode Zen', 10],
  ['starta', 'Starta', 1],
];
const MODEL_COUNT = PROVIDERS.reduce((total, [, , count]) => total + count, 0);
// The checked model sits deep in the list (OpenRouter's 160th), so the menu must scroll to show it.
const CHECKED_VALUE = 'openrouter/vendor-159/model-159';
// Opening a submenu of every model must feel immediate. Generous for a hidden, contended CI window; a flat
// render of the old kind took well under it on a laptop. It measures what a person feels: key press to drawn rows.
const OPEN_MS_MAX = 1_500;

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import Menu from ${JSON.stringify(repoPath('src/ui/Menu.tsx'))};
import { moreModelEntries } from ${JSON.stringify(repoPath('src/features/ai/composer/ModelMenu.tsx'))};

const providers = ${JSON.stringify(PROVIDERS)};
const choices = providers.flatMap(([id, name, count]) =>
  Array.from({ length: count }, (_, index) => ({
    value: id + '/vendor-' + index + '/model-' + index,
    name: name + ' / Model ' + index + (index % 7 === 0 ? ' (free, long context preview)' : ''),
    description: undefined,
  })),
);
const model = { id: 'model', name: 'Model', category: 'model', currentValue: ${JSON.stringify(CHECKED_VALUE)}, choices };
window.picked = [];
const noop = () => {};
window.mount = () => {
  document.getElementById('host').innerHTML = '<button id="anchor" style="position:absolute;left:20px;bottom:20px">Model</button><div id="root"></div>';
  const root = createRoot(document.getElementById('root'));
  const anchor = document.getElementById('anchor');
  const entries = [
    { kind: 'item', id: 'model:a', label: 'Big Pickle', numberKey: 1, checked: false, onSelect: noop },
    { kind: 'submenu', id: 'more-models', label: 'More models', entries: moreModelEntries(model, choices, (option, value) => window.picked.push([option, value])) },
  ];
  root.render(React.createElement(Menu, { open: true, anchor, entries, label: 'Model', placement: 'above-start', onClose: noop }));
};
window.until = (condition, framesMax = 600) =>
  new Promise((resolve) => {
    let frames = 0;
    const tick = () => {
      let value;
      try { value = condition(); } catch { value = undefined; }
      if (value) { resolve(value); return; }
      frames += 1;
      if (frames > framesMax) { resolve(false); return; }
      requestAnimationFrame(tick);
    };
    tick();
  });
`;

const STEPS = `
const press = (key) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const submenu = () => [...document.querySelectorAll('.menu-surface')].find((surface) => surface.querySelector('.menu-heading') !== null);
const shows = (box, element) => {
  const outer = box.getBoundingClientRect();
  const inner = element.getBoundingClientRect();
  return inner.top >= outer.top - 0.5 && inner.bottom <= outer.bottom + 0.5;
};
const focusedRow = () => {
  const row = document.activeElement;
  return { label: row.querySelector('.menu-label')?.textContent, checked: row.getAttribute('aria-checked'), hasCheck: row.querySelector('.menu-check') !== null };
};
window.steps = {
  async open() {
    await window.until(() => document.activeElement?.textContent === 'Big Pickle');
    press('ArrowDown');
    const startedMs = performance.now();
    press('ArrowRight');
    const drawn = await window.until(() => submenu() !== undefined && submenu().querySelectorAll('.menu-row').length > 0);
    const openMs = performance.now() - startedMs;
    return { drawn: Boolean(drawn), openMs };
  },
  measure() {
    const box = submenu();
    const style = getComputedStyle(box);
    const rows = [...box.querySelectorAll('.menu-row')];
    const headings = [...box.querySelectorAll('.menu-heading')].map((heading) => heading.textContent);
    const checkedRows = rows.filter((row) => row.getAttribute('aria-checked') === 'true');
    const focused = document.activeElement;
    // The first row under each heading: its label must not repeat the provider.
    const firstUnder = [...box.querySelectorAll('.menu-heading')].map((heading) => heading.nextElementSibling?.querySelector('.menu-label')?.textContent);
    return {
      rowCount: rows.length,
      headings,
      firstUnder,
      labelsWithProvider: rows.filter((row) => / \\/ /.test(row.querySelector('.menu-label').textContent)).length,
      checkedCount: checkedRows.length,
      focused: focusedRow(),
      focusedShows: shows(box, focused),
      focusedInBox: box.contains(focused),
      scrollTop: box.scrollTop,
      scrolls: box.scrollHeight > box.clientHeight,
      gutter: style.scrollbarGutter,
      overflowY: style.overflowY,
      boxBottom: box.getBoundingClientRect().bottom,
      windowHeight: window.innerHeight,
    };
  },
  stepAcrossProviders() {
    // From the checked OpenRouter row, step to OpenRouter's last row, then once more: the heading is skipped.
    const box = submenu();
    const rows = [...box.querySelectorAll('.menu-row')];
    const lastOpenRouter = rows.findLastIndex((row) => row.querySelector('.menu-label').textContent === 'Model 332');
    const from = rows.indexOf(document.activeElement);
    for (let index = from; index < lastOpenRouter; index += 1) {
      press('ArrowDown');
    }
    const atLast = focusedRow();
    const lastShows = shows(box, document.activeElement);
    press('ArrowDown');
    const next = document.activeElement;
    const heading = next.previousElementSibling;
    return { atLast, lastShows, next: focusedRow(), nextShows: shows(box, next), headingBefore: heading?.className === 'menu-heading' ? heading.textContent : undefined };
  },
  choose() {
    press('Enter');
    return window.picked;
  },
};
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"><style>html,body{margin:0;background:#161616}</style></head>' +
  '<body><div id="host"></div><script src="/harness.js"></script><script src="/steps.js"></script></body></html>';

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const http = require('http');
const path = require('path');
const { MOTION_SETTLED_EXPRESSION, waitFor } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
const DIRECTORY = ${JSON.stringify(directory)};
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const server = http.createServer((request, response) => {
    const name = request.url.split('?')[0] === '/' ? 'host.html' : request.url.split('?')[0].slice(1);
    const file = path.join(DIRECTORY, name);
    if (!file.startsWith(DIRECTORY) || !fs.existsSync(file)) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    response.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const win = new BrowserWindow({ show: false, width: 640, height: 720, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
  const host = (code) => win.webContents.executeJavaScript(code);
  const output = { opened: undefined, measured: undefined, stepped: undefined, picked: undefined, error: undefined };
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    await host('window.mount()');
    output.opened = await host('window.steps.open()');
    await waitFor({ what: 'the submenu at rest', read: () => host(MOTION_SETTLED_EXPRESSION), until: (settled) => settled === true });
    output.measured = await host('window.steps.measure()');
    await host('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    fs.writeFileSync(path.join(DIRECTORY, 'more-models.png'), (await capturePageRetrying(win.webContents)).toPNG());
    output.stepped = await host('window.steps.stepAcrossProviders()');
    await host('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    fs.writeFileSync(path.join(DIRECTORY, 'more-models-stepped.png'), (await capturePageRetrying(win.webContents)).toPNG());
    output.picked = await host('window.steps.choose()');
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  win.destroy(); server.close(); app.quit();
});
`;

function check(output) {
  const failures = [];
  const expect = (name, condition, detail) => {
    if (!condition) {
      failures.push(detail === undefined ? name : `${name} (${JSON.stringify(detail)})`);
    }
  };
  const { opened, measured, stepped, picked } = output;
  expect('the submenu opened from the keyboard', opened?.drawn === true, opened);
  if (opened?.drawn !== true || measured === undefined) {
    return failures;
  }
  expect(`the submenu of ${MODEL_COUNT} models opened within ${OPEN_MS_MAX} ms`, opened.openMs <= OPEN_MS_MAX, Math.round(opened.openMs));
  expect('every model is listed, none capped', measured.rowCount === MODEL_COUNT, measured.rowCount);
  expect(
    'one heading per provider, in the order the agent sent them',
    JSON.stringify(measured.headings) === JSON.stringify(PROVIDERS.map(([, name]) => name)),
    measured.headings,
  );
  expect(
    'the rows under a heading are named without the provider',
    measured.labelsWithProvider === 0 && measured.firstUnder.every((label) => label === 'Model 0 (free, long context preview)'),
    { labelsWithProvider: measured.labelsWithProvider, firstUnder: measured.firstUnder },
  );
  expect('exactly one row is checked', measured.checkedCount === 1, measured.checkedCount);
  expect(
    'focus is on the checked model, which draws its check',
    measured.focusedInBox === true && measured.focused.label === 'Model 159' && measured.focused.checked === 'true' && measured.focused.hasCheck === true,
    measured.focused,
  );
  expect('the menu scrolls, and opened scrolled to the checked model', measured.scrolls === true && measured.scrollTop > 0 && measured.focusedShows === true, {
    scrollTop: measured.scrollTop,
    shows: measured.focusedShows,
  });
  expect('the scroll box keeps a stable scrollbar gutter', measured.overflowY === 'auto' && measured.gutter === 'stable', [
    measured.overflowY,
    measured.gutter,
  ]);
  expect('the submenu stays inside the window', measured.boxBottom <= measured.windowHeight, [measured.boxBottom, measured.windowHeight]);
  expect('arrow keys keep the focused row in view', stepped?.atLast?.label === 'Model 332' && stepped.lastShows === true, stepped);
  expect(
    'the next arrow skips the provider heading to the next provider’s first model, and shows it',
    stepped?.next?.label === 'Model 0 (free, long context preview)' && stepped.headingBefore === 'Google Vertex' && stepped.nextShows === true,
    stepped,
  );
  expect(
    'choosing a row sends the option and the full provider/model value',
    JSON.stringify(picked) === JSON.stringify([['model', 'google-vertex/vendor-0/model-0']]),
    picked,
  );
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
    console.log('model-menu-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/model-menu-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  buildSync({
    stdin: { contents: HARNESS, resolveDir: repoPath('.'), loader: 'tsx', sourcefile: 'harness.tsx' },
    bundle: true,
    outfile: path.join(directory, 'harness.js'),
    platform: 'browser',
    format: 'iife',
    logLevel: 'silent',
    loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'file', '.png': 'file' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  fs.writeFileSync(path.join(directory, 'steps.js'), STEPS);
  fs.writeFileSync(path.join(directory, 'host.html'), HOST);
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [probe], { encoding: 'utf8', timeout: 120_000, env: environment, maxBuffer: 64 * 1024 * 1024 });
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
    console.log(`model-menu-chromium: opened in ${Math.round(output.opened?.openMs ?? -1)} ms`);
  }
  if (failures.length > 0) {
    console.error(`model-menu-chromium: ${failures.length} checks failed\n  ${failures.slice(0, 40).join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`model-menu-chromium: passed  [screenshots in ${directory}]`);
  }
})();

// Goal: with OpenCode's whole catalog (852 models from six providers, flowtricks/stacki#169), the model picker's
// panel lists every model, grouped under a heading per provider with the provider cut from each row, in a compact
// window (not a full-height menu) whose search narrows the list across providers and inside one provider, whose
// provider chips switch between providers, and which opens scrolled to the checked model with the caret in the
// search. Arrows move the highlight, Enter chooses, and choosing sends the full `provider/model` value.
//
//   node test/renderer/ai/modelMenuChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays out and scrolls. A harness bundles the real
// Menu and ModelPickerPanel and styles.css, and opens the panel from a menu's "More models" submenu row, as the
// composer's model chip does; the panel must open beside that row while the menu stays open around it.
// The probe reads the rows, headings, chips, scroll box and timings, searches, switches provider, then steps with
// the arrow keys and chooses. It then opens the panel again with 60 providers, in a short window, and drives it with
// real keys and a real pointer: the list keeps its room, typing highlights the first match, Home moves the caret, the
// chips are one Tab stop moved through by the arrows, and a hover never scrolls the list. Waits are for a condition, bounded. Screenshots land in
// node_modules/.stacki-test/model-menu-chromium/.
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
const OPENROUTER_COUNT = PROVIDERS.find(([id]) => id === 'openrouter')[2];
// The checked model sits deep in the list (OpenRouter's 160th), so the panel must scroll to show it.
const CHECKED_VALUE = 'openrouter/vendor-159/model-159';
// Opening the panel must feel immediate. Generous for a hidden, contended CI window; a flat render of all rows
// took well under it on a laptop. It measures what a person feels: open to drawn rows.
const OPEN_MS_MAX = 1_500;

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import Menu from ${JSON.stringify(repoPath('src/ui/Menu.tsx'))};
import { ModelPickerPanel } from ${JSON.stringify(repoPath('src/features/ai/composer/ModelPickerPanel.tsx'))};
import { ENGLISH_TRANSLATE } from ${JSON.stringify(repoPath('shared/properties/i18n/englishTranslator.ts'))};

const choicesOf = (providers) => providers.flatMap(([id, name, count]) =>
  Array.from({ length: count }, (_, index) => ({
    value: id + '/vendor-' + index + '/model-' + index,
    name: name + ' / Model ' + index + (index % 7 === 0 ? ' (free, long context preview)' : ''),
    description: undefined,
  })),
);
window.picked = [];
window.closed = false;
window.mount = (providers = ${JSON.stringify(PROVIDERS)}) => {
  const choices = choicesOf(providers);
  const model = { id: 'model', name: 'Model', category: 'model', currentValue: ${JSON.stringify(CHECKED_VALUE)}, choices };
  window.root?.unmount();
  document.getElementById('host').innerHTML = '<button id="anchor" style="position:absolute;left:20px;bottom:20px">Model</button><div id="root"></div>';
  const root = createRoot(document.getElementById('root'));
  window.root = root;
  const anchor = document.getElementById('anchor');
  window.t0 = performance.now();
  const noop = () => {};
  const entries = [
    { kind: 'item', id: 'model:a', label: 'Big Pickle', numberKey: 1, checked: false, onSelect: noop },
    {
      kind: 'submenu',
      id: 'more-models',
      label: 'More models',
      entries: [],
      panelClassName: 'ai-model-picker',
      panel: React.createElement(ModelPickerPanel, {
        translate: ENGLISH_TRANSLATE,
        model,
        choices,
        onPick: (option, value) => { window.picked.push([option, value]); window.closed = true; },
      }),
    },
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
const panel = () => document.querySelector('.ai-model-picker');
const body = () => panel()?.querySelector('.ai-model-picker-body');
const rows = () => [...(body()?.querySelectorAll('.menu-row') ?? [])];
const headings = () => [...(body()?.querySelectorAll('.menu-heading') ?? [])].map((heading) => heading.textContent);
const shows = (box, element) => {
  const outer = box.getBoundingClientRect();
  const inner = element.getBoundingClientRect();
  return inner.top >= outer.top - 0.5 && inner.bottom <= outer.bottom + 0.5;
};
const typeSearch = (text) => {
  const input = panel().querySelector('input');
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
};
const chip = (name) => [...panel().querySelectorAll('.ai-model-picker-chip')].find((candidate) => candidate.textContent === name);
window.steps = {
  async open() {
    await window.until(() => document.activeElement?.textContent === 'Big Pickle');
    const press = (key) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    press('ArrowDown');
    const startedMs = performance.now();
    press('ArrowRight');
    const drawn = await window.until(() => rows().length > 0);
    return { drawn: Boolean(drawn), openMs: performance.now() - startedMs };
  },
  measure() {
    const box = body();
    const style = getComputedStyle(box);
    const surface = panel();
    const checked = rows().find((row) => row.getAttribute('aria-checked') === 'true');
    return {
      rowCount: rows().length,
      headings: headings(),
      chips: [...surface.querySelectorAll('.ai-model-picker-chip')].map((candidate) => candidate.textContent),
      labelsWithProvider: rows().filter((row) => / \\/ /.test(row.querySelector('.menu-label').textContent)).length,
      checkedCount: rows().filter((row) => row.getAttribute('aria-checked') === 'true').length,
      checkedLabel: checked?.querySelector('.menu-label')?.textContent,
      checkedShows: checked !== undefined && shows(box, checked),
      focusIsSearch: document.activeElement?.tagName === 'INPUT',
      scrollTop: box.scrollTop,
      scrolls: box.scrollHeight > box.clientHeight,
      gutter: style.scrollbarGutter,
      overflowY: style.overflowY,
      panelWidth: surface.getBoundingClientRect().width,
      panelHeight: surface.getBoundingClientRect().height,
      boxBottom: surface.getBoundingClientRect().bottom,
      windowHeight: window.innerHeight,
      rootBeside: (() => {
        const root = document.querySelector('[role="menu"]');
        if (root === null) {
          return false;
        }
        const rootBox = root.getBoundingClientRect();
        const panelBox = surface.getBoundingClientRect();
        // Beside its row, as a submenu opens: past the root menu's left edge, overlapping only its padding.
        return panelBox.left >= rootBox.right - 16 && panelBox.left > rootBox.left;
      })(),
    };
  },
  async filterBySearch() {
    typeSearch('vendor-159');
    await window.until(() => rows().length === 2);
    return {
      labels: rows().map((row) => row.querySelector('.menu-label').textContent),
      headings: headings(),
      panelHeight: panel().getBoundingClientRect().height,
    };
  },
  async filterByProvider() {
    typeSearch('');
    await window.until(() => rows().length === ${MODEL_COUNT});
    chip('OpenRouter').click();
    await window.until(() => rows().length === ${OPENROUTER_COUNT});
    typeSearch('model 332');
    await window.until(() => rows().length === 1);
    const scoped = rows()[0]?.querySelector('.menu-label')?.textContent;
    const scopedHeight = panel().getBoundingClientRect().height;
    typeSearch('');
    await window.until(() => rows().length === ${OPENROUTER_COUNT});
    chip('All').click();
    await window.until(() => rows().length === ${MODEL_COUNT});
    return { scoped, scopedHeight };
  },
  // What a screen reader and the person are told is highlighted, and where the focus and the list are.
  state() {
    const input = panel().querySelector('input');
    const named = document.getElementById(input.getAttribute('aria-activedescendant') ?? '');
    const highlighted = panel().querySelector('[role="option"][aria-selected="true"]');
    return {
      roles: [input.getAttribute('role'), body().getAttribute('role'), document.getElementById(input.getAttribute('aria-controls'))?.className],
      label: named?.querySelector('.menu-label').textContent,
      group: named?.closest('[role="group"]')?.getAttribute('aria-label'),
      named: named !== null && named === highlighted,
      focus: document.activeElement === input ? 'search' : document.activeElement?.textContent,
      caret: input.selectionStart,
      chip: panel().querySelector('[role="radio"][aria-checked="true"]').textContent,
      chipStops: panel().querySelectorAll('[role="radio"][tabindex="0"]').length,
      scrollTop: body().scrollTop,
      listHeight: body().clientHeight,
      inside: panel().getBoundingClientRect().top >= 0 && panel().getBoundingClientRect().bottom <= window.innerHeight && body().getBoundingClientRect().bottom <= panel().getBoundingClientRect().bottom,
    };
  },
  // A point on the last row the list's end cuts.
  cutRow() {
    const box = body().getBoundingClientRect();
    return { x: Math.round(box.left + 60), y: Math.round(box.bottom - 3) };
  },
  async stepAndChoose() {
    const active = () => panel().querySelector('[aria-selected="true"] .menu-label')?.textContent;
    panel().querySelector('input').focus();
    const before = active();
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    await window.until(() => active() !== before);
    const after = active();
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await window.until(() => window.closed === true);
    return { before, after };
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
  const output = { opened: undefined, measured: undefined, searched: undefined, scoped: undefined, stepped: undefined, picked: undefined, many: undefined, error: undefined };
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    await host('window.mount()');
    output.opened = await host('window.steps.open()');
    await waitFor({ what: 'the panel at rest', read: () => host(MOTION_SETTLED_EXPRESSION), until: (settled) => settled === true });
    output.measured = await host('window.steps.measure()');
    await host('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    fs.writeFileSync(path.join(DIRECTORY, 'more-models.png'), (await capturePageRetrying(win.webContents)).toPNG());
    output.searched = await host('window.steps.filterBySearch()');
    await host('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    fs.writeFileSync(path.join(DIRECTORY, 'more-models-searched.png'), (await capturePageRetrying(win.webContents)).toPNG());
    output.scoped = await host('window.steps.filterByProvider()');
    output.stepped = await host('window.steps.stepAndChoose()');
    output.picked = await host('window.picked');
    const frames = () => host('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    const state = async () => { await frames(); return host('window.steps.state()'); };
    const press = (keyCode, character) => {
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode });
      if (character !== undefined) { win.webContents.sendInputEvent({ type: 'char', keyCode: character }); }
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode });
    };
    const reaches = (what, until) => waitFor({ what, read: () => host('window.steps.state()'), until });
    win.setContentSize(640, 300);
    await waitFor({ what: 'the short window', read: () => host('window.innerHeight'), until: (height) => height === 300 });
    await frames(); // The resize event comes with the next frame, and it closes a menu that is open.
    const providers = Array.from({ length: 60 }, (_, index) => ['provider' + index, 'Provider number ' + index, 20]);
    await host('window.mount(' + JSON.stringify(providers) + ')');
    await host('window.steps.open()');
    await waitFor({ what: 'the short panel at rest', read: () => host(MOTION_SETTLED_EXPRESSION), until: (settled) => settled === true });
    const many = { opened: await state() };
    fs.writeFileSync(path.join(DIRECTORY, 'many-providers-short.png'), (await capturePageRetrying(win.webContents)).toPNG());
    press('End');
    many.end = await reaches('the last model highlighted', (read) => read.group === 'Provider number 59');
    for (const character of 'vendor-7') { press(character, character); }
    many.typed = await reaches('the search typed', (read) => read.caret === 8 && read.label !== many.end.label);
    press('Home');
    many.home = await reaches('the caret at the start', (read) => read.caret === 0);
    press('Tab');
    await reaches('the clear button focused', (read) => read.focus === '');
    press('Tab');
    many.tabbed = await reaches('the chosen chip focused', (read) => read.focus === 'All');
    press('Right');
    many.stepped = await reaches('the next chip chosen', (read) => read.chip === 'Provider number 0');
    await host("document.querySelectorAll('.ai-model-picker-chip')[3].focus()");
    press('Space', ' ');
    many.spaced = await reaches('Space chose the focused chip', (read) => read.chip === 'Provider number 2');
    press('Tab');
    many.around = await reaches('the search focused again', (read) => read.focus === 'search');
    await host("document.querySelector('.ui-search-clear').click()");
    many.cleared = await reaches('the search emptied', (read) => read.caret === 0 && read.label.startsWith('Model 0'));
    const point = await host('window.steps.cutRow()');
    win.webContents.sendInputEvent({ type: 'mouseMove', ...point });
    many.hovered = await reaches('the row under the pointer highlighted', (read) => read.label !== many.cleared.label);
    output.many = many;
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
  const { opened, measured, searched, scoped, stepped, picked, many, error } = output;
  expect('the panel opened', opened?.drawn === true, opened);
  if (error !== undefined) {
    failures.push(`the probe ran to the end\n    ${error}`);
    return failures;
  }
  if (opened?.drawn !== true || measured === undefined) {
    return failures;
  }
  expect(`the panel of ${MODEL_COUNT} models opened within ${OPEN_MS_MAX} ms`, opened.openMs <= OPEN_MS_MAX, Math.round(opened.openMs));
  expect('the root menu stays open beside the panel, as a submenu opens', measured.rootBeside === true, measured.rootBeside);
  expect('every model is listed, none capped', measured.rowCount === MODEL_COUNT, measured.rowCount);
  expect(
    'one heading per provider, in the order the agent sent them',
    JSON.stringify(measured.headings) === JSON.stringify(PROVIDERS.map(([, name]) => name)),
    measured.headings,
  );
  expect('the rows under a heading are named without the provider', measured.labelsWithProvider === 0, measured.labelsWithProvider);
  expect(
    'provider chips lead with All, then the providers in the order sent',
    JSON.stringify(measured.chips) === JSON.stringify(['All', ...PROVIDERS.map(([, name]) => name)]),
    measured.chips,
  );
  expect('exactly one row is checked', measured.checkedCount === 1, measured.checkedCount);
  expect(
    'the caret is in the search and the checked model, centred in the box',
    measured.focusIsSearch === true && measured.checkedLabel === 'Model 159' && measured.checkedShows === true && measured.scrollTop > 0,
    measured,
  );
  expect(
    'the list scrolls inside the panel, with a stable gutter',
    measured.scrolls === true && measured.overflowY === 'auto' && measured.gutter === 'stable',
    [measured.overflowY, measured.gutter],
  );
  expect(
    'the panel is compact and stays inside the window',
    measured.panelWidth <= 400 && measured.panelWidth >= 320 && measured.boxBottom <= measured.windowHeight,
    { width: measured.panelWidth, bottom: measured.boxBottom, height: measured.windowHeight },
  );
  expect(
    'searching a value narrows across providers, grouped',
    searched?.labels?.length === 2 && JSON.stringify(searched.headings) === JSON.stringify(['Kilo', 'OpenRouter']),
    searched,
  );
  expect('searching inside one provider finds only its models', scoped?.scoped === 'Model 332', scoped);
  expect(
    'the window keeps one height: filtering to two models, or one, changes the list inside, never the panel',
    Math.abs((searched?.panelHeight ?? -1) - measured.panelHeight) <= 1 && Math.abs((scoped?.scopedHeight ?? -1) - measured.panelHeight) <= 1,
    { full: measured.panelHeight, searched: searched?.panelHeight, scoped: scoped?.scopedHeight },
  );
  expect('the arrows move the highlight from the checked model', stepped?.before === 'Model 159' && stepped?.after === 'Model 160', stepped);
  expect(
    'choosing a row sends the option and the full provider/model value',
    JSON.stringify(picked) === JSON.stringify([['model', 'openrouter/vendor-160/model-160']]),
    picked,
  );
  expect(
    'the search is a combobox over the list, and names the highlighted row and its provider',
    JSON.stringify(many.opened.roles) === JSON.stringify(['combobox', 'listbox', 'ai-model-picker-body']) && many.end.named && many.end.label === 'Model 19',
    many.end,
  );
  expect('sixty providers in a short window leave the list its room, inside the panel', many.opened.listHeight >= 100 && many.opened.inside, many.opened);
  expect('typing highlights the first match, at the top', many.typed.group === 'Provider number 0' && many.typed.scrollTop === 0, many.typed);
  expect('Home moves the caret, not the highlight', many.home.label === many.typed.label && many.home.focus === 'search', many.home);
  expect(
    'the chips are one Tab stop, and the focus moves with the choice',
    many.stepped.chipStops === 1 && many.stepped.focus === 'Provider number 0',
    many.stepped,
  );
  expect('a hover on a row the end cuts never scrolls the list', many.hovered.scrollTop === many.cleared.scrollTop, many.hovered);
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
    failures.push(...check(output));
    console.log(`model-menu-chromium: opened in ${Math.round(output.opened?.openMs ?? -1)} ms`);
  }
  if (failures.length > 0) {
    console.error(`model-menu-chromium: ${failures.length} checks failed\n  ${failures.slice(0, 40).join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`model-menu-chromium: passed  [screenshots in ${directory}]`);
  }
})();

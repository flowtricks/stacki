// Goal: in a real browser, a code editor's keyword chips draw their value's own Central icon at chip
// size (display none, block, flex and grid; pointer-events auto and none), a keyword with no icon of
// its own draws the neutral dots, and the chip's picker (the Style panel's own control in the chip
// popover) draws the same icon for the same value: pointer-events' segments, and the rows of
// display's menu. Fills mark the chips, never a border, and a chip is a Tab stop.
//
//   node test/renderer/style/keywordChipIconsChromium.test.js
//   KEYWORD_CHIP_SHOTS=/absolute/directory node test/renderer/style/keywordChipIconsChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays out and paints the chips. A
// harness bundles the app's styles and the real CodeMirror extension (codeChipsExtension.ts) over a
// fixture stylesheet, and the real KeywordChipControl for display and pointer-events inside the
// chip's LayerPopover, one at a time as a chip opens them. The window is hidden (offscreen, never shown), runs with a mock keychain and a
// throwaway profile directory, and is closed at the end. The probe reads each chip's icon name, box
// and border, opens display's menu with a click, and reads its rows. With KEYWORD_CHIP_SHOTS set it
// also writes PNGs of the editor and the pickers there. Fixtures only: nothing touches a project.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const FIXTURE_CSS = [
  '.hidden { display: none; }',
  '.stack { display: block; }',
  '.row { display: flex; }',
  '.cells { display: grid; }',
  '.chip { display: inline-flex; }',
  '.wrapper { display: contents; }',
  '.button { pointer-events: auto; }',
  '.overlay { pointer-events: none; }',
  '.label { white-space: nowrap; }',
].join('\n');

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import ${JSON.stringify(repoPath('src/features/style/tokens.css'))};
import ${JSON.stringify(repoPath('src/features/style/utilities.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import { EditorView } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { css } from '@codemirror/lang-css';
import { codeChipsExtension } from ${JSON.stringify(repoPath('src/features/style/codeChips/codeChipsExtension.ts'))};
import { KeywordChipControl } from ${JSON.stringify(repoPath('src/features/style/codeChips/KeywordChipControl.tsx'))};
import LayerPopover from ${JSON.stringify(repoPath('src/features/style/LayerPopover.tsx'))};
import { ENGLISH_TRANSLATE } from ${JSON.stringify(repoPath('shared/properties/i18n/englishTranslator.ts'))};

const noop = () => {};
window.opened = [];
window.mount = () => {
  document.getElementById('host').innerHTML =
    '<div id="editor" class="code-editor" style="position:fixed;left:16px;top:16px;width:420px;font:13px/1.6 var(--font-family-mono, monospace);color:var(--color-text-primary)"></div>' +
    '<span id="display-anchor" style="position:fixed;left:480px;top:16px;width:16px;height:16px"></span><div id="root"></div>';
  const handlersRef = { current: { text: () => 'stylesheet', variables: () => [], translate: () => ENGLISH_TRANSLATE, onOpen: (request) => window.opened.push(request.chip.property), onView: noop } };
  window.view = new EditorView({
    parent: document.getElementById('editor'),
    state: EditorState.create({ doc: ${JSON.stringify(FIXTURE_CSS)}, extensions: [css(), codeChipsExtension(handlersRef)] }),
  });
  window.root = createRoot(document.getElementById('root'));
};
// One picker at a time, as a chip opens one: a popover is light-dismissed by the next one.
window.showPicker = (property) => {
  const id = property === 'display' ? 'display-picker' : 'events-picker';
  window.root.render(
    React.createElement(LayerPopover, { key: property, anchorEl: document.getElementById('display-anchor'), span: { left: 480, width: 340 }, onClose: noop, ariaLabel: property },
      React.createElement('div', { className: 'code-chip-keywords', id }, React.createElement(KeywordChipControl, { property, value: 'none', onCommit: noop }))),
  );
};
window.until = (condition, framesMax = 300) =>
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
const borderOf = (element) => {
  const style = getComputedStyle(element);
  return ['Top', 'Right', 'Bottom', 'Left'].reduce((sum, side) => sum + (style['border' + side + 'Style'] === 'none' ? 0 : parseFloat(style['border' + side + 'Width'])), 0);
};
const iconOf = (element) => element.querySelector('[data-central-icon]')?.getAttribute('data-central-icon');
window.steps = {
  async chips() {
    const drawn = await window.until(() => document.querySelectorAll('[data-code-chip="keyword"]').length >= 9);
    if (!drawn) { return { drawn: false }; }
    const chips = [...document.querySelectorAll('[data-code-chip="keyword"]')].map((chip) => {
      const box = chip.getBoundingClientRect();
      const svg = chip.querySelector('svg').getBoundingClientRect();
      return { icon: iconOf(chip), title: chip.title, width: box.width, height: box.height, svg: svg.width, border: borderOf(chip), fill: getComputedStyle(chip).backgroundColor, tabIndex: chip.tabIndex };
    });
    return { drawn: true, chips };
  },
  async events() {
    window.showPicker('pointer-events');
    const shown = await window.until(() => document.querySelector('#events-picker .embed-editor_display-seg') && document.querySelector('.embed-editor_layer-popover').style.visibility === 'visible');
    if (!shown) { return { shown: false }; }
    await window.until(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
    const segments = [...document.querySelectorAll('#events-picker .embed-editor_display-seg')].map((segment) => ({ icon: iconOf(segment), label: segment.getAttribute('aria-label'), title: segment.title, selected: segment.classList.contains('is-selected') }));
    return { shown: true, segments };
  },
  async openDisplayMenu() {
    window.showPicker('display');
    const shown = await window.until(() => document.querySelector('#display-picker .embed-editor_display-arrow') && document.querySelector('.embed-editor_layer-popover').style.visibility === 'visible');
    if (!shown) { return { open: false }; }
    document.querySelector('#display-picker .embed-editor_display-arrow').click();
    const open = await window.until(() => document.querySelectorAll('#display-picker .embed-editor_display-menu-item').length > 0);
    if (!open) { return { open: false }; }
    await window.until(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
    const rows = [...document.querySelectorAll('#display-picker .embed-editor_display-menu-item')].map((row) => ({ text: row.textContent, icon: iconOf(row) }));
    return { open: true, rows };
  },
  focusFirstChip() {
    const chip = document.querySelector('[data-code-chip="keyword"]');
    chip.focus();
    chip.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return { focused: document.activeElement === chip, opened: window.opened.slice() };
  },
};
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"><style>html,body{margin:0;background:var(--color-bg-surface, #161616)}</style></head>' +
  '<body><div id="host"></div><script src="/harness.js"></script><script src="/steps.js"></script></body></html>';

const PROBE = (directory, shots) => `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const SHOTS = ${JSON.stringify(shots ?? '')};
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
  const win = new BrowserWindow({ show: false, width: 860, height: 560, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
  const host = (code) => win.webContents.executeJavaScript(code);
  const shoot = async (name, rect) => {
    if (SHOTS === '') { return; }
    // An offscreen window paints on demand: ask for a frame and let it land before the capture.
    win.webContents.invalidate();
    await new Promise((resolve) => setTimeout(resolve, 400));
    const image = await win.webContents.capturePage(rect);
    fs.writeFileSync(path.join(SHOTS, name), image.toPNG());
  };
  const output = { chips: undefined, events: undefined, menu: undefined, keyboard: undefined, error: undefined };
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    await host('window.mount()');
    output.chips = await host('window.steps.chips()');
    await shoot('code-editor-chips.png', { x: 0, y: 0, width: 460, height: 260 });
    output.events = await host('window.steps.events()');
    await shoot('pointer-events-picker.png', { x: 470, y: 0, width: 370, height: 110 });
    output.menu = await host('window.steps.openDisplayMenu()');
    await shoot('display-picker-menu.png', { x: 470, y: 0, width: 370, height: 420 });
    output.keyboard = await host('window.steps.focusFirstChip()');
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  win.destroy(); server.close(); app.quit();
});
`;

const EXPECTED_CHIPS = [
  ['eyeOff', 'Hidden (display: none)'],
  ['sectionRows', 'Block on its own line (display: block)'],
  ['kanbanView', 'Flex layout (display: flex)'],
  ['gridBox', 'Grid layout (display: grid)'],
  ['columnsThreeWide', 'Inline flex layout (display: inline-flex)'],
  ['placeholder', 'Box removed, children kept (display: contents)'],
  ['cursorClick', 'Clickable (pointer-events: auto)'],
  ['block', 'Clicks pass through (pointer-events: none)'],
  ['more', 'No wrap (white-space: nowrap)'],
];

function check(output) {
  const failures = [];
  const expect = (label, condition, detail) => {
    if (!condition) {
      failures.push(`${label}: ${JSON.stringify(detail)}`);
    }
  };
  expect('the chips are drawn', output.chips?.drawn === true, output.chips);
  if (output.chips?.drawn !== true) {
    return failures;
  }
  const { chips } = output.chips;
  const segments = output.events?.segments ?? [];
  expect('pointer-events’ picker opens', output.events?.shown === true, output.events);
  expect(
    'each chip draws its value’s icon, named in plain words',
    JSON.stringify(chips.map((chip) => [chip.icon, chip.title])) === JSON.stringify(EXPECTED_CHIPS),
    chips.map((chip) => [chip.icon, chip.title]),
  );
  for (const chip of chips) {
    expect('a chip is 16px square', chip.width === 16 && chip.height === 16, chip);
    expect('its icon is drawn at 12px', chip.svg === 12, chip);
    expect('a fill marks it, never a border', chip.border === 0 && chip.fill !== 'rgba(0, 0, 0, 0)', chip);
    expect('a chip is a Tab stop', chip.tabIndex === 0, chip);
  }
  expect(
    'pointer-events’ segments draw the chips’ icons',
    JSON.stringify(segments.map((segment) => segment.icon)) === JSON.stringify(['cursorClick', 'block']),
    segments,
  );
  expect(
    'each segment’s tooltip names its value',
    segments.every((segment) => segment.title === segment.label && /\(pointer-events: (auto|none)\)$/.test(segment.title)),
    segments,
  );
  expect('the declaration’s value is the selected segment', segments[1]?.selected === true, segments);
  expect('display’s menu opens', output.menu?.open === true, output.menu);
  const rowIcons = Object.fromEntries((output.menu?.rows ?? []).filter((row) => row.icon !== undefined).map((row) => [row.text, row.icon]));
  expect(
    'display’s menu rows draw the chips’ icons',
    rowIcons['Inline-block'] === 'square' &&
      rowIcons['Inline-flex'] === 'columnsThreeWide' &&
      rowIcons['Inline-grid'] === 'layoutGridTwo' &&
      rowIcons.Inline === 'spacer' &&
      rowIcons.None === 'eyeOff' &&
      rowIcons.Contents === 'placeholder',
    output.menu?.rows,
  );
  expect('Enter on a focused chip opens it', output.keyboard?.focused === true && output.keyboard.opened[0] === 'display', output.keyboard);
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
    console.log('keyword-chip-icons-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/keyword-chip-icons-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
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
  fs.writeFileSync(path.join(directory, 'steps.js'), STEPS);
  fs.writeFileSync(path.join(directory, 'host.html'), HOST);
  const shots = process.env['KEYWORD_CHIP_SHOTS'];
  if (shots !== undefined) {
    fs.mkdirSync(shots, { recursive: true });
  }
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory, shots));
  // A throwaway profile, so the probe never reads or writes the owner's Electron data.
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-keyword-chips-'));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  // As the gate runs every probe: no Dock tile, and every window kept off the screen.
  environment.NODE_OPTIONS = `${environment.NODE_OPTIONS ?? ''} --require ${JSON.stringify(repoPath('test/helpers/hideDockPreload.js'))}`.trim();
  const run = spawnSync(electronPath, [probe, '--use-mock-keychain', `--user-data-dir=${profile}`], {
    encoding: 'utf8',
    timeout: 120_000,
    env: environment,
    maxBuffer: 64 * 1024 * 1024,
  });
  fs.rmSync(profile, { recursive: true, force: true });
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  const failures = [];
  if (line === undefined) {
    failures.push(`the browser probe ran\n    ${(run.stderr || run.stdout || '').slice(0, 1500)}`);
  } else {
    const output = JSON.parse(line.slice('RESULT '.length));
    if (output.error === undefined) {
      failures.push(...check(output));
    } else {
      failures.push(`the probe ran to the end\n    ${output.error}`);
    }
  }
  if (failures.length > 0) {
    console.error(`keyword-chip-icons-chromium: ${failures.length} checks failed\n  ${failures.slice(0, 40).join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log('keyword-chip-icons-chromium: passed');
  }
})();

// Goal: the rich text toolbar is one row at any width. A narrow field (a list item's dialog in the props panel) keeps
// the essentials on the row and puts the rest in its More menu; a wide one (a full width CMS editor) shows more tools
// before the menu; at every width each tool is on the row or in the menu, exactly once, and nothing wraps. The menu
// opens and is walked from the keyboard, its rows act on the text's selection and show which marks are on, and the
// keyboard shortcuts still work for a tool that is only in the menu. With a mouse and keyboard there is no Undo or
// Redo anywhere in the toolbar; a touch screen gets them.
//
//   node test/renderer/ui/richToolbarChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays out the row and the ResizeObserver that measures
// it. A harness bundles the real HtmlField and styles.css into a list item dialog's surface (`.attr-editor`) holding the
// owner's example (`Good care,` `close to` `<em>home.</em>`, plus a struck word), in a hidden window. The stage is set
// to several widths; at each one the probe reads the row's buttons and boxes, opens the More menu and reads its rows.
// Keys are real input events (`sendInputEvent`). A second window emulates touch through the DevTools protocol for the
// Undo and Redo case. Every wait is for a condition, bounded. Screenshots of each width, and of the open menu, are
// written to node_modules/.stacki-test/rich-toolbar-chromium/; the first is refused once on purpose, as the
// compositor refuses one now and then, and must be retried (test/helpers/capturePage.js).
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

// The widths of the field's surface: a narrow props panel's item dialog, the 420px dialog, a medium and a wide editor.
const WIDTHS_PX = [280, 420, 640, 1000];
// Every tool a mouse and keyboard user has, by the name its button and menu row carry.
const DESKTOP_TOOLS = [
  'Bold',
  'Italic',
  'Link',
  'Bulleted list',
  'Numbered list',
  'Underline',
  'Strikethrough',
  'Quote',
  'Inline code',
  'Superscript',
  'Subscript',
  'Divider',
  'Clear formatting',
];
const ESSENTIALS = ['Bold', 'Italic', 'Link'];

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import HtmlField from ${JSON.stringify(repoPath('src/ui/HtmlField.tsx'))};

const START = '<p>Good care,</p><p>close to</p><p><em>home.</em> <s>struck</s></p>';
function Field() {
  const [value, setValue] = useState(START);
  window.currentValue = value;
  return React.createElement('div', { className: 'props-field' },
    React.createElement('span', { className: 'props-label' }, 'Value'),
    React.createElement(HtmlField, { value, label: 'Value', onChange: setValue }));
}
window.mount = () => {
  window.root?.unmount();
  document.getElementById('host').innerHTML =
    '<div id="stage" class="attr-editor list-item-editor" style="position:static;margin:16px;width:420px">' +
    '<div class="var-src-head"><span class="var-src-name">Item</span></div><div id="root"></div></div>';
  window.root = createRoot(document.getElementById('root'));
  window.root.render(React.createElement(Field));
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
const frames = (count) => new Promise((resolve) => {
  let left = count;
  const tick = () => { left -= 1; if (left <= 0) { resolve(); } else { requestAnimationFrame(tick); } };
  requestAnimationFrame(tick);
});
const visible = (element) => element.getBoundingClientRect().width > 0 && getComputedStyle(element).visibility !== 'hidden';
window.steps = {
  async width(px) {
    document.getElementById('stage').style.width = px + 'px';
    await frames(3);
    const row = document.querySelector('.html-toolbar-controls');
    const rowBox = row.getBoundingClientRect();
    const buttons = [...row.children].filter(visible);
    const tops = new Set(buttons.map((element) => Math.round(element.getBoundingClientRect().top)));
    const more = document.querySelector('.html-tool-more');
    return {
      inline: [...row.querySelectorAll('.html-tool[data-tool]')].filter(visible).map((element) => element.getAttribute('aria-label')),
      oneRow: tops.size === 1,
      rightEdge: Math.round(Math.max(...buttons.map((element) => element.getBoundingClientRect().right)) - rowBox.right),
      toolbarHeight: Math.round(document.querySelector('.html-toolbar').getBoundingClientRect().height),
      moreShown: visible(more),
      moreFocusable: more.tabIndex >= 0,
    };
  },
  async menuRows() {
    const drawn = await window.until(() => document.querySelectorAll('.menu-surface [role^="menuitem"]').length > 0);
    if (!drawn) { return undefined; }
    return [...document.querySelectorAll('.menu-surface [role^="menuitem"]')].map((row) => ({
      label: row.querySelector('.menu-label').textContent,
      role: row.getAttribute('role'),
      checked: row.getAttribute('aria-checked'),
      icon: row.querySelector('svg') !== null,
    }));
  },
  async closed() {
    return Boolean(await window.until(() => document.querySelector('.menu-surface [role^="menuitem"]') === null));
  },
  focusMore() {
    document.querySelector('.html-tool-more').focus();
    return document.activeElement === document.querySelector('.html-tool-more');
  },
  focused() {
    const element = document.activeElement;
    return { role: element?.getAttribute('role'), label: element?.querySelector?.('.menu-label')?.textContent ?? element?.getAttribute('aria-label') };
  },
  select(word) {
    const content = document.querySelector('.html-content');
    content.focus();
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(), seen = 0; node !== null && seen < 100; node = walker.nextNode(), seen += 1) {
      const at = node.data.indexOf(word);
      if (at >= 0) {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + word.length);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
        return true;
      }
    }
    return false;
  },
  async clickMenuRow(label) {
    const row = [...document.querySelectorAll('.menu-surface [role^="menuitem"]')].find((element) => element.querySelector('.menu-label').textContent === label);
    if (row === undefined) { return false; }
    row.click();
    await frames(2);
    return true;
  },
  clickMore() {
    document.querySelector('.html-tool-more').click();
    return true;
  },
  value() { return window.currentValue; },
  touch() { return matchMedia('(pointer: coarse), (hover: none)').matches; },
};
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"><style>html,body{margin:0;background:#111111}</style></head>' +
  '<body><div id="host"></div><script src="/harness.js"></script><script src="/steps.js"></script></body></html>';

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const http = require('http');
const path = require('path');
const { MOTION_SETTLED_EXPRESSION, pollUntil, waitFor, waitForSteady } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
const DIRECTORY = ${JSON.stringify(directory)};
const WIDTHS_PX = ${JSON.stringify(WIDTHS_PX)};
const MODIFIER = process.platform === 'darwin' ? 'meta' : 'control';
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
  const open = async () => {
    const win = new BrowserWindow({ show: false, width: 1060, height: 560, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    return win;
  };
  const output = { widths: [], error: undefined };
  const windows = [];
  try {
    const win = await open();
    // Replays what macOS CI saw (run 47043071168): the compositor refuses one screenshot with UnknownVizError after
    // a real capture ran, and before test/helpers/capturePage.js that one refusal stopped the whole probe.
    const capturePage = win.webContents.capturePage.bind(win.webContents);
    let refusals = 0;
    win.webContents.capturePage = (...args) =>
      capturePage(...args).then((image) => {
        if (refusals === 0) {
          refusals += 1;
          throw new Error('UnknownVizError');
        }
        return image;
      });
    windows.push(win);
    const host = (code) => win.webContents.executeJavaScript(code);
    const settle = async () => {
      await waitFor({ what: 'motion at rest', read: () => host(MOTION_SETTLED_EXPRESSION), until: (settled) => settled === true });
      await host('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    };
    const key = (keyCode, modifiers = []) => {
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      win.webContents.sendInputEvent({ type: 'char', keyCode, modifiers });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    };
    const shot = async (name, rect) => fs.writeFileSync(path.join(DIRECTORY, name), (await capturePageRetrying(win.webContents, rect)).toPNG());
    await host('window.mount()');
    await host('window.until(() => document.querySelector(".html-tool-more") !== null)');
    output.touch = await host('window.steps.touch()');
    for (const width of WIDTHS_PX) {
      const row = await host('window.steps.width(' + width + ')');
      const entry = { width, row, menu: undefined };
      if (row.moreShown) {
        await host('window.steps.clickMore()');
        entry.menu = await host('window.steps.menuRows()');
        await settle();
        await shot('menu-' + width + '.png', { x: 0, y: 0, width: Math.max(width + 260, 520), height: 560 });
        key('Escape');
        entry.closedByEscape = await host('window.steps.closed()');
      }
      await settle();
      await shot('toolbar-' + width + '.png', { x: 0, y: 0, width: width + 32, height: 300 });
      output.widths.push(entry);
    }

    // The keyboard: the More button opens its menu with Enter, arrows move between rows, Escape gives focus back.
    await host('window.steps.width(280)');
    output.focusedMore = await host('window.steps.focusMore()');
    key('Enter');
    // A key reaches the page after sendInputEvent returns, and a script can run first: read at once, focus was still on
    // the first row on a loaded runner (runs 50470417946 and 51033906803). So each read waits for focus to move, and the
    // rows' for it to stay: a menu that took focus back to its first row would still fail. A focus that never moves is
    // reported as it was last seen, by check().
    const focused = () => host('window.steps.focused()');
    const onRow = (at) => typeof at.role === 'string' && at.role.startsWith('menuitem');
    output.firstRow = (await pollUntil({ what: 'focus on a menu row', read: focused, until: onRow })).value;
    key('Down');
    output.secondRow = await waitForSteady({
      what: 'focus resting on the next row',
      read: focused,
      until: (at) => onRow(at) && at.label !== output.firstRow.label,
    }).catch(focused);
    key('Escape');
    await host('window.steps.closed()');
    output.afterEscape = (await pollUntil({ what: 'focus back on the More button', read: focused, until: (at) => at.label === 'More formatting' })).value;

    // A row acts on the text's selection: Underline from the menu underlines the selected words.
    await host('window.steps.select("close to")');
    await host('window.steps.clickMore()');
    await host('window.steps.menuRows()');
    output.clickedUnderline = await host('window.steps.clickMenuRow("Underline")');
    output.afterUnderline = await host('window.steps.value()');

    // A mark that is on where the caret is reads as checked in the menu.
    await host('window.steps.select("struck")');
    await host('window.steps.clickMore()');
    output.struckMenu = await host('window.steps.menuRows()');
    key('Escape');
    await host('window.steps.closed()');

    // A shortcut works for a tool that is only in the menu: ⌘U or Ctrl+U underlines (⌘E is the Mac menu's own).
    await host('window.steps.select("Good")');
    key('U', [MODIFIER]);
    await host('window.until(() => window.currentValue.includes("<u>Good"), 60)');
    output.afterShortcut = await host('window.steps.value()');

    // A touch screen gets Undo and Redo, on the row or in the menu.
    const touch = await open();
    windows.push(touch);
    touch.webContents.debugger.attach('1.3');
    await touch.webContents.debugger.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await touch.webContents.debugger.sendCommand('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' });
    await touch.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'pointer', value: 'coarse' }, { name: 'hover', value: 'none' }] });
    const touchHost = (code) => touch.webContents.executeJavaScript(code);
    await touchHost('window.mount()');
    await touchHost('window.until(() => document.querySelector(".html-tool-more") !== null)');
    output.touchMatched = await touchHost('window.steps.touch()');
    const touchRow = await touchHost('window.steps.width(420)');
    let touchMenu = [];
    if (touchRow.moreShown) {
      await touchHost('window.steps.clickMore()');
      touchMenu = (await touchHost('window.steps.menuRows()')) || [];
    }
    output.touchTools = [...touchRow.inline, ...touchMenu.map((row) => row.label)];
    fs.writeFileSync(path.join(DIRECTORY, 'touch-420.png'), (await capturePageRetrying(touch.webContents, { x: 0, y: 0, width: 700, height: 560 })).toPNG());
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  for (const win of windows) { win.destroy(); }
  server.close(); app.quit();
});
`;

function check(output) {
  const failures = [];
  const expect = (name, condition, detail) => {
    if (!condition) {
      failures.push(detail === undefined ? name : `${name} (${JSON.stringify(detail)})`);
    }
  };
  expect('the probe ran without error', output.error === undefined, output.error);
  expect('the desktop window has a mouse, not a finger', output.touch === false);
  expect('every width was measured', output.widths.length === WIDTHS_PX.length, output.widths.length);
  let previous = -1;
  for (const entry of output.widths) {
    const name = `${String(entry.width)}px`;
    expect(`${name}: the toolbar is one row`, entry.row.oneRow === true, entry.row);
    expect(`${name}: nothing runs past the row's end`, entry.row.rightEdge <= 0, entry.row);
    expect(`${name}: the toolbar is one button high`, entry.row.toolbarHeight <= 40, entry.row.toolbarHeight);
    for (const essential of ESSENTIALS) {
      expect(`${name}: ${essential} stays on the row`, entry.row.inline.includes(essential), entry.row.inline);
    }
    expect(`${name}: a wider field keeps at least as many tools`, entry.row.inline.length >= previous, entry.row.inline);
    previous = entry.row.inline.length;
    const menu = (entry.menu ?? []).map((row) => row.label);
    expect(`${name}: the More button shows exactly when a tool is hidden`, entry.row.moreShown === entry.row.inline.length < DESKTOP_TOOLS.length, entry.row);
    expect(`${name}: an idle More button takes no focus`, entry.row.moreShown || entry.row.moreFocusable === false, entry.row);
    const all = [...entry.row.inline, ...menu];
    expect(
      `${name}: every tool is on the row or in the menu`,
      DESKTOP_TOOLS.every((tool) => all.includes(tool)),
      all,
    );
    expect(`${name}: no tool is in both places, or twice`, new Set(all).size === all.length && all.length === DESKTOP_TOOLS.length, all);
    expect(`${name}: no Undo or Redo with a keyboard`, !all.includes('Undo') && !all.includes('Redo'), all);
    expect(
      `${name}: every menu row has its icon`,
      (entry.menu ?? []).every((row) => row.icon),
      entry.menu,
    );
    if (entry.row.moreShown) {
      expect(`${name}: Escape closes the menu`, entry.closedByEscape === true);
    }
  }
  const narrow = output.widths[0];
  const wide = output.widths.at(-1);
  expect('the narrow field hides some tools in the menu', narrow !== undefined && narrow.row.moreShown === true, narrow);
  expect(
    'the wide field shows more tools than the narrow one',
    wide !== undefined && narrow !== undefined && wide.row.inline.length > narrow.row.inline.length,
  );
  expect('the More button takes focus', output.focusedMore === true);
  expect(
    'Enter opens the menu with focus on its first row',
    typeof output.firstRow?.role === 'string' && output.firstRow.role.startsWith('menuitem'),
    output.firstRow,
  );
  expect(
    'Down moves to the next row',
    typeof output.secondRow?.role === 'string' && output.secondRow.role.startsWith('menuitem') && output.secondRow.label !== output.firstRow?.label,
    output.secondRow,
  );
  expect('Escape gives focus back to the More button', output.afterEscape?.label === 'More formatting', output.afterEscape);
  expect('the Underline row was there to choose', output.clickedUnderline === true);
  expect('Underline from the menu underlines the selected words', /<u>close to<\/u>/.test(output.afterUnderline ?? ''), output.afterUnderline);
  const struck = (output.struckMenu ?? []).find((row) => row.label === 'Strikethrough');
  expect('a mark that is on is checked in the menu, as a checkbox', struck?.checked === 'true' && struck?.role === 'menuitemcheckbox', output.struckMenu);
  const underline = (output.struckMenu ?? []).find((row) => row.label === 'Underline');
  expect('a mark that is off is unchecked', underline?.checked === 'false', output.struckMenu);
  expect('the underline shortcut works while Underline is only in the menu', /<u>Good<\/u>/.test(output.afterShortcut ?? ''), output.afterShortcut);
  expect('the touch window reads as touch', output.touchMatched === true);
  expect('a touch screen gets Undo and Redo', output.touchTools?.includes('Undo') && output.touchTools?.includes('Redo'), output.touchTools);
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
    console.log('rich-toolbar-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/rich-toolbar-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  buildSync({
    stdin: { contents: HARNESS, resolveDir: repoPath('.'), loader: 'tsx', sourcefile: 'harness.tsx' },
    bundle: true,
    outfile: path.join(directory, 'harness.js'),
    platform: 'browser',
    format: 'iife',
    logLevel: 'silent',
    jsx: 'automatic',
    loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'file', '.png': 'file' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  fs.writeFileSync(path.join(directory, 'steps.js'), STEPS);
  fs.writeFileSync(path.join(directory, 'host.html'), HOST);
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [probe, '--use-mock-keychain', `--user-data-dir=${path.join(directory, 'user-data')}`], {
    encoding: 'utf8',
    timeout: 120_000,
    env: environment,
    maxBuffer: 64 * 1024 * 1024,
  });
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  if (line === undefined) {
    console.error(`rich-toolbar-chromium: the browser probe did not run\n    ${(run.stderr || run.stdout || '').slice(0, 1500)}`);
    process.exitCode = 1;
    return;
  }
  const output = JSON.parse(line.slice('RESULT '.length));
  const failures = check(output);
  if (failures.length > 0) {
    console.error(`rich-toolbar-chromium: ${String(failures.length)} failure(s)\n  - ${failures.join('\n  - ')}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `rich-toolbar-chromium: ${output.widths.map((entry) => `${String(entry.width)}px ${String(entry.row.inline.length)} inline`).join(', ')}; menu, keys and touch ok`,
  );
})();

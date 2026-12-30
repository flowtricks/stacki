// Goal: opening Create component shows its fields with nothing over them. The dialog puts the focus in Name, and that alone must not
// open a tip; where the component will be saved is one line of the dialog instead, which follows the name and the folder while
// nothing around it moves, stays one line however long they are, and keeps the file name in view when the path is cut. The name
// field's one tooltip (another component has this name) must not open while typing either. A name that is refused says why in a
// toast and wears the error look. The same rule is held for any field with a tip (TipAnchor): a page template's new collection name is
// focused as it appears too; a press does not open its tip, the Tab key does, and typing takes it away.
// Method: jsdom has no layout and no `:focus-visible`, so the real dialog and the real TipAnchor are drawn in Electron with the
// app's stylesheets, driven by real key and mouse input, and measured. Every wait is on the state read. A screenshot of each
// state goes to node_modules/.stacki-test/create-component-path. Skipped where no Chromium is available.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { jsLiteral } = require('../../helpers/codeLiteral.js');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test/create-component-path');
const STYLES = [
  'src/features/style/tokens.css',
  'src/ui/controls.css',
  'src/ui/dropdown.css',
  'src/app/styles.css',
  'src/ui/popup.css',
  'src/ui/infoHint.css',
  'src/features/palette/createComponent.css',
];
const LONG_NAME = 'AComponentNameThatKeepsGoing' + 'AndGoing'.repeat(12);
const LONG_FOLDER = 'Global/' + 'a-long-folder-name/'.repeat(8) + 'End';

function writePage() {
  fs.mkdirSync(directory, { recursive: true });
  const entry = path.join(directory, 'entry.jsx');
  fs.writeFileSync(
    entry,
    `import React from 'react';
import { createRoot } from 'react-dom/client';
import { CreateComponentModal } from ${jsLiteral(repoPath('src/features/palette/PaletteDialogs.tsx'))};
import GlobalTooltip from ${jsLiteral(repoPath('src/ui/GlobalTooltip.tsx'))};
import TipAnchor from ${jsLiteral(repoPath('src/ui/TipAnchor.tsx'))};
const component = (folder, name) => ({ name, file: 'src/components/' + folder + '/' + name + '.astro' });
const root = createRoot(document.getElementById('root'));
const source = { kind: 'ready', name: 'H1', label: '<h1>', plan: () => ({ values: [] }), styles: async () => [] };
const components = [component('Form', 'Field'), component(${jsLiteral(LONG_FOLDER)}, 'Deep')];
window.showDialog = () => root.render(<><GlobalTooltip /><CreateComponentModal key="dialog" source={source} components={components} root="src/components" onClose={() => {}} onCreate={() => {}} /></>);
window.showField = () => root.render(
  <div key="field" style={{ padding: 100 }}>
    <button id="before">Before</button>
    <TipAnchor text="A folder is made for it."><input id="tipped" autoFocus /></TipAnchor>
  </div>,
);`,
  );
  require('esbuild').buildSync({
    entryPoints: [entry],
    outfile: path.join(directory, 'bundle.js'),
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"development"' },
    logLevel: 'silent',
  });
  fs.writeFileSync(path.join(directory, 'app.css'), STYLES.map((file) => fs.readFileSync(path.join(ROOT, file), 'utf8')).join('\n'));
  fs.writeFileSync(
    path.join(directory, 'index.html'),
    '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="app.css"><div id="root"></div><script src="bundle.js"></script>',
  );
}

// Runs in Electron's main process: this function's source is written to the probe file.
async function probe({ app, BrowserWindow }, helpers) {
  const { capturePageRetrying, jsLiteral, MOTION_SETTLED_EXPRESSION, waitFor, write, LONG_NAME: longName, LONG_FOLDER: longFolder, page } = helpers;
  app.disableHardwareAcceleration();
  await app.whenReady();
  const win = new BrowserWindow({ show: false, width: 700, height: 600, webPreferences: { backgroundThrottling: false } });
  await win.loadFile(page);
  const run = (code) => win.webContents.executeJavaScript(code);
  const settled = () => waitFor({ what: 'the page at rest', read: () => run(MOTION_SETTLED_EXPRESSION), until: (rest) => rest === true });
  const press = (keyCode) => {
    for (const type of ['keyDown', 'keyUp']) {
      win.webContents.sendInputEvent({ type, keyCode });
    }
  };
  const until = (what, code) => waitFor({ what, read: () => run(code), until: (value) => value === true });
  const read = async (name) => {
    await settled();
    const state = await run(`(() => {
      const box = (selector) => { const element = document.querySelector(selector); if (element === null) { return null; } const { left, right, top, bottom, height } = element.getBoundingClientRect(); return { left, right, top, bottom, height }; };
      const line = document.querySelector('.create-path');
      return {
        focused: document.activeElement === document.querySelector('.create-name input'),
        tips: [...document.querySelectorAll('.rail-tooltip')].map((tip) => tip.textContent),
        line: line === null ? null : line.textContent, path: box('.create-path'), name: box('.create-path-name'),
        input: box('.create-name input'), folder: box('.create-folder .dd-trigger'), modal: box('.modal'), create: box('.modal-footer .primary'),
        invalid: document.querySelector('.create-name input').getAttribute('aria-invalid'), blocked: document.querySelector('.modal-footer .primary').disabled,
      };
    })()`);
    // Two frames, so the picture is of the state just read and not of the one before.
    await run('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    write(name, (await capturePageRetrying(win.webContents)).toPNG());
    return state;
  };
  const value = "document.querySelector('.create-name input').value";
  const type = async (text) => {
    await run("document.querySelector('.create-name input').select()");
    await win.webContents.insertText(text);
    await until('the name typed', `${value} === ${jsLiteral(text)}`);
  };
  const results = {};
  win.webContents.focus();
  await run('window.showDialog()');
  await until('the dialog', "document.querySelector('.create-name input') !== null && document.activeElement === document.querySelector('.create-name input')");
  results.open = await read('open');
  await type('Hero');
  results.typing = await read('typing');
  await type('Field');
  results.sameName = await read('same-name');
  await type('404');
  results.invalid = await read('invalid');
  await type(longName);
  results.longName = await read('long-name');
  await run("document.querySelector('.create-folder .dd-trigger').click()");
  await until('the folders', "document.querySelector('.dd-option') !== null");
  await run(`[...document.querySelectorAll('.dd-option')].find((option) => option.textContent.trim() === ${jsLiteral(longFolder)}).click()`);
  await until('the folder chosen', `document.querySelector('.create-folder .dd-trigger').textContent.includes(${jsLiteral(longFolder)})`);
  results.longBoth = await read('long-both');
  await type('Hero');
  results.longFolder = await read('long-folder');

  // The path is cut here, so a pointer resting on it is told the whole of it.
  const { path: line, name: fileName } = results.longFolder;
  win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(fileName.left + 4), y: Math.round((line.top + line.bottom) / 2) });
  await until('the whole path', "document.querySelector('.rail-tooltip') !== null");
  results.wholePath = await run("document.querySelector('.rail-tooltip').textContent");
  win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 });
  await until('the tip gone', "document.querySelector('.rail-tooltip') === null");

  const tips = async () => {
    await settled();
    return run("document.querySelectorAll('.rail-tooltip').length");
  };
  await run('window.showField()');
  await until('the field', "document.activeElement === document.getElementById('tipped')");
  results.field = { appeared: await tips() };
  await run("document.getElementById('before').focus()");
  const place = await run(
    "(() => { const { left, top } = document.getElementById('tipped').getBoundingClientRect(); return { x: Math.round(left + 5), y: Math.round(top + 5) }; })()",
  );
  for (const kind of ['mouseDown', 'mouseUp']) {
    win.webContents.sendInputEvent({ type: kind, button: 'left', clickCount: 1, ...place });
  }
  await until('the pressed field', "document.activeElement === document.getElementById('tipped')");
  results.field.pressed = await tips();
  await run("document.getElementById('before').focus()");
  press('Tab');
  await until('the field reached with Tab', "document.activeElement === document.getElementById('tipped')");
  results.field.tabbed = await tips();
  await win.webContents.insertText('n');
  await until('the letter', "document.getElementById('tipped').value === 'n'");
  results.field.typed = await tips();
  return results;
}

let electronPath;
try {
  electronPath = require('electron');
} catch {
  electronPath = undefined;
}
if (typeof electronPath !== 'string') {
  console.log('create-component-path: skipped  [needs a Chromium]');
} else {
  writePage();
  const probeFile = path.join(directory, 'probe.js');
  fs.writeFileSync(
    probeFile,
    `const electron = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { capturePageRetrying } = require(${jsLiteral(repoPath('test/helpers/capturePage.js'))});
const { jsLiteral } = require(${jsLiteral(repoPath('test/helpers/codeLiteral.js'))});
const { MOTION_SETTLED_EXPRESSION, waitFor } = require(${jsLiteral(repoPath('test/helpers/waitFor.js'))});
const write = (name, bytes) => fs.writeFileSync(path.join(__dirname, name + '.png'), bytes);
(${probe.toString()})(electron, { capturePageRetrying, jsLiteral, MOTION_SETTLED_EXPRESSION, waitFor, write, LONG_NAME: ${jsLiteral(LONG_NAME)}, LONG_FOLDER: ${jsLiteral(LONG_FOLDER)}, page: path.join(__dirname, 'index.html') })
  .then((results) => console.log('RESULT ' + JSON.stringify(results)), (error) => console.log('PROBE ' + String(error.stack)))
  .finally(() => electron.app.quit());`,
  );
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const ran = spawnSync(electronPath, [probeFile], { encoding: 'utf8', timeout: 120000, env: environment });
  const line = (ran.stdout ?? '').split('\n').find((text) => text.startsWith('RESULT '));
  assert.ok(line, `the browser probe ran: ${(ran.stdout + ran.stderr).slice(0, 2000)}`);
  const { field, wholePath, ...dialog } = JSON.parse(line.slice('RESULT '.length));

  assert.equal(dialog.open.focused, true, 'the dialog still opens ready to type');
  for (const [name, state] of Object.entries(dialog)) {
    assert.deepEqual(state.tips, [], `${name}: no tip lies over the dialog`);
    for (const part of ['input', 'folder', 'path', 'modal', 'create']) {
      assert.deepEqual(state[part], dialog.open[part], `${name}: the ${part} stands where it stood when the dialog opened`);
    }
    assert.ok(state.path.top >= state.folder.bottom, `${name}: the line is under the fields`);
    assert.ok(state.path.right <= state.input.right + 1, `${name}: and ends where they end`);
    assert.ok(state.name.right <= state.path.right + 1, `${name}: the file name is inside it`);
    assert.ok(state.name.right > state.name.left, `${name}: and in view`);
  }
  assert.equal(dialog.open.line, 'Will be saved as src/components/H1.astro');
  assert.equal(dialog.typing.line, 'Will be saved as src/components/Hero.astro');
  assert.equal(dialog.longFolder.line, `Will be saved as src/components/${LONG_FOLDER}/Hero.astro`);
  const width = ({ name }) => name.right - name.left;
  assert.ok(Math.abs(width(dialog.longFolder) - width(dialog.typing)) < 0.1, 'the folders give way, the file name is whole');
  assert.equal(wholePath, `src/components/${LONG_FOLDER}/Hero.astro`);
  assert.equal(dialog.typing.blocked, false);
  assert.equal(dialog.invalid.invalid, 'true', 'a refused name wears the error look');
  assert.equal(dialog.invalid.blocked, true, 'and cannot be created');
  assert.deepEqual(field, { appeared: 0, pressed: 0, tabbed: 1, typed: 0 }, 'only the Tab key opens a field’s tip, and typing closes it');
  console.log(`create-component-path: passed  [screenshots in ${directory}]`);
}

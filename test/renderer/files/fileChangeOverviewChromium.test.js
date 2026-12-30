// Goal: in the real code editor, a long file's changes are marked over the scrollbar's lane at their share of the file,
// a click on a mark brings its change to the middle of the editor and keeps the focus and the caret, a drag or a wheel
// that starts on a mark scrolls, the bar between the marks is still the scrollbar's, and the marks follow a revert and a resized editor, and disappear when the text fits, when there is no commit to
// compare with, and while hidden; an editor whose committed text arrives while it is hidden draws them once shown.
// Method: run under the Electron binary in a hidden, offscreen window (temporary user data, mock keychain), because
// only Chromium lays out the editor and its scrollbar. A harness bundles the real CodeEditor, the marker bridge and the
// app's stylesheets. Every wait is a bounded poll (test/helpers/waitFor.js). Nothing touches a project.
// Run it with `node test/renderer/files/fileChangeOverviewChromium.test.js`.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import ${JSON.stringify(repoPath('src/ui/controls.css'))};
import ${JSON.stringify(repoPath('src/features/files/files.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import { EditorView } from '@codemirror/view';
import CodeEditor from ${JSON.stringify(repoPath('src/ui/CodeEditor.tsx'))};
import { createFileChangeBridge } from ${JSON.stringify(repoPath('src/features/files/fileChangeMarkers.ts'))};

const committed = Array.from({ length: 400 }, (unused, index) => 'const value' + index + ' = ' + index + ';');
// Line 200 modified, a line added after line 300, and the last line deleted.
const current = committed.map((line, index) => (index === 199 ? 'const changed = true;' : line));
current.splice(300, 0, 'const added = true;');
current.pop();
const bridge = createFileChangeBridge();
const host = document.getElementById('root');
const editor = () => EditorView.findFromDOM(document.querySelector('.cm-editor'));
window.mount = () => createRoot(host).render(React.createElement(CodeEditor, { language: 'typescript', value: current.join('\\n'), extensions: bridge.extension }));
window.focusCode = () => editor().focus();
window.commit = (known) => bridge.setCommitted(known ? committed.join('\\n') : undefined);
window.show = (shown) => { host.style.display = shown ? 'block' : 'none'; };
window.resize = (height) => { host.style.height = height + 'px'; };
window.write = (text) => { const view = editor(); view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }); };
window.restore = () => window.write(committed.join('\\n'));
window.shorten = () => window.write('const short = true;');
window.lengthen = () => window.write(current.join('\\n'));
window.read = () => {
  const view = editor();
  if (!view) { return { mounted: false, marks: [] }; }
  const scroller = view.scrollDOM.getBoundingClientRect();
  const track = document.querySelector('.cm-file-overview').getBoundingClientRect();
  const marks = [...document.querySelectorAll('.cm-file-overview-mark')].map((element) => {
    const box = element.getBoundingClientRect();
    return {
      kind: element.className.replace('cm-file-overview-mark cm-file-overview-', ''),
      share: (box.top - scroller.top) / view.scrollDOM.clientHeight,
      height: box.height,
      fill: getComputedStyle(element).backgroundColor,
      inLane: box.left >= scroller.left + view.scrollDOM.clientWidth && box.right <= scroller.right,
      x: Math.round(box.right + 2),
      y: Math.round(box.top + box.height / 2),
    };
  });
  return {
    mounted: true,
    marks,
    gutter: document.querySelectorAll('.cm-file-change').length,
    scrolls: view.scrollDOM.scrollHeight > view.scrollDOM.clientHeight,
    height: view.scrollDOM.clientHeight,
    scrollTop: view.scrollDOM.scrollTop,
    // The line in the middle of the editor.
    middle: view.state.doc.lineAt(view.lineBlockAtHeight(view.scrollDOM.scrollTop + view.scrollDOM.clientHeight / 2 - view.documentPadding.top).from).number,
    head: view.state.selection.main.head,
    // Not view.hasFocus: the probe's hidden window never has the focus itself.
    focused: view.contentDOM.contains(document.activeElement),
    // Away from every mark, the lane belongs to the scroller.
    through: document.elementFromPoint(scroller.right - 3, scroller.top + 60) === view.scrollDOM,
    trackFits: Math.abs(track.top - scroller.top) < 1 && Math.abs(track.height - view.scrollDOM.clientHeight) < 1,
  };
};
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="harness.css">' +
  '<style>html,body{margin:0;background:#161616}#root{width:600px;height:400px}.cm-host{height:100%}</style></head>' +
  '<body><div id="root"></div><script src="harness.js"></script></body></html>';

const PROBE = (directory, userData) => `
const { app, BrowserWindow } = require('electron');
const path = require('path');
const { waitForSteady } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
app.commandLine.appendSwitch('use-mock-keychain');
app.setPath('userData', ${JSON.stringify(userData)});
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 800, height: 600, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
  const host = (code) => win.webContents.executeJavaScript(code);
  const output = { steps: {}, error: undefined };
  const step = async (name, code, until) => {
    await host(code);
    output.steps[name] = await waitForSteady({ what: name, read: () => host('window.read()'), until });
  };
  try {
    await win.loadFile(path.join(${JSON.stringify(directory)}, 'host.html'));
    await step('uncommitted', 'window.mount()', (state) => state.mounted && state.scrolls && state.marks.length === 0);
    await step('marked', 'window.commit(true)', (state) => state.marks.length === 3);
    const [modified, added] = output.steps.marked.marks;
    const mouse = (type, at) => win.webContents.sendInputEvent({ type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
    await host('window.focusCode()');
    mouse('mouseDown', modified); mouse('mouseUp', modified);
    await step('clicked', '0', (state) => state.scrollTop > 0);
    mouse('mouseDown', added); mouse('mouseUp', added);
    await step('clickedNext', '0', (state) => state.scrollTop > output.steps.clicked.scrollTop);
    const lower = { x: added.x, y: added.y - 100 };
    mouse('mouseDown', added);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: lower.x, y: lower.y, modifiers: ['leftButtonDown'] });
    await step('dragged', '0', (state) => state.scrollTop < output.steps.clickedNext.scrollTop);
    mouse('mouseUp', lower);
    await step('released', '0', () => true);
    win.webContents.sendInputEvent({ type: 'mouseWheel', x: added.x, y: added.y, deltaX: 0, deltaY: -120, canScroll: true });
    await step('wheeled', '0', (state) => state.scrollTop !== output.steps.released.scrollTop);
    await step('restored', 'window.restore()', (state) => state.marks.length === 0 && state.gutter === 0);
    await step('short', 'window.shorten()', (state) => !state.scrolls && state.gutter > 0 && state.marks.length === 0);
    await step('long', 'window.lengthen()', (state) => state.marks.length === 3);
    await step('taken', 'window.commit(false)', (state) => state.marks.length === 0);
    await step('hidden', 'window.show(false); window.commit(true)', (state) => state.marks.length === 0);
    await step('shown', 'window.show(true)', (state) => state.marks.length === 3);
    await step('resized', 'window.resize(250)', (state) => state.height === 250 && state.trackFits && state.marks.length === 3);
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  win.destroy(); app.quit();
});
`;

// Where each change is in the 400 lines, and how far a mark may be from it: the editor's padding and rounding.
const EXPECTED = [
  { kind: 'modified', share: 199 / 400, fill: 'rgb(226, 192, 141)' },
  { kind: 'added', share: 300 / 400, fill: 'rgb(129, 184, 139)' },
  { kind: 'deleted', share: 1, fill: 'rgb(232, 115, 92)' },
];
const SHARE_TOLERANCE = 0.015;

function check(output) {
  if (output.error !== undefined) {
    return [output.error];
  }
  const failures = [];
  const expect = (name, condition, detail) => {
    if (!condition) {
      failures.push(`${name} (${JSON.stringify(detail)})`);
    }
  };
  for (const name of ['marked', 'long', 'shown', 'resized']) {
    const state = output.steps[name];
    expect(`${name}: the track covers the scroller's height`, state.trackFits, state);
    EXPECTED.forEach((expected, index) => {
      const mark = state.marks[index];
      expect(`${name}: ${expected.kind} is marked in its color`, mark.kind === expected.kind && mark.fill === expected.fill, mark);
      expect(`${name}: ${expected.kind} is at its share of the file`, Math.abs(mark.share - expected.share) <= SHARE_TOLERANCE, mark);
      expect(`${name}: ${expected.kind} can be seen`, mark.height >= 3, mark);
      expect(`${name}: ${expected.kind} is in the scrollbar's lane`, mark.inLane, mark);
    });
    expect(`${name}: the pointer reaches the scrollbar beside the marks`, state.through, state);
  }
  const { marked, clicked, clickedNext, dragged, released } = output.steps;
  expect('a click on the modified mark centres its line', Math.abs(clicked.middle - 200) <= 1, clicked);
  expect('a click on the added mark centres its line', Math.abs(clickedNext.middle - 301) <= 1, clickedNext);
  expect('a click keeps the focus and the caret', clickedNext.focused && clickedNext.head === marked.head, clickedNext);
  // 100px up a 400px track is a quarter of the 400 lines.
  expect('a drag from a mark scrolls as the bar does', Math.abs(clickedNext.middle - dragged.middle - 100) <= 3, dragged);
  expect('the end of a drag is not a click', released.scrollTop === dragged.scrollTop, released);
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
    console.log('file-change-overview-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/file-change-overview-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-overview-'));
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
  fs.writeFileSync(path.join(directory, 'host.html'), HOST);
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory, userData));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [probe, '--use-mock-keychain'], { encoding: 'utf8', timeout: 120_000, env: environment, maxBuffer: 64 * 1024 * 1024 });
  removeFolder(userData);
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  const failures =
    line === undefined ? [`the browser probe ran\n    ${(run.stderr || run.stdout || '').slice(0, 1500)}`] : check(JSON.parse(line.slice('RESULT '.length)));
  if (failures.length > 0) {
    console.error(`file-change-overview-chromium: ${failures.length} failure(s)`);
    for (const failure of failures) {
      console.error(`  - ${failure}`);
    }
    process.exit(1);
  }
  console.log('file-change-overview-chromium: all checks passed');
})();

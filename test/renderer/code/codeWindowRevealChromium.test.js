// Goal: opening a file at a place (Settings > Packages' "Used in" rows and "Parts you use", a setting's trace rows,
// Config rows: one model, CodeReveal in src/lib/codeReveal.ts) makes the place obvious in
// the real code window: the line is scrolled to the middle of the editor, the cursor sits on the token (the line and
// column given), nothing is left selected, and the whole line takes a clear fill that fades and is taken away after
// about 1.5 s (still, not fading, with reduced motion). With several places in the file the header says "1 of 3" and
// previous and next step between them, wrapping at the ends, each step centred and banded again. The window retargets:
// a go-to to another file while one is open, and a second go-to into the file already shown, both reveal their place.
// A setting written over several lines bands every one of them. A file opened with no place shows no stepper.
//
// Method: run under the Electron binary in a hidden, offscreen window (temporary user data, mock keychain), because
// only Chromium lays out the editor, scrolls it and computes the band's fill. A harness bundles the real CodeWindow
// (with CodeEditor and src/ui/codeRevealFlash.ts) and the app's stylesheet, and exposes `go(file, at)` that sets what
// the app's openProjectFile sets (editorKey, value, revealLine, revealLineLast, revealColumn, revealSpots, a new revealSerial). The
// probe reads the cursor, the selection, the band's class and fill, and where the cursor's line sits in the scroller;
// every wait is a bounded poll (test/helpers/waitFor.js). Nothing touches a project.
//
// Chromium takes prefers-reduced-motion from the operating system, and the macOS and Windows CI runners turn
// animations off, so there every band was still and "the band fades" failed. The probe pins the preference to
// no-preference with Chromium's own switch and checks the pin held before the first reveal; the reduced-motion pass
// then turns it on for the page alone.
//
// The band lives about 1.6 s, shorter than six steady polls on a loaded runner, so the page records each band the
// moment it appears (a MutationObserver: its kind, lines and first fill) and the probe checks that record; whether
// the band is gone again is read live. The first reveal is polled 400 ms apart to hold this on any machine.
//
// Run it with `node test/renderer/code/codeWindowRevealChromium.test.js`.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import { EditorView } from '@codemirror/view';
import CodeWindow from ${JSON.stringify(repoPath('src/features/code/CodeWindow.tsx'))};

const FILES = {
  'src/components/global/Motion.astro': Array.from({ length: 200 }, (unused, index) => index === 119 ? 'import Lenis from "lenis";' : '<div class="line-' + index + '">text</div>').join('\\n'),
  'src/scripts/scroll.ts': Array.from({ length: 300 }, (unused, index) => 'const value' + index + ' = ' + index + ';').join('\\n'),
};
let set;
let serial = 0;
function Shell() {
  const [state, setState] = React.useState(undefined);
  set = setState;
  if (state === undefined) { return null; }
  return React.createElement(CodeWindow, {
    title: state.file,
    language: state.file.endsWith('.ts') ? 'typescript' : 'astro',
    value: FILES[state.file],
    editorKey: 'file:' + state.file,
    onChange: () => undefined,
    onClose: () => setState(undefined),
    revealLine: state.at?.line,
    revealLineLast: state.at?.lineLast,
    revealColumn: state.at?.column,
    revealSpots: state.at?.spots,
    revealSerial: state.serial,
  });
}
// The band lives about 1.6 s by design, so it is recorded the moment it appears (its kind, the lines it is on, its
// fill before any fading), not polled for: a slow runner's polls must not decide whether a short-lived band was seen.
// Every go and step starts a new record, and only a band that appears after it counts, never one still fading from
// the place before.
const BAND = /\\bcm-reveal-(flash|still)\\b/;
let seen;
const forget = () => { seen = undefined; };
const bandsNow = () => [...document.querySelectorAll('.code-window .cm-reveal-flash, .code-window .cm-reveal-still')];
const freshBands = (mutations) => {
  const fresh = new Set();
  for (const mutation of mutations) {
    if (mutation.type === 'attributes') {
      if (BAND.test(mutation.target.className) && !BAND.test(mutation.oldValue || '')) { fresh.add(mutation.target); }
      continue;
    }
    for (const node of mutation.addedNodes) {
      if (node.nodeType !== 1) { continue; }
      for (const element of [node, ...node.querySelectorAll('.cm-reveal-flash, .cm-reveal-still')]) {
        if (BAND.test(element.className)) { fresh.add(element); }
      }
    }
  }
  return bandsNow().filter((element) => fresh.has(element));
};
// The editor only draws lines in its viewport, and revealCode scrolls its own scroller after the band is placed, so a
// range's later lines can be drawn a frame after its first: each line's band joins the record as it appears.
const recordBands = (mutations) => {
  const banded = freshBands(mutations);
  if (banded.length === 0) { return; }
  const view = EditorView.findFromDOM(document.querySelector('.code-window .cm-editor'));
  if (seen === undefined) {
    seen = { kinds: [], lines: [], fill: getComputedStyle(banded[0]).backgroundColor };
  }
  for (const element of banded) {
    const line = view.state.doc.lineAt(view.posAtDOM(element)).number;
    if (!seen.lines.includes(line)) {
      seen.lines.push(line);
      seen.kinds.push(element.className.includes('cm-reveal-flash') ? 'fade' : 'still');
    }
  }
  seen.lines.sort((a, b) => a - b);
};
let observer;
window.mount = () => {
  window.root = createRoot(document.getElementById('root'));
  window.root.render(React.createElement(Shell));
  observer = new MutationObserver(recordBands);
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeOldValue: true, attributeFilter: ['class'] });
};
window.go = (file, at) => { forget(); serial += 1; set({ file, at, serial }); return serial; };
window.reduceMotion = () => {
  const original = window.matchMedia.bind(window);
  window.matchMedia = (query) => query === '(prefers-reduced-motion: reduce)' ? { ...original(query), matches: true } : original(query);
};
window.read = () => {
  const editor = document.querySelector('.code-window .cm-editor');
  if (!editor) { return { shown: false }; }
  const view = EditorView.findFromDOM(editor);
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  const scroller = view.scrollDOM.getBoundingClientRect();
  const block = view.lineBlockAt(line.from);
  // Where the line's middle is in the scroller, 0 at its top edge and 1 at its bottom.
  const middle = (view.documentTop + block.top + block.height / 2 - scroller.top) / scroller.height;
  recordBands(observer.takeRecords());
  const lines = seen === undefined ? [] : seen.lines;
  return {
    shown: true,
    title: document.querySelector('.code-window-title')?.textContent,
    line: line.number,
    column: head - line.from + 1,
    empty: view.state.selection.main.empty,
    middle,
    focused: view.contentDOM.contains(document.activeElement),
    bands: seen === undefined ? [] : seen.kinds,
    bandOnLine: lines.length === 1 && lines[0] === line.number,
    bandFirst: lines[0] === line.number,
    bandFill: seen === undefined ? undefined : seen.fill,
    live: bandsNow().length,
    position: document.querySelector('.code-window-spots-position')?.textContent,
    stepper: !!document.querySelector('[data-code-spots]'),
  };
};
window.step = (direction) => { forget(); document.querySelector('[data-code-spots] [data-step="' + direction + '"]').click(); };
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"><style>html,body{margin:0;background:#161616}</style></head>' +
  '<body><div id="root"></div><script src="/harness.js"></script></body></html>';

const PROBE = (directory, userData) => `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { waitFor, waitForSteady } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
app.commandLine.appendSwitch('use-mock-keychain');
// The band's motion must not depend on the machine's accessibility settings (see the method above).
app.commandLine.appendSwitch('force-prefers-no-reduced-motion');
app.setPath('userData', ${JSON.stringify(userData)});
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
  const win = new BrowserWindow({ show: false, width: 1100, height: 760, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
  const host = (code) => win.webContents.executeJavaScript(code);
  const output = { steps: {}, motionReduced: undefined, error: undefined };
  const settled = (name, ready) => waitForSteady({ what: name, read: () => host('window.read()'), until: ready });
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    await host('window.mount()');
    output.motionReduced = await host("window.matchMedia('(prefers-reduced-motion: reduce)').matches");
    const motion = 'src/components/global/Motion.astro';
    const spots = [{ line: 120, column: 19 }, { line: 150, column: 3 }, { line: 180, column: 6 }];
    await host('window.go(' + JSON.stringify(motion) + ', ' + JSON.stringify({ line: 120, column: 19, spots }) + ')');
    // Polled as a loaded CI runner polls: six steady polls 400 ms apart outlast the band's 1.6 s, so a probe that only
    // saw a band it polled (macOS CI, run 47029225106) fails here on any machine.
    output.steps.opened = await waitForSteady({
      what: 'the window open at line 120',
      read: () => host('window.read()'),
      until: (state) => state.shown && state.line === 120 && state.bands.length === 1,
      pollIntervalMs: 400,
      pollCountMax: 60,
    });
    output.steps.faded = await waitFor({ what: 'the band taken away', read: () => host('window.read()'), until: (state) => state.live === 0 });
    await host('window.step("next")');
    output.steps.next = await settled('stepped to line 150', (state) => state.line === 150 && state.bands.length === 1);
    await host('window.step("previous")');
    await settled('stepped back to line 120', (state) => state.line === 120);
    await host('window.step("previous")');
    output.steps.wrapped = await settled('wrapped to line 180', (state) => state.line === 180 && state.bands.length === 1);
    await host('window.go("src/scripts/scroll.ts", ' + JSON.stringify({ line: 250, column: 5 }) + ')');
    output.steps.retargeted = await settled('another file at line 250', (state) => state.title === 'src/scripts/scroll.ts' && state.line === 250 && state.bands.length === 1);
    await host('window.go("src/scripts/scroll.ts", ' + JSON.stringify({ line: 40, column: 7 }) + ')');
    output.steps.again = await settled('the same file at line 40', (state) => state.line === 40 && state.column === 7 && state.bands.length === 1);
    await host('window.go("src/scripts/scroll.ts", ' + JSON.stringify({ line: 60, lineLast: 62 }) + ')');
    output.steps.range = await settled('a setting over lines 60 to 62', (state) => state.line === 60 && state.bands.length === 3);
    await host('window.go("src/scripts/scroll.ts", undefined)');
    output.steps.noPlace = await settled('a file with no place', (state) => state.shown && state.stepper === false);
    await host('window.reduceMotion()');
    await host('window.go(' + JSON.stringify(motion) + ', ' + JSON.stringify({ line: 150, column: 3 }) + ')');
    output.steps.still = await settled('a still band with reduced motion', (state) => state.title === ${JSON.stringify('src/components/global/Motion.astro')} && state.line === 150 && state.bands.length === 1);
    output.steps.stillGone = await waitFor({ what: 'the still band taken away', read: () => host('window.read()'), until: (state) => state.live === 0 });
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  win.destroy(); server.close(); app.quit();
});
`;

// The line's middle sits within this share of the editor's middle: centred, not at an edge.
const CENTRE_TOLERANCE = 0.12;
const TRANSPARENT = new Set(['rgba(0, 0, 0, 0)', 'transparent']);

function check(output) {
  const failures = [];
  const expect = (name, condition, detail) => {
    if (!condition) {
      failures.push(detail === undefined ? name : `${name} (${JSON.stringify(detail)})`);
    }
  };
  if (output.error !== undefined) {
    return [output.error];
  }
  const centred = (name, state) => {
    expect(`${name}: the line is in the middle of the editor`, Math.abs(state.middle - 0.5) <= CENTRE_TOLERANCE, state.middle);
    expect(`${name}: nothing is left selected`, state.empty === true);
    expect(`${name}: the band is on the cursor's line, alone`, state.bandOnLine === true, state.bands);
    expect(`${name}: the cursor is in the editor (it has the focus)`, state.focused === true);
  };
  expect('the page starts with motion allowed, whatever the machine prefers', output.motionReduced === false, output.motionReduced);
  const { opened, faded, next, wrapped, retargeted, again, range, noPlace, still, stillGone } = output.steps;
  centred('opened', opened);
  expect('opened: the cursor is on the token', opened.line === 120 && opened.column === 19, opened);
  expect('opened: the band fades', opened.bands[0] === 'fade', opened.bands);
  expect('opened: the band is a clear fill', !TRANSPARENT.has(opened.bandFill), opened.bandFill);
  expect('opened: "1 of 3" with previous and next', opened.stepper === true && opened.position === '1 of 3', opened.position);
  expect('the band is taken away after it fades', faded.live === 0);
  centred('next', next);
  expect('next: the second place, its column', next.line === 150 && next.column === 3 && next.position === '2 of 3', next);
  centred('wrapped', wrapped);
  expect('previous from the first wraps to the last', wrapped.line === 180 && wrapped.column === 6 && wrapped.position === '3 of 3', wrapped);
  centred('retargeted', retargeted);
  expect('retargeted: another file, its own place, no stepper for one place', retargeted.column === 5 && retargeted.stepper === false, retargeted);
  centred('again', again);
  expect('range: every line from the first to the last is banded', range.bands.length === 3 && range.bandFirst === true, range.bands);
  expect('range: the cursor starts the first line, nothing selected', range.column === 1 && range.empty === true, range);
  expect('range: the first line is in the middle of the editor', Math.abs(range.middle - 0.5) <= CENTRE_TOLERANCE, range.middle);
  expect('a file with no place shows no stepper', noPlace.stepper === false);
  centred('reduced motion', still);
  expect('reduced motion: the band is still, not fading', still.bands[0] === 'still', still.bands);
  expect('reduced motion: the still band is a clear fill', !TRANSPARENT.has(still.bandFill), still.bandFill);
  expect('reduced motion: the band is taken away too', stillGone.live === 0);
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
    console.log('code-window-reveal-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/code-window-reveal-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-reveal-'));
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
    console.error(`code-window-reveal-chromium: ${failures.length} failure(s)`);
    for (const failure of failures) {
      console.error(`  - ${failure}`);
    }
    process.exit(1);
  }
  console.log('code-window-reveal-chromium: all checks passed');
})();

// Goal: in real Chromium layout the Code panel stays on the line a person is working on. With an element taller than the
// panel selected, clicking a line deep inside it and typing there keeps the scroll position, while the page is read again
// after each key and the selected element's range changes with it. Picking another element outside the code still brings
// that element into view, and so does picking the first one again.
//
// Method: run under the Electron binary in a hidden window, because only Chromium lays out the editor and its scroll.
// The real CodePanel sits beside two buttons that stand in for the Navigator, in an owner that does what the shell does:
// it takes the typed source at once and, a moment later, a new model with new ranges and the element at the caret
// selected (parseTypedCode, src/app/state/appHistory.ts). Clicks and keys are real input events, and each state is read
// once it holds still (test/helpers/waitFor.js).
//
// Run it with `node test/renderer/code/codePanelTypingScrollChromium.test.js`.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import { EditorView } from '@codemirror/view';
import CodePanel from ${JSON.stringify(repoPath('src/features/code/CodePanel.tsx'))};
import { sourceNodeAtOffset } from ${JSON.stringify(repoPath('src/features/code/codePanelModel.ts'))};

const lines = (name) => Array.from({ length: 150 }, (unused, index) => '  ' + name + ' line ' + index).join('\\n');
const SOURCE = '<section>\\n' + lines('first') + '\\n</section>\\n<footer>\\n' + lines('second') + '\\n</footer>\\n';
const PARSE_DELAY_MS = 20;
const element = (source, name) => ({
  id: name, kind: 'element', name, children: [],
  start: source.indexOf('<' + name + '>'), end: source.indexOf('</' + name + '>') + name.length + 3,
});
const parse = (source) => ({ nodes: [element(source, 'section'), element(source, 'footer')], bodyStart: 0 });

let parses = 0;
function Shell() {
  const [source, setSource] = React.useState(SOURCE);
  const [model, setModel] = React.useState(() => parse(SOURCE));
  const [selectedId, setSelectedId] = React.useState(undefined);
  window.selectedId = selectedId;
  return React.createElement('div', { style: { display: 'flex', height: '100vh' } },
    React.createElement('div', { style: { width: 120 } },
      ['section', 'footer'].map((id) => React.createElement('button', { key: id, id: 'pick-' + id, onClick: () => setSelectedId(id) }, id))),
    React.createElement('div', { style: { width: 500, height: '100vh', display: 'flex', flexDirection: 'column' } },
      React.createElement(CodePanel, {
        source, model, selectedId, relativePath: 'src/pages/index.astro', onSelect: setSelectedId, onOpenComponent: () => {},
        onChange: (next, position) => {
          setSource(next);
          setTimeout(() => {
            const parsed = parse(next);
            setSelectedId(sourceNodeAtOffset(parsed.nodes, position)?.id);
            setModel(parsed);
            parses += 1;
          }, PARSE_DELAY_MS);
        },
      })));
}
createRoot(document.getElementById('root')).render(React.createElement(Shell));
const viewOf = () => EditorView.findFromDOM(document.querySelector('.cm-editor'));
window.read = () => {
  const view = viewOf();
  if (!view) { return undefined; }
  const box = view.scrollDOM.getBoundingClientRect();
  const visible = (offset) => {
    const at = view.coordsAtPos(offset);
    return at !== null && at.top >= box.top - 1 && at.bottom <= box.bottom + 1;
  };
  const text = view.state.doc.toString();
  return {
    scrollTop: Math.round(view.scrollDOM.scrollTop), text, parses, selected: window.selectedId, caretVisible: visible(view.state.selection.main.head),
    sectionVisible: visible(text.indexOf('<section>')), footerVisible: visible(text.indexOf('<footer>')),
  };
};
window.scrollCode = (top) => { viewOf().scrollDOM.scrollTop = top; };
window.center = (selector) => {
  const box = document.querySelector(selector).getBoundingClientRect();
  return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
};
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="harness.css"><style>html,body{margin:0}</style></head>' +
  '<body><div id="root"></div><script src="harness.js"></script></body></html>';

const TYPED = 'hello';
const SCROLL_DEEP_PX = 1500;

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { waitForSteady } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 800, height: 600, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
  const host = (code) => win.webContents.executeJavaScript(code);
  const output = { steps: {} };
  const record = async (name, until) => {
    output.steps[name] = await waitForSteady({ what: name, read: () => host('window.read()'), until });
    return output.steps[name];
  };
  const press = async (selector) => {
    const point = await host('window.center(' + JSON.stringify(selector) + ')');
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) {
      win.webContents.sendInputEvent({ type, x: point.x, y: point.y, button: 'left', clickCount: 1 });
    }
  };
  try {
    await win.loadFile(${JSON.stringify(path.join(directory, 'host.html'))});
    win.webContents.focus();
    await record('drawn', (state) => state !== undefined);
    // Nothing is selected yet, so this click is also the first selection the panel is given.
    await host('window.scrollCode(${SCROLL_DEEP_PX})');
    await record('scrolled', (state) => state.scrollTop === ${SCROLL_DEEP_PX});
    // The first press moves the caret, and CodeMirror redraws the line under it, so Chromium may send no click for it: the
    // element pressed is gone by the release. The second press is on a line that stays, and always is a click.
    await press('.code-panel-editor');
    await record('pressed', (state) => state.caretVisible);
    await press('.code-panel-editor');
    await record('clicked', (state) => state.selected === 'section');
    let parses = output.steps.clicked.parses;
    for (const key of ${JSON.stringify([...TYPED])}) {
      win.webContents.sendInputEvent({ type: 'char', keyCode: key });
      parses += 1;
      await record('typed', (state) => state.parses === parses);
    }
    await press('#pick-footer');
    await record('footer picked', (state) => state.selected === 'footer');
    await press('#pick-section');
    await record('section picked', (state) => state.selected === 'section');
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  win.destroy(); app.quit();
});
`;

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
  const { clicked, typed, 'footer picked': footer, 'section picked': section } = output.steps;
  expect('a click in the code keeps the scroll position', clicked.scrollTop === SCROLL_DEEP_PX, clicked.scrollTop);
  expect('the typed text reached the page', typed.text.includes(TYPED), typed.parses);
  expect('typing keeps the scroll position', typed.scrollTop === SCROLL_DEEP_PX, typed.scrollTop);
  expect('the line being typed on is in view', typed.caretVisible, typed.scrollTop);
  expect('an element picked outside the code comes into view', footer.footerVisible, footer.scrollTop);
  expect('and so does the one picked after it', section.sectionVisible, section.scrollTop);
  return failures;
}

(() => {
  let electronPath;
  try {
    electronPath = require('electron');
  } catch {
    electronPath = undefined;
  }
  if (typeof electronPath !== 'string') {
    console.log('code-panel-typing-scroll-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/code-panel-typing-scroll');
  fs.mkdirSync(directory, { recursive: true });
  buildSync({
    stdin: { contents: HARNESS, resolveDir: repoPath('.'), loader: 'tsx' },
    outfile: path.join(directory, 'harness.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    loader: { '.svg': 'dataurl', '.png': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl' },
    logLevel: 'silent',
  });
  fs.writeFileSync(path.join(directory, 'host.html'), HOST);
  const probePath = path.join(directory, 'probe.js');
  fs.writeFileSync(probePath, PROBE(directory));
  // Electron run as plain Node has no BrowserWindow; the gate's shell may set it.
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [probePath], { encoding: 'utf8', timeout: 90_000, env: environment });
  const line = (run.stdout ?? '').split('\n').find((text) => text.startsWith('RESULT '));
  const failures = line === undefined ? [`the probe reported nothing: ${(run.stderr ?? '').slice(0, 800)}`] : check(JSON.parse(line.slice('RESULT '.length)));
  if (failures.length > 0) {
    console.error(`code-panel-typing-scroll-chromium: ${failures.length} failure(s)\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
    return;
  }
  console.log('code-panel-typing-scroll-chromium: passed');
})();

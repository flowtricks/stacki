// Goal: in real Chromium layout the Code panel scrolls to what a person asks to see, and only then. It stays on the line
// they are on while they click, type, replace and undo there, although the page is read again after each edit and the
// element at the caret is selected with a new range. It goes to an element picked outside the code (also while the caret
// stays in the code), and to code a refusal points at each time that is asked. An edit made elsewhere leaves it alone.
//
// Method: run under the Electron binary in a hidden window, because only Chromium lays out the editor and its scroll.
// The real CodePanel sits beside buttons that stand in for the rest of the app, in an owner that does what the shell does:
// it takes the typed source at once and, a moment later, a new model with new ranges and the element at the caret
// selected (parseTypedCode, src/app/state/appHistory.ts). As in the app, an element whose own code changed gets a new id
// and the selection follows it. The buttons do not take the focus, as a shortcut or a menu command does not. Clicks and
// keys are real input events, each scenario starts from a new panel, and each state is read once it holds still
// (test/helpers/waitFor.js).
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
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { EditorView } from '@codemirror/view';
import { SearchQuery, openSearchPanel, replaceNext, setSearchQuery } from '@codemirror/search';
import CodePanel from ${JSON.stringify(repoPath('src/features/code/CodePanel.tsx'))};
import { sourceNodeAtOffset } from ${JSON.stringify(repoPath('src/features/code/codePanelModel.ts'))};

// Two elements taller than the panel with a short one between them. Every file starts with the same tag at offset 0.
const lines = (name) => Array.from({ length: 150 }, (unused, index) => '  ' + name + ' line ' + index).join('\\n');
const fileOf = (name) => '<section>\\n' + lines(name) + '\\n</section>\\n<aside>short</aside>\\n<footer>\\n' + lines('second') + '\\n</footer>\\n';
const PARSE_DELAY_MS = 20;
const REVEALED = 'second line 75';

// An element's id is its name and its length, so it changes with the element's own code, and a tag left open is no page.
const parse = (source) => {
  const nodes = [];
  for (const name of ['section', 'aside', 'footer']) {
    const start = source.indexOf('<' + name + '>');
    const close = source.indexOf('</' + name + '>');
    if (start < 0 || close < 0) { return undefined; }
    const end = close + name.length + 3;
    nodes.push({ id: name + ':' + (end - start), kind: 'element', name, children: [], start, end });
  }
  return { nodes, bodyStart: 0 };
};
const idOf = (model, name) => model?.nodes.find((node) => node.name === name)?.id;

let parses = 0;
function Shell() {
  const [page, setPage] = React.useState({ path: 'src/pages/index.astro', source: fileOf('first'), model: parse(fileOf('first')), selectedId: undefined });
  const [reveal, setReveal] = React.useState(undefined);
  window.selected = page.selectedId?.split(':')[0];
  const pick = (name) => setPage((now) => ({ ...now, selectedId: name && idOf(now.model, name) }));
  const actions = {
    'pick-section': () => pick('section'), 'pick-aside': () => pick('aside'), 'pick-footer': () => pick('footer'), deselect: () => pick(undefined),
    // 'Show in code' on a refusal: the element and the exact code, a new ask each time.
    reveal: () => {
      pick('footer');
      const from = page.source.indexOf(REVEALED);
      setReveal({ from, to: from + REVEALED.length });
    },
    // Another panel writes a line at the top of the selected element: its code changes, and so does its id.
    'edit-elsewhere': () => {
      const source = page.source.replace('<section>\\n', '<section>\\n  added\\n').replace('<footer>\\n', '<footer>\\n  added\\n');
      const model = parse(source);
      setPage({ ...page, source, model, selectedId: idOf(model, window.selected) });
    },
    'open-other': () => {
      const source = fileOf('other');
      const model = parse(source);
      setPage({ path: 'src/pages/other.astro', source, model, selectedId: idOf(model, 'section') });
    },
  };
  return React.createElement('div', { style: { display: 'flex', height: '100vh' } },
    React.createElement('div', { style: { width: 120 } },
      Object.entries(actions).map(([id, onClick]) => React.createElement('button', { key: id, id, onMouseDown: (event) => event.preventDefault(), onClick }, id))),
    React.createElement('div', { style: { width: 500, height: '100vh', display: 'flex', flexDirection: 'column' } },
      React.createElement(CodePanel, {
        source: page.source, model: page.model, selectedId: page.selectedId, relativePath: page.path, revealRange: reveal,
        onSelect: (selectedId) => setPage((now) => ({ ...now, selectedId })), onOpenComponent: () => {},
        onChange: (source, position) => {
          setPage((now) => ({ ...now, source }));
          setTimeout(() => {
            const model = parse(source);
            const selectedId = model && sourceNodeAtOffset(model.nodes, position)?.id;
            // As in the app, a parse of text typed over since selects but is not installed.
            setPage((now) => ({ ...now, selectedId, model: now.source === source ? model : now.model }));
            parses += 1;
          }, PARSE_DELAY_MS);
        },
      })));
}
const root = createRoot(document.getElementById('root'));
let mounts = 0;
window.mount = () => { mounts += 1; parses = 0; flushSync(() => root.render(React.createElement(Shell, { key: mounts }))); };
const viewOf = () => EditorView.findFromDOM(document.querySelector('.cm-editor'));
window.read = () => {
  const view = viewOf();
  const box = view.scrollDOM.getBoundingClientRect();
  const visible = (offset) => {
    const at = offset < 0 ? null : view.coordsAtPos(offset);
    return at !== null && at.top >= box.top - 1 && at.bottom <= box.bottom + 1;
  };
  const middle = (offset) => {
    const at = view.coordsAtPos(offset);
    return at !== null && Math.abs(at.top - (box.top + box.height / 2)) < 60;
  };
  const text = view.state.doc.toString();
  return {
    // What was written: every line but the numbered ones. The whole file would drown a failure's message.
    written: text.split('\\n').filter((line) => !/^\\s*\\w+ line \\d+$/.test(line)), file: /\\w+(?= line 0)/.exec(text)?.[0],
    scrollTop: Math.round(view.scrollDOM.scrollTop), parses, selected: window.selected, focused: document.activeElement === view.contentDOM, caret: view.state.selection.main.head, caretVisible: visible(view.state.selection.main.head),
    sectionVisible: visible(text.indexOf('<section>')), asideMiddle: middle(text.indexOf('<aside>')),
    footerVisible: visible(text.indexOf('<footer>')), revealVisible: visible(text.indexOf(REVEALED)),
  };
};
window.scrollCode = (top) => { viewOf().scrollDOM.scrollTop = top; };
window.moveCaret = (text) => { viewOf().dispatch({ selection: { anchor: viewOf().state.doc.toString().indexOf(text) }, scrollIntoView: true }); };
window.replace = (search, replacement) => {
  const view = viewOf();
  openSearchPanel(view);
  view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search, replace: replacement })) });
  replaceNext(view);
  replaceNext(view);
};
window.center = (selector) => {
  const box = document.querySelector(selector).getBoundingClientRect();
  return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
};
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="harness.css"><style>html,body{margin:0}</style></head>' +
  '<body><div id="root"></div><script src="harness.js"></script></body></html>';

const SCROLL_DEEP_PX = 1500;

// Runs in the Electron process. Each scenario returns the checks it made, as [what must hold, whether it did, the state].
async function probe({ hostPath, deepPx, waitForSteady }) {
  const { app, BrowserWindow } = require('electron');
  app.on('window-all-closed', () => {});
  await app.whenReady();
  const win = new BrowserWindow({
    show: false,
    width: 800,
    height: 600,
    useContentSize: true,
    webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true },
  });
  const host = (code) => win.webContents.executeJavaScript(code);
  const settled = (what, until = () => true) => waitForSteady({ what, read: () => host('window.read()'), until });
  const press = async (selector) => {
    const point = await host(`window.center(${JSON.stringify(selector)})`);
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) {
      win.webContents.sendInputEvent({ type, x: point.x, y: point.y, button: 'left', clickCount: 1 });
    }
  };
  const scrollDeep = async () => {
    await host(`window.scrollCode(${deepPx})`);
    return settled('scrolled', (state) => state.scrollTop === deepPx);
  };
  // The first press moves the caret, and CodeMirror redraws the line under it, so Chromium may send no click for it: the
  // element pressed is gone by the release. The second press is on a line that stays, and always is a click.
  const clickInCode = async () => {
    await press('.code-panel-editor');
    await settled('pressed', (state) => state.caretVisible);
    await press('.code-panel-editor');
    return settled('clicked', (state) => state.selected !== undefined);
  };
  // One key at a time, each read into the page before the next.
  const type = async (text) => {
    let state = await settled('ready to type');
    for (const key of text) {
      const parses = state.parses + 1;
      win.webContents.sendInputEvent({ type: 'char', keyCode: key });
      state = await settled(`typed ${key}`, (now) => now.parses === parses);
    }
    return state;
  };
  const startDeepInSection = async () => {
    await scrollDeep();
    return clickInCode();
  };

  const scenarios = {
    'clicking and typing': async () => {
      const clicked = await startDeepInSection();
      const typed = await type('hello');
      return [
        ['a click in the code keeps the scroll position', clicked.scrollTop === deepPx, clicked],
        ['the typed text reached the page', typed.written.some((line) => line.includes('hello')), typed],
        ['typing keeps the scroll position', typed.scrollTop === deepPx, typed],
        ['the line being typed on is in view', typed.caretVisible, typed],
      ];
    },
    'typing in an element not selected yet, faster than the page is read': async () => {
      await press('#pick-section');
      await settled('section picked', (state) => state.selected === 'section');
      await clickInCode();
      await host(`window.moveCaret('second line 75')`);
      const before = await settled('caret moved', (state) => state.caretVisible);
      for (const key of 'quick') {
        win.webContents.sendInputEvent({ type: 'char', keyCode: key });
      }
      const typed = await settled('typed', (state) => state.parses === before.parses + 5);
      return [
        ['the element at the caret is selected', typed.selected === 'footer', typed],
        ['the scroll position is kept', typed.scrollTop === before.scrollTop, typed],
      ];
    },
    'a tag broken and mended while typing': async () => {
      await startDeepInSection();
      await host(`window.moveCaret('section>\\n<aside>')`);
      const before = await settled('caret moved', (state) => state.caretVisible);
      const { parses } = before;
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Delete' });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Delete' });
      const broken = await settled('broken', (state) => state.parses === parses + 1);
      win.webContents.sendInputEvent({ type: 'char', keyCode: 's' });
      const mended = await settled('mended', (state) => state.parses === parses + 2);
      return [
        ['nothing is selected while the page cannot be read', broken.selected === undefined, broken],
        ['the caret selects again once it can', mended.selected !== undefined, mended],
        ['the scroll position is kept', mended.scrollTop === before.scrollTop, mended],
      ];
    },
    'undoing a key after scrolling away': async () => {
      await startDeepInSection();
      const typed = await type('Z');
      await host('window.scrollCode(0)');
      await settled('scrolled away', (state) => state.scrollTop === 0);
      win.webContents.undo();
      const undone = await settled('undone', (state) => state.parses === typed.parses + 1);
      return [
        ['the key is undone', !undone.written.some((line) => line.includes('Z')), undone],
        ['its line is in view', undone.caretVisible, undone],
      ];
    },
    'replacing with the find panel': async () => {
      await startDeepInSection();
      await host(`window.replace('second line 75', 'replaced')`);
      const replaced = await settled('replaced', (state) => state.parses === 1);
      return [
        ['the match is replaced', replaced.written.some((line) => line.includes('replaced')), replaced],
        ['its line is in view', replaced.caretVisible, replaced],
      ];
    },
    'picking elements while the caret stays in the code': async () => {
      await startDeepInSection();
      await press('#pick-footer');
      const footer = await settled('footer picked', (state) => state.selected === 'footer');
      await press('#pick-section');
      const section = await settled('section picked', (state) => state.selected === 'section');
      return [
        ['the caret is still in the code', section.focused, section],
        ['the element picked comes into view', footer.footerVisible, footer],
        ['and so does the one picked after it, where the caret is', section.sectionVisible, section],
      ];
    },
    'picking the same element again after clearing the selection': async () => {
      await startDeepInSection();
      await press('#deselect');
      await settled('cleared', (state) => state.selected === undefined);
      await press('#pick-section');
      const section = await settled('section picked', (state) => state.selected === 'section');
      return [['it comes into view', section.sectionVisible, section]];
    },
    'the first element picked, after a click in the code': async () => {
      await clickInCode();
      await press('#pick-aside');
      const aside = await settled('aside picked', (state) => state.selected === 'aside');
      return [['it is in the middle of the view', aside.asideMiddle, aside]];
    },
    'opening another file, whose element starts at the same offset': async () => {
      await press('#pick-section');
      await settled('section picked', (state) => state.selected === 'section');
      await scrollDeep();
      await press('#open-other');
      const other = await settled('other file open', (state) => state.file === 'other');
      return [['its selected element is in view', other.sectionVisible, other]];
    },
    "asking for a refusal's code twice": async () => {
      await startDeepInSection();
      await press('#reveal');
      const first = await settled('revealed', (state) => state.selected === 'footer');
      await scrollDeep();
      await press('#reveal');
      const second = await settled('revealed again', (state) => state.scrollTop !== deepPx || state.revealVisible);
      return [
        ['the code is in view', first.revealVisible, first],
        ['and again after scrolling away', second.revealVisible, second],
      ];
    },
    'an edit made elsewhere': async () => {
      await press('#pick-footer');
      await settled('footer picked', (state) => state.selected === 'footer');
      const before = await scrollDeep();
      await press('#edit-elsewhere');
      const edited = await settled('edited', (state) => state.written.some((line) => line.includes('added')));
      return [['the lines being read stay in view', edited.scrollTop === before.scrollTop, edited]];
    },
  };

  const failures = [];
  await win.loadFile(hostPath);
  win.webContents.focus();
  for (const [name, run] of Object.entries(scenarios)) {
    try {
      await host('window.mount()');
      await settled('drawn');
      for (const [what, holds, state] of await run()) {
        if (!holds) {
          failures.push(`${name}: ${what} ${JSON.stringify(state)}`);
        }
      }
    } catch (error) {
      failures.push(`${name}: ${String(error)}`);
    }
  }
  console.log('RESULT ' + JSON.stringify({ failures, scenarioCount: Object.keys(scenarios).length }));
  win.destroy();
  app.quit();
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
  const hostPath = path.join(directory, 'host.html');
  fs.writeFileSync(hostPath, HOST);
  const probePath = path.join(directory, 'probe.js');
  const options = `hostPath: ${JSON.stringify(hostPath)}, deepPx: ${SCROLL_DEEP_PX}`;
  fs.writeFileSync(
    probePath,
    `const { waitForSteady } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});\n(${probe.toString()})({ ${options}, waitForSteady });\n`,
  );
  // Electron run as plain Node has no BrowserWindow; the gate's shell may set it.
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [probePath], { encoding: 'utf8', timeout: 180_000, env: environment });
  const line = (run.stdout ?? '').split('\n').find((text) => text.startsWith('RESULT '));
  const result =
    line === undefined
      ? { failures: [`the probe reported nothing: ${(run.stderr ?? '').slice(0, 800)}`], scenarioCount: 0 }
      : JSON.parse(line.slice('RESULT '.length));
  if (result.failures.length > 0) {
    console.error(`code-panel-typing-scroll-chromium: ${result.failures.length} failure(s)\n  ${result.failures.join('\n  ')}`);
    process.exitCode = 1;
    return;
  }
  console.log(`code-panel-typing-scroll-chromium: passed (${result.scenarioCount} scenarios)`);
})();

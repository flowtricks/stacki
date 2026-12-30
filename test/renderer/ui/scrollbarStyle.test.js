// Goal: no part of Stacki's own UI draws the operating system's scrollbar. The app styles every bar once, with
// `::-webkit-scrollbar` (src/app/styles.css). Chromium 121 and later ignores all of that on any element that also sets
// `scrollbar-width` (other than `none`) or `scrollbar-color`, and draws its own bar there: on a Mac set to always show
// scrollbars, a chunky light one. The Style panel's selector line did that. Its line is also one row high with a bar
// that comes and goes, so the bar must never move the text or the selector well under it, and never cover either.
//
// Method: two halves. The sheets: every stylesheet and inline style of Desktop, Studio and the demo is scanned for
// the two properties; the only place they may appear is inside `@supports not selector(::-webkit-scrollbar)`, which
// only a browser without the WebKit pseudo-elements (Firefox) reads. Pages that cannot load the app's stylesheet (the
// recovery page, the apps' UI kit) are checked to carry the rules themselves. The layout: the real ElementTokenPicker
// with the app's stylesheets, a short and a long selector over a stand-in selector well, plus other boxes that
// overflow, drawn in a hidden Electron window forced to classic scrollbars, because jsdom lays nothing out.
// STACKI_SCROLLBAR_SHOTS=<directory> also saves a picture of that window there. Without Electron the layout half is
// skipped, as cssCodeScroll.test.js does.

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { classicScrollbarArguments } = require('../../helpers/classicScrollbars.js');
const { runElectronProbe } = require('../../helpers/electronProbe.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

// The app-wide `::-webkit-scrollbar` size (--scrollbar-size, src/app/styles.css), and the clear edge around its thumb.
const BAR_PX = 8;
const THUMB_EDGE_PX = 2;
// Rounding of fractional line boxes.
const SLACK_PX = 0.5;
// A runaway guard on the walk of src/, studio/src/ and studio/demo/ (about 2,500 entries on 2026-12-01), not a budget.
const FILES_MAX = 50_000;
const FALLBACK = /@supports not selector\(::-webkit-scrollbar\)\s*\{/g;

const failures = [];
const check = (what, condition, detail) => {
  if (!condition) {
    failures.push(`  ${what}${detail === undefined ? '' : `\n    ${detail}`}`);
  }
};

// ── The sheets ──────────────────────────────────────────────────────────────
const SKIPPED = new Set(['node_modules', 'vendor', 'generated', 'dist']);

function sourceFiles(directory) {
  const found = fs
    .readdirSync(directory, { recursive: true })
    .filter((name) => /\.(css|ts|tsx|html)$/.test(name) && !name.split(path.sep).some((part) => SKIPPED.has(part)))
    .map((name) => path.join(directory, name));
  assert.ok(found.length <= FILES_MAX, 'scrollbarStyle: the source tree stays within its bound');
  return found;
}

/** The text without comments and without the Firefox-only `@supports` blocks. */
function withoutFallback(text) {
  let rest = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (let match = new RegExp(FALLBACK.source).exec(rest); match !== null; match = new RegExp(FALLBACK.source).exec(rest)) {
    let depth = 1;
    let index = match.index + match[0].length;
    for (; index < rest.length && depth > 0; index += 1) {
      depth += rest[index] === '{' ? 1 : rest[index] === '}' ? -1 : 0;
    }
    assert.equal(depth, 0, 'scrollbarStyle: the @supports block closes');
    rest = rest.slice(0, match.index) + rest.slice(index);
  }
  return rest;
}

/** Each declaration that would hand a bar back to the browser. `none` hides it, which is allowed. */
function nativeBarDeclarations(text) {
  const declarations = /(?<![\w-])(scrollbar-width|scrollbar-color|scrollbarWidth|scrollbarColor)['"]?\s*:\s*([^;}\n,]+)/g;
  return [...withoutFallback(text).matchAll(declarations)]
    .filter(([, property, value]) => !(/width/i.test(property) && /^['"]?none\b/.test(value.trim())))
    .map(([whole]) => whole.trim());
}

assert.deepEqual(nativeBarDeclarations('.a { scrollbar-width: thin; }'), ['scrollbar-width: thin']);
assert.deepEqual(nativeBarDeclarations('.a { scrollbar-color: red blue; }'), ['scrollbar-color: red blue']);
assert.deepEqual(nativeBarDeclarations("const style = { scrollbarWidth: 'thin' };"), ["scrollbarWidth: 'thin'"]);
assert.deepEqual(nativeBarDeclarations('.a { scrollbar-width: none; }'), []);
assert.deepEqual(nativeBarDeclarations('@supports not selector(::-webkit-scrollbar) { * { scrollbar-width: thin; } }'), []);

// Page frames are the person's page, not Stacki's UI (pageFrameSurfaces.test.js holds what each one does).
const scanned = ['src', 'studio/src', 'studio/demo'].flatMap((directory) => sourceFiles(repoPath(directory)));
scanned.push(repoPath('index.html'), repoPath('electron/app/recoveryPage.ts'));
assert.ok(scanned.length > 100, 'scrollbarStyle: the scan found the sources');
for (const file of scanned) {
  const found = nativeBarDeclarations(fs.readFileSync(file, 'utf8'));
  check(`${path.relative(ROOT, file)}: leaves every bar to ::-webkit-scrollbar`, found.length === 0, found.join(' | '));
}

const read = (file) => fs.readFileSync(repoPath(file), 'utf8');
check('the app’s stylesheet gives Firefox the same colors', new RegExp(FALLBACK.source).test(read('src/app/styles.css')));
check('the recovery page, which loads no stylesheet, styles its own bar', read('electron/app/recoveryPage.ts').includes('::-webkit-scrollbar-thumb'));
check('the apps’ UI kit styles the bars of its popups', read('src/features/apps/uiKit/kitHost.css').includes('.stacki-ui ::-webkit-scrollbar-thumb'));

// ── Real layout ─────────────────────────────────────────────────────────────
function report() {
  if (failures.length > 0) {
    console.error(`scrollbar style: ${failures.length} failure(s)\n${failures.join('\n')}`);
    process.exit(1);
  }
}

const LONG_CLASSES = ['layout', 'auto-width', 'margin-bottom-6', 'padding-top-large', 'is-reversed'];

async function layout() {
  const esbuild = require('esbuild');
  const electronPath = (() => {
    try {
      return require('electron');
    } catch {
      return undefined;
    }
  })();
  if (typeof electronPath !== 'string') {
    report();
    console.log('scrollbar style: sheets ok; layout skipped — no Electron to lay it out in');
    return;
  }
  const buildDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-scrollbars-'));
  try {
    const entry = `
      import React from 'react'
      import { createRoot } from 'react-dom/client'
      import './src/app/styles.css'
      import './src/features/style/tokens.css'
      import './src/features/style/utilities.css'
      import './src/features/style/embedEditor.css'
      import './studio/src/features/ai/chat.css'
      import ElementTokenPicker from './src/features/style/ElementTokenPicker'

      const snapshot = (classes) => ({ tag: 'div', classes, attributes: {} })
      const Head = ({ id, classes }) => (
        <div id={id} className="embed-editor_root" style={{ width: 218, padding: 8 }}>
          <div className="embed-editor_head">
            <div className="embed-editor_selector">
              <div className="embed-editor_selector-box">
                <ElementTokenPicker snapshot={snapshot(classes)} />
                <span className="embed-editor_selector-save" />
              </div>
            </div>
            <div className="embed-editor_selectors">
              <div className="embed-editor_selector-well">
                <div className="embed-editor_selector-chips">
                  <button className="embed-editor_selector-chip">.layout</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )
      const rows = Array.from({ length: 20 }, (_, index) => <div key={index}>Row {index} of a list that is longer than its box</div>)
      createRoot(document.getElementById('root')).render(
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, background: 'var(--bg-panel)', padding: 8, width: 260 }}>
          <Head id="short" classes={['layout']} />
          <Head id="long" classes={${JSON.stringify(LONG_CLASSES)}} />
          <div className="chat-transcript other" style={{ height: 80, overflowY: 'auto', scrollbarGutter: 'stable' }}>{rows}</div>
          <div className="other" style={{ width: 218, height: 60, overflow: 'auto', scrollbarGutter: 'stable', whiteSpace: 'nowrap' }}>{rows}</div>
          <textarea className="other" rows={3} readOnly style={{ width: 218, scrollbarGutter: 'stable' }} value={'a line\\n'.repeat(12)} />
        </div>,
      )
    `;
    await esbuild.build({
      stdin: { contents: entry, resolveDir: ROOT, loader: 'jsx' },
      outfile: path.join(buildDirectory, 'bundle.js'),
      bundle: true,
      format: 'iife',
      jsx: 'automatic',
      loader: { '.png': 'dataurl', '.svg': 'dataurl', '.ttf': 'dataurl', '.woff2': 'dataurl' },
      define: { 'process.env.NODE_ENV': '"production"' },
      logLevel: 'silent',
    });
    fs.writeFileSync(
      path.join(buildDirectory, 'index.html'),
      '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="bundle.css"><body style="overflow:hidden"><div id="root"></div><script src="bundle.js"></script></body>',
    );
    const measurePath = path.join(buildDirectory, 'measure.js');
    fs.writeFileSync(measurePath, `(${measure.toString()})()`);
    const shots = process.env.STACKI_SCROLLBAR_SHOTS ?? '';
    const scriptPath = path.join(buildDirectory, 'probe.js');
    fs.writeFileSync(
      scriptPath,
      `const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
       const fs = require('node:fs');
       const path = require('node:path');
       app.setPath('userData', ${JSON.stringify(path.join(buildDirectory, 'user-data'))});
       app.on('window-all-closed', () => app.quit());
       app.whenReady().then(async () => {
         const win = new BrowserWindow({ show: false, width: 300, height: 480, useContentSize: true });
         await win.loadFile(${JSON.stringify(path.join(buildDirectory, 'index.html'))});
         const { pollUntil } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
         await pollUntil({
           what: 'both selector lines drawn',
           read: () => win.webContents.executeJavaScript("document.querySelectorAll('.embed-editor_element-id').length"),
           until: (count) => count === 2,
         });
         await win.webContents.executeJavaScript('document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))');
         const out = await win.webContents.executeJavaScript(fs.readFileSync(${JSON.stringify(measurePath)}, 'utf8'));
         const shots = ${JSON.stringify(shots)};
         if (shots !== '') {
           fs.mkdirSync(shots, { recursive: true });
           fs.writeFileSync(path.join(shots, 'overflow.png'), (await capturePageRetrying(win.webContents)).toPNG());
         }
         console.log(JSON.stringify(out));
         app.quit();
       });`,
    );
    const environment = { ...process.env };
    delete environment.ELECTRON_RUN_AS_NODE;
    const run = runElectronProbe(electronPath, [scriptPath, '--use-mock-keychain', ...classicScrollbarArguments()], {
      env: environment,
      timeoutMs: 90_000,
    });
    const line = (run.stdout || '').split('\n').find((text) => text.trim().startsWith('{'));
    if (line === undefined) {
      check('the probe ran in a browser', false, (run.stderr || run.stdout || '').slice(0, 600));
    } else {
      assertLayout(JSON.parse(line));
    }
  } finally {
    removeFolder(buildDirectory);
  }
  report();
  console.log('scrollbar style: ok');
}

function assertLayout({ short, long, others }) {
  const detail = JSON.stringify({ short, long });
  check('the long selector overflows', long.scrollWidth > long.clientWidth, detail);
  check('the short one does not', short.scrollWidth <= short.clientWidth, detail);
  check('the selector line asks for no native bar', long.nativeBar === false, detail);
  check('its bar is the app’s own height', long.barPx === BAR_PX, detail);
  check('the line is the same height with or without a bar', long.heightPx === short.heightPx, detail);
  check('the row around it is too', long.rowHeightPx === short.rowHeightPx, detail);
  check('the text sits in the same place', long.textTopPx === short.textTopPx, detail);
  check('and so does the selector well under it', long.wellTopPx === short.wellTopPx, detail);
  check('the bar never covers the text', long.barTopPx >= long.textBottomPx - SLACK_PX, detail);
  check('the whole line is readable above the bar', long.scrollHeight <= long.clientHeight, detail);
  check('the thumb ends above the selector well', long.barTopPx + BAR_PX - THUMB_EDGE_PX <= long.wellTopPx + SLACK_PX, detail);
  check('three other overflowing boxes were measured', others.length === 3, JSON.stringify(others));
  for (const box of others) {
    check(`${box.name}: draws the app’s bar`, box.nativeBar === false && box.barPx === BAR_PX, JSON.stringify(box));
  }
}

// Runs in the page, so it can only use what it declares.
function measure() {
  const nativeBar = (element) => {
    const style = getComputedStyle(element);
    return !['auto', 'none'].includes(style.scrollbarWidth) || style.scrollbarColor !== 'auto';
  };
  const head = (id) => {
    const root = document.getElementById(id);
    const top = root.getBoundingClientRect().top;
    const line = root.querySelector('.embed-editor_element-id');
    const range = document.createRange();
    range.selectNodeContents(line);
    const text = range.getBoundingClientRect();
    return {
      nativeBar: nativeBar(line),
      barPx: line.offsetHeight - line.clientHeight,
      heightPx: line.offsetHeight,
      rowHeightPx: root.querySelector('.embed-editor_selector').offsetHeight,
      clientWidth: line.clientWidth,
      scrollWidth: line.scrollWidth,
      clientHeight: line.clientHeight,
      scrollHeight: line.scrollHeight,
      textTopPx: text.top - top,
      textBottomPx: text.bottom - top,
      barTopPx: line.getBoundingClientRect().top - top + line.clientHeight,
      wellTopPx: root.querySelector('.embed-editor_selectors').getBoundingClientRect().top - top,
    };
  };
  const others = [...document.querySelectorAll('.other')].map((element) => ({
    name: `${element.tagName.toLowerCase()}.${element.className}`,
    nativeBar: nativeBar(element),
    barPx: element.offsetWidth - element.clientWidth - parseFloat(getComputedStyle(element).borderLeftWidth) * 2,
  }));
  return { short: head('short'), long: head('long'), others };
}

layout().catch((error) => {
  console.error(error);
  process.exit(1);
});

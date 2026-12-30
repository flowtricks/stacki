// Goal: in real Chromium, list rows whose words hold rich-text markup draw
// it as formatting (italic, bold, a break mark, a link color, code on a
// fill, a component chip) on one line, every row keeps the row's one 30px
// height, the code and chip are fills with no border, and the label still
// ellipsizes. Saves a screenshot of the rows for review.
//
//   node test/renderer/props/richPreviewChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays out the
// rows. A harness bundles the real PropsPanel with the app's two stylesheets;
// the schema is read from the fixture project (test/fixtures/mixedList) by the
// real scanner in Node and handed to the page. A hidden, offscreen window with
// a temporary profile and a mock keychain renders the rows, the probe measures
// them, and the window and app close. The screenshot is
// node_modules/.stacki-test/rich-preview-chromium/rows.png. Waits are for a
// condition, bounded.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');
const { jsLiteral } = require('../../helpers/codeLiteral.js');
const { parsePropSchema } = require('#dist/electron/parse/astroParser.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const FIXTURE = repoPath('test/fixtures/mixedList');
// The prop panel's one row height, and how far a row may differ from it.
const ROW_HEIGHT_PX = 30;
const ROW_TOLERANCE_PX = 0.5;

const schemaOf = (component) =>
  JSON.parse(JSON.stringify(parsePropSchema(fs.readFileSync(path.join(FIXTURE, 'src/components', `${component}.astro`), 'utf8'))));

// Rows like the clinic intro the owner reviewed, plus each other mark once.
const INTRO = `[
  "We're a small group of neighborhood clinics where",
  "every pet gets a <em>proper</em> hello, every",
  { src: "/images/paw.svg", alt: "A cat's paw resting on a hand" },
  "<strong>Walk-ins</strong> welcome<br>Mon to Sat, <a href='/hours'>see hours</a>",
  "Run <code>npm i</code> then say <Greeting name='Ada' /> to H<sub>2</sub>O x<sup>2</sup>",
  "<p>A long paragraph of <em>rich</em> text that runs well past the width of the panel so the row has to clip it with an ellipsis at its end</p>",
  greeting
]`;

const HARNESS = `
import ${jsLiteral(repoPath('src/app/styles.css'))};
import ${jsLiteral(repoPath('src/features/style/tokens.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import PropsPanel from ${jsLiteral(repoPath('src/features/props/PropsPanel.tsx'))};

const noop = () => {};
const BASE = {
  slotOptions: [], takesSlotText: false, tagOptions: [], projectClasses: [], layouts: [], bindContext: {}, allowAttrs: false,
  onSetProps: noop, onRenameProp: noop, onSetText: noop, onSetContent: noop, onSetInline: noop, onOpenCode: noop, onSetComment: noop,
};
window.mount = (schemaName, values) => {
  window.root?.unmount();
  document.getElementById('host').innerHTML = '<div class="props-panel-host" style="width:520px;padding:12px"><div id="root"></div></div>';
  window.root = createRoot(document.getElementById('root'));
  const state = { values };
  const render = () => window.root.render(React.createElement(PropsPanel, {
    ...BASE,
    schema: window.SCHEMAS[schemaName],
    projectPath: window.FIXTURE,
    node: { id: 'n0', kind: 'component', name: schemaName, props: state.values, children: undefined },
    onSetProp: (name, value) => { state.values = { ...state.values, [name]: value }; render(); },
  }));
  render();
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
window.press = (element) => {
  element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  element.click();
};
`;

const STEPS = `
window.steps = {
  async rows() {
    window.mount('IntroInline', { parts: { type: 'expr', value: window.INTRO } });
    const loaded = await window.until(() => [...document.querySelectorAll('.list-field-thumb img')].filter((img) => img.complete && img.naturalWidth > 0).length >= 1);
    const rows = [...document.querySelectorAll('.list-field-row')];
    const style = (selector) => {
      const element = document.querySelector(selector);
      return element === null ? undefined : getComputedStyle(element);
    };
    const label = document.querySelectorAll('.list-field-text')[5];
    return {
      loaded: Boolean(loaded),
      heights: rows.map((row) => row.getBoundingClientRect().height),
      italic: style('.list-field-text em')?.fontStyle,
      bold: Number(style('.list-field-text strong')?.fontWeight),
      codeFill: style('.rich-preview-code')?.backgroundColor,
      codeBorder: style('.rich-preview-code')?.borderTopWidth,
      chipFill: style('.rich-preview-chip')?.backgroundColor,
      chipBorder: style('.rich-preview-chip')?.borderTopWidth,
      linkColor: style('.rich-preview-link')?.color,
      textColor: style('.list-field-text')?.color,
      breakMarks: document.querySelectorAll('.rich-preview-break svg').length,
      clipped: label.scrollWidth > label.clientWidth,
      ellipsis: getComputedStyle(label).textOverflow,
    };
  },
};
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"><style>html,body{margin:0;background:var(--bg, #161616)}</style></head>' +
  '<body><div id="host"></div><script src="/data.js"></script><script src="/harness.js"></script><script src="/steps.js"></script></body></html>';

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${jsLiteral(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const http = require('http');
const path = require('path');
const { MOTION_SETTLED_EXPRESSION, waitFor } = require(${jsLiteral(repoPath('test/helpers/waitFor.js'))});
const DIRECTORY = ${jsLiteral(directory)};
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
  // webSecurity off: the stand-in file list names the fixture's pictures by their paths on disk, as main does.
  const win = new BrowserWindow({ show: false, width: 560, height: 420, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true, webSecurity: false } });
  const host = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => {
    await waitFor({ what: name + ' at rest', read: () => host(MOTION_SETTLED_EXPRESSION), until: (settled) => settled === true });
    await host('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    fs.writeFileSync(path.join(DIRECTORY, name + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
  };
  const output = {};
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    output.rows = await host('window.steps.rows()');
    await shot('rows');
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
  const { rows } = output;
  expect('the picture loads in its row', rows.loaded === true, rows);
  expect(
    'every row is one 30px height',
    rows.heights.every((height) => Math.abs(height - ROW_HEIGHT_PX) <= ROW_TOLERANCE_PX),
    rows.heights,
  );
  expect('<em> is italic', rows.italic === 'italic', rows);
  expect('<strong> is bold', rows.bold >= 600, rows);
  expect('code sits on a fill, not a border', rows.codeBorder === '0px' && rows.codeFill !== 'rgba(0, 0, 0, 0)', rows);
  expect('a component chip is a fill, not a border', rows.chipBorder === '0px' && rows.chipFill !== 'rgba(0, 0, 0, 0)', rows);
  expect('a link wears the link color', rows.linkColor !== undefined && rows.linkColor !== rows.textColor, rows);
  expect('a <br> is a break mark', rows.breakMarks >= 1, rows);
  expect('a long label still ellipsizes', rows.clipped === true && rows.ellipsis === 'ellipsis', rows);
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
    console.log('rich-preview-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/rich-preview-chromium');
  removeFolder(directory);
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
  const assets = ['paw.svg', 'cat.svg'].map((name) => ({
    rel: `public/images/${name}`,
    name,
    parent: 'public/images',
    root: 'public',
    isDir: false,
    abs: path.join(FIXTURE, 'public/images', name),
    size: 400,
  }));
  const data = [
    `window.FIXTURE = ${jsLiteral(FIXTURE)};`,
    `window.SCHEMAS = ${jsLiteral({ IntroInline: schemaOf('IntroInline') })};`,
    `window.INTRO = ${jsLiteral(INTRO)};`,
    `window.avb = { listAssets: async () => ({ entries: ${jsLiteral(assets)} }), onAssetsChanged: () => () => {}, resolveSourcePath: async () => ({ ok: false }) };`,
  ].join('\n');
  fs.writeFileSync(path.join(directory, 'data.js'), data);
  fs.writeFileSync(path.join(directory, 'steps.js'), STEPS);
  fs.writeFileSync(path.join(directory, 'host.html'), HOST);
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-rich-preview-'));
  const run = spawnSync(electronPath, [probe, '--use-mock-keychain', `--user-data-dir=${profile}`], {
    encoding: 'utf8',
    timeout: 120_000,
    env: environment,
    maxBuffer: 64 * 1024 * 1024,
  });
  removeFolder(profile);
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
  }
  if (failures.length > 0) {
    console.error(`rich-preview-chromium: ${failures.length} checks failed\n  ${failures.slice(0, 40).join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`rich-preview-chromium: passed  [screenshots in ${directory}]`);
  }
})();

// Goal: in real Chromium, a mixed list's rows keep the row's one height with a
// picture or a kind icon at their start, the Add item menu lists the kinds
// with their icons, the Item dialog's kind switch sits above its fields, an
// object prop's fields are a group on a fill, list props wear the list icon
// and a required prop's asterisk sits on the label's baseline.
//
//   node test/renderer/props/mixedListChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays out the
// rows and loads the pictures. A harness bundles the real PropsPanel and
// styles.css; the schema is read from the fixture project
// (test/fixtures/mixedList) by the real scanner in Node and handed to the page.
// The project's file list is a stand-in bridge naming the fixture's two SVGs.
// The stylesheets are the app's own two (styles.css and the design tokens, as main.tsx loads them).
// A hidden, offscreen window with a temporary profile renders four states and
// captures each as a screenshot in node_modules/.stacki-test/mixed-list-chromium/
// (rows, add-menu, kind-switch, object-group); the probe measures row heights,
// thumbnail loads and the marker's baseline. Waits are for a condition, bounded.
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
// Rows of one list that differ by more than this are not one height.
const ROW_TOLERANCE_PX = 0.5;

const schemaOf = (component) =>
  JSON.parse(JSON.stringify(parsePropSchema(fs.readFileSync(path.join(FIXTURE, 'src/components', `${component}.astro`), 'utf8'))));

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
  document.getElementById('host').innerHTML = '<div class="props-panel-host" style="width:300px;padding:12px"><div id="root"></div></div>';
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
const field = (name) => [...document.querySelectorAll('.prop-label')].find((label) => label.textContent.replace('*', '').trim() === name)?.closest('.props-field');
window.steps = {
  async rows() {
    window.mount('IntroInline', { parts: { type: 'expr', value: window.INTRO } });
    const loaded = await window.until(() => [...document.querySelectorAll('.list-field-thumb img')].filter((img) => img.complete && img.naturalWidth > 0).length >= 2);
    const heights = [...document.querySelectorAll('.list-field-row')].map((row) => row.getBoundingClientRect().height);
    const thumbs = [...document.querySelectorAll('.list-field-thumb')].map((thumb) => Math.round(thumb.getBoundingClientRect().height));
    return { loaded: Boolean(loaded), heights, thumbs, icons: document.querySelectorAll('.list-field-icon').length };
  },
  async addMenu() {
    window.press(field('parts').querySelector('.list-field-add'));
    const open = await window.until(() => document.querySelectorAll('.menu-row').length >= 2);
    return { open: Boolean(open), labels: [...document.querySelectorAll('.menu-row')].map((row) => row.textContent.trim()), icons: document.querySelectorAll('.menu-row svg').length };
  },
  async kindSwitch() {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await window.until(() => document.querySelectorAll('.menu-row').length === 0);
    window.press(document.querySelectorAll('.list-field-row')[2].querySelector('.list-field-text'));
    const open = await window.until(() => document.querySelector('.list-item-editor .u-segmented-button'));
    return { open: Boolean(open), kinds: [...document.querySelectorAll('.list-item-editor .u-segmented-button')].map((button) => button.textContent.trim()) };
  },
  async group() {
    window.mount('Scene', { scene: { type: 'expr', value: '{ src: "/images/cat.svg", alt: "A cat by the window" }' }, names: { type: 'expr', value: '["Ada", "Grace"]' } });
    const drawn = await window.until(() => document.querySelector('.object-group'));
    const marker = field('heading').querySelector('.prop-required');
    const label = field('heading').querySelector('.prop-label');
    const markerBox = marker.getBoundingClientRect();
    const labelBox = label.getBoundingClientRect();
    const markerStyle = getComputedStyle(marker);
    const setMarker = field('scene')?.querySelector('.prop-required') ?? field('names').querySelector('.prop-required');
    return {
      drawn: Boolean(drawn),
      groupFill: getComputedStyle(document.querySelector('.object-group')).backgroundColor,
      groupBorder: getComputedStyle(document.querySelector('.object-group')).borderTopWidth,
      listIcon: field('names').querySelector('.prop-label-icon').getAttribute('class'),
      glyph: getComputedStyle(marker, '::before').content,
      markerInsideLabel: markerBox.top >= labelBox.top - 1 && markerBox.bottom <= labelBox.bottom + 1,
      missingColor: markerStyle.color,
      setColor: setMarker === null ? undefined : getComputedStyle(setMarker).color,
      setLabelColor: setMarker === null ? undefined : getComputedStyle(setMarker.closest('.prop-label')).color,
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
  const win = new BrowserWindow({ show: false, width: 340, height: 640, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true, webSecurity: false } });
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
    output.addMenu = await host('window.steps.addMenu()');
    await shot('add-menu');
    output.kindSwitch = await host('window.steps.kindSwitch()');
    await shot('kind-switch');
    output.group = await host('window.steps.group()');
    await shot('object-group');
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
  const { rows, addMenu, kindSwitch, group } = output;
  expect('both pictures load in their rows', rows.loaded === true, rows);
  expect('every row is one height', Math.max(...rows.heights) - Math.min(...rows.heights) <= ROW_TOLERANCE_PX, rows.heights);
  expect(
    'a picture fits the row',
    rows.thumbs.every((height) => height === 18),
    rows.thumbs,
  );
  expect('every row but the code one names its kind', rows.icons === 5, rows.icons);
  expect('the add menu lists the kinds', addMenu.open === true && JSON.stringify(addMenu.labels) === '["Text","Image"]', addMenu);
  expect('each kind has its icon', addMenu.icons >= 2, addMenu);
  expect('the Item dialog has the kind switch', kindSwitch.open === true && JSON.stringify(kindSwitch.kinds) === '["Text","Image"]', kindSwitch);
  expect('the object prop is a group', group.drawn === true, group);
  expect('the group is a fill, not a border', group.groupBorder === '0px' && group.groupFill !== 'rgba(0, 0, 0, 0)', group);
  expect('a list prop wears the list icon', /is-list/.test(group.listIcon), group);
  expect('the required marker is an asterisk', group.glyph === '"*"', group);
  expect('the asterisk sits within the label line', group.markerInsideLabel === true, group);
  if (group.setColor !== undefined) {
    expect('a set prop’s asterisk is the label’s color', group.setColor === group.setLabelColor, group);
  }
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
    console.log('mixed-list-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/mixed-list-chromium');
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
    `window.SCHEMAS = ${jsLiteral({ IntroInline: schemaOf('IntroInline'), Scene: schemaOf('Scene') })};`,
    `window.INTRO = ${jsLiteral('["We\'re a small group of neighborhood clinics where", "every pet gets a <em>proper</em> hello, every", { src: "/images/paw.svg", alt: "A cat\'s paw resting on a hand" }, "and every owner a plain answer.", { src: "/images/cat.svg", alt: "" }, greeting]')};`,
    `window.avb = { listAssets: async () => ({ entries: ${jsLiteral(assets)} }), onAssetsChanged: () => () => {}, resolveSourcePath: async () => ({ ok: false }) };`,
  ].join('\n');
  fs.writeFileSync(path.join(directory, 'data.js'), data);
  fs.writeFileSync(path.join(directory, 'steps.js'), STEPS);
  fs.writeFileSync(path.join(directory, 'host.html'), HOST);
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-mixed-list-'));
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
    console.error(`mixed-list-chromium: ${failures.length} checks failed\n  ${failures.slice(0, 40).join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`mixed-list-chromium: passed  [screenshots in ${directory}]`);
  }
})();

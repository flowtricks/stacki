// Goal: in real Chromium, FaqSection's Settings panel draws the props it hands
// to Section with Section's controls (before: plain text boxes; after:
// dropdowns and a segmented switch on Section's defaults), and inside
// FaqSection the Section it renders keeps `theme={theme}` as a chip whose menu
// leads with Section's values as filled buttons.
//
//   node test/renderer/props/forwardedPropsChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays out the
// panel. A harness bundles the real PropsPanel and the app's two stylesheets;
// the schemas are read from the fixture project (test/fixtures/forwardedProps)
// by the real scanner in Node, once as each file says on its own (before) and
// once with forwarding resolved over the project (after). A hidden, offscreen
// window with a temporary profile renders three states and captures each as a
// screenshot in node_modules/.stacki-test/forwarded-props-chromium/
// (faq-section-before, faq-section-after, section-chip-menu). Waits are for a
// condition, bounded.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');
const { safeSchema } = require('#dist/electron/properties/propDefaults.js');
const { forwardedSchemas } = require('#dist/electron/properties/scanForwarding.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const PROJECT = repoPath('test/fixtures/forwardedProps');
const FOLDER = path.join(PROJECT, 'src/components');

function schemas() {
  const links = new Map();
  const entries = fs.readdirSync(FOLDER).map((file) => {
    const filePath = path.join(FOLDER, file);
    const { forwards, schema } = safeSchema(filePath, PROJECT);
    links.set(filePath, forwards);
    return { path: filePath, name: path.basename(file, '.astro'), schema };
  });
  const typed = forwardedSchemas(PROJECT, entries, links);
  const of = (name, resolved) => {
    const entry = entries.find((candidate) => candidate.name === name);
    return JSON.parse(JSON.stringify(resolved ? (typed.get(entry.path) ?? entry.schema) : entry.schema));
  };
  return { FaqBefore: of('FaqSection', false), Faq: of('FaqSection', true), Section: of('Section', true) };
}

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import ${JSON.stringify(repoPath('src/features/style/tokens.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import PropsPanel from ${JSON.stringify(repoPath('src/features/props/PropsPanel.tsx'))};

const noop = () => {};
const BASE = {
  slotOptions: [], takesSlotText: false, tagOptions: [], projectClasses: [], layouts: [], allowAttrs: false,
  onSetProps: noop, onRenameProp: noop, onSetText: noop, onSetContent: noop, onSetInline: noop, onOpenCode: noop, onSetComment: noop,
};
window.mount = (schemaName, nodeName, values, bindContext) => {
  window.root?.unmount();
  document.getElementById('host').innerHTML = '<div class="props-panel-host" style="width:300px;padding:12px"><div id="root"></div></div>';
  window.root = createRoot(document.getElementById('root'));
  const state = { values };
  const render = () => window.root.render(React.createElement(PropsPanel, {
    ...BASE,
    bindContext,
    schema: window.SCHEMAS[schemaName],
    projectPath: window.FIXTURE,
    node: { id: 'n0', kind: 'component', name: nodeName, props: state.values, children: undefined },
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
`;

const STEPS = `
const field = (name) => [...document.querySelectorAll('.prop-label')].find((label) => label.textContent.replace('*', '').trim() === name)?.closest('.props-field');
const kinds = () => ['theme', 'paddingTop', 'paddingBottom', 'gap', 'align'].map((name) => {
  const at = field(name);
  return [name, at?.querySelector('.dd-trigger') ? 'dropdown' : at?.querySelector('.bool-seg') ? 'segmented' : at?.querySelector('input, .bind-input, .cm-editor') ? 'text' : 'none'];
});
window.steps = {
  async before() {
    window.mount('FaqBefore', 'FaqSection', {}, {});
    await window.until(() => field('theme'));
    return { kinds: kinds() };
  },
  async after() {
    window.mount('Faq', 'FaqSection', {}, {});
    await window.until(() => field('theme')?.querySelector('.dd-trigger'));
    return { kinds: kinds(), themeLabel: field('theme').querySelector('.dd-label').textContent.trim() };
  },
  async chip() {
    window.mount('Section', 'Section', { theme: { type: 'expr', value: 'theme' }, paddingTop: { type: 'expr', value: 'paddingTop' }, gap: { type: 'string', value: 'large' } }, { frontmatter: window.FAQ_FRONTMATTER, propsSchema: window.SCHEMAS.Faq });
    const chip = await window.until(() => field('theme')?.querySelector('.expr-chip'));
    chip.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    const values = await window.until(() => document.querySelector('.dp-values'));
    const button = values ? values.querySelector('.dp-value') : undefined;
    const style = button ? getComputedStyle(button) : undefined;
    return {
      open: Boolean(values),
      values: values ? [...values.querySelectorAll('.dp-value')].map((item) => item.textContent.trim()) : [],
      fill: style?.backgroundColor,
      border: style?.borderTopWidth,
      notes: [...document.querySelectorAll('.dp-note')].map((note) => note.textContent.trim()),
    };
  },
};
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"><style>html,body{margin:0;background:var(--bg, #161616)}</style></head>' +
  '<body><div id="host"></div><script src="/data.js"></script><script src="/harness.js"></script><script src="/steps.js"></script></body></html>';

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const http = require('http');
const path = require('path');
const { MOTION_SETTLED_EXPRESSION, waitFor } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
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
  const win = new BrowserWindow({ show: false, width: 340, height: 760, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
  const host = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => {
    await waitFor({ what: name + ' at rest', read: () => host(MOTION_SETTLED_EXPRESSION), until: (settled) => settled === true });
    await host('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    fs.writeFileSync(path.join(DIRECTORY, name + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
  };
  const output = {};
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    output.before = await host('window.steps.before()');
    await shot('faq-section-before');
    output.after = await host('window.steps.after()');
    await shot('faq-section-after');
    output.chip = await host('window.steps.chip()');
    await shot('section-chip-menu');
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
  const { before, after, chip } = output;
  expect('before, the forwarded props are text boxes', before.kinds.filter(([, kind]) => kind === 'text').length >= 4, before.kinds);
  expect(
    'after, they are Section’s controls',
    JSON.stringify(after.kinds) ===
      JSON.stringify([
        ['theme', 'dropdown'],
        ['paddingTop', 'dropdown'],
        ['paddingBottom', 'dropdown'],
        ['gap', 'segmented'],
        ['align', 'segmented'],
      ]),
    after.kinds,
  );
  expect('the theme shows Section’s default', after.themeLabel === 'light', after.themeLabel);
  expect('the chip’s menu opens on Section’s values', chip.open === true && JSON.stringify(chip.values) === '["light","dark","brand"]', chip);
  expect('the values are fills, not borders', chip.border === '0px' && chip.fill !== 'rgba(0, 0, 0, 0)', chip);
  expect('the theme row says what FaqSection’s theme takes', chip.notes.includes('From Section: light, dark, brand'), chip.notes);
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
    console.log('forwarded-props-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/forwarded-props-chromium');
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
  const faq = fs.readFileSync(path.join(FOLDER, 'FaqSection.astro'), 'utf8');
  const data = [
    `window.FIXTURE = ${JSON.stringify(PROJECT)};`,
    `window.SCHEMAS = ${JSON.stringify(schemas())};`,
    `window.FAQ_FRONTMATTER = ${JSON.stringify(/^---\n([\s\S]*?)\n---/.exec(faq)[1])};`,
    'window.avb = { listAssets: async () => ({ entries: [] }), onAssetsChanged: () => () => {}, resolveSourcePath: async () => ({ ok: false }) };',
  ].join('\n');
  fs.writeFileSync(path.join(directory, 'data.js'), data);
  fs.writeFileSync(path.join(directory, 'steps.js'), STEPS);
  fs.writeFileSync(path.join(directory, 'host.html'), HOST);
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-forwarded-props-'));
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
    console.error(`forwarded-props-chromium: ${failures.length} checks failed\n  ${failures.slice(0, 40).join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`forwarded-props-chromium: passed  [screenshots in ${directory}]`);
  }
})();

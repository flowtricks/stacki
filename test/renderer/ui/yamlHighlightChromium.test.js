// Goal: a YAML file is colored on screen, in the editable code editor the Files panel opens and in the read-only
// CodeBlock, as Chromium draws them. Reported: `.github/workflows/release.yml` opened from the Files panel showed as
// plain text. yamlHighlight.test.js holds the language tables and the token colors; this suite holds what a person
// sees: the colors the browser computes for a key, a string, a comment and a block scalar's text.
//
// Checks:
// - the language the Files editor gives `release.yml` is `yaml`;
// - in the real CodeEditor, `name`, `Release` and the comment are drawn in three different colors, the key's and
//   string's are the rule table's, and a `run: |` line that looks like a key is drawn as a string;
// - with the language a `.yml` file had before (`plaintext`) the same text is drawn in one color: the reported state;
// - in the real CodeBlock given only the file name, the same three kinds take the same three colors.
//
// Method: run under the Electron binary in a hidden window (offscreen, never shown), because only Chromium computes
// CodeMirror's styles. A harness bundles the app's styles with the real CodeEditor, CodeBlock and editorLanguageFor.
// Waits poll page state (test/helpers/waitFor.js). Set STACKI_YAML_SHOTS to a folder to also write screenshots.
//
// Run it with `node test/renderer/ui/yamlHighlightChromium.test.js`.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { build } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const FILE = '.github/workflows/release.yml';
const SOURCE = [
  '# Builds and publishes a release.',
  'name: Release',
  'on:',
  '  push:',
  '    tags: ["v*"]',
  'jobs:',
  '  build:',
  '    runs-on: macos-latest',
  '    timeout-minutes: 30',
  '    steps:',
  '      - uses: actions/checkout@v4',
  '      - name: Build',
  '        run: |',
  '          echo key: value',
  '          npm run release',
].join('\n');

// The rule table's colors as Chromium computes them (codeHighlight.ts, CODE_TOKEN_RULES).
const KEY = 'rgb(128, 203, 196)';
const STRING = 'rgb(195, 232, 141)';
const COMMENT = 'rgb(138, 138, 138)';

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import ${JSON.stringify(repoPath('src/features/style/tokens.css'))};
import ${JSON.stringify(repoPath('src/features/style/utilities.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import CodeEditor from ${JSON.stringify(repoPath('src/ui/CodeEditor.tsx'))};
import { CodeBlock } from ${JSON.stringify(repoPath('src/ui/CodeBlock.tsx'))};
import { editorLanguageFor } from ${JSON.stringify(repoPath('src/features/files/fileLanguage.ts'))};
let root;
window.languageOf = (file) => editorLanguageFor(file);
window.mount = (language) => {
  root?.unmount();
  root = createRoot(document.getElementById('root'));
  root.render(React.createElement('div', { style: { display: 'grid', gap: '16px', padding: '16px', background: '#1e1e1e' } },
    React.createElement('div', { id: 'editor', style: { height: '300px' } },
      React.createElement(CodeEditor, { language, value: window.SOURCE, onChange: () => undefined })),
    React.createElement('div', { id: 'block' }, React.createElement(CodeBlock, { text: window.SOURCE, filename: ${JSON.stringify(FILE)} }))));
};
// The color of the first drawn run whose text, trimmed, is exactly the given text.
function colorIn(selector, text) {
  const runs = [...document.querySelectorAll(selector)].filter((element) => element.childElementCount === 0);
  const run = runs.find((element) => element.textContent.trim() === text);
  return run === undefined ? undefined : getComputedStyle(run).color;
}
window.read = () => {
  const lines = document.querySelectorAll('#editor .cm-line').length;
  const tokens = document.querySelectorAll('#block .code-token').length;
  const editorColors = new Set([...document.querySelectorAll('#editor .cm-line, #editor .cm-line *')].map((element) => getComputedStyle(element).color));
  return {
    lines,
    tokens,
    editorColorCount: editorColors.size,
    editor: {
      key: colorIn('#editor .cm-line *', 'name'),
      string: colorIn('#editor .cm-line *', 'Release'),
      comment: colorIn('#editor .cm-line *', '# Builds and publishes a release.'),
      blockText: colorIn('#editor .cm-line *', 'echo key: value'),
    },
    block: {
      key: colorIn('#block .code-token', 'name'),
      string: colorIn('#block .code-token', 'Release'),
      comment: colorIn('#block .code-token', '# Builds and publishes a release.'),
      blockText: colorIn('#block .code-token', 'echo key: value'),
    },
  };
};
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"><style>html,body{margin:0;background:#161616}</style></head>' +
  '<body><div id="root"></div><script src="/sources.js"></script><script src="/harness.js"></script></body></html>';

const PROBE = (directory, shots) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const http = require('http');
const path = require('path');
const { waitForSteady } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
const DIRECTORY = ${JSON.stringify(directory)};
const SHOTS = ${JSON.stringify(shots)};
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
  const win = new BrowserWindow({ show: false, width: 900, height: 760, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
  const host = (code) => win.webContents.executeJavaScript(code);
  const output = { error: undefined };
  const settled = (what) => waitForSteady({ what, read: () => host('window.read()'), until: (state) => state.lines > 0 && state.tokens > 0 });
  const shoot = async (name) => {
    if (SHOTS === undefined) { return; }
    const image = await capturePageRetrying(win.webContents);
    fs.mkdirSync(SHOTS, { recursive: true });
    fs.writeFileSync(path.join(SHOTS, name + '.png'), image.toPNG());
  };
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    output.language = await host('window.languageOf(${JSON.stringify(FILE)})');
    await host('window.mount("plaintext")');
    output.before = await settled('the file as plain text');
    await shoot('before-plaintext');
    await host('window.mount(' + JSON.stringify(output.language) + ')');
    output.after = await settled('the file as YAML');
    await shoot('after-yaml');
  } catch (error) { output.error = String((error && error.stack) || error); }
  process.stdout.write('RESULT ' + JSON.stringify(output) + '\\n', () => { win.destroy(); server.close(); app.quit(); });
});
`;

function check(output) {
  const failures = [];
  const expect = (name, condition, detail) => {
    if (!condition) {
      failures.push(detail === undefined ? name : `${name} (${JSON.stringify(detail).slice(0, 600)})`);
    }
  };
  if (output.error !== undefined) {
    return [output.error];
  }
  expect('a .yml file opens as yaml', output.language === 'yaml', output.language);
  expect('as plain text the editor draws one color (the report)', output.before.editorColorCount === 1, output.before);
  const { editor, block } = output.after;
  expect('the editor draws the key in the key color', editor.key === KEY, editor);
  expect('the editor draws the value in the string color', editor.string === STRING, editor);
  expect('the editor draws the comment in the comment color', editor.comment === COMMENT, editor);
  expect('the editor draws a block scalar line as a string', editor.blockText === STRING, editor);
  expect('key, string and comment are three colors in the editor', new Set([editor.key, editor.string, editor.comment]).size === 3, editor);
  expect('the CodeBlock draws the key in the key color', block.key === KEY, block);
  expect('the CodeBlock draws the value in the string color', block.string === STRING, block);
  expect('the CodeBlock draws the comment in the comment color', block.comment === COMMENT, block);
  expect('the CodeBlock draws a block scalar line as a string', block.blockText === STRING, block);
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
    console.log('yaml-highlight-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/yaml-highlight-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  await build({
    stdin: { contents: HARNESS, resolveDir: repoPath('.'), loader: 'tsx', sourcefile: 'harness.tsx' },
    bundle: true,
    outfile: path.join(directory, 'harness.js'),
    platform: 'browser',
    format: 'iife',
    logLevel: 'silent',
    loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'file', '.png': 'file' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  fs.writeFileSync(path.join(directory, 'sources.js'), `window.SOURCE = ${JSON.stringify(SOURCE)};\n`);
  fs.writeFileSync(path.join(directory, 'host.html'), HOST);
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory, process.env.STACKI_YAML_SHOTS));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  environment.NODE_OPTIONS = `${environment.NODE_OPTIONS ?? ''} --require ${JSON.stringify(repoPath('test/helpers/hideDockPreload.js'))}`.trim();
  // A mock keychain and a throwaway profile (inside the cleared test folder), so the probe never reaches the login
  // keychain or the person's own Electron profile.
  const run = spawnSync(electronPath, [probe, '--use-mock-keychain', `--user-data-dir=${path.join(directory, 'user-data')}`], {
    encoding: 'utf8',
    timeout: 120_000,
    env: environment,
    maxBuffer: 64 * 1024 * 1024,
  });
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  const failures =
    line === undefined ? [`the browser probe ran\n    ${(run.stderr || run.stdout || '').slice(0, 1500)}`] : check(JSON.parse(line.slice('RESULT '.length)));
  if (failures.length > 0) {
    console.error(`yaml-highlight-chromium: ${failures.length} failure(s)`);
    for (const failure of failures) {
      console.error(`  - ${failure}`);
    }
    process.exit(1);
  }
  console.log('yaml-highlight-chromium: ok');
})();

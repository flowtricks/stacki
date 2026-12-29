// Goal: the floating code window on a whole `.astro` file (opened by a symbol's source, Settings →
// Folders or an audit) shows the same CSS chips as the page's code panel: the purple variable chip
// for `var(--space-3)` in the `<style>` block and in a quoted `style` attribute, a swatch in front of a
// color, and nothing in the frontmatter or a `<script>`. Reported: the window titled
// `src/components/content/ReviewCloud.astro` said "javascript" and drew its `<style>` block as plain
// text. The cause was the window's language: every file but a `.css` one opened as JavaScript, and the
// chips draw only in CSS or markup (codeChipTextOf). The window now opens a file in its own grammar
// (editorLanguageFor, the Files editor's table), so an `.astro` file is `astro`.
//
// Checks:
// - the language the window is given for an `.astro` path is `astro`, and its label says so;
// - with the old language (`javascript`) the same file draws no chips: the reported state;
// - with `astro`: chips in the `<style>` block and the style attribute, none for the frontmatter's or
//   the script's `var(--…)`, and none for a reference the project lacks (`var(--_size)`, a local);
// - the caret placed inside a chip turns it back into its raw text, and typing there edits the text as
//   written (the document never holds a chip's display text);
// - a 5,000-line component: the scan finds every chip, but only those near the viewport are drawn.
//
// Method: run under the Electron binary in a hidden window (offscreen, never shown), because only
// Chromium lays out CodeMirror's viewport. A harness bundles the app's styles and the real CodeWindow
// with the real useCodeChips, wired as CodeWindowHost wires them, with the project's variables stubbed
// (the window has no desktop bridge). Waits poll page state (test/helpers/waitFor.js). Set
// STACKI_CODE_CHIPS_SHOTS to a folder to also write before and after screenshots.
//
// Run it with `node test/renderer/code/codeWindowAstroChipsChromium.test.js`.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { build } = require('esbuild');
const { repoPath, stubSources } = require('../../helpers/sources.js');
const { measureSpeedFactor } = require('../../helpers/rendererModule')('test/helpers/scaleFixtures.ts');

const FILE = 'src/components/content/ReviewCloud.astro';
// The project's variables: the ones a Lumos component references. `--_size` is the component's own,
// declared in its `<style>`, so it is not among them.
const VARIABLES = [
  { name: 'space-3', collection: 'Sizes', group: '', value: '1rem', binding: 'var(--space-3)', type: 'Size' },
  { name: 'radius-circle', collection: 'Sizes', group: '', value: '50vw', binding: 'var(--radius-circle)', type: 'Size' },
  { name: 'text-2', collection: 'Colors', group: '', value: '#6b6b6b', binding: 'var(--text-2)', type: 'Color' },
  { name: 'front', collection: 'Sizes', group: '', value: '1rem', binding: 'var(--front)', type: 'Size' },
  { name: 'script', collection: 'Sizes', group: '', value: '1rem', binding: 'var(--script)', type: 'Size' },
];

// A Lumos-shaped component, padded past a thousand lines as the reported file is.
function component(rulesCount) {
  const rules = [];
  for (let index = 0; index < rulesCount; index++) {
    rules.push(`  .review-cloud_item-${index} {`, '    gap: var(--space-3);', '  }');
  }
  return [
    '---',
    'const { title } = Astro.props;',
    'const style = "gap: var(--front)";',
    '---',
    '<section class="review-cloud" style="gap: var(--space-3)">',
    '  <p class="review-cloud_quote" set:html={title}></p>',
    '</section>',
    '<script>const inline = "gap: var(--script)";</script>',
    '<style>',
    ...rules,
    '  .review-cloud_quote {',
    '    text-wrap: balance;',
    '  }',
    '  .review-cloud_avatar {',
    '    border-radius: var(--radius-circle);',
    '    height: var(--_size);',
    '    color: var(--text-2);',
    '    background-color: #ff6600;',
    '    font-size: 0.9375rem;',
    '    width: 3rem;',
    '  }',
    '</style>',
  ].join('\n');
}

const SOURCE = component(340);
const LARGE = component(1_666);
const STYLE_TAIL_LINE = SOURCE.split('\n').indexOf('  .review-cloud_avatar {') + 1;

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import ${JSON.stringify(repoPath('src/features/style/tokens.css'))};
import ${JSON.stringify(repoPath('src/features/style/utilities.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import { EditorView } from '@codemirror/view';
import CodeWindow from ${JSON.stringify(repoPath('src/features/code/CodeWindow.tsx'))};
import { codeChipTextOf, useCodeChips } from ${JSON.stringify(repoPath('src/features/style/codeChips/CodeChips.tsx'))};
import { drawnCodeChips } from ${JSON.stringify(repoPath('src/features/style/codeChips/codeChipsExtension.ts'))};
import { cssValueChips } from ${JSON.stringify(repoPath('src/features/style/codeChips/cssValueChips.ts'))};
import { editorLanguageFor } from ${JSON.stringify(repoPath('src/features/files/fileLanguage.ts'))};

let controls = { text: '' };
function Shell({ language, source, revealLine }) {
  const [text, setText] = React.useState(source);
  const chips = useCodeChips(codeChipTextOf(language));
  controls = { text };
  return React.createElement('div', { id: 'canvas', style: { height: '100vh', background: '#333' } },
    React.createElement(CodeWindow, { title: ${JSON.stringify(FILE)}, language, value: text, editorKey: language + source.length,
      revealLine, onChange: setText, onClose: () => undefined, extensions: chips.extension, overlay: chips.overlay }));
}
let root;
window.languageOf = (file) => editorLanguageFor(file);
window.mount = (language, which, revealLine) => {
  root?.unmount();
  const host = document.getElementById('root');
  host.innerHTML = '';
  root = createRoot(host);
  // The window is made as wide and tall as the page, so a screenshot shows a screenful of code.
  localStorage.clear();
  root.render(React.createElement(Shell, { language, source: which === 'large' ? window.LARGE : window.SOURCE, revealLine }));
};
const view = () => EditorView.findFromDOM(document.querySelector('.code-window .cm-editor'));
window.read = () => {
  const editor = view();
  if (!editor) { return { mounted: false }; }
  const tokens = [...document.querySelectorAll('.code-window .embed-editor_varconnect-token')];
  return {
    mounted: true,
    label: document.querySelector('.code-window .type-tag')?.textContent,
    found: cssValueChips(editor.state.doc.toString(), 'markup').length,
    drawn: drawnCodeChips(editor).map((chip) => chip.value),
    tokens: tokens.map((token) => token.textContent),
    swatches: document.querySelectorAll('.code-window .code-chip.is-swatch').length,
    text: controls.text,
  };
};
// Puts the caret inside the n-th drawn reference to \`name\`, as a click into its text would.
window.caretInside = (name) => {
  const editor = view();
  const at = editor.state.doc.toString().indexOf(name);
  editor.focus();
  editor.dispatch({ selection: { anchor: at + 6 } });
  return { at, focused: editor.hasFocus };
};
window.typeAtCaret = (text) => {
  const editor = view();
  const at = editor.state.selection.main.head;
  editor.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length }, userEvent: 'input.type' });
};
window.lineText = (needle) => controls.text.split('\\n').find((line) => line.includes(needle));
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
const { waitFor, waitForSteady } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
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
  const win = new BrowserWindow({ show: false, width: 1100, height: 760, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
  const host = (code) => win.webContents.executeJavaScript(code);
  const output = { error: undefined };
  const settled = (what) => waitForSteady({ what, read: () => host('window.read()'), until: (state) => state.mounted });
  const shoot = async (name) => {
    if (SHOTS === undefined) { return; }
    // Grow the window to fill the page so the shot shows a screenful of the block.
    const image = await capturePageRetrying(win.webContents);
    fs.mkdirSync(SHOTS, { recursive: true });
    fs.writeFileSync(path.join(SHOTS, name + '.png'), image.toPNG());
  };
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    output.language = await host('window.languageOf(${JSON.stringify(FILE)})');
    // Before: the language every non-CSS file window was given.
    await host('window.mount("javascript", "source", ${STYLE_TAIL_LINE})');
    await host('localStorage.clear()');
    output.before = await settled('the window as JavaScript');
    await shoot('before-javascript');
    // After: the file's own language.
    await host('window.mount(' + JSON.stringify(output.language) + ', "source", ${STYLE_TAIL_LINE})');
    // The window opens at the top, draws the chips there, then scrolls: the chips to read are the revealed line's.
    output.after = await waitForSteady({ what: 'the chips drawn at the revealed line', read: () => host('window.read()'), until: (state) => state.mounted && state.tokens.some((text) => text.includes('text-2')) });
    await shoot('after-astro');
    // The caret inside the --text-2 chip turns it to text; typing there edits the raw text.
    // A chip turns to text only in a focused editor, and a hidden window never has the system's focus:
    // focus emulation makes the page behave as the focused one does.
    const cdp = win.webContents.debugger;
    if (!cdp.isAttached()) { cdp.attach('1.3'); }
    await cdp.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    output.caret = await host('window.caretInside("var(--text-2)")');
    output.editing = await waitFor({ what: 'the chip under the caret turned to text', read: () => host('window.read()'), until: (state) => !state.drawn.includes('var(--text-2)') });
    await shoot('after-astro-editing');
    await host('window.typeAtCaret("x")');
    output.typedLine = await host('window.lineText("color: var(")');
    // A 5,000-line component.
    const started = Date.now();
    await host('window.mount(' + JSON.stringify(output.language) + ', "large", 2)');
    output.large = await waitForSteady({ what: 'the large file drawn', read: () => host('window.read()'), until: (state) => state.mounted && state.tokens.length > 0 });
    output.largeMs = Date.now() - started;
  } catch (error) { output.error = String((error && error.stack) || error); }
  // The result runs to hundreds of kilobytes, and a pipe takes it in pieces: quit only once it is all written, or the
  // runner reads a cut line (seen as "Unterminated string in JSON" under load).
  process.stdout.write('RESULT ' + JSON.stringify(output) + '\\n', () => { win.destroy(); server.close(); app.quit(); });
});
`;

// Chips drawn around a viewport of about 40 lines, with CodeMirror's and the layer's own margins: far
// fewer than the 1,666 references of the large file.
const LARGE_DRAWN_MAX = 400;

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
  expect('an .astro file opens as astro', output.language === 'astro', output.language);
  expect('the label says javascript before', output.before.label === 'javascript', output.before.label);
  expect('as JavaScript the file drew no chips (the report)', output.before.drawn.length === 0 && output.before.tokens.length === 0, output.before);
  const { after } = output;
  expect('the label says astro', after.label === 'astro', after.label);
  expect('the style attribute has its chip', after.drawn[0] === 'var(--space-3)', after.drawn.slice(0, 3));
  for (const reference of ['var(--radius-circle)', 'var(--text-2)']) {
    expect(`${reference} in the <style> block is a chip`, after.drawn.includes(reference), after.drawn.slice(-6));
  }
  expect(
    'a purple chip is on screen near the revealed line',
    after.tokens.some((text) => text.includes('text-2')),
    after.tokens.slice(-6),
  );
  expect('the color has its swatch', after.swatches >= 1, after.swatches);
  expect(
    'the frontmatter and the script have no chips',
    !after.drawn.includes('var(--front)') && !after.drawn.includes('var(--script)'),
    after.drawn.slice(0, 3),
  );
  expect('a reference the project lacks stays text', !after.drawn.includes('var(--_size)'));
  expect('the document is the text as written', after.text.includes('    color: var(--text-2);') && after.text.includes('style="gap: var(--space-3)"'));
  expect(
    'the caret inside a chip shows its text',
    !output.editing.drawn.includes('var(--text-2)') && output.editing.drawn.includes('var(--radius-circle)'),
    output.editing.drawn.slice(-4),
  );
  expect('typing inside the reference edits its raw text', output.typedLine === '    color: var(--xtext-2);', output.typedLine);
  const { large } = output;
  expect('the large file finds every reference', large.found > 1_666, large.found);
  expect('the large file draws only the chips near the viewport', large.tokens.length > 0 && large.tokens.length <= LARGE_DRAWN_MAX, large.tokens.length);
  // 5 s on the reference machine, scaled by how much slower this runner measured the same fixed workload in this run.
  const largeMsMax = 5_000 * measureSpeedFactor();
  expect('the large file opens promptly', output.largeMs < largeMsMax, [output.largeMs, Math.round(largeMsMax)]);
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
    console.log('code-window-astro-chips-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/code-window-astro-chips-chromium');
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
    plugins: [
      stubSources('stub-variables', {
        'src/features/style/model/webflow.ts': () => ({
          contents: `
            export async function getProjectFontFamilies() { return []; }
            export async function getImageAssets() { return []; }
            export async function streamProjectVariables(onAdd) {
              for (const variable of ${JSON.stringify(VARIABLES)}) { onAdd(variable); }
              return [];
            }
          `,
          loader: 'js',
        }),
      }),
    ],
  });
  fs.writeFileSync(path.join(directory, 'sources.js'), `window.SOURCE = ${JSON.stringify(SOURCE)};\nwindow.LARGE = ${JSON.stringify(LARGE)};\n`);
  fs.writeFileSync(path.join(directory, 'host.html'), HOST);
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory, process.env.STACKI_CODE_CHIPS_SHOTS));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  environment.NODE_OPTIONS = `${environment.NODE_OPTIONS ?? ''} --require ${JSON.stringify(repoPath('test/helpers/hideDockPreload.js'))}`.trim();
  // A mock keychain and a throwaway profile (inside the cleared test folder), so the probe never reaches the login keychain
  // or the person's own Electron profile.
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
    console.error(`code-window-astro-chips-chromium: ${failures.length} failure(s)`);
    for (const failure of failures) {
      console.error(`  - ${failure}`);
    }
    process.exit(1);
  }
  console.log('code-window-astro-chips-chromium: ok');
})();

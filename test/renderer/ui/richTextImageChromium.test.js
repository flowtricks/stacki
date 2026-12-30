// Goal: the Image button of a Markdown body's rich text editor places the chosen image and writes it. The owner pressed
// Image in a CMS entry's Body, chose a file in the pop-up, and nothing appeared and nothing was saved: the pick
// answered the field while the pop-up, a modal dialog, was still open, so the text could not take focus back and the
// browser's insert command placed nothing. Proven here: a pick answered the app's way (answerAssetPick: the pop-up
// closes first) places the image where the caret was, the editor shows it and the entry's Markdown holds
// `![](../../assets/hero.jpg)` with every other word unchanged; a pick answered while the pop-up is still open places
// nothing and says why in a toast instead of failing silently. The field's code view (`{}` on the label) is checked
// too: one surface with no line numbers, Markdown highlighted, the body's opening and closing blank lines not shown,
// a wrapped list item hanging under its words, and the active line marked only while focused. Last, the settings an MDX
// `<Image />` offers follow the Astro the asset listing names: Layout, Fit, Position and Load first from 5.10, and
// without them for an older Astro or an unknown one. They were never offered while the version was asked of a reader
// that refuses node_modules, so the version here comes only from the listing, and that reader is not there.
//
//   node test/renderer/ui/richTextImageChromium.test.js
//
// Method: run under the Electron binary, because only Chromium makes a modal dialog inert and runs the editing
// commands. A harness bundles the real MarkdownField, AssetPickOverlay, assetPick and answerAssetPick with styles.css
// into a hidden window, with a stand-in for the project's asset listing. Presses are real input events
// (`sendInputEvent`); every wait is for a condition, bounded. A screenshot of the placed image is written to
// node_modules/.stacki-test/rich-text-image-chromium/.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { jsLiteral } = require('../../helpers/codeLiteral.js');
const { repoPath } = require('../../helpers/sources.js');

const PARA = 'Three clinics across the valley, one team that knows you by name.';
const BODY = `\n## Our clinics\n\n${PARA}\n\n- Walk-in care for the whole family, six days a week, with no appointment needed and short waits\n`;
const PLACED = `\n## Our clinics\n\nThree clinics across the valley,![](../../assets/hero.jpg) one team that knows you by name.\n\n- Walk-in care for the whole family, six days a week, with no appointment needed and short waits\n`;

const MDX_BODY = `\nimport { Image } from 'astro:assets';\nimport hero from '../../assets/hero.jpg';\n\n<Image src={hero} alt="Hero" />\n`;

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import MarkdownField from ${JSON.stringify(repoPath('src/ui/MarkdownField.tsx'))};
import { capabilitiesFor } from ${jsLiteral(repoPath('src/ui/richTextFormat.ts'))};
import RawCodeView from ${JSON.stringify(repoPath('src/ui/RawCodeView.tsx'))};
import { AssetPickOverlay } from ${JSON.stringify(repoPath('src/ui/AssetPickOverlay.tsx'))};
import { onAssetRequest, clearAssetRequest } from ${JSON.stringify(repoPath('src/ui/assetPick.ts'))};
import { answerAssetPick } from ${JSON.stringify(repoPath('src/ui/assetPickAnswer.ts'))};
import { subscribeErrorToasts } from ${JSON.stringify(repoPath('src/ui/errorNotices.ts'))};

window.avb = {
  listAssets: async () => ({ entries: [
    { rel: 'src', name: 'src', parent: '', root: 'src', isDir: true, isRoot: true },
    { rel: 'src/assets/hero.jpg', name: 'hero.jpg', parent: 'src/assets', root: 'src', isDir: false, abs: '/p/src/assets/hero.jpg', size: 1 },
  ], ...(window.astroVersion === undefined ? {} : { astroVersion: window.astroVersion }) }),
  onAssetsChanged: () => () => {},
};
window.toasts = [];
subscribeErrorToasts((notice) => { window.toasts.push(notice.message); }, () => {});
window.values = {};

// The app's pick pop-up (AppShell.tsx), with one file to press: answered the app's way, or the old way.
function Picks() {
  const [request, setRequest] = useState();
  useEffect(() => onAssetRequest((next) => setRequest(next)), []);
  if (request === undefined) { return null; }
  const end = () => { clearAssetRequest(); setRequest(undefined); };
  const pick = () => answerAssetPick(request, end, () => request.onPick('src/assets/hero.jpg'));
  const pickOpen = () => { request.onPick('src/assets/hero.jpg'); end(); };
  return React.createElement(AssetPickOverlay, { mediaKind: request.mediaKind, onClose: end },
    React.createElement('button', { id: 'pick', type: 'button', onClick: window.answerOpen ? pickOpen : pick }, 'hero.jpg'));
}
function Body() {
  const [value, setValue] = useState(${JSON.stringify(BODY)});
  const [code, setCode] = useState(false);
  window.values.body = value;
  window.showCode = setCode;
  return React.createElement('div', { className: 'props-field', style: { width: '520px' } },
    code
      ? React.createElement(RawCodeView, { value, language: 'markdown', onChange: setValue })
      : React.createElement(MarkdownField, { value, label: 'Body', extensions: 'gfm', project: { path: '/p', folder: 'src/content/posts' }, onChange: setValue }));
}
window.mount = () => {
  window.root?.unmount();
  document.getElementById('host').innerHTML = '<div id="field" style="padding:16px;background:#111111"></div><div id="picks"></div>';
  window.root = createRoot(document.getElementById('field'));
  window.root.render(React.createElement(React.Fragment, null, React.createElement(Body), React.createElement(Picks)));
};
// An MDX body holding one optimized image, in a project whose listing names this Astro.
const MDX = capabilitiesFor('mdx', { mdx: true, markdoc: false, markdocHTML: false, headingIdPlugin: false, read: true });
window.mountImage = (astroVersion) => {
  window.astroVersion = astroVersion;
  window.root?.unmount();
  window.root = createRoot(document.getElementById('field'));
  window.root.render(React.createElement('div', { className: 'props-field', style: { width: '520px' } },
    React.createElement(MarkdownField, { value: ${jsLiteral(MDX_BODY)}, label: 'Body', extensions: 'gfm', capabilities: MDX, project: { path: '/p', folder: 'src/content/posts' }, onChange: () => {} })));
};
window.imageLabels = () => [...document.querySelectorAll('.html-image-popover .html-image-label')].map((label) => label.textContent.trim());
window.until = (condition, framesMax = 300) =>
  new Promise((resolve) => {
    let frames = 0;
    const tick = () => {
      let value;
      try { value = condition(); } catch { value = undefined; }
      if (value) { resolve(true); return; }
      frames += 1;
      if (frames > framesMax) { resolve(false); return; }
      requestAnimationFrame(tick);
    };
    tick();
  });
window.caretAfter = (word) => {
  const content = document.querySelector('.html-content');
  content.focus();
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(), seen = 0; node !== null && seen < 100; node = walker.nextNode(), seen += 1) {
    const at = node.data.indexOf(word);
    if (at >= 0) {
      const range = document.createRange();
      range.setStart(node, at + word.length);
      range.collapse(true);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      return true;
    }
  }
  return false;
};
window.center = (selector) => {
  const element = document.querySelector(selector);
  if (element === null) { return undefined; }
  const box = element.getBoundingClientRect();
  return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
};
window.placed = () => {
  const content = document.querySelector('.html-content');
  const image = content?.querySelector('img');
  if (!image) { return { images: 0 }; }
  return {
    images: content.querySelectorAll('img').length,
    before: image.previousSibling?.textContent ?? '',
    after: image.nextSibling?.textContent ?? '',
    written: image.getAttribute('data-stacki-src') ?? image.getAttribute('src'),
    dialogOpen: document.querySelector('dialog[open]') !== null,
  };
};
window.code = () => {
  const frame = document.querySelector('.rich-raw-code');
  const editor = frame.querySelector('.cm-editor');
  const lines = [...frame.querySelectorAll('.cm-line')];
  const item = lines.find((line) => line.textContent.startsWith('- '));
  const active = frame.querySelector('.cm-activeLine');
  return {
    gutters: frame.querySelectorAll('.cm-gutters').length,
    firstLine: lines[0]?.textContent ?? '',
    lastLine: lines.at(-1)?.textContent ?? '',
    highlighted: frame.querySelectorAll('.cm-line span[class]').length,
    itemHang: item ? getComputedStyle(item).textIndent : '',
    itemHeight: item ? Math.round(item.getBoundingClientRect().height) : 0,
    lineHeight: Math.round(parseFloat(getComputedStyle(lines[0]).lineHeight)),
    textLeft: lines[0] ? Math.round(lines[0].getBoundingClientRect().left - frame.getBoundingClientRect().left + parseFloat(getComputedStyle(lines[0]).paddingLeft)) : 0,
    activeShown: active ? getComputedStyle(active).backgroundColor : 'none',
    focused: frame.matches(":focus-within"),
    surface: getComputedStyle(frame).backgroundColor,
  };
};
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"><style>html,body{margin:0;background:#111111}</style></head>' +
  '<body><div id="host"></div><script src="/harness.js"></script></body></html>';

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const { jsLiteral } = require(${jsLiteral(repoPath('test/helpers/codeLiteral.js'))});
const fs = require('fs');
const http = require('http');
const path = require('path');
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
  const output = { error: undefined };
  let win;
  try {
    win = new BrowserWindow({ show: false, width: 900, height: 700, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    const host = (code) => win.webContents.executeJavaScript(code);
    const press = async (selector) => {
      const point = await host('window.center(' + JSON.stringify(selector) + ')');
      if (!point) { throw new Error('nothing to press at ' + selector); }
      win.webContents.sendInputEvent({ type: 'mouseDown', x: point.x, y: point.y, button: 'left', clickCount: 1 });
      win.webContents.sendInputEvent({ type: 'mouseUp', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    };
    const pick = async () => {
      await press('.html-tool[aria-label="Image"]');
      if (!(await host('window.until(() => document.querySelector("#pick"))'))) { throw new Error('the pick pop-up did not open'); }
      await press('#pick');
      await host('window.until(() => document.querySelector("dialog[open]") === null)');
      await host('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    };
    win.webContents.focus();
    await host('window.mount()');
    await host('window.until(() => document.querySelector(".html-content")?.textContent.includes("valley") && document.querySelector(".html-tool[aria-label=Image]"))');

    // Answered while the pop-up is still open: nothing is placed, and a toast says so.
    await host('window.answerOpen = true; window.caretAfter("valley,")');
    await pick();
    output.open = { placed: await host('window.placed()'), value: await host('window.values.body'), toasts: await host('window.toasts') };

    // Answered the app's way: the pop-up closes, then the image goes where the caret was.
    await host('window.answerOpen = false; window.toasts = []; window.caretAfter("valley,")');
    await pick();
    await host('window.until(() => window.values.body.includes("hero.jpg"))');
    output.placed = await host('window.placed()');
    output.value = await host('window.values.body');
    output.toasts = await host('window.toasts');
    fs.writeFileSync(path.join(DIRECTORY, 'image-placed.png'), (await capturePageRetrying(win.webContents, { x: 0, y: 0, width: 560, height: 420 })).toPNG());

    // The code view of the same body.
    await host('window.showCode(true)');
    await host('window.until(() => document.querySelector(".rich-raw-code .cm-line"))');
    await host('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    output.codeAtRest = await host('window.code()');
    await press('.rich-raw-code .cm-line');
    await host('document.querySelector(".rich-raw-code .cm-content").focus(); true');
    await host('window.until(() => document.querySelector(".rich-raw-code:focus-within"))');
    output.codeFocused = await host('window.code()');
    fs.writeFileSync(path.join(DIRECTORY, 'code-view.png'), (await capturePageRetrying(win.webContents, { x: 0, y: 0, width: 560, height: 320 })).toPNG());

    // The settings of an optimized image, by the Astro the listing names.
    output.settings = {};
    for (const version of ['7.3.8', '5.9.4', undefined]) {
      await host('window.mountImage(' + (version === undefined ? '' : jsLiteral(version)) + ')');
      await host('window.until(() => document.querySelector(".html-content img"))');
      await host('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
      await press('.html-content img');
      await host('window.until(() => document.querySelector(".html-image-popover"))');
      output.settings[version ?? 'unknown'] = await host('window.imageLabels()');
      await host('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
      fs.writeFileSync(path.join(DIRECTORY, 'image-settings-' + (version ?? 'unknown') + '.png'), (await capturePageRetrying(win.webContents, { x: 0, y: 0, width: 560, height: 700 })).toPNG());
    }
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  win?.destroy();
  server.close(); app.quit();
});
`;

function check(output) {
  const failures = [];
  const expect = (name, condition, detail) => {
    if (!condition) {
      failures.push(detail === undefined ? name : `${name} (${JSON.stringify(detail)})`);
    }
  };
  expect('the probe ran without error', output.error === undefined, output.error);
  const open = output.open ?? {};
  expect('a pick answered under the open pop-up places nothing', open.placed?.images === 0, open.placed);
  expect('and writes nothing', open.value === BODY, open.value);
  expect(
    'and says why in a toast',
    (open.toasts ?? []).some((text) => /couldn’t be placed/.test(text)),
    open.toasts,
  );
  const placed = output.placed ?? {};
  expect('the chosen image is in the editor', placed.images === 1, placed);
  expect('where the caret was', /valley,$/.test(placed.before ?? '') && /^[\s\u00a0]one team/u.test(placed.after ?? ''), placed);
  expect('written at the address Astro reads from the entry', placed.written === '../../assets/hero.jpg', placed.written);
  expect('the pop-up is closed', placed.dialogOpen === false, placed);
  expect('the entry holds the image in Markdown, every other byte unchanged', output.value === PLACED, output.value);
  expect('no toast for a placed image', (output.toasts ?? []).length === 0, output.toasts);
  const rest = output.codeAtRest ?? {};
  const focused = output.codeFocused ?? {};
  expect('the code has no line number gutter', rest.gutters === 0, rest);
  expect('the code starts on its first words, not the blank line after the frontmatter', rest.firstLine === '## Our clinics', rest.firstLine);
  expect('and ends on its last words, not the file’s last newline', /short waits$/.test(rest.lastLine ?? ''), rest.lastLine);
  expect('Markdown is highlighted', (rest.highlighted ?? 0) > 0, rest);
  expect('a wrapped list item hangs under its words', rest.itemHang === '-2ch' || /^-\d/.test(rest.itemHang ?? ''), rest.itemHang);
  expect('the list item wraps in the field', (rest.itemHeight ?? 0) >= 2 * (rest.lineHeight ?? 99) - 1, rest);
  expect('the code starts at the rich text editor’s 16px inset', rest.textLeft === 16, rest.textLeft);
  expect('no active line at rest', /rgba\(0, 0, 0, 0\)|transparent|none/.test(rest.activeShown ?? ''), rest.activeShown);
  expect('an active line while focused', focused.focused === true && !/rgba\(0, 0, 0, 0\)|transparent/.test(focused.activeShown ?? ''), focused);
  const responsive = ['Layout', 'Fit', 'Position', 'Load first'];
  const settings = output.settings ?? {};
  expect(
    'Astro 7 offers every responsive setting',
    responsive.every((label) => settings['7.3.8']?.includes(label)),
    settings,
  );
  for (const version of ['5.9.4', 'unknown']) {
    expect(`Astro ${version} offers the image's own settings`, settings[version]?.includes('Loading') === true, settings);
    expect(`Astro ${version} offers none of the responsive ones`, !responsive.some((label) => settings[version]?.includes(label)), settings);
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
    console.log('rich-text-image-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/rich-text-image-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  buildSync({
    stdin: { contents: HARNESS, resolveDir: repoPath('.'), loader: 'tsx', sourcefile: 'harness.tsx' },
    bundle: true,
    outfile: path.join(directory, 'harness.js'),
    platform: 'browser',
    format: 'iife',
    logLevel: 'silent',
    jsx: 'automatic',
    loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'file', '.png': 'file' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  fs.writeFileSync(path.join(directory, 'host.html'), HOST);
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [probe, '--use-mock-keychain', `--user-data-dir=${path.join(directory, 'user-data')}`], {
    encoding: 'utf8',
    timeout: 120_000,
    env: environment,
    maxBuffer: 64 * 1024 * 1024,
  });
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  if (line === undefined) {
    console.error(`rich-text-image-chromium: the browser probe did not run\n    ${(run.stderr || run.stdout || '').slice(0, 1500)}`);
    process.exitCode = 1;
    return;
  }
  const output = JSON.parse(line.slice('RESULT '.length));
  const failures = check(output);
  if (failures.length > 0) {
    console.error(`rich-text-image-chromium: ${String(failures.length)} failure(s)\n  - ${failures.join('\n  - ')}`);
    console.error(JSON.stringify(output, undefined, 2).slice(0, 4000));
    process.exitCode = 1;
    return;
  }
  console.log('rich-text-image-chromium: image placed and written, refused pick toasted, code view drawn as the field ok');
})();

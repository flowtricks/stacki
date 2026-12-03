// Goal: HTML a component writes into a heading is edited as one run of words, and the full rich text editor around it
// is compact. The owner's HeroPage `title` (`<h1 set:html={title} />`, stored as `<p>Three clinics, <em>one
// family</em>.</p>`) opens in a field as tall as the panel's other inputs, with no block style menu, lists or
// toolbar; selecting words floats a bubble with the inline marks only; Bold marks the words and what is written holds
// no paragraph; Enter does nothing, ⇧Enter writes a <br>; ⌘K opens the link field; a paste of headings, a list, an
// image and a table comes in as lines of words with no block, image or table. A stored value holding paragraphs is
// marked and not rewritten until edited. In the full editor (the Content dialog and the panel's field) the text sits
// at one even inset that starts on the block style menu's own label, the block style menu has a fill at rest, and the
// footer counts words with no Markdown hint line.
//
//   node test/renderer/ui/inlineRichTextChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays out the fields, places the bubble and runs the
// editing commands. A harness bundles the real InlineHtmlField, HtmlField and styles.css into a side panel surface and
// a dialog surface, in a hidden window. Keys are real input events (`sendInputEvent`); the paste is a ClipboardEvent
// carrying HTML. Every wait is for a condition, bounded. Screenshots (narrow and wide panel, the bubble open, the
// dialog narrow and wide) are written to node_modules/.stacki-test/inline-rich-text-chromium/.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const BUBBLE_TOOLS = ['Bold', 'Italic', 'Link', 'Underline', 'Strikethrough', 'Inline code', 'Superscript', 'Subscript', 'Clear formatting'];
const OWNER_TITLE = '<p>Three clinics, <em>one family</em>.</p>';
const RESHAPED = '<p>Good care,</p><p>close to home.</p>';
const BODY = '<p>Three clinics across the valley, one team that knows you by name.</p><p>Book a visit, or call us any day of the week.</p>';

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import InlineHtmlField from ${JSON.stringify(repoPath('src/ui/InlineHtmlField.tsx'))};
import HtmlField from ${JSON.stringify(repoPath('src/ui/HtmlField.tsx'))};

window.values = {};
function Inline(props) {
  const [value, setValue] = useState(props.start);
  window.values[props.name] = value;
  return React.createElement('div', { className: 'props-field', id: 'field-' + props.name },
    React.createElement('label', null, React.createElement('span', { className: 'prop-label' }, props.name)),
    React.createElement(InlineHtmlField, { value, label: props.name, placeholder: 'Title', onChange: setValue }));
}
function Full(props) {
  const [value, setValue] = useState(props.start);
  window.values[props.name] = value;
  return React.createElement(HtmlField, { value, label: props.name, blocks: props.blocks, onChange: setValue });
}
window.mount = () => {
  window.root?.unmount();
  document.getElementById('host').innerHTML =
    '<div style="display:flex;gap:24px;align-items:flex-start;padding:16px">' +
    '<div id="panel" class="props-panel" style="width:280px;background:#111111;padding:12px;display:flex;flex-direction:column;gap:12px"><div id="panel-root"></div></div>' +
    '<div id="dialog" class="modal props-rich-text-dialog" style="position:static;transform:none;width:720px"><div class="modal-header">Content</div><div class="modal-body" id="dialog-root"></div></div>' +
    '</div>';
  window.root = createRoot(document.getElementById('panel-root'));
  window.root.render(React.createElement(React.Fragment, null,
    React.createElement(Inline, { name: 'title', start: ${JSON.stringify(OWNER_TITLE)} }),
    React.createElement(Inline, { name: 'reshaped', start: ${JSON.stringify(RESHAPED)} }),
    React.createElement('div', { className: 'props-field' }, React.createElement('label', null, 'eyebrow'), React.createElement('input', { id: 'plain-input', defaultValue: 'Care' })),
    React.createElement('div', { className: 'props-field', id: 'panel-full' }, React.createElement(Full, { name: 'panelBody', start: ${JSON.stringify(BODY)} }))));
  window.dialogRoot = createRoot(document.getElementById('dialog-root'));
  window.dialogRoot.render(React.createElement(Full, { name: 'dialogBody', start: ${JSON.stringify(BODY)}, blocks: 'insert' }));
};
window.until = (condition, framesMax = 300) =>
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
const frames = (count) => new Promise((resolve) => {
  let left = count;
  const tick = () => { left -= 1; if (left <= 0) { resolve(); } else { requestAnimationFrame(tick); } };
  requestAnimationFrame(tick);
});
const box = (element) => element.getBoundingClientRect();
const firstTextLeft = (root) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const node = walker.nextNode();
  if (node === null) { return undefined; }
  const range = document.createRange();
  range.setStart(node, 0);
  range.setEnd(node, 1);
  return range.getBoundingClientRect().left;
};
window.steps = {
  async width(px) {
    document.getElementById('panel').style.width = px + 'px';
    await frames(3);
    return true;
  },
  async dialogWidth(px) {
    document.getElementById('dialog').style.width = px + 'px';
    await frames(3);
    return true;
  },
  inline() {
    const field = document.querySelector('#field-title .inline-html-content');
    const input = document.getElementById('plain-input');
    return {
      html: field.innerHTML,
      height: Math.round(box(field).height),
      inputHeight: Math.round(box(input).height),
      toolbar: document.querySelector('#field-title .html-toolbar, #field-title .dd-trigger') !== null,
      background: getComputedStyle(field).backgroundColor,
      inputBackground: getComputedStyle(input).backgroundColor,
      reshaped: document.querySelector('#field-reshaped .inline-html-field').classList.contains('is-reshaped'),
      reshapedTip: document.querySelector('#field-reshaped .inline-html-anchor').getAttribute('aria-describedby') !== null,
    };
  },
  select(name, word) {
    const content = document.querySelector('#field-' + name + ' .inline-html-content');
    content.focus();
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(), seen = 0; node !== null && seen < 100; node = walker.nextNode(), seen += 1) {
      const at = node.data.indexOf(word);
      if (at >= 0) {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + word.length);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        return true;
      }
    }
    return false;
  },
  caretAtEnd(name) {
    const content = document.querySelector('#field-' + name + ' .inline-html-content');
    content.focus();
    const range = document.createRange();
    range.selectNodeContents(content);
    range.collapse(false);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  },
  async bubble() {
    const shown = await window.until(() => {
      const element = document.querySelector('.inline-format-bubble');
      return element !== null && getComputedStyle(element).visibility === 'visible';
    });
    if (!shown) { return undefined; }
    const element = document.querySelector('.inline-format-bubble');
    const selection = getSelection().getRangeAt(0).getBoundingClientRect();
    return {
      tools: [...element.querySelectorAll('button')].map((button) => button.getAttribute('aria-label')),
      titles: [...element.querySelectorAll('button')].map((button) => button.getAttribute('data-tooltip')),
      clearOfSelection: box(element).bottom <= selection.top + 1 || box(element).top >= selection.bottom - 1,
      inWindow: box(element).left >= 0 && box(element).right <= innerWidth,
    };
  },
  clickTool(label) {
    const button = [...document.querySelectorAll('.inline-format-bubble button')].find((element) => element.getAttribute('aria-label') === label);
    if (button === undefined) { return false; }
    button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    button.click();
    return true;
  },
  linkEditing() { return document.querySelector('#field-title .html-link-bubble.is-editing') !== null; },
  closeLink() {
    const input = document.querySelector('#field-title .html-link-bubble input');
    input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return true;
  },
  paste(name, html, text) {
    const content = document.querySelector('#field-' + name + ' .inline-html-content');
    const data = new DataTransfer();
    data.setData('text/html', html);
    data.setData('text/plain', text);
    content.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    return true;
  },
  full(selector) {
    const field = document.querySelector(selector + ' .html-field');
    const content = field.querySelector('.html-content');
    const style = getComputedStyle(content);
    const trigger = field.querySelector('.html-block-style.dd-trigger');
    const label = trigger.querySelector('.dd-label') ?? trigger;
    const labelRange = document.createRange();
    labelRange.selectNodeContents(label);
    return {
      padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft],
      textLeft: Math.round(firstTextLeft(content) - box(field).left),
      menuLabelLeft: Math.round(labelRange.getBoundingClientRect().left - box(field).left),
      menuBackground: getComputedStyle(trigger).backgroundColor,
      toolBackground: getComputedStyle(field.querySelector('.html-tool')).backgroundColor,
      hint: field.querySelector('.html-footer-hint') !== null,
      footer: field.querySelector('.html-footer')?.textContent ?? '',
    };
  },
  value(name) { return window.values[name]; },
};
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"><style>html,body{margin:0;background:#191919}</style></head>' +
  '<body><div id="host"></div><script src="/harness.js"></script><script src="/steps.js"></script></body></html>';

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const http = require('http');
const path = require('path');
const { MOTION_SETTLED_EXPRESSION, waitFor } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
const DIRECTORY = ${JSON.stringify(directory)};
const MODIFIER = process.platform === 'darwin' ? 'meta' : 'control';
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
    win = new BrowserWindow({ show: false, width: 1120, height: 760, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    const host = (code) => win.webContents.executeJavaScript(code);
    const settle = async () => {
      await waitFor({ what: 'motion at rest', read: () => host(MOTION_SETTLED_EXPRESSION), until: (settled) => settled === true });
      await host('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    };
    const key = (keyCode, modifiers = []) => {
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      win.webContents.sendInputEvent({ type: 'char', keyCode, modifiers });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    };
    const shot = async (name, rect) => fs.writeFileSync(path.join(DIRECTORY, name), (await capturePageRetrying(win.webContents, rect)).toPNG());
    await host('window.mount()');
    await host('window.until(() => document.querySelector("#field-title .inline-html-content")?.textContent.length > 0)');
    await settle();
    output.inline = await host('window.steps.inline()');
    output.fullDialog = await host('window.steps.full("#dialog")');
    output.fullPanel = await host('window.steps.full("#panel-full")');
    await shot('panel-280.png', { x: 0, y: 0, width: 330, height: 560 });
    await shot('dialog-720.png', { x: 320, y: 0, width: 780, height: 560 });
    await host('window.steps.dialogWidth(420)');
    output.fullDialogNarrow = await host('window.steps.full("#dialog")');
    await settle();
    await shot('dialog-420.png', { x: 320, y: 0, width: 480, height: 560 });

    // Selecting words floats the bubble with the inline marks only.
    win.webContents.focus();
    await host('window.steps.select("title", "clinics")');
    output.bubble = await host('window.steps.bubble()');
    await settle();
    await shot('panel-280-bubble.png', { x: 0, y: 0, width: 420, height: 300 });
    output.clickedBold = await host('window.steps.clickTool("Bold")');
    await host('window.until(() => /<b>clinics<\\\\/b>|<strong>clinics<\\\\/strong>/.test(window.values.title), 60)');
    output.afterBold = await host('window.steps.value("title")');

    // Enter does nothing; ⇧Enter breaks the line.
    await host('window.steps.caretAtEnd("title")');
    const beforeEnter = await host('window.steps.value("title")');
    // "Nothing happens" is read once the page has heard the whole key press (its keyup, after the keydown the field
    // acts on) and drawn two frames since, so any change Enter made would be in the value: no guessed pause.
    await host('window.enterKeyups = 0; document.addEventListener("keyup", (event) => { if (event.key === "Enter") { window.enterKeyups += 1; } }, true); true');
    key('Enter');
    await waitFor({ what: 'the page to hear the Enter key go up', read: () => host('window.enterKeyups'), until: (count) => count >= 1 });
    await host('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    output.enterChanged = (await host('window.steps.value("title")')) !== beforeEnter;
    key('Enter', ['shift']);
    key('W');
    await host('window.until(() => window.values.title.includes("<br>"), 60)');
    output.afterShiftEnter = await host('window.steps.value("title")');

    // ⌘K over selected words opens the link field.
    await host('window.steps.select("title", "family")');
    key('K', [MODIFIER]);
    output.linkEditing = Boolean(await host('window.until(() => window.steps.linkEditing(), 60)'));
    await host('window.steps.closeLink()');

    // A paste of blocks comes in as lines of words.
    await host('window.steps.caretAtEnd("title")');
    await host('window.steps.paste("title", "<h2>Big <strong>news</strong></h2><ul><li>one</li><li>two</li></ul><img src=\\\\"https://example.com/a.png\\\\"><table><tr><td>cell</td></tr></table>", "Big news\\\\none\\\\ntwo\\\\ncell")');
    await host('window.until(() => window.values.title.includes("cell"), 60)');
    output.afterPaste = await host('window.steps.value("title")');
    output.reshapedValue = await host('window.steps.value("reshaped")');

    // Wide panel.
    await host('window.steps.width(420)');
    await host('window.steps.select("title", "Three")');
    await host('window.steps.bubble()');
    await settle();
    await shot('panel-420-bubble.png', { x: 0, y: 0, width: 470, height: 560 });
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  win?.destroy();
  server.close(); app.quit();
});
`;

const transparent = (color) => /rgba\(\s*0,\s*0,\s*0,\s*0\s*\)|transparent/.test(color ?? 'transparent');

function check(output) {
  const failures = [];
  const expect = (name, condition, detail) => {
    if (!condition) {
      failures.push(detail === undefined ? name : `${name} (${JSON.stringify(detail)})`);
    }
  };
  expect('the probe ran without error', output.error === undefined, output.error);
  const inline = output.inline ?? {};
  expect('the stored <p> opens unwrapped', inline.html === 'Three clinics, <em>one family</em>.', inline.html);
  expect('the inline field has no toolbar and no block style menu', inline.toolbar === false);
  expect('the inline field is as tall as a text input', Math.abs((inline.height ?? 0) - (inline.inputHeight ?? 0)) <= 2, inline);
  expect('the inline field has the input fill', inline.background === inline.inputBackground, inline);
  expect('a value with paragraphs is marked', inline.reshaped === true && inline.reshapedTip === true, inline);
  expect('a marked value is not rewritten until edited', output.reshapedValue === RESHAPED, output.reshapedValue);
  const bubble = output.bubble;
  expect('selecting words shows the bubble', bubble !== undefined);
  expect('the bubble holds the inline marks only', JSON.stringify(bubble?.tools) === JSON.stringify(BUBBLE_TOOLS), bubble?.tools);
  expect('the bubble sits over or under the selection, never on it, in the window', bubble?.clearOfSelection === true && bubble?.inWindow === true, bubble);
  expect(
    'the bubble tooltips name the shortcuts',
    (bubble?.titles ?? []).some((title) => /B$/.test(title ?? '')),
    bubble?.titles,
  );
  expect('Bold marks the selected words', /<(b|strong)>clinics<\/(b|strong)>/.test(output.afterBold ?? ''), output.afterBold);
  expect('nothing written holds a paragraph', !/<p[\s>]/.test(output.afterBold ?? '<p>'), output.afterBold);
  expect('Enter does nothing', output.enterChanged === false);
  expect('⇧Enter writes a line break', /<br>W$/.test(output.afterShiftEnter ?? ''), output.afterShiftEnter);
  expect('⌘K opens the link field', output.linkEditing === true);
  const pasted = output.afterPaste ?? '';
  expect('a pasted heading, list and table come in as words', /Big/.test(pasted) && /one<br>(• )?two/.test(pasted) && /cell/.test(pasted), pasted);
  expect('a paste keeps its marks', /<(b|strong)>news<\/(b|strong)>/.test(pasted), pasted);
  expect('a paste brings no block, image or table', !/<(h\d|ul|ol|li|p|img|table|tr|td|div)[\s>]/.test(pasted), pasted);
  for (const [name, full] of [
    ['dialog', output.fullDialog],
    ['narrow dialog', output.fullDialogNarrow],
    ['panel', output.fullPanel],
  ]) {
    expect(
      `${name}: the text has one even 16px inset`,
      (full?.padding ?? []).every((value) => value === '16px'),
      full?.padding,
    );
    expect(`${name}: the text starts on the block style label's edge`, Math.abs((full?.textLeft ?? 0) - (full?.menuLabelLeft ?? 99)) <= 1, full);
    expect(`${name}: the block style menu has a fill at rest`, !transparent(full?.menuBackground), full?.menuBackground);
    expect(`${name}: no Markdown hint line`, full?.hint === false && !/##|\*\*/.test(full?.footer ?? ''), full?.footer);
    expect(`${name}: the footer still counts`, /words?/.test(full?.footer ?? '') && /characters?/.test(full?.footer ?? ''), full?.footer);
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
    console.log('inline-rich-text-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/inline-rich-text-chromium');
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
  fs.writeFileSync(path.join(directory, 'steps.js'), STEPS);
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
    console.error(`inline-rich-text-chromium: the browser probe did not run\n    ${(run.stderr || run.stdout || '').slice(0, 1500)}`);
    process.exitCode = 1;
    return;
  }
  const output = JSON.parse(line.slice('RESULT '.length));
  const failures = check(output);
  if (failures.length > 0) {
    console.error(`inline-rich-text-chromium: ${String(failures.length)} failure(s)\n  - ${failures.join('\n  - ')}`);
    process.exitCode = 1;
    return;
  }
  console.log('inline-rich-text-chromium: inline field, bubble, keys, paste and the full editor insets ok');
})();

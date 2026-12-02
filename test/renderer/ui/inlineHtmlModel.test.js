// Goal: the inline rich text field reads and writes only inline HTML, and never loses words. A stored `<p>…</p>` opens
// unwrapped and quietly; paragraphs, lists, headings and tables open as lines (reshaped, so the field says so and
// writes nothing until an edit); images, video and scripts are left out; marks, links and their safe attributes stay.
// What is written is always inline content (the postcondition is asserted). Keys: Enter does nothing, ⇧Enter breaks
// the line, ⌘K links, the block shortcuts of the full editor (headings, lists, quote) do nothing, ⌘B, ⌘I and ⌘U are
// the browser's own. The bubble offers the inline marks only, each one of the full editor's own actions.
//   node test/renderer/ui/inlineHtmlModel.test.js
// Method: bundle the pure modules with esbuild and run them against JSDOM's parser: known-good values, each
// known-bad shape, a round trip, the size bound, and every key the field handles.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test/inline-html-model');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'inline-html-model.cjs');
buildSync({
  stdin: {
    contents:
      "export * from './src/ui/inlineHtmlModel';\nexport * from './src/ui/inlineHtmlKeys';\nexport { INLINE_TOOL_GROUPS } from './src/ui/InlineFormatBubble';",
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});
const dom = new JSDOM('<!doctype html><div></div>');
global.window = dom.window;
global.document = dom.window.document;
global.navigator = dom.window.navigator;
const model = require(output);
const page = dom.window.document;

const shown = (value) => model.inlineProjection(value, page);

test('a stored <p> around the value opens unwrapped, without a mark', () => {
  assert.deepEqual(shown('<p>Three clinics, <em>one family</em>.</p>'), { kind: 'inline', html: 'Three clinics, <em>one family</em>.', reshaped: false });
  assert.deepEqual(shown('Three clinics, <strong>one</strong> family.'), {
    kind: 'inline',
    html: 'Three clinics, <strong>one</strong> family.',
    reshaped: false,
  });
  assert.deepEqual(shown(''), { kind: 'inline', html: '', reshaped: false });
});

test('marks, links and line breaks stay as written, with their safe attributes', () => {
  const value = 'Go <a href="/contact" target="_blank" rel="noopener">here</a><br><b>now</b> <i>x</i> <span class="accent">y</span> <sup>2</sup>';
  assert.deepEqual(shown(value), { kind: 'inline', html: value, reshaped: false });
});

test('blocks open as lines, never losing words, and are marked reshaped', () => {
  assert.deepEqual(shown('<p>Good care,</p><p>close to home.</p>'), { kind: 'inline', html: 'Good care,<br>close to home.', reshaped: true });
  assert.deepEqual(shown('<h2>Title</h2><ul><li>one</li><li><strong>two</strong></li></ul>'), {
    kind: 'inline',
    html: 'Title<br>one<br><strong>two</strong>',
    reshaped: true,
  });
  assert.deepEqual(shown('<table><tr><td>a</td><td>b</td></tr></table>'), { kind: 'inline', html: 'a<br>b', reshaped: true });
  assert.deepEqual(
    shown('<p class="lead">Words</p>'),
    { kind: 'inline', html: 'Words', reshaped: true },
    'a paragraph with attributes is more than the wrapper',
  );
});

test('media, scripts and unsafe attributes are left out, and that is a reshape', () => {
  assert.deepEqual(shown('Hi <img src="/a.png" alt="A"> there'), { kind: 'inline', html: 'Hi  there', reshaped: true });
  assert.deepEqual(shown('Hi<script>alert(1)</script>'), { kind: 'inline', html: 'Hi', reshaped: true });
  assert.deepEqual(shown('<a href="javascript:alert(1)" onclick="x()">x</a>'), { kind: 'inline', html: '<a>x</a>', reshaped: true });
  assert.deepEqual(shown('<em style="color:red">x</em>'), { kind: 'inline', html: '<em>x</em>', reshaped: true });
  assert.deepEqual(shown('a<!-- note -->b'), { kind: 'inline', html: 'ab', reshaped: true }, 'a comment is content too: dropping it is said');
});

test('the size bound: a value too long opens in the full editor instead', () => {
  assert.deepEqual(shown('x'.repeat(model.INLINE_HTML_CHARS_MAX + 1)), { kind: 'refused' });
  assert.equal(shown('x'.repeat(model.INLINE_HTML_CHARS_MAX)).kind, 'inline');
});

test('what is written is inline only: blocks from the editor become lines, a trailing caret break goes', () => {
  assert.equal(model.inlineWritten('Three <b>clinics</b>, one family.<br>', page), 'Three <b>clinics</b>, one family.');
  assert.equal(model.inlineWritten('<div>a</div><div>b</div>', page), 'a<br>b');
  assert.equal(model.inlineWritten('a<br>b', page), 'a<br>b', 'a typed line break stays');
  assert.equal(model.isInlineHTML('a<p>b</p>', page), false);
  assert.equal(model.isInlineHTML('a<em>b</em><br>', page), true);
});

test('round trip: what is written opens as itself, unmarked', () => {
  for (const value of ['Three clinics, <em>one family</em>.', 'Line one<br>line <a href="https://example.com">two</a>', '']) {
    const opened = shown(value);
    assert.equal(opened.kind, 'inline');
    assert.equal(opened.reshaped, false);
    assert.equal(model.inlineWritten(opened.html, page), value);
  }
  // A reshaped value, once written, is inline and opens unmarked.
  const written = model.inlineWritten(shown('<p>A</p><ul><li>B</li></ul>').html, page);
  assert.equal(written, 'A<br>B');
  assert.equal(shown(written).reshaped, false);
});

const press = (key, extra = {}) =>
  model.inlineKeyAction({ key, code: extra.code ?? '', mod: extra.mod ?? false, shift: extra.shift ?? false, alt: extra.alt ?? false });

test('keys: Enter does nothing, ⇧Enter breaks the line, block shortcuts are swallowed', () => {
  assert.equal(press('Enter'), 'ignore');
  assert.equal(press('Enter', { shift: true }), 'break');
  assert.equal(press('Enter', { mod: true }), 'ignore');
  assert.equal(press('Enter', { shift: true, mod: true }), 'ignore');
  assert.equal(press('k', { mod: true, code: 'KeyK' }), 'link');
  assert.equal(press('e', { mod: true, code: 'KeyE' }), 'code');
  assert.equal(press('\\', { mod: true, code: 'Backslash' }), 'clear');
  assert.equal(press('x', { mod: true, shift: true, code: 'KeyX' }), 'strike');
  // Headings (⌥⌘1), lists (⇧⌘7, ⇧⌘8) and the quote (⇧⌘9) are blocks: nothing.
  assert.equal(press('1', { mod: true, alt: true, code: 'Digit1' }), 'ignore');
  assert.equal(press('8', { mod: true, shift: true, code: 'Digit8' }), 'ignore');
  assert.equal(press('9', { mod: true, shift: true, code: 'Digit9' }), 'ignore');
  // The browser's own: typing, ⌘B, ⌘I, ⌘U, ⌘Z.
  for (const key of ['a', 'b', 'i', 'u', 'z']) {
    assert.equal(press(key, { mod: key !== 'a', code: `Key${key.toUpperCase()}` }), 'browser', key);
  }
  assert.throws(() => press(''), /names its key/);
});

test('the bubble holds the inline marks only, each the full editor’s own action', () => {
  const tools = model.INLINE_TOOL_GROUPS.flat();
  assert.deepEqual(tools, ['bold', 'italic', 'link', 'underline', 'strike', 'code', 'superscript', 'subscript', 'clear']);
  assert.deepEqual(model.toolAction('bold'), { kind: 'mark', mark: 'bold' });
  assert.deepEqual(model.toolAction('link'), { kind: 'link' });
  assert.deepEqual(model.toolAction('clear'), { kind: 'clear' });
  for (const tool of tools) {
    assert.ok(['mark', 'link', 'clear'].includes(model.toolAction(tool).kind), tool);
  }
});

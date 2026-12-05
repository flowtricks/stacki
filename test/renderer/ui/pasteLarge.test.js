// Goal: a paste of any size comes through whole, as AGENTS.md rule 11 asks. The reader and writer (shared/page/paste/)
// once capped a paste at 100,000 nodes, 64 MB of HTML, 4 MB of text, 48 levels, 5,000 table cells, spans of 100,
// 1,000 characters of alt text, 4,096 of an address, 30 images and an RTF's 200 pictures; each test here pastes well past
// one of those and checks that every word, cell, level and image arrives, and that the work stays fast.
// Method: JSDOM and the shared entry points both editors call (clipboardBlocks, writePaste, wordPictures,
// preparePastedImages). Timings are generous, so a slow machine passes while a quadratic step still fails.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const loadRenderer = require('../../helpers/rendererModule');
const { measureSpeedFactor } = loadRenderer('test/helpers/scaleFixtures.ts');
// The bound on the reference machine, scaled by how much slower this one runs a fixed workload (scaleFixtures.ts).
const msBound = (referenceMs) => Math.round(referenceMs * measureSpeedFactor());

const dom = new JSDOM('<!doctype html><body></body>');
const { window } = dom;
for (const name of ['Node', 'Element', 'HTMLElement', 'Text']) {
  global[name] = window[name];
}
global.window = window;
global.document = window.document;

const source = loadRenderer('shared/page/paste/pasteSource.ts');
const { writePaste } = loadRenderer('shared/page/paste/pasteWrite.ts');
const { wordPictures } = loadRenderer('shared/page/paste/wordPictures.ts');
const { pastedMarkdownHTML } = loadRenderer('shared/page/paste/pasteMarkdown.ts');
const { preparePastedImages } = loadRenderer('shared/ipc/pasteImagePrepare.ts');
const { PASTE_IMPORT_LIMITS } = loadRenderer('shared/properties/pasteImport.ts');

const readers = { parser: new window.DOMParser(), markdownHTML: pastedMarkdownHTML };
const clipboard = (parts) => ({ html: '', text: '', rtf: '', files: [], types: [], ...parts });
const saving = (image) => (image.source.kind === 'address' || image.source.kind === 'refused' ? { kind: 'drop' } : { kind: 'pending' });
const HTML = { blocks: 'full', tables: 'html', markdown: false, image: saving };
const MARKDOWN = { blocks: 'full', tables: 'gfm', markdown: true, image: saving };
const written = (parts, profile = HTML) => writePaste(source.clipboardBlocks(clipboard(parts), readers), profile, 't');
const count = (html, needle) => html.split(needle).length - 1;

const timed = (run) => {
  const started = performance.now();
  const result = run();
  return { result, ms: performance.now() - started };
};

test('a paste of 200,000 nodes keeps every one of its words', () => {
  const html = Array.from({ length: 50_000 }, (_, index) => `<p><b>w${index}</b> x</p>`).join('');
  const { result, ms } = timed(() => written({ html, text: 'x' }));
  assert.equal(count(result.html, '<p>'), 50_000);
  assert.ok(result.html.includes('<p><strong>w49999</strong> x</p>'), 'the last paragraph arrives as the first');
  assert.ok(ms < msBound(20_000), `took ${ms} ms`);
});

test('10 MB of plain text is pasted whole', () => {
  const text = Array.from({ length: 200_000 }, (_, index) => `line ${index} ${'z'.repeat(40)}`).join('\n');
  assert.ok(text.length > 10_000_000);
  const { result, ms } = timed(() => written({ text }));
  assert.equal(count(result.html, '<p>'), 200_000);
  assert.ok(result.html.includes('line 199999 '));
  assert.ok(ms < msBound(10_000), `took ${ms} ms`);
});

test('quotes and lists nested 300 deep keep every level', () => {
  const quotes = `${'<blockquote>'.repeat(300)}<p>deep</p>${'</blockquote>'.repeat(300)}`;
  const quoted = written({ html: quotes, text: 'x' }).html;
  assert.equal(count(quoted, '<blockquote>'), 300);
  assert.ok(quoted.includes('deep'));
  const lists = `${'<ul><li>a'.repeat(300)}${'</li></ul>'.repeat(300)}`;
  const listed = written({ html: lists, text: 'x' }).html;
  assert.equal(count(listed, '<ul>'), 300);
  assert.equal(count(listed, '<li>a'), 300);
});

test('past the depth the HTML parser nests to, every word is still kept', () => {
  // Chromium's parser never nests past 512; JSDOM's does, and the reader reads the rest as words.
  const quotes = `${'<blockquote>w'.repeat(700)}${'</blockquote>'.repeat(700)}`;
  const html = written({ html: quotes, text: 'x' }).html;
  assert.equal(count(html, '<blockquote>'), 512);
  assert.equal(count(readers.parser.parseFromString(html, 'text/html').body.textContent, 'w'), 700);
});

test('a table of 10,000 cells is a table, in HTML and in Markdown', () => {
  const rows = Array.from({ length: 100 }, (_, row) => `<tr>${Array.from({ length: 100 }, (_, column) => `<td>c${row}x${column}</td>`).join('')}</tr>`);
  const html = `<table>${rows.join('')}</table>`;
  for (const profile of [HTML, MARKDOWN]) {
    const { result, ms } = timed(() => written({ html, text: 'x' }, profile));
    assert.equal(count(result.html, '<table>'), 1);
    assert.equal(count(result.html, '<td>') + count(result.html, '<th>'), 10_000);
    assert.ok(result.html.includes('c99x99'));
    assert.ok(ms < msBound(10_000), `took ${ms} ms`);
  }
});

test('a merged cell keeps its span up to what HTML itself allows', () => {
  const html = '<table><tr><td colspan="500">wide</td></tr><tr><td colspan="5000">wider</td><td>b</td></tr></table>';
  const result = written({ html, text: 'x' }).html;
  assert.ok(result.includes('<td colspan="500">wide</td>'), result);
  assert.ok(result.includes('<td colspan="1000">wider</td>'), 'a browser reads colspan past 1000 as 1000');
});

test('long alt text and long links are kept whole', () => {
  const alt = 'a'.repeat(5_000);
  const link = `https://x.test/?q=${'b'.repeat(10_000)}`;
  const html = `<p><a href="${link}">here</a> <img src="https://x.test/i.png" alt="${alt}"></p>`;
  const result = written({ html, text: 'x' });
  assert.ok(result.html.includes(`href="${link}"`));
  assert.equal(result.pending[0].image.alt, alt);
});

test('a paste of 100 images sets every one aside, and they go to the host in batches it takes', async () => {
  const html = Array.from({ length: 100 }, (_, index) => `<p><img src="https://x.test/${index}.png"></p>`).join('');
  const result = written({ html, text: 'x' });
  assert.equal(result.pending.length, 100);
  assert.equal(result.dropped, 0);
  const sizes = [];
  for (let from = 0; from < result.pending.length;) {
    const batch = await preparePastedImages(result.pending, [], from);
    assert.ok(batch.next > from);
    assert.ok(batch.images.length <= PASTE_IMPORT_LIMITS.imagesMax);
    sizes.push(batch.images.length);
    from = batch.next;
  }
  assert.deepEqual(sizes, [30, 30, 30, 10]);
});

test("Word's RTF gives every picture, however many and however deep its groups", () => {
  const picture = '{\\pict\\pngblip 89504e47}';
  const rtf = `{\\rtf1 ${'{'.repeat(1_000)}${picture.repeat(300)}${'}'.repeat(1_000)}}`;
  const { result, ms } = timed(() => wordPictures(rtf));
  assert.equal(result.length, 300);
  assert.equal(result[299], 'iVBORw==');
  assert.ok(ms < msBound(5_000), `took ${ms} ms`);
});

// Goal: a paste from Google Docs, Word, a web page or a Markdown file comes through as clean structure (headings, marks,
// links, nested lists, quotes, code, tables, images) with none of the source's styles, classes or wrappers; nothing in
// it can run or load, and no file of this computer is ever named for reading.
// Method: the clipboard fixtures in test/fixtures/paste (modelled on what those apps put there) go through the reader
// and writer in JSDOM, exactly as both editors call them, and the Markdown writer turns the result into a body.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const loadRenderer = require('../../helpers/rendererModule');
const { repoPath } = require('../../helpers/sources.js');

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
const { markdownFromHTML } = loadRenderer('src/ui/markdownWrite.ts');
const { parseMarkdown } = loadRenderer('src/ui/markdownBlocks.ts');

const fixture = (name) => fs.readFileSync(repoPath(`test/fixtures/paste/${name}`), 'utf8');
const readers = { parser: new window.DOMParser(), markdownHTML: pastedMarkdownHTML };

const clipboard = (parts) => ({ html: '', text: '', rtf: '', files: [], types: [], ...parts });
const blocksOf = (parts) => source.clipboardBlocks(clipboard(parts), readers);

const saving = (image) => (image.source.kind === 'address' || image.source.kind === 'refused' ? { kind: 'drop' } : { kind: 'pending' });
const MARKDOWN = { blocks: 'full', tables: 'gfm', markdown: true, image: saving };
const HTML = { blocks: 'full', tables: 'html', markdown: false, image: saving };
const INLINE = { blocks: 'inline', tables: 'lines', markdown: false, image: () => ({ kind: 'drop' }) };

const written = (parts, profile) => writePaste(blocksOf(parts), profile, 't');
const asMarkdown = (parts) => markdownFromHTML(written(parts, MARKDOWN).html, parseMarkdown('', { extensions: 'gfm' }), window.document).trimEnd();

// Every tag and attribute a paste may ever write.
function assertClean(html) {
  const holder = window.document.createElement('template');
  holder.innerHTML = html;
  const tags = new Set('p br hr strong em s u sup sub code pre a img h1 h2 h3 h4 h5 h6 ul ol li blockquote table caption thead tbody tr th td'.split(' '));
  const attributes = new Set('href src alt start class colspan rowspan width height data-avb-paste data-avb-paste-state'.split(' '));
  for (const element of holder.content.querySelectorAll('*')) {
    assert.ok(tags.has(element.localName), `a paste writes no <${element.localName}>`);
    for (const attribute of element.attributes) {
      assert.ok(attributes.has(attribute.name), `a paste writes no ${attribute.name} attribute`);
      assert.ok(!/javascript:|file:|^data:/i.test(attribute.value), `nothing acting or local in ${attribute.name}: ${attribute.value}`);
    }
    if (element.hasAttribute('class')) {
      assert.match(element.getAttribute('class'), /^(?:task(?: done)?|align-(?:left|center|right)|language-[\w#+.-]+)$/);
    }
  }
}

test('Google Docs: headings, marks from styles, nested lists, a table and both images, and no wrapper bold', () => {
  const parts = { html: fixture('google-docs.html'), text: 'Launch plan' };
  assert.equal(
    asMarkdown(parts),
    [
      '# Launch plan',
      'We ship **in spring** with _care_, ~~not haste~~. See [the plan](https://example.com/plan).',
      '- Design\n  - Icons\n- Build',
      '1. First',
      '| Phase         |         Owner |\n| ------------- | ------------: |\n| Alpha \\| beta | Ana<br>and Bo |',
    ].join('\n\n'),
  );
  const result = written(parts, HTML);
  assertClean(result.html);
  assert.deepEqual(
    result.pending.map((entry) => [entry.image.source.kind, entry.image.alt]),
    [
      ['data', 'Team photo'],
      ['remote', ''],
    ],
  );
  assert.ok(result.html.includes('<td><p>Ana</p><p>and Bo</p></td>'), 'an HTML cell keeps its paragraphs');
});

test('Word: fake list paragraphs become nested lists, markers and mso markup go, merged cells keep their words', () => {
  const parts = { html: fixture('word.html'), text: 'x', rtf: fixture('word.rtf') };
  const markdown = asMarkdown(parts);
  assert.ok(markdown.startsWith('# Quarterly report\n\n## Highlights\n\nRevenue was **up** and costs _down_, ~~mostly~~ entirely.'), markdown);
  assert.ok(markdown.includes('- North region\n  - Stores\n    - Online\n- South region\n\n3. Third step\n4. Fourth step'), markdown);
  assert.ok(markdown.includes('| Totals |     | Note               |\n| ------ | --- | ------------------ |\n| 10     | 20  | • audited<br>final |'), markdown);
  assert.ok(markdown.includes('> Measured twice.'), markdown);
  assert.ok(!/[·§]|mso|<o:p|_ftn/i.test(markdown), markdown);
  const html = written(parts, HTML).html;
  assertClean(html);
  assert.ok(html.includes('<td colspan="2">'), 'HTML keeps the merged cell');
  assert.ok(html.includes('<ul><li>audited</li></ul><p>final</p>'), 'HTML keeps a list in a cell');
});

test('Word: pictures come from the RTF, never from the files the HTML names', () => {
  const pictures = wordPictures(fixture('word.rtf'));
  assert.equal(pictures.length, 2, 'the old-format copies beside them are not counted');
  assert.ok(pictures.every((picture) => Buffer.from(picture, 'base64').subarray(1, 4).toString() === 'PNG'));
  const withRTF = written({ html: fixture('word.html'), text: 'x', rtf: fixture('word.rtf') }, HTML);
  assert.deepEqual(
    withRTF.pending.map((entry) => entry.image.source),
    pictures.map((base64) => ({ kind: 'data', base64 })),
  );
  const without = written({ html: fixture('word.html'), text: 'x' }, HTML);
  assert.equal(without.pending.length, 0);
  assert.equal(without.dropped, 2);
  // One picture fewer than the HTML shows: none is guessed at.
  const short = '{\\rtf1 {\\pict\\pngblip 89504e47}}';
  assert.equal(written({ html: fixture('word.html'), text: 'x', rtf: short }, HTML).pending.length, 0);
});

test('the RTF scan takes nothing from what is not RTF, and reads any nesting', () => {
  assert.deepEqual(wordPictures('not rtf {\\pict\\pngblip 89}'), []);
  assert.deepEqual(wordPictures(`{\\rtf1 ${'{'.repeat(10_000)}`), []);
  assert.deepEqual(wordPictures('{\\rtf1 {\\pict\\wmetafile8 0100}{\\pict\\pngblip abc}}'), [undefined, undefined]);
});

test('a web page: nothing acts or loads, hidden words go, and unsafe or local images are refused', () => {
  const result = written({ html: fixture('web-page.html'), text: 'x' }, HTML);
  assertClean(result.html);
  assert.ok(!/pwned|hidden tracking|steal|evil|etc\/passwd|\.env|svg/i.test(result.html), result.html);
  assert.equal(window.__pwned, undefined);
  assert.deepEqual(
    result.pending.map((entry) => entry.image.source),
    [{ kind: 'remote', url: 'https://example.org/photo.jpg' }],
  );
  assert.equal(result.dropped, 4, 'file:, relative, "x" and SVG are reported; a counting pixel is not');
  assert.ok(result.html.includes('<caption>Prices</caption><thead><tr><th>Item</th><th>Cost</th></tr></thead>'));
  assert.ok(result.html.includes('<td rowspan="2">Coffee</td>'));
  assert.ok(result.html.includes('<pre><code class="language-js">const a = 1;\nif (a &lt; 2) {}</code></pre>'));
  assert.ok(result.html.includes('<ol start="3">'));
});

test('Markdown as plain text keeps its structure; a path it names is never taken for a file', () => {
  const parts = { text: fixture('document.md') };
  const markdown = asMarkdown(parts);
  for (const expected of [
    '# Release notes',
    '1. One\n2. Two\n   - Nested a\n   - Nested b',
    '> A quote over two lines',
    '```ts\nconst x: number = 1; // **not bold**\n```',
    '| Name |  Qty |\n| :--- | ---: |\n| Tea  |    2 |',
    '- [x] done\n- [ ] todo',
  ]) {
    assert.ok(markdown.includes(expected), `${expected}\n---\n${markdown}`);
  }
  assert.ok(!markdown.includes('id_rsa'), markdown);
  const result = written(parts, MARKDOWN);
  assert.deepEqual(
    result.pending.map((entry) => entry.image.source),
    [{ kind: 'remote', url: 'https://example.com/chart.png' }],
  );
  assert.equal(result.dropped, 1);
});

test('Markdown with a data: image and frontmatter; raw HTML in it stays words', () => {
  const text = '---\ntitle: x\n---\n\n## Hi\n\n![dot](data:image/png;base64,iVBORw0KGgo=)\n\n<script>alert(1)</script>\n';
  const result = written({ text }, MARKDOWN);
  assertClean(result.html);
  assert.ok(result.html.startsWith('<pre><code class="language-yaml">title: x</code></pre><h2>Hi</h2>'), result.html);
  assert.deepEqual(result.pending[0].image.source, { kind: 'data', base64: 'iVBORw0KGgo=' });
  assert.ok(result.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

test('words that are not Markdown stay words, a line each', () => {
  assert.equal(written({ text: 'snake_case and 2 * 3\n\n__init__ runs' }, HTML).html, '<p>snake_case and 2 * 3</p><p>__init__ runs</p>');
  assert.equal(written({ text: 'a <b> c' }, HTML).html, '<p>a &lt;b&gt; c</p>');
  assert.equal(source.looksLikeMarkdown('- one item'), false);
  assert.equal(source.looksLikeMarkdown('- one\n- two'), true);
});

test('a code editor’s copy is its text: Markdown as Markdown, other code as a code block', () => {
  const coloured = '<div style="font-family: Menlo, monospace; white-space: pre;"><div><span style="color:#569cd6">## Title</span></div></div>';
  const markdown = written(
    { html: coloured.replace('<div style', '<div data-x=\'{"mode":"markdown"}\' style'), text: '## Title', types: ['vscode-editor-data'] },
    HTML,
  );
  assert.equal(markdown.html, '<h2>Title</h2>');
  assert.equal(written({ text: 'let a = 1;\nlet b = 2;', types: ['vscode-editor-data'] }, HTML).html, '<pre><code>let a = 1;\nlet b = 2;</code></pre>');
  assert.equal(written({ html: coloured, text: '## Title' }, HTML).html, '<h2>Title</h2>', 'another editor’s coloured copy too');
});

test('a screenshot or a copied picture comes as the clipboard’s file; a document’s picture of itself does not', () => {
  const file = new File([new Uint8Array([1])], 'image.png', { type: 'image/png' });
  assert.deepEqual(written({ files: [file] }, HTML).pending[0].image.source, { kind: 'file', index: 0 });
  assert.deepEqual(written({ files: [file], text: 'image.png' }, HTML).pending[0].image.source, { kind: 'file', index: 0 });
  const copied = written({ files: [file], html: '<img src="https://x.test/a.png" alt="A cat">' }, HTML);
  assert.deepEqual([copied.pending[0].image.source.kind, copied.pending[0].image.alt], ['file', 'A cat']);
  const word = written({ files: [file], html: '<p>Words copied</p>', text: 'Words copied' }, HTML);
  assert.equal(word.pending.length, 0);
  assert.equal(word.html, '<p>Words copied</p>');
});

test('where only a line goes, every word is kept as lines', () => {
  const html = written({ html: fixture('google-docs.html'), text: 'x' }, INLINE).html;
  for (const words of ['Launch plan', '• Design', '• Icons', '1. First', 'Phase', 'Alpha | beta', 'and Bo']) {
    assert.ok(html.includes(words), `${words} in ${html}`);
  }
  assert.ok(!/<(?:p|ul|table|h\d|img)\b/.test(html), html);
});

test('deep and very wide pastes keep their words, and every image is set aside', () => {
  const deep = `${'<div>'.repeat(400)}<blockquote>${'<ul><li>'.repeat(120)}needle${'</li></ul>'.repeat(120)}</blockquote>${'</div>'.repeat(400)}`;
  const result = written({ html: deep, text: 'needle' }, HTML);
  assert.ok(result.html.includes('needle'));
  const many = '<p><img src="https://x.test/a.png"></p>'.repeat(40);
  const images = written({ html: many, text: 'x' }, HTML);
  assert.equal(images.pending.length, 40);
  assert.equal(images.dropped, 0);
});

test('every image set aside has one placeholder, a table caption’s too', () => {
  const html = '<table><caption>Chart <img src="https://x.test/c.png"></caption><tr><td>a</td><td>b</td></tr></table>';
  for (const profile of [HTML, MARKDOWN]) {
    const result = written({ html, text: 'x' }, profile);
    assert.equal(result.pending.length, 1);
    assert.equal(result.html.split('data-avb-paste="').length - 1, 1, result.html);
  }
});

test('a merged cell at a row’s end keeps the columns it covers', () => {
  const html = '<table><tr><td colspan="3">title</td></tr><tr><td>a</td></tr></table>';
  assert.ok(written({ html, text: 'x' }, MARKDOWN).html.includes('<thead><tr><th>title</th><th></th><th></th></tr></thead>'));
});

test('a Markdown table keeps every cell, however its cells are merged; one mostly padding is written as lines', () => {
  const numbered = (html) => [...html.matchAll(/w\d+x/g)].map((match) => match[0]);
  const wide = `<table>${Array.from({ length: 150 }, (_, row) => `<tr><td colspan="100">w${2 * row}x</td><td>w${2 * row + 1}x</td></tr>`).join('')}</table>`;
  const merged = written({ html: wide, text: 'x' }, MARKDOWN).html;
  assert.equal(new Set(numbered(merged)).size, 300, 'no cell is lost once merged cells fill the grid');
  // A few very wide rows among thousands of narrow ones would make millions of places: written as lines instead.
  const first = `<tr>${'<td colspan="100">y</td>'.repeat(99)}</tr>`;
  const ragged = `<table>${first}${Array.from({ length: 4000 }, (_, row) => `<tr><td>w${row}x</td></tr>`).join('')}</table>`;
  const lines = written({ html: ragged, text: 'x' }, MARKDOWN).html;
  assert.ok(!lines.includes('<table>'), 'too large a grid is written as lines');
  assert.equal(new Set(numbered(lines)).size, 4000);
  assert.ok(lines.length < 400_000, String(lines.length));
});

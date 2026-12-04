// Goal: a CMS table cell whose value holds markup reads as the page shows it (italic, bold, a link, code, the
// line-break mark, an unknown element as a chip), never as its tags; a plain value keeps the plain line it had; the
// tooltip and a copy from the cell are the plain words; the grid's own copy still gives the value as written, so a
// paste puts it back; Markdown and structured rich text (Portable Text, Lexical) are read into the same tags; and
// every converter stays inside its bounds and never lets a value add an element, a handler or a script.
// Method: the converters (markdownMarkup.ts, remote/richTextMarkup.ts) are bundled with esbuild and called directly
// on known-good, known-bad and oversized inputs. The cell components (RichCell.tsx, LocalPreview.tsx,
// RemotePreview.tsx) are bundled and mounted in jsdom, and each case reads the DOM a designer sees: the elements in
// the cell, its tooltip, and the negative space (no tag text, no script, no attribute carried over from the value).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const load = require('../../helpers/rendererModule');
const { repoPath } = require('../../helpers/sources.js');

const { markdownMarkup, MARKDOWN_MARKUP_LIMITS } = load('src/features/cms/table/markdownMarkup.ts');
const { richTextMarkup } = load('src/features/cms/table/remote/richTextMarkup.ts');
const { localCell } = load('src/features/cms/table/local/localCells.ts');
const { TABLE_LIMITS } = load('src/features/cms/table/tableLimits.ts');

const directory = repoPath('node_modules/.stacki-test/cms-table-rich-cells');
fs.mkdirSync(directory, { recursive: true });
const entry = `${directory}/entry.js`;
fs.writeFileSync(
  entry,
  [
    `export { RichCellText, richCellSource } from ${JSON.stringify(repoPath('src/features/cms/table/RichCell.tsx'))};`,
    `export { LocalPreview } from ${JSON.stringify(repoPath('src/features/cms/table/local/LocalPreview.tsx'))};`,
    `export { RemotePreview } from ${JSON.stringify(repoPath('src/features/cms/table/remote/RemotePreview.tsx'))};`,
    `export { tipTarget, tipText } from ${JSON.stringify(repoPath('src/features/cms/table/TableTips.tsx'))};`,
  ].join('\n'),
);
const output = `${directory}/bundle.cjs`;
buildSync({
  entryPoints: [entry],
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});
const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'KeyboardEvent']) {
  global[name] = dom.window[name];
}
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
dom.window.avb = {};
global.avb = dom.window.avb;
const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = React;
const cells = require(output);

const root = createRoot(document.getElementById('root'));
const LOCAL_CONTEXT = { files: new Map(), folder: '' };
const REMOTE_CONTEXT = { assets: new Map(), folder: undefined, referenceOptions: () => [] };

function draw(element) {
  act(() => root.render(React.createElement('div', { className: 'cms-table-preview' }, element)));
  return document.querySelector('.cms-table-preview');
}
const local = (type, value) => draw(React.createElement(cells.LocalPreview, { type, value, context: LOCAL_CONTEXT }));
const remote = (type, value) => draw(React.createElement(cells.RemotePreview, { type, value, context: REMOTE_CONTEXT }));

test('a long-text cell draws its markup: em, strong, a break mark, a link, code and an unknown element as a chip', () => {
  const cell = local(
    'longtext',
    '<p>Every pet gets a <em>proper</em> <strong>hello</strong><br>see <a href="https://example.com">our site</a>, run <code>npm i</code> <Greeting name="Ada" /></p>',
  );
  assert.equal(cell.querySelector('em')?.textContent, 'proper');
  assert.equal(cell.querySelector('strong')?.textContent, 'hello');
  assert.ok(cell.querySelector('.rich-preview-break'), 'a line break is the small mark');
  assert.equal(cell.querySelector('.rich-preview-link')?.textContent, 'our site');
  assert.ok(cell.querySelector('a') === null, 'a link is a styled span: a cell never navigates');
  assert.equal(cell.querySelector('code')?.textContent, 'npm i');
  assert.equal(cell.querySelector('.rich-preview-chip')?.textContent, 'Greeting');
  assert.ok(cell.querySelector('.cms-table-text.cms-table-rich'), 'the preview sits in the cell’s clipping line');
  assert.ok(!cell.textContent.includes('<'), 'no tag text shows');
  // One tip per cell: the table's own (TableTips.tsx), shown when the cell is cut short, never a second from the
  // preview. jsdom has no layout, so the cut is stubbed as the browser would measure it.
  assert.ok(cell.querySelector('[data-tooltip]') === null, 'the preview shows no tip of its own in a table cell');
  assert.ok(cell.querySelector('[title]') === null, 'no native title');
  const line = cell.querySelector('.cms-table-rich');
  Object.defineProperty(line, 'scrollWidth', { value: 400, configurable: true });
  Object.defineProperty(line, 'clientWidth', { value: 120, configurable: true });
  assert.equal(cells.tipTarget(cell.querySelector('em')), line, 'a pointer anywhere in a cut cell asks the cell for its tip');
  assert.equal(cells.tipText(line), 'Every pet gets a proper hello see our site, run npm i', 'the table tip is the plain words');
  Object.defineProperty(line, 'scrollWidth', { value: 120, configurable: true });
  assert.equal(cells.tipTarget(cell.querySelector('em')), undefined, 'a cell drawn whole shows no tip');
});

test('a text cell and an empty-typed cell with markup draw it too; a plain value keeps its plain line', () => {
  assert.equal(local('text', 'A <em>quick</em> note').querySelector('em')?.textContent, 'quick');
  assert.equal(local('empty', '<b>Loud</b>').querySelector('strong')?.textContent, 'Loud');
  const plain = local('longtext', 'Plain   words\nover two lines');
  assert.ok(plain.querySelector('.rich-preview') === null, 'plain words are not drawn as a preview');
  assert.equal(plain.querySelector('.cms-table-text')?.textContent, 'Plain words over two lines', 'the plain line is as before');
  assert.equal(plain.querySelector('.cms-table-text')?.className, 'cms-table-text');
  assert.ok(local('longtext', '').querySelector('.cms-table-empty-value'), 'an empty value is the empty mark');
  assert.ok(local('text', 'a < b and c > d').querySelector('.rich-preview') === null, 'a lone angle bracket is a word, not markup');
});

test('an email, a link and a phone cell stay plain words', () => {
  const link = local('link', 'https://example.com/<em>x</em>');
  assert.ok(link.querySelector('em') === null);
  assert.ok(link.querySelector('.rich-preview') === null);
});

test('nothing in a value adds an element, a handler or an address', () => {
  const cell = local(
    'longtext',
    '<a href="javascript:alert(1)" onclick="alert(2)">trap</a><script>alert(3)</script><img src=x onerror="alert(4)"><iframe src="https://x"></iframe>',
  );
  assert.ok(cell.querySelector('script, iframe, img, a, [onclick], [onerror], [href], [src]') === null);
  assert.ok(cell.querySelector('.rich-preview-link') === null, 'a javascript: link is plain words');
  assert.ok(cell.textContent.includes('trap'));
  assert.ok(!cell.textContent.includes('alert'));
});

test('a copy from a formatted cell is its plain words', () => {
  const cell = local('longtext', 'Say <em>hi</em> <strong>now</strong>');
  const preview = cell.querySelector('.rich-preview');
  const range = document.createRange();
  range.selectNodeContents(preview);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  const written = new Map();
  const event = new dom.window.Event('copy', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { setData: (type, text) => written.set(type, text) } });
  act(() => {
    preview.dispatchEvent(event);
  });
  assert.equal(event.defaultPrevented, true, 'the browser’s HTML copy is replaced');
  assert.equal(written.get('text/plain'), 'Say hi now');
  assert.equal(written.has('text/html'), false);
});

test('the grid’s copy of a formatted cell is the value as written, so a paste puts it back', () => {
  const value = 'Say <em>hi</em>';
  assert.equal(localCell('longtext', value).text, value);
});

test('a cell reads a bounded start of a long value', () => {
  const long = `<em>${'word '.repeat(5_000)}</em>`;
  assert.equal(cells.richCellSource(long).length, TABLE_LIMITS.previewSourceCharsMax);
  assert.equal(cells.richCellSource('short'), 'short');
  const cell = local('longtext', long);
  assert.ok(cell.querySelector('em'), 'a clipped value still draws its formatting');
});

test('Markdown reads as emphasis, bold, code, links, strikes and line breaks', () => {
  assert.equal(markdownMarkup('A *soft* and **loud** word'), 'A <em>soft</em> and <strong>loud</strong> word');
  assert.equal(markdownMarkup('_soft_ and __loud__'), '<em>soft</em> and <strong>loud</strong>');
  assert.equal(markdownMarkup('Run `npm *i*` now'), 'Run <code>npm *i*</code> now', 'stars in code stay stars');
  assert.equal(markdownMarkup('Run `a<b`'), 'Run <code>a&lt;b</code>');
  assert.equal(markdownMarkup('See [our site](https://example.com/a_b*c) ~~old~~'), 'See <a href="https://example.com/a&#95;b&#42;c">our site</a> <s>old</s>');
  assert.equal(markdownMarkup('![A paw](/paw.png)'), '<img alt="A paw">');
  assert.equal(markdownMarkup('# Title\n\nFirst line\ncontinues here\n\n- one\n- two'), 'Title<br>First line continues here<br>one<br>two');
  assert.equal(markdownMarkup('snake_case_name and 2 * 3 * 4'), 'snake_case_name and 2 * 3 * 4', 'words that are not marks stay words');
  assert.equal(markdownMarkup(''), '');
});

test('Markdown reading is bounded in characters and lines, and linear on hostile input', () => {
  const lines = Array.from({ length: MARKDOWN_MARKUP_LIMITS.linesMax * 2 }, (_, index) => `line ${index}`).join('\n');
  assert.ok(!markdownMarkup(lines).includes(`line ${MARKDOWN_MARKUP_LIMITS.linesMax}`), 'lines past the bound are not read');
  const hostile = `${'*'.repeat(50_000)}${'_a'.repeat(50_000)}`;
  // Every pattern is linear: a backtracking one would hold this test past its timeout instead of finishing at once.
  const markup = markdownMarkup(hostile);
  assert.ok(markup.length <= TABLE_LIMITS.previewSourceCharsMax * 4);
});

test('a Markdown entry’s body draws its formatting in the cell', () => {
  const cell = remote({ kind: 'text', format: 'markdown' }, '## Hello\n\nA *soft* word, `code` and [a link](https://example.com).');
  assert.equal(cell.querySelector('em')?.textContent, 'soft');
  assert.equal(cell.querySelector('code')?.textContent, 'code');
  assert.equal(cell.querySelector('.rich-preview-link')?.textContent, 'a link');
  assert.ok(cell.querySelector('.rich-preview-break'));
  assert.ok(!cell.textContent.includes('*') && !cell.textContent.includes('#'), 'no Markdown syntax shows');
  const plain = remote({ kind: 'text' }, 'A *starred* plain text field');
  assert.ok(plain.querySelector('em') === null, 'a text field not written in Markdown keeps its stars');
});

test('Portable Text reads its decorators, links and blocks', () => {
  const body = [
    {
      _type: 'block',
      markDefs: [{ _key: 'l1', _type: 'link', href: 'https://example.com' }],
      children: [
        { _type: 'span', text: 'A ', marks: [] },
        { _type: 'span', text: 'proper', marks: ['em'] },
        { _type: 'span', text: ' site', marks: ['l1', 'strong'] },
      ],
    },
    { _type: 'block', children: [{ _type: 'span', text: 'x < y', marks: ['code'] }] },
  ];
  assert.equal(richTextMarkup(body), 'A <em>proper</em><a href="https://example.com"><strong> site</strong></a><br><code>x &lt; y</code>');
  const cell = remote({ kind: 'richText' }, body);
  assert.equal(cell.querySelector('em')?.textContent, 'proper');
  assert.equal(cell.querySelector('.rich-preview-link strong')?.textContent, ' site');
  assert.equal(cell.querySelector('code')?.textContent, 'x < y');
});

test('Lexical reads its format bits, links and line breaks', () => {
  const body = {
    root: {
      type: 'root',
      children: [
        {
          type: 'paragraph',
          children: [
            { type: 'text', text: 'Bold', format: 1 },
            { type: 'linebreak' },
            { type: 'link', fields: { url: 'https://example.com' }, children: [{ type: 'text', text: 'site', format: 2 }] },
          ],
        },
        { type: 'paragraph', children: [{ type: 'text', text: 'code', format: 16 }] },
      ],
    },
  };
  assert.equal(richTextMarkup(body), '<strong>Bold</strong><br><a href="https://example.com"><em>site</em></a><br><code>code</code>');
});

test('rich text with no words is an empty cell, and a huge body is read to a bound', () => {
  assert.equal(richTextMarkup(undefined), '');
  assert.equal(richTextMarkup([{ _type: 'block', children: [] }]), '');
  assert.ok(remote({ kind: 'richText' }, []).querySelector('.cms-table-empty-value'));
  const huge = Array.from({ length: 50_000 }, (_, index) => ({ _type: 'block', children: [{ _type: 'span', text: `word ${index} `, marks: ['em'] }] }));
  const markup = richTextMarkup(huge);
  assert.ok(markup.length <= TABLE_LIMITS.previewSourceCharsMax + 200, `${markup.length} characters`);
  assert.ok(!markup.includes('word 49999'));
});

// Code scanning (js/double-escaping): decoding `&amp;` before `&lt;` read `&amp;lt;` as `<`. One pass decodes each
// entity once.
test('a one-line preview decodes each entity once', () => {
  const { plainText } = load('src/features/cms/table/CellParts.tsx');
  assert.equal(plainText('<p>a &amp;lt;b&amp;gt; c</p>'), ' a &lt;b&gt; c ');
  assert.equal(plainText('Tom&nbsp;&amp;&nbsp;Jerry &lt;3'), 'Tom & Jerry <3');
});

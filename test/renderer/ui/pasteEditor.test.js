// Goal: in a live editor a paste is one step of its history, its images stand as placeholders that are never written,
// an image arriving does not stand between the paste and its undo, and table edits keep every other cell.
// Method: JSDOM, with the shared paste entry (richPaste.ts) both editors call, a stand-in for the browser's
// execCommand that records what it was asked, and the table edits of richTextTables.ts.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const loadRenderer = require('../../helpers/rendererModule');

const dom = new JSDOM('<!doctype html><body><div id="host" contenteditable="true"></div></body>');
const { window } = dom;
for (const name of ['Node', 'Element', 'HTMLElement', 'HTMLImageElement', 'HTMLTableElement', 'HTMLTableCellElement', 'Text']) {
  global[name] = window[name];
}
global.window = window;
global.document = window.document;
const commands = [];
window.document.execCommand = (...args) => (commands.push(args), true);

const rich = loadRenderer('shared/page/richPaste.ts');
const blocks = loadRenderer('shared/page/richBlockDom.ts');
const pending = loadRenderer('shared/page/paste/pendingImages.ts');
const tables = loadRenderer('src/ui/richTextTables.ts');
const { pastedMarkdownHTML } = loadRenderer('shared/page/paste/pasteMarkdown.ts');

const host = window.document.getElementById('host');
const caret = (node, offset) => {
  const range = window.document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  window.getSelection().removeAllRanges();
  window.getSelection().addRange(range);
};
const clipboard = (parts) => ({ html: '', text: '', rtf: '', files: [], types: [], ...parts });
const target = (extra = {}) => ({
  host,
  history: blocks.richHistoryOf(host),
  kind: 'rich',
  tables: 'html',
  markdown: false,
  images: { saves: true, keep: () => undefined },
  markdownHTML: pastedMarkdownHTML,
  ...extra,
});
const paste = (parts, extra, plain = false) => rich.pasteRichText(target(extra), { clipboard: clipboard(parts), plain });
const reset = (markup) => {
  commands.length = 0;
  host.innerHTML = markup;
};

const PASTE = '<h2>Title</h2><p>words</p><p><img src="data:image/png;base64,iVBORw0KGgo=" alt="A"></p><table><tr><td>a</td><td>b</td></tr></table>';

test('a paste of blocks is one step, and its images arriving leave it one step', () => {
  reset('<p><br></p>');
  caret(host.firstChild, 0);
  const history = blocks.richHistoryOf(host);
  const outcome = paste({ html: PASTE, text: 'x' });
  assert.equal(commands.length, 0);
  assert.equal(outcome.pending.length, 1);
  const image = pending.pendingImageElement(host, outcome.pending[0].token);
  assert.equal(image.hasAttribute('src'), false, 'a placeholder loads nothing');
  const saved = () => {
    const copy = host.cloneNode(true);
    pending.withoutPendingImages(copy);
    return copy.innerHTML;
  };
  assert.ok(!saved().includes('img'), 'an image still on its way is not written');
  assert.ok(saved().includes('<h2>Title</h2><p>words</p><table>'), saved());
  pending.settlePendingImage(image, '/src/assets/a.png');
  assert.ok(saved().includes('<p><img alt="A" src="/src/assets/a.png"></p>'), saved());
  assert.equal(history.undo(), true, 'one undo takes the whole paste back');
  assert.equal(host.innerHTML, '<p><br></p>');
  assert.equal(history.redo(), true);
  assert.ok(host.innerHTML.includes('/src/assets/a.png'), 'redo brings the same image back');
});

test('an image that could not be brought in is never written, nor the paragraph that held it alone', () => {
  const root = window.document.createElement('div');
  root.innerHTML =
    '<p>a</p><p><a href="https://x.test"><img data-avb-paste="p-1" data-avb-paste-state="failed"></a></p><p>b<img data-avb-paste="p-2" data-avb-paste-state="pending"></p>';
  pending.withoutPendingImages(root);
  assert.equal(root.innerHTML, '<p>a</p><p>b</p>');
});

test('inside code a paste is its plain text, whatever it carries', () => {
  reset('<pre><code>here</code></pre>');
  caret(host.querySelector('code').firstChild, 2);
  const outcome = paste({ html: PASTE, text: '**raw**\r\n<b>' });
  assert.deepEqual(commands, [['insertText', false, '**raw**\n<b>']]);
  assert.deepEqual(outcome, { pending: [], dropped: 0 });
});

test('in a table cell blocks come as lines, never breaking the table', () => {
  reset('<table><tbody><tr><td>cell</td></tr></tbody></table>');
  caret(host.querySelector('td').firstChild, 4);
  paste({ html: '<h2>Title</h2><ul><li>one</li></ul>', text: 'x' });
  assert.deepEqual(commands, [['insertHTML', false, 'Title<br>• one']]);
});

test('one paragraph’s words join the line the caret is in; ⇧⌘V brings the words alone', () => {
  reset('<p>ab</p>');
  caret(host.firstChild.firstChild, 1);
  paste({ html: '<span> <b>x</b></span>', text: ' x ' });
  paste({ html: '<p><b>y</b></p>', text: '**y**' }, undefined, true);
  assert.deepEqual(commands, [
    ['insertHTML', false, '&nbsp;<strong>x</strong>&nbsp;'],
    ['insertHTML', false, '**y**'],
  ]);
});

test('a surface with no images keeps the words and counts what it left out', () => {
  reset('<p><br></p>');
  caret(host.firstChild, 0);
  const outcome = paste({ html: PASTE, text: 'x' }, { images: undefined, tables: 'lines' });
  assert.deepEqual([outcome.pending.length, outcome.dropped], [0, 1]);
  assert.equal(host.querySelectorAll('table, img').length, 0);
  assert.ok(host.textContent.includes('a | b'));
});

const table = (markup) => {
  const holder = window.document.createElement('div');
  holder.innerHTML = markup;
  return holder.firstChild;
};
const GRID = '<table><thead><tr><th>A</th><th class="align-right">B</th></tr></thead><tbody><tr><td>1</td><td class="align-right">2</td></tr></tbody></table>';

test('rows and columns are added and removed on a copy, alignment kept', () => {
  const original = table(GRID);
  assert.equal(
    tables.editedTable(original, 'rowBelow', { row: 0, column: 0 }).innerHTML,
    '<thead><tr><th>A</th><th class="align-right">B</th></tr></thead><tbody><tr><td><br></td><td class="align-right"><br></td></tr><tr><td>1</td><td class="align-right">2</td></tr></tbody>',
  );
  assert.equal(
    tables.editedTable(original, 'columnAfter', { row: 1, column: 1 }).rows[1].innerHTML,
    '<td>1</td><td class="align-right">2</td><td class="align-right"><br></td>',
  );
  assert.equal(
    tables.editedTable(original, 'deleteRow', { row: 0, column: 0 }).innerHTML,
    '<thead><tr><th>1</th><th class="align-right">2</th></tr></thead>',
    'the next row becomes the header',
  );
  assert.equal(tables.editedTable(original, 'deleteColumn', { row: 0, column: 0 }).rows[1].innerHTML, '<td class="align-right">2</td>');
  assert.equal(tables.editedTable(table('<table><tbody><tr><td>x</td></tr></tbody></table>'), 'deleteColumn', { row: 0, column: 0 }), undefined);
  assert.equal(original.outerHTML, GRID, 'the original is not changed');
});

test('merged cells grow and shrink with their rows and columns', () => {
  const merged = '<table><tbody><tr><td rowspan="2">tall</td><td colspan="2">wide</td></tr><tr><td>a</td><td>b</td></tr></tbody></table>';
  const row = tables.editedTable(table(merged), 'rowBelow', { row: 0, column: 1 });
  assert.equal(row.rows[0].cells[0].rowSpan, 3);
  assert.equal(row.rows[1].cells.length, 2);
  const column = tables.editedTable(table(merged), 'columnAfter', { row: 0, column: 1 });
  assert.equal(column.rows[0].cells[1].colSpan, 3);
  assert.equal(column.rows[1].cells.length, 3);
  const gone = tables.editedTable(table(merged), 'deleteRow', { row: 0, column: 0 });
  assert.equal(gone.textContent, 'tallab', 'a merged cell moves down with the rows it still covers');
});

test('the table menu works on a table whose merged cells cover more than the grid bound', () => {
  const rows = Array.from({ length: 150 }, () => '<tr><td colspan="100">wide</td><td>last</td></tr>').join('');
  const original = table(`<table><tbody>${rows}</tbody></table>`);
  const cell = original.rows[149].cells[1];
  const place = tables.cellPlace(original, cell);
  assert.equal(place.row, 149);
  assert.equal(tables.editedTable(original, 'deleteRow', place).rows.length, 149);
});

test('canvas words saved before their images are filled when the images arrive', () => {
  global.document = window.document;
  const { holdPendingImages, filledImages } = loadRenderer('electron/preload/frameRichImages.ts');
  const root = window.document.createElement('div');
  root.innerHTML =
    '<p>words</p><p><img alt="a" data-avb-paste="p-1" data-avb-paste-state="pending" width="4" height="2"></p><p><img alt="b" data-avb-paste="p-2" data-avb-paste-state="pending"></p>';
  holdPendingImages(root);
  assert.ok(!root.innerHTML.includes('data-avb-paste'), root.innerHTML);
  const addresses = new Map([
    ['p-1', '/src/assets/a.png'],
    ['p-2', undefined],
  ]);
  assert.equal(filledImages(root.innerHTML, addresses), '<p>words</p><p><img alt="a" src="/src/assets/a.png"></p>');
});

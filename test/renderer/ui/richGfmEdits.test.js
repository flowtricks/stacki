// Goal: the rich text editor's GFM and image commands leave DOM the Markdown writer turns into the right text. A table
// edit (rows, columns, alignment) rebuilds a GFM table with one header row; a new table is the picked size; footnotes
// renumber in reading order; a task tick flips one box; the image popover's title, link, caption and optimized switch
// write `"title"`, `[![…](…)](…)`, the figure pattern and `<Image />`; the `<Image />` settings offered follow the
// project's Astro version. Invalid input (a table edit past its last row, a version that is no version) is refused.
// Method: the commands are bundled and run in a JSDOM document; each result goes through the real writer and is
// compared byte for byte.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const dom = new JSDOM('<!doctype html><body></body>');
global.window = dom.window;
global.document = dom.window.document;
for (const name of [
  'HTMLTableElement',
  'HTMLTableRowElement',
  'HTMLTableCellElement',
  'HTMLLIElement',
  'HTMLAnchorElement',
  'HTMLElement',
  'Element',
  'getComputedStyle',
]) {
  global[name] = dom.window[name];
}

const output = repoPath('node_modules/.stacki-test/rich-gfm-edits.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: `export * from './src/ui/gfmTables';
      export * from './src/ui/richGfm';
      export * from './src/ui/richImageEdits';
      export { supportedSettings, withSetting, settingValue } from './src/ui/astroImageSettings';
      export * from './src/ui/markdownBlocks';
      export * from './src/ui/markdownWrite';
      export { editableHTML } from './src/ui/htmlFieldModel';`,
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
const md = require(output);

// The body opened in a host element, changed by `edit`, and written back.
function rewrite(body, options, edit) {
  const parsed = md.parseMarkdown(body, options);
  const host = document.createElement('div');
  host.innerHTML = md.editableHTML(md.markdownHTML(parsed), document).html;
  document.body.replaceChildren(host);
  edit(host);
  return md.markdownFromHTML(md.editableHTML(host.innerHTML, document).html, parsed, document);
}

const GFM = { extensions: 'gfm' };
const TABLE = '| A | B |\n| - | - |\n| 1 | 2 |\n';

function tableEdit(action, row, column) {
  return (host) => {
    const table = host.querySelector('table');
    const edited = md.gfmEditedTable(table, action, { row, column });
    table.replaceWith(edited.table);
  };
}

test('table edits rebuild a GFM table, the first row its header', () => {
  assert.equal(rewrite(TABLE, GFM, tableEdit('rowBelow', 1, 0)), '| A   | B   |\n| --- | --- |\n| 1   | 2   |\n|     |     |\n');
  assert.equal(rewrite(TABLE, GFM, tableEdit('rowAbove', 1, 0)), '| A   | B   |\n| --- | --- |\n|     |     |\n| 1   | 2   |\n');
  // A row put above the header becomes the header.
  assert.equal(rewrite(TABLE, GFM, tableEdit('rowAbove', 0, 0)), '|     |     |\n| --- | --- |\n| A   | B   |\n| 1   | 2   |\n');
  assert.equal(rewrite(TABLE, GFM, tableEdit('columnBefore', 0, 0)), '|     | A   | B   |\n| --- | --- | --- |\n|     | 1   | 2   |\n');
  assert.equal(rewrite(TABLE, GFM, tableEdit('deleteColumn', 0, 1)), '| A   |\n| --- |\n| 1   |\n');
  assert.equal(rewrite(TABLE, GFM, tableEdit('alignRight', 1, 1)), '| A   |    B |\n| --- | ---: |\n| 1   |    2 |\n');
  assert.equal(rewrite(TABLE, GFM, tableEdit('deleteRow', 1, 0)), '| A   | B   |\n| --- | --- |\n');
  const table = (() => {
    const host = document.createElement('div');
    host.innerHTML = md.markdownHTML(md.parseMarkdown('| A |\n| - |\n', GFM));
    return host.querySelector('table');
  })();
  assert.equal(md.gfmEditedTable(table, 'deleteRow', { row: 0, column: 0 }), undefined, 'the last row taken leaves no table');
  assert.throws(() => md.gfmEditedTable(table, 'rowBelow', { row: 3, column: 0 }), /Assertion failed: gfmEditedTable: the row is in the table/);
});

test('a new table is the picked size, written lined up', () => {
  const written = rewrite('Text.\n', GFM, (host) => host.append(md.newGfmTable(document, 2, 3)));
  assert.equal(written, 'Text.\n\n|     |     |     |\n| --- | --- | --- |\n|     |     |     |\n');
  assert.throws(() => md.newGfmTable(document, 9, 1), /Assertion failed: newGfmTable: rows within the picker/);
  assert.throws(() => md.newGfmTable(document, 0, 1), /Assertion failed: newGfmTable: at least the header row/);
});

test('footnotes renumber in the order their references read', () => {
  const body = 'B[^2] then A[^1].\n\n[^1]: First.\n\n[^2]: Second.\n';
  assert.equal(
    rewrite(body, GFM, (host) => md.renumberNotes(host)),
    'B[^1] then A[^2].\n\n[^2]: First.\n\n[^1]: Second.\n',
  );
  // Named notes keep their names.
  const named = 'X[^src] y[^1].\n\n[^src]: S.\n\n[^1]: One.\n';
  assert.equal(
    rewrite(named, GFM, (host) => md.renumberNotes(host)),
    named,
  );
});

test('a task tick and a task list turned back into a plain one', () => {
  const body = '- [ ] a\n- [x] b\n';
  assert.equal(
    rewrite(body, GFM, (host) => md.toggleTask(host.querySelector('li'))),
    '- [x] a\n- [x] b\n',
  );
  const plain = rewrite(body, GFM, (host) => {
    document.getSelection().collapse(host.querySelector('li').firstChild, 0);
    assert.equal(md.toggleTaskList(host), true);
  });
  assert.equal(plain, '- a\n- b\n');
  assert.throws(() => md.toggleTask(document.createElement('li')), /Assertion failed: toggleTask: a task item/);
});

test('the image popover writes title, link, caption and the optimized image', () => {
  const body = 'Look ![Cat](./cat.png) here.\n';
  assert.equal(
    rewrite(body, GFM, (host) => md.setImageTitle(host.querySelector('img'), 'A "cat"')),
    'Look ![Cat](./cat.png "A \\"cat\\"") here.\n',
  );
  assert.equal(
    rewrite(body, GFM, (host) => md.setImageLink(host.querySelector('img'), '/cats')),
    'Look [![Cat](./cat.png)](/cats) here.\n',
  );
  assert.equal(
    rewrite('[![Cat](./cat.png)](/cats)\n', GFM, (host) => md.setImageLink(host.querySelector('img'), '')),
    '![Cat](./cat.png)\n',
  );
  assert.equal(
    rewrite(body, GFM, (host) => md.setImageCaption(host.querySelector('img'), 'A cat')),
    'Look\n\n<figure>\n\n![Cat](./cat.png)\n\n<figcaption>A cat</figcaption>\n</figure>\n\nhere.\n',
  );
  const figure = '<figure>\n\n![Cat](./cat.png)\n\n<figcaption>A cat</figcaption>\n</figure>\n';
  assert.equal(
    rewrite(figure, GFM, (host) => md.setImageCaption(host.querySelector('img'), '')),
    '![Cat](./cat.png)\n',
  );
  const optimized = rewrite('![Cat](./cat.png)\n', { extensions: 'gfm', format: 'mdx' }, (host) =>
    md.setImageAstro(host.querySelector('img'), md.withSetting(md.withSetting([], 'width', '640'), 'priority', 'true')),
  );
  assert.equal(
    optimized,
    "import { Image } from 'astro:assets';\nimport catImage from './cat.png';\n\n<Image src={catImage} alt=\"Cat\" width={640} priority />\n",
  );
  const facts = (() => {
    const host = document.createElement('div');
    host.innerHTML = '<figure><a href="/x"><img src="./a.png" alt="A" title="T"></a><figcaption>C</figcaption></figure>';
    return md.imageFacts(host.querySelector('img'));
  })();
  assert.deepEqual(facts, { alt: 'A', title: 'T', href: '/x', caption: 'C', astro: undefined });
});

test('the <Image /> settings offered follow the installed Astro', () => {
  assert.deepEqual(md.supportedSettings('5.10.0'), ['width', 'height', 'layout', 'fit', 'position', 'loading', 'priority', 'class']);
  assert.deepEqual(md.supportedSettings('6.1.2'), md.supportedSettings('5.10.0'));
  assert.deepEqual(md.supportedSettings('5.9.4'), ['width', 'height', 'loading', 'class']);
  assert.deepEqual(md.supportedSettings('not a version'), ['width', 'height', 'loading', 'class']);
  assert.deepEqual(md.supportedSettings(undefined), ['width', 'height', 'loading', 'class']);
  // A width that is no positive whole number takes the setting out.
  assert.deepEqual(md.withSetting([{ name: 'width', value: '{1}' }], 'width', '-4'), []);
  assert.equal(md.settingValue([{ name: 'layout', value: '"constrained"' }], 'layout'), 'constrained');
});

test('a dragged row or column lands in the gap it is dropped in', () => {
  const body = '| A | B |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n';
  const drop = (axis, from, gap) => (host) => {
    const table = host.querySelector('table');
    const moved = md.movedGfmTable(table, axis, from, gap);
    assert.notEqual(moved, undefined);
    table.replaceWith(moved);
  };
  assert.equal(rewrite(body, GFM, drop('row', 2, 1)), '| A   | B   |\n| --- | --- |\n| 3   | 4   |\n| 1   | 2   |\n');
  // A row dropped above the header becomes the header.
  assert.equal(rewrite(body, GFM, drop('row', 1, 0)), '| 1   | 2   |\n| --- | --- |\n| A   | B   |\n| 3   | 4   |\n');
  assert.equal(rewrite(body, GFM, drop('column', 0, 2)), '| B   | A   |\n| --- | --- |\n| 2   | 1   |\n| 4   | 3   |\n');
  const host = document.createElement('div');
  host.innerHTML = md.markdownHTML(md.parseMarkdown(body, GFM));
  const table = host.querySelector('table');
  assert.equal(md.movedGfmTable(table, 'row', 1, 1), undefined, 'dropped where it was');
  assert.equal(md.movedGfmTable(table, 'row', 1, 2), undefined, 'dropped just after itself');
  assert.throws(() => md.movedGfmTable(table, 'column', 0, 3), /Assertion failed: movedGfmTable: the gap is in the table/);
  assert.throws(() => md.movedGfmTable(table, 'row', 5, 0), /Assertion failed: movedGfmTable: the moved line is in the table/);
});

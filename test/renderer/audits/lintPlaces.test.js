// Goal: a lint finding's place (a tool's 1-based line and column, sometimes an end) goes to exactly the code it names.
// In a page or component, a place in markup is the deepest element holding it; a place in a `<style>` or `<script>`
// block is that block, at the offset into the block's own text (the text its code window shows), so the window's line
// and column are the finding's; a place in the frontmatter is the frontmatter's own line. A measured Lighthouse
// address is the page that serves it, in every form Lighthouse CI writes, or none.
// Method: the real parser reads fixture components (several `<style>` blocks, one `is:global`, nested CSS with the same
// selector text under different parents and a real duplicate under one, a `<script>`, frontmatter) with source offsets,
// as the built-in audit does; the pure mapping turns places into blocks and offsets, and the code window's own view of the
// block (openCodeView, dedented as the window shows it) turns the offset into the line and column the cursor lands on,
// which must hold the text the tool pointed at. LF, CRLF and a byte-order mark; lines past the end, columns past a line,
// the opening tag itself, and a place in no element. The address mapping: built files, URLs on any port, queries,
// hashes, encoded characters, templates, and addresses that name no page.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { parsePage } = require('#dist/electron/parse/astroParser.js');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/lint-places.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export { offsetOfPlace, markupPlace, frontmatterBody, pageOfAddress, routeOfAddress } from './src/features/audits/lint/lintPlaces';",
      "export { placeAtOffset } from './src/features/audits/tokenActions';",
      "export { openCodeView, codeViewPlace } from './src/ui/codeIndentView';",
      "export { codeLineClassifier } from './src/ui/codeLineRoles';",
    ].join('\n'),
    resolveDir: path.dirname(repoPath('package.json')),
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
const places = require(output);

const COMPONENT = [
  '---',
  "const { title = 'Hello' } = Astro.props;",
  'var shout = (text) => text.toUpperCase();',
  '---',
  '',
  '<section class="content-wrapper">',
  '  <h2>{shout(title)}</h2>',
  '</section>',
  '',
  '<style>',
  '  .content-wrapper {',
  '    &.split {',
  '      & > :first-child {',
  '        order: 2;',
  '      }',
  '    }',
  '    &.sticky-content {',
  '      & > :first-child {',
  '        position: sticky;',
  '      }',
  '    }',
  '  }',
  '</style>',
  '',
  '<style is:global>',
  '  .content-wrapper h2 { margin: 0; }',
  '</style>',
  '',
  '<style>',
  '  .content-wrapper {',
  '    &.card-layout {',
  '      & > :first-child {',
  '        padding: 1rem;',
  '      }',
  '      & > :first-child {',
  '        margin: 0;',
  '      }',
  '    }',
  '  }',
  '</style>',
  '',
  '<script>',
  "  const wrapper = document.querySelector('.content-wrapper');",
  '  if (wrapper == null) {',
  "    console.log('missing');",
  '  }',
  '</script>',
  '',
].join('\n');
const LINES = COMPONENT.split('\n');

/** The tool's place of the n-th (1-based) occurrence of `text`: its line and column. */
function placeOf(text, nth = 1) {
  let seen = 0;
  for (let index = 0; index < LINES.length; index++) {
    const column = LINES[index].indexOf(text);
    if (column >= 0) {
      seen += 1;
      if (seen === nth) {
        return { line: index + 1, column: column + 1 };
      }
    }
  }
  throw new Error(`no ${text}`);
}

function treeOf(source) {
  const parsed = parsePage(source, { locs: true });
  assert.equal(parsed.editable, true, 'the fixture parses');
  return parsed.model.nodes;
}

function nodeAt(nodes, trail) {
  let node;
  let list = nodes;
  for (const index of trail) {
    node = list[index];
    list = node.children ?? [];
  }
  return node;
}

/** What the block's code window shows at the place: its line and column, and the text from there. */
function shownAt(nodes, found) {
  const node = nodeAt(nodes, found.trail);
  const language = node.name.toLowerCase() === 'style' ? 'css' : 'javascript';
  const view = places.openCodeView(node.inner, { extent: 'block', classify: places.codeLineClassifier(language) });
  const at = places.placeAtOffset(node.inner, found.offset);
  const shown = places.codeViewPlace(view, at.line, at.column);
  const text = view.text.split('\n')[shown.line - 1].slice(shown.column - 1);
  return { node, view, at, shown, text };
}

for (const [name, source] of [
  ['LF', COMPONENT],
  ['CRLF', COMPONENT.split('\n').join('\r\n')],
  ['a byte-order mark', `﻿${COMPONENT}`],
]) {
  test(`a place in a <style> block is that block at the exact place, the real duplicate apart from its look-alikes (${name})`, () => {
    const nodes = treeOf(source);
    const duplicate = placeOf('& > :first-child', 4);
    const found = places.markupPlace(nodes, source, { ...duplicate, endLine: duplicate.line, endColumn: duplicate.column + 16 });
    assert.equal(found.tag, 'block');
    const { node, shown, text } = shownAt(nodes, found);
    assert.equal(node.name, 'style');
    assert.match(node.inner, /card-layout/, 'the third block, where the duplicate is');
    assert.doesNotMatch(node.inner, /sticky-content/, 'not the first block, whose look-alike selectors are not duplicates');
    assert.ok(text.startsWith('& > :first-child {'), `the cursor is on the selector (${JSON.stringify(text)})`);
    assert.equal(found.end - found.offset, 16, 'the range is the selector');
    // The window counts the block's own text: the duplicate's line in it, after the first one's, the second of two.
    const lines = shownAt(nodes, found).view.text.split('\n');
    assert.equal(lines.filter((line) => line.trim() === '& > :first-child {').length, 2);
    assert.equal(lines[shown.line - 1].trim(), '& > :first-child {');
    assert.ok(
      lines.slice(0, shown.line - 1).some((line) => line.trim() === '& > :first-child {'),
      'the first use is above it',
    );

    const sticky = places.markupPlace(nodes, source, placeOf('position: sticky'));
    assert.equal(sticky.tag, 'block');
    assert.notDeepEqual(sticky.trail, found.trail, 'another block is another trail');
    assert.ok(shownAt(nodes, sticky).text.startsWith('position: sticky;'));
  });

  test(`is:global, a <script> and the frontmatter go to their own code (${name})`, () => {
    const nodes = treeOf(source);
    const global = places.markupPlace(nodes, source, placeOf('margin: 0; }'));
    assert.equal(global.tag, 'block');
    assert.equal(shownAt(nodes, global).node.props?.['is:global'] !== undefined, true, 'the is:global block');
    assert.ok(shownAt(nodes, global).text.startsWith('margin: 0; }'));

    const equals = places.markupPlace(nodes, source, placeOf('=='));
    assert.equal(equals.tag, 'block');
    const script = shownAt(nodes, equals);
    assert.equal(script.node.name, 'script');
    assert.ok(script.text.startsWith('== null'), `the cursor is on the operator (${JSON.stringify(script.text)})`);

    const frontmatter = places.markupPlace(nodes, source, { ...placeOf('var shout'), endLine: 3, endColumn: 9 });
    assert.deepEqual(frontmatter, { tag: 'frontmatter', line: 2, lineLast: 2, column: 1 }, 'the line after the fence is the frontmatter’s first');
  });

  test(`markup is an element; the tag itself, a line past the end and a column past a line stay in bounds (${name})`, () => {
    const nodes = treeOf(source);
    const heading = places.markupPlace(nodes, source, placeOf('<h2>'));
    assert.equal(heading.tag, 'element');
    assert.equal(nodeAt(nodes, heading.trail).name, 'h2');

    const tag = places.markupPlace(nodes, source, placeOf('<style is:global>'));
    assert.equal(tag.tag, 'element', 'on the opening tag the block is selected, not its code');
    assert.equal(nodeAt(nodes, tag.trail).name, 'style');

    const blank = places.markupPlace(nodes, source, { line: placeOf('<script>').line - 1, column: 1 });
    assert.deepEqual(blank, { tag: 'element', trail: undefined }, 'a blank line between blocks holds nothing');

    const past = places.markupPlace(nodes, source, { line: LINES.length + 40, column: 3 });
    assert.deepEqual(past, { tag: 'element', trail: undefined }, 'a line past the end holds nothing');

    const wide = places.markupPlace(nodes, source, { line: placeOf('margin: 0;', 2).line, column: 999 });
    assert.equal(wide.tag, 'block', 'a column past the line is its end, still in the block');
    const shown = shownAt(nodes, wide);
    assert.equal(shown.text, '', 'the cursor is at the line’s end');
    assert.equal(shown.view.text.split('\n')[shown.shown.line - 1].trim(), 'margin: 0;');

    const zero = places.markupPlace(nodes, source, { line: 0, column: 0 });
    assert.equal(zero.tag, 'element', 'line 0 is read as the first line, the frontmatter’s fence');
  });
}

test('a place counts in the line’s text: columns clamp, CRLF ends are not text, lines past the end are the end', () => {
  const source = 'ab\r\ncd\nef';
  assert.equal(places.offsetOfPlace(source, 1, 1), 0);
  assert.equal(places.offsetOfPlace(source, 1, 99), 2, 'before the \\r\\n');
  assert.equal(places.offsetOfPlace(source, 2, 2), 5);
  assert.equal(places.offsetOfPlace(source, 2, undefined), 4, 'no column is the line’s start');
  assert.equal(places.offsetOfPlace(source, 3, 99), source.length);
  assert.equal(places.offsetOfPlace(source, 9, 1), source.length, 'a line past the end');
  assert.equal(places.offsetOfPlace(source, 1, -4), 0, 'a column before the line is its start');
  assert.equal(places.offsetOfPlace('', 1, 5), 0);
});

test('the frontmatter is read between its fences, or not at all', () => {
  assert.deepEqual(places.frontmatterBody('---\nconst a = 1;\n---\n<p/>'), { from: 4, to: 17 });
  assert.deepEqual(places.frontmatterBody('---\r\nconst a = 1;\r\n---\r\n<p/>'), { from: 5, to: 19 });
  assert.deepEqual(places.frontmatterBody('---\n---\n'), { from: 4, to: 4 }, 'an empty frontmatter');
  assert.equal(places.frontmatterBody('<p>---</p>'), undefined, 'no fence');
  assert.equal(places.frontmatterBody('---\nconst a = 1;\n'), undefined, 'an unclosed fence');
  assert.equal(places.frontmatterBody('\n---\n---\n'), undefined, 'a fence not at the start');
  assert.equal(places.frontmatterBody('---\nconst a = "---";\n---\n').to, 'const a = "---";\n'.length + 4, 'a `---` inside a line is not the fence');
});

test('the code window’s place follows the shown text: a dedented block, tabs for spaces, a missing line', () => {
  const inner = '\n    .a {\n      color: red;\n    }\n';
  const view = places.openCodeView(inner, { extent: 'block', classify: places.codeLineClassifier('css') });
  const at = places.placeAtOffset(inner, inner.indexOf('red'));
  assert.deepEqual(at, { line: 3, column: 14 });
  const shown = places.codeViewPlace(view, at.line, at.column);
  assert.equal(view.text.split('\n')[shown.line - 1].slice(shown.column - 1), 'red;');
  const past = places.codeViewPlace(view, 99, 1);
  assert.ok(past.line >= 1, 'a line past the block is its last');
  assert.deepEqual(places.placeAtOffset('a\nb', 99), { line: 2, column: 2 }, 'an offset past the text is its end');
});

test('a measured address is the page that serves it, in every form, or none', () => {
  const pages = [
    { route: '/', file: 'src/pages/index.astro' },
    { route: '/404', file: 'src/pages/404.astro' },
    { route: '/about', file: 'src/pages/about.astro' },
    { route: '/example-components', file: 'src/pages/example-components/index.astro' },
    { route: '/blog/[slug]', file: 'src/pages/blog/[slug].astro' },
    { route: '/blog/featured', file: 'src/pages/blog/featured.astro' },
    { route: '/docs/[...path]', file: 'src/pages/docs/[...path].astro' },
    { route: '/shop/[category]/[item]', file: 'src/pages/shop/[category]/[item].astro' },
    { route: '/café', file: 'src/pages/café.astro' },
  ];
  const fileOf = (address) => places.pageOfAddress(address, pages)?.file;
  // Lighthouse CI on a built site names the built files.
  assert.equal(fileOf('/index.html'), 'src/pages/index.astro');
  assert.equal(fileOf('/404.html'), 'src/pages/404.astro');
  assert.equal(fileOf('/example-components/index.html'), 'src/pages/example-components/index.astro');
  assert.equal(fileOf('/about.html'), 'src/pages/about.astro');
  assert.equal(fileOf('/about/index.htm'), 'src/pages/about.astro');
  // URLs on any host and port, with slashes, queries and hashes.
  assert.equal(fileOf('http://localhost:4321/'), 'src/pages/index.astro');
  assert.equal(fileOf('http://localhost:61234/index.html'), 'src/pages/index.astro');
  assert.equal(fileOf('https://example.com/about/'), 'src/pages/about.astro');
  assert.equal(fileOf('http://127.0.0.1:9000/about?utm=1#team'), 'src/pages/about.astro');
  assert.equal(fileOf('/about/?q=1'), 'src/pages/about.astro');
  assert.equal(fileOf('about'), 'src/pages/about.astro', 'a path without its leading slash');
  assert.equal(fileOf('//about//'), 'src/pages/about.astro', 'doubled slashes');
  assert.equal(fileOf('/caf%C3%A9/'), 'src/pages/café.astro', 'percent-encoded');
  assert.equal(fileOf('/ABOUT'), undefined, 'routes are case-sensitive, as the site serves them');
  // Templates: a literal page first, then the most specific template; a rest parameter last.
  assert.equal(fileOf('/blog/featured/index.html'), 'src/pages/blog/featured.astro');
  assert.equal(fileOf('/blog/hello-world/'), 'src/pages/blog/[slug].astro');
  assert.equal(fileOf('/blog/a/b'), undefined, 'one segment per parameter');
  assert.equal(fileOf('/docs/guide/install.html'), 'src/pages/docs/[...path].astro');
  assert.equal(fileOf('/docs'), 'src/pages/docs/[...path].astro', 'a rest parameter may be empty');
  assert.equal(fileOf('/shop/shoes/boot'), 'src/pages/shop/[category]/[item].astro');
  assert.equal(fileOf('/shop/shoes'), undefined);
  // Addresses that name no page of the project.
  assert.equal(fileOf('/gone/index.html'), undefined);
  assert.equal(fileOf(''), undefined);
  assert.equal(fileOf('   '), undefined);
  assert.equal(fileOf('file:///Users/me/site/dist/index.html'), undefined, 'a file address is not a served page');
  assert.equal(fileOf('data:text/html,hi'), undefined);
  assert.equal(fileOf('http://['), undefined, 'a broken URL');
  assert.equal(fileOf('/%E0%A4%A'), undefined, 'a broken escape stays as written and matches nothing');
  assert.equal(places.pageOfAddress('/', []), undefined, 'a project with no pages');
  assert.equal(places.routeOfAddress('/index.html'), '/');
  assert.equal(places.routeOfAddress('?only=query'), '/');
});

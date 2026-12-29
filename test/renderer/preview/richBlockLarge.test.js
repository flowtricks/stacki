// Goal: the rich text editors' block functions (shared/page/richBlockDom.ts) work on content of any size, as AGENTS.md
// rule 11 asks: no walk stops at a fixed count of nodes or a fixed depth, and none asserts on one. Each test builds
// content well past the bounds the file used to have (20,000 nodes, 64 levels) and checks both that every part of it is
// handled and that the work stays fast.
// Method: JSDOM, content built as markup strings, and the shared functions called as both editors call them. Timings
// are generous (a few seconds) so a slow machine passes while a quadratic walk still fails.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const loadRenderer = require('../../helpers/rendererModule');
const { measureSpeedFactor } = loadRenderer('test/helpers/scaleFixtures.ts');
// The bound on the reference machine, scaled by how much slower this one runs a fixed workload (scaleFixtures.ts).
const msBound = (referenceMs) => Math.round(referenceMs * measureSpeedFactor());

const dom = new JSDOM('<!doctype html><body><div id="host"></div></body>');
const { window } = dom;
for (const name of ['Node', 'Element', 'HTMLElement', 'Text']) {
  global[name] = window[name];
}
global.window = window;
global.document = window.document;
const rich = loadRenderer('shared/page/richBlockDom.ts');

const timed = (run) => {
  const started = performance.now();
  const result = run();
  return { result, ms: performance.now() - started };
};

test('empty blocks at the end go in one pass, however many there are', () => {
  const words = Array.from({ length: 60_000 }, (_, index) => `<p>line ${index}</p>`).join('');
  const empty = '<p><br></p>\n<p>&nbsp;</p><h2 class="x"> </h2><pre></pre><blockquote><br/></blockquote>'.repeat(12_000);
  const { result, ms } = timed(() => rich.withoutTrailingEmptyBlocks(words + empty));
  assert.equal(result, words);
  assert.ok(ms < msBound(3_000), `took ${ms} ms`);
});

test('only empty blocks at the very end go: words, mismatched tags and a block between stay', () => {
  const same = ['<p>a<br></p>', '<p></h2>', '<p>a</p><p></p><p>b</p>', 'words', '', '<p>a</p>x', '<pre>\n</pre >'];
  for (const html of same) {
    assert.equal(rich.withoutTrailingEmptyBlocks(html), html, html);
  }
  assert.equal(rich.withoutTrailingEmptyBlocks('<p>a</p>  <p class="c">&nbsp;<br> </p>\n'), '<p>a</p>');
  assert.equal(rich.withoutTrailingEmptyBlocks('<p></p><p></p>'), '');
});

test('content with more than 20,000 blocks is tidied whole', () => {
  // Parsed inside one element: parse5 8.1.1, which JSDOM parses with, takes the outermost blocks of a parsed text off one
  // at a time from the end, and JSDOM counts all the blocks before each (50,000 took minutes, 490 s on a macOS runner).
  const parsed = window.document.createElement('div');
  parsed.innerHTML = `<div>${Array.from({ length: 50_000 }, (_, index) => `<p>w${index}</p>`).join('')}</div>`;
  const root = parsed.firstElementChild;
  // The HTML parser already moves a list out of a paragraph; nest lists by hand, as the browser's commands do. Only a
  // few: JSDOM moves a sibling in time proportional to the siblings, which the browser does not.
  const paragraphs = Array.from(root.querySelectorAll('p'));
  for (const paragraph of [paragraphs[0], paragraphs[25_000], paragraphs[49_999]]) {
    const list = window.document.createElement('ul');
    list.innerHTML = '<li>x</li>';
    paragraph.append(list);
  }
  assert.equal(root.querySelectorAll('p > ul').length, 3);
  const { ms } = timed(() => rich.tidyRichContent(root));
  assert.equal(root.querySelectorAll('p > ul').length, 0, 'every nested list moved out, the last block as the first');
  assert.equal(root.querySelectorAll('ul').length, 3);
  assert.equal(root.querySelectorAll('p').length, 50_000);
  assert.ok(ms < msBound(5_000), `took ${ms} ms`);
});

test('a paragraph of more than 20,000 runs of words has every non-breaking space read', () => {
  const root = window.document.createElement('div');
  const paragraph = window.document.createElement('p');
  for (let index = 0; index < 50_000; index += 1) {
    const bold = window.document.createElement('strong');
    bold.textContent = `a b${index}`;
    paragraph.append(bold);
  }
  root.append(paragraph);
  const { ms } = timed(() => rich.withoutTypingResidue(root, '<p>a</p>'));
  assert.ok(!root.textContent.includes(' '), 'the last run is read as the first');
  assert.ok(ms < msBound(5_000), `took ${ms} ms`);
});

test('a block goes in beside a caret nested 200 levels deep', () => {
  const host = window.document.getElementById('host');
  host.innerHTML = `<p>${'<span>'.repeat(200)}deep${'</span>'.repeat(200)}</p>`;
  let text = host.firstChild;
  for (let depth = 0; depth < 201; depth += 1) {
    text = text.firstChild;
  }
  assert.equal(text.data, 'deep');
  const range = window.document.createRange();
  range.setStart(text, 4);
  range.collapse(true);
  rich.insertRichBlocks(host, range, [rich.richElement(window.document, 'hr')]);
  assert.equal(host.children[0].textContent, 'deep');
  assert.equal(host.children[1].tagName, 'HR');
});

test('splitting a block nested 200 levels deep keeps both halves', () => {
  const host = window.document.getElementById('host');
  host.innerHTML = `<p>${'<em>'.repeat(200)}onetwo${'</em>'.repeat(200)}</p>`;
  let text = host.firstChild;
  for (let depth = 0; depth < 201; depth += 1) {
    text = text.firstChild;
  }
  const range = window.document.createRange();
  range.setStart(text, 3);
  range.collapse(true);
  rich.insertRichBlocks(host, range, [rich.richElement(window.document, 'hr')]);
  assert.deepEqual(
    Array.from(host.children, (child) => [child.tagName, child.textContent]),
    [
      ['P', 'one'],
      ['HR', ''],
      ['P', 'two'],
    ],
  );
});

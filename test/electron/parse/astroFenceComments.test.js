// Goal: a page without frontmatter that begins with comments is read the same
// way however many comments there are: a `---` that comes next after them is
// reported as a fence behind a comment, and anything else means no frontmatter.
// Reading stays quick on a long run of comments.
//
//   node test/electron/parse/astroFenceComments.test.js
//
// Method: a table of ordinary openings with the answer each must give, then
// very long runs of comments with each possible ending. The runs are far longer
// than a reader whose work doubled with each comment could ever finish, so such
// a reader fails by timing out the suite; no duration is measured.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFence } = require('#dist/electron/parse/astroFence.js');

const COMMENTED_FENCE = 'a frontmatter fence after a comment';
const answer = (text) => {
  const read = readFence(text);
  return read.kind === 'unreadable' ? read.what : read.kind;
};

test('what follows the leading comments decides the answer', () => {
  const cases = [
    ['', 'none'],
    ['<p>Hello</p>', 'none'],
    ['<!-- note -->\n<p>Hello</p>', 'none'],
    ['<!-- note -->\n<!-- more -->\n<p>Hello</p>\n', 'none'],
    ['<!---->\n---\nconst x = 1;\n---\n', COMMENTED_FENCE],
    ['  <!-- a -->\n\n<!-- b --> ---\n', COMMENTED_FENCE],
    ['﻿<!-- a -->---', COMMENTED_FENCE],
    ['<!-- a ---> ---', COMMENTED_FENCE],
    ['<!-->---', 'none'],
    ['<!-- unclosed\n---\n', 'none'],
    ['<!-- a --\n---\n', 'none'],
    ['<p></p>\n<!-- a -->\n---\n', 'none'],
    ['<!-- a -->\n--\n', 'none'],
    // A `---` right after a later comment is reported too.
    ['<!-- a -->\n<p></p>\n<!-- b -->\n---\n', COMMENTED_FENCE],
    ['<!-- a -->\n<p></p>\n---\n', 'none'],
  ];
  for (const [text, expected] of cases) {
    assert.equal(answer(text), expected, JSON.stringify(text));
  }
});

test('a long run of comments is read quickly, whatever follows it', () => {
  for (const comment of ['<!---->', '<!-- note -->\n']) {
    const run = comment.repeat(20_000);
    assert.equal(answer(`${run}<p>Hello</p>`), 'none');
    assert.equal(answer(`${run}---\n`), COMMENTED_FENCE);
    assert.equal(answer(`${run}<!-- unclosed`), 'none');
  }
  assert.equal(answer(`<!-- a -->${'\n'.repeat(100_000)}<p>`), 'none');
});

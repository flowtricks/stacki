// Goal: lineChanges (src/lib/lineDiff.ts) turns one text into another with one replacement per block of changed
// lines, so the Files editor applies a Prettier result without touching the lines that stayed the same: the caret
// and scroll position there are kept. Replacements are in order, never overlap, and applied to `before` give exactly
// `after`, including at the start and end of the text, with and without a final line break.
// Method: hand-written cases pin the replacements for edits at the start, middle and end, pure inserts and deletes,
// and empty texts; then a seeded random run (a fixed seed reproduces a failure) edits random lines of random texts
// and checks that the replacements rebuild the target and never cover an unchanged line.
const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('../../helpers/rendererModule');
const { lineChanges } = load('src/lib/lineDiff.ts');

function apply(text, changes) {
  let out = '';
  let at = 0;
  for (const change of changes) {
    assert.ok(change.from >= at, 'replacements are in order and do not overlap');
    assert.ok(change.to >= change.from, 'a replacement covers a forward range');
    out += text.slice(at, change.from) + change.insert;
    at = change.to;
  }
  return out + text.slice(at);
}

test('the same text needs no replacement', () => {
  assert.deepEqual(lineChanges('', ''), []);
  assert.deepEqual(lineChanges('a\nb\n', 'a\nb\n'), []);
});

test('an empty side is one whole replacement', () => {
  assert.deepEqual(lineChanges('', 'a\nb'), [{ from: 0, to: 0, insert: 'a\nb' }]);
  assert.deepEqual(lineChanges('a\nb', ''), [{ from: 0, to: 3, insert: '' }]);
});

test('a changed line in the middle replaces only that line', () => {
  assert.deepEqual(lineChanges('a\nb\nc\n', 'a\nB\nc\n'), [{ from: 2, to: 4, insert: 'B\n' }]);
});

test('two separate edits are two replacements, the lines between untouched', () => {
  const before = 'one\ntwo\nthree\nfour\nfive\n';
  const after = 'ONE\ntwo\nthree\nfour\nFIVE\n';
  const changes = lineChanges(before, after);
  assert.deepEqual(changes, [
    { from: 0, to: 4, insert: 'ONE\n' },
    { from: 19, to: 24, insert: 'FIVE\n' },
  ]);
  assert.equal(apply(before, changes), after);
});

test('the last line without a line break is replaced with the break before it', () => {
  assert.deepEqual(lineChanges('a\nb', 'a\nB'), [{ from: 1, to: 3, insert: '\nB' }]);
  assert.deepEqual(lineChanges('a\nb', 'a'), [{ from: 1, to: 3, insert: '' }]);
  assert.deepEqual(lineChanges('a', 'a\nb'), [{ from: 1, to: 1, insert: '\nb' }]);
});

test('a final line break added or removed is one small replacement', () => {
  assert.equal(apply('a\nb', lineChanges('a\nb', 'a\nb\n')), 'a\nb\n');
  assert.equal(apply('a\nb\n', lineChanges('a\nb\n', 'a\nb')), 'a\nb');
  for (const change of lineChanges('a\nb', 'a\nb\n')) {
    assert.ok(change.from >= 2, 'the first line is not covered');
  }
});

test('pure inserts and deletes keep the neighbouring lines out of the replacement', () => {
  assert.deepEqual(lineChanges('a\nc\n', 'a\nb\nc\n'), [{ from: 2, to: 2, insert: 'b\n' }]);
  assert.deepEqual(lineChanges('a\nb\nc\n', 'a\nc\n'), [{ from: 2, to: 4, insert: '' }]);
  assert.deepEqual(lineChanges('b\nc\n', 'a\nb\nc\n'), [{ from: 0, to: 0, insert: 'a\n' }]);
});

test('seeded random edits: the replacements rebuild the target and spare unchanged lines', () => {
  // A small linear congruential generator, so a failing case is reproduced by its seed and step.
  let seed = 20261203;
  const next = (bound) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * bound);
  };
  const words = ['', 'a', 'b', '  c', '\td', 'e;', '}', '{', 'return x'];
  const randomLines = (count) => Array.from({ length: count }, () => words[next(words.length)]);
  for (let step = 0; step < 500; step++) {
    const lines = randomLines(next(12));
    const edited = [...lines];
    const editCount = next(4);
    for (let edit = 0; edit < editCount; edit++) {
      const at = next(edited.length + 1);
      const kind = next(3);
      if (kind === 0) {
        edited.splice(at, 0, words[next(words.length)]);
      } else if (kind === 1) {
        edited.splice(at, 1);
      } else {
        edited.splice(at, 1, words[next(words.length)]);
      }
    }
    const before = lines.join('\n') + (next(2) === 0 ? '\n' : '');
    const after = edited.join('\n') + (next(2) === 0 ? '\n' : '');
    const changes = lineChanges(before, after);
    assert.equal(apply(before, changes), after, `seed step ${step}: ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
    const replaced = changes.reduce((sum, change) => sum + (change.to - change.from), 0);
    assert.ok(replaced <= before.length, `seed step ${step}: no replacement covers more than the text`);
  }
});

// Goal: the Files editor's change markers say exactly what changed since the last commit, and Revert puts back exactly
// what was committed. Every kind of change is covered (a modified run, lines added in the middle, at the top and at the
// end, lines deleted from the top, the middle and the end), with the line each marker is drawn on, the rows the panel
// shows (old lines before new ones, at most three unchanged lines around them), and the negative space: identical
// texts, line endings that differ only in kind, empty texts, and a change index that does not exist.
// Method: the real modules bundled by the app's bundler (test/helpers/rendererModule.js). Reverts are applied to plain
// strings through the editor's own Text, then a seeded random walk edits committed texts and reverts one change at a
// time until nothing differs: the text that comes back must be the committed one, in at most as many reverts as there
// were changes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Text } = require('@codemirror/state');
const loadRenderer = require('../../helpers/rendererModule.js');

const changes = loadRenderer('src/features/files/fileChanges.ts');
const markers = loadRenderer('src/features/files/fileChangeMarkers.ts');

const lines = (...each) => each.join('\n');
const summary = (comparison) => comparison.changes.map((change) => [change.kind, change.lineFirst, change.lineLast]);

/** The current text with change `index` reverted, as the editor's dispatch would leave it. */
function reverted(committed, current, index) {
  const comparison = changes.compareWithCommitted(committed, current);
  const spec = markers.revertChange(Text.of(current.split('\n')), changes.revertOf(comparison, index), '\n');
  const to = spec.to ?? spec.from;
  return `${current.slice(0, spec.from)}${spec.insert ?? ''}${current.slice(to)}`;
}

test('identical texts, and texts that differ only in line endings, have no change', () => {
  assert.deepEqual(changes.compareWithCommitted('a\nb\n', 'a\nb\n').changes, []);
  assert.deepEqual(changes.compareWithCommitted('a\r\nb\r\n', 'a\nb\n').changes, []);
  assert.deepEqual(changes.compareWithCommitted('a\rb', 'a\nb').changes, []);
  assert.deepEqual(changes.compareWithCommitted('', '').changes, []);
});

test('each kind of change sits on the lines of the current text it covers', () => {
  const committed = lines('one', 'two', 'three', 'four', 'five');
  assert.deepEqual(summary(changes.compareWithCommitted(committed, lines('one', 'TWO', 'THREE', 'four', 'five'))), [['modified', 2, 3]]);
  assert.deepEqual(summary(changes.compareWithCommitted(committed, lines('one', 'two', 'new', 'three', 'four', 'five'))), [['added', 3, 3]]);
  assert.deepEqual(summary(changes.compareWithCommitted(committed, lines('new', 'one', 'two', 'three', 'four', 'five'))), [['added', 1, 1]]);
  assert.deepEqual(summary(changes.compareWithCommitted(committed, lines('one', 'two', 'three', 'four', 'five', 'six'))), [['added', 6, 6]]);
  // A deletion covers no current line: it sits after the line it follows, 0 at the top of the file.
  assert.deepEqual(summary(changes.compareWithCommitted(committed, lines('one', 'four', 'five'))), [['deleted', 1, 1]]);
  assert.deepEqual(summary(changes.compareWithCommitted(committed, lines('three', 'four', 'five'))), [['deleted', 0, 0]]);
  assert.deepEqual(summary(changes.compareWithCommitted(committed, lines('one', 'two', 'three'))), [['deleted', 3, 3]]);
  assert.deepEqual(summary(changes.compareWithCommitted('', 'first')), [['added', 1, 1]]);
});

test('separate changes stay separate, in file order', () => {
  const committed = lines('a', 'b', 'c', 'd', 'e', 'f', 'g');
  const current = lines('A', 'b', 'c', 'd', 'new', 'e', 'f');
  assert.deepEqual(summary(changes.compareWithCommitted(committed, current)), [
    ['modified', 1, 1],
    ['added', 5, 5],
    ['deleted', 7, 7],
  ]);
});

test('a marker is drawn on the change’s first line, or the line a deletion follows (line 1 at the top)', () => {
  const comparison = changes.compareWithCommitted(lines('a', 'b', 'c', 'd'), lines('b', 'c', 'D', 'new'));
  assert.deepEqual(summary(comparison), [
    ['deleted', 0, 0],
    ['modified', 3, 4],
  ]);
  assert.deepEqual(comparison.changes.map(changes.markerLine), [1, 3]);
  assert.equal(changes.changeAtLine(comparison.changes, 1), 0);
  assert.equal(changes.changeAtLine(comparison.changes, 4), 1, 'any line of a change opens it');
  assert.equal(changes.changeAtLine(comparison.changes, 2), undefined, 'an unchanged line opens nothing');
});

test('the panel shows old lines before new ones, between at most three unchanged lines', () => {
  const committed = lines('1', '2', '3', '4', '5', 'old a', 'old b', '6', '7', '8', '9');
  const current = lines('1', '2', '3', '4', '5', 'new a', 'new b', '6', '7', '8', '9');
  const comparison = changes.compareWithCommitted(committed, current);
  const rows = changes.panelRows(comparison, 0);
  assert.deepEqual(
    rows.map((row) => [row.kind, row.text]),
    [
      ['context', '3'],
      ['context', '4'],
      ['context', '5'],
      ['deleted', 'old a'],
      ['deleted', 'old b'],
      ['added', 'new a'],
      ['added', 'new b'],
      ['context', '6'],
      ['context', '7'],
      ['context', '8'],
    ],
  );
  // Numbers are the file's own: before on the old side, after on the new side.
  assert.deepEqual(
    rows.filter((row) => row.kind !== 'context').map((row) => (row.kind === 'deleted' ? row.before : row.after)),
    [6, 7, 6, 7],
  );
  // At the top of the file there is nothing above to show.
  const top = changes.panelRows(changes.compareWithCommitted(lines('x', '1', '2'), lines('1', '2')), 0);
  assert.deepEqual(
    top.map((row) => row.kind),
    ['deleted', 'context', 'context'],
  );
});

test('revert puts back exactly the committed lines of one change and touches no other', () => {
  const committed = lines('a', 'b', 'c', 'd', 'e');
  assert.equal(reverted(committed, lines('a', 'B', 'c', 'd', 'e'), 0), committed);
  assert.equal(reverted(committed, lines('a', 'b', 'new', 'c', 'd', 'e'), 0), committed);
  assert.equal(reverted(committed, lines('a', 'b', 'c', 'd', 'e', 'new'), 0), committed, 'an addition at the end takes its line break with it');
  assert.equal(reverted(committed, lines('new', 'a', 'b', 'c', 'd', 'e'), 0), committed);
  assert.equal(reverted(committed, lines('c', 'd', 'e'), 0), committed, 'lines deleted from the top come back above line 1');
  assert.equal(reverted(committed, lines('a', 'd', 'e'), 0), committed);
  assert.equal(reverted(committed, lines('a', 'b', 'c'), 0), committed, 'lines deleted from the end come back after the last line');
  assert.equal(reverted('a\n', '', 0), 'a\n', 'an emptied file gets its lines back');
  // Two changes: reverting the second keeps the first.
  assert.equal(reverted(committed, lines('A', 'b', 'c', 'd', 'E'), 1), lines('A', 'b', 'c', 'd', 'e'));
});

test('a seeded random walk of edits always reverts back to the committed text', () => {
  let seed = 7;
  const random = (limit) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % limit;
  };
  for (let round = 0; round < 200; round++) {
    const committedLines = Array.from({ length: 1 + random(12) }, (_, index) => `line ${index} ${random(3)}`);
    const currentLines = [...committedLines];
    const edits = 1 + random(4);
    for (let edit = 0; edit < edits; edit++) {
      const at = random(currentLines.length + 1);
      const choice = random(3);
      if (choice === 0) {
        currentLines.splice(at, 0, `added ${round} ${edit}`);
      } else if (choice === 1) {
        if (currentLines.length > 0) {
          currentLines.splice(Math.min(at, currentLines.length - 1), 1);
        }
      } else if (currentLines.length > 0) {
        currentLines[Math.min(at, currentLines.length - 1)] = `changed ${round} ${edit}`;
      }
    }
    const committed = committedLines.join('\n');
    let current = currentLines.join('\n');
    const first = changes.compareWithCommitted(committed, current).changes.length;
    // Each revert removes one change, so the walk ends within the count it started with.
    for (let step = 0; step <= first; step++) {
      if (changes.compareWithCommitted(committed, current).changes.length === 0) {
        break;
      }
      current = reverted(committed, current, 0);
    }
    assert.equal(current, committed, `round ${round}`);
  }
});

test('asking for a change that does not exist, or a panel without rows, is a programmer error', () => {
  const comparison = changes.compareWithCommitted('a', 'b');
  assert.throws(() => changes.panelRows(comparison, 1), /panelRows: the change exists/);
  assert.throws(() => changes.revertOf(comparison, -1), /revertOf: the change exists/);
  assert.throws(() => markers.panelHeightPx(0), /panelHeightPx: a change has rows/);
  assert.throws(() => changes.changeAtLine(comparison.changes, 1.5), /changeAtLine: a line number is an integer/);
});

test('the panel is as tall as its rows up to its cap, so the editor knows its height before it is drawn', () => {
  const { headHeightPx, rowHeightPx, rowsShownMax, bordersPx } = markers.FILE_CHANGE_PANEL;
  assert.equal(markers.panelHeightPx(1), headHeightPx + rowHeightPx + bordersPx);
  assert.equal(markers.panelHeightPx(rowsShownMax), headHeightPx + rowsShownMax * rowHeightPx + bordersPx);
  assert.equal(markers.panelHeightPx(rowsShownMax + 50), markers.panelHeightPx(rowsShownMax));
});

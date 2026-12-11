// Goal: every table edit changes only what it names. A one-cell edit is a one-line diff; adding or
// removing a row touches that row's line (and, at the end of a file without a final line break,
// the line before it); column edits touch every row but keep each untouched cell's exact text.
// The file's conventions (delimiter, BOM, line ending, final line break, quote-all) survive, and
// an edit that names nothing, breaks a rule, or would break a limit is a problem, not a throw.
// Method: small literal files edited through editCsv and written with writeCsv, compared with the
// exact expected text; then a seeded model test applies random edit sequences to random files and
// checks the result against a plain array-of-arrays model and the line-level diff bound.
import assert from 'node:assert/strict';
import test from 'node:test';
import { editCsv, type CsvEdit } from '#dist/shared/properties/dataSources/csv/csvEdit.js';
import { parseCsv } from '#dist/shared/properties/dataSources/csv/csvParse.js';
import { writeCsv, newCsvText } from '#dist/shared/properties/dataSources/csv/csvWrite.js';
import { seededRandom, randomCsvValue } from '../../../../helpers/csvCorpus.ts';

const FIRST = { delimiter: 'detect', header: 'first-row' } as const;

function edited(
  text: string,
  edits: readonly CsvEdit[],
  options: { readonly delimiter: 'detect' | 'comma' | 'tab'; readonly header: 'first-row' | 'none' } = FIRST,
): string {
  const parsed = parseCsv(text, options);
  assert.ok(parsed.ok, 'the starting file parses');
  const result = editCsv(parsed.value, edits);
  assert.ok(result.ok, result.ok ? '' : result.error.message);
  return writeCsv(result.value);
}

function problemOf(text: string, edits: readonly CsvEdit[]): string {
  const parsed = parseCsv(text, FIRST);
  assert.ok(parsed.ok);
  const result = editCsv(parsed.value, edits);
  assert.equal(result.ok, false, 'the edit is refused');
  return result.ok ? '' : result.error.code;
}

test('one cell: only that cell changes, other cells keep their quotes', () => {
  const before = 'name,"role"\n"Ann","Lead"\nBob,Dev\n';
  assert.equal(edited(before, [{ kind: 'set-cell', row: 1, column: 1, value: 'Ops' }]), 'name,"role"\n"Ann","Lead"\nBob,Ops\n');
  assert.equal(edited(before, [{ kind: 'set-cell', row: 0, column: 0, value: 'A, B' }]), 'name,"role"\n"A, B","Lead"\nBob,Dev\n');
});

test('a new value is quoted only when it must be', () => {
  const cases: readonly (readonly [string, string])[] = [
    ['plain', 'plain'],
    ['has,comma', '"has,comma"'],
    ['has "quote"', '"has ""quote"""'],
    ['two\nlines', '"two\nlines"'],
    ['cr\ronly', '"cr\ronly"'],
    ['semi;colon', 'semi;colon'],
    ['=SUM(A1)', '=SUM(A1)'],
    ['  spaced  ', '  spaced  '],
  ];
  for (const [value, written] of cases) {
    assert.equal(edited('a,b\n1,2\n', [{ kind: 'set-cell', row: 0, column: 1, value }]), `a,b\n1,${written}\n`, value);
  }
  assert.equal(edited('a;b\n1;2\n', [{ kind: 'set-cell', row: 0, column: 1, value: 'x;y' }]), 'a;b\n1;"x;y"\n', 'the file delimiter decides');
  assert.equal(edited('a\tb\n1\t2\n', [{ kind: 'set-cell', row: 0, column: 1, value: 'x\ty' }]), 'a\tb\n1\t"x\ty"\n');
});

test('a quote-all file quotes new cells too', () => {
  assert.equal(edited('"a","b"\n"1","2"\n', [{ kind: 'set-cell', row: 0, column: 1, value: 'x' }]), '"a","b"\n"1","x"\n');
  assert.equal(edited('"a","b"\n"1","2"\n', [{ kind: 'insert-row', at: 1, values: ['3', ''] }]), '"a","b"\n"1","2"\n"3",""\n');
});

test('BOM, CRLF and a missing final line break survive every edit', () => {
  const before = '﻿a,b\r\n1,2\r\n3,4';
  assert.equal(edited(before, [{ kind: 'set-cell', row: 0, column: 0, value: 'x' }]), '﻿a,b\r\nx,2\r\n3,4');
  assert.equal(edited(before, [{ kind: 'insert-row', at: 2, values: ['5', '6'] }]), '﻿a,b\r\n1,2\r\n3,4\r\n5,6');
  assert.equal(edited(before, [{ kind: 'remove-row', row: 1 }]), '﻿a,b\r\n1,2');
  assert.equal(edited('a\r1\r', [{ kind: 'insert-row', at: 0, values: ['0'] }]), 'a\r0\r1\r');
});

test('rows: insert, remove and move touch only their lines', () => {
  const before = 'n\n1\n2\n3\n';
  assert.equal(edited(before, [{ kind: 'insert-row', at: 0, values: ['0'] }]), 'n\n0\n1\n2\n3\n');
  assert.equal(edited(before, [{ kind: 'insert-row', at: 3, values: ['4'] }]), 'n\n1\n2\n3\n4\n');
  assert.equal(edited(before, [{ kind: 'remove-row', row: 1 }]), 'n\n1\n3\n');
  assert.equal(edited(before, [{ kind: 'move-row', from: 0, to: 2 }]), 'n\n2\n3\n1\n');
  assert.equal(edited(before, [{ kind: 'move-row', from: 2, to: 0 }]), 'n\n3\n1\n2\n');
  assert.equal(edited('n\n1\n\n\n', [{ kind: 'insert-row', at: 1, values: ['2'] }]), 'n\n1\n2\n\n\n', 'trailing blank lines stay last');
  assert.equal(edited('n\n', [{ kind: 'insert-row', at: 0, values: ['1'] }]), 'n\n1\n');
  assert.equal(edited('n', [{ kind: 'insert-row', at: 0, values: ['1'] }]), 'n\n1', 'header-only file without a final line break');
  assert.equal(edited('n\n', [{ kind: 'insert-row', at: 0, values: [''] }]), 'n\n""\n', 'an empty one-column row is written so it stays a row');
  assert.equal(edited('a,b\n"multi\nline",x\ny,z\n', [{ kind: 'move-row', from: 0, to: 1 }]), 'a,b\ny,z\n"multi\nline",x\n');
});

test('columns: insert, remove, rename and move keep untouched cells exact', () => {
  const before = 'a,"b"\n1,"two"\n3\n';
  assert.equal(edited(before, [{ kind: 'insert-column', at: 1, name: 'mid', fill: '' }]), 'a,mid,"b"\n1,,"two"\n3,\n');
  assert.equal(edited(before, [{ kind: 'insert-column', at: 2, name: 'end', fill: 'x' }]), 'a,"b",end\n1,"two",x\n3,,x\n', 'a short row is padded');
  assert.equal(edited(before, [{ kind: 'remove-column', column: 1 }]), 'a\n1\n3\n');
  assert.equal(edited(before, [{ kind: 'remove-column', column: 0 }]), '"b"\n"two"\n""\n', 'a row left with nothing keeps an empty cell');
  assert.equal(edited(before, [{ kind: 'rename-column', column: 0, name: '  first, name ' }]), '"first, name","b"\n1,"two"\n3\n');
  assert.equal(edited(before, [{ kind: 'move-column', from: 1, to: 0 }]), '"b",a\n"two",1\n,3\n');
  assert.equal(edited('', [{ kind: 'insert-column', at: 0, name: 'title', fill: '' }]), 'title', 'the first column of an empty file is its header');
  assert.equal(
    edited('', [
      { kind: 'insert-column', at: 0, name: 'title', fill: '' },
      { kind: 'insert-row', at: 0, values: ['Hello'] },
    ]),
    'title\nHello',
  );
});

test('a file without a header row: columns by place, no renames', () => {
  assert.equal(edited('1,2\n3,4\n', [{ kind: 'insert-column', at: 0, name: 'ignored', fill: '0' }], { delimiter: 'comma', header: 'none' }), '0,1,2\n0,3,4\n');
  const parsed = parseCsv('1,2\n', { delimiter: 'comma', header: 'none' });
  assert.ok(parsed.ok);
  const renamed = editCsv(parsed.value, [{ kind: 'rename-column', column: 0, name: 'x' }]);
  assert.equal(renamed.ok ? '' : renamed.error.code, 'edit-no-header');
});

test('a batch applies in order, each edit seeing the ones before', () => {
  assert.equal(
    edited('n\n1\n2\n', [
      { kind: 'remove-row', row: 0 },
      { kind: 'set-cell', row: 0, column: 0, value: 'was two' },
    ]),
    'n\nwas two\n',
  );
});

test('refused edits name why, and leave nothing half done', () => {
  const text = 'a,b\n1,2\n';
  assert.equal(problemOf(text, [{ kind: 'set-cell', row: 5, column: 0, value: 'x' }]), 'edit-row-missing');
  assert.equal(problemOf(text, [{ kind: 'set-cell', row: -1, column: 0, value: 'x' }]), 'edit-row-missing');
  assert.equal(problemOf(text, [{ kind: 'set-cell', row: 0, column: 2, value: 'x' }]), 'edit-column-missing');
  assert.equal(problemOf(text, [{ kind: 'set-cell', row: 0, column: 0.5, value: 'x' }]), 'edit-column-missing');
  assert.equal(problemOf(text, [{ kind: 'insert-row', at: 0, values: ['1'] }]), 'edit-cells-count');
  assert.equal(problemOf(text, [{ kind: 'insert-row', at: 2, values: ['1', '2'] }]), 'edit-row-missing');
  assert.equal(problemOf(text, [{ kind: 'remove-row', row: 1 }]), 'edit-row-missing');
  assert.equal(problemOf(text, [{ kind: 'move-row', from: 0, to: 1 }]), 'edit-row-missing');
  assert.equal(problemOf(text, [{ kind: 'insert-column', at: 3, name: 'c', fill: '' }]), 'edit-column-missing');
  assert.equal(problemOf(text, [{ kind: 'insert-column', at: 0, name: ' ', fill: '' }]), 'edit-column-name-empty');
  assert.equal(problemOf(text, [{ kind: 'insert-column', at: 0, name: 'b', fill: '' }]), 'edit-column-name-taken');
  assert.equal(problemOf(text, [{ kind: 'rename-column', column: 0, name: 'b' }]), 'edit-column-name-taken');
  assert.equal(problemOf(text, [{ kind: 'rename-column', column: 0, name: '' }]), 'edit-column-name-empty');
  assert.equal(problemOf('a\n1\n', [{ kind: 'remove-column', column: 0 }]), 'edit-last-column');
  assert.equal(problemOf(text, [{ kind: 'move-column', from: 0, to: 2 }]), 'edit-column-missing');
  // Renaming a column to its own name is allowed.
  assert.equal(edited(text, [{ kind: 'rename-column', column: 1, name: 'b' }]), text);
});

test('no limit on write: long cells, a 301st column, a 20,001st row and a huge batch all save and read back', () => {
  const long = 'x'.repeat(50_000);
  assert.equal(edited('a\n1\n', [{ kind: 'set-cell', row: 0, column: 0, value: long }]), `a\n${long}\n`);
  const names = Array.from({ length: 300 }, (_, index) => `c${index}`);
  const wide = parseCsv(`${names.join(',')}\n`, { delimiter: 'comma', header: 'first-row' });
  assert.ok(wide.ok);
  const wider = editCsv(wide.value, [{ kind: 'insert-column', at: 300, name: 'more', fill: '' }]);
  assert.ok(wider.ok);
  assert.equal(writeCsv(wider.value), `${names.join(',')},more\n`);
  const full = parseCsv(`n\n${'1\n'.repeat(20_000)}`, FIRST);
  assert.ok(full.ok);
  const extra = editCsv(full.value, [{ kind: 'insert-row', at: 20_000, values: ['last'] }]);
  assert.ok(extra.ok);
  assert.equal(extra.value.rows.length, 20_001);
  const every = Array.from({ length: 20_000 }, (_, row) => ({ kind: 'set-cell', row, column: 0, value: `r${row}` }) as const);
  const many = editCsv(full.value, every);
  assert.ok(many.ok);
  assert.equal(writeCsv(many.value), `n\n${every.map((edit) => edit.value).join('\n')}\n`);
});

test('a run of removals names each row among those left by the ones before it', () => {
  const removals = [0, 1, 1].map((row) => ({ kind: 'remove-row', row }) as const);
  assert.equal(edited('n\na\nb\nc\nd\ne\n', removals), 'n\nb\ne\n');
  assert.equal(problemOf('n\na\n', [...removals]), 'edit-row-missing');
});

// Added plus removed lines between two texts, by longest common subsequence on lines.
function changedLines(before: string, after: string): number {
  const left = before.split('\n');
  const right = after.split('\n');
  const width = right.length + 1;
  const table = new Int32Array((left.length + 1) * width);
  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        left[i] === right[j] ? (table[(i + 1) * width + j + 1] ?? 0) + 1 : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  const common = table[0] ?? 0;
  return left.length - common + (right.length - common);
}

test('model: random edits on random files match a plain table and stay minimal (seeded)', () => {
  const random = seededRandom(424242);
  const pick = (count: number): number => Math.floor(random() * count);
  for (let round = 0; round < 400; round += 1) {
    const columnCount = 1 + pick(4);
    const header = Array.from({ length: columnCount }, (_, index) => `h${index}`);
    const model: string[][] = Array.from({ length: pick(6) }, () => Array.from({ length: columnCount }, () => randomCsvValue(random)));
    const dialect = {
      delimiter: (['comma', 'semicolon', 'tab', 'pipe'] as const)[pick(4)] ?? 'comma',
      lineEnding: (['lf', 'crlf', 'cr'] as const)[pick(3)] ?? 'lf',
      byteOrderMark: random() < 0.3 ? 'utf8' : 'none',
      trailingNewline: random() < 0.7 ? 'present' : 'absent',
      quoting: random() < 0.2 ? 'all' : 'minimal',
    } as const;
    let text = newCsvText({ columns: header, rows: model }, dialect);
    for (let step = 0; step < 4; step += 1) {
      const parsed = parseCsv(text, { delimiter: dialect.delimiter, header: 'first-row' });
      assert.ok(parsed.ok, `round ${round}`);
      assert.deepEqual(
        parsed.value.rows.map((row) => row.cells),
        model,
        `round ${round} step ${step}: the file reads as the model`,
      );
      const choice = pick(3);
      let edit: CsvEdit;
      if (choice === 0 && model.length > 0) {
        const row = pick(model.length);
        const column = pick(columnCount);
        const value = randomCsvValue(random);
        edit = { kind: 'set-cell', row, column, value };
        const target = model[row];
        assert.ok(target !== undefined);
        target[column] = value;
      } else if (choice === 1 && model.length > 0) {
        const row = pick(model.length);
        edit = { kind: 'remove-row', row };
        model.splice(row, 1);
      } else {
        const at = pick(model.length + 1);
        const values = Array.from({ length: columnCount }, () => randomCsvValue(random));
        edit = { kind: 'insert-row', at, values };
        model.splice(at, 0, values);
      }
      const result = editCsv(parsed.value, [edit]);
      assert.ok(result.ok, `round ${round} step ${step}`);
      const next = writeCsv(result.value);
      if (dialect.lineEnding === 'lf' && edit.kind === 'set-cell') {
        // A cell edit rewrites one record: its old lines out, its new lines in, nothing else.
        const record = parsed.value.records[parsed.value.rows[edit.row]?.record ?? -1];
        assert.ok(record !== undefined);
        const linesOf = (fields: readonly { readonly raw: string }[]): number =>
          fields
            .map((field) => field.raw)
            .join(',')
            .split('\n').length;
        const after = result.value.records[result.value.rows[edit.row]?.record ?? -1];
        assert.ok(after !== undefined);
        assert.ok(changedLines(text, next) <= linesOf(record.fields) + linesOf(after.fields), `round ${round}: the diff stays inside the edited row`);
      }
      text = next;
    }
  }
});

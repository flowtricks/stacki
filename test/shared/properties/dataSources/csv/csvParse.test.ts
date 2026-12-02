// Goal: the CSV/TSV reader gives the table every corpus file stands for — values, column names,
// delimiter and notices — or the problem (code, sentence, line) it should, and never throws for a
// file's content. Untouched files write back byte for byte.
// Method: every case in test/helpers/csvCorpus.ts runs through parseCsv with its options and is
// compared with its stated expectation; each table result is then written with writeCsv and must
// equal the input, and parsing that output must give the same table. Separate tests pin the
// dialect a file reports (BOM, endings, quoting) and the positions of notices.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCsv } from '#dist/shared/properties/dataSources/csv/csvParse.js';
import { writeCsv } from '#dist/shared/properties/dataSources/csv/csvWrite.js';
import { detectCsvDelimiter } from '#dist/shared/properties/dataSources/csv/csvDelimiter.js';
import { CSV_CORPUS } from '../../../../helpers/csvCorpus.ts';

const FIRST = { delimiter: 'detect', header: 'first-row' } as const;

for (const corpusCase of CSV_CORPUS) {
  test(`corpus: ${corpusCase.name}`, () => {
    const parsed = parseCsv(corpusCase.text, corpusCase.options);
    const expected = corpusCase.expect;
    if (expected.kind === 'problem') {
      assert.equal(parsed.ok, false, 'the file is refused');
      if (!parsed.ok) {
        assert.equal(parsed.error.code, expected.code);
        assert.equal(parsed.error.message, expected.message);
        if (expected.line !== undefined) {
          assert.equal(parsed.error.at?.line, expected.line);
        }
      }
      return;
    }
    assert.ok(parsed.ok, parsed.ok ? '' : parsed.error.message);
    const table = parsed.value;
    assert.deepEqual(
      table.columns.map((column) => column.name),
      expected.columns,
    );
    assert.deepEqual(
      table.rows.map((row) => row.cells),
      expected.rows,
    );
    if (expected.delimiter !== undefined) {
      assert.equal(table.dialect.delimiter, expected.delimiter);
    }
    assert.deepEqual(
      table.notices.map((notice) => notice.code),
      expected.notices ?? [],
    );
    assert.equal(writeCsv(table), corpusCase.text, 'an untouched file writes back byte for byte');
    const again = parseCsv(writeCsv(table), { delimiter: table.dialect.delimiter, header: corpusCase.options.header });
    assert.ok(again.ok);
    assert.deepEqual(again.value.rows, table.rows, 'parse(write(parse(x))) equals parse(x)');
    assert.deepEqual(again.value.columns, table.columns);
  });
}

test('the dialect records BOM, line ending, final line break and quoting', () => {
  const excel = parseCsv('﻿a,b\r\n1,2\r\n', FIRST);
  assert.ok(excel.ok);
  assert.deepEqual(excel.value.dialect, {
    delimiter: 'comma',
    byteOrderMark: 'utf8',
    header: 'first-row',
    lineEnding: 'crlf',
    trailingNewline: 'present',
    quoting: 'minimal',
  });
  const sheets = parseCsv('a,b\r\n1,2', FIRST);
  assert.ok(sheets.ok);
  assert.equal(sheets.value.dialect.trailingNewline, 'absent');
  assert.equal(sheets.value.dialect.byteOrderMark, 'none');
  const quoted = parseCsv('"a","b"\n"1",""\n', FIRST);
  assert.ok(quoted.ok);
  assert.equal(quoted.value.dialect.quoting, 'all');
  const mac = parseCsv('a\r1\r', FIRST);
  assert.ok(mac.ok);
  assert.equal(mac.value.dialect.lineEnding, 'cr');
  const none = parseCsv('a,b', FIRST);
  assert.ok(none.ok);
  assert.equal(none.value.dialect.lineEnding, 'lf', 'a file with no line break writes new rows with LF');
});

test('the BOM never reaches the first column name and is written back', () => {
  const parsed = parseCsv('﻿id\n1\n', FIRST);
  assert.ok(parsed.ok);
  assert.equal(parsed.value.columns[0]?.name, 'id');
  assert.equal(parsed.value.columns[0]?.header, 'id');
  assert.ok(writeCsv(parsed.value).startsWith('﻿'));
});

test('a CRLF file leaves no carriage return in any cell', () => {
  const parsed = parseCsv('a,b\r\n1,2\r\n3,4\r\n', FIRST);
  assert.ok(parsed.ok);
  for (const row of parsed.value.rows) {
    for (const cell of row.cells) {
      assert.ok(!cell.includes('\r'), `cell ${JSON.stringify(cell)}`);
    }
  }
});

test('notices say where: ragged rows, stray quotes, renamed headers', () => {
  const parsed = parseCsv('a,,a\n1\n1,2,3,4\n"x"y,2,3\n', FIRST);
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value.notices, [
    { code: 'quote-stray', at: { line: 4, field: 1 } },
    { code: 'header-renamed', at: { line: 1, field: 2 } },
    { code: 'header-renamed', at: { line: 1, field: 3 } },
    { code: 'row-short', at: { line: 2, field: 2 } },
    { code: 'row-long', at: { line: 3, field: 4 } },
  ]);
  assert.deepEqual(
    parsed.value.columns.map((column) => column.name),
    ['a', 'Column 2', 'a 2'],
  );
});

test('a quoted line break moves the line count, so later positions stay true', () => {
  const parsed = parseCsv('a,b\n"one\ntwo\r\nthree",x\n1,"open\n', FIRST);
  assert.equal(parsed.ok, false);
  if (!parsed.ok) {
    assert.deepEqual(parsed.error.at, { line: 5, field: 2 });
  }
  const rows = parseCsv('a\n"1\n2"\n3\n', FIRST);
  assert.ok(rows.ok);
  assert.deepEqual(
    rows.value.rows.map((row) => row.line),
    [2, 4],
  );
});

test('delimiter detection: quoted delimiters do not count, ties go comma, semicolon, tab, pipe', () => {
  assert.equal(detectCsvDelimiter('a;b\n"x;y";z\n'), 'semicolon');
  assert.equal(detectCsvDelimiter('a,b;c\n1,2;3\n'), 'comma');
  assert.equal(detectCsvDelimiter('"a,b,c";d\n"1,2,3";e\n'), 'semicolon');
  assert.equal(detectCsvDelimiter('a\tb|c\n1\t2|3\n'), 'tab');
  assert.equal(detectCsvDelimiter('single\ncolumn\n'), 'comma');
  assert.equal(detectCsvDelimiter(''), 'comma');
  assert.equal(detectCsvDelimiter('a|b|c\n1|2|3\n'), 'pipe');
  // An unfinished quote at the sample's cut does not stop detection.
  assert.equal(detectCsvDelimiter(`a;b\n1;2\n"${'x'.repeat(70_000)}`), 'semicolon');
});

test('an explicit delimiter is never second-guessed', () => {
  const parsed = parseCsv('a;b\n1;2\n', { delimiter: 'comma', header: 'first-row' });
  assert.ok(parsed.ok);
  assert.deepEqual(
    parsed.value.columns.map((column) => column.name),
    ['a;b'],
  );
  assert.equal(parsed.value.dialect.delimiter, 'comma');
});

test('the reader never throws on random text (seeded)', async () => {
  const { seededRandom, randomCsvText } = await import('../../../../helpers/csvCorpus.ts');
  const random = seededRandom(20261201);
  for (let index = 0; index < 3_000; index += 1) {
    const text = randomCsvText(60, random);
    for (const header of ['first-row', 'none'] as const) {
      const parsed = parseCsv(text, { delimiter: 'detect', header });
      if (parsed.ok) {
        assert.equal(writeCsv(parsed.value), text, `seed case ${index}: ${JSON.stringify(text)}`);
      } else {
        assert.equal(parsed.error.code, 'quote-unclosed', `seed case ${index}: only a quote can break a short file`);
      }
    }
  }
});

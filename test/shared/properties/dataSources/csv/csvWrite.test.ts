// Goal: the writer is the parser's exact inverse. Any table written in any dialect reads back as
// the same table, a file nobody edited writes back byte for byte, and writing is idempotent:
// parse(write(parse(x))) equals parse(x).
// Method: seeded property tests (mulberry32; fast-check is not a dependency here) over random
// tables whose values are drawn from the characters that break CSV writers (delimiters, quotes,
// CR, LF, BOM, emoji, leading `#` and `=`), written by newCsvText in every combination of
// delimiter, line ending, BOM, final line break and quoting; plus literal cases for the encoder.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCsv } from '#dist/shared/properties/dataSources/csv/csvParse.js';
import { encodeCsvField, newCsvText, writeCsv } from '#dist/shared/properties/dataSources/csv/csvWrite.js';
import { randomCsvValue, seededRandom } from '../../../../helpers/csvCorpus.ts';

const DELIMITERS = ['comma', 'semicolon', 'tab', 'pipe'] as const;
const ENDINGS = ['lf', 'crlf', 'cr'] as const;

test('random tables round-trip in every dialect (seeded)', () => {
  const random = seededRandom(5150);
  const pick = (count: number): number => Math.floor(random() * count);
  for (let round = 0; round < 2_000; round += 1) {
    const columnCount = 1 + pick(5);
    const columns = Array.from({ length: columnCount }, (_, index) => `col ${index}`);
    const rows = Array.from({ length: pick(7) }, () => Array.from({ length: columnCount }, () => randomCsvValue(random)));
    const dialect = {
      delimiter: DELIMITERS[pick(4)] ?? 'comma',
      lineEnding: ENDINGS[pick(3)] ?? 'lf',
      byteOrderMark: random() < 0.5 ? 'utf8' : 'none',
      trailingNewline: random() < 0.5 ? 'present' : 'absent',
      quoting: random() < 0.3 ? 'all' : 'minimal',
    } as const;
    const text = newCsvText({ columns, rows }, dialect);
    const parsed = parseCsv(text, { delimiter: dialect.delimiter, header: 'first-row' });
    assert.ok(parsed.ok, `round ${round}: ${JSON.stringify(text)}`);
    assert.deepEqual(
      parsed.value.columns.map((column) => column.name),
      columns,
    );
    assert.deepEqual(
      parsed.value.rows.map((row) => row.cells),
      rows,
      `round ${round}: ${JSON.stringify(text)}`,
    );
    assert.equal(parsed.value.dialect.byteOrderMark, dialect.byteOrderMark);
    assert.equal(writeCsv(parsed.value), text, 'write(parse(x)) is x');
    const again = parseCsv(writeCsv(parsed.value), { delimiter: dialect.delimiter, header: 'first-row' });
    assert.ok(again.ok);
    assert.deepEqual(again.value, parsed.value, 'parse(write(parse(x))) is parse(x)');
  }
});

test('the encoder quotes exactly when it must', () => {
  const minimal = { delimiter: 'comma', quoting: 'minimal' } as const;
  assert.equal(encodeCsvField('', minimal), '');
  assert.equal(encodeCsvField('a', minimal), 'a');
  assert.equal(encodeCsvField('a,b', minimal), '"a,b"');
  assert.equal(encodeCsvField('a"b', minimal), '"a""b"');
  assert.equal(encodeCsvField('a\nb', minimal), '"a\nb"');
  assert.equal(encodeCsvField('a\rb', minimal), '"a\rb"');
  assert.equal(encodeCsvField('a;b', minimal), 'a;b');
  assert.equal(encodeCsvField('﻿a', minimal), '"﻿a"', 'a leading BOM character cannot pass for a byte order mark');
  assert.equal(encodeCsvField('#a', minimal), '#a');
  assert.equal(encodeCsvField('a', { delimiter: 'comma', quoting: 'all' }), '"a"');
  assert.equal(encodeCsvField('', { delimiter: 'comma', quoting: 'all' }), '""');
  assert.equal(encodeCsvField('a\tb', { delimiter: 'tab', quoting: 'minimal' }), '"a\tb"');
  assert.equal(encodeCsvField('a|b', { delimiter: 'pipe', quoting: 'minimal' }), '"a|b"');
});

test('a new file: header and rows in the requested conventions', () => {
  const dialect = { delimiter: 'semicolon', lineEnding: 'crlf', byteOrderMark: 'utf8', trailingNewline: 'present', quoting: 'minimal' } as const;
  assert.equal(newCsvText({ columns: ['Name', 'Price'], rows: [['Tea', '3,50']] }, dialect), '﻿Name;Price\r\nTea;3,50\r\n');
  assert.equal(newCsvText({ columns: ['only'], rows: [['']] }, { ...dialect, delimiter: 'comma', byteOrderMark: 'none' }), 'only\r\n""\r\n');
  assert.equal(newCsvText({ columns: undefined, rows: [['1', '2']] }, { ...dialect, byteOrderMark: 'none', trailingNewline: 'absent' }), '1;2');
});

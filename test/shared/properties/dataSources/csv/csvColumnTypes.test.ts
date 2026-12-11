// Goal: column type guesses are never lossy, field keys and slugs are deterministic, entries match
// what Astro's file() loader will build, and formula-looking cells are flagged without being
// changed.
// Method: literal value lists for each type and for each near miss that must fall back (`007`,
// `1e3`, `1.50`, `2026-02-30`, a mixed column), the plan's examples for keys and slugs, entries on
// a small table including every id problem, and the formula flag on its positive and negative space.
import assert from 'node:assert/strict';
import test from 'node:test';
import { csvBooleanValue, csvNumberValue, guessCsvColumnType, CSV_COLUMN_FIELDS } from '#dist/shared/properties/dataSources/csv/csvColumnTypes.js';
import { csvFieldKeyOf, csvFieldKeys, csvSlugOf } from '#dist/shared/properties/dataSources/csv/csvFieldKeys.js';
import { csvEntries, csvRowsWithoutId } from '#dist/shared/properties/dataSources/csv/csvEntries.js';
import { csvFormulaCells, looksLikeCsvFormula } from '#dist/shared/properties/dataSources/csv/csvFormulaCells.js';
import { parseCsv } from '#dist/shared/properties/dataSources/csv/csvParse.js';

const typeOf = (values: readonly string[]): string => guessCsvColumnType(values).type;

test('each type is guessed from clear columns', () => {
  assert.equal(typeOf(['1', '2.5', '-3', '0']), 'number');
  assert.equal(typeOf(['true', 'False', 'yes', 'NO']), 'boolean');
  assert.equal(typeOf(['yes', '1', '0']), 'boolean');
  assert.equal(typeOf(['2026-12-01', '2024-02-29', '2026-12-01T10:30:00Z']), 'date');
  assert.equal(typeOf(['https://example.com/a.png', 'http://x.test/b.JPG']), 'image');
  assert.equal(typeOf(['https://example.com/', 'https://example.com/a.png']), 'link');
  assert.equal(typeOf(['x'.repeat(250), 'y'.repeat(300)]), 'long-text');
  assert.equal(typeOf(['Ann', 'Bob']), 'text');
  assert.equal(typeOf(['', '  ']), 'empty');
  assert.equal(typeOf([]), 'empty');
});

test('never lossy: values that would not write back the same stay text', () => {
  assert.equal(typeOf(['007', '12']), 'text', 'a leading zero is a code');
  assert.equal(typeOf(['1e3']), 'text');
  assert.equal(typeOf(['1.50']), 'text', 'a price with its cents');
  assert.equal(typeOf(['9007199254740993']), 'text', 'past safe integers');
  assert.equal(typeOf(['-0']), 'text');
  assert.equal(typeOf(['1,5']), 'text', 'a decimal comma');
  assert.equal(typeOf([' 1']), 'text');
  assert.equal(typeOf(['0', '1']), 'number', 'only digits read as numbers, not switches');
  assert.equal(typeOf(['2026-02-30']), 'text', 'not a calendar date');
  assert.equal(typeOf(['12/01/2026']), 'text');
  assert.equal(typeOf(['ftp://x.test/a']), 'text');
  assert.equal(typeOf(['1', 'two']), 'text', 'a mixed column falls back');
  assert.equal(typeOf(['true', 'maybe']), 'text');
  assert.equal(csvNumberValue('12.25'), 12.25);
  assert.equal(csvNumberValue('007'), undefined);
  assert.equal(csvBooleanValue('false'), false, '"false" is false, never truthy');
  assert.equal(csvBooleanValue(''), undefined);
});

test('optional when any value is empty; every value is read', () => {
  assert.deepEqual(guessCsvColumnType(['1', '', '3']), { type: 'number', optional: true });
  assert.deepEqual(guessCsvColumnType(['1', '3']), { type: 'number', optional: false });
  const values = [...Array.from({ length: 6_000 }, () => '1'), 'not a number'];
  assert.equal(typeOf(values), 'text', 'an odd value on the last row still decides the type');
});

test('every type maps to a field and a schema expression', () => {
  assert.equal(CSV_COLUMN_FIELDS.boolean.schema, 'csvBoolean');
  assert.equal(CSV_COLUMN_FIELDS.date.schema, 'z.coerce.date()');
  assert.equal(CSV_COLUMN_FIELDS.empty.field, 'text');
});

test('field keys: camelCase, unique, never starting with a digit', () => {
  assert.equal(csvFieldKeyOf('First name'), 'firstName');
  assert.equal(csvFieldKeyOf('  E-MAIL address '), 'eMailAddress');
  assert.equal(csvFieldKeyOf('Prénom'), 'prenom');
  assert.equal(csvFieldKeyOf('2026'), 'column2026');
  assert.equal(csvFieldKeyOf('!!!'), 'column');
  assert.equal(csvFieldKeyOf('日本 語'), '日本語');
  assert.deepEqual(csvFieldKeys(['First name', 'first-name', 'First Name', '']), ['firstName', 'firstName2', 'firstName3', 'column']);
});

test('slugs: lower-case words joined by hyphens', () => {
  assert.equal(csvSlugOf('Anna Müller'), 'anna-muller');
  assert.equal(csvSlugOf('  --Hello, World!-- '), 'hello-world');
  assert.equal(csvSlugOf('***'), '');
});

test('entries: id from the address column, empty cells left out, id problems named', () => {
  const parsed = parseCsv('Slug,First name,Photo\nAnna Lee,Anna,\nben,Ben,https://x.test/b.png\n', { delimiter: 'detect', header: 'first-row' });
  assert.ok(parsed.ok);
  assert.deepEqual(csvEntries(parsed.value, 'Slug'), {
    ok: true,
    value: [
      { id: 'anna-lee', data: { slug: 'Anna Lee', firstName: 'Anna' }, line: 2 },
      { id: 'ben', data: { slug: 'ben', firstName: 'Ben', photo: 'https://x.test/b.png' }, line: 3 },
    ],
  });
  const missing = csvEntries(parsed.value, 'nope');
  assert.equal(missing.ok ? '' : missing.error.message, 'The column used for page addresses is not in this file.');
  const duplicate = parseCsv('id\nAnna\nanna\n', { delimiter: 'detect', header: 'first-row' });
  assert.ok(duplicate.ok);
  const twice = csvEntries(duplicate.value, 'id');
  assert.equal(twice.ok ? '' : twice.error.message, 'The row on line 3 has the same page address as an earlier row.');
  const empty = parseCsv('id,x\n,1\n', { delimiter: 'detect', header: 'first-row' });
  assert.ok(empty.ok);
  const blank = csvEntries(empty.value, 'id');
  assert.equal(blank.ok ? '' : blank.error.message, 'The row on line 2 has no page address.');
});

test('rows Astro would skip: neither an id nor a slug', () => {
  const parsed = parseCsv('id,slug,name\na,,A\n,b,B\n,,C\n', { delimiter: 'detect', header: 'first-row' });
  assert.ok(parsed.ok);
  assert.deepEqual(csvRowsWithoutId(parsed.value), [2]);
  const none = parseCsv('name\nA\n', { delimiter: 'detect', header: 'first-row' });
  assert.ok(none.ok);
  assert.deepEqual(csvRowsWithoutId(none.value), [0], 'a file with neither column loses every row');
});

test('formula-looking cells are flagged, never changed', () => {
  for (const value of ['=SUM(A1)', '+cmd', '-2+3', '@SUM(1)', '\tx', '\r=1']) {
    assert.equal(looksLikeCsvFormula(value), true, value);
  }
  for (const value of ['-5', '+3.5', 'a=b', '', 'email@example.com', '1-2']) {
    assert.equal(looksLikeCsvFormula(value), false, value);
  }
  const parsed = parseCsv('a,b\n=1,ok\nfine,@x\n', { delimiter: 'detect', header: 'first-row' });
  assert.ok(parsed.ok);
  assert.deepEqual(csvFormulaCells(parsed.value), [
    { row: 0, column: 0 },
    { row: 1, column: 1 },
  ]);
  assert.equal(parsed.value.rows[0]?.cells[0], '=1', 'the value is kept as written');
});

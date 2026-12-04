// Goal: a pasted list reads the way people write one: spaces, tabs, commas or semicolons; a header row; comments;
// quoted CSV cells; a type as 301/308/permanent or 302/307/temporary, or none (permanent). It is kind (a missing leading
// slash added, a full address cut to its path, each said on the row) and honest (a line it cannot read, an old address
// twice, or one already redirected is kept out with why). No count caps it: a long paste is read whole.
// Method: exact rows for good and bad lines, and a 3,000-line paste.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readImport } from '#dist/shared/properties/redirects/redirectImport.js';

const summary = (text: string, existing: readonly string[] = []): readonly string[] =>
  readImport(text, existing).map((row) =>
    row.kind === 'ok'
      ? `${row.line}:${row.rule.from}>${row.rule.to}:${row.rule.status}${row.note === undefined ? '' : `:${row.note}`}`
      : `${row.line}:skip:${row.reason}`,
  );

test('every way of writing a list reads the same', () => {
  assert.deepEqual(summary('/a /b\n/c\t/d\t302\n/e, /f, permanent\n"/g";"/h";temporary\n/i https://ex.com/i 308\n/j /k 307'), [
    '1:/a>/b:301',
    '2:/c>/d:302',
    '3:/e>/f:301',
    '4:/g>/h:302',
    '5:/i>https://ex.com/i:301',
    '6:/j>/k:302',
  ]);
});

test('headers, comments and blank lines are passed over', () => {
  assert.deepEqual(summary('from,to,status\n# moved in 2024\n\n/a,/b,301\n'), ['4:/a>/b:301']);
  assert.deepEqual(summary('Old URL\tNew URL\n/a\t/b'), ['2:/a>/b:301']);
});

test('a missing slash is added and a full address keeps its path, each said', () => {
  assert.deepEqual(summary('old-page /new'), ['1:/old-page>/new:301:slash-added']);
  assert.deepEqual(summary('https://example.com/old?x=1 /new'), ['1:/old?x=1>/new:301:domain-removed']);
  assert.deepEqual(summary('/a new-page'), ['1:/a>/new-page:301'], 'a new address gains its slash quietly');
});

test('lines it cannot use are kept out, with why', () => {
  assert.deepEqual(summary('/only-one'), ['1:skip:columns']);
  assert.deepEqual(summary('/a /b /c /d'), ['1:skip:columns']);
  assert.deepEqual(summary('//evil /b'), ['1:skip:from']);
  assert.deepEqual(summary('/a ftp://x'), ['1:skip:to']);
  assert.deepEqual(summary('/a /b sometimes'), ['1:skip:status']);
  assert.deepEqual(summary('/a /b\n/a/ /c'), ['1:/a>/b:301', '2:skip:repeated']);
  assert.deepEqual(summary('/a /b', ['/a/']), ['1:skip:exists']);
});

test('a long paste is read whole: no count caps it', () => {
  const text = Array.from({ length: 3000 }, (_, index) => `/old-${index} /new-${index}`).join('\n');
  const rows = readImport(text, []);
  assert.equal(rows.length, 3000);
  assert.ok(rows.every((row) => row.kind === 'ok'));
});

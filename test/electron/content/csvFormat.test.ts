// Goal: the CSV and TSV entry formats (electron/content/formats/csv.ts, tsv.ts) read and edit data
// files through the shared codec, and every defect of the line-based reader they replaced stays
// fixed: multi-line cells, a stray \r in CRLF files, a BOM in the first column name, `#` rows
// dropped as comments, no delimiter detection and no `.tsv`.
// Method: one test per old defect, each on the smallest file that showed it, read with parseData
// and edited with applyEdits as contentEntries.ts calls them (paths [row, column] and [row] with
// DELETE); edits are checked against the exact expected text, so untouched bytes are pinned.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as csv from '#dist/electron/content/formats/csv.js';
import * as tsv from '#dist/electron/content/formats/tsv.js';
import { formatName } from '#dist/electron/content/contentEntries.js';

test('a quoted cell may hold line breaks (old reader split it into two rows)', () => {
  assert.deepEqual(csv.parseData('slug,bio\nanna,"Line one\nline two"\nben,x\n'), [
    { slug: 'anna', bio: 'Line one\nline two' },
    { slug: 'ben', bio: 'x' },
  ]);
});

test('CRLF leaves no \\r in the last cell', () => {
  assert.deepEqual(csv.parseData('a,b\r\n1,2\r\n'), [{ a: '1', b: '2' }]);
});

test('the BOM does not stick to the first column name', () => {
  assert.deepEqual(Object.keys(csv.parseData('﻿id,name\n1,x\n')[0] ?? {}), ['id', 'name']);
});

test('rows starting with # are data, not comments', () => {
  assert.deepEqual(csv.parseData('tag,n\n#news,1\n'), [{ tag: '#news', n: '1' }]);
});

test('semicolon and tab files are detected; .tsv is always tab', () => {
  assert.deepEqual(csv.parseData('a;b\n1,5;2\n'), [{ a: '1,5', b: '2' }]);
  assert.deepEqual(csv.parseData('a\tb\n1\t2\n'), [{ a: '1', b: '2' }]);
  assert.deepEqual(tsv.parseData('a,b\tc\n1,2\t3\n'), [{ 'a,b': '1,2', c: '3' }]);
  assert.equal(formatName('src/data/team.tsv'), 'tsv');
});

test('short rows read missing cells as empty; duplicate headers get distinct names', () => {
  assert.deepEqual(csv.parseData('a,a,b\n1\n'), [{ a: '1', 'a 2': '', b: '' }]);
});

test('a file it cannot read throws the reason, as every entry format does', () => {
  assert.throws(() => csv.parseData('a\n"open\n'), { message: 'A quote opened on line 2 is never closed.' });
});

test('applyEdits: a cell edit rewrites only that cell; a row delete removes only that row', () => {
  const before = '﻿slug,"featured"\r\nanna,"true"\r\nben,false\r\n';
  assert.equal(csv.applyEdits(before, [{ path: [1, 'featured'], value: 'true' }]), '﻿slug,"featured"\r\nanna,"true"\r\nben,true\r\n');
  assert.equal(csv.applyEdits(before, [{ path: [0], value: csv.DELETE }]), '﻿slug,"featured"\r\nben,false\r\n');
  assert.equal(csv.applyEdits(before, [{ path: [0, 'featured'], value: csv.DELETE }]), '﻿slug,"featured"\r\nanna,\r\nben,false\r\n');
  assert.equal(csv.applyEdits(before, [{ path: [0, 'missing'], value: 'x' }]), before, 'a column the file lacks is not written');
  assert.equal(csv.applyEdits(before, [{ path: [9, 'slug'], value: 'x' }]), before, 'a row the file lacks is not written');
  assert.equal(csv.applyEdits(before, [{ path: [0, 'slug'], value: 'a, b' }]), '﻿slug,"featured"\r\n"a, b","true"\r\nben,false\r\n');
});

test('applyEdits: indexes are the ones the caller read, even when rows are removed in the batch', () => {
  const before = 'n,v\n0,a\n1,b\n2,c\n';
  const after = csv.applyEdits(before, [
    { path: [0], value: csv.DELETE },
    { path: [2, 'v'], value: 'C' },
    { path: [1], value: csv.DELETE },
  ]);
  assert.equal(after, 'n,v\n2,C\n');
});

test('applyEdits on a TSV keeps tabs', () => {
  assert.equal(tsv.applyEdits('a\tb\n1\t2\n', [{ path: [0, 'b'], value: 'x\ty' }]), 'a\tb\n1\t"x\ty"\n');
});

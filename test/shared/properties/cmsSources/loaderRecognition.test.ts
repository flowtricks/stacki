// Goal: Stacki recognises each loader shape the content config reader reports, and trusts a Stacki source only when
// both halves agree: a valid `source` descriptor (and, for a web source, its loader name) AND the marker at the top
// of the loader file Stacki writes for that kind. A comment alone or a shape alone is somebody's own code.
// Method: every recognised shape is fed with the marker present and absent; each descriptor field is broken in turn
// (the negative space of parseSourceConfig: missing, wrong type, http, userinfo, PUBLIC_ secret, too many headers,
// newer version); malformed manifests (null, arrays, unknown kinds, a name past its bound) fall to safe answers.
// Astro's id rule and the wire parser for a listing's source are pinned beside them, with their invalid shapes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hasSourceMarker, recognizeLoader, sourceKindOf, sourceMarkerLine } from '#dist/shared/properties/cmsSources/loaderRecognition.js';
import { parseSourceConfig, SOURCE_CONFIG_LIMITS } from '#dist/shared/properties/cmsSources/sourceConfig.js';
import { astroArrayIds, astroRowId } from '#dist/shared/properties/cmsSources/astroEntryIds.js';
import { kindAccess, parseCollectionSource } from '#dist/shared/properties/cmsSources/collectionSource.js';

const CSV = { stacki: 1, kind: 'csv-file', delimiter: 'comma', idColumn: 'slug' };
const REST = {
  stacki: 1,
  kind: 'rest-api',
  url: 'https://api.example.com/v1/products',
  itemsPath: 'data.items',
  idField: 'slug',
  headers: [{ name: 'Authorization', env: 'SHOP_API_TOKEN', scheme: 'bearer' }],
};
const SHEET = {
  stacki: 1,
  kind: 'sheet-link',
  url: 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd/export?format=csv&gid=0',
  idColumn: 'slug',
};
const FEED = { stacki: 1, kind: 'rss-feed', url: 'https://example.com/feed.xml' };

const marked = () => true;
const unmarked = () => false;

test('glob, plain file() and no loader', () => {
  assert.deepEqual(recognizeLoader({ kind: 'glob', pattern: '**/*.md' }, marked), { kind: 'content-collection' });
  assert.deepEqual(recognizeLoader({ kind: 'file', file: 'src/data/a.json', parser: false }, marked), { kind: 'data-file', parser: 'none' });
  assert.deepEqual(recognizeLoader({ kind: 'none' }, marked), { kind: 'unlisted' });
  assert.equal(sourceKindOf(recognizeLoader({ kind: 'none' }, marked)), undefined);
  assert.equal(sourceKindOf(recognizeLoader({ kind: 'glob' }, marked)), 'content-collection');
});

test('the CSV wrapper: a file() parser with Stacki’s descriptor and the marked table-file loader', () => {
  const loader = { kind: 'file', file: 'src/data/team.csv', parser: true, parserSource: CSV };
  const asked: string[] = [];
  const recognized = recognizeLoader(loader, (path, kind) => {
    asked.push(`${path}:${kind}`);
    return true;
  });
  assert.deepEqual(recognized, { kind: 'csv-file', config: { kind: 'csv-file', delimiter: 'comma', idColumn: 'slug', header: 'first-row' } });
  assert.deepEqual(asked, ['src/loaders/table-file.ts:csv-file']);
  // The tableFile() wrapper carries the descriptor on the loader it returns, beside file()'s spread tag.
  assert.equal(recognizeLoader({ kind: 'file', file: 'src/data/team.csv', parser: true, source: CSV }, marked).kind, 'csv-file');
  // The descriptor without the marked file, or the marked file without the descriptor: somebody's own parser.
  assert.deepEqual(recognizeLoader(loader, unmarked), { kind: 'data-file', parser: 'foreign' });
  assert.deepEqual(recognizeLoader({ ...loader, parserSource: undefined }, marked), { kind: 'data-file', parser: 'foreign' });
  assert.deepEqual(recognizeLoader({ ...loader, parserSource: { ...CSV, delimiter: 'colon' } }, marked), { kind: 'data-file', parser: 'foreign' });
  assert.deepEqual(recognizeLoader({ ...loader, parserSource: REST }, marked), { kind: 'data-file', parser: 'foreign' });
});

test('web sources: loader name, descriptor and marked file must all agree', () => {
  assert.equal(recognizeLoader({ kind: 'custom', name: 'stacki-rest', source: REST }, marked).kind, 'rest-api');
  assert.equal(recognizeLoader({ kind: 'custom', name: 'stacki-sheet', source: SHEET }, marked).kind, 'sheet-link');
  assert.equal(recognizeLoader({ kind: 'custom', name: 'stacki-feed', source: FEED }, marked).kind, 'rss-feed');
  assert.deepEqual(recognizeLoader({ kind: 'custom', name: 'stacki-rest', source: REST }, unmarked), {
    kind: 'code-loader',
    name: 'stacki-rest',
    note: 'no-marker',
  });
  // A descriptor for another kind under this name, or none at all.
  assert.deepEqual(recognizeLoader({ kind: 'custom', name: 'stacki-rest', source: FEED }, marked), {
    kind: 'code-loader',
    name: 'stacki-rest',
    note: 'bad-descriptor',
  });
  assert.deepEqual(recognizeLoader({ kind: 'custom', name: 'stacki-rest' }, marked), { kind: 'code-loader', name: 'stacki-rest', note: 'bad-descriptor' });
  // A Stacki descriptor on somebody else's loader name.
  assert.deepEqual(recognizeLoader({ kind: 'custom', name: 'my-api', source: REST }, marked), { kind: 'code-loader', name: 'my-api', note: 'foreign' });
  // A CSV descriptor never makes a custom loader Stacki's.
  assert.equal(recognizeLoader({ kind: 'custom', name: 'stacki-rest', source: CSV }, marked).kind, 'code-loader');
});

test('malformed manifests fall to safe answers', () => {
  // eslint-disable-next-line stacki/no-null -- a manifest is JSON, where null is a value the reader may meet
  for (const loader of [undefined, null, [], 'glob', 7, { kind: 'GLOB' }, { kind: 'weird' }]) {
    assert.deepEqual(recognizeLoader(loader, marked), { kind: 'unlisted' }, JSON.stringify(loader));
  }
  assert.deepEqual(recognizeLoader({ kind: 'custom' }, marked), { kind: 'code-loader', name: undefined, note: 'foreign' });
  assert.deepEqual(recognizeLoader({ kind: 'custom', name: 'x'.repeat(500), source: REST }, marked), { kind: 'code-loader', name: undefined, note: 'foreign' });
  assert.deepEqual(recognizeLoader({ kind: 'file', parser: 'yes', parserSource: CSV }, marked), { kind: 'data-file', parser: 'none' });
});

test('the marker counts only in the opening lines, for its own kind', () => {
  assert.equal(hasSourceMarker(`${sourceMarkerLine('rest-api')}\nexport function restLoader() {}\n`, 'rest-api'), true);
  assert.equal(hasSourceMarker(`﻿${sourceMarkerLine('csv-file')}\r\n`, 'csv-file'), true);
  assert.equal(hasSourceMarker(sourceMarkerLine('rest-api'), 'rss-feed'), false);
  assert.equal(hasSourceMarker(`${'\n'.repeat(20)}${sourceMarkerLine('rest-api')}`, 'rest-api'), false);
  assert.equal(hasSourceMarker(`const x = 1; // stacki:source rest-api v1`, 'rest-api'), false);
  assert.equal(hasSourceMarker('// stacki:source rest-apis v1', 'rest-api'), false);
  assert.equal(hasSourceMarker('', 'rest-api'), false);
});

test('parseSourceConfig: one known-good per kind, then each bad shape', () => {
  assert.deepEqual(parseSourceConfig(CSV), { ok: true, value: { kind: 'csv-file', delimiter: 'comma', idColumn: 'slug', header: 'first-row' } });
  assert.deepEqual(parseSourceConfig({ ...CSV, delimiter: 'pipe', header: 'none' }), {
    ok: true,
    value: { kind: 'csv-file', delimiter: 'pipe', idColumn: 'slug', header: 'none' },
  });
  assert.equal(parseSourceConfig(REST).ok, true);
  assert.equal(parseSourceConfig(SHEET).ok, true);
  assert.equal(parseSourceConfig(FEED).ok, true);
  assert.deepEqual(parseSourceConfig({ ...REST, itemsPath: undefined }), {
    ok: true,
    value: { kind: 'rest-api', url: REST.url, itemsPath: '', idField: 'slug', headers: REST.headers, params: [] },
  });
  // A key sent as a query parameter, and the committed copy's path: both names only, both bounded.
  assert.deepEqual(parseSourceConfig({ ...REST, headers: [], params: [{ name: 'api_key', env: 'SHOP_KEY' }], snapshot: 'src/data/products.snapshot.json' }), {
    ok: true,
    value: {
      kind: 'rest-api',
      url: REST.url,
      itemsPath: 'data.items',
      idField: 'slug',
      headers: [],
      params: [{ name: 'api_key', env: 'SHOP_KEY' }],
      snapshot: 'src/data/products.snapshot.json',
    },
  });
  assert.equal(parseSourceConfig({ ...REST, params: [{ name: 'api_key', env: 'PUBLIC_KEY' }] }).ok, false, 'a PUBLIC_ query key is refused');
  assert.equal(parseSourceConfig({ ...REST, params: [{ name: 'a&b', env: 'KEY' }] }).ok, false, 'a parameter name that needs encoding is refused');
  assert.equal(parseSourceConfig({ ...REST, params: [{ name: 'a\r\nb', env: 'KEY' }] }).ok, false, 'a line break in a parameter name is refused');
  assert.equal(parseSourceConfig({ ...REST, snapshot: '../secrets.json' }).ok, false, 'a snapshot outside src/data is refused');
  assert.equal(parseSourceConfig({ ...REST, snapshot: 'src/data/x.json' }).ok, false, 'only a .snapshot.json copy is Stacki’s');
  assert.deepEqual(parseSourceConfig(undefined), { ok: false, error: 'not-stacki' });
  assert.deepEqual(parseSourceConfig({ kind: 'rest-api' }), { ok: false, error: 'not-stacki' });
  assert.deepEqual(parseSourceConfig({ ...FEED, stacki: 2 }), { ok: false, error: 'newer-version' });
  assert.deepEqual(parseSourceConfig({ ...FEED, stacki: '1' }), { ok: false, error: 'bad-field' });
  assert.deepEqual(parseSourceConfig({ ...FEED, kind: 'ftp' }), { ok: false, error: 'unknown-kind' });
  const bad = [
    { ...FEED, url: 'http://example.com/feed.xml' },
    { ...FEED, url: 'https://user:pass@example.com/feed.xml' },
    { ...FEED, url: 'not a url' },
    { ...FEED, url: `https://example.com/${'a'.repeat(SOURCE_CONFIG_LIMITS.urlCharsMax)}` },
    { ...CSV, delimiter: undefined },
    { ...CSV, idColumn: '' },
    { ...CSV, header: 'second-row' },
    { ...SHEET, idColumn: 7 },
    { ...REST, idField: undefined },
    { ...REST, headers: 'Authorization' },
    { ...REST, headers: [{ name: 'Authorization', env: 'PUBLIC_TOKEN', scheme: 'bearer' }] },
    { ...REST, headers: [{ name: 'Authorization', env: 'lower_case', scheme: 'bearer' }] },
    { ...REST, headers: [{ name: 'Authorization', env: 'TOKEN', scheme: 'basic' }] },
    { ...REST, headers: Array.from({ length: SOURCE_CONFIG_LIMITS.headersMax + 1 }, () => REST.headers[0]) },
    { ...FEED, ...Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`k${index}`, index])) },
  ];
  for (const input of bad) {
    assert.deepEqual(parseSourceConfig(input), { ok: false, error: 'bad-field' }, JSON.stringify(input).slice(0, 120));
  }
});

test('Astro’s array id rule: id, else slug, as text; rows without one skipped; a repeated id keeps its last row', () => {
  const rows = [
    { id: 'anna' },
    { slug: 'ben' },
    { id: 0 },
    // eslint-disable-next-line stacki/no-null -- JSON rows hold null: Astro's `??` falls through it to slug
    { id: null, slug: 'zed' },
    { name: 'no id' },
    { id: '' },
    'text',
    // eslint-disable-next-line stacki/no-null -- a JSON array may hold null rows, which Astro skips
    null,
    { id: 'anna', name: 'second' },
  ];
  assert.deepEqual(rows.map(astroRowId), ['anna', 'ben', '0', 'zed', undefined, undefined, undefined, undefined, 'anna']);
  const ids = astroArrayIds(rows);
  assert.deepEqual(ids.kept, [
    { index: 1, id: 'ben' },
    { index: 2, id: '0' },
    { index: 3, id: 'zed' },
    { index: 8, id: 'anna' },
  ]);
  assert.deepEqual(ids.skipped, [4, 5, 6, 7]);
  assert.deepEqual(ids.replaced, [0]);
  assert.equal(astroRowId({ id: false }), 'false');
  assert.equal(astroRowId({ id: [1, 2] }), '1,2');
  assert.deepEqual(astroArrayIds([]), { kept: [], skipped: [], replaced: [] });
});

test('a listing’s source: kind access, then parse known-good and each bad shape', () => {
  assert.deepEqual(kindAccess('csv-file'), { kind: 'edit' });
  assert.deepEqual(kindAccess('rest-api'), { kind: 'read', reason: 'web-source' });
  assert.deepEqual(kindAccess('code-loader'), { kind: 'read', reason: 'built-by-code' });
  const good = [
    { kind: 'csv-file', access: { kind: 'edit' }, skippedRows: 0 },
    { kind: 'csv-file', access: { kind: 'read', reason: 'differs-from-build' }, skippedRows: 2 },
    { kind: 'data-file', access: { kind: 'read', reason: 'parser-failed', detail: 'Too many rows' }, skippedRows: 0 },
    { kind: 'rss-feed', access: { kind: 'read', reason: 'web-source' }, skippedRows: 0 },
  ];
  for (const input of good) {
    assert.deepEqual(parseCollectionSource(input), input);
  }
  const bad = [
    undefined,
    [],
    { kind: 'csv', access: { kind: 'edit' }, skippedRows: 0 },
    { kind: 'rss-feed', access: { kind: 'edit' }, skippedRows: 0 },
    { kind: 'csv-file', access: { kind: 'write' }, skippedRows: 0 },
    { kind: 'csv-file', access: { kind: 'read', reason: 'tired' }, skippedRows: 0 },
    { kind: 'csv-file', access: { kind: 'read', reason: 'parser-failed' }, skippedRows: 0 },
    { kind: 'csv-file', access: { kind: 'read', reason: 'parser-failed', detail: 'x'.repeat(301) }, skippedRows: 0 },
    { kind: 'csv-file', access: { kind: 'edit' }, skippedRows: -1 },
    { kind: 'csv-file', access: { kind: 'edit' }, skippedRows: 1.5 },
  ];
  for (const input of bad) {
    assert.throws(() => parseCollectionSource(input), Error, JSON.stringify(input));
  }
});

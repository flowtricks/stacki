// Goal: every REST source request and answer is parsed at its boundary with stated bounds, and each bad shape is
// refused before anything reads the project or the network: http and credentials in an address, a header name with
// CR/LF or a reserved name, a PUBLIC_ variable, a key value with a line break, a list path or field path that could
// reach a prototype, a spec whose address field is missing or not a plain value, unknown operations and kinds. A
// refusal names the rule, never a typed key. The snapshot/cache file parser refuses anything Stacki did not write.
// Method: one known-good request per operation passes and round-trips; each field is then broken in turn.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseIpcPayload } from '#dist/shared/ipc/ipcPayloads.js';
import { parseSourcePlanRequest } from '#dist/shared/properties/cmsSources/csvSourceContract.js';
import {
  parseRestPreview,
  parseRestRequest,
  parseRestSourceSpec,
  parseRestWritten,
  parseSourceURL,
} from '#dist/shared/properties/cmsSources/rest/restSourceContract.js';
import { cacheText, parseRestSnapshot, snapshotPathOf, snapshotText } from '#dist/shared/properties/cmsSources/rest/restSnapshot.js';
import { REST_SOURCE_LIMITS } from '#dist/shared/properties/cmsSources/rest/restLimits.js';

const KEY = 'sk_contract_DO_NOT_LEAK';
const SPEC = {
  collection: 'products',
  url: 'https://api.example.com/v1/products?lang=en',
  itemsPath: 'data.items',
  key: { kind: 'bearer', env: 'STACKI_API_PRODUCTS' },
  idField: 'slug',
  fields: [
    { key: 'slug', path: ['slug'], kind: 'value', type: 'text' },
    { key: 'makerName', path: ['maker', 'name'], kind: 'value', type: 'text' },
    { key: 'tags', path: ['tags'], kind: 'list', type: 'json' },
  ],
  snapshot: 'none',
} as const;

const refusedWithout = (text: string, run: () => unknown) => {
  try {
    run();
  } catch (error: unknown) {
    assert.ok(error instanceof Error);
    assert.equal(error.message.includes(text), false, 'a refusal never quotes what was typed');
    return;
  }
  assert.fail('expected a refusal');
};

test('a good spec parses; a list kept as text becomes a JSON field', () => {
  const spec = parseRestSourceSpec(SPEC);
  assert.equal(spec.fields[2]?.kind, 'json');
  assert.deepEqual(parseRestSourceSpec(spec), spec, 'a parsed spec parses to itself');
});

test('each bad spec shape is refused', () => {
  const bad: readonly Record<string, unknown>[] = [
    { ...SPEC, url: 'http://api.example.com/x' },
    { ...SPEC, url: 'https://user:pass@api.example.com/x' },
    { ...SPEC, url: 'https://api.example.com/a b' },
    { ...SPEC, url: 'javascript:alert(1)' },
    { ...SPEC, url: `https://api.example.com/${'x'.repeat(2050)}` },
    { ...SPEC, collection: 'Products' },
    { ...SPEC, collection: '__proto__' },
    { ...SPEC, itemsPath: '__proto__.items' },
    { ...SPEC, itemsPath: 'data..items' },
    { ...SPEC, idField: 'missing' },
    { ...SPEC, idField: 'tags' },
    { ...SPEC, fields: [] },
    { ...SPEC, fields: [...SPEC.fields, SPEC.fields[0]] },
    { ...SPEC, fields: [{ key: '__proto__', path: ['slug'], kind: 'value', type: 'text' }] },
    { ...SPEC, fields: [{ key: 'slug', path: ['constructor', 'prototype'], kind: 'value', type: 'text' }] },
    { ...SPEC, fields: [{ key: 'slug', path: ['a', 'b', 'c'], kind: 'value', type: 'text' }] },
    { ...SPEC, fields: [{ key: 'slug', path: ['slug'], kind: 'value', type: 'list' }] },
    { ...SPEC, key: { kind: 'bearer', env: 'PUBLIC_KEY' } },
    { ...SPEC, key: { kind: 'bearer', env: 'lower' } },
    { ...SPEC, key: { kind: 'header', name: 'X-Key\r\nSet-Cookie: a', env: 'K' } },
    { ...SPEC, key: { kind: 'header', name: 'Host', env: 'K' } },
    { ...SPEC, key: { kind: 'query', name: 'a&b', env: 'K' } },
    { ...SPEC, key: { kind: 'cookie', env: 'K' } },
    { ...SPEC, snapshot: 'yes' },
  ];
  for (const each of bad) {
    assert.throws(() => parseRestSourceSpec(each), Error, JSON.stringify(each).slice(0, 160));
  }
});

test('requests: one per operation passes; a typed key with a line break is refused without quoting it', () => {
  const requests = [
    { operation: 'start' },
    { operation: 'preview', preview: { url: SPEC.url, key: { kind: 'typed', send: { kind: 'bearer' }, value: KEY }, itemsPath: 'data.items' } },
    { operation: 'preview', preview: { url: SPEC.url, key: { kind: 'saved', send: { kind: 'query', name: 'api_key' }, env: 'K' } } },
    { operation: 'connection', collection: 'products' },
    { operation: 'add', spec: SPEC, revision: 'a'.repeat(64), keyValue: KEY },
    { operation: 'edit', collection: 'products', spec: SPEC, revision: 'a'.repeat(64) },
    { operation: 'remove', collection: 'products', revision: 'a'.repeat(64), snapshot: 'keep', key: 'delete' },
    { operation: 'refresh', collection: 'products' },
    { operation: 'ignoreEnv' },
  ];
  for (const request of requests) {
    assert.equal(parseRestRequest(request).operation, request.operation);
    assert.equal(parseIpcPayload('cmsRest:request', { projectPath: '/site', request }).request.operation, request.operation);
  }
  refusedWithout(KEY, () => parseRestRequest({ operation: 'add', spec: SPEC, revision: 'a'.repeat(64), keyValue: `${KEY}\nX-Other: 1` }));
  refusedWithout(KEY, () =>
    parseRestRequest({ operation: 'preview', preview: { url: SPEC.url, key: { kind: 'typed', send: { kind: 'bearer' }, value: `${KEY}\tx` } } }),
  );
  assert.throws(() => parseRestRequest({ operation: 'add', spec: SPEC, revision: 'not-hex', keyValue: KEY }), /revision/);
  assert.throws(() => parseRestRequest({ operation: 'remove', collection: 'products', revision: 'a'.repeat(64), snapshot: 'keep', key: 'maybe' }));
  assert.throws(() => parseRestRequest({ operation: 'fetchAnything' }), /Unknown REST source request/);
});

test('plan requests join the shared sourcePlan union', () => {
  assert.equal(parseSourcePlanRequest({ kind: 'add-rest', spec: SPEC, key: 'typed' }).kind, 'add-rest');
  assert.equal(parseSourcePlanRequest({ kind: 'edit-rest', collection: 'products', spec: SPEC, key: 'saved' }).kind, 'edit-rest');
  assert.equal(parseSourcePlanRequest({ kind: 'remove-rest', collection: 'products', snapshot: 'delete', key: 'keep' }).kind, 'remove-rest');
  assert.throws(() => parseSourcePlanRequest({ kind: 'add-rest', spec: SPEC, key: 'maybe' }));
  assert.throws(() => parseSourcePlanRequest({ kind: 'remove-rest', collection: 'products', snapshot: 'delete' }));
});

test('a spec and a saved copy of any size round-trip', () => {
  const extra = Array.from({ length: 500 }, (_, index) => ({ key: `f${index}`, path: [`f${index}`], kind: 'value', type: 'text' }));
  const spec = parseRestSourceSpec({ ...SPEC, fields: [...SPEC.fields, ...extra] });
  assert.equal(spec.fields.length, SPEC.fields.length + 500);
  const rows = Array.from({ length: 12_000 }, (_, index) => ({
    id: `r${index}`,
    data: { body: index === 0 ? 'x'.repeat(100_000) : 'y', tags: index === 0 ? Array.from({ length: 1_000 }, () => 'a') : [] },
  }));
  const snapshot = { fetchedAtMs: Date.UTC(2026, 11, 2), rows, skipped: 0 };
  assert.deepEqual(parseRestSnapshot(snapshotText(snapshot)), { ...snapshot, failedAtMs: undefined });
});

test('answers are bounded and carry no key field', () => {
  const preview = parseRestPreview({
    host: 'api.example.com',
    lists: [{ path: 'data.items', count: 2 }],
    itemsPath: 'data.items',
    itemCount: 2,
    fields: [{ key: 'slug', path: ['slug'], kind: 'value', label: 'slug', guess: 'text', present: 2 }],
    rows: [['a'], ['b']],
    idSuggestion: 'slug',
    addressKeys: ['slug'],
  });
  assert.equal(preview.fields[0]?.guess, 'text');
  assert.throws(() => parseRestPreview({ ...preview, rows: Array.from({ length: REST_SOURCE_LIMITS.previewRowsMax + 1 }, () => ['x']) }));
  assert.throws(() => parseRestPreview({ ...preview, rows: [['x'.repeat(REST_SOURCE_LIMITS.previewCellCharsMax + 1)]] }));
  assert.deepEqual(
    parseRestWritten({ step: { undo: 'a1b2c3d4-0000-4000-8000-000000000000', collection: 'products' }, envIgnore: 'not-ignored' }).envIgnore,
    'not-ignored',
  );
  assert.throws(() => parseRestWritten({ step: { undo: 'x' }, envIgnore: 'none' }));
  assert.equal(parseSourceURL('  https://xn--xample-2of.com/a  '), 'https://xn--xample-2of.com/a');
});

test('snapshot and cache files: Stacki’s own shape only, bounded, prototype-safe', () => {
  const snapshot = { fetchedAtMs: Date.UTC(2026, 11, 2), rows: [{ id: 'mug', data: { slug: 'mug', tags: ['a', 1, true] } }], skipped: 1 };
  assert.equal(snapshotPathOf('products'), 'src/data/products.snapshot.json');
  assert.throws(() => snapshotPathOf('../x'), /plain file name/);
  assert.deepEqual(parseRestSnapshot(snapshotText(snapshot)), { ...snapshot, failedAtMs: undefined });
  assert.equal(parseRestSnapshot(cacheText({ ...snapshot, failedAtMs: snapshot.fetchedAtMs + 1 }))?.failedAtMs, snapshot.fetchedAtMs + 1);
  const text = snapshotText(snapshot);
  for (const broken of [
    text.replace('"stacki": 1', '"stacki": 2'),
    text.replace('"rest-api"', '"csv-file"'),
    text.replace('"mug",\n      "data"', '"",\n      "data"'),
    text.replace('"slug": "mug"', '"__proto__": "mug"'),
    text.replace('"tags": [', '"tags": [{"x": 1},'),
    text.replace('"fetchedAt": "', '"fetchedAt": "not a date'),
    '{',
  ]) {
    assert.equal(parseRestSnapshot(broken), undefined, broken.slice(0, 120));
  }
  const twice = JSON.stringify({
    stacki: 1,
    kind: 'rest-api',
    fetchedAt: '2026-12-02T00:00:00.000Z',
    items: [
      { id: 'a', data: {} },
      { id: 'a', data: {} },
    ],
  });
  assert.equal(parseRestSnapshot(twice), undefined, 'a repeated id is not a copy Stacki wrote');
  assert.equal(Object.keys(Object.prototype).length, 0);
});

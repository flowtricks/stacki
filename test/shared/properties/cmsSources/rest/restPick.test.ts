// Goal: a reply becomes rows the way the build makes them, and no reply can reach a prototype, run unbounded, or
// leave a row without a page address. Covered: list paths (root, nested, wrong, unsafe), own keys only, the three
// field kinds and their bounds, slugs and ids (missing, repeated, numeric, overlong), the item cap, the depth bound
// checked on the text before parsing (deep and huge replies), and `__proto__` / `constructor` / `prototype` keys in
// the reply, in a path and in a field key. Detection: lists by bounded breadth-first walk, fields one level deep
// with deeper data kept as JSON text, type guesses, keys, and the suggested page address field.
// Method: hand-written replies for each rule, then checks that Object.prototype is untouched after every hostile one.
import assert from 'node:assert/strict';
import test from 'node:test';
import { REST_SOURCE_LIMITS } from '#dist/shared/properties/cmsSources/rest/restLimits.js';
import { idOf, itemsAt, jsonDepthOf, parseReply, pickFields, restRows, restSlugOf } from '#dist/shared/properties/cmsSources/rest/restPick.js';
import { detectFields, detectLists, fieldKeyOf, suggestAddress } from '#dist/shared/properties/cmsSources/rest/restDetect.js';

// A reply's null, as JSON.parse makes it: data from a web address, not absence in Stacki's code.
const JSON_NULL: unknown = JSON.parse('null');

const prototypeIsClean = () => {
  const probe: Record<string, unknown> = {};
  assert.equal(probe['polluted'], undefined, 'Object.prototype gained no key');
  assert.equal(Object.keys(Object.prototype).length, 0);
};

test('the list path reads own keys only, and an unsafe or unreadable path reads nothing', () => {
  const reply: unknown = JSON.parse('{"data":{"items":[{"id":1}]},"__proto__":{"items":[{"id":2}]}}');
  assert.deepEqual(itemsAt(reply, 'data.items'), [{ id: 1 }]);
  assert.deepEqual(itemsAt([{ id: 3 }], ''), [{ id: 3 }]);
  assert.equal(itemsAt(reply, '__proto__.items'), undefined);
  assert.equal(itemsAt(reply, 'constructor'), undefined);
  assert.equal(itemsAt(reply, 'toString'), undefined, 'an inherited name is not a key of the reply');
  assert.equal(itemsAt(reply, 'data'), undefined, 'an object is not a list');
  assert.equal(itemsAt(reply, 'data..items'), undefined);
  const long = 'a'.repeat(1_000);
  assert.deepEqual(itemsAt({ [long]: [1] }, long), [1], 'a key of any length is read');
  prototypeIsClean();
});

test('fields keep plain values, lists of plain values, and deeper data as JSON text, however long', () => {
  const item = {
    title: 'Mug',
    price: 12.5,
    stock: true,
    tags: ['a', 'b', 3],
    author: { name: 'Ann', links: { site: 'x' } },
    long: 'x'.repeat(50_000),
    nothing: JSON_NULL,
    infinite: 1e400,
  };
  const data = pickFields(item, [
    { key: 'title', path: ['title'], kind: 'value' },
    { key: 'price', path: ['price'], kind: 'value' },
    { key: 'stock', path: ['stock'], kind: 'value' },
    { key: 'tags', path: ['tags'], kind: 'list' },
    { key: 'authorName', path: ['author', 'name'], kind: 'value' },
    { key: 'authorLinks', path: ['author', 'links'], kind: 'json' },
    { key: 'long', path: ['long'], kind: 'value' },
    { key: 'nothing', path: ['nothing'], kind: 'value' },
    { key: 'infinite', path: ['infinite'], kind: 'value' },
    { key: 'missing', path: ['missing'], kind: 'value' },
    { key: 'titleAsList', path: ['title'], kind: 'list' },
  ]);
  const kept = { title: 'Mug', price: 12.5, stock: true, tags: ['a', 'b', 3], authorName: 'Ann', authorLinks: '{"site":"x"}' };
  assert.deepEqual(data, { ...kept, long: item.long });
});

test('prototype keys in a reply never become fields, and never reach Object.prototype', () => {
  const hostile: unknown = JSON.parse('{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}},"id":"a"}');
  const data = pickFields(hostile, [{ key: 'id', path: ['id'], kind: 'value' }]);
  assert.deepEqual(data, { id: 'a' });
  assert.throws(() => pickFields(hostile, [{ key: '__proto__', path: ['id'], kind: 'value' }]), /never a prototype key/);
  assert.deepEqual(pickFields(hostile, [{ key: 'p', path: ['__proto__', 'polluted'], kind: 'value' }]), {});
  assert.deepEqual(pickFields(hostile, [{ key: 'p', path: ['constructor', 'prototype'], kind: 'json' }]), {});
  const fields = detectFields([hostile, hostile]);
  assert.deepEqual(
    fields.map((field) => field.key),
    ['id'],
  );
  assert.equal(detectLists(JSON.parse('{"__proto__":[{"a":1}],"items":[{"a":1}]}')).length, 1);
  prototypeIsClean();
});

test('ids are slugs of the address field; rows without one or repeating one are left out and counted', () => {
  assert.equal(restSlugOf('Crème Brûlée 2'), 'creme-brulee-2');
  assert.equal(idOf({ id: 42 }, 'id'), '42');
  assert.equal(idOf({ id: '  ' }, 'id'), undefined);
  assert.equal(idOf({ id: true }, 'id'), undefined);
  assert.equal(idOf({ id: 'x'.repeat(500) }, 'id'), 'x'.repeat(500));
  const items = [{ slug: 'A' }, { slug: 'a' }, {}, { slug: 'b' }, { slug: JSON_NULL }];
  const rows = restRows(items, [{ key: 'slug', path: ['slug'], kind: 'value' }], 'slug');
  assert.deepEqual(
    rows.rows.map((row) => row.id),
    ['a', 'b'],
  );
  assert.equal(rows.skipped, 3);
});

test('a huge list is kept whole, and a field only its last item has is found', () => {
  const items = Array.from({ length: 12_000 }, (_, index) => (index === 11_999 ? { id: index, late: 'yes' } : { id: index }));
  const rows = restRows(items, [{ key: 'id', path: ['id'], kind: 'value' }], 'id');
  assert.equal(rows.rows.length, 12_000);
  assert.equal(rows.skipped, 0);
  assert.equal(rows.rows.at(-1)?.id, '11999');
  assert.deepEqual(
    detectFields(items).map((field) => field.key),
    ['id', 'late'],
  );
  const wide = Object.fromEntries(Array.from({ length: 500 }, (_, index) => [`f${index}`, index]));
  assert.equal(detectFields([wide]).length, 500);
});

test('nesting is bounded on the text, before parsing; strings with brackets do not count', () => {
  assert.equal(jsonDepthOf('{"a":[1,{"b":"[[[{{{"}]}'), 3);
  assert.equal(jsonDepthOf('"\\"[[["'), 0, 'an escaped quote does not end the string');
  const deep = '['.repeat(REST_SOURCE_LIMITS.jsonDepthMax + 1) + ']'.repeat(REST_SOURCE_LIMITS.jsonDepthMax + 1);
  assert.deepEqual(parseReply(deep), { ok: false, error: 'too-deep' });
  const veryDeep = '['.repeat(1_000_000);
  assert.deepEqual(parseReply(veryDeep), { ok: false, error: 'too-deep' }, 'a million-deep reply is refused without a stack');
  const atBound = '['.repeat(REST_SOURCE_LIMITS.jsonDepthMax) + ']'.repeat(REST_SOURCE_LIMITS.jsonDepthMax);
  assert.equal(parseReply(atBound).ok, true);
  assert.deepEqual(parseReply('<html>'), { ok: false, error: 'not-json' });
});

test('lists are found breadth first, however deep and however many', () => {
  const reply = { meta: { total: 2 }, data: { items: [{ id: 1 }, { id: 2 }], tags: ['a', 'b'] }, a: { b: { c: { d: { e: [{ x: 1 }] } } } } };
  assert.deepEqual(detectLists(reply), [
    { path: 'data.items', count: 2 },
    { path: 'a.b.c.d.e', count: 1 },
  ]);
  assert.deepEqual(detectLists([{ id: 1 }]), [{ path: '', count: 1 }]);
  const wide = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`list${index}`, [{ id: index }]]));
  assert.equal(detectLists(wide).length, 100);
});

test('fields: nested objects one level deep, deeper data as text, types guessed, keys plain', () => {
  const items = [
    {
      'first-name': 'Ann',
      id: 1,
      url: 'https://x.example.com/a',
      photo: 'https://x.example.com/a.jpg',
      at: '2026-01-02',
      on: true,
      tags: ['a'],
      author: { name: 'A', meta: { x: 1 } },
      mixed: 1,
    },
    {
      'first-name': 'Bo',
      id: 2,
      url: 'https://x.example.com/b',
      photo: 'https://x.example.com/b.png',
      at: '2026-02-03T10:00:00Z',
      on: false,
      tags: [],
      author: { name: 'B' },
      mixed: 'two',
      blocks: [{ a: 1 }],
    },
  ];
  const fields = detectFields(items);
  const byLabel = Object.fromEntries(fields.map((field) => [field.label, field]));
  assert.equal(byLabel['first-name']?.key, 'firstName');
  assert.equal(byLabel['id']?.guess, 'number');
  assert.equal(byLabel['url']?.guess, 'link');
  assert.equal(byLabel['photo']?.guess, 'image');
  assert.equal(byLabel['at']?.guess, 'date');
  assert.equal(byLabel['on']?.guess, 'boolean');
  assert.equal(byLabel['tags']?.guess, 'list');
  assert.equal(byLabel['author.name']?.key, 'authorName');
  assert.equal(byLabel['author.meta']?.guess, 'json', 'data two levels down stays as text');
  assert.equal(byLabel['author'], undefined, 'an object is read through its own fields');
  assert.equal(byLabel['mixed']?.guess, 'text', 'numbers and text together are text');
  assert.equal(byLabel['blocks']?.guess, 'json');
  assert.equal(byLabel['blocks']?.present, 1);
  assert.equal(suggestAddress(items, fields), 'id');
  assert.equal(fieldKeyOf(['2nd value']), '_2ndValue');
  assert.equal(fieldKeyOf(['constructor']), 'constructorField');
});

test('the address suggestion needs a value in every item and no repeats', () => {
  const items = [
    { slug: 'a', name: 'X' },
    { slug: 'a', name: 'Y' },
  ];
  const fields = detectFields(items);
  assert.equal(suggestAddress(items, fields), 'name', 'slug repeats, so the first unique text field');
  assert.equal(suggestAddress([{ n: 'a' }, {}], detectFields([{ n: 'a' }, {}])), undefined);
});

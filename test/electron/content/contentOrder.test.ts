// Goal: a content collection whose schema has a number field named `order` is listed by it and can
// be dragged into a new order in the CMS panel, and a drag writes that field only, to as few entries
// as it can: the moved entry alone where its neighbours leave room, else the values the entries
// already hold handed out again to the entries it passes, so a site's gaps survive. Where the values
// are missing or repeat, a drag numbers every entry 1, 2, 3. A new entry takes the next value. A
// collection without the field, a read-only one, and a stale drag are refused and write nothing.
// Method: the planner (contentOrder.ts) is driven directly with lists of ids and values, including
// the invalid shapes; the service runs against a temporary project with its content config injected,
// as astroContent.test.js does, and the files are read back after each move; the edit contract's
// parser is fed a good move and the bad shapes it must refuse.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { nextOrderValue, orderFieldOf, orderValueOf, planOrderMove, sortByOrder } from '#dist/electron/content/contentOrder.js';
import { astroRemoteService, documentId } from '#dist/electron/content/astroRemoteService.js';
import { parseAstroRemoteEdit } from '#dist/shared/properties/astroContent.js';
import type { ContentCollection } from '#dist/electron/content/contentEntries.js';

const roots: string[] = [];
test.after(() => {
  for (const root of roots) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function items(...pairs: readonly (readonly [string, number | undefined])[]) {
  return pairs.map(([id, value]) => ({ id, value }));
}

test('where the neighbours leave room, the moved entry alone takes a whole number between them', () => {
  const list = items(['a', 10], ['b', 20], ['c', 30], ['d', 40]);
  assert.deepEqual(planOrderMove(list, { id: 'd', after: undefined, before: 'a' }), [{ id: 'd', value: 5 }], 'halfway down to zero');
  assert.deepEqual(planOrderMove(list, { id: 'b', after: 'c', before: 'd' }), [{ id: 'b', value: 35 }]);
  assert.deepEqual(planOrderMove(list, { id: 'a', after: 'd', before: undefined }), [{ id: 'a', value: 41 }], 'one past the last');
  assert.deepEqual(planOrderMove(list, { id: 'b', after: 'a', before: 'c' }), [], 'a drop where it was changes nothing');
});

test('where they leave no room, the list’s own values are handed out again to the entries the drag passes', () => {
  const list = items(['a', 1], ['b', 2], ['c', 3], ['d', 4]);
  assert.deepEqual(planOrderMove(list, { id: 'd', after: undefined, before: 'a' }), [
    { id: 'd', value: 1 },
    { id: 'a', value: 2 },
    { id: 'b', value: 3 },
    { id: 'c', value: 4 },
  ]);
  assert.deepEqual(planOrderMove(list, { id: 'b', after: 'c', before: 'd' }), [
    { id: 'c', value: 2 },
    { id: 'b', value: 3 },
  ]);
  assert.deepEqual(planOrderMove(list, { id: 'a', after: 'd', before: undefined }), [{ id: 'a', value: 5 }], 'the end always has room');
  assert.deepEqual(
    planOrderMove(items(['a', 1], ['b', 2]), { id: 'b', after: undefined, before: 'a' }),
    [
      { id: 'b', value: 1 },
      { id: 'a', value: 2 },
    ],
    'the start never goes below 1',
  );
});

test('a new entry takes one past the highest value, or 1 in a collection with none', () => {
  assert.equal(nextOrderValue([3, undefined, 10, 7]), 11);
  assert.equal(nextOrderValue([2.5]), 3);
  assert.equal(nextOrderValue([undefined]), 1);
  assert.equal(nextOrderValue([]), 1);
});

test('missing or repeated values are numbered 1, 2, 3 in the new order', () => {
  assert.deepEqual(planOrderMove(items(['a', 1], ['b', undefined], ['c', 2]), { id: 'c', after: undefined, before: 'a' }), [
    { id: 'c', value: 1 },
    { id: 'a', value: 2 },
    { id: 'b', value: 3 },
  ]);
  assert.deepEqual(
    planOrderMove(items(['a', 1], ['b', 1], ['c', 2]), { id: 'a', after: 'b', before: 'c' }),
    [
      { id: 'a', value: 2 },
      { id: 'c', value: 3 },
    ],
    'b already holds 1, so it is not written',
  );
});

test('a drag that names an entry the list no longer holds is refused in words', () => {
  const list = items(['a', 1], ['b', 2]);
  assert.throws(() => planOrderMove(list, { id: 'gone', after: 'a', before: undefined }), /no longer in the collection/);
  assert.throws(() => planOrderMove(list, { id: 'a', after: 'gone', before: undefined }), /dropped next to is no longer/);
  assert.throws(() => planOrderMove(list, { id: 'a', after: undefined, before: 'gone' }), /dropped next to is no longer/);
});

test('entries sort by their value, those without one last, ties in the order they came', () => {
  const sorted = sortByOrder(items(['x', undefined], ['b', 2], ['a', 1], ['b2', 2], ['y', undefined]), (item) => item.value);
  assert.deepEqual(
    sorted.map((item) => item.id),
    ['a', 'b', 'b2', 'x', 'y'],
  );
});

test('only a top-level number field named order orders a collection, and only a finite number is a value', () => {
  const field = (name: string, kind: 'number' | 'string') => ({ name, title: name, description: '', required: false, rules: [], type: { kind, options: [] } });
  assert.equal(orderFieldOf([field('title', 'string'), field('order', 'number')]), 'order');
  assert.equal(orderFieldOf([field('order', 'string')]), undefined, 'a text field named order is not a position');
  assert.equal(orderFieldOf([field('position', 'number')]), undefined);
  assert.equal(orderValueOf({ order: 3 }, 'order'), 3);
  assert.equal(orderValueOf({ order: '3' }, 'order'), undefined);
  assert.equal(orderValueOf({ order: Number.NaN }, 'order'), undefined);
  assert.equal(orderValueOf(['order'], 'order'), undefined);
  assert.equal(orderValueOf(undefined, 'order'), undefined);
});

const WORK: ContentCollection = {
  name: 'work',
  loader: { kind: 'glob', base: './src/content/work', pattern: '**/*.md' },
  schema: {
    type: 'object',
    properties: { title: { type: 'string' }, order: { type: 'integer' } },
    required: ['title', 'order'],
  },
};

function project(files: Readonly<Record<string, string>>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-content-order-'));
  roots.push(root);
  for (const [relative, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
    fs.writeFileSync(path.join(root, relative), text);
  }
  return root;
}

function service(root: string, collections: readonly ContentCollection[]) {
  return astroRemoteService(root, { readConfig: async () => ({ collections }), trash: async () => undefined });
}

function entry(title: string, order: number): string {
  return `---\ntitle: ${title}\norder: ${order}\n---\nBody of ${title}.\n`;
}

const FILES = {
  'src/content/work/alpha.md': entry('Alpha', 30),
  'src/content/work/bravo.md': entry('Bravo', 10),
  'src/content/work/charlie.md': entry('Charlie', 20),
};

test('a collection with an order field is listed by it and may be dragged; one without keeps newest first', async () => {
  const root = project(FILES);
  const listed = await service(root, [WORK]).documents('work');
  assert.equal(listed.orderable, true);
  assert.deepEqual(
    listed.documents.map((document) => document.title),
    ['Bravo', 'Charlie', 'Alpha'],
  );
  const plain: ContentCollection = { ...WORK, schema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] } };
  assert.equal((await service(root, [plain]).documents('work')).orderable, false, 'no order field, no drag');
});

test('a drag writes the order field of the entries it changes and nothing else in their files', async () => {
  const root = project(FILES);
  const id = (slug: string) => documentId('work', slug);
  const read = (slug: string) => fs.readFileSync(path.join(root, 'src/content/work', `${slug}.md`), 'utf8');
  const moved = await service(root, [WORK]).move({ collection: 'work', id: id('alpha'), after: undefined, before: id('bravo') });
  assert.deepEqual(
    moved.documents.map((document) => document.title),
    ['Alpha', 'Bravo', 'Charlie'],
  );
  assert.equal(read('alpha'), entry('Alpha', 5), 'room below 10: the moved entry alone changes');
  assert.equal(read('bravo'), FILES['src/content/work/bravo.md']);
  assert.equal(read('charlie'), FILES['src/content/work/charlie.md']);
  await service(root, [WORK]).move({ collection: 'work', id: id('alpha'), after: id('bravo'), before: id('charlie') });
  assert.equal(read('alpha'), entry('Alpha', 15));
});

test('a drag between neighbours with no room renumbers the entries it passes, and no others', async () => {
  const root = project({
    'src/content/work/alpha.md': entry('Alpha', 1),
    'src/content/work/bravo.md': entry('Bravo', 2),
    'src/content/work/charlie.md': entry('Charlie', 3),
    'src/content/work/delta.md': entry('Delta', 4),
  });
  const id = (slug: string) => documentId('work', slug);
  const read = (slug: string) => fs.readFileSync(path.join(root, 'src/content/work', `${slug}.md`), 'utf8');
  await service(root, [WORK]).move({ collection: 'work', id: id('charlie'), after: undefined, before: id('alpha') });
  assert.equal(read('charlie'), entry('Charlie', 1));
  assert.equal(read('alpha'), entry('Alpha', 2));
  assert.equal(read('bravo'), entry('Bravo', 3));
  assert.equal(read('delta'), entry('Delta', 4), 'an entry the drag does not pass is not written');
});

test('a data file’s records are reordered in place, the file keeping its other values', async () => {
  const TEAM: ContentCollection = {
    name: 'team',
    loader: { kind: 'file', file: 'src/data/team.json' },
    schema: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, order: { type: 'number' } }, required: ['id', 'name'] },
  };
  const root = project({
    'src/data/team.json': JSON.stringify(
      [
        { id: 'ada', name: 'Ada', order: 1 },
        { id: 'alan', name: 'Alan', order: 2 },
        { id: 'grace', name: 'Grace', order: 3 },
      ],
      null,
      2,
    ),
  });
  const listed = await service(root, [TEAM]).documents('team');
  assert.equal(listed.orderable, true);
  const id = (slug: string) => documentId('team', slug);
  const moved = await service(root, [TEAM]).move({ collection: 'team', id: id('grace'), after: undefined, before: id('ada') });
  assert.deepEqual(
    moved.documents.map((document) => document.title),
    ['Grace', 'Ada', 'Alan'],
  );
  const records: unknown = JSON.parse(fs.readFileSync(path.join(root, 'src/data/team.json'), 'utf8'));
  assert.deepEqual(records, [
    { id: 'ada', name: 'Ada', order: 2 },
    { id: 'alan', name: 'Alan', order: 3 },
    { id: 'grace', name: 'Grace', order: 1 },
  ]);
});

test('a new entry in an ordered collection takes the next value and lists last', async () => {
  const root = project(FILES);
  const made = await service(root, [WORK]).create('work');
  const listed = await service(root, [WORK]).documents('work');
  assert.equal(listed.documents.at(-1)?.id, made.id);
  const file = fs
    .readdirSync(path.join(root, 'src/content/work'))
    .find((name) => name.endsWith('.md') && !Object.keys(FILES).includes(`src/content/work/${name}`));
  assert.ok(file !== undefined, 'a new file was made');
  assert.match(fs.readFileSync(path.join(root, 'src/content/work', file), 'utf8'), /^order: 31$/m);
});

test('a read-only collection lists no drag and refuses one, writing nothing', async () => {
  const LIVE: ContentCollection = { name: 'live', loader: { kind: 'custom' }, schema: WORK.schema };
  const root = project(FILES);
  await assert.rejects(service(root, [LIVE, WORK]).move({ collection: 'live', id: documentId('live', 'alpha'), after: undefined, before: undefined }));
  assert.equal(fs.readFileSync(path.join(root, 'src/content/work/alpha.md'), 'utf8'), FILES['src/content/work/alpha.md']);
});

test('a collection without an order field refuses a drag, and writes nothing', async () => {
  const root = project(FILES);
  const plain: ContentCollection = { ...WORK, schema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] } };
  const id = (slug: string) => documentId('work', slug);
  await assert.rejects(service(root, [plain]).move({ collection: 'work', id: id('alpha'), after: undefined, before: id('bravo') }), /no number field named/);
  assert.equal(fs.readFileSync(path.join(root, 'src/content/work/alpha.md'), 'utf8'), FILES['src/content/work/alpha.md']);
});

test('the edit contract carries a move and refuses one beside itself', () => {
  const move = { collection: 'work', id: 'work.0123456789abcdef', after: undefined, before: 'work.fedcba9876543210' };
  assert.deepEqual(parseAstroRemoteEdit({ operation: 'move', move }), { operation: 'move', move });
  assert.throws(() => parseAstroRemoteEdit({ operation: 'move', move: { ...move, before: move.id } }), /next to itself/);
  assert.throws(() => parseAstroRemoteEdit({ operation: 'move', move: { ...move, id: 42 } }));
  assert.throws(() => parseAstroRemoteEdit({ operation: 'move' }));
});

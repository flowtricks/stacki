// Goal: a multi-line literal a field prints from column 0 (`{\n  name: "A",\n}`) lands in the page under
// its attribute's line, as Prettier lays an attribute's object out, and writing it again never indents it
// twice. A value read back from the page (already indented), a one-line value and a string are written as
// they are.
// Method: `indentedValue` as a table, then `planIntent` setting the attribute on a generated fixture page
// (never a real project): new, replaced, and replaced again with the same printed literal, each result
// applied and read.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toFilePath, toIntentId } from '#dist/shared/core/brand.js';
import { decodeUtf8, encodeUtf8 } from '#dist/shared/core/span.js';
import { toIntent, type Operation } from '#dist/shared/engine/intent.js';
import { indentedValue, planIntent } from '#dist/shared/engine/planner.js';
import { applySplices } from '#dist/shared/engine/splice.js';
import type { Snapshot } from '#dist/shared/page/snapshot.js';
import { snapshotOf } from '../../simulator/project.ts';
import { anchorAt } from '../../simulator/oracleIntent.ts';

const PRINTED = '{\n  name: "A",\n  address: {\n    city: "Austin",\n  },\n}';

test('a value printed from column 0 moves under its line; anything else is written as it is', () => {
  assert.deepEqual(indentedValue({ type: 'expr', value: PRINTED }, '  '), {
    type: 'expr',
    value: '{\n    name: "A",\n    address: {\n      city: "Austin",\n    },\n  }',
  });
  const read = indentedValue({ type: 'expr', value: PRINTED }, '  ');
  assert.deepEqual(indentedValue(read, '  '), read, 'a value read back is not indented twice');
  assert.deepEqual(indentedValue({ type: 'expr', value: PRINTED }, ''), { type: 'expr', value: PRINTED }, 'a tag at column 0 needs nothing');
  assert.deepEqual(indentedValue({ type: 'expr', value: '{ a: 1 }' }, '    '), { type: 'expr', value: '{ a: 1 }' });
  assert.deepEqual(indentedValue({ type: 'string', value: 'a\nb' }, '  '), { type: 'string', value: 'a\nb' });
  assert.deepEqual(indentedValue({ type: 'bare' }, '  '), { type: 'bare' });
  // Blank lines stay blank: only lines with something on them move.
  assert.deepEqual(indentedValue({ type: 'expr', value: '[\n  1,\n\n  2,\n]' }, '  '), { type: 'expr', value: '[\n    1,\n\n    2,\n  ]' });
});

const PAGE = '---\n---\n<main>\n  <Card title="x" />\n</main>\n';

function written(snapshot: Snapshot, operation: Operation): Snapshot {
  const text = decodeUtf8(snapshot.bytes);
  assert.ok(text.ok);
  assert.ok(snapshot.projection.tag === 'valid');
  const card = snapshot.projection.nodes.find((node) => text.value.slice(node.span.start, node.span.end).startsWith('<Card'));
  assert.ok(card !== undefined, 'the fixture has its Card');
  const intent = toIntent({
    id: toIntentId('indent'),
    file: snapshot.path,
    authoredChecksum: snapshot.checksum,
    anchor: anchorAt(snapshot, card.path),
    operation,
  });
  const planned = planIntent({ authored: snapshot, current: snapshot }, intent);
  assert.ok(planned.ok, 'the edit plans');
  return snapshotOf(snapshot.path, applySplices(snapshot.bytes, planned.value.splices));
}

const textOf = (snapshot: Snapshot): string => {
  const decoded = decodeUtf8(snapshot.bytes);
  assert.ok(decoded.ok);
  return decoded.value;
};

test('set on a page: the literal sits under the tag, and the same value written again stays put', () => {
  const page = snapshotOf(toFilePath('/project/Page.astro'), encodeUtf8(PAGE));
  const set: Operation = { tag: 'set-attribute', name: 'data', value: { type: 'expr', value: PRINTED } };
  const first = written(page, set);
  const expected = '<Card title="x" data={{\n    name: "A",\n    address: {\n      city: "Austin",\n    },\n  }} />';
  assert.ok(textOf(first).includes(expected), textOf(first));
  const again = written(first, set);
  assert.equal(textOf(again), textOf(first), 'writing the same printed literal again changes nothing');
});

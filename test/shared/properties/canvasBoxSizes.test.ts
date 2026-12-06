// Goal: a group box's own size on the component canvas (canvasBoxSizes.ts) is stored, read and edited as Frame settings
// promise: Hug by default, Fixed where set; "All frames" at a depth reaches every group there and no group at another
// depth; a group's own value (This frame) wins over it and is said as an override; Reset gives the groups the scope's
// value; and the file keeps the sizes at the top level, round-tripping byte for byte.
//
// Method: the pure functions, driven through their public entry on files built by the parser, with the negative space
// of each: a group at another depth, a value no version writes, a malformed depth.
import assert from 'node:assert/strict';
import test from 'node:test';
import { EMPTY_CANVAS_FILE, parseComponentCanvasFile, parseComponentCanvasSource, serializeComponentCanvas } from '#dist/shared/properties/componentCanvas.js';
import { boxOverrides, boxSource, resolveBox, withBoxSize, withoutBoxOverrides } from '#dist/shared/properties/canvasBoxSizes.js';

const wrapper = 'src/components/wrapper/ContentWrapper.astro';
const groups = ['variant=columns', 'variant=split', 'variant=stack'];

test('a group hugs until a size is set, and All frames at a depth reaches no other depth', () => {
  assert.deepEqual(resolveBox(undefined, 1, 'variant=columns'), { width: 'hug', height: 'hug' });
  const all = withBoxSize(EMPTY_CANVAS_FILE, wrapper, { depth: 1, scope: '', side: 'width' }, 900);
  const settings = all.components[wrapper];
  for (const group of groups) {
    assert.deepEqual(resolveBox(settings, 1, group), { width: 900, height: 'hug' }, group);
  }
  assert.deepEqual(resolveBox(settings, 2, 'reverse=true&variant=columns'), { width: 'hug', height: 'hug' }, 'a group one level down');
  assert.equal(boxSource(settings, 1, 'variant=split', 'width'), '');
  assert.equal(boxSource(settings, 1, 'variant=split', 'height'), undefined);
});

test('This frame wins over All frames, is said as an override, and Reset gives it the scope’s value', () => {
  const all = withBoxSize(EMPTY_CANVAS_FILE, wrapper, { depth: 1, scope: '', side: 'width' }, 900);
  const own = withBoxSize(all, wrapper, { depth: 1, scope: 'variant=split', side: 'width' }, 'hug');
  const settings = own.components[wrapper];
  assert.equal(resolveBox(settings, 1, 'variant=split').width, 'hug');
  assert.equal(resolveBox(settings, 1, 'variant=columns').width, 900);
  assert.deepEqual(boxOverrides(settings, 1, groups, '', 'width'), ['variant=split']);
  assert.deepEqual(boxOverrides(settings, 1, groups, '', 'height'), [], 'the other side is nobody’s own');
  const reset = withoutBoxOverrides(own, wrapper, { depth: 1, scope: '', side: 'width' }, groups);
  assert.ok(groups.every((group) => resolveBox(reset.components[wrapper], 1, group).width === 900));
  // Cleared at every scope, nothing is left of the component.
  const cleared = withBoxSize(reset, wrapper, { depth: 1, scope: '', side: 'width' }, undefined);
  assert.equal(cleared.components[wrapper], undefined);
});

test('the sizes sit at the top level and round-trip; what no version writes is not set; a bad depth refuses the file', () => {
  const file = withBoxSize(EMPTY_CANVAS_FILE, wrapper, { depth: 2, scope: 'variant=columns', side: 'height' }, 480);
  const text = serializeComponentCanvas(file);
  const document: unknown = JSON.parse(text);
  assert.deepEqual(document, { version: 1, components: {}, boxSizes: { [wrapper]: { 2: { 'variant=columns': { height: 480 } } } } });
  const read = parseComponentCanvasSource(text);
  assert.ok(read.ok);
  assert.equal(serializeComponentCanvas(read.value), text, 'byte for byte');
  const later = parseComponentCanvasFile({ version: 1, components: {}, boxSizes: { [wrapper]: { 1: { '': { width: 'stretch', height: 300 } } } } });
  assert.deepEqual(later.components[wrapper]?.boxes, { 1: { '': { height: 300 } } }, 'an unknown side value is not set');
  assert.throws(() => parseComponentCanvasFile({ version: 1, components: {}, boxSizes: { [wrapper]: { zero: {} } } }), /keyed by depth/);
  assert.throws(() => withBoxSize(EMPTY_CANVAS_FILE, wrapper, { depth: 1, scope: '', side: 'width' }, 0), /pixels/, 'below the least size');
});

// Goal: the app takes only a well-formed word on whether a page covers its own canvas (shared/properties/pageBackdrop.ts).
// Method: the message a frame makes parses back to itself; every malformed one, as a page's own script could post, is
// refused. What the word does on screen is held by test/renderer/preview/pageBackdropChromium.test.js.
import assert from 'node:assert/strict';
import test from 'node:test';
import { pageBackdropMessage, parsePageBackdropMessage } from '#dist/shared/properties/pageBackdrop.js';

test('a frame’s message parses back to itself', () => {
  for (const covered of [true, false, 'unknown'] as const) {
    assert.deepEqual(parsePageBackdropMessage(pageBackdropMessage({ covered })), { type: 'avb:page-backdrop', covered });
  }
});

test('anything else is refused', () => {
  const refused: readonly unknown[] = [
    undefined,
    JSON.parse('null'),
    'avb:page-backdrop',
    {},
    { type: 'avb:page-scroll', covered: true },
    { type: 'avb:page-backdrop' },
    { type: 'avb:page-backdrop', covered: 'true' },
    { type: 'avb:page-backdrop', covered: 1 },
  ];
  for (const input of refused) {
    assert.equal(parsePageBackdropMessage(input), undefined);
  }
});

// Goal: the page context a preview frame sends the component canvas (its <html> and <body> attributes and its inline
// <head> styles) is trusted only after this parser, which bounds it and keeps Stacki's own markers and anything
// executable out, so a canvas page never carries more than its page's theme, fonts and cascade.
// Method: parse a known-good context, then each bad shape and each bound just past its limit, and the reply wrapper
// with the right and the wrong question id.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CANVAS_CONTEXT_LIMITS,
  CANVAS_CONTEXT_MESSAGE,
  canvasContextAttribute,
  canvasContextClasses,
  parseCanvasContextReply,
  parseCanvasPageContext,
} from '#dist/shared/properties/canvasPageContext.js';

const good = {
  html: { class: 'theme-dark stacki-designer', lang: 'en', 'data-theme': 'brand', 'data-avb-p': '0', onclick: 'x()' },
  body: { class: 'u-body', 'data-stacki-unmarked': '' },
  headStyles: ['@layer base, components;', '  ', '@font-face { font-family: Inter; }'],
};

test('a good context keeps the page’s own attributes and styles, without Stacki’s or a handler', () => {
  assert.deepEqual(parseCanvasPageContext(good), {
    html: { class: 'theme-dark', lang: 'en', 'data-theme': 'brand' },
    body: { class: 'u-body' },
    headStyles: ['@layer base, components;', '@font-face { font-family: Inter; }'],
  });
});

test('attribute names: plain ones only', () => {
  for (const name of ['class', 'style', 'lang', 'dir', 'data-theme']) {
    assert.equal(canvasContextAttribute(name), true, name);
  }
  for (const name of ['', 'onload', 'data-avb-d', 'data-stacki-ready', 'data-astro-cid-x', 'id', 'Class', 'x'.repeat(65)]) {
    assert.equal(canvasContextAttribute(name), false, name);
  }
  assert.equal(canvasContextClasses(' stacki-designer  a b '), 'a b');
});

test('each bad shape is refused whole', () => {
  for (const bad of [
    undefined,
    'x',
    [],
    { html: {}, body: {} },
    { html: [], body: {}, headStyles: [] },
    { html: { class: 1 }, body: {}, headStyles: [] },
    { html: {}, body: {}, headStyles: [1] },
    { html: {}, body: {}, headStyles: 'a{}' },
  ]) {
    assert.equal(parseCanvasPageContext(bad), undefined, JSON.stringify(bad));
  }
});

test('bounds: one past each limit is refused, the limit itself accepted', () => {
  const attributes = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, index) => [`data-a${index}`, 'v']));
  assert.ok(parseCanvasPageContext({ html: attributes(CANVAS_CONTEXT_LIMITS.attributesMax), body: {}, headStyles: [] }));
  assert.equal(parseCanvasPageContext({ html: attributes(CANVAS_CONTEXT_LIMITS.attributesMax + 1), body: {}, headStyles: [] }), undefined);
  const long = 'v'.repeat(CANVAS_CONTEXT_LIMITS.attributeValueCharsMax + 1);
  assert.equal(parseCanvasPageContext({ html: { class: long }, body: {}, headStyles: [] }), undefined);
  const styles = (count: number) => Array.from({ length: count }, () => 'a{}');
  assert.ok(parseCanvasPageContext({ html: {}, body: {}, headStyles: styles(CANVAS_CONTEXT_LIMITS.stylesMax) }));
  assert.equal(parseCanvasPageContext({ html: {}, body: {}, headStyles: styles(CANVAS_CONTEXT_LIMITS.stylesMax + 1) }), undefined);
  const css = 'a'.repeat(CANVAS_CONTEXT_LIMITS.styleCharsMax);
  assert.ok(parseCanvasPageContext({ html: {}, body: {}, headStyles: [css] }));
  assert.equal(parseCanvasPageContext({ html: {}, body: {}, headStyles: [css, 'b'] }), undefined);
});

test('a reply is heard only for its own question', () => {
  const reply = { type: CANVAS_CONTEXT_MESSAGE.reply, id: 7, context: good };
  assert.ok(parseCanvasContextReply(reply, 7));
  assert.equal(parseCanvasContextReply(reply, 8), undefined);
  assert.equal(parseCanvasContextReply({ ...reply, type: 'avb:alive-reply' }, 7), undefined);
  assert.equal(parseCanvasContextReply({ type: CANVAS_CONTEXT_MESSAGE.reply, id: 7 }, 7), undefined);
  assert.throws(() => parseCanvasContextReply(reply, 1.5), /whole-number id/);
});

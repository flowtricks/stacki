// Goal: the page context a preview frame sends the component canvas (its <html> and <body> attributes, its inline
// styles, stylesheets, SVG definitions, module scripts and inherited properties) is trusted only after this parser,
// which bounds it and keeps Stacki's own markers and anything executable out, so a canvas page never carries more than
// what its page gives its components. The question's component and selection are plain paths, or nothing.
// Method: parse a known-good context, then each bad shape and each bound just past its limit, and the reply wrapper
// with the right and the wrong question id. The new parts' own parsers: test/shared/properties/canvasPageAssets.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CANVAS_CONTEXT_MESSAGE,
  canvasContextAttribute,
  canvasContextClasses,
  canvasContextComponent,
  canvasContextSelection,
  parseCanvasContextReply,
  parseCanvasPageContext,
} from '#dist/shared/properties/canvasPageContext.js';

const assets = {
  sheets: [{ href: '/src/layouts/shapes.css', source: '/site/src/layouts/shapes.css' }, { href: '/link.css' }],
  definitions: ['<filter id="wobble"><feTurbulence></feTurbulence></filter>'],
  scripts: ['/src/layouts/Layout.astro?astro&type=script&index=0&lang.ts'],
  variables: { '--button-background': 'rgb(255, 120, 0)', 'font-size': '20px' },
};
const empty = { sheets: [], definitions: [], scripts: [], variables: {} };

const good = {
  html: { class: 'theme-dark stacki-designer', lang: 'en', 'data-theme': 'brand', 'data-avb-p': '0', onclick: 'x()' },
  body: { class: 'u-body', 'data-stacki-unmarked': '' },
  inlineStyles: ['@layer base, components;', '  ', '@font-face { font-family: Inter; }'],
  ...assets,
};

test('a good context keeps the page’s own attributes and styles, without Stacki’s or a handler', () => {
  assert.deepEqual(parseCanvasPageContext(good), {
    html: { class: 'theme-dark', lang: 'en', 'data-theme': 'brand' },
    body: { class: 'u-body' },
    inlineStyles: ['@layer base, components;', '@font-face { font-family: Inter; }'],
    ...assets,
  });
});

test('the question’s component and selection: plain paths, or nothing', () => {
  assert.equal(canvasContextComponent('src/components/Button.astro'), 'src/components/Button.astro');
  for (const bad of [undefined, 1, '', 'src/a.ts', 'src/"a".astro', 'src/../x.astro', 'src/a]b.astro']) {
    assert.equal(canvasContextComponent(bad), undefined, String(bad));
  }
  for (const path of ['0', '0.1.2', 'src/components/Card.astro|0.1']) {
    assert.equal(canvasContextSelection(path), path);
  }
  for (const bad of [undefined, 2, '', '0.', 'a', '0 1', '"0"', 'src/x.astro|', '0]']) {
    assert.equal(canvasContextSelection(bad), undefined, String(bad));
  }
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
    { html: {}, body: {}, ...empty },
    { html: [], body: {}, inlineStyles: [], ...empty },
    { html: { class: 1 }, body: {}, inlineStyles: [], ...empty },
    { html: {}, body: {}, inlineStyles: [1], ...empty },
    { html: {}, body: {}, inlineStyles: 'a{}', ...empty },
    { html: {}, body: {}, inlineStyles: [], ...empty, sheets: undefined },
    { html: {}, body: {}, inlineStyles: [], ...empty, definitions: ['<script>x()</script>'] },
    { html: {}, body: {}, inlineStyles: [], ...empty, scripts: ['https://cdn.example/a.js'] },
    { html: {}, body: {}, inlineStyles: [], ...empty, variables: { color: 'red; } a { b' } },
    { html: {}, body: {}, inlineStyles: [], sheets: [], definitions: [], scripts: [] },
  ]) {
    assert.equal(parseCanvasPageContext(bad), undefined, JSON.stringify(bad));
  }
});

// Rule 11: the page's own context is carried whole, however much it holds.
test('a page past every old cap is carried whole', () => {
  const attributes = Object.fromEntries(Array.from({ length: 500 }, (_, index) => [`data-a${index}`, 'v'.repeat(3_000)]));
  const inlineStyles = Array.from({ length: 300 }, (_, index) => `.a${index}{color:red}`.padEnd(2_000, ' '));
  const parsed = parseCanvasPageContext({ html: attributes, body: {}, inlineStyles, ...empty });
  assert.ok(parsed !== undefined);
  assert.equal(Object.keys(parsed.html).length, 500);
  assert.equal(parsed.inlineStyles.length, 300);
});

test('a reply is heard only for its own question', () => {
  const reply = { type: CANVAS_CONTEXT_MESSAGE.reply, id: 7, context: good };
  assert.ok(parseCanvasContextReply(reply, 7));
  assert.equal(parseCanvasContextReply(reply, 8), undefined);
  assert.equal(parseCanvasContextReply({ ...reply, type: 'avb:alive-reply' }, 7), undefined);
  assert.equal(parseCanvasContextReply({ type: CANVAS_CONTEXT_MESSAGE.reply, id: 7 }, 7), undefined);
  assert.throws(() => parseCanvasContextReply(reply, 1.5), /whole-number id/);
});

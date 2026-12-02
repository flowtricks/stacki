// Goal: the Content field's clipboard payload (src/features/props/richClipboard.ts) is a boundary.
// What a copy writes reads back as the same nodes; anything else under the same type — not JSON,
// another format or version, an unknown node, tag or attribute, a script link, a value, node count
// or nesting past its bound — is refused whole, so the paste falls back to the text beside it.
// The plain text a copy writes shows each chip as its `{expression}` and each break as a line.
// Method: the pure parser, writer and plain-text reader, over one known-good payload and one
// known-bad shape per rule.
const assert = require('node:assert/strict');
const load = require('../../helpers/rendererModule');
const { parseRichClipboard, richClipboardPayload, RICH_CLIPBOARD_LIMITS } = load('src/features/props/richClipboard.ts');
const { richPlainText } = load('src/features/props/richChipClipboard.ts');

const NODES = [
  { kind: 'text', value: 'Hello ' },
  { kind: 'expr', value: '{post.title}' },
  { kind: 'text', value: ' and ' },
  {
    kind: 'element',
    name: 'strong',
    props: {},
    children: [
      { kind: 'expr', value: '{text}' },
      { kind: 'element', name: 'br', props: {}, children: undefined },
      { kind: 'text', value: 'next' },
    ],
  },
  { kind: 'element', name: 'a', props: { href: { type: 'string', value: 'https://example.com' } }, children: [{ kind: 'text', value: 'link' }] },
];
const wrap = (nodes, extra = {}) => JSON.stringify({ format: 'stacki-inline', version: 1, nodes, ...extra });

// Known good: a copy's payload reads back as the same nodes, with a chip's preview left behind.
const payload = richClipboardPayload(NODES);
assert.equal(typeof payload, 'string');
const parsed = parseRichClipboard(payload);
assert.deepEqual(JSON.parse(JSON.stringify(parsed)), JSON.parse(JSON.stringify(NODES)));
assert.deepEqual(parseRichClipboard(richClipboardPayload([{ kind: 'expr', value: '{title}', preview: 'Shown' }])), [{ kind: 'expr', value: '{title}' }]);
assert.deepEqual(parseRichClipboard(wrap([])), []);
assert.deepEqual(parseRichClipboard(wrap([{ kind: 'element', name: 'a', props: { href: { type: 'string', value: '/about' } }, children: [] }]))?.length, 1);
assert.deepEqual(
  parseRichClipboard(wrap([{ kind: 'element', name: 'a', props: { href: { type: 'string', value: 'mailto:a@b.c' } }, children: [] }]))?.length,
  1,
);

// Known bad: each shape is refused whole.
const bad = {
  empty: '',
  notJSON: '{nodes',
  array: '[]',
  nullValue: 'null',
  otherFormat: JSON.stringify({ format: 'other', version: 1, nodes: [] }),
  otherVersion: JSON.stringify({ format: 'stacki-inline', version: 2, nodes: [] }),
  nodesNotArray: wrap({}),
  nodeNotObject: wrap(['text']),
  unknownKind: wrap([{ kind: 'component', value: 'x' }]),
  textNotString: wrap([{ kind: 'text', value: 5 }]),
  exprNoBraces: wrap([{ kind: 'expr', value: 'title' }]),
  exprNested: wrap([{ kind: 'expr', value: '{a{b}}' }]),
  scriptTag: wrap([{ kind: 'element', name: 'script', props: {}, children: [] }]),
  upperTag: wrap([{ kind: 'element', name: 'STRONG', props: {}, children: [] }]),
  unknownAttribute: wrap([{ kind: 'element', name: 'span', props: { onclick: { type: 'string', value: 'x()' } }, children: [] }]),
  bareAttribute: wrap([{ kind: 'element', name: 'span', props: { class: { type: 'bare' } }, children: [] }]),
  scriptLink: wrap([{ kind: 'element', name: 'a', props: { href: { type: 'string', value: ' JavaScript:alert(1)' } }, children: [] }]),
  dataLink: wrap([{ kind: 'element', name: 'a', props: { href: { type: 'string', value: 'data:text/html,x' } }, children: [] }]),
  breakWithChildren: wrap([{ kind: 'element', name: 'br', props: {}, children: [] }]),
  elementNoChildren: wrap([{ kind: 'element', name: 'em', props: {} }]),
  oneBadAmongGood: wrap([{ kind: 'text', value: 'ok' }, { kind: 'expr', value: '{x}' }, { kind: 'mystery' }]),
  valueTooLong: wrap([{ kind: 'text', value: 'x'.repeat(RICH_CLIPBOARD_LIMITS.valueCharsMax + 1) }]),
  tooManyNodes: wrap(Array.from({ length: RICH_CLIPBOARD_LIMITS.nodesMax + 1 }, () => ({ kind: 'text', value: 'x' }))),
  payloadTooLong: wrap([{ kind: 'text', value: 'x'.repeat(RICH_CLIPBOARD_LIMITS.payloadCharsMax) }]),
};
let deep = [{ kind: 'text', value: 'x' }];
for (let level = 0; level <= RICH_CLIPBOARD_LIMITS.depthMax + 1; level++) {
  deep = [{ kind: 'element', name: 'span', props: {}, children: deep }];
}
bad.tooDeep = wrap(deep);
for (const [name, raw] of Object.entries(bad)) {
  assert.equal(parseRichClipboard(raw), undefined, `refused: ${name}`);
}

// Just inside the bounds still reads.
assert.equal(
  parseRichClipboard(wrap(Array.from({ length: RICH_CLIPBOARD_LIMITS.nodesMax }, () => ({ kind: 'text', value: 'x' }))))?.length,
  RICH_CLIPBOARD_LIMITS.nodesMax,
);
let atDepth = [{ kind: 'text', value: 'x' }];
for (let level = 0; level < RICH_CLIPBOARD_LIMITS.depthMax; level++) {
  atDepth = [{ kind: 'element', name: 'span', props: {}, children: atDepth }];
}
assert.equal(parseRichClipboard(wrap(atDepth))?.length, 1);

// A copy too big to carry writes no payload rather than a cut-off one.
assert.equal(richClipboardPayload([{ kind: 'text', value: 'x'.repeat(RICH_CLIPBOARD_LIMITS.payloadCharsMax) }]), undefined);

// Plain text for other apps.
assert.equal(richPlainText(NODES), 'Hello {post.title} and {text}\nnextlink');
assert.equal(richPlainText([]), '');
console.log('rich clipboard: ok');

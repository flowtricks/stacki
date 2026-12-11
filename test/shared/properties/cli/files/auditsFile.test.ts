// Goal: the audits registry accepts a document written the way the app writes `.stacki/audits.json`, and refuses what the app would ignore or reject.
// Method: build a realistic document (finding and page ignores, check overrides), run it through the registry check and the app parser
// (refusalOfSource), then check known-bad shapes: unknown key, wrong type, out-of-bounds, missing required, legacy-free closed world. The retired
// fields (`tokens`, `placeholders`, `customAudits`) are not settings the CLI knows: a file holding them still reads, and the canonical writer drops them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUDITS_FILE } from '#dist/shared/properties/cli/files/auditsFile.js';
import { refusalOfSource, serializeDocument } from '#dist/shared/properties/cli/stackiFiles.js';
import { checkValue } from '#dist/shared/properties/cli/stackiSchema.js';

const schema = { kind: 'object', fields: AUDITS_FILE.fields } as const;
const good = {
  version: 2,
  ignored: [{ id: 'duplicate-id|src/pages/index.astro|0.3|id="hero"', reason: 'Two heroes on purpose' }],
  ignoredPages: [{ file: 'src/pages/legal.astro', reason: 'Copy comes from the lawyers' }],
  checks: { 'style-layer': { enabled: false }, 'link-broken': { priority: 'high' } },
};

test('a document the app writes passes the registry and the parser', () => {
  assert.equal(checkValue(schema, good, 'audits'), undefined);
  assert.equal(refusalOfSource(AUDITS_FILE, serializeDocument(AUDITS_FILE, good)), undefined);
  assert.equal(checkValue(schema, AUDITS_FILE.empty, 'audits'), undefined);
});

test('a file with the retired fields still reads, in any shape, and the canonical writer drops them', () => {
  const tokens = { properties: ['padding*'], colors: true, px: true, sizes: 'yes', allowedUnits: ['furlong'] };
  const live = { ...good, checks: { 'token-value': { enabled: false } } };
  const document = { ...live, tokens, placeholders: ['lorem ipsum', 42], customAudits: [{ id: 'x', match: { pattern: '(' } }] };
  assert.notEqual(checkValue(schema, document, 'audits'), undefined, 'a retired key is not a setting the CLI sets');
  assert.equal(refusalOfSource(AUDITS_FILE, JSON.stringify(document)), undefined, 'the app parser still reads the file');
  const written: unknown = JSON.parse(serializeDocument(AUDITS_FILE, document));
  assert.deepEqual(written, live, 'only the live fields are written');
  assert.equal(AUDITS_FILE.fields['tokens'], undefined, 'the schema no longer lists them');
  assert.equal(AUDITS_FILE.fields['customAudits'], undefined);
});

test('the canonical writer leaves out settings at their defaults', () => {
  const text = serializeDocument(AUDITS_FILE, { version: 2, ignored: [], checks: {} });
  assert.deepEqual(JSON.parse(text), { version: 2, ignored: [] });
});

// JSON.parse makes __proto__ an own key, as a hand-edited file would.
const prototypeDocument: unknown = JSON.parse('{"version":2,"ignored":[],"checks":{"__proto__":{}}}');
const bad: ReadonlyArray<readonly [string, unknown]> = [
  ['an unknown top-level key', { ...good, ignoreed: [] }],
  ['an unknown check key', { ...good, checks: { 'style-layer': { enable: false } } }],
  ['a wrong type', { ...good, ignored: 'none' }],
  ['a bad priority', { ...good, checks: { a: { priority: 'urgent' } } }],
  ['a check id that is not one', { ...good, checks: { 'Not An Id': { enabled: false } } }],
  ['an empty ignore id', { ...good, ignored: [{ id: '', reason: 'x' }] }],
  ['a missing reason', { ...good, ignored: [{ id: 'a' }] }],
  ['a missing version', { ignored: [] }],
  ['a missing ignored list', { version: 2 }],
  ['a prototype key in checks', prototypeDocument],
];
for (const [name, document] of bad) {
  test(`the registry refuses ${name}`, () => {
    assert.notEqual(checkValue(schema, document, 'audits'), undefined);
  });
}

test('the registry takes a list and notes of any size', () => {
  const ignored = Array.from({ length: 3_000 }, (_, index) => ({ id: `id-${index}-${'x'.repeat(2_000)}`, reason: 'y'.repeat(2_000) }));
  assert.equal(checkValue(schema, { ...good, ignored }, 'audits'), undefined);
});

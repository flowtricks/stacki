// Goal: the scanner reads the kinds of item a list of a union holds from the
// prop's TypeScript type, the prop model and the schema carry them, and both
// boundary parsers refuse every bad shape; an object's optional members say so.
//
// Method: small components run through parsePropSchema (the model's schema
// projection) for each supported union (words and an object, aliases of one,
// a discriminated union of objects) and for the nearby types that must NOT
// gain kinds (one kind, literal choices, numbers, nested lists, functions).
// Then listVariantsOf on hand-made controls, parsePropModel on a list control
// with variants, and parseField on schema fields, one bad change at a time.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { parsePropSchema } = require('#dist/electron/parse/astroParser.js');
const { listVariantsOf } = require('#dist/electron/parse/propModel/listVariants.js');
const { parsePropModel, PROP_MODEL_LIMITS } = require('#dist/shared/properties/propModel.js');
const { parseField, PROP_ITEM_VARIANTS_MAX } = require('#dist/shared/properties/propSchema.js');

const read = (frontmatter, name = 'x') => parsePropSchema(`---\n${frontmatter}\n---\n<div />`).find((entry) => entry.name === name);
const declared = (typeText) => read(`interface Props {\n  x: ${typeText};\n}`);
const kinds = (field) =>
  field.itemVariants?.map((variant) =>
    variant.kind === 'text' ? 'text' : `${variant.tag?.value ?? ''}{${variant.shape.map((member) => member.name).join(',')}}`,
  );

test('a list of words and objects holds two kinds of item', () => {
  for (const type of [
    '(string | { src: string; alt: string })[]',
    'Array<string | { src: string; alt: string }>',
    'readonly ({ src: string; alt: string } | string)[]',
  ]) {
    assert.deepEqual(kinds(declared(type)).sort(), ['text', '{src,alt}'], type);
  }
  // The item kind the list had before stays, for every reader that predates the kinds.
  assert.equal(declared('(string | { src: string; alt: string })[]').itemKind, 'text');
});

test('aliases of a union are followed, even one holding an object’s braces', () => {
  const field = read(`type Part = string | { src: string; alt: string };\ninterface Props {\n  x: Part[];\n}`);
  assert.deepEqual(kinds(field), ['text', '{src,alt}']);
  const named = read(`type A = { type: 'a'; a: string };\ntype B = { type: 'b'; b: number };\ntype Item = A | B;\ninterface Props {\n  x: Item[];\n}`);
  assert.deepEqual(kinds(named), ['a{type,a}', 'b{type,b}']);
});

test('a discriminated union: each object kind carries its tag, and optional members say so', () => {
  const field = declared(`Array<{ type: "text"; text: string } | { type: 'image'; src: string; alt?: string }>`);
  assert.deepEqual(kinds(field), ['text{type,text}', 'image{type,src,alt}']);
  const image = field.itemVariants[1];
  assert.deepEqual(
    image.shape.find((member) => member.name === 'alt'),
    { name: 'alt', type: 'string', optional: true },
  );
  assert.equal(image.shape.find((member) => member.name === 'src').optional, undefined, 'a required member carries no flag');
  const untagged = declared('({ kind?: "a"; a: string } | { b: string })[]');
  assert.equal(untagged.itemVariants[0].tag, undefined, 'an optional literal member is no tag');
});

test('the nearby types gain no kinds', () => {
  for (const type of [
    'string[]',
    "('a' | 'b')[]",
    '(string | number)[]',
    '{ a: string }[]',
    '(string | string[])[]',
    '(string | (() => void))[]',
    '(string | { a: string } | number)[]',
    'unknown[]',
    '[string, { a: string }]',
  ]) {
    assert.equal(declared(type).itemVariants, undefined, type);
  }
});

test('listVariantsOf: words once, objects each, anything else none, bounded', () => {
  const group = (name) => ({ kind: 'group', fields: [{ name, typeText: 'string', control: { kind: 'text' }, presence: 'required' }] });
  assert.deepEqual(listVariantsOf([{ kind: 'text' }, { kind: 'text' }, group('a')]), [{ kind: 'text' }, group('a')]);
  assert.equal(listVariantsOf([group('a')]), undefined, 'one part');
  assert.equal(listVariantsOf([{ kind: 'text' }, { kind: 'text' }]), undefined, 'words only');
  assert.equal(listVariantsOf([{ kind: 'text' }, { kind: 'switch' }]), undefined);
  const nine = Array.from({ length: PROP_MODEL_LIMITS.listVariantsMax + 1 }, (_, index) => group(`m${index}`));
  assert.equal(listVariantsOf(nine), undefined, 'past the bound');
  assert.equal(listVariantsOf(nine.slice(1)).length, PROP_MODEL_LIMITS.listVariantsMax);
});

const MODEL = (variants) => ({
  declaration: 'interface',
  unions: [],
  props: [
    {
      name: 'parts',
      typeText: 'x',
      control: { kind: 'list', item: { kind: 'text' }, variants },
      presence: 'required',
      declared: true,
      nullable: false,
      fallback: { kind: 'none' },
      documentation: '',
      tooltip: '',
      group: undefined,
      deprecated: undefined,
      format: undefined,
      recognition: { source: 'type' },
      usage: 'read',
    },
  ],
});
const GROUP = { kind: 'group', fields: [{ name: 'src', typeText: 'string', control: { kind: 'text' }, presence: 'required' }] };

test('parsePropModel keeps a list’s kinds and refuses bad ones', () => {
  assert.deepEqual(parsePropModel(MODEL([{ kind: 'text' }, GROUP])).props[0].control.variants, [{ kind: 'text' }, GROUP]);
  assert.equal(parsePropModel(MODEL(undefined)).props[0].control.variants, undefined);
  assert.throws(() => parsePropModel(MODEL([GROUP])), /at least two kinds/);
  assert.throws(() => parsePropModel(MODEL([{ kind: 'text' }, { kind: 'switch' }])), /text or a group/);
  assert.throws(() => parsePropModel(MODEL('text')), /expected array/);
  const many = Array.from({ length: PROP_MODEL_LIMITS.listVariantsMax + 1 }, () => GROUP);
  assert.throws(() => parsePropModel(MODEL(many)), /exceeds|array/);
});

const FIELD = (itemVariants) => ({ name: 'parts', type: 'code', optional: false, itemVariants });
const IMAGE = {
  kind: 'object',
  shape: [
    { name: 'src', type: 'string' },
    { name: 'alt', type: 'string', optional: true },
  ],
};

test('parseField keeps the kinds and refuses bad shapes', () => {
  assert.deepEqual(parseField(FIELD([{ kind: 'text' }, IMAGE]), 'parts').itemVariants, [{ kind: 'text' }, IMAGE]);
  const tagged = { ...IMAGE, tag: { key: 'src', value: 'x' } };
  assert.deepEqual(parseField(FIELD([{ kind: 'text' }, tagged]), 'parts').itemVariants[1].tag, { key: 'src', value: 'x' });
  const bad = [
    [[IMAGE], /at least two kinds/],
    [[{ kind: 'text' }, { kind: 'number' }], /expected text or object/],
    [[{ kind: 'text' }, { kind: 'object', shape: [] }], /an object kind has a member/],
    [[{ kind: 'text' }, { ...IMAGE, tag: { key: 'nope', value: 'x' } }], /the tag names a member/],
    [[{ kind: 'text' }, { ...IMAGE, tag: { key: '', value: 'x' } }], /non-empty/],
    [[{ kind: 'text' }, { kind: 'object', shape: [{ name: 'a', type: 'string', optional: 'yes' }] }], /optional/],
    [Array.from({ length: PROP_ITEM_VARIANTS_MAX + 1 }, () => IMAGE), /exceeds/],
    ['text', /expected array/],
  ];
  for (const [variants, message] of bad) {
    assert.throws(() => parseField(FIELD(variants), 'parts'), message, JSON.stringify(variants).slice(0, 80));
  }
});

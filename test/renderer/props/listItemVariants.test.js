// Goal: the kinds of item a mixed list holds (listItemVariants.ts), the object
// prop's read and write (objectGroupValue.ts) and the field icon type
// (FieldTypeIcon.tsx fieldIconType) are what the panel needs, on known-good
// and known-bad shapes.
//
//   node test/renderer/props/listItemVariants.test.js
//
// Method: the pure modules loaded through the renderer module loader, fed
// declared kinds as the schema carries them and items as the list reader
// reads them. Each rule is checked with its negative space: one kind is no
// kinds, code names no kind, an object no kind fits is undefined, a value that
// is not one object literal is not fields, and the bounds are held.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const load = require('../../helpers/rendererModule');
const { arrayItems } = load('src/features/props/arrayValue.ts');
const variantsModule = load('src/features/props/listItemVariants.ts');
const { listVariantsOf, inferredVariantsOf, variantOfItem, blankItemOfVariant, editableShape, imageAltOf, imageSourceOf, richTextItems } = variantsModule;
const { objectGroupShape, objectGroupFieldsOf, objectGroupText, requiredMembers } = load('src/features/props/objectGroupValue.ts');
const { itemShapeOf } = load('src/features/props/listItemShape.ts');
const { fieldIconType } = load('src/features/props/FieldTypeIcon.tsx');

const items = (source) => arrayItems(source, 0, 'bindable');
const looks = (variants) => variants.map((variant) => (variant.kind === 'text' ? 'text' : `${variant.look}:${variant.name}`));

const WORDS_AND_IMAGES = [
  { kind: 'text' },
  {
    kind: 'object',
    shape: [
      { name: 'src', type: 'other' },
      { name: 'alt', type: 'string' },
    ],
  },
];
const BLOCKS = [
  {
    kind: 'object',
    shape: [
      { name: 'type', type: 'string' },
      { name: 'text', type: 'string' },
    ],
    tag: { key: 'type', value: 'text' },
  },
  {
    kind: 'object',
    shape: [
      { name: 'type', type: 'string' },
      { name: 'src', type: 'string' },
      { name: 'alt', type: 'string', optional: true },
    ],
    tag: { key: 'type', value: 'image' },
  },
  {
    kind: 'object',
    shape: [
      { name: 'type', type: 'string' },
      { name: 'quote', type: 'string' },
      { name: 'author', type: 'string' },
    ],
    tag: { key: 'type', value: 'quote' },
  },
];

test('declared kinds: words and images, a discriminated union named by its tags', () => {
  const mixed = listVariantsOf(WORDS_AND_IMAGES, []);
  assert.deepEqual(looks(mixed), ['text', 'image:Src'], 'an object with an image member is an image');
  const blocks = listVariantsOf(BLOCKS, []);
  assert.deepEqual(looks(blocks), ['text:Text', 'image:Image', 'object:Quote']);
  assert.deepEqual(
    blocks.map((variant) => variant.id),
    ['tag:text', 'tag:image', 'tag:quote'],
  );
  assert.deepEqual(
    editableShape(blocks[2]).map((member) => member.name),
    ['quote', 'author'],
    'the tag is not a field',
  );
  assert.equal(editableShape(mixed[0]), undefined, 'words have no fields');
});

test('words are rich text only beside images; beside value objects they are plain words', () => {
  assert.equal(richTextItems(listVariantsOf(WORDS_AND_IMAGES, [])), true, 'words between pictures are prose');
  const options = [
    { kind: 'text' },
    {
      kind: 'object',
      shape: [
        { name: 'value', type: 'string' },
        { name: 'label', type: 'string' },
      ],
    },
  ];
  assert.equal(richTextItems(listVariantsOf(options, [])), false, 'a Select’s option words are one line');
  assert.equal(richTextItems(listVariantsOf(BLOCKS, [])), false, 'no words kind, nothing rich');
  assert.equal(richTextItems(inferredVariantsOf(items('["One", { value: "b", label: "B" }]'))), false, 'inferred the same way');
  assert.equal(richTextItems(inferredVariantsOf(items('["One", { src: "/a.png", alt: "A" }]'))), true);
  assert.equal(richTextItems([]), false, 'one kind is no kinds');
});

test('declared kinds win over the items; fewer than two declared falls back to the items', () => {
  assert.deepEqual(looks(listVariantsOf(WORDS_AND_IMAGES, items('[{ a: 1 }, { b: 2 }]'))), ['text', 'image:Src']);
  assert.deepEqual(looks(listVariantsOf([{ kind: 'text' }], items('["a", { src: "/x.png", alt: "" }]'))), ['text', 'image:Src']);
  assert.deepEqual(listVariantsOf(undefined, items('["a", "b"]')), [], 'one kind is no kinds');
  assert.deepEqual(listVariantsOf(undefined, items('[{ a: 1 }, { a: 2 }]')), [], 'objects of one shape are one kind');
  assert.deepEqual(listVariantsOf(undefined, []), []);
});

test('inferred kinds: words, objects grouped by tag, else by their members', () => {
  assert.deepEqual(looks(inferredVariantsOf(items('["One", { src: "/a.png", alt: "A" }, "Two", { src: "/b.png", alt: "" }]'))), ['text', 'image:Src']);
  assert.deepEqual(looks(inferredVariantsOf(items('[{ type: "text", text: "Hi" }, { type: "quote", quote: "Q", author: "A" }]'))), [
    'text:Text',
    'object:Quote',
  ]);
  assert.deepEqual(looks(inferredVariantsOf(items('[{ title: "A" }, { href: "/x", label: "Go" }]'))), ['object:Title', 'link:Href']);
  assert.deepEqual(looks(inferredVariantsOf(items('[card.title, 3]'))), [], 'code and numbers are not words');
  const many = `[${Array.from({ length: 12 }, (_, index) => `{ k${index}: "" }`).join(', ')}]`;
  assert.equal(inferredVariantsOf(items(many)).length, 12, 'every kind the items show');
});

test('two kinds that read alike are told apart', () => {
  const variants = listVariantsOf(undefined, items('["Words", { text: "Words in an object" }]'));
  assert.deepEqual(looks(variants), ['text', 'object:Text'], 'the object is named for its member, not drawn as a second Text');
});

test('which kind an item is', () => {
  const mixed = listVariantsOf(WORDS_AND_IMAGES, []);
  const [words, picture, code, odd] = items('["Hi", { src: "/a.png", alt: "A" }, greeting, { width: 3 }]');
  assert.equal(variantOfItem(words, mixed)?.kind, 'text');
  assert.equal(variantOfItem(picture, mixed)?.look, 'image');
  assert.equal(variantOfItem(code, mixed), undefined, 'code names no kind');
  assert.equal(variantOfItem(odd, mixed), undefined, 'an object no kind fits');
  const blocks = listVariantsOf(BLOCKS, []);
  const [quote, untagged] = items('[{ type: "quote", quote: "Q", author: "A", src: "/x.png" }, { type: "video", src: "/v.mp4" }]');
  assert.equal(variantOfItem(quote, blocks)?.id, 'tag:quote', 'the tag decides, whatever else the item holds');
  assert.equal(variantOfItem(untagged, blocks), undefined, 'an unknown tag is no kind');
});

test('a new item of a kind', () => {
  const mixed = listVariantsOf(WORDS_AND_IMAGES, []);
  assert.deepEqual(blankItemOfVariant(mixed[0], '"'), { text: '', quote: '"' });
  assert.deepEqual(
    blankItemOfVariant(mixed[1], "'").fields.map((field) => [field.key, field.text, field.quote]),
    [
      ['src', '', "'"],
      ['alt', '', "'"],
    ],
  );
  const quote = blankItemOfVariant(listVariantsOf(BLOCKS, [])[2], '"');
  assert.deepEqual(
    quote.fields.map((field) => [field.key, field.text]),
    [
      ['type', 'quote'],
      ['quote', ''],
      ['author', ''],
    ],
    'the tag is written in',
  );
  assert.throws(() => blankItemOfVariant(mixed[0], 'x'), /a quote is one/);
});

test('an image item’s alt text and source', () => {
  const mixed = listVariantsOf(WORDS_AND_IMAGES, []);
  const [withAlt, withoutAlt, blankAlt] = items('[{ src: "/a.png", alt: "A paw" }, { src: paw }, { src: "/b.png", alt: "  " }]');
  assert.equal(imageAltOf(withAlt), 'A paw');
  assert.equal(imageAltOf(withoutAlt), undefined);
  assert.equal(imageAltOf(blankAlt), undefined, 'blank alt text is none');
  assert.equal(imageSourceOf(withoutAlt, mixed[1])?.text, 'paw', 'code in src is kept for the import lookup');
  assert.equal(imageSourceOf(withAlt, mixed[0]), undefined, 'words have no source');
});

const SCENE = {
  type: 'code',
  codeKind: 'object',
  shape: [
    { name: 'src', type: 'other' },
    { name: 'alt', type: 'string', optional: true },
  ],
};

test('an object prop’s fields: which props have them', () => {
  assert.deepEqual(
    objectGroupShape(SCENE).map((member) => [member.name, member.kind]),
    [
      ['src', 'image'],
      ['alt', 'text'],
    ],
  );
  assert.equal(objectGroupShape({ ...SCENE, shapeIsList: true }), undefined, 'a list of objects is a list');
  assert.equal(objectGroupShape({ ...SCENE, codeKind: undefined }), undefined);
  assert.equal(objectGroupShape({ ...SCENE, shape: [] }), undefined, 'a type that names no field');
  assert.deepEqual([...requiredMembers(SCENE.shape)], ['src']);
});

test('an object prop’s value read as fields, and what is not one object', () => {
  assert.deepEqual(objectGroupFieldsOf(undefined), []);
  assert.deepEqual(objectGroupFieldsOf('  '), []);
  assert.deepEqual(
    objectGroupFieldsOf('{ src: paw, alt: "A" }').map((field) => [field.key, field.text, field.quote]),
    [
      ['src', 'paw', undefined],
      ['alt', 'A', '"'],
    ],
  );
  for (const bad of ['paw', '[{ a: 1 }]', 'make({ a: 1 })', '{ a: 1 } && b', '{ ...rest }', '{ a }']) {
    assert.equal(objectGroupFieldsOf(bad), undefined, bad);
  }
});

test('an object prop written back: the file’s order, unknown keys kept, nothing given is nothing written', () => {
  const shape = itemShapeOf(SCENE.shape);
  const required = requiredMembers(SCENE.shape);
  const original = objectGroupFieldsOf('{ extra: 1, src: paw }');
  const edited = [
    { key: 'src', keyQuote: undefined, text: 'paw', quote: undefined },
    { key: 'alt', keyQuote: undefined, text: 'A paw', quote: "'" },
    { key: 'extra', keyQuote: undefined, text: '1', quote: undefined },
  ];
  assert.equal(objectGroupText(edited, original, shape, required, "'"), "{ extra: 1, src: paw, alt: 'A paw' }");
  const cleared = edited.map((field) => (field.key === 'alt' ? { ...field, text: '' } : field));
  assert.equal(objectGroupText(cleared, original, shape, required, "'"), '{ extra: 1, src: paw }', 'an empty optional field is left out');
  const blank = [
    { key: 'src', keyQuote: undefined, text: '', quote: '"' },
    { key: 'alt', keyQuote: undefined, text: '', quote: '"' },
  ];
  assert.equal(objectGroupText(blank, [], shape, required, '"'), undefined, 'nothing given: the prop is unset');
  const requiredEmpty = objectGroupFieldsOf('{ src: "" }');
  assert.equal(objectGroupText(blank, requiredEmpty, shape, required, '"'), '{ src: "" }', 'a required field the file wrote stays');
});

test('the field icon type: lists are lists, everything else keeps its own', () => {
  assert.equal(fieldIconType({ type: 'code' }), 'list');
  assert.equal(fieldIconType({ type: 'code', codeKind: 'object' }), 'code');
  assert.equal(fieldIconType({ type: 'other', codeKind: 'opaque' }), 'other');
  for (const type of ['string', 'number', 'boolean', 'enum', 'attrs', 'style', 'other']) {
    assert.equal(fieldIconType({ type }), type);
  }
});

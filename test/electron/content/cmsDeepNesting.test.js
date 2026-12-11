// Goal: a CMS document nests as deeply as the person made it. Its types and values load, cross to
// the panel, and are written back at any depth, including a schema type that holds itself.
// Method: a schema with self-referencing and mutually referencing types plus a long chain of
// distinct ones, and page-builder values thousands of levels deep (far past any call stack a
// recursive walk would survive), sent the way the panel gets them (wired, serialized, parsed).
const test = require('node:test');
const assert = require('node:assert/strict');
const { definedTypes, sanityDocumentSchema } = require('#dist/electron/content/sanitySchema.js');
const { documentFields, inferType, assetRefs } = require('#dist/electron/content/sanityFields.js');
const { astroSchemaFields } = require('#dist/electron/content/astroRemoteSchema.js');
const { boundValue } = require('#dist/electron/content/payloadValues.js');
const { parseRemoteDocument, parseRemoteWrite } = require('#dist/shared/properties/cmsRemote.js');
const { parseRemoteValue } = require('#dist/shared/properties/cmsRemoteSchema.js');
const { wireRemoteDocument } = require('#dist/shared/properties/cmsRemoteTypeWire.js');

const CHAIN = 400;
const DEEP = 20_000;

const SCHEMA = [
  `defineType({ name: "page", type: "document", fields: [
    { name: "menu", type: "menuItem" },
    { name: "sections", type: "array", of: [{ type: "section" }] },
    { name: "chain", type: "level0" },
  ] })`,
  `defineType({ name: "menuItem", type: "object", fields: [
    { name: "label", type: "string" },
    { name: "child", type: "menuItem" },
    { name: "items", type: "array", of: [{ type: "menuItem" }] },
  ] })`,
  `defineType({ name: "section", type: "object", fields: [{ name: "columns", type: "array", of: [{ type: "column" }] }] })`,
  `defineType({ name: "column", type: "object", fields: [{ name: "sections", type: "array", of: [{ type: "section" }] }] })`,
  ...Array.from(
    { length: CHAIN },
    (_, level) => `defineType({ name: "level${level}", type: "object", fields: [{ name: "next", type: "level${level + 1}" }] })`,
  ),
  `defineType({ name: "level${CHAIN}", type: "object", fields: [{ name: "label", type: "string" }] })`,
  `defineType({ name: "loop", type: "array", of: [{ type: "loop" }] })`,
].join('\n');

const named = new Map(definedTypes(SCHEMA));

const sent = (fields) => {
  const document = { id: 'about', type: 'page', status: 'published', fields, assets: [], editedAt: undefined, publishedAt: undefined, editURL: undefined };
  // JSON is what Studio sends, and it refuses a cycle, as Electron's bridge refuses great depth.
  return parseRemoteDocument(JSON.parse(JSON.stringify(wireRemoteDocument(document))));
};

const field = (type, name) => type.fields.find((each) => each.name === name);

// Blocks inside blocks, `levels` deep, with a picture at the bottom.
const nested = (levels) => {
  let block = { _type: 'leaf', _key: 'k', text: 'bottom', image: { _type: 'image', asset: { _ref: 'image-abc-1x1-png' } } };
  for (let level = 0; level < levels; level++) {
    block = { _type: 'box', _key: `k${level}`, children: [block] };
  }
  return [block];
};

// The bottom block of `nested`, and the type that reaches it.
const bottom = (type, value) => {
  let list = type;
  let item = value[0];
  let member = list.of.find((each) => each.name === item._type);
  while (item.children !== undefined) {
    list = field(member, 'children').type;
    item = item.children[0];
    member = list.of.find((each) => each.name === item._type);
    assert.ok(member, `a type for ${item._type}`);
  }
  return { member, item };
};

test('a type that holds itself reads, crosses to the panel, and still holds itself', () => {
  const schema = sanityDocumentSchema(named, 'page');
  const [menu, sections, chain] = sent(documentFields({ _type: 'page' }, schema)).fields;
  assert.equal(field(menu.type, 'child').type, menu.type);
  assert.equal(field(menu.type, 'items').type.of[0], menu.type);
  assert.equal(field(field(sections.type.of[0], 'columns').type.of[0], 'sections').type.of[0], sections.type.of[0]);
  let type = chain.type;
  for (let level = 0; level < CHAIN; level++) {
    type = field(type, 'next').type;
  }
  assert.equal(field(type, 'label').type.kind, 'string');
});

test('a type that is only itself says nothing, rather than never ending', () => {
  const loops = new Map([...named, ['bad', 'name: "bad", type: "document", fields: [{ name: "a", type: "loop" }]']]);
  assert.ok(sanityDocumentSchema(loops, 'bad'));
});

test('a deeply nested document with no schema loads with a type for every level', () => {
  const value = nested(300);
  const [sections] = sent(documentFields({ _type: 'page', sections: value }, undefined)).fields;
  const { member, item } = bottom(sections.type, sections.value);
  assert.equal(item.text, 'bottom');
  assert.equal(field(member, 'text').type.kind, 'string');
});

test('blocks of one kind share every field and child kind any of them holds', () => {
  const type = inferType([
    { _type: 'box', children: [{ _type: 'a', one: 'x' }] },
    { _type: 'box', title: 't', children: ['b', 'c', 'd', 'e', 'f'].map((name) => ({ _type: name })) },
  ]);
  const [box] = type.of;
  assert.deepEqual(
    box.fields.map((each) => each.name),
    ['children', 'title'],
  );
  assert.deepEqual(
    field(box, 'children').type.of.map((each) => each.name),
    ['a', 'b', 'c', 'd', 'e', 'f'],
  );
});

test('a value of any depth is read, written, and searched for its assets', () => {
  const value = nested(DEEP);
  const read = parseRemoteValue(value);
  assert.deepEqual(assetRefs(read), ['image-abc-1x1-png']);
  assert.ok(inferType(read));
  assert.equal(boundValue(read).cut, false);
  let at = parseRemoteWrite({ id: 'about', field: 'sections', value }).value;
  for (let level = 0; level < DEEP; level++) {
    at = at[0].children;
  }
  assert.equal(at[0].text, 'bottom');
});

test('a content collection schema that refers to itself maps to a type that holds itself', () => {
  const schema = {
    type: 'object',
    properties: { tree: { $ref: '#/$defs/node' } },
    $defs: { node: { type: 'object', properties: { label: { type: 'string' }, nodes: { type: 'array', items: { $ref: '#/$defs/node' } } } } },
  };
  const [tree] = sent(astroSchemaFields(schema, new Map()).map((each) => ({ ...each, value: undefined }))).fields;
  assert.equal(field(tree.type, 'nodes').type.of[0], tree.type);
});

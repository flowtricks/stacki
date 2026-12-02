// Goal: the frontmatter's declaration reader takes typed declarations as it takes untyped ones. It used to skip
// `const items: Item[] = […]`, so the data picker never offered it and a chip could not read its type.
// Method: src/editor/dataSource.ts bundled from its source; fixture frontmatter with each typed form (annotation,
// generics, a function type whose `=>` holds an `=`, a definite `!`), untyped neighbours that must read as before,
// and forms that are not declarations of a value; each reader's answer is pinned.
const assert = require('node:assert/strict');
const test = require('node:test');
const { findDeclaration, parseDeclarations, parseDeclarationTypes } = require('../../helpers/rendererModule.js')('src/editor/dataSource.ts');

const FRONTMATTER = [
  'const items: Item[] = [{ title: "a" }];',
  'let count!: number = 3;',
  'const handler: (value: string) => void = (value) => {};',
  'const lookup: Map<string, Array<number>> = new Map();',
  'const plain = "words";',
  'const picked = flag ? "a" : "b";',
  'let pending: string;',
  'export const exported: Record<string, number> = { a: 1 };',
].join('\n');

test('typed declarations read with their values, untyped ones as before', () => {
  assert.deepEqual(
    [...parseDeclarations(FRONTMATTER)],
    [
      ['items', '[{ title: "a" }]'],
      ['count', '3'],
      ['handler', '(value) => {}'],
      ['lookup', 'new Map()'],
      ['plain', '"words"'],
      ['picked', 'flag ? "a" : "b"'],
      ['exported', '{ a: 1 }'],
    ],
  );
});

test('the type each declaration is written with, and none for the untyped', () => {
  assert.deepEqual(
    [...parseDeclarationTypes(FRONTMATTER)],
    [
      ['items', 'Item[]'],
      ['count', 'number'],
      ['handler', '(value: string) => void'],
      ['lookup', 'Map<string, Array<number>>'],
      ['exported', 'Record<string, number>'],
    ],
  );
});

test('a typed declaration is found for editing, its statement whole', () => {
  const found = findDeclaration(FRONTMATTER, 'items');
  assert.equal(found?.statement, 'const items: Item[] = [{ title: "a" }];');
  assert.equal(found?.value, '[{ title: "a" }]');
  assert.equal(findDeclaration(FRONTMATTER, 'pending'), undefined, 'a declaration with no value has nothing to edit');
});

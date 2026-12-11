// Goal: a picker opened from a chip finds the row the chip reads. The chip's text is what its field
// is written as (`services?.[0].data.title`, `Astro.props.heading`, `inline1.src`); the tree keys rows
// by plain paths. Every plain path is turned into the row it names, the indexes it walks open their
// list's page, and an expression that is not a path (a call, a ternary, arithmetic) reveals nothing,
// without an error. The file's image imports are rows of their own, after the frontmatter's values.
// And every row, at every depth, reads its kind from the chip table's resolver.
// Method: the pure functions (dataPickerReveal.ts, pickerImports.ts, dataPickerModel.ts and the chip
// scope's node reader) are driven directly with fixture trees and import lists, valid and invalid,
// including bounds: an over-long expression, too many steps, and more imports than the row cap.

const test = require('node:test');
const assert = require('node:assert/strict');
const loadRenderer = require('../../helpers/rendererModule');
const { revealPathOf, treePaths } = loadRenderer('src/features/props/dataPickerReveal.ts');
const { IMPORTS_PART } = loadRenderer('src/editor/dataParts.ts');
const { withImportRoots, pickerTree } = loadRenderer('src/features/props/pickerImports.ts');
const { pagesOfPath, isSourceSection, sectionHeading } = loadRenderer('src/features/props/dataPickerModel.ts');
const { chipValueOfNode } = loadRenderer('src/ui/chipKind/chipScope.ts');

const leaf = (path, extra = {}) => ({ path, key: path.split(/[.[]/).pop(), kind: 'text', preview: '', children: undefined, ...extra });
const TREE = [
  {
    path: 'services',
    key: 'services',
    kind: 'list',
    preview: '6 items',
    entryCount: 6,
    section: 'frontmatter',
    children: [0, 1, 2, 3, 4, 5].map((index) => ({
      path: `services[${index}]`,
      key: String(index),
      kind: 'object',
      preview: '',
      children: [
        leaf(`services[${index}].id`),
        {
          path: `services[${index}].data`,
          key: 'data',
          kind: 'object',
          preview: '',
          children: [leaf(`services[${index}].data.title`), leaf(`services[${index}].data["campus-name"]`)],
        },
      ],
    })),
  },
  { path: 'species', key: 'species', kind: 'list', preview: '5 items', section: 'frontmatter', children: undefined },
  { path: 'heading', key: 'heading', kind: 'string', preview: '', section: 'props', children: undefined },
  { path: 'item', key: 'item', kind: 'object', preview: '', section: 'loop', children: [leaf('item.title')] },
  { path: 'inline1', key: 'inline1', kind: 'image', preview: 'inline-1.webp', section: 'frontmatter', part: IMPORTS_PART, children: undefined },
];

test('a plain path reveals the row it names, however it is written', () => {
  assert.equal(revealPathOf('services[0].data.title', TREE), 'services[0].data.title');
  assert.equal(revealPathOf('  services[3].data.title  ', TREE), 'services[3].data.title', 'spaces around it are not part of it');
  assert.equal(revealPathOf('services?.[0]?.data.title', TREE), 'services[0].data.title', 'optional chaining reads as the plain path');
  assert.equal(revealPathOf("services[1].data['campus-name']", TREE), 'services[1].data["campus-name"]', 'a quoted key in either quote');
  assert.equal(revealPathOf('species', TREE), 'species');
  assert.equal(revealPathOf('item.title', TREE), 'item.title', 'a loop variable');
  assert.equal(revealPathOf('inline1', TREE), 'inline1', 'an image import');
  assert.equal(revealPathOf('inline1.src', TREE), 'inline1', 'a member of an imported image reveals the import');
  assert.equal(revealPathOf('Astro.props.heading', TREE), 'heading', 'a prop read off Astro.props is the prop');
  assert.equal(revealPathOf('Astro.props.heading.length', TREE), 'heading.length', 'deeper into a prop');
});

test('a path the tree does not hold is still revealed where it belongs', () => {
  assert.equal(revealPathOf('services[0].data.missing', TREE), 'services[0].data.missing');
  assert.equal(revealPathOf('nowhere', TREE), 'nowhere');
  assert.equal(revealPathOf('Astro.props.other', TREE), 'Astro.props.other', 'a prop the file does not list keeps its written path');
});

test('an expression that is not a path reveals nothing, and throws nothing', () => {
  for (const text of [
    undefined,
    '',
    '   ',
    'a ? b : c',
    'format(title)',
    'title.toUpperCase()',
    'count + 1',
    '`${title}`',
    '"quoted"',
    'services[i]',
    'services[0',
    '[0]',
    '0.title',
    'a..b',
    '{title}',
  ]) {
    assert.equal(revealPathOf(text, TREE), undefined, JSON.stringify(text?.slice(0, 40)));
  }
});

test('a path of any length is revealed', () => {
  const long = Array.from({ length: 400 }, (_, index) => `a${index}`).join('.');
  assert.equal(revealPathOf(long, TREE), long);
});

test('the indexes a revealed path walks open the page that holds its item', () => {
  assert.deepEqual(pagesOfPath(revealPathOf('services?.[3].data.title', TREE)), { services: 3 });
  assert.deepEqual(pagesOfPath(revealPathOf('species', TREE)), {});
  assert.deepEqual(pagesOfPath(revealPathOf('a ? b : c', TREE)), {}, 'nothing revealed opens nothing');
});

test('treePaths lists every row without recursion', () => {
  const paths = treePaths(TREE);
  assert.ok(paths.has('services[5].data["campus-name"]'));
  assert.ok(paths.has('inline1'));
  assert.equal(paths.size, 5 + 6 * 5 + 1);
  // A deep chain far past any recursion limit is walked.
  let deep = { path: 'd0', children: undefined };
  for (let index = 1; index < 20_000; index++) {
    deep = { path: `d${index}`, children: [deep] };
  }
  assert.equal(treePaths([deep]).size, 20_000);
});

test('image imports become rows after the frontmatter, before the groups the file does not read', () => {
  const tree = [
    { path: 'heading', key: 'heading', kind: 'string', preview: '', section: 'props', children: undefined },
    { path: 'title', key: 'title', kind: 'text', preview: '"x"', section: 'frontmatter', children: undefined },
    { path: 'blog', key: 'blog', kind: 'list', preview: '', section: 'collections', children: undefined },
  ];
  const imports = [
    { name: 'inline1', path: '@/assets/images/home/inline-1.webp' },
    { name: 'HeroHome', path: '@/components/HeroHome.astro' },
    { name: 'logo', path: '../assets/logo.svg?raw' },
    { name: 'IconSet', path: './icons.png', named: true },
    { name: 'Types', path: './x.png', typeOnly: true },
    { name: 'title', path: './title.png' },
    { path: './nameless.png' },
    { name: 'hero', path: './hero.JPG' },
  ];
  const out = withImportRoots(tree, imports);
  assert.deepEqual(
    out.map((node) => [node.path, node.section, node.part]),
    [
      ['heading', 'props', undefined],
      ['title', 'frontmatter', undefined],
      ['inline1', 'frontmatter', IMPORTS_PART],
      ['hero', 'frontmatter', IMPORTS_PART],
      ['blog', 'collections', undefined],
    ],
    'components, ?raw text, named and type imports, unnamed ones and taken names are left out',
  );
  const inline1 = out.find((node) => node.path === 'inline1');
  assert.equal(inline1.kind, 'image');
  assert.equal(inline1.preview, 'inline-1.webp', 'the file it reads, as the value');
  assert.equal(inline1.children, undefined);
  assert.equal(isSourceSection(inline1.section), false, 'the file reads its imports already');
  // Without a source group, the imports end the list.
  assert.deepEqual(
    withImportRoots(tree.slice(0, 2), imports.slice(0, 1)).map((node) => node.path),
    ['heading', 'title', 'inline1'],
  );
});

test('every image import has a row', () => {
  const imports = Array.from({ length: 1_000 }, (_, index) => ({ name: `image${index}`, path: `./image${index}.png` }));
  const out = withImportRoots([], imports);
  assert.equal(out.length, 1_000);
  assert.equal(out[999].path, 'image999');
});

test('pickerTree lists the frontmatter, then its image imports', () => {
  const tree = pickerTree({
    frontmatter: 'import inline1 from "@/assets/inline-1.webp";\nconst species = ["Oak", "Pine"];',
    imports: [{ name: 'inline1', path: '@/assets/inline-1.webp' }],
  });
  assert.deepEqual(
    tree.map((node) => [node.path, node.section, node.part]),
    [
      ['species', 'frontmatter', undefined],
      ['inline1', 'frontmatter', IMPORTS_PART],
    ],
  );
  assert.deepEqual(pickerTree(undefined), []);
});

test('every row reads its kind from the chip resolver, at any depth', () => {
  const kinds = [
    [{ kind: 'text', preview: '"wellness-exams"' }, 'text'],
    [{ kind: 'text', preview: '"https://example.com/a"' }, 'link'],
    [{ kind: 'text', preview: '"mailto:a@b.co"' }, 'link'],
    [{ kind: 'text', preview: '"/about"' }, 'text'],
    [{ kind: 'text', preview: '"https://cdn.x/a.png"', image: 'https://cdn.x/a.png' }, 'image'],
    [{ kind: 'number', preview: '6' }, 'number'],
    [{ kind: 'boolean', preview: 'true' }, 'boolean'],
    [{ kind: 'date', preview: '2026-01-01' }, 'date'],
    [{ kind: 'empty', preview: 'null' }, 'empty'],
    [{ kind: 'list', entryCount: 3, children: [{ key: '0' }] }, 'list'],
    [{ kind: 'object', children: [{ key: 'a' }] }, 'object'],
    [{ kind: 'object', children: [{ key: 'id' }, { key: 'collection' }, { key: 'data' }] }, 'entry'],
    [{ kind: 'image' }, 'image'],
    [{ kind: 'value' }, 'unknown'],
    [{ kind: 'not in scope' }, 'unknown'],
  ];
  for (const [node, kind] of kinds) {
    assert.equal(chipValueOfNode(node).kind, kind, JSON.stringify(node));
  }
  assert.equal(chipValueOfNode({ kind: 'list', entryCount: 3, children: [] }).count, 3);
});

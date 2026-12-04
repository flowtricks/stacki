// Goal: when a bound field takes one kind of value, the data picker's rows of
// any other kind are dimmed and pick nothing, while a row that holds one that
// fits stays open to reach it (src/features/props/dataPickerAccepts.ts). Pinned
// for every kind a field can take: the rows that fit are picked, and every other
// kind is blocked (the negative space). A row the tree cannot type (an import's
// value, a value sampled empty, a field the entry left unset) is never dimmed,
// and a field that takes anything dims nothing. A field's declared prop type
// says what it takes: a list prop a list, a text prop text, an image-named prop
// an image; a prop typed only in code says nothing.
// Method: the pure module is bundled with esbuild (loadRenderer) and fed small
// hand-built trees; each row's fit is read back from the map by the row object
// itself. Assertions are pinned by their messages.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadRenderer = require('../../helpers/rendererModule');

const { rowFitsOf, acceptsOfField, acceptsReasonKey, valueKindsOf } = loadRenderer('src/features/props/dataPickerAccepts.ts');
const { BINDING_ACCEPTS } = loadRenderer('shared/properties/bindingAccepts.ts');

const leaf = (key, kind, extra = {}) => ({ path: key, key, kind, preview: '', children: undefined, ...extra });
const branch = (key, kind, children, extra = {}) => ({ path: key, key, kind, preview: '', children, ...extra });

// One leaf of every kind the tree draws, each the only row of its kind.
const LEAVES = {
  text: leaf('title', 'text', { preview: '"Welcome"' }),
  string: leaf('heading', 'string'),
  enum: leaf('variant', 'enum'),
  imagePath: leaf('photo', 'text', { preview: '"/images/team.jpg"' }),
  webAddress: leaf('site', 'text', { preview: '"https://acme.test"' }),
  imageUrl: leaf('cover', 'image url'),
  image: leaf('hero', 'image'),
  number: leaf('count', 'number', { preview: '3' }),
  boolean: leaf('featured', 'boolean', { preview: 'true' }),
  list: leaf('tags', 'list'),
  collection: leaf('astro:posts', 'collection', { lazy: true }),
  object: leaf('settings', 'object'),
  date: leaf('published', 'date'),
  function: leaf('slotContent', 'function'),
  restProps: leaf('rest', 'rest props'),
};

// Which leaves each kind of field takes; every leaf not named is blocked.
const TAKEN = {
  text: ['text', 'string', 'enum', 'imagePath', 'webAddress', 'imageUrl'],
  number: ['number'],
  boolean: ['boolean'],
  list: ['list', 'collection'],
  object: ['object', 'restProps'],
  // A string with no known value may be an image's address, so an image field offers it.
  image: ['string', 'imagePath', 'webAddress', 'imageUrl', 'image'],
  media: ['text', 'string', 'enum', 'imagePath', 'webAddress', 'imageUrl', 'image'],
};

test('every kind a field can take has its taken rows listed here', () => {
  assert.deepEqual(Object.keys(TAKEN).sort(), [...BINDING_ACCEPTS].sort());
});

for (const accepts of BINDING_ACCEPTS) {
  test(`a field that takes ${accepts} picks only rows of that kind and blocks every other`, () => {
    const tree = Object.values(LEAVES);
    const fits = rowFitsOf(tree, accepts);
    assert.equal(fits.size, tree.length, 'every row is fitted');
    for (const [name, node] of Object.entries(LEAVES)) {
      const expected = TAKEN[accepts].includes(name) ? 'pick' : name === 'collection' ? 'reach' : 'blocked';
      assert.equal(fits.get(node), expected, `${name} for a ${accepts} field`);
    }
  });
}

test('a row whose kind the tree cannot say is never dimmed, whatever the field takes', () => {
  const unknowns = ['value', 'imported', 'empty', 'code', 'loop item', 'not in this entry'].map((kind) => leaf(kind, kind));
  for (const accepts of BINDING_ACCEPTS) {
    const fits = rowFitsOf(unknowns, accepts);
    for (const node of unknowns) {
      assert.equal(fits.get(node), 'pick', `${node.kind} for a ${accepts} field`);
      assert.equal(valueKindsOf(node), 'unknown');
    }
  }
});

test('a field that takes anything fits nothing, so every row picks as it did', () => {
  const fits = rowFitsOf(Object.values(LEAVES), undefined);
  assert.equal(fits.size, 0);
});

test('the services example: a list field picks the list, reaches through an item to a list, and dims the rest', () => {
  const tags = leaf('services[0].tags', 'list');
  const name = leaf('services[0].name', 'text', { preview: '"Design"' });
  const price = leaf('services[0].price', 'number', { preview: '40' });
  const item = branch('services[0]', 'object', [name, price, tags]);
  const services = branch('services', 'list', [item], { entryCount: 1 });
  const titleOnly = branch('seo', 'object', [leaf('seo.title', 'text'), leaf('seo.robots', 'boolean')]);
  const pageTitle = leaf('title', 'text');
  const fits = rowFitsOf([services, titleOnly, pageTitle], 'list');
  assert.equal(fits.get(services), 'pick', 'the list itself is taken');
  assert.equal(fits.get(item), 'reach', 'an item holding a list opens to it');
  assert.equal(fits.get(tags), 'pick');
  assert.equal(fits.get(name), 'blocked');
  assert.equal(fits.get(price), 'blocked');
  assert.equal(fits.get(titleOnly), 'blocked', 'an object with nothing that fits is dimmed');
  assert.equal(fits.get(pageTitle), 'blocked');
});

test('a text field reaches into a list of words and an imported image to its address', () => {
  const word = leaf('tags[0]', 'text');
  const tags = branch('tags', 'list', [word]);
  const address = leaf('hero.src', 'image url');
  const width = leaf('hero.width', 'number');
  const hero = branch('hero', 'image', [address, width]);
  const counts = branch('counts', 'list', [leaf('counts[0]', 'number')]);
  const fits = rowFitsOf([tags, hero, counts], 'text');
  assert.equal(fits.get(tags), 'reach');
  assert.equal(fits.get(word), 'pick');
  assert.equal(fits.get(hero), 'reach');
  assert.equal(fits.get(address), 'pick');
  assert.equal(fits.get(width), 'blocked');
  assert.equal(fits.get(counts), 'blocked', 'a list of numbers holds no text');
});

test('a container of unknown kind beneath a blocked one keeps it open', () => {
  const imported = leaf('data.items', 'imported');
  const data = branch('data', 'object', [imported, leaf('data.label', 'text')]);
  const fits = rowFitsOf([data], 'number');
  assert.equal(fits.get(data), 'reach');
  assert.equal(fits.get(imported), 'pick');
});

test('a prop field says what it takes from its declared type and name', () => {
  const field = (type, name = 'value', extra = {}) => ({ type, name, ...extra });
  const cases = [
    [field('string', 'title'), 'text'],
    [field('string', 'heroImage'), 'image'],
    [field('string', 'src'), 'image'],
    [field('string', 'icon'), 'media'],
    [field('string', 'video'), 'media'],
    [field('string', 'src', { doc: '@format image' }), 'image'],
    [field('string', 'src', { doc: '@format text' }), 'media'],
    [field('string', 'heroImage', { doc: '@format text' }), 'media'],
    [field('string', 'title', { doc: '@format link' }), 'text'],
    [field('string', 'title', { doc: '@format image' }), 'image'],
    [field('other', 'coverImage'), 'image'],
    [field('other', 'coverImage', { codeKind: 'function' }), undefined],
    [field('other', 'onClick', { codeKind: 'function' }), undefined],
    [field('other', 'anything'), undefined],
    [field('number'), 'number'],
    [field('boolean'), 'boolean'],
    [field('enum'), 'text'],
    [field('enum', 'level', { numeric: true }), 'number'],
    [field('attrs'), 'object'],
    [field('code', 'services'), 'list'],
    [field('code', 'settings', { codeKind: 'object' }), 'object'],
    [field('code', 'value', { codeKind: 'opaque' }), undefined],
    [field('style'), undefined],
    [field('slot'), undefined],
  ];
  for (const [input, expected] of cases) {
    assert.equal(acceptsOfField(input), expected, `${input.type} ${input.name} ${input.codeKind ?? ''}`);
  }
});

test('every kind has its own reason, said in the props namespace', () => {
  const keys = BINDING_ACCEPTS.map((accepts) => acceptsReasonKey(accepts));
  assert.equal(new Set(keys).size, BINDING_ACCEPTS.length);
  for (const key of keys) {
    assert.match(key, /^props\.dataPicker\.accepts\.[a-z]+$/);
  }
});

test('an unknown kind and an over-deep tree are programmer errors', () => {
  assert.throws(() => rowFitsOf([LEAVES.text], 'date'), /rowFitsOf: a known kind/);
  let deep = leaf('deep', 'text');
  // Past the tree depth bound, the browser's own nesting limit (512).
  for (let depth = 0; depth < 600; depth++) {
    deep = branch(`d${depth}`, 'object', [deep]);
  }
  assert.throws(() => rowFitsOf([deep], 'text'), /rowFitsOf: depth limit exceeded/);
});

test('a list item’s src in Image mode takes its image imports; in Text mode it takes text and images', () => {
  // The item field as ListField hands it to the picker: a string with the Text/Image choice as its `@format`.
  const imageMode = acceptsOfField({ type: 'string', name: 'src', doc: '@format image' });
  const textMode = acceptsOfField({ type: 'string', name: 'src', doc: '@format text' });
  const imports = ['inline1', 'inline2', 'inline3'].map((name) => leaf(name, 'image', { importSpec: `@/assets/${name}.webp`, section: 'frontmatter' }));
  const address = leaf('heroUrl', 'text', { preview: '"https://cdn.test/a"' });
  const count = leaf('count', 'number');
  const imageFits = rowFitsOf([...imports, address, count], imageMode);
  const textFits = rowFitsOf([...imports, address, count], textMode);
  for (const node of imports) {
    assert.equal(imageFits.get(node), 'pick', `${node.path} in Image mode`);
    assert.equal(textFits.get(node), 'pick', `${node.path} in Text mode`);
  }
  assert.equal(textFits.get(address), 'pick');
  assert.equal(imageFits.get(count), 'blocked');
  assert.equal(textFits.get(count), 'blocked');
});

test('the value the field holds now is never dimmed, whatever its kind', () => {
  const inline1 = leaf('inline1', 'image');
  const total = leaf('stats.total', 'number');
  const stats = branch('stats', 'object', [total, leaf('stats.label', 'boolean')]);
  for (const accepts of BINDING_ACCEPTS) {
    const fits = rowFitsOf([inline1, stats], accepts, 'inline1');
    assert.equal(fits.get(inline1), 'pick', `inline1 for a ${accepts} field`);
  }
  const nested = rowFitsOf([inline1, stats], 'text', 'stats.total');
  assert.equal(nested.get(total), 'pick', 'a current number in a text field');
  assert.equal(nested.get(stats), 'reach', 'and the way down to it stays open');
  assert.equal(rowFitsOf([inline1, stats], 'text', undefined).get(inline1), 'blocked', 'without it, the import is dimmed for text');
});

test('an Image src with SectionHero’s props: images and image addresses are taken, words are dimmed', () => {
  const accepts = acceptsOfField({ type: 'string', name: 'src' });
  assert.equal(accepts, 'image');
  const image = leaf('image', 'image', { importSpec: '@/assets/hero-pet.webp' });
  const words = {
    label: leaf('buttons[0].label', 'text', { preview: '"Book a visit"' }),
    href: leaf('buttons[0].href', 'text', { preview: '"/book"' }),
    emphasis: leaf('buttons[0].emphasis', 'enum', { preview: '"primary"' }),
    imageAlt: leaf('imageAlt', 'text', { preview: '"A beagle and a tabby cat"' }),
    variant: leaf('variant', 'enum', { preview: '"featured"' }),
    color: leaf('color', 'text', { preview: '"dark"' }),
    class: leaf('class', 'text', { preview: '"hero"' }),
    rest: leaf('rest', 'rest props'),
  };
  const heroPath = leaf('hero', 'text', { preview: '"/hero.webp"' });
  const remote = leaf('remote', 'text', { preview: '"https://cdn.test/a.jpg"' });
  const unknownWords = leaf('caption', 'string');
  const fits = rowFitsOf([image, ...Object.values(words), heroPath, remote, unknownWords], accepts);
  assert.equal(fits.get(image), 'pick');
  for (const [name, node] of Object.entries(words)) {
    assert.equal(fits.get(node), 'blocked', `${name} is dimmed`);
  }
  assert.equal(fits.get(heroPath), 'pick', 'a path to an image file');
  assert.equal(fits.get(remote), 'pick', 'an image on the web');
  assert.equal(fits.get(unknownWords), 'pick', 'a string whose value is not known');
  assert.equal(rowFitsOf([words.label], accepts, 'buttons[0].label').get(words.label), 'pick', 'the current value is never dimmed');
  assert.equal(acceptsReasonKey(accepts), 'props.dataPicker.accepts.image');
});

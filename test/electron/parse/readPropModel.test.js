// Goal: the prop model's producer (electron/parse/propModel/readPropModel.ts)
// states the facts the schema never carried, and stays bounded on any input:
// whether a prop is declared or only read, whether the component reads it at
// all, why it has its control, its nullability, its tags, and the nesting and
// union bounds (PROP_MODEL_LIMITS) on types an agent can write.
//
// Method: small components, one shape each, read through readPropModel. Each
// case pairs the positive shape with the nearby one that must not change:
// a destructured prop beside an unread one, an escaping spread beside a
// precise read, a bound met beside the bound exceeded, and types that name
// themselves, which must end rather than loop.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readPropModel } = require('#dist/electron/parse/propModel/readPropModel.js');
const { PROP_MODEL_LIMITS } = require('#dist/shared/properties/propModel.js');

const read = (frontmatter, template = '<div />') => readPropModel(`---\n${frontmatter}\n---\n${template}`);
const prop = (frontmatter, name, template) => read(frontmatter, template).props.find((entry) => entry.name === name);

test('usage: read, unread, or unknowable when the props escape whole', () => {
  const model = read(
    'interface Props { title: string; subtitle?: string; tagline?: string }\nconst { title } = Astro.props;',
    '<p>{title}{Astro.props.tagline}</p>',
  );
  assert.deepEqual(
    model.props.map((entry) => [entry.name, entry.usage]),
    [
      ['title', 'read'],
      ['subtitle', 'unread'],
      ['tagline', 'read'],
    ],
  );
  // A holder's member is a read; a spread of the props is an escape.
  assert.equal(prop('interface Props { a?: string }\nconst props = Astro.props;\nconst shown = props.a;', 'a').usage, 'read');
  assert.equal(prop('interface Props { a?: string; b?: string }\nconst { a } = Astro.props;', 'b', '<Child {...Astro.props} />').usage, 'unknown');
  assert.equal(prop('interface Props { a?: string; b?: string }\nconst { a, ...rest } = Astro.props;', 'b').usage, 'unknown');
  assert.equal(prop("interface Props { 'data-id'?: string }", 'data-id', '<p>{Astro.props["data-id"]}</p>').usage, 'read');
});

test('declared or only read, and why the control is what it is', () => {
  const model = read('interface Props { title: string; image: ImageMetadata }\nconst { title, image = "x", extra = 3 } = Astro.props;');
  const by = Object.fromEntries(model.props.map((entry) => [entry.name, entry]));
  assert.deepEqual([by.title.declared, by.title.recognition], [true, { source: 'type' }]);
  // Astro's ImageMetadata is a type the reader settles: the image picker, whatever the default says.
  assert.deepEqual([by.image.control.kind, by.image.recognition.source], ['image', 'type']);
  // A name the syntax cannot settle takes its kind from its default, and says so.
  const unsettled = read('interface Props { image: Picture }\nconst { image = "x" } = Astro.props;').props[0];
  assert.deepEqual([unsettled.control.kind, unsettled.recognition.source], ['text', 'usage']);
  assert.deepEqual([by.extra.declared, by.extra.control.kind, by.extra.presence], [false, 'number', 'optional']);
  assert.equal(model.declaration, 'interface');
  assert.equal(read('const { a } = Astro.props;').declaration, 'none');
  assert.equal(read('const { a }: { a: string } = Astro.props;').declaration, 'annotation');
  assert.equal(read('type CardProps = { a: string };\nconst { a } = Astro.props as CardProps;').declaration, 'assertion');
  assert.equal(read('type Props = { a: string };').declaration, 'type');
  // An untyped direct read, with no default, is a fallback: nothing says what it is.
  assert.deepEqual(prop('', 'label', '<p>{Astro.props.label}</p>').recognition, { source: 'fallback' });
});

test('nullable, presence and the tags a doc comment states', () => {
  const model = read(
    'interface Props {\n  /** The heading. @deprecated Use label. @group Text @format color */\n  title: string | null;\n  count: number | undefined;\n  open?: boolean | undefined;\n}',
  );
  const by = Object.fromEntries(model.props.map((entry) => [entry.name, entry]));
  assert.deepEqual(
    [by.title.nullable, by.title.tooltip, by.title.deprecated, by.title.group, by.title.format],
    [true, 'The heading.', 'Use label.', 'Text', 'color'],
  );
  assert.deepEqual([by.count.nullable, by.count.presence], [true, 'required']);
  assert.deepEqual([by.open.nullable, by.open.presence, by.open.deprecated], [false, 'optional', undefined]);
});

test('controls the schema only hinted at: callback signature, attribute tag, group fields', () => {
  const model = read(
    "import type { HTMLAttributes } from 'astro/types';\ninterface Cta { label: string; href?: string }\ninterface Props {\n  onPick?: (item: string) => void;\n  link?: HTMLAttributes<'a'>;\n  cta: Cta;\n  items: readonly Cta[];\n}",
  );
  const by = Object.fromEntries(model.props.map((entry) => [entry.name, entry]));
  assert.deepEqual(by.onPick.control, { kind: 'callback', signature: '(item: string) => void' });
  assert.deepEqual(by.link.control, { kind: 'attributes', tag: 'a' });
  assert.deepEqual(
    by.cta.control.fields.map((field) => [field.name, field.control.kind, field.presence]),
    [
      ['label', 'text', 'required'],
      ['href', 'text', 'optional'],
    ],
  );
  assert.deepEqual([by.items.control.kind, by.items.control.item.kind], ['list', 'group']);
  // An interface that extends a local one has the base's members first.
  const extended = prop('interface Base { id: string }\ninterface Cta extends Base { label: string }\ninterface Props { cta: Cta }', 'cta');
  assert.deepEqual(
    extended.control.fields.map((field) => field.name),
    ['id', 'label'],
  );
});

test('objects nested far deeper than anyone writes are read to the bottom', () => {
  const depth = 40;
  // `{ a: { a: … { a: string } } }`, nested `levels` deep.
  const nested = (levels) => `${'{ a: '.repeat(levels)}string${' }'.repeat(levels)}`;
  let control = prop(`interface Props { x: ${nested(depth)} }`, 'x').control;
  for (let level = 0; level < depth; level++) {
    assert.equal(control.kind, 'group', `level ${level} is a group`);
    control = control.fields[0].control;
  }
  assert.equal(control.kind, 'text', 'the innermost member keeps its kind');
});

test('a union of many shapes, many props and a long alias chain are all read', () => {
  const arms = Array.from({ length: 100 }, (_, index) => `{ kind: 'k${index}'; v${index}?: string }`).join(' | ');
  assert.equal(read(`type Props = ${arms};`).unions[0].branches.length, 100);
  const members = Array.from({ length: 1200 }, (_, index) => `p${index}?: string;`).join(' ');
  assert.equal(read(`interface Props { ${members} }`).props.length, 1200);
  const words = Array.from({ length: 900 }, (_, index) => `'w${index}'`).join(' | ');
  assert.equal(prop(`interface Props { x: ${words} }`, 'x').control.options.length, 900);
  const chain = Array.from({ length: 60 }, (_, index) => `type A${index} = A${index + 1};`).join('\n');
  assert.deepEqual(prop(`${chain}\ntype A60 = string;\ninterface Props { x: A0 }`, 'x').control, { kind: 'text' });
});

test('types that all name each other end within the work budget', () => {
  const names = Array.from({ length: 14 }, (_, index) => `T${index}`);
  const declarations = names.map(
    (name) =>
      `interface ${name} { ${names
        .filter((other) => other !== name)
        .map((other) => `${other.toLowerCase()}?: ${other};`)
        .join(' ')} }`,
  );
  assert.equal(prop(`${declarations.join('\n')}\ninterface Props { x: T0 }`, 'x').control.kind, 'group');
});

test('types that name themselves end instead of looping', () => {
  assert.deepEqual(prop('type A = readonly A;\ninterface Props { x: A }', 'x').control, { kind: 'code', reason: 'unrecognized' });
  assert.deepEqual(prop('type A = B;\ntype B = A;\ninterface Props { x: A }', 'x').control, { kind: 'code', reason: 'unrecognized' });
  const tree = prop('interface Tree { label: string; children?: Tree[] }\ninterface Props { tree: Tree }', 'tree').control;
  assert.equal(tree.kind, 'group');
  assert.deepEqual(tree.fields[1].control, { kind: 'list', item: { kind: 'code', reason: 'unrecognized' } });
  assert.deepEqual(
    read('interface A extends B { a: string }\ninterface B extends A { b: string }\ninterface Props extends A {}').props.map((entry) => entry.name),
    ['b', 'a'],
  );
});

test('the model of any component parses: the producer checks its own output', () => {
  // A deliberately odd component still yields a model parsePropModel accepts.
  const model = read(
    "const SIZES = ['sm', 'md'] as const;\ntype Size = (typeof SIZES)[number];\ninterface Props { size?: Size; [key: string]: unknown; method(): void; 'quoted-name'?: 1 | 2 }\nconst { size = 'sm', ...rest } = Astro.props;",
  );
  assert.deepEqual(
    model.props.map((entry) => [entry.name, entry.control.kind]),
    [
      ['size', 'choice'],
      ['quoted-name', 'choice'],
    ],
  );
});

test('a member of an object type states what it holds with a @format tag, on the line of the member before too', () => {
  const group = prop(
    'interface Props { items: readonly { title: string; /** @format color */ tint: string;\n  /** @format date */\n  day: string; /** @format */ other: string }[] }',
    'items',
  ).control.item;
  assert.deepEqual(
    group.fields.map((field) => [field.name, field.control.format]),
    [
      ['title', undefined],
      ['tint', 'color'],
      ['day', 'date'],
      ['other', undefined],
    ],
  );
  assert.equal(
    prop('interface Props { n: { /** @format color */ count: number } }', 'n').control.fields[0].control.kind,
    'number',
    'a tag on a number states nothing',
  );
});

test('lists nested far deeper than three levels are modelled to the bottom', () => {
  const lists = (count) => `${'readonly { l: '.repeat(count)}string${' }[]'.repeat(count)}`;
  let control = prop(`interface Props { x: ${lists(12)} }`, 'x').control;
  for (let level = 0; level < 12; level++) {
    assert.equal(control.kind, 'list', `list ${level}`);
    control = control.item.fields[0].control;
  }
  assert.equal(control.kind, 'text');
});

test('typed values: a collection entry, a Date and an imported picture each get their own control', () => {
  const frontmatter = [
    "import type { CollectionEntry } from 'astro:content';",
    "type Clinic = CollectionEntry<'clinics'>;",
    'interface Props {',
    '  clinic: CollectionEntry<"clinics">;',
    '  backup?: Clinic;',
    '  inline?: import("astro:content").CollectionEntry<`doctors`>;',
    '  opens?: Date;',
    '  photo?: ImageMetadata;',
    '  clinics?: CollectionEntry<"clinics">[];',
    '}',
  ].join('\n');
  const by = Object.fromEntries(read(frontmatter).props.map((entry) => [entry.name, entry]));
  assert.deepEqual(by.clinic.control, { kind: 'entry', collection: 'clinics' });
  assert.equal(by.clinic.presence, 'required');
  // Through a local alias, and spelled as an import type.
  assert.deepEqual(by.backup.control, { kind: 'entry', collection: 'clinics' });
  assert.deepEqual(by.inline.control, { kind: 'entry', collection: 'doctors' });
  assert.deepEqual(by.opens.control, { kind: 'date' });
  assert.deepEqual(by.photo.control, { kind: 'image' });
  assert.deepEqual(by.clinics.control, { kind: 'list', item: { kind: 'entry', collection: 'clinics' } });
});

test('typed values: what the reader cannot settle stays code, and a local type of the same name wins', () => {
  const by = Object.fromEntries(
    read(
      [
        'interface Props<C extends string = "clinics"> {',
        '  generic: CollectionEntry<C>;',
        '  either: CollectionEntry<"a" | "b">;',
        '  bare: CollectionEntry;',
        '  dated: Date<string>;',
        '  doctor: Doctor;',
        '}',
      ].join('\n'),
    ).props.map((entry) => [entry.name, entry]),
  );
  for (const name of ['generic', 'either', 'bare', 'dated', 'doctor']) {
    assert.deepEqual(by[name].control, { kind: 'code', reason: 'unrecognized' }, name);
  }
  // A component's own `Date` interface is its own type, read as one.
  const own = prop('interface Date { day: number }\ninterface Props { when: Date }', 'when');
  assert.equal(own.control.kind, 'group');
});

test('typed values: a model with a malformed entry is refused by the parser', () => {
  const { parsePropModel } = require('#dist/shared/properties/propModel.js');
  const model = read('interface Props { clinic: CollectionEntry<"clinics"> }');
  const broken = JSON.parse(JSON.stringify(model));
  broken.props[0].control.collection = "clinics'); alert(1); ('";
  assert.throws(() => parsePropModel(broken), /expected a collection name/);
  broken.props[0].control.collection = '';
  assert.throws(() => parsePropModel(broken), /expected a collection name/);
  assert.deepEqual(parsePropModel(JSON.parse(JSON.stringify(model))).props[0].control, { kind: 'entry', collection: 'clinics' });
});

// Goal: a prop a component hands straight to another takes that one's type
// (shared/properties/propForwarding.ts), in every shape the scan links: one
// hop, a chain, a whole Props type taken (all, Pick, Omit), and the shapes it
// must leave alone: a precise prop, a vague target, a cycle, a chain past the
// hop bound, and two targets that disagree. The field carries `forwardedFrom`
// across the scan contract, which parseField holds to its bound.
//
// Method: resolveForwardedSchemas over hand-made components, each case one
// graph, reading the fields it returns; then parseField on a field with
// `forwardedFrom` and with each bad shape of it.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolveForwardedSchemas, PROP_FORWARD_LIMITS } = require('#dist/shared/properties/propForwarding.js');
const { parseField } = require('#dist/shared/properties/propSchema.js');
const { LIMITS } = require('#dist/shared/core/limits.js');

const THEME = { name: 'theme', type: 'enum', optional: true, options: ['light', 'dark', 'brand'], default: 'light', doc: 'The colour scheme.' };
const PADDING = { name: 'paddingTop', type: 'enum', optional: true, options: ['none', 'small', 'medium', 'large'], default: 'large' };
const GAP = { name: 'gap', type: 'enum', optional: true, options: ['small', 'large'], default: 'small' };
const FULL = { name: 'fullHeight', type: 'boolean', optional: true, default: false };
const SECTION = { file: 'src/Section.astro', name: 'Section', schema: [THEME, PADDING, GAP, FULL], forwards: undefined };
const vagueText = (name) => ({ name, type: 'string', optional: true, default: undefined });
const untyped = (name) => ({ name, type: 'other', optional: true, default: undefined });
const link = (prop, file, target = prop) => ({ prop, file, target });
const component = (file, name, schema, forwards) => ({ file, name, schema, forwards: { vague: [], links: [], inherits: [], ...forwards } });
const field = (resolved, file, name) => resolved.get(file)?.find((entry) => entry.name === name);

test('a vague prop passed to a precise one takes its options, default and doc, and says where from', () => {
  const faq = component('src/Faq.astro', 'Faq', [{ name: 'faqs', type: 'code', optional: false, default: undefined }, vagueText('theme')], {
    vague: ['theme'],
    links: [link('theme', SECTION.file)],
  });
  const resolved = resolveForwardedSchemas([SECTION, faq]);
  assert.deepEqual(field(resolved, faq.file, 'theme'), {
    name: 'theme',
    optional: true,
    default: 'light',
    type: 'enum',
    options: ['light', 'dark', 'brand'],
    doc: 'The colour scheme.',
    forwardedFrom: 'Section',
  });
  assert.deepEqual(field(resolved, faq.file, 'faqs'), faq.schema[0], 'a prop that goes nowhere is untouched');
  assert.equal(resolved.get(SECTION.file), SECTION.schema, 'a component with no links comes back as it was');
});

test('the prop keeps its own name, presence, default and doc; a renamed target is followed', () => {
  const own = { name: 'bottom', type: 'string', optional: false, default: 'small', doc: 'Below.', usage: 'read' };
  const faq = component('src/Faq.astro', 'Faq', [own], { vague: ['bottom'], links: [link('bottom', SECTION.file, 'paddingTop')] });
  const typed = field(resolveForwardedSchemas([SECTION, faq]), faq.file, 'bottom');
  assert.equal(typed.type, 'enum');
  assert.deepEqual(typed.options, PADDING.options);
  assert.equal(typed.default, 'small');
  assert.equal(typed.optional, false);
  assert.equal(typed.doc, 'Below.');
  assert.equal(typed.usage, 'read');
});

test('an expression default of the target is code in its scope and is not taken', () => {
  const section = { ...SECTION, schema: [{ ...THEME, default: 'SITE_THEME', defaultExpr: true }] };
  const faq = component('src/Faq.astro', 'Faq', [untyped('theme')], { vague: ['theme'], links: [link('theme', SECTION.file)] });
  const typed = field(resolveForwardedSchemas([section, faq]), faq.file, 'theme');
  assert.equal(typed.type, 'enum');
  assert.equal(typed.default, undefined);
  assert.equal(typed.defaultExpr, undefined);
});

test('a precise prop keeps its own type whatever it is passed to', () => {
  const own = { name: 'theme', type: 'enum', optional: true, options: ['sunrise', 'night'], default: undefined };
  const faq = component('src/Faq.astro', 'Faq', [own], { vague: [], links: [link('theme', SECTION.file)] });
  assert.deepEqual(field(resolveForwardedSchemas([SECTION, faq]), faq.file, 'theme'), own);
});

test('a chain resolves across hops and names the component the type is stated in', () => {
  const faq = component('src/Faq.astro', 'Faq', [vagueText('theme')], { vague: ['theme'], links: [link('theme', SECTION.file)] });
  const band = component('src/Band.astro', 'Band', [untyped('theme')], { vague: ['theme'], links: [link('theme', faq.file)] });
  const page = component('src/Page.astro', 'Page', [untyped('look')], { vague: ['look'], links: [link('look', band.file, 'theme')] });
  const resolved = resolveForwardedSchemas([page, band, faq, SECTION]);
  for (const [file, name] of [
    [faq.file, 'theme'],
    [band.file, 'theme'],
    [page.file, 'look'],
  ]) {
    assert.deepEqual(field(resolved, file, name).options, THEME.options, `${file} ${name}`);
    assert.equal(field(resolved, file, name).forwardedFrom, 'Section');
  }
});

test('a chain longer than the hop bound stops at the bound', () => {
  const chain = [SECTION];
  for (let index = 0; index < PROP_FORWARD_LIMITS.hopsMax + 2; index++) {
    const previous = chain[chain.length - 1];
    chain.push(component(`src/Hop${index}.astro`, `Hop${index}`, [untyped('theme')], { vague: ['theme'], links: [link('theme', previous.file)] }));
  }
  const resolved = resolveForwardedSchemas(chain);
  assert.equal(field(resolved, 'src/Hop0.astro', 'theme').type, 'enum');
  assert.equal(field(resolved, `src/Hop${PROP_FORWARD_LIMITS.hopsMax - 1}.astro`, 'theme').type, 'enum');
  assert.equal(field(resolved, `src/Hop${PROP_FORWARD_LIMITS.hopsMax}.astro`, 'theme').type, 'other', 'one hop past the bound is not followed');
});

test('a cycle of vague props settles with nothing to give', () => {
  const first = component('src/A.astro', 'A', [untyped('tone')], { vague: ['tone'], links: [link('tone', 'src/B.astro')] });
  const second = component('src/B.astro', 'B', [untyped('tone')], { vague: ['tone'], links: [link('tone', 'src/A.astro')] });
  const self = component('src/Self.astro', 'Self', [untyped('tone')], { vague: ['tone'], links: [link('tone', 'src/Self.astro')] });
  const resolved = resolveForwardedSchemas([first, second, self]);
  for (const file of [first.file, second.file, self.file]) {
    assert.deepEqual(field(resolved, file, 'tone'), untyped('tone'));
  }
});

test('a cycle that reaches a precise prop still types every member of it', () => {
  const first = component('src/A.astro', 'A', [untyped('theme')], { vague: ['theme'], links: [link('theme', 'src/B.astro'), link('theme', SECTION.file)] });
  const second = component('src/B.astro', 'B', [untyped('theme')], { vague: ['theme'], links: [link('theme', 'src/A.astro')] });
  const resolved = resolveForwardedSchemas([first, second, SECTION]);
  assert.deepEqual(field(resolved, first.file, 'theme').options, THEME.options);
  assert.deepEqual(field(resolved, second.file, 'theme').options, THEME.options);
});

test('two targets that are choices give the options both take; ones that disagree give nothing', () => {
  const split = component('src/Split.astro', 'Split', [untyped('size'), untyped('mood'), untyped('few')], {
    vague: ['size', 'mood', 'few'],
    links: [
      link('size', SECTION.file, 'paddingTop'),
      link('size', SECTION.file, 'gap'),
      link('mood', SECTION.file, 'theme'),
      link('mood', SECTION.file, 'fullHeight'),
      link('few', SECTION.file, 'theme'),
      link('few', SECTION.file, 'gap'),
    ],
  });
  const resolved = resolveForwardedSchemas([SECTION, split]);
  const size = field(resolved, split.file, 'size');
  assert.equal(size.type, 'enum');
  assert.deepEqual(size.options, ['small', 'large']);
  assert.equal(size.default, undefined, 'targets with different defaults give none');
  assert.deepEqual(field(resolved, split.file, 'mood'), untyped('mood'), 'a choice and a switch share no type');
  assert.deepEqual(field(resolved, split.file, 'few'), untyped('few'), 'choices that share fewer than two options give nothing');
});

test('two targets of the same type agree, and a vague target adds no constraint', () => {
  const wrapper = component('src/Wrapper.astro', 'Wrapper', [untyped('theme')], { vague: ['theme'] });
  const twice = component('src/Twice.astro', 'Twice', [untyped('theme')], {
    vague: ['theme'],
    links: [link('theme', SECTION.file), link('theme', SECTION.file), link('theme', wrapper.file), link('theme', SECTION.file, 'missing')],
  });
  const typed = field(resolveForwardedSchemas([SECTION, wrapper, twice]), twice.file, 'theme');
  assert.deepEqual(typed.options, THEME.options);
  assert.equal(typed.default, 'light');
});

test('a Props that takes a component whole adds its props; Pick and Omit narrow them', () => {
  const all = component('src/All.astro', 'All', [vagueText('heading')], {
    vague: ['heading'],
    inherits: [{ file: SECTION.file, names: { kind: 'all', except: [] } }],
  });
  const picked = component('src/Picked.astro', 'Picked', [untyped('theme')], {
    vague: ['theme'],
    inherits: [{ file: SECTION.file, names: { kind: 'only', names: ['theme', 'gap'] } }],
  });
  const omitted = component('src/Omitted.astro', 'Omitted', [], { inherits: [{ file: SECTION.file, names: { kind: 'all', except: ['fullHeight', 'gap'] } }] });
  const resolved = resolveForwardedSchemas([SECTION, all, picked, omitted]);
  assert.deepEqual(
    resolved.get(all.file).map((entry) => entry.name),
    ['heading', 'theme', 'paddingTop', 'gap', 'fullHeight'],
  );
  assert.equal(field(resolved, all.file, 'fullHeight').type, 'boolean');
  assert.equal(field(resolved, all.file, 'fullHeight').default, false);
  assert.deepEqual(
    resolved.get(picked.file).map((entry) => entry.name),
    ['theme', 'gap'],
  );
  assert.equal(field(resolved, picked.file, 'theme').forwardedFrom, 'Section', 'its own vague destructure takes the type');
  assert.deepEqual(
    resolved.get(omitted.file).map((entry) => entry.name),
    ['theme', 'paddingTop'],
  );
});

test("a prop a Props takes whole is added even when that component's own field is vague", () => {
  const loose = { file: 'src/Loose.astro', name: 'Loose', schema: [untyped('tone')], forwards: { vague: ['tone'], links: [], inherits: [] } };
  const taker = component('src/Taker.astro', 'Taker', [], { inherits: [{ file: loose.file, names: { kind: 'all', except: [] } }] });
  const resolved = resolveForwardedSchemas([loose, taker]);
  assert.deepEqual(resolved.get(taker.file), [{ name: 'tone', optional: true, type: 'other' }]);
});

test('what describes the other component is not taken: its unions, computed default and usage', () => {
  const unions = [{ names: ['theme'], branches: [] }];
  const section = {
    ...SECTION,
    schema: [{ ...THEME, unions, usage: 'unread', computedDefault: { code: 'x', locals: {}, tables: {} }, defaultAsset: 'src/a.png' }],
  };
  const all = component('src/All.astro', 'All', [], { inherits: [{ file: SECTION.file, names: { kind: 'all', except: [] } }] });
  const typed = resolveForwardedSchemas([section, all]).get(all.file)[0];
  for (const key of ['unions', 'usage', 'computedDefault', 'defaultAsset']) {
    assert.equal(key in typed, false, key);
  }
});

test('a component name the contract would refuse gives no type', () => {
  const odd = { ...SECTION, name: 'x'.repeat(PROP_FORWARD_LIMITS.componentNameCharsMax + 1) };
  const broken = { ...SECTION, file: 'src/Broken.astro', name: 'Bad\nName' };
  const faq = component('src/Faq.astro', 'Faq', [untyped('theme'), untyped('gap')], {
    vague: ['theme', 'gap'],
    links: [link('theme', odd.file), link('gap', broken.file)],
  });
  const resolved = resolveForwardedSchemas([odd, broken, faq]);
  assert.deepEqual(field(resolved, faq.file, 'theme'), untyped('theme'));
  assert.deepEqual(field(resolved, faq.file, 'gap'), untyped('gap'));
});

test('forwardedFrom crosses the scan contract only as a one-line name within its bound', () => {
  const good = parseField({ ...vagueText('theme'), type: 'enum', options: ['a', 'b'], forwardedFrom: 'Section' }, 'f');
  assert.equal(good.forwardedFrom, 'Section');
  assert.equal('forwardedFrom' in parseField(vagueText('theme'), 'f'), false, 'absent stays absent');
  for (const [bad, message] of [
    [42, /expected string/],
    ['', /expected a component name/],
    ['Two\nlines', /expected a component name/],
    ['x'.repeat(LIMITS.tagNameCharsMax + 1), /exceeds/],
  ]) {
    assert.throws(() => parseField({ ...vagueText('theme'), forwardedFrom: bad }, 'f'), message);
  }
});

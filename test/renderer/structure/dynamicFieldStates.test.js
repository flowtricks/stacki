// Goal: a loop item's Settings (`<Block {...props} />` over CMS sections) tells the person which of the component's
// props the item's CMS data holds. A key the item holds is the normal chip, its tooltip saying the kind and the value; a
// declared prop the item leaves out is a dimmed chip noting "Not set" (and the component's default); a required one that
// is missing is dimmed with a warning; an item whose data no file the editor writes holds (a Markdown entry) is locked
// with the reason. Clearing a field deletes its key, setting a missing one adds the key at the item's own place. Every
// chip wears the kind of its value: what the component declares first, then what the item holds, else unknown.
// Method: the shell's pure model (src/app/shell/dynamicFieldStates.ts) and the panel's extras (dynamicSettings.ts
// fieldExtraOf) are bundled from source and called on the fixture test/fixtures/pageBlocks as main reads it and on
// hand-made copies, valid, missing, read-only and invalid; the window's chip watcher (src/ui/chipKind/) then decorates
// real chips in JSDOM under a holder carrying those facts, as the Settings panel draws them.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { parsePropSchema } = require('#dist/electron/parse/astroParser.js');
const { parseField } = require('#dist/shared/properties/propSchema.js');
const { readDynamicTags } = require('#dist/electron/properties/dynamicComponents/pageDynamicTags.js');
const { projectModuleHost } = require('#dist/electron/properties/dynamicComponents/moduleHost.js');
const { repoPath } = require('../../helpers/sources.js');

const buildDirectory = repoPath('node_modules/.stacki-test');
const FIXTURE = repoPath('test/fixtures/pageBlocks');
const PAGE_FILE = path.join(FIXTURE, 'src/pages/index.astro');

const bundle = async (contents, name) => {
  const outfile = path.join(buildDirectory, name);
  await esbuild.build({
    stdin: { contents, resolveDir: repoPath('.'), loader: 'tsx' },
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'],
    loader: { '.css': 'empty' },
    logLevel: 'silent',
  });
  return require(outfile);
};

// Words a test can read back: the key, and its values when it has any.
const translate = (key, values) => (values === undefined ? key : `${key}${JSON.stringify(values)}`);
const NOT_SET = 'contentUi.field.notSet';
const field = (input) => parseField({ optional: true, ...input }, input.name);
const SPREAD_TAG = { props: { '...props': { type: 'spread', value: '(props as any)' } }, attrOrder: ['...props'] };
const ORIGIN = { file: 'src/content/home.json', pointer: ['sections', 1] };
// An item read from home.json, or (with an explicit undefined) from a Markdown entry, whose data has no file to write.
const copyOf = (values, ...origin) => itemCopy(values, origin.length === 0 ? ORIGIN : origin[0]);
const itemCopy = (values, propsOrigin) => ({
  iterations: [1],
  key: 'feature',
  outcome: { kind: 'component', component: { name: 'Feature', file: 'src/components/blocks/Feature.astro' } },
  props: Object.entries(values).map(([name, value]) => ({
    name,
    value,
    origin: propsOrigin === undefined ? undefined : { file: propsOrigin.file, pointer: [...propsOrigin.pointer, name] },
  })),
  propsOrigin,
});
const factsOf = (helpers, state) => helpers.parseChipFacts(state.chipFacts);

// A component like the owner's: words, a list, choices with a default, a required heading, an object, a switch.
const SCHEMA = [
  field({ name: 'heading', type: 'string', optional: false }),
  field({ name: 'body', type: 'string', doc: '@format richtext' }),
  field({ name: 'features', type: 'code', itemKind: 'text' }),
  field({ name: 'theme', type: 'enum', options: ['dark', 'light'], default: 'dark' }),
  field({ name: 'paddingTop', type: 'number', default: 4 }),
  field({ name: 'wide', type: 'boolean' }),
  field({
    name: 'button',
    type: 'code',
    codeKind: 'object',
    shape: [
      { name: 'label', type: 'string' },
      { name: 'to', type: 'string', format: 'link', optional: true },
    ],
  }),
  field({ name: 'extra', type: 'other' }),
];

function checkPresence(helpers) {
  const states = helpers.dynamicFieldStates(
    copyOf({ heading: 'Designed to belong', features: ['a', 'b', 'c'], extra: 'https://example.com', button: { label: 'Go' } }),
    SPREAD_TAG,
    SCHEMA,
    translate,
  );
  // Present: the value, writable, a plain chip whose tip is the value.
  const heading = states.get('heading');
  assert.deepEqual(heading.presence, { kind: 'present', value: 'Designed to belong' });
  assert.equal(heading.writable, true);
  assert.deepEqual(factsOf(helpers, heading).get('props.heading'), { value: { kind: 'text' }, tip: 'Designed to belong', note: undefined, state: undefined });
  // An empty list is present, not "Not set"; a list's count rides with its kind.
  assert.deepEqual(factsOf(helpers, states.get('features')).get('props.features').value, { kind: 'list', count: 3 });
  // Missing, optional, with a default: dimmed, "Not set · defaults to dark".
  const theme = states.get('theme');
  assert.deepEqual(theme.presence, { kind: 'missing', required: false, fallback: 'dark' });
  const themeFact = factsOf(helpers, theme).get('props.theme');
  assert.equal(themeFact.state, 'missing');
  assert.equal(themeFact.note, `${NOT_SET} · contentUi.field.defaultsTo{"value":"dark"}`);
  assert.equal(themeFact.value.kind, 'text', 'a choice is words, even while not set');
  assert.equal(factsOf(helpers, states.get('paddingTop')).get('props.paddingTop').note, `${NOT_SET} · contentUi.field.defaultsTo{"value":"4"}`);
  // Missing, optional, no default: just "Not set".
  assert.equal(factsOf(helpers, states.get('wide')).get('props.wide').note, NOT_SET);
  assert.equal(factsOf(helpers, states.get('body')).get('props.body').state, 'missing');
  // Required and missing: the warning state.
  const bare = helpers.dynamicFieldStates(copyOf({}), SPREAD_TAG, SCHEMA, translate);
  assert.deepEqual(bare.get('heading').presence, { kind: 'missing', required: true, fallback: undefined });
  const headingFact = factsOf(helpers, bare.get('heading')).get('props.heading');
  assert.equal(headingFact.state, 'required');
  assert.equal(headingFact.tip, `${NOT_SET} · props.field.requiredNeeds`);
  // A whole object the item leaves out is one dimmed chip; a present one states each field, a declared one it leaves
  // out included, as its own chip.
  assert.equal(factsOf(helpers, bare.get('button')).get('props.button').state, 'missing');
  const button = factsOf(helpers, states.get('button'));
  assert.equal(button.get('props.button.label').state, undefined);
  assert.equal(button.get('props.button.label').tip, 'Go');
  assert.equal(button.get('props.button.to').state, 'missing', 'a declared field the object leaves out is Not set');
  assert.equal(button.get('props.button.to').value.kind, 'link', 'its kind is still the declared one');
  // A field the tag writes itself is the tag's, not the item's data: no state. No spread: nothing is bound.
  const written = { ...SPREAD_TAG, props: { ...SPREAD_TAG.props, heading: { type: 'expr', value: 'item.title' } } };
  assert.equal(helpers.dynamicFieldStates(copyOf({}), written, SCHEMA, translate).has('heading'), false);
  assert.equal(helpers.dynamicFieldStates(copyOf({}), { props: {}, attrOrder: [] }, SCHEMA, translate).size, 0);
}

function checkKinds(helpers) {
  const kind = (input, value) => helpers.chipValueOf(field(input), value).kind;
  // Declared first.
  assert.equal(kind({ name: 'heading', type: 'string' }, undefined), 'text');
  assert.equal(kind({ name: 'theme', type: 'enum', options: ['a'] }, undefined), 'text');
  assert.equal(kind({ name: 'padding', type: 'number' }, undefined), 'number');
  assert.equal(kind({ name: 'wide', type: 'boolean' }, undefined), 'boolean');
  assert.equal(kind({ name: 'features', type: 'code', itemKind: 'text' }, undefined), 'list');
  assert.equal(kind({ name: 'rows', type: 'code' }, undefined), 'list');
  assert.equal(kind({ name: 'button', type: 'code', codeKind: 'object' }, undefined), 'object');
  assert.equal(kind({ name: 'cta', type: 'string', format: 'link' }, undefined), 'link', 'a prop traced into an href');
  assert.equal(kind({ name: 'href', type: 'string' }, undefined), 'link', 'named for a link');
  assert.equal(kind({ name: 'image', type: 'string' }, undefined), 'image', 'named for an image');
  assert.equal(kind({ name: 'body', type: 'string', doc: '@format richtext' }, undefined), 'markup');
  assert.equal(kind({ name: 'photo', type: 'other', valueType: { kind: 'image' } }, undefined), 'image');
  assert.equal(kind({ name: 'widget', type: 'other', typeText: 'AstroComponentFactory' }, undefined), 'component');
  // The declaration wins over what the item holds.
  assert.equal(kind({ name: 'heading', type: 'string' }, 42), 'text');
  // Silent declaration: the item's value says.
  assert.equal(kind({ name: 'extra', type: 'other' }, 'Words'), 'text');
  assert.equal(kind({ name: 'extra', type: 'other' }, 7), 'number');
  assert.equal(kind({ name: 'extra', type: 'other' }, true), 'boolean');
  assert.equal(kind({ name: 'extra', type: 'other' }, ['a']), 'list');
  assert.equal(kind({ name: 'extra', type: 'other' }, { a: 1 }), 'object');
  assert.equal(kind({ name: 'extra', type: 'other' }, '/hero.svg'), 'image');
  assert.equal(kind({ name: 'extra', type: 'other' }, 'https://example.com'), 'link');
  // Neither says: unknown.
  assert.equal(kind({ name: 'extra', type: 'other' }, undefined), 'unknown');
  assert.equal(kind({ name: 'extra', type: 'mystery' }, undefined), 'unknown');
}

function checkWrites(helpers) {
  // Read-only: an item whose data no file the editor writes holds (a Markdown entry's frontmatter has no origin).
  const markdown = helpers.dynamicFieldStates(copyOf({ heading: 'From Markdown' }, undefined), SPREAD_TAG, SCHEMA, translate);
  assert.equal(markdown.get('heading').writable, false);
  assert.equal(markdown.get('theme').writable, false);
  const outside = helpers.dynamicFieldStates(copyOf({ heading: 'x' }, { file: 'content/home.json', pointer: [0] }), SPREAD_TAG, SCHEMA, translate);
  assert.equal(outside.get('heading').writable, false, 'only a file under src/ is a CMS file the editor writes');
  let cleared = 0;
  const clear = () => {
    cleared += 1;
  };
  const locked = helpers.fieldExtraOf(markdown.get('heading'), translate, clear);
  assert.equal(locked.lockedReason, 'props.dynamic.readOnly', 'locked, saying why');
  assert.equal(locked.reset, undefined, 'nothing to clear where nothing can be written');
  assert.equal(helpers.fieldExtraOf(markdown.get('theme'), translate, clear).unset, true);
  // Writable: a present key clears through the host (deleting it), a missing one is unset with nothing to clear.
  const states = helpers.dynamicFieldStates(copyOf({ heading: 'Hi' }), SPREAD_TAG, SCHEMA, translate);
  const present = helpers.fieldExtraOf(states.get('heading'), translate, clear);
  assert.equal(present.lockedReason, undefined);
  assert.equal(present.unset, undefined);
  present.reset();
  assert.equal(cleared, 1);
  const missing = helpers.fieldExtraOf(states.get('theme'), translate, clear);
  assert.equal(missing.unset, true);
  assert.equal(missing.reset, undefined);
  assert.equal(helpers.fieldExtraOf(undefined, translate, clear), undefined, 'a field with no state has no extras');
  // Clearing deletes the key; setting a missing one adds it at the item's place, after its other keys.
  const data = { sections: [{ _type: 'hero' }, { _type: 'feature', heading: 'Hi', theme: 'light' }] };
  const copy = copyOf({ heading: 'Hi', theme: 'light' });
  const origin = helpers.originOfProp(copy, 'theme');
  const deleted = helpers.withEdits(data, origin.pointer, [{ pointer: [], value: undefined }]);
  assert.equal(deleted.ok, true);
  assert.deepEqual(deleted.value.sections[1], { _type: 'feature', heading: 'Hi' });
  assert.equal(Object.hasOwn(deleted.value.sections[1], 'theme'), false, 'the key is gone, not written empty');
  assert.equal(JSON.stringify(deleted.value).includes('null'), false);
  const added = helpers.withEdits(deleted.value, helpers.originOfProp(copyOf({ heading: 'Hi' }), 'paddingTop').pointer, [{ pointer: [], value: 8 }]);
  assert.deepEqual(added.value.sections[1], { _type: 'feature', heading: 'Hi', paddingTop: 8 });
  assert.deepEqual(added.value.sections[0], data.sections[0], 'no other item changes');
  // A nested field the object leaves out is added inside it.
  const nested = helpers.withEdits({ sections: [{ button: { label: 'Go' } }] }, ['sections', 0, 'button'], [{ pointer: ['to'], value: '/x' }]);
  assert.deepEqual(nested.value.sections[0].button, { label: 'Go', to: '/x' });
  // Invalid input is refused: code or another binding is not data, and a place the data lacks is never invented.
  assert.deepEqual(helpers.dataEditsOf({ type: 'expr', value: 'props.theme' }, { type: 'expr', value: 'other.path' }), { ok: false, error: 'code' });
  assert.deepEqual(helpers.withEdits(data, ['sections', 9], [{ pointer: ['theme'], value: 'dark' }]), { ok: false, error: 'sections.9.theme' });
  // The binding of an object shows the declared fields the item leaves out, so they can be given; unchanged, they
  // write nothing.
  const attrs = helpers.boundAttrs(copyOf({ button: { label: 'Go' } }), SPREAD_TAG, ['button'], new Map([['button', ['label', 'to']]]));
  assert.deepEqual(attrs.button, { type: 'expr', value: '{ label: props.button.label, to: props.button.to }' });
  assert.deepEqual(helpers.dataEditsOf(attrs.button, attrs.button), { ok: true, value: [] });
  assert.deepEqual(helpers.dataEditsOf(attrs.button, { type: 'expr', value: '{ label: props.button.label, to: "/x" }' }), {
    ok: true,
    value: [{ pointer: ['to'], value: '/x' }],
  });
}

function checkFacts(helpers) {
  // The attribute round-trips, and one that does not parse, or names unknown kinds, says nothing.
  const facts = new Map([['props.a', { value: { kind: 'list', count: 2 }, tip: 'x', note: undefined, state: 'missing' }]]);
  assert.deepEqual(helpers.parseChipFacts(helpers.chipFactsAttribute(facts)).get('props.a'), {
    value: { kind: 'list', count: 2 },
    tip: 'x',
    note: undefined,
    state: 'missing',
  });
  assert.equal(helpers.parseChipFacts('{not json').size, 0);
  assert.equal(helpers.parseChipFacts('[]').size, 0);
  assert.equal(helpers.parseChipFacts('{"props.a":{"value":{"kind":"wizard"}}}').size, 0);
  assert.equal(helpers.parseChipFacts('{"props.a":{"value":{"kind":"text","count":-1},"state":"odd"}}').get('props.a').state, undefined);
  assert.deepEqual(helpers.parseChipFacts('{"props.a":{"value":{"kind":"text","count":-1}}}').get('props.a').value, { kind: 'text' });
}

function checkChips(helpers) {
  // The window's watcher decorates chips under a holder with the host's facts: kind, state and note.
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const document = dom.window.document;
  const states = helpers.dynamicFieldStates(copyOf({ heading: 'Hi', features: [] }), SPREAD_TAG, SCHEMA, translate);
  const root = document.getElementById('root');
  for (const name of ['heading', 'features', 'theme', 'paddingTop']) {
    const holder = document.createElement('div');
    holder.setAttribute('data-chip-facts', states.get(name).chipFacts);
    const chip = document.createElement('span');
    chip.className = 'expr-chip';
    chip.setAttribute('data-expr', `props.${name}`);
    chip.id = name;
    holder.append(chip);
    root.append(holder);
  }
  const resolver = { facts: () => ({ value: { kind: 'unknown' }, source: 'none' }), name: (kind) => kind };
  helpers.decorateWithin(root, resolver);
  const chip = (id) => document.getElementById(id);
  assert.equal(chip('heading').getAttribute('data-value-kind'), 'text');
  assert.equal(chip('features').getAttribute('data-value-kind'), 'list');
  assert.equal(chip('theme').getAttribute('data-value-kind'), 'text');
  assert.equal(chip('paddingTop').getAttribute('data-value-kind'), 'number');
  assert.equal(chip('heading').hasAttribute('data-chip-state'), false, 'a present key is the normal chip');
  assert.equal(chip('features').hasAttribute('data-chip-note'), false, 'an empty list is set');
  assert.equal(chip('theme').getAttribute('data-chip-state'), 'missing');
  assert.equal(chip('theme').getAttribute('data-chip-note'), `${NOT_SET} · contentUi.field.defaultsTo{"value":"dark"}`);
  assert.deepEqual(helpers.chipFactsOf(chip('heading'), resolver), { value: { kind: 'text' }, source: 'host', tip: 'Hi' });
  // A chip with no holder is the resolver's; once the key is set the holder changes and the chip is read again.
  const loose = document.createElement('span');
  loose.className = 'expr-chip';
  loose.setAttribute('data-expr', 'props.theme');
  root.append(loose);
  helpers.decorateWithin(root, resolver);
  assert.equal(loose.getAttribute('data-value-kind'), 'unknown');
  const set = helpers.dynamicFieldStates(copyOf({ theme: 'light' }), SPREAD_TAG, SCHEMA, translate);
  chip('theme').parentElement.setAttribute('data-chip-facts', set.get('theme').chipFacts);
  helpers.decorateWithin(chip('theme').parentElement, resolver);
  assert.equal(chip('theme').hasAttribute('data-chip-state'), false, 'set: the dimming goes');
  assert.equal(chip('theme').hasAttribute('data-chip-note'), false);
}

function checkFixture(helpers) {
  // The fixture as main reads it: Hero's fields, every one the item holds, and Hero's `subtitle = ''` default.
  const source = fs.readFileSync(PAGE_FILE, 'utf8');
  const reply = readDynamicTags({ source, file: PAGE_FILE, host: projectModuleHost(FIXTURE) });
  const hero = reply.tags[0].copies[0];
  const heroSource = fs.readFileSync(path.join(FIXTURE, 'src/components/blocks/Hero.astro'), 'utf8');
  const schema = parsePropSchema(heroSource).map((entry, index) => parseField(JSON.parse(JSON.stringify(entry)), `Hero[${index}]`));
  const states = helpers.dynamicFieldStates(hero, SPREAD_TAG, schema, translate);
  for (const name of ['title', 'subtitle', 'image', 'button']) {
    assert.equal(states.get(name).presence.kind, 'present', `${name} is in the item`);
    assert.equal(states.get(name).writable, true, `${name} is in home.json`);
  }
  const facts = factsOf(helpers, states.get('image'));
  assert.equal(facts.get('props.image').value.kind, 'image', 'named for an image');
  assert.equal(factsOf(helpers, states.get('button')).get('props.button.to').value.kind, 'link', 'traced into an href');
  // The same item without its subtitle: Not set, the declared default being empty words, so no "defaults to".
  const without = { ...hero, props: hero.props.filter((prop) => prop.name !== 'subtitle') };
  const subtitle = helpers.dynamicFieldStates(without, SPREAD_TAG, schema, translate).get('subtitle');
  assert.deepEqual(subtitle.presence, { kind: 'missing', required: false, fallback: undefined });
}

(async () => {
  const helpers = await bundle(
    [
      "export { chipValueOf, dynamicFieldStates, writableOrigin } from './src/app/shell/dynamicFieldStates';",
      "export { boundAttrs, dataEditsOf } from './src/app/shell/dynamicBindings';",
      "export { fieldExtraOf, originOfProp, withEdits } from './src/app/shell/dynamicSettings';",
      "export { chipFactsAttribute, parseChipFacts } from './src/ui/chipKind/chipHostFacts';",
      "export { chipFactsOf, decorateWithin } from './src/ui/chipKind/chipKindDecorator';",
    ].join('\n'),
    'dynamic-field-states-helpers.cjs',
  );
  checkPresence(helpers);
  checkKinds(helpers);
  checkWrites(helpers);
  checkFacts(helpers);
  checkChips(helpers);
  checkFixture(helpers);
  console.log('dynamicFieldStates: ok');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

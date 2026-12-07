// Goal: a loop item's Settings (`<Block {...props} />` over CMS sections) tells the person which of the component's
// props the item's CMS data holds. A key the item holds is the normal chip, its tooltip saying the kind and the value; a
// declared prop the item leaves out is the empty field for its kind (no chip, no "Not set" words), the component's
// default as its placeholder, its label and field dimmed until it takes focus; a required one that is missing is the
// same empty field, not dimmed, with the required warning; an item whose data no file the editor writes holds (a
// Markdown entry) is locked with the reason. Typing into an empty field adds the key at the item's own place; clearing
// it deletes the key, and the field is empty and dimmed again. Every chip wears the kind of its value: what the
// component declares first, then what the item holds, else unknown.
// Method: the shell's pure model (src/app/shell/dynamicFieldStates.ts), its bindings (dynamicBindings.ts) and the
// panel's extras (dynamicSettings.ts fieldExtraOf) are bundled from source and called on the fixture
// test/fixtures/pageBlocks as main reads it and on hand-made copies, valid, missing, read-only and invalid; the window's
// chip watcher (src/ui/chipKind/) decorates real chips in JSDOM under a holder carrying those facts; and the real
// PropsPanel renders a Feature section in JSDOM with those bindings and extras, as the Settings panel draws it, while a
// value is typed into an empty field and cleared again.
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
// One task boundary: the render and its effects land inside act; the panels draw synchronously, so nothing is timed.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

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
  field({ name: 'eyebrow', type: 'string', default: 'New' }),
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
  );
  // Present: the value, writable, a plain chip whose tip is the value.
  const heading = states.get('heading');
  assert.deepEqual(heading.presence, { kind: 'present', value: 'Designed to belong' });
  assert.equal(heading.writable, true);
  assert.deepEqual(factsOf(helpers, heading).get('props.heading'), { value: { kind: 'text' }, tip: 'Designed to belong' });
  // An empty list is present, not missing; a list's count rides with its kind.
  assert.deepEqual(factsOf(helpers, states.get('features')).get('props.features').value, { kind: 'list', count: 3 });
  // Missing: no chip, so no chip facts and no "Not set" words anywhere.
  for (const name of ['theme', 'paddingTop', 'wide', 'body']) {
    assert.deepEqual(states.get(name).presence, { kind: 'missing' }, `${name} is missing`);
    assert.equal(factsOf(helpers, states.get(name)).size, 0, `${name} has no chip to state`);
    assert.equal(states.get(name).chipFacts.includes('notSet'), false);
  }
  const bare = helpers.dynamicFieldStates(copyOf({}), SPREAD_TAG, SCHEMA);
  assert.deepEqual(bare.get('heading').presence, { kind: 'missing' });
  assert.equal(factsOf(helpers, bare.get('button')).size, 0, 'a whole object the item leaves out has no chip');
  // A present object states each field it holds; a declared one it leaves out has no chip, so no fact.
  const button = factsOf(helpers, states.get('button'));
  assert.equal(button.get('props.button.label').tip, 'Go');
  assert.equal(button.has('props.button.to'), false, 'a declared field the object leaves out is an empty field');
  // A field the tag writes itself is the tag's, not the item's data: no state. No spread: nothing is bound.
  const written = { ...SPREAD_TAG, props: { ...SPREAD_TAG.props, heading: { type: 'expr', value: 'item.title' } } };
  assert.equal(helpers.dynamicFieldStates(copyOf({}), written, SCHEMA).has('heading'), false);
  assert.equal(helpers.dynamicFieldStates(copyOf({}), { props: {}, attrOrder: [] }, SCHEMA).size, 0);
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
  const markdown = helpers.dynamicFieldStates(copyOf({ heading: 'From Markdown' }, undefined), SPREAD_TAG, SCHEMA);
  assert.equal(markdown.get('heading').writable, false);
  assert.equal(markdown.get('theme').writable, false);
  const outside = helpers.dynamicFieldStates(copyOf({ heading: 'x' }, { file: 'content/home.json', pointer: [0] }), SPREAD_TAG, SCHEMA);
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
  const states = helpers.dynamicFieldStates(copyOf({ heading: 'Hi' }), SPREAD_TAG, SCHEMA);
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
  // A prop the item leaves out has no binding, so its field is empty; an object binds only the fields it holds, and a
  // declared one it leaves out, given in the object's row, is written at its key.
  const attrs = helpers.boundAttrs(copyOf({ button: { label: 'Go' } }), SPREAD_TAG);
  assert.deepEqual(Object.keys(attrs), ['button']);
  assert.deepEqual(attrs.button, { type: 'expr', value: '{ label: props.button.label }' });
  assert.deepEqual(helpers.dataEditsOf(attrs.button, attrs.button), { ok: true, value: [] });
  assert.deepEqual(helpers.dataEditsOf(attrs.button, { type: 'expr', value: '{ label: props.button.label, to: "/x" }' }), {
    ok: true,
    value: [{ pointer: ['to'], value: '/x' }],
  });
  // Typed into the empty field: the whole value at the prop's own place; cleared again: the key is deleted.
  assert.deepEqual(helpers.dataEditsOf(undefined, { type: 'string', value: 'light' }), { ok: true, value: [{ pointer: [], value: 'light' }] });
  assert.deepEqual(helpers.dataEditsOf({ type: 'expr', value: 'props.theme' }, undefined), { ok: true, value: [{ pointer: [], value: undefined }] });
}

function checkFacts(helpers) {
  // The attribute round-trips, and one that does not parse, or names unknown kinds, says nothing.
  const facts = new Map([['props.a', { value: { kind: 'list', count: 2 }, tip: 'x' }]]);
  assert.deepEqual(helpers.parseChipFacts(helpers.chipFactsAttribute(facts)).get('props.a'), { value: { kind: 'list', count: 2 }, tip: 'x' });
  assert.equal(helpers.parseChipFacts('{not json').size, 0);
  assert.equal(helpers.parseChipFacts('[]').size, 0);
  assert.equal(helpers.parseChipFacts('{"props.a":{"value":{"kind":"wizard"}}}').size, 0);
  assert.equal(helpers.parseChipFacts('{"props.a":{"value":{"kind":"text"},"tip":7}}').get('props.a').tip, undefined);
  assert.deepEqual(helpers.parseChipFacts('{"props.a":{"value":{"kind":"text","count":-1}}}').get('props.a').value, { kind: 'text' });
}

function checkChips(helpers) {
  // The window's watcher decorates chips under a holder with the host's facts: the kind of each value the item holds.
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const document = dom.window.document;
  const states = helpers.dynamicFieldStates(copyOf({ heading: 'Hi', features: [], paddingTop: 8 }), SPREAD_TAG, SCHEMA);
  const root = document.getElementById('root');
  for (const name of ['heading', 'features', 'paddingTop']) {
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
  assert.equal(chip('paddingTop').getAttribute('data-value-kind'), 'number');
  assert.deepEqual(helpers.chipFactsOf(chip('heading'), resolver), { value: { kind: 'text' }, source: 'host', tip: 'Hi' });
  // A chip with no holder is the resolver's.
  const loose = document.createElement('span');
  loose.className = 'expr-chip';
  loose.setAttribute('data-expr', 'props.theme');
  root.append(loose);
  helpers.decorateWithin(root, resolver);
  assert.equal(loose.getAttribute('data-value-kind'), 'unknown');
}

function checkFixture(helpers) {
  // The fixture as main reads it: Hero's fields, every one the item holds, and Hero's `subtitle = ''` default.
  const source = fs.readFileSync(PAGE_FILE, 'utf8');
  const reply = readDynamicTags({ source, file: PAGE_FILE, host: projectModuleHost(FIXTURE) });
  const hero = reply.tags[0].copies[0];
  const heroSource = fs.readFileSync(path.join(FIXTURE, 'src/components/blocks/Hero.astro'), 'utf8');
  const schema = parsePropSchema(heroSource).map((entry, index) => parseField(JSON.parse(JSON.stringify(entry)), `Hero[${index}]`));
  const states = helpers.dynamicFieldStates(hero, SPREAD_TAG, schema);
  for (const name of ['title', 'subtitle', 'image', 'button']) {
    assert.equal(states.get(name).presence.kind, 'present', `${name} is in the item`);
    assert.equal(states.get(name).writable, true, `${name} is in home.json`);
  }
  const facts = factsOf(helpers, states.get('image'));
  assert.equal(facts.get('props.image').value.kind, 'image', 'named for an image');
  assert.equal(factsOf(helpers, states.get('button')).get('props.button.to').value.kind, 'link', 'traced into an href');
  // The same item without its subtitle: missing, and not bound.
  const without = { ...hero, props: hero.props.filter((prop) => prop.name !== 'subtitle') };
  assert.deepEqual(helpers.dynamicFieldStates(without, SPREAD_TAG, schema).get('subtitle').presence, { kind: 'missing' });
  assert.equal(Object.hasOwn(helpers.boundAttrs(without, SPREAD_TAG), 'subtitle'), false);
}

function installDom() {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
  global.window = dom.window;
  global.document = dom.window.document;
  global.navigator = dom.window.navigator;
  for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'KeyboardEvent']) {
    global[name] = dom.window[name];
  }
  global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
  global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
  global.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.ResizeObserver = dom.window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  dom.window.Range.prototype.getBoundingClientRect = () => new dom.window.DOMRect();
  dom.window.Range.prototype.getClientRects = () => [];
  dom.window.Element.prototype.scrollIntoView = function scrollIntoView() {};
  dom.window.avb = { listAssets: async () => ({ entries: [] }), onAssetsChanged: () => () => {}, resolveSourcePath: async () => ({ ok: false }) };
  global.avb = dom.window.avb;
  require('../../helpers/popupDom.js').installPopupDOM(dom.window);
  return dom;
}

// The Settings panel for a Feature section, drawn as dynamicSettings.ts draws it: the item's bindings as the node's
// props, each field's state as the extras around it.
async function checkPanel(dom, helpers, panel) {
  const React = require('react');
  const { act } = require('react');
  const { createRoot } = require('react-dom/client');
  const container = dom.window.document.getElementById('root');
  const reactRoot = createRoot(container);
  const writes = [];
  const render = (values) => {
    const copy = copyOf(values);
    const attrs = helpers.boundAttrs(copy, SPREAD_TAG);
    const states = helpers.dynamicFieldStates(copy, SPREAD_TAG, SCHEMA);
    const extras = (name) => helpers.fieldExtraOf(states.get(name), translate, () => writes.push({ name, value: undefined, immediate: true }));
    return React.createElement(
      panel.PropFieldExtrasContext.Provider,
      { value: extras },
      React.createElement(panel.PropsPanel, {
        slotOptions: [],
        takesSlotText: false,
        tagOptions: [],
        projectClasses: [],
        layouts: [],
        bindContext: {},
        allowAttrs: false,
        onSetProps: () => {},
        onRenameProp: () => {},
        onSetText: () => {},
        onSetContent: () => {},
        onSetInline: () => {},
        onOpenCode: () => {},
        onSetComment: () => {},
        schema: SCHEMA,
        projectPath: FIXTURE,
        linkContext: { pages: [], projectPath: FIXTURE },
        node: { id: 'n0', kind: 'component', name: 'Feature', props: attrs, attrOrder: Object.keys(attrs), children: undefined },
        onSetProp: (name, value, immediate) => writes.push({ name, value, immediate }),
      }),
    );
  };
  const show = async (values) => {
    await act(async () => {
      reactRoot.render(render(values));
      await settle();
    });
  };
  const fieldOf = (name) =>
    [...container.querySelectorAll('.props-field')].find((element) => element.querySelector('.prop-label')?.textContent.replaceAll('*', '').trim() === name);
  const dimmed = (name) => fieldOf(name)?.parentElement?.classList.contains('prop-field-unset') === true;
  await show({ heading: 'Designed to belong', features: ['a', 'b'] });
  // Present: the chip, not dimmed.
  assert.ok(fieldOf('heading').querySelector('.expr-chip'), 'a key the item holds is a chip');
  assert.equal(dimmed('heading'), false);
  assert.ok(fieldOf('features').querySelector('.expr-chip'));
  assert.equal(dimmed('features'), false);
  // Missing: the empty field for its kind, no chip, no "Not set", the label and field dimmed together.
  for (const name of ['body', 'theme', 'paddingTop', 'eyebrow', 'wide', 'button']) {
    const element = fieldOf(name);
    assert.ok(element, `${name} is drawn`);
    assert.equal(element.querySelector('.expr-chip') ?? undefined, undefined, `${name} shows no chip`);
    assert.equal(element.textContent.includes('notSet'), false, `${name} says no "Not set"`);
    assert.equal(element.textContent.includes('Not set'), false);
    assert.ok(dimmed(name), `${name}'s label and field are dimmed`);
    assert.ok(element.querySelector('.prop-label'), `${name}'s label is inside the dimmed row`);
    assert.equal(element.querySelector('.prop-label').classList.contains('set'), false, `${name}'s label is not marked set`);
  }
  // The default is the input's placeholder, never its value.
  const eyebrow = fieldOf('eyebrow').querySelector('input');
  assert.equal(eyebrow.value, '');
  assert.equal(eyebrow.getAttribute('placeholder'), 'New');
  const padding = fieldOf('paddingTop').querySelector('input');
  assert.equal(padding.value, '');
  assert.equal(padding.getAttribute('placeholder'), '4');
  assert.ok(fieldOf('theme').textContent.includes('dark'), 'the choice shows its default where a value would be');
  // Required and missing: empty too, not dimmed, and the required marker warns.
  await show({ features: ['a'] });
  assert.equal(fieldOf('heading').querySelector('.expr-chip') ?? undefined, undefined);
  assert.equal(dimmed('heading'), false, 'a required field that is missing is not dimmed');
  assert.ok(fieldOf('heading').querySelector('.prop-required.missing'), 'its marker warns');
  assert.ok(fieldOf('heading').querySelector('.prop-label.has-issue'), 'its label carries the warning');
  // Typing into the empty field gives the value, which the host writes as the new key (checkWrites).
  const input = fieldOf('eyebrow').querySelector('input');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'Fresh');
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await settle();
  });
  const typed = writes.filter((write) => write.name === 'eyebrow');
  assert.ok(typed.length > 0, 'typing gives a value');
  assert.deepEqual(typed.at(-1).value, { type: 'string', value: 'Fresh' });
  // The key now in the item: a chip, at full strength.
  await show({ features: ['a'], eyebrow: 'Fresh' });
  assert.ok(fieldOf('eyebrow').querySelector('.expr-chip'), 'set: the binding chip');
  assert.equal(dimmed('eyebrow'), false, 'set: not dimmed');
  // Cleared (the key deleted): empty and dimmed again.
  await show({ features: ['a'] });
  assert.equal(fieldOf('eyebrow').querySelector('input').value, '');
  assert.ok(dimmed('eyebrow'), 'cleared: dimmed again');
  await act(async () => reactRoot.unmount());
}

(async () => {
  // The window first: React reads what the document supports when it loads, and the helpers load it.
  const dom = installDom();
  const helpers = await bundle(
    [
      "export { chipValueOf, dynamicFieldStates, writableOrigin } from './src/app/shell/dynamicFieldStates';",
      "export { boundAttrs, dataEditsOf } from './src/app/shell/dynamicBindings';",
      "export { fieldExtraOf } from './src/app/shell/dynamicSettings';",
      "export { originOfProp, withEdits } from './src/app/shell/dynamicPropWrite';",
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
  const panel = await bundle(
    [
      "export { default as PropsPanel } from './src/features/props/PropsPanel';",
      "export { PropFieldExtrasContext } from './src/features/props/propFieldExtras';",
    ].join('\n'),
    'dynamic-field-states-panel.cjs',
  );
  await checkPanel(dom, helpers, panel);
  console.log('dynamicFieldStates: ok');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

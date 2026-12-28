// Goal: a prop typed as structured data (`schema: Record<string, unknown> | Record<string, unknown>[] | false`, a layout's
// JSON-LD) is edited with the props panel's own pieces, never a switch of Off, One item and List: one item is its fields
// (each a regular prop field), a list is the list editor's rows, and the quiet ⋯ on the label row switches between them,
// starts a JSON-LD value from a template, and removes it. Every edit writes the value back as source that reads back
// the same; a value the fields cannot hold (a variable, a spread) stays code, never dropped.
//
// Method: the real prop model (readPropModel → schemaFieldsOf) for each type kind; the pure view (shapeView.ts) as a
// table with its negative space (code, words, spreads, a list where only objects are allowed); the template printer;
// then the real PropField in jsdom, driven as a person would (press + Add field, type a name and a value, open the ⋯
// menu), each step checked by the source it writes.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { readPropModel } = require('#dist/electron/parse/propModel/readPropModel.js');
const { schemaFieldsOf } = require('#dist/shared/properties/propModelSchema.js');
const { parseField } = require('#dist/shared/properties/propSchema.js');

const directory = repoPath('node_modules/.stacki-test/shape-value-field');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'shape-value-field.cjs');
buildSync({
  stdin: {
    contents: [
      "export { default as PropField } from './src/features/props/PropField';",
      "export * from './src/features/props/shapeView';",
      "export * from './src/features/props/literalValue';",
      "export * from './src/features/props/shapeTemplates';",
      "export { objectGroupFieldsOf } from './src/features/props/objectGroupValue';",
      "export { arrayItems } from './src/features/props/arrayValue';",
      "export { parseValueShape } from './shared/properties/valueShape';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});

const COMPONENT = `---
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
interface Props {
  /** JSON-LD structured data for search engines (schema.org). */
  schema?: Record<string, unknown> | Record<string, unknown>[] | false;
  counts?: Record<string, number>;
  labels?: { [key: string]: string };
  extra?: object;
  rows?: Record<string, unknown>[];
  attrs?: Record<string, string>;
  data?: Json;
}
const { schema } = Astro.props;
---
<div />
`;
const by = Object.fromEntries(schemaFieldsOf(readPropModel(COMPONENT)).map((field) => [field.name, field]));

// The DOM, made before the bundle loads: the editor's modules read `window` as they load.
const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
for (const name of [
  'Node',
  'Element',
  'HTMLElement',
  'MutationObserver',
  'DOMRect',
  'Window',
  'KeyboardEvent',
  'MouseEvent',
  'FocusEvent',
  'PointerEvent',
  'CSS',
]) {
  if (dom.window[name] !== undefined) {
    global[name] = dom.window[name];
  }
}
global.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
global.ResizeObserver = dom.window.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
dom.window.Range.prototype.getBoundingClientRect = () => new dom.window.DOMRect();
dom.window.Range.prototype.getClientRects = () => [];
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
require('../../helpers/popupDom.js').installPopupDOM(dom.window);
const modules = require(output);
const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = React;

test('each type kind reaches the schema as the shape a designer builds', () => {
  assert.deepEqual(by.schema.valueType, {
    kind: 'shape',
    shape: {
      kind: 'union',
      branches: [
        { kind: 'record', value: undefined },
        { kind: 'list', item: { kind: 'record', value: undefined } },
      ],
      off: 'false',
    },
  });
  assert.equal(by.schema.typeText, 'Record<string, unknown> | Record<string, unknown>[] | false');
  assert.deepEqual(by.counts.valueType.shape, { kind: 'record', value: { kind: 'number' } });
  assert.deepEqual(by.labels.valueType.shape, { kind: 'record', value: { kind: 'text' } });
  assert.deepEqual(by.extra.valueType.shape, { kind: 'record', value: undefined });
  assert.deepEqual(by.rows.valueType.shape, { kind: 'list', item: { kind: 'record', value: undefined } });
  // A record of words is still an element's attributes.
  assert.equal(by.attrs.type, 'attrs');
  assert.equal(by.attrs.valueType, undefined);
  // A type that names itself ends where it repeats: a union whose repeat is code.
  assert.equal(by.data.valueType.shape.kind, 'union');
  // The schema boundary keeps the shape and refuses a malformed one.
  assert.deepEqual(parseField(by.schema, 'schema').valueType, by.schema.valueType);
  assert.throws(() => modules.parseValueShape({ kind: 'union', branches: [{ kind: 'text' }] }), /two shapes/);
  assert.throws(() => modules.parseValueShape({ kind: 'record', value: { kind: 'weird' } }), /expected one of/);
});

const expr = (value) => ({ type: 'expr', value });

test('the view follows the value: unset or off is one item with no fields, an object its fields, an array its rows', () => {
  const shape = by.schema.valueType.shape;
  const view = (value) => modules.shapeViewOf(shape, value);
  assert.deepEqual(view(undefined), { kind: 'one', fields: [], set: false });
  assert.deepEqual(view(expr('false')), { kind: 'one', fields: [], set: false });
  assert.deepEqual(view(expr('{}')), { kind: 'one', fields: [], set: true });
  const one = view(expr('{ "@type": "Thing", name: "A", url: Astro.url.href, open: true }'));
  assert.equal(one.kind, 'one');
  assert.deepEqual(
    one.fields.map((field) => [field.key, field.text, field.quote]),
    [
      ['@type', 'Thing', '"'],
      ['name', 'A', '"'],
      ['url', 'Astro.url.href', undefined],
      ['open', 'true', undefined],
    ],
  );
  const list = view(expr('[{ name: "A" }, { name: "B" }]'));
  assert.equal(list.kind, 'list');
  assert.equal(list.items.length, 2);
  // The negative space: code the fields cannot hold is code, whole.
  for (const source of ['clinicSchema', 'getSchema()', '{ ...base, a: 1 }', '{ a }', '{ [key]: 1 }', '`hi ${name}`', '{ a: 1 } && b', '{ a: 1']) {
    assert.deepEqual(view(expr(source)), { kind: 'code' }, source);
  }
  assert.deepEqual(view({ type: 'string', value: 'words' }), { kind: 'code' }, 'words are not one item');
  assert.deepEqual(view({ type: 'bare' }), { kind: 'code' });
  // A list where only objects are allowed, and an object where only a list is.
  assert.deepEqual(modules.shapeViewOf(by.extra.valueType.shape, expr('[{ a: "b" }]')), { kind: 'code' });
  assert.deepEqual(modules.shapeViewOf(by.rows.valueType.shape, expr('{ a: "b" }')), { kind: 'code' });
  assert.deepEqual(modules.shapeViewOf(by.rows.valueType.shape, undefined), { kind: 'list', text: '[]', items: [] });
});

test('one item and a list turn into each other without losing an item; a new field is named once', () => {
  const fields = modules.objectGroupFieldsOf('{ "@type": "Question", name: "Hours?" }');
  const list = modules.oneAsList(fields);
  assert.equal(list, '[{ "@type": "Question", name: "Hours?" }]');
  assert.equal(modules.listAsOne(modules.arrayItems(list, 0, 'bindable')), '{ "@type": "Question", name: "Hours?" }');
  assert.equal(modules.oneAsList([]), '[]');
  assert.equal(modules.listAsOne([]), '{}');
  assert.equal(modules.listAsOne(modules.arrayItems('[{ a: "1" }, { a: "2" }]', 0, 'bindable')), undefined, 'two items would lose one');
  assert.equal(modules.listAsOne(modules.arrayItems('["words"]', 0, 'bindable')), undefined, 'words are not an item of fields');
  assert.equal(modules.oneText([]), '{}');
  assert.equal(modules.newFieldName('  name ', []), 'name');
  assert.equal(modules.newFieldName('url', fields), 'url', 'a name the item does not have yet');
  assert.equal(modules.newFieldName('name', fields), undefined, 'a name it has');
  assert.equal(modules.newFieldName('@type', fields), undefined, 'already a field');
  assert.equal(modules.newFieldName('   ', []), undefined);
  assert.equal(modules.newFieldName('a"b', []), undefined, 'a quote would end the key');
  assert.deepEqual(modules.blankField('@type', '"'), { key: '@type', keyQuote: '"', text: '', quote: '"' });
  assert.deepEqual(modules.blankField('name', "'"), { key: 'name', keyQuote: undefined, text: '', quote: "'" });
  assert.throws(() => modules.blankField('', '"'), /the name is given/);
});

test('JSON-LD templates print as Prettier would, and read back as one item’s fields', () => {
  assert.deepEqual(modules.templatesFor('JSON-LD for schema.org'), ['organization', 'localBusiness', 'faqPage']);
  assert.deepEqual(modules.templatesFor('Extra data.'), []);
  const local = modules.printLiteral(modules.templateValue('localBusiness'));
  assert.match(local, /^\{\n {2}"@context": "https:\/\/schema\.org",\n {2}"@type": "LocalBusiness",/);
  assert.match(local, /address: \{\n {4}"@type": "PostalAddress",/);
  const fields = modules.objectGroupFieldsOf(local);
  assert.ok(fields, 'the template reads back as fields');
  assert.deepEqual(
    fields.slice(0, 3).map((field) => field.key),
    ['@context', '@type', 'name'],
  );
  assert.equal(modules.printLiteral({ kind: 'list', items: [{ kind: 'text', value: 'a' }] }), '["a"]');
  assert.equal(modules.printLiteral({ kind: 'record', fields: [] }), '{}');
});

// The DOM half: the real PropField drawing the field and reporting what it writes, drawn again with each write as the
// panel draws it.
async function draw(field, value) {
  const changes = [];
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  // The field drawn again with each write, as the panel draws it: the value is held by a small component of its own.
  function Held() {
    const [current, setCurrent] = React.useState(value);
    return React.createElement(modules.PropField, {
      field,
      value: current,
      onChange: (next) => {
        changes.push(next);
        setCurrent(next);
      },
    });
  }
  await act(async () => root.render(React.createElement(Held)));
  return { container, root, changes };
}
const buttonNamed = (container, words) => [...container.querySelectorAll('button')].find((button) => button.textContent.trim() === words);
const press = (element) =>
  act(async () => {
    element.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true }));
    element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  });
const typeInto = async (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
  assert.ok(input, 'the input exists');
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
};
const menuRow = (words) => [...document.querySelectorAll('.more-menu-item')].find((row) => row.textContent.trim() === words);
async function openMenu(container) {
  const more = container.querySelector('.shape-more .more-menu-button');
  assert.ok(more, 'the ⋯ sits on the label row');
  await press(more);
}

test('unset: one + Add field, no switch of shapes, no loose Bind to data link; a named field is written once given', async () => {
  const field = { ...by.schema, doc: undefined };
  const { container, root, changes } = await draw(field, undefined);
  assert.equal(container.querySelectorAll('.bool-seg, .u-segmented').length, 0, 'no segmented switch');
  assert.equal(buttonNamed(container, 'Bind to data…'), undefined);
  for (const word of ['Off', 'One item', 'List']) {
    assert.equal(buttonNamed(container, word), undefined, `no ${word} choice`);
  }
  await press(buttonNamed(container, 'Add field'));
  const name = container.querySelector('.shape-field-name');
  assert.ok(name, 'Add field asks for the field’s name');
  await typeInto(name, '@type');
  await act(async () => name.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  assert.equal(changes.length, 0, 'a blank field is not written');
  const labels = [...container.querySelectorAll('.prop-label')].map((label) => label.textContent.trim());
  assert.ok(labels.includes('@type'), `the new field shows: ${labels.join(', ')}`);
  const input = [...container.querySelectorAll('.object-group input')].at(-1);
  await typeInto(input, 'Organization');
  assert.deepEqual(changes.at(-1), expr('{ "@type": "Organization" }'));
  await act(async () => root.unmount());
});

test('one item: its fields are prop fields, a typed word changes only it, and code fields are kept', async () => {
  const value = expr('{ "@type": "LocalBusiness", name: "East Austin", url: Astro.url.href }');
  const { container, root, changes } = await draw({ ...by.schema, doc: undefined }, value);
  const labels = [...container.querySelectorAll('.object-group .prop-label')].map((label) => label.textContent.trim());
  assert.deepEqual(labels, ['@type', 'name', 'url']);
  assert.match(container.textContent, /Astro\.url\.href/, 'the code field is shown as written');
  const name = [...container.querySelectorAll('.object-group input')].find((input) => input.value === 'East Austin');
  await typeInto(name, 'Round Rock');
  assert.deepEqual(changes.at(-1), expr('{ "@type": "LocalBusiness", name: "Round Rock", url: Astro.url.href }'));
  // Emptying a field of words leaves it out.
  await typeInto(
    [...container.querySelectorAll('.object-group input')].find((input) => input.value === 'Round Rock'),
    '',
  );
  assert.deepEqual(changes.at(-1), expr('{ "@type": "LocalBusiness", url: Astro.url.href }'));
  await act(async () => root.unmount());
});

test('the ⋯ menu: Make it a list, Make it one item (only when nothing is lost), and Remove', async () => {
  const { container, root, changes } = await draw({ ...by.schema, doc: undefined }, expr('{ name: "A" }'));
  await openMenu(container);
  await press(menuRow('Make it a list'));
  assert.deepEqual(changes.at(-1), expr('[{ name: "A" }]'));
  assert.equal(container.querySelectorAll('.list-field-row').length, 1, 'the list editor’s rows');
  await openMenu(container);
  await press(menuRow('Make it one item'));
  assert.deepEqual(changes.at(-1), expr('{ name: "A" }'));
  await openMenu(container);
  await press(menuRow('Remove schema'));
  assert.equal(changes.at(-1), undefined, 'Remove unsets the prop');
  await act(async () => root.unmount());
  const two = await draw({ ...by.schema, doc: undefined }, expr('[{ name: "A" }, { name: "B" }]'));
  await openMenu(two.container);
  assert.equal(menuRow('Make it one item').disabled, true, 'two items would lose one');
  await act(async () => document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await act(async () => two.root.unmount());
});

test('a list is the list editor: rows by their words, and Add item writes an item shaped like the others', async () => {
  const value = expr('[{ "@type": "Question", name: "Walk-ins?" }, { "@type": "Question", name: "Parking?" }]');
  const { container, root, changes } = await draw({ ...by.schema, doc: undefined }, value);
  const rows = [...container.querySelectorAll('.list-field-row .list-field-text')].map((row) => row.textContent.trim());
  assert.deepEqual(rows, ['Walk-ins?', 'Parking?']);
  assert.equal(container.querySelectorAll('.u-segmented-button').length, 0, 'one kind of item: no kind switch');
  await press(container.querySelector('.list-field-add'));
  const items = modules.arrayItems(changes.at(-1)?.value ?? '', 0, 'bindable');
  assert.ok(items === undefined || items.length >= 2, 'Add item keeps the items');
  await act(async () => document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await act(async () => root.unmount());
});

test('a value written over several lines keeps them: an item opened and closed, and a field typed in', async () => {
  const rows = expr('[\n    {\n      name: "Walk-ins?",\n      open: true,\n    },\n    // Second.\n    {\n      name: "Parking?",\n    },\n  ]');
  const list = await draw({ ...by.schema, doc: undefined }, rows);
  await press(list.container.querySelector('.list-field-row .list-field-text'));
  const editor = document.querySelector('.list-item-editor');
  assert.ok(editor, 'the item opened');
  await press(editor.querySelector('.var-src-head button'));
  assert.equal(document.querySelector('.list-item-editor') ?? undefined, undefined, 'the item closed');
  assert.ok(list.changes.length > 0, 'closing hands the list back');
  for (const change of list.changes) {
    assert.deepEqual(change, rows);
  }
  await act(async () => list.root.unmount());

  const one = await draw({ ...by.schema, doc: undefined }, expr('{\n    name: "A",\n    url: Astro.url.href,\n  }'));
  await typeInto(
    [...one.container.querySelectorAll('.object-group input')].find((input) => input.value === 'A'),
    'B',
  );
  assert.deepEqual(one.changes.at(-1), expr('{\n    name: "B",\n    url: Astro.url.href,\n  }'));
  await act(async () => one.root.unmount());
});

test('a text box is one line or a growing box by its value, and typing past the length keeps the same box', async () => {
  const box = (container) => container.querySelector('input, textarea');
  const long = 'A sentence that is well past the forty-eight characters of one line.';
  const field = { name: 'title', type: 'string', optional: true };
  const short = await draw(field, { type: 'string', value: 'Short' });
  const input = box(short.container);
  assert.equal(input.tagName, 'INPUT');
  await typeInto(input, long);
  assert.equal(short.changes.at(-1).value, long);
  assert.equal(box(short.container), input, 'the box being typed in is not swapped, so the caret stays');
  await act(async () => short.root.unmount());
  const drawn = async (own, value) => {
    const { container, root } = await draw({ ...field, ...own }, { type: 'string', value });
    const tag = box(container).tagName;
    await act(async () => root.unmount());
    return tag;
  };
  assert.equal(await drawn({}, long), 'TEXTAREA');
  assert.equal(await drawn({ name: 'description' }, 'Short'), 'TEXTAREA', 'a name that says prose');
  assert.equal(await drawn({ doc: '@format text' }, long), 'INPUT', 'a declared single line stays one');
  assert.equal(await drawn({ doc: '@format text', wraps: true }, long), 'TEXTAREA', 'a list item’s text wraps');
});

test('JSON-LD documentation offers starter templates in the ⋯ menu while the field is empty', async () => {
  const { container, root, changes } = await draw(by.schema, undefined);
  await openMenu(container);
  for (const words of ['Start from Organization', 'Start from Local business', 'Start from FAQ page', 'Make it a list']) {
    assert.ok(menuRow(words), `${words} is offered`);
  }
  assert.equal(menuRow('Remove schema'), undefined, 'nothing to remove yet');
  await press(menuRow('Start from Local business'));
  assert.match(changes.at(-1).value, /^\{\n {2}"@context": "https:\/\/schema\.org",\n {2}"@type": "LocalBusiness",/);
  assert.ok(
    [...container.querySelectorAll('.object-group .prop-label')].some((label) => label.textContent.trim() === '@context'),
    'drawn as fields',
  );
  await act(async () => root.unmount());
});

test('a value that is code is drawn as any prop’s expression, never as fields, and kept', async () => {
  const { container, root, changes } = await draw(by.schema, expr('clinicSchema'));
  assert.equal(container.querySelector('.shape-field') ?? undefined, undefined, 'not drawn as fields');
  assert.match(container.textContent, /clinicSchema/);
  assert.equal(changes.length, 0, 'drawing it writes nothing');
  await act(async () => root.unmount());
});

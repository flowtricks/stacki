// Goal: a prop's declared type picks the editor a designer fills it with, and what that editor
// writes is code the component takes. The case that started it is Lumos-style SectionHours with
// `clinic: CollectionEntry<"clinics">`: the instance panel showed an empty text box. Now it is a
// searchable dropdown of the clinics, which writes `clinic={clinicsEastAustin}` and the frontmatter
// line `const clinicsEastAustin = await getEntry('clinics', 'east-austin'); // stacki:query`.
//
// Method: the real prop model (readPropModel) reads SectionHours and projects its schema
// (schemaFieldsOf), as both panels get it; each type kind is pinned from type to field to written
// source, a round trip per kind: an entry (written through withEntryQuery and the shared frontmatter
// printer, then parsed by TypeScript for syntax and read back by entriesInScope), a Date (written
// `new Date("…")` and read back), and a type no control fills (the code input, its type in the ? tip).
// The negative space beside each: an unresolvable type, a malformed answer from the host, an id
// that cannot be written as a string, an expression the picker does not own. Then the real
// PropField is drawn in jsdom over a stubbed host, the dropdown opened, an entry chosen, and the
// value it writes read back.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { readPropModel } = require('#dist/electron/parse/propModel/readPropModel.js');
const { schemaFieldsOf } = require('#dist/shared/properties/propModelSchema.js');
const { parseField } = require('#dist/shared/properties/propSchema.js');

const directory = repoPath('node_modules/.stacki-test/typed-prop-editors');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'typed-prop-editors.cjs');
buildSync({
  stdin: {
    contents: [
      "export { default as PropField } from './src/features/props/PropField';",
      "export * from './src/editor/entryQuery';",
      "export * from './src/features/props/entryChoices';",
      "export * from './src/features/props/typedValues';",
      "export { acceptsOfField } from './src/features/props/dataPickerAccepts';",
      "export { writeFrontmatter } from './shared/page/frontmatterSource';",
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

// A Lumos-style section: a required clinic entry, its hours' date, an optional photo, a package's type.
const SECTION_HOURS = `---
import type { CollectionEntry } from "astro:content";
import type { Doctor } from "@vet/types";
interface Props {
  /** The clinic whose hours are shown. */
  clinic: CollectionEntry<"clinics">;
  /** When the hours below start to apply. */
  validFrom?: Date;
  photo?: ImageMetadata;
  doctor?: Doctor;
  heading?: string;
}
const { clinic, validFrom, photo, doctor, heading = "Opening hours" } = Astro.props;
---
<section><h2>{heading}</h2><p>{clinic.data.title}</p></section>
`;

const CLINICS = {
  entries: [
    { id: 'east-austin', file: 'src/content/clinics/east-austin.md', title: 'East Austin Clinic', data: { title: 'East Austin Clinic', image: './east.jpg' } },
    { id: 'round-rock', file: 'src/content/clinics/round-rock.md', title: 'Round Rock', data: { title: 'Round Rock', hero: { src: '/images/rr.webp' } } },
    { id: 'east-austin', file: 'src/content/clinics/east-austin-copy.md', title: 'Copy', data: {} },
    { id: '', file: 'x.md', title: 'No id', data: {} },
    'not an entry',
  ],
};

const modules = require(output);
const fields = schemaFieldsOf(readPropModel(SECTION_HOURS));
const by = Object.fromEntries(fields.map((field) => [field.name, field]));

test('SectionHours: each prop’s type reaches the schema as the editor it needs', () => {
  assert.deepEqual(by.clinic.valueType, { kind: 'entry', collection: 'clinics' });
  assert.equal(by.clinic.typeText, 'CollectionEntry<"clinics">');
  assert.equal(by.clinic.optional, false, 'the clinic is required');
  assert.deepEqual(by.validFrom.valueType, { kind: 'date' });
  assert.deepEqual(by.photo.valueType, { kind: 'image' });
  // A package's type the reader cannot settle: no control of its own, but the type it expects.
  assert.equal(by.doctor.valueType, undefined);
  assert.equal(by.doctor.typeText, 'Doctor');
  assert.equal(by.doctor.type, 'other');
  // A plain word stays a plain word, carrying no type line.
  assert.equal(by.heading.type, 'string');
  assert.equal(by.heading.typeText, undefined);
  // The binding picker takes an entry as an object, a picture as an image.
  assert.equal(modules.acceptsOfField(by.clinic), 'object');
  assert.equal(modules.acceptsOfField(by.photo), 'image');
});

test('the schema boundary keeps a value type and refuses a malformed one', () => {
  assert.deepEqual(parseField(by.clinic, 'clinic').valueType, { kind: 'entry', collection: 'clinics' });
  assert.deepEqual(parseField(by.validFrom, 'validFrom').valueType, { kind: 'date' });
  assert.throws(() => parseField({ ...by.clinic, valueType: { kind: 'entry', collection: "a'); x('" } }, 'clinic'), /collection name/);
  assert.throws(() => parseField({ ...by.clinic, valueType: { kind: 'entry' } }, 'clinic'), /clinic\.valueType\.collection/);
  assert.throws(() => parseField({ ...by.clinic, valueType: { kind: 'reference' } }, 'clinic'), /expected one of entry, date, image/);
});

test('an entry is written as a marked getEntry line the page parses and reads back', () => {
  const model = { imports: [{ name: 'Base', path: '../layouts/Base.astro', quote: '"' }], extraFrontmatter: 'const title = "Hours";' };
  const added = modules.withEntryQuery(model, { collection: 'clinics', id: 'east-austin' });
  assert.equal(added.name, 'clinicsEastAustin');
  assert.ok(added.model.extraFrontmatter.endsWith("const clinicsEastAustin = await getEntry('clinics', 'east-austin'); // stacki:query"));
  assert.ok(added.model.imports.some((entry) => entry.name === 'getEntry' && entry.path === 'astro:content'));
  const printed = modules.writeFrontmatter(added.model);
  assert.match(printed, /import \{ getEntry \} from 'astro:content';/);
  // The printed frontmatter is TypeScript with no syntax error, top-level await and all.
  const file = ts.createSourceFile('fm.ts', `${printed}\nexport {};`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  assert.deepEqual(
    file.parseDiagnostics.map((diagnostic) => diagnostic.messageText),
    [],
  );
  // Read back: the name, and the expression the prop holds, name the entry.
  assert.deepEqual(modules.entriesInScope(added.model.extraFrontmatter).get('clinicsEastAustin'), { collection: 'clinics', id: 'east-austin' });
  assert.deepEqual(modules.entryOfExpression('clinicsEastAustin', added.model.extraFrontmatter), { collection: 'clinics', id: 'east-austin' });
  // The same entry again is the same line; the import is not added twice.
  const again = modules.withEntryQuery(added.model, { collection: 'clinics', id: 'east-austin' });
  assert.equal(again.model, added.model);
  const second = modules.withEntryQuery(added.model, { collection: 'clinics', id: 'round-rock' });
  assert.equal(second.model.imports.filter((entry) => entry.name === 'getEntry').length, 1);
  assert.equal(second.name, 'clinicsRoundRock');
});

test('entry names avoid the file’s own; a hand-written getEntry line is reused', () => {
  const taken = { imports: [], extraFrontmatter: 'const clinicsEastAustin = 1;' };
  assert.equal(modules.withEntryQuery(taken, { collection: 'clinics', id: 'east-austin' }).name, 'clinicsEastAustin2');
  const handWritten = { imports: [], extraFrontmatter: 'const main = await getEntry("clinics", "east-austin");' };
  const reused = modules.withEntryQuery(handWritten, { collection: 'clinics', id: 'east-austin' });
  assert.equal(reused.name, 'main');
  assert.equal(reused.model, handWritten);
});

test('the negative space of entries: ids that cannot be written, values that are not one entry', () => {
  for (const id of ['', "o'brien", 'a"b', 'back\\slash', 'line\nbreak']) {
    assert.equal(modules.validEntryId(id), false, JSON.stringify(id));
    assert.throws(() => modules.withEntryQuery({ imports: [], extraFrontmatter: '' }, { collection: 'clinics', id }), /entry id/);
  }
  assert.equal(modules.validEntryId('2024/spring-open-day'), true);
  assert.equal(modules.validEntryId('x'.repeat(2_000)), true, 'an id of any length');
  assert.throws(() => modules.withEntryQuery({ imports: [], extraFrontmatter: '' }, { collection: 'a b', id: 'x' }), /collection name/);
  for (const value of ['getEntry(post.data.clinic)', "getCollection('clinics')", "getEntry('clinics', id)", "getEntry('clinics', 'a', 'b')"]) {
    assert.equal(modules.entryReadOf(value), undefined, value);
  }
  assert.equal(modules.entryOfExpression('post.data.clinic', 'const post = 1;'), undefined);
  assert.equal(modules.entryOfExpression('unknownName', ''), undefined);
});

test('a host’s entries become choices: titled, pictured, unique, and a malformed answer is unavailable', () => {
  const choices = modules.entryChoicesOf(CLINICS);
  assert.equal(choices.kind, 'ready');
  assert.deepEqual(
    choices.entries.map((entry) => [entry.id, entry.title, entry.imageFiles[0]]),
    [
      ['east-austin', 'East Austin Clinic', 'src/content/clinics/east.jpg'],
      ['round-rock', 'Round Rock', 'public/images/rr.webp'],
    ],
  );
  for (const answer of [undefined, JSON.parse('null'), 'x', { entries: 'x' }, {}]) {
    assert.deepEqual(modules.entryChoicesOf(answer), { kind: 'unavailable' }, JSON.stringify(answer));
  }
  assert.deepEqual(modules.entryChoicesOf({ entries: [] }), { kind: 'ready', entries: [] });
  assert.equal(modules.entryImageOf({ title: 'x', body: 'y.md' }), undefined);
  assert.equal(modules.entryPromptKey('clinic'), 'props.entry.chooseA');
  assert.equal(modules.entryPromptKey('author'), 'props.entry.chooseAn');
  assert.equal(modules.entryPromptName('primaryClinic'), 'primary clinic');
});

test('a Date round-trips through new Date("…"); other expressions are not the picker’s', () => {
  for (const words of ['2025-01-15', '2025-01-15T09:30:00Z']) {
    const expression = modules.dateExpression(words);
    assert.equal(expression, `new Date(${JSON.stringify(words)})`);
    assert.equal(modules.dateOfExpression(expression), words);
  }
  assert.equal(modules.dateOfExpression("new Date('2025-02-01')"), '2025-02-01');
  for (const expression of ['new Date()', 'post.data.date', 'new Date("soon")', 'Date.now()', 'new Date(2025, 1, 1)']) {
    assert.equal(modules.dateOfExpression(expression), undefined, expression);
  }
  assert.throws(() => modules.dateExpression('  '), /empty date/);
});

// The DOM half: the real PropField over a stubbed host that answers the clinics.
const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'KeyboardEvent', 'MouseEvent', 'PointerEvent', 'CSS']) {
  global[name] = dom.window[name];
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
const asked = [];
dom.window.avb = {
  contentEntries: async (payload) => {
    asked.push(payload);
    return payload.name === 'clinics' ? CLINICS : { entries: undefined };
  },
  listAssets: async () => ({ entries: [] }),
  onAssetsChanged: () => () => {},
};
const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = React;

async function draw(field, value, extra = {}) {
  const changes = [];
  const container = document.getElementById('root');
  const root = createRoot(container);
  const props = { field, value, assetContext: { projectPath: '/site' }, onChange: (next) => changes.push(next), ...extra };
  await act(async () => root.render(React.createElement(modules.PropField, props)));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  return { container, root, changes };
}

test('the empty required clinic is a calm prompt; choosing an entry writes its getEntry name', async () => {
  const ensured = [];
  const bindContext = {
    frontmatter: '',
    ensureEntry: (entry) => {
      ensured.push(entry);
      return modules.withEntryQuery({ imports: [], extraFrontmatter: '' }, entry).name;
    },
  };
  const { container, root, changes } = await draw(by.clinic, undefined, { bindContext });
  const trigger = container.querySelector('.typed-entry-trigger');
  assert.ok(trigger, 'the entry dropdown, not a text box');
  assert.equal(container.querySelector('input[type="text"]') ?? undefined, undefined);
  assert.equal(trigger.textContent.trim(), 'Choose a clinic');
  assert.deepEqual(asked.at(-1), { projectPath: '/site', name: 'clinics' });
  await act(async () => trigger.click());
  const rows = [...document.querySelectorAll('.dd-option')].map((row) => row.textContent.trim());
  assert.ok(
    rows.some((row) => row.startsWith('East Austin Clinic')),
    rows.join(' | '),
  );
  assert.ok(rows.some((row) => row.startsWith('Round Rock')));
  assert.ok(rows.includes('Bind to data…'));
  const east = [...document.querySelectorAll('.dd-option')].find((row) => row.textContent.includes('East Austin Clinic'));
  await act(async () => east.click());
  assert.deepEqual(ensured, [{ collection: 'clinics', id: 'east-austin' }]);
  assert.deepEqual(changes, [{ type: 'expr', value: 'clinicsEastAustin' }]);
  await act(async () => root.unmount());
});

test('a chosen clinic shows its title; a bound expression it does not own stays code', async () => {
  const frontmatter = "const clinicsEastAustin = await getEntry('clinics', 'east-austin'); // stacki:query";
  const chosen = await draw(by.clinic, { type: 'expr', value: 'clinicsEastAustin' }, { bindContext: { frontmatter, ensureEntry: () => undefined } });
  assert.equal(chosen.container.querySelector('.typed-entry-trigger').textContent.trim(), 'East Austin Clinic');
  await act(async () => chosen.root.unmount());
  const bound = await draw(by.clinic, { type: 'expr', value: 'post.data.clinic' }, { bindContext: { frontmatter } });
  assert.equal(bound.container.querySelector('.typed-entry-trigger') ?? undefined, undefined, 'code, not the dropdown');
  await act(async () => bound.root.unmount());
});

test('a type no control fills is the code input; what it expects is the ? tip, never a line under the field', async () => {
  const { container, root } = await draw(by.doctor, undefined);
  assert.equal(container.querySelector('.typed-value-note') ?? undefined, undefined, 'no line under the field');
  const tip = container.querySelector('.prop-tip-icon');
  assert.ok(tip, 'the ? tip');
  assert.match(tip.getAttribute('aria-label'), /Expects: Doctor/);
  assert.equal(container.querySelector('.props-code-row') ?? undefined, undefined, 'editable, not the read-only row');
  await act(async () => root.unmount());
});

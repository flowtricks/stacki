// Goal: the project scan types every prop a component hands straight to
// another by where it ends up (electron/properties/scanForwarding.ts), and the
// typed fields cross the scan contract (shared/properties/projectScan.ts).
//
// Method: every component of the fixture project test/fixtures/forwardedProps
// is read the way the scan reads it (safeSchema, which resolves each import
// to its file), forwardedSchemas resolves them together, and the result is
// sent through parseScanResult as the renderer receives it. Each case reads the
// fields a designer would see in the Settings panel of that component.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { repoPath } = require('../../helpers/sources.js');
const { safeSchema } = require('#dist/electron/properties/propDefaults.js');
const { forwardedSchemas } = require('#dist/electron/properties/scanForwarding.js');
const { parseScanResult } = require('#dist/shared/properties/projectScan.js');

const PROJECT = repoPath('test/fixtures/forwardedProps');
const FOLDER = path.join(PROJECT, 'src/components');

function scan() {
  const links = new Map();
  const entries = fs
    .readdirSync(FOLDER)
    .sort()
    .map((file) => {
      const filePath = path.join(FOLDER, file);
      const { forwards, ...read } = safeSchema(filePath, PROJECT);
      links.set(filePath, forwards);
      return { path: filePath, name: path.basename(file, '.astro'), folder: '', ...read };
    });
  const typed = forwardedSchemas(PROJECT, entries, links);
  const components = entries.map((entry) => ({ ...entry, schema: typed.get(entry.path) ?? entry.schema }));
  // Through the contract, as the renderer receives the scan.
  const result = parseScanResult(JSON.parse(JSON.stringify({ pages: [], pageFolders: [], layouts: [], components })));
  return { result, typed, entries };
}
const { result, typed, entries } = scan();
const fieldsOf = (name) => result.components.find((component) => component.name === name).schema;
const fieldOf = (name, prop) => fieldsOf(name).find((field) => field.name === prop);

test("FaqSection's theme, paddings, gap and align are Section's choices, with Section's default unless it has its own", () => {
  assert.deepEqual(fieldOf('FaqSection', 'theme').options, ['light', 'dark', 'brand']);
  assert.equal(fieldOf('FaqSection', 'theme').default, 'light');
  assert.equal(fieldOf('FaqSection', 'theme').doc, 'The colour scheme of the section.');
  assert.deepEqual(fieldOf('FaqSection', 'paddingTop').options, ['none', 'small', 'medium', 'large']);
  assert.equal(fieldOf('FaqSection', 'paddingTop').default, 'large');
  assert.equal(fieldOf('FaqSection', 'paddingBottom').default, 'small', 'its own destructure default wins');
  assert.equal(fieldOf('FaqSection', 'gap').default, 'large', 'its own destructure default wins');
  assert.deepEqual(fieldOf('FaqSection', 'align').options, ['start', 'center']);
  for (const prop of ['theme', 'paddingTop', 'paddingBottom', 'gap', 'align']) {
    assert.equal(fieldOf('FaqSection', prop).type, 'enum', prop);
    assert.equal(fieldOf('FaqSection', prop).forwardedFrom, 'Section', prop);
  }
  assert.equal(fieldOf('FaqSection', 'heading').type, 'string', 'a prop it passes nowhere keeps its own type');
  assert.equal(fieldOf('FaqSection', 'heading').forwardedFrom, undefined);
});

test('Props made of Section take its props: whole, picked, or less one', () => {
  assert.deepEqual(
    fieldsOf('SpreadSection').map((field) => field.name),
    ['heading', 'theme', 'paddingTop', 'paddingBottom', 'gap', 'align', 'fullHeight'],
  );
  assert.equal(fieldOf('SpreadSection', 'fullHeight').type, 'boolean');
  assert.deepEqual(
    fieldsOf('RestSection').map((field) => field.name),
    ['heading', 'theme', 'paddingTop'],
  );
  assert.deepEqual(
    fieldsOf('ImportedSection').map((field) => field.name),
    ['title', 'theme', 'paddingTop', 'paddingBottom', 'gap', 'align'],
  );
});

test('two hops resolve; a cycle and a disagreement stay as they were', () => {
  assert.equal(fieldOf('PageBand', 'theme').type, 'enum');
  assert.equal(fieldOf('PageBand', 'theme').forwardedFrom, 'Section');
  assert.equal(fieldOf('LoopA', 'tone').type, 'other');
  assert.equal(fieldOf('LoopB', 'tone').type, 'other');
  assert.deepEqual(fieldOf('SplitBand', 'size').options, ['small', 'large']);
  assert.equal(fieldOf('SplitBand', 'mood').type, 'other');
  assert.equal(fieldOf('SplitBand', 'mood').forwardedFrom, undefined);
});

test('a component forwarding did not touch is sent exactly as it was read', () => {
  for (const name of ['Section', 'OwnTypes', 'LoopA', 'LoopB']) {
    const entry = entries.find((candidate) => candidate.name === name);
    assert.equal(typed.has(entry.path), false, name);
  }
  assert.deepEqual(fieldOf('OwnTypes', 'theme').options, ['sunrise', 'night']);
  assert.equal(fieldOf('OwnTypes', 'paddingTop').type, 'string');
  assert.equal(fieldOf('OwnTypes', 'align').type, 'string');
});

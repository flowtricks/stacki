// Goal: a CSV source end to end in the content service, as Desktop's handlers and Studio's server call it: the Add
// source dialog's reads (start, preview, plan), adding exactly what the plan showed (one undo step), the table's
// gestures on rows and columns (minimal diffs, page address rules, one undo step each), undo and redo, a file changed
// outside Stacki, removing the source (the data file kept), and the refusals in between.
// Method: throwaway projects whose node_modules link Studio's real astro and rolldown (an Astro 7 install), read by
// Stacki's real content config reader with the build check on, so every listing is what the build makes. Files are
// compared byte for byte before and after each step. Without Studio's dependencies the checks skip and say why.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readContentConfig, runCollectionParser, stopAllServices } = require('#dist/electron/content/contentConfig.js');
const { parseContentConfig } = require('#dist/electron/app/mainValidation.js');
const { astroRemoteService } = require('#dist/electron/content/astroRemoteService.js');
const { CSV_LOADER_SOURCE } = require('#dist/shared/properties/dataSources/csv/csvLoaderSource.js');
const { parseSourcePlan, parseSourceStart, parseTablePreview, parseSourceStep } = require('#dist/shared/properties/cmsSources/csvSourceContract.js');
const { DescribedError } = require('#dist/shared/properties/describedError.js');
const { repoPath } = require('../../../helpers/sources.js');
const { removeFolder } = require('../../../helpers/removeFolder.ts');

const STUDIO_MODULES = repoPath('studio/node_modules');
const REAL = ['astro', 'rolldown'].every((name) => fs.existsSync(path.join(STUDIO_MODULES, name, 'package.json')));
const realOnly = REAL ? {} : { skip: 'studio/node_modules has no astro and rolldown (run npm --prefix studio ci)' };
const TEAM_CSV = fs.readFileSync(repoPath('test/fixtures/cmsSources/team.csv'), 'utf8');

const CONFIG = `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const posts = defineCollection({
\tloader: glob({ base: './src/content/posts', pattern: '**/*.md' }),
\tschema: z.object({ title: z.string() }),
});

export const collections = { posts };
`;

const projects = [];
test.after(() => {
  stopAllServices();
  for (const directory of projects) {
    removeFolder(directory);
  }
});

function project(files) {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-csv-source-')));
  projects.push(directory);
  const all = {
    'package.json': JSON.stringify({ name: 'fixture', private: true, type: 'module' }),
    'astro.config.mjs': 'export default {};\n',
    'src/content.config.ts': CONFIG,
    'src/content/posts/hello.md': '---\ntitle: Hello\n---\nHi\n',
    'src/data/team.csv': TEAM_CSV,
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), text);
  }
  fs.mkdirSync(path.join(directory, 'node_modules'), { recursive: true });
  for (const name of ['astro', 'rolldown']) {
    fs.symlinkSync(path.join(STUDIO_MODULES, name), path.join(directory, 'node_modules', name), 'dir');
  }
  return directory;
}

function serviceOf(projectPath) {
  return astroRemoteService(projectPath, {
    readConfig: async () => parseContentConfig(await readContentConfig(projectPath, { force: true })),
    trash: async () => assert.fail('nothing is trashed'),
    runParser: (collection, text) => runCollectionParser(projectPath, { collection, text }),
  });
}

const read = (projectPath, file) => {
  const absolute = path.join(projectPath, file);
  return fs.existsSync(absolute) ? fs.readFileSync(absolute, 'utf8') : undefined;
};

const TEAM_SPEC = {
  collection: 'team',
  file: 'src/data/team.csv',
  origin: { kind: 'existing' },
  delimiter: 'comma',
  header: 'first-row',
  idColumn: 'slug',
  fields: [
    { column: 'slug', type: 'text' },
    { column: 'name', type: 'text' },
    { column: 'role', type: 'text' },
    { column: 'bio', type: 'long-text' },
    { column: 'photo', type: 'image' },
    { column: 'featured', type: 'boolean' },
    { column: 'order', type: 'number' },
  ],
};

// A refusal's English sentence, as the panel's toast would carry it.
async function refusal(promise) {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof DescribedError || error instanceof Error);
    return error.message;
  }
  return assert.fail('expected a refusal');
}

async function added(projectPath, service) {
  const plan = parseSourcePlan(await service.sourcePlan({ kind: 'add-csv', spec: TEAM_SPEC }));
  assert.equal(plan.kind, 'plan');
  return { plan, step: parseSourceStep(await service.sourceAdd(TEAM_SPEC, plan.revision)) };
}

test('the dialog’s reads: start, preview with guesses and page address gaps, and a plan', realOnly, async () => {
  const projectPath = project({ 'public/prices.tsv': 'sku\tprice\nA\t1\n', 'src/data/broken.csv': 'slug,name\n"a,b\n' });
  const service = serviceOf(projectPath);
  const start = parseSourceStart(await service.sourceStart());
  assert.deepEqual(start.support, { kind: 'supported' });
  assert.equal(start.rowOrder, false, 'Astro 7 sorts getCollection() by id');
  assert.deepEqual(start.config, { kind: 'ready', path: 'src/content.config.ts' });
  assert.deepEqual(
    start.files.map((file) => file.path),
    ['public/prices.tsv', 'src/data/broken.csv', 'src/data/team.csv'],
  );
  const preview = parseTablePreview(await service.tablePreview({ file: 'src/data/team.csv', delimiter: 'detect', header: 'first-row' }));
  assert.equal(preview.kind, 'table');
  assert.equal(preview.rowCount, 3);
  assert.equal(preview.idSuggestion, 'slug');
  assert.deepEqual(
    preview.columns.map((column) => [column.name, column.guess, column.optional]),
    [
      ['slug', 'text', false],
      ['name', 'text', false],
      ['role', 'text', false],
      ['bio', 'text', false],
      ['photo', 'image', true],
      ['featured', 'boolean', false],
      ['order', 'number', true],
    ],
  );
  assert.deepEqual(preview.columns[4].address, { emptyLines: [3, 5], emptyCount: 2, duplicateLines: [], duplicateCount: 0 });
  assert.equal(preview.rows[1][3], 'Line one\nline two', 'a multi-line cell is one cell');
  const broken = parseTablePreview(await service.tablePreview({ file: 'src/data/broken.csv', delimiter: 'detect', header: 'first-row' }));
  assert.deepEqual(broken, { kind: 'problem', code: 'quote-unclosed', line: 2, field: 1 });
  assert.deepEqual(parseTablePreview(await service.tablePreview({ file: 'src/data/gone.csv', delimiter: 'detect', header: 'first-row' })), { kind: 'missing' });
  const plan = parseSourcePlan(await service.sourcePlan({ kind: 'add-csv', spec: TEAM_SPEC }));
  assert.equal(plan.kind, 'plan');
  assert.deepEqual(
    plan.files.map((file) => [file.path, file.action]),
    [
      ['src/content.config.ts', 'change'],
      ['src/loaders/table-file.ts', 'create'],
    ],
  );
  assert.equal(plan.files[1].text, CSV_LOADER_SOURCE);
  assert.ok(plan.files[0].changed.length > 0);
  assert.equal(read(projectPath, 'src/loaders/table-file.ts'), undefined, 'planning writes nothing');
  assert.equal(read(projectPath, 'src/content.config.ts'), CONFIG);
});

test('adding writes what the plan showed, lists editable rows, and undoes and redoes as one step', realOnly, async () => {
  const projectPath = serviceProject();
  const service = serviceOf(projectPath);
  assert.match(await refusal(service.sourceAdd(TEAM_SPEC, 'a'.repeat(64))), /changed while this was open/);
  const { plan, step } = await added(projectPath, service);
  assert.equal(read(projectPath, 'src/content.config.ts'), plan.files[0].text);
  assert.equal(read(projectPath, 'src/loaders/table-file.ts'), CSV_LOADER_SOURCE);
  assert.equal(read(projectPath, 'src/data/team.csv'), TEAM_CSV, 'the data file is not touched');
  const collections = await service.collections();
  assert.deepEqual(
    collections.map((collection) => [collection.name, collection.sourceKind, collection.count]),
    [
      ['posts', 'content-collection', 1],
      ['team', 'csv-file', 3],
    ],
  );
  const list = await service.documents('team');
  assert.deepEqual(list.source?.access, { kind: 'edit' });
  assert.equal(list.orderable, false);
  const anna = await service.document(list.documents[1].id);
  const value = (name) => anna.fields.find((field) => field.name === name)?.value;
  assert.equal(value('featured'), true, 'a true/false column reads as a boolean');
  assert.equal(value('order'), 1, 'a number column reads as a number');
  assert.equal(value('photo'), undefined, 'an empty cell is no value');
  assert.equal(anna.fields.find((field) => field.name === 'order')?.type.kind, 'number');
  assert.equal(anna.fields.find((field) => field.name === 'featured')?.type.kind, 'boolean');
  // Re-adding the same file is detected.
  const again = parseSourcePlan(await service.sourcePlan({ kind: 'add-csv', spec: { ...TEAM_SPEC, collection: 'teamAgain' } }));
  assert.deepEqual(again, { kind: 'refused', reason: 'already-added', subject: 'team' });
  await service.sourceRevert(step.undo, 'undo');
  assert.equal(read(projectPath, 'src/content.config.ts'), CONFIG, 'undo puts the config back byte for byte');
  assert.equal(read(projectPath, 'src/loaders/table-file.ts'), undefined, 'undo removes the loader it created');
  await service.sourceRevert(step.undo, 'redo');
  assert.equal(read(projectPath, 'src/content.config.ts'), plan.files[0].text);
  assert.equal(read(projectPath, 'src/loaders/table-file.ts'), CSV_LOADER_SOURCE);
});

function serviceProject() {
  return project({});
}

test('table gestures write minimal diffs, keep page addresses safe, and undo as one step each', realOnly, async () => {
  const projectPath = serviceProject();
  const service = serviceOf(projectPath);
  await added(projectPath, service);
  const list = await service.documents('team');
  const [zed, anna, ben] = list.documents.map((document) => document.id);
  const before = read(projectPath, 'src/data/team.csv');
  // One paste of two cells: one write, one undo step, only those lines change.
  const pasted = parseSourceStep(
    await service.tableEdit('team', {
      kind: 'cells',
      cells: [
        { row: zed, field: 'role', value: 'Operations' },
        { row: ben, field: 'featured', value: true },
      ],
    }),
  );
  const after = read(projectPath, 'src/data/team.csv');
  assert.equal(after, before.replace('zed,Zed,Ops,', 'zed,Zed,Operations,').replace('"Says ""hi""",,0,', '"Says ""hi""",,1,'), 'true keeps the 1/0 style');
  await service.sourceRevert(pasted.undo, 'undo');
  assert.equal(read(projectPath, 'src/data/team.csv'), before);
  await service.sourceRevert(pasted.undo, 'redo');
  assert.equal(read(projectPath, 'src/data/team.csv'), after);
  // Page addresses: a typed one must be one; none empty; none repeated.
  assert.match(await refusal(service.tableEdit('team', { kind: 'cells', cells: [{ row: anna, field: 'slug', value: 'Anna Smith' }] })), /Try “anna-smith”/);
  assert.match(await refusal(service.tableEdit('team', { kind: 'cells', cells: [{ row: anna, field: 'slug', value: '' }] })), /no page address/);
  assert.match(await refusal(service.tableEdit('team', { kind: 'cells', cells: [{ row: anna, field: 'slug', value: 'zed' }] })), /same page address/);
  assert.equal(read(projectPath, 'src/data/team.csv'), after, 'refusals write nothing');
  // A formula-looking value is written exactly as typed.
  await service.tableEdit('team', { kind: 'cells', cells: [{ row: zed, field: 'bio', value: '=SUM(A1)' }] });
  assert.match(read(projectPath, 'src/data/team.csv'), /zed,Zed,Operations,=SUM\(A1\),/);
  // A row added, then removed.
  const addedRow = parseSourceStep(await service.tableEdit('team', { kind: 'add-row', values: [{ field: 'name', value: 'Cleo' }] }));
  assert.equal(addedRow.row, 'untitled');
  assert.match(read(projectPath, 'src/data/team.csv'), /\nuntitled,Cleo,,,,,\n$/);
  const rows = await service.documents('team');
  assert.equal(rows.documents.length, 4);
  const removed = parseSourceStep(await service.tableEdit('team', { kind: 'remove-rows', rows: [rows.documents[3].id, rows.documents[0].id] }));
  assert.doesNotMatch(read(projectPath, 'src/data/team.csv'), /untitled|zed,/);
  await service.sourceRevert(removed.undo, 'undo');
  assert.match(read(projectPath, 'src/data/team.csv'), /^slug,name,role,bio,photo,featured,order\nzed,/);
  // Reordering is refused where row order is not page order? The service still moves (the panel hides it on 6/7).
  const moved = parseSourceStep(await service.tableEdit('team', { kind: 'move-row', row: rows.documents[0].id, before: undefined }));
  assert.match(read(projectPath, 'src/data/team.csv'), /\nzed,[^\n]*\n$/);
  await service.sourceRevert(moved.undo, 'undo');
});

test('a file changed outside Stacki is never overwritten by an undo', realOnly, async () => {
  const projectPath = serviceProject();
  const service = serviceOf(projectPath);
  await added(projectPath, service);
  const list = await service.documents('team');
  const step = parseSourceStep(await service.tableEdit('team', { kind: 'cells', cells: [{ row: list.documents[0].id, field: 'name', value: 'Zedd' }] }));
  // Excel saves the file meanwhile.
  const outside = `${read(projectPath, 'src/data/team.csv')}cleo,Cleo,,,,,\n`;
  fs.writeFileSync(path.join(projectPath, 'src/data/team.csv'), outside);
  assert.match(await refusal(service.sourceRevert(step.undo, 'undo')), /changed outside Stacki/);
  assert.equal(read(projectPath, 'src/data/team.csv'), outside);
  // A new gesture reads the file afresh: Excel's row stays, the edit lands on its own line.
  const listed = await service.documents('team');
  assert.equal(listed.documents.length, 4);
  await service.tableEdit('team', { kind: 'cells', cells: [{ row: listed.documents[3].id, field: 'role', value: 'Intern' }] });
  assert.match(read(projectPath, 'src/data/team.csv'), /\ncleo,Cleo,Intern,,,,\n$/);
  assert.match(await refusal(service.sourceRevert('0123456789abcdef', 'undo')), /no longer be undone/);
});

test('column gestures change the CSV and the schema together', realOnly, async () => {
  const projectPath = serviceProject();
  const service = serviceOf(projectPath);
  await added(projectPath, service);
  const config = read(projectPath, 'src/content.config.ts');
  const csv = read(projectPath, 'src/data/team.csv');
  const addColumn = parseSourceStep(await service.tableEdit('team', { kind: 'add-column', name: 'Website', type: 'link', beside: undefined }));
  assert.match(read(projectPath, 'src/data/team.csv'), /^slug,name,role,bio,photo,featured,order,Website\n/);
  assert.match(read(projectPath, 'src/content.config.ts'), /website: z\.string\(\)\.url\(\)\.optional\(\),/);
  const rename = parseSourceStep(await service.tableEdit('team', { kind: 'rename-column', field: 'website', name: 'Home page' }));
  assert.match(read(projectPath, 'src/content.config.ts'), /homePage: z\.string\(\)\.url\(\)\.optional\(\),/);
  assert.match(read(projectPath, 'src/data/team.csv'), /,Home page\n/);
  // A name that would take another column's key is refused; so is removing the page address column.
  assert.match(
    await refusal(service.tableEdit('team', { kind: 'add-column', name: 'Name', type: 'text', beside: { field: 'slug', side: 'left' } })),
    /already goes by that name|already has that name/,
  );
  assert.match(await refusal(service.tableEdit('team', { kind: 'remove-column', field: 'slug' })), /can’t be deleted/);
  const moved = parseSourceStep(await service.tableEdit('team', { kind: 'move-column', field: 'homePage', direction: 'left' }));
  assert.match(read(projectPath, 'src/data/team.csv'), /^slug,name,role,bio,photo,featured,Home page,order\n/);
  const renamedId = parseSourceStep(await service.tableEdit('team', { kind: 'rename-column', field: 'slug', name: 'address' }));
  assert.match(read(projectPath, 'src/content.config.ts'), /idColumn: 'address'/);
  assert.match(read(projectPath, 'src/content.config.ts'), /address: z\.string\(\),/);
  const removed = parseSourceStep(await service.tableEdit('team', { kind: 'remove-column', field: 'homePage' }));
  assert.doesNotMatch(read(projectPath, 'src/content.config.ts'), /homePage/);
  // Each step undoes on its own, newest first, back to the files as they were.
  for (const step of [removed, renamedId, moved, rename, addColumn]) {
    await service.sourceRevert(step.undo, 'undo');
  }
  assert.equal(read(projectPath, 'src/content.config.ts'), config);
  assert.equal(read(projectPath, 'src/data/team.csv'), csv);
  // The source still lists its rows after all that.
  assert.equal((await service.documents('team')).documents.length, 3);
});

test('removing a source takes out the collection and the unused loader, never the data file', realOnly, async () => {
  const projectPath = serviceProject();
  const service = serviceOf(projectPath);
  await added(projectPath, service);
  const plan = parseSourcePlan(await service.sourcePlan({ kind: 'remove', collection: 'team' }));
  assert.equal(plan.kind, 'plan');
  assert.deepEqual(
    plan.files.map((file) => [file.path, file.action]),
    [
      ['src/content.config.ts', 'change'],
      ['src/loaders/table-file.ts', 'remove'],
    ],
  );
  const step = parseSourceStep(await service.sourceRemove('team', plan.revision));
  assert.equal(read(projectPath, 'src/content.config.ts'), CONFIG);
  assert.equal(read(projectPath, 'src/loaders/table-file.ts'), undefined);
  assert.equal(read(projectPath, 'src/data/team.csv'), TEAM_CSV);
  await service.sourceRevert(step.undo, 'undo');
  assert.equal(read(projectPath, 'src/loaders/table-file.ts'), CSV_LOADER_SOURCE);
  // An edited loader is the person's: removing the source keeps it.
  fs.appendFileSync(path.join(projectPath, 'src/loaders/table-file.ts'), '// mine\n');
  const kept = parseSourcePlan(await service.sourcePlan({ kind: 'remove', collection: 'team' }));
  assert.deepEqual(
    kept.files.map((file) => [file.path, file.action]),
    [['src/content.config.ts', 'change']],
  );
  assert.deepEqual(parseSourcePlan(await service.sourcePlan({ kind: 'remove', collection: 'posts' })), {
    kind: 'refused',
    reason: 'not-a-source',
    subject: 'posts',
  });
});

test('a new empty table, and the refusals before anything is written', realOnly, async () => {
  const projectPath = project({ 'src/loaders/table-file.ts': '// my own loader\nexport {};\n' });
  const service = serviceOf(projectPath);
  const spec = {
    ...TEAM_SPEC,
    collection: 'places',
    file: 'src/data/places.csv',
    origin: { kind: 'new' },
    idColumn: 'slug',
    fields: [
      { column: 'slug', type: 'text' },
      { column: 'City name', type: 'text' },
    ],
  };
  assert.deepEqual(parseSourcePlan(await service.sourcePlan({ kind: 'add-csv', spec })), {
    kind: 'refused',
    reason: 'loader-foreign',
    subject: 'src/loaders/table-file.ts',
  });
  fs.rmSync(path.join(projectPath, 'src/loaders/table-file.ts'));
  const plan = parseSourcePlan(await service.sourcePlan({ kind: 'add-csv', spec }));
  assert.deepEqual(
    plan.files.map((file) => [file.path, file.action]),
    [
      ['src/content.config.ts', 'change'],
      ['src/loaders/table-file.ts', 'create'],
      ['src/data/places.csv', 'create'],
    ],
  );
  assert.equal(plan.files[2].text, 'slug,City name\n');
  assert.match(plan.files[0].text, /cityName: z\.string\(\)\.optional\(\),/);
  await service.sourceAdd(spec, plan.revision);
  const row = parseSourceStep(
    await service.tableEdit('places', {
      kind: 'add-row',
      values: [
        { field: 'slug', value: 'paris' },
        { field: 'cityName', value: 'Paris, France' },
      ],
    }),
  );
  assert.equal(row.row, 'paris');
  assert.equal(read(projectPath, 'src/data/places.csv'), 'slug,City name\nparis,"Paris, France"\n');
  assert.deepEqual(parseSourcePlan(await service.sourcePlan({ kind: 'add-csv', spec: { ...spec, collection: 'other' } })), {
    kind: 'refused',
    reason: 'already-added',
    subject: 'places',
  });
  assert.deepEqual(parseSourcePlan(await service.sourcePlan({ kind: 'add-csv', spec: { ...spec, file: 'src/data/team.csv', collection: 'posts' } })), {
    kind: 'refused',
    reason: 'name-taken',
    subject: 'posts',
  });
  assert.deepEqual(
    parseSourcePlan(await service.sourcePlan({ kind: 'add-csv', spec: { ...TEAM_SPEC, collection: 'teamTwo', fields: TEAM_SPEC.fields.slice(0, 3) } })),
    { kind: 'refused', reason: 'columns-changed', subject: 'src/data/team.csv' },
  );
});

test('a config written as code is shown as such and never patched', realOnly, async () => {
  const projectPath = project({
    'src/content.config.ts': "import { posts } from './posts';\nexport const collections = build(posts);\n",
    'src/posts.ts': 'export const posts = {};\n',
  });
  const service = serviceOf(projectPath);
  const start = parseSourceStart(await service.sourceStart());
  assert.deepEqual(start.config, { kind: 'code', path: 'src/content.config.ts' });
  assert.deepEqual(parseSourcePlan(await service.sourcePlan({ kind: 'add-csv', spec: TEAM_SPEC })), {
    kind: 'refused',
    reason: 'config-code',
    subject: 'src/content.config.ts',
  });
});

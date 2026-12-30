// Goal: Stacki's content scan recognises every loader shape a site can use and shows the rows the build actually
// makes (docs/cms-sources-astro-facts.md, gaps G1, G2, G4, G5, G6, G7, G9): a glob, a plain file(), Stacki's CSV
// wrapper (its parser's descriptor survives the wrapper's spread), a parser that throws (errored, not editable), a
// Stacki web loader (read-only, listed), somebody's own loader (read-only, listed), a copied descriptor without the
// marked loader file, and a loader whose `source` getter throws. Writes to read-only sources are refused.
// Method: throwaway projects whose node_modules link Studio's real astro and rolldown (an Astro 7 install). The real
// config reader reads each project; the remote service lists it with the build check on. The parity case then runs a
// real `astro build` of the same project, whose page prints getCollection() ids, and compares them with Stacki's
// listing: the same ids for every collection (Astro 7 sorts by id, so as sets). Without Studio's dependencies the
// checks skip and say why. No network: the web loader's load() only sets fixed rows.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { readContentConfig, runCollectionParser, stopAllServices } = require('#dist/electron/content/contentConfig.js');
const { parseContentConfig } = require('#dist/electron/app/mainValidation.js');
const { astroRemoteService } = require('#dist/electron/content/astroRemoteService.js');
const { listEntries } = require('#dist/electron/content/contentEntries.js');
const { collectionSourceOf, recognizeCollection, withBuildChecks } = require('#dist/electron/content/sources/collectionSources.js');
const { repoPath } = require('../../../helpers/sources.js');
const { removeFolder } = require('../../../helpers/removeFolder.ts');

const STUDIO_MODULES = repoPath('studio/node_modules');
const REAL = ['astro', 'rolldown'].every((name) => fs.existsSync(path.join(STUDIO_MODULES, name, 'package.json')));
const realOnly = REAL ? {} : { skip: 'studio/node_modules has no astro and rolldown (run npm --prefix studio ci)' };
const TEAM_CSV = fs.readFileSync(repoPath('test/fixtures/cmsSources/team.csv'), 'utf8');

const TABLE_FILE = `// stacki:source csv-file v1. Written by Stacki; safe to edit.
import { file } from 'astro/loaders';

function cells(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') { quoted = false; } else { cell += c; }
    } else if (c === '"') { quoted = true; }
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\\n' || c === '\\r') { if (c === '\\r' && text[i + 1] === '\\n') { i++; } row.push(cell); rows.push(row); row = []; cell = ''; }
    else { cell += c; }
  }
  if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

export function tableParser(options: { delimiter: 'comma'; idColumn: string; rowsMax?: number }) {
  const parse = (text: string) => {
    const [header = [], ...rows] = cells(text);
    if (options.rowsMax !== undefined && rows.length > options.rowsMax) { throw new Error('More than ' + options.rowsMax + ' rows.'); }
    return rows.map((row) => {
      const out: Record<string, string> = {};
      header.forEach((name, index) => { const value = row[index] ?? ''; if (value !== '') { out[name] = value; } });
      if (out[options.idColumn] !== undefined) { out.id = out[options.idColumn]; }
      return out;
    });
  };
  parse.source = { stacki: 1, kind: 'csv-file', delimiter: options.delimiter, idColumn: options.idColumn };
  return parse;
}

export function tableFile(fileName: string, options: { delimiter: 'comma'; idColumn: string; rowsMax?: number }) {
  const parse = tableParser(options);
  let failure: unknown;
  const inner = file(fileName, { parser: (text: string) => { failure = undefined; try { return parse(text); } catch (error) { failure = error; throw error; } } });
  // The wrapper's own parser hides tableParser's descriptor, so the wrapper carries it; file()'s tag survives the spread.
  return { ...inner, source: parse.source, load: async (context: any) => { await inner.load(context); if (failure !== undefined) { throw failure; } } };
}
`;

const REST_JSON = `// stacki:source rest-api v1. Written by Stacki; safe to edit.
export function restLoader(options: { url: string; itemsPath: string; idField: string; offline: { id: string; title: string }[] }) {
  return {
    name: 'stacki-rest',
    source: { stacki: 1, kind: 'rest-api', url: options.url, itemsPath: options.itemsPath, idField: options.idField, headers: [] },
    load: async ({ store }: any) => {
      store.clear();
      for (const item of options.offline) { store.set({ id: item.id, data: item }); }
    },
  };
}
`;

const CONFIG = `import { defineCollection } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { tableFile, tableParser } from './loaders/table-file';
import { restLoader } from './loaders/rest-json';

const posts = defineCollection({ loader: glob({ base: './src/content/posts', pattern: '**/*.md' }) });
const people = defineCollection({ loader: file('src/data/people.json') });
const team = defineCollection({ loader: tableFile('src/data/team.csv', { delimiter: 'comma', idColumn: 'slug' }) });
const teamCapped = defineCollection({ loader: file('src/data/team.csv', { parser: tableParser({ delimiter: 'comma', idColumn: 'slug', rowsMax: 2 }) }) });
const teamLoud = defineCollection({
  loader: file('src/data/team.csv', { parser: (text: string) => tableParser({ delimiter: 'comma', idColumn: 'slug' })(text).map((row) => ({ ...row, id: String(row.id).toUpperCase() })) }),
});
const products = defineCollection({
  loader: restLoader({ url: 'https://api.example.com/products', itemsPath: 'items', idField: 'id', offline: [{ id: 'mug', title: 'Mug' }, { id: 'cap', title: 'Cap' }] }),
});
const news = defineCollection({
  loader: { name: 'stacki-feed', source: { stacki: 1, kind: 'rss-feed', url: 'https://example.com/feed.xml' }, load: async ({ store }: any) => { store.clear(); store.set({ id: 'n1', data: { title: 'N' } }); } },
});
const events = defineCollection({ loader: { name: 'my-events', load: async ({ store }: any) => { store.clear(); store.set({ id: 'e1', data: { title: 'E' } }); } } });
const tricky = defineCollection({
  loader: { name: 'stacki-rest', get source() { throw new Error('a getter the reader must not run'); }, load: async ({ store }: any) => { store.clear(); } },
});

export const collections = { posts, people, team, teamCapped, teamLoud, products, news, events, tricky };
`;

const PEOPLE = JSON.stringify([
  { id: 'anna', name: 'Anna' },
  { slug: 'ben', name: 'Ben' },
  { id: 7, name: 'Seven' },
  { name: 'No id' },
  { id: 'anna', name: 'Anna again' },
]);

const PAGE = `---
import { getCollection } from 'astro:content';
const names = ['posts', 'people', 'team', 'teamCapped', 'teamLoud', 'products', 'news', 'events', 'tricky'];
const out: Record<string, string[]> = {};
for (const name of names) { out[name] = (await getCollection(name as any)).map((entry: any) => entry.id); }
---
<pre id="ids" set:html={JSON.stringify(out)} />
`;

const projects = [];
test.after(() => {
  stopAllServices();
  for (const directory of projects) {
    removeFolder(directory);
  }
});

function astro7Project(files) {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-cms-sources-')));
  projects.push(directory);
  const all = { 'package.json': JSON.stringify({ name: 'fixture', private: true, type: 'module' }), ...files };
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

function sourcesProject() {
  return astro7Project({
    'astro.config.mjs': 'export default {};\n',
    'src/content.config.ts': CONFIG,
    'src/loaders/table-file.ts': TABLE_FILE,
    'src/loaders/rest-json.ts': REST_JSON,
    'src/content/posts/hello.md': '---\ntitle: Hello\n---\nHi\n',
    'src/data/people.json': PEOPLE,
    'src/data/team.csv': TEAM_CSV,
    'src/pages/index.astro': PAGE,
  });
}

async function scanned(projectPath) {
  const config = parseContentConfig(await readContentConfig(projectPath, { force: true }));
  assert.equal(config.error, undefined, `the config reads: ${config.error}`);
  const run = (collection, text) => runCollectionParser(projectPath, { collection, text });
  const collections = await withBuildChecks(projectPath, config.collections, run);
  return Object.fromEntries(
    collections.map((collection) => {
      const listed = listEntries(projectPath, collection);
      return [
        collection.name,
        {
          recognized: recognizeCollection(projectPath, collection),
          source: collectionSourceOf(projectPath, collection, listed),
          ids: listed.entries.map((entry) => entry.id),
          readOnly: listed.readOnly,
        },
      ];
    }),
  );
}

test('every loader shape is recognised, with the access its listing gets', realOnly, async () => {
  const projectPath = sourcesProject();
  const scan = await scanned(projectPath);
  assert.equal(scan.posts.source.kind, 'content-collection');
  assert.deepEqual(scan.posts.source.access, { kind: 'edit' });
  // G4: Astro's id rule. `id`, else `slug`, as text; the id-less row is skipped and the first "anna" is replaced.
  assert.equal(scan.people.source.kind, 'data-file');
  assert.deepEqual(scan.people.ids, ['ben', '7', 'anna']);
  assert.equal(scan.people.source.skippedRows, 2);
  // G1 + G3 + G5: the wrapper keeps Stacki's descriptor, and Stacki reads the file through the shared codec the way
  // the descriptor says (the multi-line cell stays one row), so the build check agrees and the rows stay editable.
  assert.equal(scan.team.recognized.kind, 'csv-file');
  assert.deepEqual(scan.team.recognized.config, { kind: 'csv-file', delimiter: 'comma', idColumn: 'slug', header: 'first-row' });
  assert.deepEqual(scan.team.ids, ['zed', 'anna', 'ben']);
  assert.deepEqual(scan.team.source.access, { kind: 'edit' });
  // A parser Stacki did not write that makes other ids than Stacki reads: the build's rows, read-only.
  assert.deepEqual(scan.teamLoud.ids, ['ZED', 'ANNA', 'BEN']);
  assert.deepEqual(scan.teamLoud.source.access, { kind: 'read', reason: 'differs-from-build' });
  // G5: a parser that throws is the errored state, with no rows.
  assert.deepEqual(scan.teamCapped.ids, []);
  assert.deepEqual(scan.teamCapped.source.access, { kind: 'read', reason: 'parser-failed', detail: 'More than 2 rows.' });
  // G2 + G6: Stacki's web loader and somebody's own loader are listed, read-only.
  assert.equal(scan.products.source.kind, 'rest-api');
  assert.deepEqual(scan.products.source.access, { kind: 'read', reason: 'web-source' });
  assert.equal(scan.events.source.kind, 'code-loader');
  assert.deepEqual(scan.events.source.access, { kind: 'read', reason: 'built-by-code' });
  // A Stacki descriptor without the marked loader file (src/loaders/stacki-feed.ts is absent) is the project's own code.
  assert.deepEqual(scan.news.recognized, { kind: 'code-loader', name: 'stacki-feed', note: 'no-marker' });
  // A `source` getter is never run: the descriptor is simply absent.
  assert.deepEqual(scan.tricky.recognized, { kind: 'code-loader', name: 'stacki-rest', note: 'bad-descriptor' });
});

test('the remote service lists every source, and refuses writes to read-only ones', realOnly, async () => {
  const projectPath = sourcesProject();
  const service = astroRemoteService(projectPath, {
    readConfig: async () => parseContentConfig(await readContentConfig(projectPath)),
    trash: async () => assert.fail('nothing is trashed'),
    runParser: (collection, text) => runCollectionParser(projectPath, { collection, text }),
  });
  const collections = await service.collections();
  assert.deepEqual(
    collections.map((collection) => [collection.name, collection.sourceKind, collection.count]),
    [
      ['posts', 'content-collection', 1],
      ['people', 'data-file', 3],
      ['team', 'csv-file', 3],
      ['teamCapped', 'csv-file', 0],
      ['teamLoud', 'data-file', 3],
      ['products', 'rest-api', 0],
      ['news', 'code-loader', 0],
      ['events', 'code-loader', 0],
      ['tricky', 'code-loader', 0],
    ],
  );
  const products = await service.documents('products');
  assert.deepEqual(products.source?.access, { kind: 'read', reason: 'web-source' });
  assert.equal(products.orderable, false);
  const capped = await service.documents('teamCapped');
  assert.equal(capped.source?.access.reason, 'parser-failed');
  const loud = await service.documents('teamLoud');
  assert.equal(loud.documents.length, 3);
  const teamFile = fs.readFileSync(path.join(projectPath, 'src/data/team.csv'), 'utf8');
  await assert.rejects(service.write({ id: loud.documents[0].id, field: 'name', value: 'Changed' }), /read-only/);
  await assert.rejects(service.create('products'), /read-only/);
  await assert.rejects(service.remove([loud.documents[1].id]), /read-only/);
  assert.equal(fs.readFileSync(path.join(projectPath, 'src/data/team.csv'), 'utf8'), teamFile, 'a refused write leaves the file untouched');
  // Stacki's own CSV source takes a write through its gesture: one cell, every other byte kept.
  const team = await service.documents('team');
  assert.deepEqual(team.source?.access, { kind: 'edit' });
  await service.write({ id: team.documents[1].id, field: 'name', value: 'Anna Smith' });
  const written = fs.readFileSync(path.join(projectPath, 'src/data/team.csv'), 'utf8');
  assert.notEqual(written, teamFile);
  assert.equal(written.split('\n').filter((line, index) => line !== teamFile.split('\n')[index]).length, 1, 'one line differs');
  // An editable source still takes its writes.
  const people = await service.documents('people');
  await service.write({ id: people.documents[0].id, field: 'name', value: 'Benjamin' });
  assert.match(fs.readFileSync(path.join(projectPath, 'src/data/people.json'), 'utf8'), /Benjamin/);
});

test('G7: a config that reads import.meta.env at its top or imports astro:env still reads', realOnly, async () => {
  const projectPath = astro7Project({
    'src/content.config.ts': `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { getSecret, SHOP_KEY } from 'astro:env/server';
const mode = import.meta.env.MODE;
const key = import.meta.env.SHOP_KEY ?? SHOP_KEY ?? getSecret('SHOP_KEY');
const posts = defineCollection({ loader: glob({ base: './src/content/posts', pattern: '**/*.md' }) });
export const collections = { posts, ...(mode === 'production' && key === undefined ? {} : { never: posts }) };
`,
  });
  const config = parseContentConfig(await readContentConfig(projectPath, { force: true }));
  assert.equal(config.error, undefined, String(config.error));
  assert.deepEqual(
    config.collections.map((collection) => collection.name),
    ['posts'],
    'the reader sees production flags and no secret',
  );
});

test('G9: Astro’s config search order (.mjs first); the legacy folder only before Astro 6', realOnly, async () => {
  const projectPath = astro7Project({
    'src/content.config.mjs': `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
export const collections = { fromMjs: defineCollection({ loader: glob({ base: './src/content/a', pattern: '*.md' }) }) };
`,
    'src/content.config.ts': `export const collections = {};\n`,
  });
  const config = parseContentConfig(await readContentConfig(projectPath, { force: true }));
  assert.deepEqual(
    config.collections.map((collection) => collection.name),
    ['fromMjs'],
  );
  const legacy = astro7Project({ 'src/content/config.ts': `export const collections = {};\n` });
  assert.equal(parseContentConfig(await readContentConfig(legacy, { force: true })).missing, true, 'Astro 7 refuses src/content/config.ts, and so does Stacki');
});

test('parity: Stacki lists the ids a real astro build makes', realOnly, async () => {
  const projectPath = sourcesProject();
  const scan = await scanned(projectPath);
  const build = spawnSync(process.execPath, [path.join(projectPath, 'node_modules/astro/bin/astro.mjs'), 'build'], {
    cwd: projectPath,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: 120_000,
  });
  assert.equal(build.status, 0, `astro build passes:\n${build.stdout}\n${build.stderr}`);
  const html = fs.readFileSync(path.join(projectPath, 'dist/index.html'), 'utf8');
  const built = JSON.parse(/<pre id="ids">([\s\S]*?)<\/pre>/.exec(html)?.[1] ?? '{}');
  // Astro 7 sorts by id; Stacki keeps the file's order. The ids themselves must be the same.
  for (const name of ['posts', 'people', 'team', 'teamCapped']) {
    assert.deepEqual([...scan[name].ids].sort(), [...built[name]].sort(), `${name}: Stacki lists what the build makes`);
  }
  // The parser that throws leaves the build empty, and the build still passes (file() logs and carries on).
  assert.deepEqual(built.teamCapped, []);
  assert.match(build.stdout + build.stderr, /Error reading data from/);
  // Code-built collections have rows only the build knows: Stacki lists none, read-only, and never runs load().
  assert.deepEqual(built.products.sort(), ['cap', 'mug']);
  assert.deepEqual(scan.products.ids, []);
});

// Goal: what Stacki writes for a CSV source builds with a real Astro, and the built site shows exactly the rows
// Stacki's table shows. A malformed file fails the build (it never publishes an empty collection), an edit made
// through Stacki changes the built page, a row moved in the file moves on the page only where Astro keeps file
// order (5), and an edit to a real-world-shaped file (Excel's BOM, CRLF, quoted commas and line breaks) changes one
// line and keeps every other byte.
// Method: throwaway projects get Stacki's generated content config and loader through the content service (exactly
// the add the dialog makes), then `astro sync` and `astro build` run there. Astro 7 is Studio's install (linked);
// further installs can be named in STACKI_ASTRO_NODE_MODULES (comma-separated node_modules folders, e.g. Astro 5
// and 6 copies from the S0 spike), each run as its own project. Without Astro 7 the suite skips and says why. No
// network: nothing here fetches.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { readContentConfig, runCollectionParser, stopAllServices } = require('#dist/electron/content/contentConfig.js');
const { parseContentConfig } = require('#dist/electron/app/mainValidation.js');
const { astroRemoteService } = require('#dist/electron/content/astroRemoteService.js');
const { parseSourcePlan, parseSourceStep } = require('#dist/shared/properties/cmsSources/csvSourceContract.js');
const { repoPath } = require('../../../helpers/sources.js');
const { removeFolder } = require('../../../helpers/removeFolder.ts');

const STUDIO_MODULES = repoPath('studio/node_modules');
const REAL = ['astro', 'rolldown'].every((name) => fs.existsSync(path.join(STUDIO_MODULES, name, 'package.json')));
const realOnly = REAL ? {} : { skip: 'studio/node_modules has no astro and rolldown (run npm --prefix studio ci)' };
const EXTRA = (process.env['STACKI_ASTRO_NODE_MODULES'] ?? '')
  .split(',')
  .map((folder) => folder.trim())
  .filter((folder) => folder !== '' && fs.existsSync(path.join(folder, 'astro', 'package.json')));

// Shaped like an Excel export: BOM, CRLF, a quoted comma, a quoted line break, doubled quotes, empty cells, a
// number column with an empty cell, yes/no, a date, a link and a column name with a space.
const STAFF_CSV = [
  '﻿slug,Full name,Role,Bio,Start date,Website,Featured,Order',
  'zara,Zara Ali,"Lead, design","Builds ""calm"" things\r\nacross teams",2024-02-01,https://zara.example,yes,2',
  'anna,Anna Berg,Developer,,2023-11-15,,no,1',
  'milo,Milo Chen,Support,Answers the phone,2025-06-30,https://milo.example,no,',
  '',
].join('\r\n');

const CONFIG = `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const posts = defineCollection({
\tloader: glob({ base: './src/content/posts', pattern: '**/*.md' }),
\tschema: z.object({ title: z.string() }),
});

export const collections = { posts };
`;

const PAGE = `---
import { getCollection } from 'astro:content';
const staff = (await getCollection('staff')).map((entry: any) => ({ id: entry.id, data: entry.data }));
---
<pre id="rows" set:html={JSON.stringify(staff)} />
`;

const SPEC = {
  collection: 'staff',
  file: 'src/data/staff.csv',
  origin: { kind: 'existing' },
  delimiter: 'comma',
  header: 'first-row',
  idColumn: 'slug',
  fields: [
    { column: 'slug', type: 'text' },
    { column: 'Full name', type: 'text' },
    { column: 'Role', type: 'text' },
    { column: 'Bio', type: 'long-text' },
    { column: 'Start date', type: 'date' },
    { column: 'Website', type: 'link' },
    { column: 'Featured', type: 'boolean' },
    { column: 'Order', type: 'number' },
  ],
};

const projects = [];
test.after(() => {
  stopAllServices();
  for (const directory of projects) {
    removeFolder(directory);
  }
});

/** A project on one Astro install: Studio's (linked package by package) or a whole node_modules folder. */
function project(modules) {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-csv-build-')));
  projects.push(directory);
  const files = {
    'package.json': JSON.stringify({ name: 'fixture', private: true, type: 'module' }),
    'astro.config.mjs': 'export default {};\n',
    'src/content.config.ts': CONFIG,
    'src/content/posts/hello.md': '---\ntitle: Hello\n---\nHi\n',
    'src/data/staff.csv': STAFF_CSV,
    'src/pages/index.astro': PAGE,
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), text);
  }
  if (modules === undefined) {
    fs.mkdirSync(path.join(directory, 'node_modules'), { recursive: true });
    for (const name of ['astro', 'rolldown']) {
      fs.symlinkSync(path.join(STUDIO_MODULES, name), path.join(directory, 'node_modules', name), 'dir');
    }
  } else {
    fs.symlinkSync(modules, path.join(directory, 'node_modules'), 'dir');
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

function astro(projectPath, command) {
  const manifest = JSON.parse(fs.readFileSync(path.join(projectPath, 'node_modules/astro/package.json'), 'utf8'));
  const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin.astro;
  return spawnSync(process.execPath, [path.join(projectPath, 'node_modules/astro', bin), command], {
    cwd: projectPath,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: 180_000,
  });
}

function built(projectPath) {
  const result = astro(projectPath, 'build');
  assert.equal(result.status, 0, `astro build passes:\n${result.stdout}\n${result.stderr}`);
  const html = fs.readFileSync(path.join(projectPath, 'dist/index.html'), 'utf8');
  const text = /<pre id="rows">([\s\S]*?)<\/pre>/.exec(html)?.[1] ?? '[]';
  return JSON.parse(text);
}

const majorOf = (projectPath) => Number(JSON.parse(fs.readFileSync(path.join(projectPath, 'node_modules/astro/package.json'), 'utf8')).version.split('.')[0]);

async function addStaff(projectPath, service) {
  const plan = parseSourcePlan(await service.sourcePlan({ kind: 'add-csv', spec: SPEC }));
  assert.equal(plan.kind, 'plan', JSON.stringify(plan));
  return parseSourceStep(await service.sourceAdd(SPEC, plan.revision));
}

async function runOn(context, modules) {
  const projectPath = project(modules);
  const major = majorOf(projectPath);
  const service = serviceOf(projectPath);
  await addStaff(projectPath, service);
  const sync = astro(projectPath, 'sync');
  assert.equal(sync.status, 0, `astro sync passes on Astro ${major}:\n${sync.stdout}\n${sync.stderr}`);

  // 1. The built page lists the same rows, with the same values, as Stacki's table.
  const rows = built(projectPath);
  const list = await service.documents('staff');
  // No column is a title field here, so each row is named by its page address.
  assert.deepEqual(
    list.documents.map((summary) => summary.title),
    ['zara', 'anna', 'milo'],
  );
  assert.deepEqual(rows.map((row) => row.id).sort(), ['anna', 'milo', 'zara'], `Astro ${major} builds every row`);
  assert.equal(list.documents.length, rows.length);
  for (const summary of list.documents) {
    const document = await service.document(summary.id);
    const value = (name) => document.fields.find((field) => field.name === name)?.value;
    const row = rows.find((each) => each.data.fullName === value('fullName'));
    assert.ok(row !== undefined, `Astro ${major}: ${value('fullName')} is on the page`);
    assert.equal(row.data.slug, value('slug'));
    assert.equal(row.data.role, value('role'));
    assert.equal(row.data.bio, value('bio'));
    assert.equal(row.data.website, value('website'));
    assert.equal(row.data.featured, value('featured'), 'yes/no is a boolean on both sides');
    assert.equal(row.data.order, value('order'), 'a number on both sides; an empty cell absent on both');
    assert.equal(row.data.startDate.slice(0, 10), value('startDate'));
  }
  const zara = rows.find((row) => row.id === 'zara');
  assert.equal(zara.data.bio, 'Builds "calm" things\r\nacross teams', 'a quoted line break and doubled quotes survive');
  assert.equal(zara.data.featured, true);
  assert.equal(rows.find((row) => row.id === 'milo').data.order, undefined, 'an empty number cell is left out');
  // Astro 6 and 7 sort by id; 5 keeps the file's order. Stacki says which (orderable).
  assert.deepEqual(
    rows.map((row) => row.id),
    major >= 6 ? ['anna', 'milo', 'zara'] : ['zara', 'anna', 'milo'],
  );
  assert.equal(list.orderable, major === 5);

  // 2. An edit through Stacki changes the build, and only its own line of the file (BOM and CRLF kept).
  const before = fs.readFileSync(path.join(projectPath, 'src/data/staff.csv'), 'utf8');
  const anna = list.documents.find((summary) => summary.title === 'anna');
  await service.tableEdit('staff', { kind: 'cells', cells: [{ row: anna.id, field: 'role', value: 'Lead developer' }] });
  const after = fs.readFileSync(path.join(projectPath, 'src/data/staff.csv'), 'utf8');
  const changed = after.split('\r\n').filter((line, index) => line !== before.split('\r\n')[index]);
  assert.deepEqual(changed, ['anna,Anna Berg,Lead developer,,2023-11-15,,no,1']);
  assert.ok(after.startsWith('﻿slug,'), 'the BOM is kept');
  assert.equal(after.length - before.length, 'Lead developer'.length - 'Developer'.length);
  assert.equal(built(projectPath).find((row) => row.id === 'anna').data.role, 'Lead developer');

  // 3. Where file order is page order (Astro 5), moving a row moves it on the page.
  if (major === 5) {
    const zaraRow = list.documents.find((summary) => summary.title === 'zara');
    await service.tableEdit('staff', { kind: 'move-row', row: zaraRow.id, before: undefined });
    assert.deepEqual(
      built(projectPath).map((row) => row.id),
      ['anna', 'milo', 'zara'],
    );
  }

  // 4. A malformed file fails the build instead of publishing an empty collection.
  fs.writeFileSync(path.join(projectPath, 'src/data/staff.csv'), `${after}"unclosed,quote\r\n`);
  const broken = astro(projectPath, 'build');
  assert.notEqual(broken.status, 0, `Astro ${major}: a malformed CSV fails the build`);
  assert.match(broken.stdout + broken.stderr, /never closed/);
  context.diagnostic(`Astro ${major}: sync, build, edit, ${major === 5 ? 'reorder, ' : ''}malformed file checked`);
}

test('Stacki’s CSV source builds on Astro 7 and shows the rows Stacki shows', realOnly, async (context) => {
  await runOn(context, undefined);
});

for (const modules of EXTRA) {
  test(`Stacki’s CSV source builds on the Astro in ${modules}`, realOnly, async (context) => {
    await runOn(context, modules);
  });
}

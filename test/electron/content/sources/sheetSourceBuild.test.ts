// Goal: what Stacki writes for a "Google Sheet or CSV link" source builds with a real Astro, fetching the sheet itself
// at build time: the built page shows exactly the rows Stacki's table shows; a sheet edited since is fetched again;
// with the sheet down, a warm build keeps the rows it had (keep last good, with a warning), a clean build (CI: no
// Astro cache) reads the copy saved in the project, and with neither the build fails naming only the host; a sheet
// that is not shared fails the same way, in words.
// Method: a local HTTPS server stands in for Google (export → redirect → download host) under the real names; Stacki
// adds the source through its content service (safeFetch test seams), then `astro sync` and `astro build` run in a
// child Node that trusts the test CA (NODE_EXTRA_CA_CERTS) and whose preload sends those names to the server
// (test/helpers/sheetServer.ts). Astro 7 is Studio's install (linked); more installs can be named in
// STACKI_ASTRO_NODE_MODULES (comma-separated node_modules folders, e.g. Astro 5 and 6 copies), each run as its own
// project with its own node_modules folder of links, so no install is written to. No network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { readContentConfig, stopAllServices } from '#dist/electron/content/contentConfig.js';
import { parseContentConfig } from '#dist/electron/app/mainValidation.js';
import { astroRemoteService } from '#dist/electron/content/astroRemoteService.js';
import { parseSourcePlan } from '#dist/shared/properties/cmsSources/csvSourceContract.js';
import { parseRemoteDocumentList } from '#dist/shared/properties/cmsRemote.js';
import { childNetwork, scratchFolder, sheetFetch, startSheetServer } from '../../../helpers/sheetServer.ts';

const STUDIO_MODULES = path.resolve('studio/node_modules');
const REAL = ['astro', 'rolldown'].every((name) => fs.existsSync(path.join(STUDIO_MODULES, name, 'package.json')));
const realOnly = REAL ? {} : { skip: 'studio/node_modules has no astro and rolldown (run npm --prefix studio ci)' };
const EXTRA = (process.env['STACKI_ASTRO_NODE_MODULES'] ?? '')
  .split(',')
  .map((folder) => folder.trim())
  .filter((folder) => folder !== '' && fs.existsSync(path.join(folder, 'astro', 'package.json')));

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd';
const SHARE_LINK = `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`;
const PRIVATE_LINK = `https://docs.google.com/spreadsheets/d/private${ID}/edit`;
const ROWS = 'slug,Name,Role,Open\nzara,Zara Ali,"Lead, design",yes\nanna,Anna Berg,,no\n';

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
const team = (await getCollection('team')).map((entry: any) => ({ id: entry.id, data: entry.data }));
---
<pre id="rows" set:html={JSON.stringify(team)} />
`;

test.after(() => stopAllServices());

/** A project on one Astro install, with a node_modules folder of its own whose entries link to the install's. */
function project(context: { after: (run: () => void) => void }, modules: string): string {
  const directory = scratchFolder(context, 'stacki-sheet-build-');
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'fixture', private: true, type: 'module' }),
    'astro.config.mjs': 'export default {};\n',
    'src/content.config.ts': CONFIG,
    'src/content/posts/hello.md': '---\ntitle: Hello\n---\nHi\n',
    'src/pages/index.astro': PAGE,
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), text);
  }
  fs.mkdirSync(path.join(directory, 'node_modules'), { recursive: true });
  for (const name of fs.readdirSync(modules)) {
    if (name !== '.astro' && name !== '.cache' && name !== '.vite') {
      fs.symlinkSync(path.join(modules, name), path.join(directory, 'node_modules', name));
    }
  }
  return directory;
}

// Astro runs in a child process while this one serves the sheet, so the child is awaited, never run synchronously.
function astro(projectPath: string, command: string, network: Record<string, string>): Promise<{ readonly status: number | undefined; readonly log: string }> {
  const manifest: unknown = JSON.parse(fs.readFileSync(path.join(projectPath, 'node_modules/astro/package.json'), 'utf8'));
  const bin: unknown = Reflect.get(Object(manifest), 'bin');
  const relative = typeof bin === 'string' ? bin : String(Reflect.get(Object(bin), 'astro'));
  const child = spawn(process.execPath, [path.join(projectPath, 'node_modules/astro', relative), command], {
    cwd: projectPath,
    env: { ...process.env, ...network, ASTRO_TELEMETRY_DISABLED: '1', ELECTRON_RUN_AS_NODE: '1' },
  });
  let log = '';
  child.stdout.on('data', (chunk: Buffer) => {
    log += chunk.toString('utf8');
  });
  child.stderr.on('data', (chunk: Buffer) => {
    log += chunk.toString('utf8');
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`astro ${command} took over 180 s:\n${log}`));
    }, 180_000);
    child.on('close', (status) => {
      clearTimeout(timer);
      resolve({ status: status ?? undefined, log });
    });
  });
}

// A built row's data as a plain record of what the page printed.
function recordOf(input: unknown): Record<string, unknown> {
  return typeof input === 'object' && input !== null ? Object.fromEntries(Object.entries(input)) : {};
}

async function builtRows(
  projectPath: string,
  network: Record<string, string>,
): Promise<{ readonly rows: { id: string; data: Record<string, unknown> }[]; readonly log: string }> {
  const { status, log } = await astro(projectPath, 'build', network);
  assert.equal(status, 0, `astro build passes:\n${log}`);
  const html = fs.readFileSync(path.join(projectPath, 'dist/index.html'), 'utf8');
  const text = /<pre id="rows">([\s\S]*?)<\/pre>/.exec(html)?.[1] ?? '[]';
  const rows: unknown = JSON.parse(text.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&'));
  assert.ok(Array.isArray(rows));
  return { rows: rows.map((row: unknown) => ({ id: String(Reflect.get(Object(row), 'id')), data: recordOf(Reflect.get(Object(row), 'data')) })), log };
}

const majorOf = (projectPath: string): number => {
  const manifest: unknown = JSON.parse(fs.readFileSync(path.join(projectPath, 'node_modules/astro/package.json'), 'utf8'));
  return Number(String(Reflect.get(Object(manifest), 'version')).split('.')[0]);
};

async function runOn(context: { after: (run: () => void) => void; diagnostic: (message: string) => void }, modules: string): Promise<void> {
  let state: 'up' | 'down' = 'up';
  let rows = ROWS;
  const server = await startSheetServer(context, (request, response) => {
    const host = String(request.headers.host ?? '').replace(/:\d+$/, '');
    const url = request.url ?? '';
    if (state === 'down') {
      response.writeHead(503);
      response.end();
      return;
    }
    if (host === 'docs.google.com' && url.includes('/private')) {
      response.writeHead(302, { location: 'https://accounts.google.com/v3/signin/identifier' });
      response.end();
      return;
    }
    if (host === 'docs.google.com') {
      response.writeHead(307, { location: 'https://doc-0s-1c-sheets.googleusercontent.com/export/abc?format=csv' });
      response.end();
      return;
    }
    response.writeHead(200, { 'content-type': 'text/csv' });
    response.end(rows);
  });
  const projectPath = project(context, modules);
  const major = majorOf(projectPath);
  const network = childNetwork(scratchFolder(context, 'stacki-sheet-net-'), server.port);
  const service = astroRemoteService(projectPath, {
    readConfig: async () => parseContentConfig(await readContentConfig(projectPath, { force: true })),
    trash: async () => assert.fail('nothing is trashed'),
    sheetFetch: sheetFetch(server.port),
  });
  const spec = {
    collection: 'team',
    link: SHARE_LINK,
    delimiter: 'comma',
    header: 'first-row',
    idColumn: 'slug',
    fields: [
      { column: 'slug', type: 'text' },
      { column: 'Name', type: 'text' },
      { column: 'Role', type: 'text' },
      { column: 'Open', type: 'boolean' },
    ],
    snapshot: 'save',
  } as const;
  await service.sheetRead({ kind: 'preview', preview: { link: SHARE_LINK, fetch: 'again', delimiter: 'detect', header: 'first-row' } });
  const plan = parseSourcePlan(await service.sourcePlan({ kind: 'add-sheet', spec }));
  assert.ok(plan.kind === 'plan', JSON.stringify(plan));
  await service.sheetEdit({ kind: 'add', spec, revision: plan.revision });
  const sync = await astro(projectPath, 'sync', network);
  assert.equal(sync.status, 0, `astro sync passes on Astro ${major}:\n${sync.log}`);

  // 1. The build fetches the sheet itself and shows the rows Stacki's table shows, typed by the schema.
  const fetchedBefore = server.requests.length;
  const first = await builtRows(projectPath, network);
  assert.doesNotMatch(first.log, /Couldn't/, 'the build reached the sheet');
  assert.ok(server.requests.length >= fetchedBefore + 2, 'the build fetched through Google’s redirect itself');
  const listed = parseRemoteDocumentList(await service.documents('team'));
  // The table names each row by its Name column (its title field); the page lists the same rows.
  assert.deepEqual(first.rows.map((row) => String(row.data['name'])).sort(), listed.documents.map((document) => document.title).sort());
  const zara = first.rows.find((row) => row.id === 'zara');
  assert.deepEqual(zara?.data, { slug: 'zara', name: 'Zara Ali', role: 'Lead, design', open: true }, `Astro ${major}: a quoted comma and a yes`);
  assert.equal(first.rows.find((row) => row.id === 'anna')?.data['role'], undefined, 'an empty cell is left out');

  // 2. The sheet changed: the next build fetches it again.
  rows = `${ROWS}milo,Milo Chen,Support,no\n`;
  const second = await builtRows(projectPath, network);
  assert.deepEqual(
    second.rows.map((row) => row.id).sort(),
    ['anna', 'milo', 'zara'],
    `${second.log}\n${JSON.stringify(server.requests.map((request) => request.host))}`,
  );

  // 3. The sheet is down, the cache warm: the build keeps the last good rows and says so.
  state = 'down';
  const kept = await builtRows(projectPath, network);
  assert.deepEqual(kept.rows.map((row) => row.id).sort(), ['anna', 'milo', 'zara']);
  assert.match(kept.log, /Couldn't update the sheet from docs\.google\.com: docs\.google\.com answered 503\. Keeping the rows from the last sync\./);
  assert.doesNotMatch(kept.log, new RegExp(ID), 'the log names the host only');

  // 4. A clean build (CI: no Astro cache) with the sheet down reads the copy Stacki saved in the project.
  fs.rmSync(path.join(projectPath, 'node_modules/.astro'), { recursive: true, force: true });
  fs.rmSync(path.join(projectPath, '.astro'), { recursive: true, force: true });
  const fromCopy = await builtRows(projectPath, network);
  assert.deepEqual(fromCopy.rows.map((row) => row.id).sort(), ['anna', 'zara'], 'the saved copy holds the rows from when it was added');
  assert.match(fromCopy.log, /Using the copy saved in src\/data\/team\.snapshot\.csv/);

  // 5. No cache and no saved copy: the build fails, naming only the host.
  fs.rmSync(path.join(projectPath, 'node_modules/.astro'), { recursive: true, force: true });
  fs.rmSync(path.join(projectPath, 'src/data/team.snapshot.csv'));
  const failed = await astro(projectPath, 'build', network);
  assert.notEqual(failed.status, 0, `Astro ${major}: nothing to show fails the build`);
  assert.match(failed.log, /Couldn't fetch the sheet from docs\.google\.com/);

  // 6. A sheet that is not shared fails the build in words, never following Google's sign-in.
  state = 'up';
  const config = fs.readFileSync(path.join(projectPath, 'src/content.config.ts'), 'utf8');
  fs.writeFileSync(path.join(projectPath, 'src/content.config.ts'), config.replace(`/d/${ID}/`, `/d/private${ID}/`));
  assert.ok(PRIVATE_LINK.includes('private'));
  const before = server.requests.length;
  const shared = await astro(projectPath, 'build', network);
  assert.notEqual(shared.status, 0);
  assert.match(shared.log, /docs\.google\.com/);
  assert.match(shared.log, /moved to accounts\.google\.com|isn't shared/);
  assert.equal(
    server.requests.slice(before).some((request) => request.host.startsWith('accounts.')),
    false,
  );
  context.diagnostic(`Astro ${major}: fetch, refetch, keep last good, saved copy, no copy, not shared checked`);
}

test('Stacki’s sheet source builds on Astro 7 from a local Google stand-in', realOnly, async (context) => {
  await runOn(context, STUDIO_MODULES);
});

for (const modules of EXTRA) {
  test(`Stacki’s sheet source builds on the Astro in ${modules}`, realOnly, async (context) => {
    await runOn(context, modules);
  });
}

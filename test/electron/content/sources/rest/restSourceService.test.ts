// Goal: a REST API source works end to end in Desktop's main process, and its key never leaves `.env`. The sample
// fetch finds the list (nested or the reply itself), its fields and the page address field; it refuses http, other
// hosts, web pages, oversize, too-deep and slow replies, and says a refused key plainly without echoing it. Adding
// plans then writes exactly the reviewed files (content config, loader, `.env.example`, snapshot) as one undo step,
// saves the key through the Secrets store, warns when Git does not ignore `.env`, and lists the rows read-only with
// when they were fetched. Refresh is rate-limited, updates the copies, asks the dev server to reload, and marks the
// rows stale when it fails. Edit connection reads the source back; Remove takes it out, deleting the key or the copy
// only when asked. A reply that echoes the key is never saved.
// Method: the fixture API (test/helpers/restSourceFixture.ts) behind safeFetch's test seams, a throwaway Astro 7
// project, the services wired as main wires them, a clock the test moves, and a stand-in git. After every step every
// project file but `.env`, every console line and every refusal is searched for the key.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { stopAllServicesSettled } from '#dist/electron/content/contentConfig.js';
import { parseSourcePlan } from '#dist/shared/properties/cmsSources/csvSourceContract.js';
import { parseRestPreview, parseRestSourceSpec } from '#dist/shared/properties/cmsSources/rest/restSourceContract.js';
import { parseRestSnapshot } from '#dist/shared/properties/cmsSources/rest/restSnapshot.js';
import { DescribedError } from '#dist/shared/properties/describedError.js';
import { isMentionableFile } from '#dist/electron/handlers/ai/mentionIndex.js';
import { FIXTURE_KEY, fakeGit, makeProject, projectTexts, REAL_ASTRO, services, startApi } from '../../../../helpers/restSourceFixture.ts';
import { removeFolder } from '../../../../helpers/removeFolder.ts';

const realOnly = REAL_ASTRO ? {} : { skip: 'studio/node_modules has no astro and rolldown (run npm --prefix studio ci)' };
const projects: string[] = [];
const logged: string[] = [];

test.before(() => {
  for (const method of ['log', 'warn', 'error', 'info'] as const) {
    const original = console[method].bind(console);
    console[method] = (...parts: unknown[]) => {
      logged.push(parts.map(String).join(' '));
      original(...parts);
    };
  }
});

test.after(async () => {
  // Waited for, not only stopped: a runner works in its project folder, and Windows refuses to remove a folder a
  // live process works in (EBUSY).
  assert.equal(await stopAllServicesSettled(), 'exited', 'every content config runner exited');
  for (const directory of projects) {
    removeFolder(directory);
  }
  assert.equal(
    logged.some((line) => line.includes(FIXTURE_KEY)),
    false,
    'no console line ever held the key',
  );
});

function project(options: { readonly envExample?: boolean } = {}): string {
  const directory = makeProject(options);
  projects.push(directory);
  return directory;
}

/** Every project file but `.env` is searched for the key. */
function assertNoLeak(projectPath: string): void {
  for (const [file, text] of projectTexts(projectPath)) {
    if (file !== '.env') {
      assert.equal(text.includes(FIXTURE_KEY), false, `${file} holds the key`);
    }
  }
}

async function refusal(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error: unknown) {
    assert.ok(error instanceof DescribedError, `a refusal is described: ${String(error)}`);
    assert.equal(error.problem.message.includes(FIXTURE_KEY), false, 'a refusal never holds the key');
    return error.problem.message;
  }
  assert.fail('expected a refusal');
}

const BEARER = { kind: 'typed', send: { kind: 'bearer' }, value: FIXTURE_KEY } as const;

test('the sample fetch finds the list, its fields and the page address field', realOnly, async (context) => {
  const api = await startApi(context);
  const { rest } = services(project(), api.port, { now: Date.now, git: fakeGit({ ignored: true }) });
  const preview = parseRestPreview(await rest.preview({ url: `${api.origin}/v1/products`, key: BEARER, itemsPath: undefined }));
  assert.equal(preview.host, `data.example.com:${api.port}`);
  assert.deepEqual(preview.lists, [{ path: 'data.items', count: 3 }]);
  assert.equal(preview.itemsPath, 'data.items');
  assert.equal(preview.idSuggestion, 'title', 'slug is missing on one item, so the first unique text field is suggested');
  assert.equal(preview.addressKeys.includes('slug'), false);
  const labels = preview.fields.map((field) => `${field.label}:${field.guess}`);
  assert.deepEqual(labels, ['slug:text', 'title:text', 'price:number', 'inStock:boolean', 'image:image', 'tags:list', 'maker.name:text', 'maker.meta:json']);
  assert.equal(preview.rows.length, 3);
  assert.equal(JSON.stringify(preview).includes(FIXTURE_KEY), false, 'the answer never holds the key');
  const open = parseRestPreview(await rest.preview({ url: `${api.origin}/v1/open`, key: { kind: 'none' }, itemsPath: undefined }));
  assert.deepEqual(open.lists, [{ path: '', count: 3 }]);
  const moved = parseRestPreview(await rest.preview({ url: `${api.origin}/v1/moved`, key: { kind: 'none' }, itemsPath: undefined }));
  assert.equal(moved.itemCount, 3, 'a redirect on the same host is followed');
  const huge = parseRestPreview(await rest.preview({ url: `${api.origin}/v1/huge`, key: { kind: 'none' }, itemsPath: undefined }));
  assert.equal(huge.itemCount, 6_000, 'the preview says how many there are; the source keeps the first 5,000');
  assert.equal(huge.idSuggestion, 'id');
  const query = parseRestPreview(
    await rest.preview({
      url: `${api.origin}/v1/query`,
      key: { kind: 'typed', send: { kind: 'query', name: 'api_key' }, value: FIXTURE_KEY },
      itemsPath: undefined,
    }),
  );
  assert.equal(query.itemsPath, 'items');
  const header = parseRestPreview(
    await rest.preview({
      url: `${api.origin}/v1/header`,
      key: { kind: 'typed', send: { kind: 'header', name: 'X-API-Key' }, value: FIXTURE_KEY },
      itemsPath: undefined,
    }),
  );
  assert.equal(header.itemCount, 3);
});

test('the sample fetch refuses what is not public JSON data, in plain words', realOnly, async (context) => {
  const api = await startApi(context);
  const { rest } = services(project(), api.port, { now: Date.now, git: fakeGit({ ignored: true }) });
  const none = { kind: 'none' } as const;
  const wrongKey = { kind: 'typed', send: { kind: 'bearer' }, value: `${FIXTURE_KEY}x` } as const;
  assert.match(await refusal(() => rest.preview({ url: `${api.origin}/v1/products`, key: wrongKey, itemsPath: undefined })), /refused the key \(401\)/);
  assert.match(await refusal(() => rest.preview({ url: `${api.origin}/v1/html`, key: none, itemsPath: undefined })), /web page/);
  assert.match(await refusal(() => rest.preview({ url: `${api.origin}/v1/big`, key: none, itemsPath: undefined })), /larger than 8 MB/);
  assert.match(await refusal(() => rest.preview({ url: `${api.origin}/v1/deep`, key: none, itemsPath: undefined })), /nested too deeply/);
  assert.match(await refusal(() => rest.preview({ url: `${api.origin}/v1/away`, key: BEARER, itemsPath: undefined })), /another site/);
  assert.match(await refusal(() => rest.preview({ url: `${api.origin}/v1/missing`, key: none, itemsPath: undefined })), /404/);
  assert.match(await refusal(() => rest.preview({ url: `${api.origin}/v1/open`, key: none, itemsPath: 'nope' })), /no longer has a list at “nope”/);
  assert.match(await refusal(() => rest.preview({ url: 'https://127.0.0.1/v1/open', key: none, itemsPath: undefined })), /private network/);
  assert.equal(
    api.requests.some((request) => request.url.includes('collect')),
    false,
    'the other host is never asked',
  );
});

test('a slow API ends at the deadline', { ...realOnly, timeout: 40_000 }, async (context) => {
  const api = await startApi(context);
  const { rest } = services(project(), api.port, { now: Date.now, git: fakeGit({ ignored: true }) });
  assert.match(
    await refusal(() => rest.preview({ url: `${api.origin}/v1/slow`, key: { kind: 'none' }, itemsPath: undefined })),
    /didn’t answer within 15 seconds/,
  );
});

test('add, list, refresh, edit and remove: the key stays in .env', realOnly, async (context) => {
  const api = await startApi(context);
  const projectPath = project({ envExample: true });
  let now = Date.UTC(2026, 11, 2, 9, 0, 0);
  const git = { ignored: false };
  const { rest, content, devRefreshes } = services(projectPath, api.port, { now: () => now, git: fakeGit(git) });
  const spec = parseRestSourceSpec({
    collection: 'products',
    url: `${api.origin}/v1/products`,
    itemsPath: 'data.items',
    key: { kind: 'bearer', env: 'STACKI_API_PRODUCTS' },
    idField: 'slug',
    fields: [
      { key: 'slug', path: ['slug'], kind: 'value', type: 'text' },
      { key: 'title', path: ['title'], kind: 'value', type: 'text' },
      { key: 'price', path: ['price'], kind: 'value', type: 'number' },
      { key: 'image', path: ['image'], kind: 'value', type: 'image' },
      { key: 'tags', path: ['tags'], kind: 'list', type: 'list' },
      { key: 'makerName', path: ['maker', 'name'], kind: 'value', type: 'text' },
      { key: 'makerMeta', path: ['maker', 'meta'], kind: 'json', type: 'json' },
    ],
    snapshot: 'save',
  });

  // 1. Review shows every file, the key only as a masked line; no planned text holds it.
  const plan = parseSourcePlan(await content.sourcePlan({ kind: 'add-rest', spec, key: 'typed' }));
  assert.equal(plan.kind, 'plan');
  assert.ok(plan.kind === 'plan');
  assert.deepEqual(
    plan.files.map((file) => `${file.action} ${file.path}`),
    ['change src/content.config.ts', 'create src/loaders/rest-json.ts', 'change .env.example', 'create src/data/products.snapshot.json', 'change .env'],
  );
  assert.equal(plan.files.find((file) => file.path === '.env')?.text, 'STACKI_API_PRODUCTS=••••••••\n');
  assert.equal(JSON.stringify(plan).includes(FIXTURE_KEY), false);

  // 2. Add writes what was reviewed, saves the key in .env, and warns that Git does not ignore .env.
  const written = await rest.add(spec, plan.revision, FIXTURE_KEY);
  assert.equal(written.envIgnore, 'not-ignored');
  assert.match(fs.readFileSync(path.join(projectPath, '.env'), 'utf8'), new RegExp(`^STACKI_API_PRODUCTS=${FIXTURE_KEY}$`, 'm'));
  // Windows keeps no POSIX mode bits (a file reads 0o666 unless read-only); the user profile's ACL is what keeps it
  // private there, as envSecrets.test.ts notes.
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.join(projectPath, '.env')).mode & 0o777, 0o600, 'a new .env is private');
  }
  assert.match(fs.readFileSync(path.join(projectPath, '.env.example'), 'utf8'), /^STACKI_API_PRODUCTS=$/m);
  const config = fs.readFileSync(path.join(projectPath, 'src/content.config.ts'), 'utf8');
  assert.match(config, /headers: \[\{ name: 'Authorization', env: 'STACKI_API_PRODUCTS', scheme: 'bearer' \}\]/);
  assert.match(config, /import \{ restLoader \} from '\.\/loaders\/rest-json';/);
  assert.match(config, /slug: z\.coerce\.string\(\),/);
  assert.match(config, /price: z\.coerce\.number\(\)\.optional\(\),/);
  const snapshot = parseRestSnapshot(fs.readFileSync(path.join(projectPath, 'src/data/products.snapshot.json'), 'utf8'));
  assert.deepEqual(
    snapshot?.rows.map((row) => row.id),
    ['mug', 'cup'],
  );
  assert.equal(snapshot?.skipped, 1);
  assert.deepEqual(devRefreshes, [now]);
  assertNoLeak(projectPath);

  // The AI panel's file list never offers .env or Stacki's cache (where the rows sit), only files a person writes.
  assert.equal(isMentionableFile('.env'), false);
  assert.equal(isMentionableFile('.stacki/preview/sources/products.json'), false);

  // 3. The table lists the rows read-only, with when they were fetched.
  const list = await content.documents('products');
  assert.deepEqual(list.documents.map((document) => document.title).sort(), ['Cup', 'Mug']);
  assert.equal(list.source?.kind, 'rest-api');
  assert.equal(list.source?.access.kind, 'read');
  assert.equal(list.source?.web?.fetchedAtMs, now);
  assert.equal(list.source?.web?.stale, false);
  await assert.rejects(content.create('products'), /read-only/);

  // 4. Refresh: rate-limited, updates the copies, then a failure keeps the rows and marks them stale.
  assert.match(await refusal(() => rest.refresh('products')), /just refreshed\. Try again in 30 seconds/);
  now += 31_000;
  api.products = (response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ data: { items: [{ slug: 'plate', title: 'Plate' }] } }));
  };
  const refreshed = await rest.refresh('products');
  assert.deepEqual(refreshed, { fetchedAtMs: now, rowCount: 1, skipped: 0 });
  assert.match(fs.readFileSync(path.join(projectPath, 'src/data/products.snapshot.json'), 'utf8'), /"plate"/);
  now += 31_000;
  api.products = (response) => {
    response.writeHead(500, { 'content-type': 'application/json' });
    response.end('{}');
  };
  assert.match(await refusal(() => rest.refresh('products')), /error \(500\)/);
  const stale = await content.documents('products');
  assert.equal(stale.source?.web?.stale, true);
  assert.equal(stale.documents.length, 1, 'the last good rows stay');

  // 5. Edit connection reads the source back, the key by name only; an edit keeps the saved key.
  const connection = await rest.connection('products');
  assert.equal(connection.keySaved, true);
  assert.deepEqual(connection.spec, spec);
  const edited = { ...spec, fields: spec.fields.filter((field) => field.key !== 'makerMeta'), snapshot: 'none' as const };
  const editPlan = parseSourcePlan(await content.sourcePlan({ kind: 'edit-rest', collection: 'products', spec: edited, key: 'saved' }));
  assert.ok(editPlan.kind === 'plan');
  assert.deepEqual(
    editPlan.files.map((file) => file.path),
    ['src/content.config.ts'],
  );
  api.products = (response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ data: { items: [{ slug: 'plate', title: 'Plate' }] } }));
  };
  await rest.edit('products', edited, editPlan.revision, undefined);
  assert.doesNotMatch(fs.readFileSync(path.join(projectPath, 'src/content.config.ts'), 'utf8'), /makerMeta|snapshot:/);
  assertNoLeak(projectPath);

  // 6. Remove: the key and the copy go only when asked; the config and the loader go.
  const removePlan = parseSourcePlan(await content.sourcePlan({ kind: 'remove-rest', collection: 'products', snapshot: 'delete', key: 'delete' }));
  assert.ok(removePlan.kind === 'plan');
  assert.deepEqual(
    removePlan.files.map((file) => `${file.action} ${file.path}`),
    ['change src/content.config.ts', 'remove src/loaders/rest-json.ts', 'change .env'],
  );
  assert.equal(removePlan.files.find((file) => file.path === '.env')?.text, 'STACKI_API_PRODUCTS=\n');
  await rest.remove('products', removePlan.revision, { snapshot: 'delete', key: 'delete' });
  assert.doesNotMatch(fs.readFileSync(path.join(projectPath, '.env'), 'utf8'), /STACKI_API_PRODUCTS/);
  assert.equal(fs.existsSync(path.join(projectPath, 'src/loaders/rest-json.ts')), false);
  assert.doesNotMatch(fs.readFileSync(path.join(projectPath, 'src/content.config.ts'), 'utf8'), /restLoader|products/);
  assertNoLeak(projectPath);
});

test('a reply that echoes the key is never saved; a tracked .env refuses the key', realOnly, async (context) => {
  const api = await startApi(context);
  const projectPath = project();
  const { rest, content } = services(projectPath, api.port, { now: Date.now, git: fakeGit({ ignored: true }) });
  const spec = parseRestSourceSpec({
    collection: 'echo',
    url: `${api.origin}/v1/echo`,
    itemsPath: '',
    key: { kind: 'header', name: 'X-API-Key', env: 'STACKI_API_ECHO' },
    idField: 'slug',
    fields: [
      { key: 'slug', path: ['slug'], kind: 'value', type: 'text' },
      { key: 'note', path: ['note'], kind: 'value', type: 'text' },
    ],
    snapshot: 'save',
  });
  const plan = parseSourcePlan(await content.sourcePlan({ kind: 'add-rest', spec, key: 'typed' }));
  assert.ok(plan.kind === 'plan');
  assert.match(await refusal(() => rest.add(spec, plan.revision, FIXTURE_KEY)), /contains the key itself/);
  assertNoLeak(projectPath);
  assert.equal(fs.existsSync(path.join(projectPath, 'src/data/echo.snapshot.json')), false);
  // .env tracked by Git: the key would be published, so it is not saved and nothing is added.
  const trackedPath = project();
  const tracked = services(trackedPath, api.port, {
    now: Date.now,
    git: async (_root, args) => {
      if (args[0] === 'ls-files') {
        return '.env';
      }
      throw Object.assign(new Error('no'), { code: 1 });
    },
  });
  const open = { ...spec, collection: 'open', url: `${api.origin}/v1/open`, snapshot: 'none' as const };
  const openPlan = parseSourcePlan(await tracked.content.sourcePlan({ kind: 'add-rest', spec: open, key: 'typed' }));
  assert.ok(openPlan.kind === 'plan');
  assert.match(await refusal(() => tracked.rest.add(open, openPlan.revision, FIXTURE_KEY)), /tracked by Git/);
  assert.equal(fs.existsSync(path.join(trackedPath, '.env')), false);
  assert.equal(fs.existsSync(path.join(trackedPath, 'src/loaders/rest-json.ts')), false);
});

test('a plan names its refusals: a taken name, a moved revision, a foreign loader file', realOnly, async (context) => {
  const api = await startApi(context);
  const projectPath = project();
  const { rest, content } = services(projectPath, api.port, { now: Date.now, git: fakeGit({ ignored: true }) });
  const spec = parseRestSourceSpec({
    collection: 'posts',
    url: `${api.origin}/v1/open`,
    itemsPath: '',
    key: { kind: 'none' },
    idField: 'slug',
    fields: [{ key: 'slug', path: ['slug'], kind: 'value', type: 'text' }],
    snapshot: 'none',
  });
  assert.deepEqual(parseSourcePlan(await content.sourcePlan({ kind: 'add-rest', spec, key: 'saved' })), {
    kind: 'refused',
    reason: 'name-taken',
    subject: 'posts',
  });
  const items = { ...spec, collection: 'items' };
  const plan = parseSourcePlan(await content.sourcePlan({ kind: 'add-rest', spec: items, key: 'saved' }));
  assert.ok(plan.kind === 'plan');
  fs.appendFileSync(path.join(projectPath, 'src/content.config.ts'), '// changed meanwhile\n');
  assert.match(await refusal(() => rest.add(items, plan.revision, undefined)), /changed/);
  fs.mkdirSync(path.join(projectPath, 'src/loaders'), { recursive: true });
  fs.writeFileSync(path.join(projectPath, 'src/loaders/rest-json.ts'), 'export const mine = 1;\n');
  assert.deepEqual(parseSourcePlan(await content.sourcePlan({ kind: 'add-rest', spec: items, key: 'saved' })), {
    kind: 'refused',
    reason: 'loader-foreign',
    subject: 'src/loaders/rest-json.ts',
  });
});

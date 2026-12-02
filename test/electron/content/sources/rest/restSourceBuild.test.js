// Goal: what Stacki writes for a REST API source builds with a real Astro, and the built site shows exactly the rows
// Stacki's table shows; the key reaches the API at build from `.env` by its name and never reaches the built site.
// When the API fails, the build keeps the last good rows: Astro's store from the last build (its `meta` says when),
// else the snapshot committed in the project; with neither it fails, naming the host only.
// Method: an HTTPS stand-in API on 127.0.0.1 with the test CA (NODE_EXTRA_CA_CERTS), reached at build under its
// public-looking name through a preload that answers that one name with 127.0.0.1 (the generated loader uses Node's
// own fetch; nothing else is touched). Stacki adds two sources through its services exactly as the dialog does (one
// with a Bearer key and a snapshot, one with no key and no copy), then `astro build` runs four times as the API's
// answers change. Astro 7 is Studio's install (linked); STACKI_ASTRO_NODE_MODULES names more (Astro 5 and 6 copies
// from the S0 spike), each run as its own project. Each project keeps Astro's cache in its own folder (cacheDir). No
// network: every request lands on the local server, which the test checks.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { repoPath } = require('../../../../helpers/sources.js');

process.env['STACKI_SAFE_FETCH_TEST_SEAMS'] = '1';
const { createTestSafeFetch } = require('#dist/electron/lib/safeFetch/safeFetchTesting.js');
const { readContentConfig, stopAllServices } = require('#dist/electron/content/contentConfig.js');
const { parseContentConfig } = require('#dist/electron/app/mainValidation.js');
const { astroRemoteService } = require('#dist/electron/content/astroRemoteService.js');
const { restSourceService } = require('#dist/electron/content/sources/rest/restSourceService.js');
const { parseSourcePlan } = require('#dist/shared/properties/cmsSources/csvSourceContract.js');
const { parseRestSourceSpec } = require('#dist/shared/properties/cmsSources/rest/restSourceContract.js');

const STUDIO_MODULES = repoPath('studio/node_modules');
const REAL = ['astro', 'rolldown'].every((name) => fs.existsSync(path.join(STUDIO_MODULES, name, 'package.json')));
const realOnly = REAL ? {} : { skip: 'studio/node_modules has no astro and rolldown (run npm --prefix studio ci)' };
const EXTRA = (process.env['STACKI_ASTRO_NODE_MODULES'] ?? '')
  .split(',')
  .map((folder) => folder.trim())
  .filter((folder) => folder !== '' && fs.existsSync(path.join(folder, 'astro', 'package.json')));
const CERTIFICATES = JSON.parse(fs.readFileSync(repoPath('test/fixtures/safeFetch/certificates.json'), 'utf8'));
const KEY = 'sk_build_9b2d_DO_NOT_LEAK';
const HOST = 'data.example.com';

const PAGE = `---
import { getCollection } from 'astro:content';
const products = (await getCollection('products')).map((entry: any) => ({ id: entry.id, data: entry.data }));
const open = (await getCollection('open')).map((entry: any) => entry.id);
---
<pre id="rows" set:html={JSON.stringify(products)} />
<pre id="open" set:html={JSON.stringify(open)} />
`;

// What the API answers, changed by the test between builds.
const api = { products: 'ok', open: 'ok', requests: [] };
const PRODUCTS = [
  { slug: 'mug', title: 'Mug', price: 12.5, tags: ['kitchen', 'gift'], maker: { name: 'Ann', meta: { since: 2019 } } },
  { slug: 'cup', title: 'Cup', price: '8', maker: { name: 'Bo' } },
  { title: 'No address' },
];
let server;
let port = 0;
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-rest-build-'));
const caFile = path.join(scratch, 'test-ca.pem');
const preload = path.join(scratch, 'resolve-test-host.cjs');
const projects = [];

test.before(async () => {
  fs.writeFileSync(caFile, CERTIFICATES.testCa);
  // The loader resolves the API's name with Node's own lookup: this preload answers that one name, nothing else.
  fs.writeFileSync(
    preload,
    `const dns = require('node:dns');
const lookup = dns.lookup;
dns.lookup = function (hostname, options, callback) {
  if (hostname === ${JSON.stringify(HOST)}) {
    const done = typeof options === 'function' ? options : callback;
    const all = typeof options === 'object' && options !== null && options.all;
    process.nextTick(() => (all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4)));
    return;
  }
  return lookup.apply(this, arguments);
};
`,
  );
  server = https.createServer({ cert: CERTIFICATES.leafCertificate, key: CERTIFICATES.leafKey }, (request, response) => {
    api.requests.push({ url: request.url, authorization: request.headers['authorization'] });
    const json = (status, body) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (request.url === '/v1/products') {
      if (request.headers['authorization'] !== `Bearer ${KEY}`) {
        json(401, { error: 'no key' });
      } else {
        json(api.products === 'ok' ? 200 : 503, api.products === 'ok' ? { data: { items: PRODUCTS } } : {});
      }
      return;
    }
    if (request.url === '/v1/open') {
      json(
        api.open === 'ok' ? 200 : 503,
        api.open === 'ok'
          ? [
              { id: 1, name: 'One' },
              { id: 2, name: 'Two' },
            ]
          : {},
      );
      return;
    }
    json(404, {});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

test.after(async () => {
  stopAllServices();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  for (const directory of [...projects, scratch]) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function project(modules) {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-rest-build-site-')));
  projects.push(directory);
  const files = {
    'package.json': JSON.stringify({ name: 'fixture', private: true, type: 'module' }),
    // Astro's cache in the project, never in a node_modules another project shares.
    'astro.config.mjs': "export default { cacheDir: './.astro-cache' };\n",
    'src/content.config.ts':
      "import { defineCollection } from 'astro:content';\nimport { glob } from 'astro/loaders';\nimport { z } from 'astro/zod';\n\nconst posts = defineCollection({\n\tloader: glob({ base: './src/content/posts', pattern: '**/*.md' }),\n\tschema: z.object({ title: z.string() }),\n});\n\nexport const collections = { posts };\n",
    'src/content/posts/hello.md': '---\ntitle: Hello\n---\nHi\n',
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

function servicesOf(projectPath) {
  const readConfig = async () => parseContentConfig(await readContentConfig(projectPath, { force: true }));
  const fetcher = createTestSafeFetch({
    resolve: async () => [{ address: '93.184.216.34', family: 4 }],
    dial: () => ({ host: '127.0.0.1', port }),
    ca: CERTIFICATES.testCa,
  });
  return {
    rest: restSourceService(projectPath, {
      collections: async () => (await readConfig()).collections ?? [],
      fetcher,
      git: async (_root, args) => {
        if (args[0] === 'check-ignore') {
          return '';
        }
        throw Object.assign(new Error('not tracked'), { code: 1 });
      },
      now: Date.now,
      devRefresh: undefined,
    }),
    content: astroRemoteService(projectPath, { readConfig, trash: async () => undefined }),
  };
}

async function add(services, spec, keyValue) {
  const parsed = parseRestSourceSpec(spec);
  const plan = parseSourcePlan(await services.content.sourcePlan({ kind: 'add-rest', spec: parsed, key: keyValue === undefined ? 'saved' : 'typed' }));
  assert.equal(plan.kind, 'plan', JSON.stringify(plan));
  await services.rest.add(parsed, plan.revision, keyValue);
}

// Astro runs as a child while this process keeps answering as the API: a synchronous spawn would block the server.
function astro(projectPath, command) {
  const manifest = JSON.parse(fs.readFileSync(path.join(projectPath, 'node_modules/astro/package.json'), 'utf8'));
  const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin.astro;
  const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', ELECTRON_RUN_AS_NODE: '1', NODE_EXTRA_CA_CERTS: caFile, NODE_OPTIONS: `--require ${preload}` };
  // The key reaches the build only through the project's .env, as on a person's machine.
  delete env['STACKI_API_PRODUCTS'];
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(projectPath, 'node_modules/astro', bin), command], { cwd: projectPath, env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    const timer = setTimeout(() => child.kill('SIGKILL'), 240_000);
    child.on('close', (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}

async function built(projectPath) {
  const result = await astro(projectPath, 'build');
  assert.equal(result.status, 0, `astro build passes:\n${result.stdout}\n${result.stderr}`);
  const html = fs.readFileSync(path.join(projectPath, 'dist/index.html'), 'utf8');
  const pre = (id) => JSON.parse((new RegExp(`<pre id="${id}">([\\s\\S]*?)</pre>`).exec(html)?.[1] ?? '[]').replaceAll('&quot;', '"'));
  return { rows: pre('rows'), open: pre('open'), output: `${result.stdout}\n${result.stderr}` };
}

function distHolds(projectPath, text) {
  const pending = [path.join(projectPath, 'dist')];
  for (let visited = 0; pending.length > 0 && visited < 10_000; visited += 1) {
    const folder = pending.pop();
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        pending.push(full);
      } else if (fs.readFileSync(full, 'utf8').includes(text)) {
        return true;
      }
    }
  }
  return false;
}

const majorOf = (projectPath) => Number(JSON.parse(fs.readFileSync(path.join(projectPath, 'node_modules/astro/package.json'), 'utf8')).version.split('.')[0]);

async function runOn(modules) {
  const projectPath = project(modules);
  const major = majorOf(projectPath);
  const services = servicesOf(projectPath);
  api.products = 'ok';
  api.open = 'ok';
  await add(
    services,
    {
      collection: 'products',
      url: `https://${HOST}:${port}/v1/products`,
      itemsPath: 'data.items',
      key: { kind: 'bearer', env: 'STACKI_API_PRODUCTS' },
      idField: 'slug',
      fields: [
        { key: 'slug', path: ['slug'], kind: 'value', type: 'text' },
        { key: 'title', path: ['title'], kind: 'value', type: 'text' },
        { key: 'price', path: ['price'], kind: 'value', type: 'number' },
        { key: 'tags', path: ['tags'], kind: 'list', type: 'list' },
        { key: 'makerName', path: ['maker', 'name'], kind: 'value', type: 'text' },
        { key: 'makerMeta', path: ['maker', 'meta'], kind: 'json', type: 'json' },
      ],
      snapshot: 'save',
    },
    KEY,
  );
  await add(
    services,
    {
      collection: 'open',
      url: `https://${HOST}:${port}/v1/open`,
      itemsPath: '',
      key: { kind: 'none' },
      idField: 'id',
      fields: [
        { key: 'id', path: ['id'], kind: 'value', type: 'number' },
        { key: 'name', path: ['name'], kind: 'value', type: 'text' },
      ],
      snapshot: 'none',
    },
    undefined,
  );
  const sync = await astro(projectPath, 'sync');
  assert.equal(sync.status, 0, `astro sync passes on Astro ${major}:\n${sync.stdout}\n${sync.stderr}`);

  // 1. The built page lists the rows Stacki's table lists, with the same values; the key never reaches the site.
  const first = await built(projectPath);
  const listed = await services.content.documents('products');
  assert.deepEqual(first.rows.map((row) => row.id).sort(), listed.documents.map((document) => document.title.toLowerCase()).sort());
  assert.deepEqual(
    first.rows.find((row) => row.id === 'mug')?.data,
    { slug: 'mug', title: 'Mug', price: 12.5, tags: ['kitchen', 'gift'], makerName: 'Ann', makerMeta: '{"since":2019}' },
    `Astro ${major} builds the fields Stacki maps`,
  );
  assert.equal(first.rows.find((row) => row.id === 'cup')?.data.price, 8, 'a number sent as text is a number on the page');
  assert.deepEqual(first.open.sort(), ['1', '2']);
  assert.match(first.output, /Left out 1 items/);
  assert.equal(distHolds(projectPath, KEY), false, `Astro ${major}: the built site never holds the key`);
  assert.equal(first.output.includes(KEY), false, 'the build log never holds the key');
  assert.ok(
    api.requests.some((request) => request.authorization === `Bearer ${KEY}`),
    'the key reached the API, read from .env by its name',
  );

  // 2. The API is down; Astro's store is warm: the rows stay, and the log says when they were fetched.
  api.products = 'down';
  api.open = 'down';
  const warm = await built(projectPath);
  assert.deepEqual(warm.rows.map((row) => row.id).sort(), ['cup', 'mug']);
  assert.deepEqual(warm.open.sort(), ['1', '2']);
  assert.match(warm.output, /Keeping the rows from \d{4}-\d{2}-\d{2}T.* \(data\.example\.com:\d+\)/);

  // 3. A clean build (no cache) with the products API down: the committed snapshot's rows.
  fs.rmSync(path.join(projectPath, '.astro-cache'), { recursive: true, force: true });
  fs.rmSync(path.join(projectPath, '.astro'), { recursive: true, force: true });
  api.open = 'ok';
  const fromCopy = await built(projectPath);
  assert.deepEqual(fromCopy.rows.map((row) => row.id).sort(), ['cup', 'mug']);
  assert.match(fromCopy.output, /Using the copy saved in src\/data\/products\.snapshot\.json/);

  // 4. A clean build and no data at all for a source: the build fails, naming the host, never the key.
  fs.rmSync(path.join(projectPath, '.astro-cache'), { recursive: true, force: true });
  fs.rmSync(path.join(projectPath, '.astro'), { recursive: true, force: true });
  api.open = 'down';
  const failed = await astro(projectPath, 'build');
  assert.notEqual(failed.status, 0, `Astro ${major}: with no data at all the build fails`);
  assert.match(`${failed.stdout}${failed.stderr}`, /No earlier rows to keep \(data\.example\.com:\d+\)/);
  assert.equal(`${failed.stdout}${failed.stderr}`.includes(KEY), false);
}

test('a REST source builds with Studio’s Astro (7), keeps last good rows, and never ships the key', { ...realOnly, timeout: 900_000 }, async () => {
  await runOn(undefined);
});

for (const modules of EXTRA) {
  test(`a REST source builds with ${modules}`, { timeout: 900_000 }, async () => {
    await runOn(modules);
  });
}

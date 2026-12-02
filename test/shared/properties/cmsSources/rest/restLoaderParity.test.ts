// Goal: the loader Stacki writes into a project (REST_LOADER_SOURCE) reads every reply exactly as Stacki's own
// reader does (restPick.ts): the same list, rows, ids, left-out and capped counts, the same depth refusals, the same
// prototype-key rules. It is strict TypeScript, states the same limits, carries the registry's descriptor and marker,
// and behaves as the plan says at build: https and the added host only (same-host redirects followed, another host
// refused, a key never sent there), key read by name inside load() (PUBLIC_ refused), JSON only, size bound, the last
// good rows kept (Astro's store, else the snapshot), and the build failing only with no data at all. No log line or
// error holds the key or the address's query.
// Method: the template is transpiled to CommonJS and run in this process with `import.meta.env` swapped for a test
// object; both readers run on a corpus of hand-written replies and on seeded random ones. load() runs against a fake
// LoaderContext (a Map store, a meta Map, a logger that records lines, the project root in a temp folder) and a
// stand-in fetch that answers from a table. The text is type-checked in strict mode against a declaration of the
// LoaderContext stage S0 recorded for Astro 5–7.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { REST_LOADER_SOURCE } from '#dist/shared/properties/cmsSources/rest/restLoaderSource.js';
import { REST_SOURCE_LIMITS } from '#dist/shared/properties/cmsSources/rest/restLimits.js';
import { itemsAt, jsonDepthOf, restRows, restSlugOf } from '#dist/shared/properties/cmsSources/rest/restPick.js';
import { snapshotText } from '#dist/shared/properties/cmsSources/rest/restSnapshot.js';
import { hasSourceMarker } from '#dist/shared/properties/cmsSources/loaderRecognition.js';
import { parseSourceConfig } from '#dist/shared/properties/cmsSources/sourceConfig.js';

type Field = { readonly key: string; readonly path: readonly string[]; readonly kind: 'value' | 'list' | 'json' };
interface Rows {
  readonly rows: readonly { readonly id: string; readonly data: Record<string, unknown> }[];
  readonly skipped: number;
  readonly capped: number;
}
interface Logged {
  readonly warn: string[];
  readonly info: string[];
}
interface FakeContext {
  readonly collection: string;
  readonly store: Map<string, { id: string; data: unknown; digest?: string }>;
  readonly meta: Map<string, string>;
  readonly logged: Logged;
}
interface LoaderModule {
  readonly restLoader: (options: Record<string, unknown>) => {
    readonly name: string;
    readonly source: unknown;
    readonly load: (context: unknown) => Promise<void>;
  };
  readonly restRows: (items: readonly unknown[], fields: readonly Field[], idField: string) => Rows;
  readonly itemsAt: (reply: unknown, itemsPath: string) => readonly unknown[] | undefined;
  readonly depthOf: (text: string) => number;
  readonly slugOf: (text: string) => string;
  readonly fetchRows: (options: Record<string, unknown>, fetcher: typeof fetch) => Promise<Rows>;
  readonly snapshotRows: (text: string) => Rows['rows'] | undefined;
}

const testEnv: Record<string, string> = {};
// The stand-in fetch every load() uses, set per test: the loader's own default is the global fetch.
let answer: (url: URL, init: RequestInit) => Response = () => new Response('[]', { headers: { 'content-type': 'application/json' } });
const seen: { url: string; headers: Record<string, string> }[] = [];

function isLoaderModule(value: unknown): value is LoaderModule {
  return (
    typeof value === 'object' &&
    value !== null &&
    ['restLoader', 'restRows', 'itemsAt', 'depthOf', 'slugOf', 'fetchRows', 'snapshotRows'].every((name) => typeof Reflect.get(value, name) === 'function')
  );
}

function loadTemplate(): LoaderModule {
  // import.meta.env only exists in Vite; the test swaps in an object it controls. Nothing else in the text changes.
  const text = REST_LOADER_SOURCE.replaceAll('import.meta.env', '__testEnv');
  const output = ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const factory: unknown = vm.runInThisContext(`(function (require, module, exports, __testEnv, fetch) {\n${output}\n})`, { filename: 'rest-json.js' });
  assert.ok(typeof factory === 'function');
  const module: { exports: unknown } = { exports: {} };
  const requireStub = (name: string): unknown => {
    assert.equal(name, 'node:fs/promises', 'the loader imports nothing but Node and Astro types');
    return fs.promises;
  };
  const fakeFetch = async (input: URL | string, init: RequestInit = {}) => {
    const url = new URL(String(input));
    seen.push({ url: url.href, headers: Object.fromEntries(Object.entries(init.headers ?? {})) });
    return answer(url, init);
  };
  Reflect.apply(factory, undefined, [requireStub, module, module.exports, testEnv, fakeFetch]);
  assert.ok(isLoaderModule(module.exports), 'the loader exports what content.config.ts and this test use');
  return module.exports;
}

const loader = loadTemplate();

const FIELDS: readonly Field[] = [
  { key: 'slug', path: ['slug'], kind: 'value' },
  { key: 'title', path: ['title'], kind: 'value' },
  { key: 'tags', path: ['tags'], kind: 'list' },
  { key: 'authorName', path: ['author', 'name'], kind: 'value' },
  { key: 'body', path: ['body'], kind: 'json' },
];

const CORPUS: readonly { readonly name: string; readonly text: string; readonly path: string }[] = [
  { name: 'root list', text: '[{"slug":"a","title":"A"},{"slug":"b"}]', path: '' },
  { name: 'nested list', text: '{"data":{"items":[{"slug":"Café Crème","author":{"name":"Ann"},"tags":["x",1,true]}]}}', path: 'data.items' },
  { name: 'missing and repeated ids', text: '[{"slug":"a"},{"title":"none"},{"slug":"A"},{"slug":null},{"slug":12}]', path: '' },
  { name: 'deeper data as text', text: '[{"slug":"a","body":{"blocks":[{"t":"p","c":"hi"}]}}]', path: '' },
  {
    name: 'prototype keys',
    text: '{"__proto__":[{"slug":"evil"}],"items":[{"slug":"a","__proto__":{"title":"x"},"constructor":{"name":"y"}}]}',
    path: 'items',
  },
  { name: 'unsafe path', text: '{"__proto__":[{"slug":"evil"}]}', path: '__proto__' },
  { name: 'wrong path', text: '{"data":[]}', path: 'nope' },
  { name: 'object not list', text: '{"data":{"slug":"a"}}', path: 'data' },
  {
    name: 'over-long values',
    text: `[{"slug":"a","title":"${'x'.repeat(REST_SOURCE_LIMITS.textCharsMax + 1)}","tags":[${Array.from({ length: 201 }, () => '1').join(',')}]}]`,
    path: '',
  },
  { name: 'non-plain list', text: '[{"slug":"a","tags":[{"x":1}]}]', path: '' },
  { name: 'numbers', text: '[{"slug":1.5,"title":0},{"slug":-2}]', path: '' },
];

function appRows(text: string, itemsPath: string): Rows | 'no-list' {
  const items = itemsAt(JSON.parse(text), itemsPath);
  return items === undefined ? 'no-list' : restRows(items, FIELDS, 'slug');
}

function loaderRows(text: string, itemsPath: string): Rows | 'no-list' {
  const items = loader.itemsAt(JSON.parse(text), itemsPath);
  return items === undefined ? 'no-list' : loader.restRows(items, FIELDS, 'slug');
}

for (const corpusCase of CORPUS) {
  test(`parity: ${corpusCase.name}`, () => {
    assert.deepEqual(loaderRows(corpusCase.text, corpusCase.path), appRows(corpusCase.text, corpusCase.path));
    assert.equal(loader.depthOf(corpusCase.text), jsonDepthOf(corpusCase.text));
  });
}

// A small seeded generator: the same replies on every run, so a failure names its case.
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

const RANDOM_LIMITS = { depthMax: 3 } as const;
// A reply's null, as JSON.parse makes it: data from a web address, not absence in Stacki's code.
const JSON_NULL: unknown = JSON.parse('null');

// A random JSON value, at most RANDOM_LIMITS.depthMax levels deep.
function randomValue(depth: number, random: () => number): unknown {
  const pick = random();
  if (depth >= RANDOM_LIMITS.depthMax || pick < 0.3) {
    return ['a', 'Ünïcödé', '', 'x y', 0, -1.5, 1e21, true, false, JSON_NULL][Math.floor(random() * 10)];
  }
  if (pick < 0.6) {
    return Array.from({ length: Math.floor(random() * 4) }, () => randomValue(depth + 1, random));
  }
  const keys = ['slug', 'title', 'tags', 'author', 'name', 'body', '__proto__', 'constructor', 'prototype', 'x'];
  return Object.fromEntries(
    Array.from({ length: Math.floor(random() * 5) }, () => [keys[Math.floor(random() * keys.length)] ?? 'x', randomValue(depth + 1, random)]),
  );
}

test('parity on seeded random replies', () => {
  const random = seeded(2026);
  for (let index = 0; index < 2_000; index += 1) {
    const items = Array.from({ length: Math.floor(random() * 8) }, () => randomValue(0, random));
    const text = JSON.stringify(random() < 0.5 ? items : { data: { items } });
    const itemsPath = text.startsWith('[') ? '' : 'data.items';
    assert.deepEqual(loaderRows(text, itemsPath), appRows(text, itemsPath), `case ${index}: ${text}`);
    assert.equal(loader.depthOf(text), jsonDepthOf(text));
  }
  for (const value of ['Crème brûlée', '  A  B ', 'ünï-CODE', '---', '日本語 テキスト', '123']) {
    assert.equal(loader.slugOf(value), restSlugOf(value));
  }
  assert.equal(Object.keys(Object.prototype).length, 0, 'no reply reached Object.prototype');
});

test('the item cap and the depth bound are the same numbers', () => {
  const items = Array.from({ length: REST_SOURCE_LIMITS.itemsMax + 3 }, (_, index) => ({ slug: `s${index}` }));
  const fromLoader = loader.restRows(items, FIELDS, 'slug');
  assert.equal(fromLoader.rows.length, REST_SOURCE_LIMITS.itemsMax);
  assert.equal(fromLoader.capped, 3);
  const limits = /const LIMITS = \{([\s\S]*?)\};/.exec(REST_LOADER_SOURCE)?.[1] ?? '';
  const stated = (name: string) => Number(new RegExp(`${name}: (\\d+)`).exec(limits)?.[1]);
  assert.equal(stated('bytesMax'), REST_SOURCE_LIMITS.bodyBytesMax);
  assert.equal(stated('itemsMax'), REST_SOURCE_LIMITS.itemsMax);
  assert.equal(stated('timeoutMs'), REST_SOURCE_LIMITS.requestTimeoutMs);
  assert.equal(stated('redirectsMax'), REST_SOURCE_LIMITS.redirectsMax);
  assert.equal(stated('depthMax'), REST_SOURCE_LIMITS.jsonDepthMax);
  assert.equal(stated('textCharsMax'), REST_SOURCE_LIMITS.textCharsMax);
  assert.equal(stated('listItemsMax'), REST_SOURCE_LIMITS.listItemsMax);
  assert.equal(stated('idCharsMax'), REST_SOURCE_LIMITS.idCharsMax);
});

test('the loader carries the registry descriptor and marker', () => {
  assert.equal(hasSourceMarker(REST_LOADER_SOURCE, 'rest-api'), true);
  const made = loader.restLoader({
    url: 'https://api.example.com/v1/items',
    itemsPath: 'data',
    idField: 'slug',
    fields: FIELDS,
    headers: [{ name: 'Authorization', env: 'STACKI_API_ITEMS', scheme: 'bearer' }],
    snapshot: 'src/data/items.snapshot.json',
  });
  assert.equal(made.name, 'stacki-rest');
  const parsed = parseSourceConfig(made.source);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.ok ? parsed.value : undefined, {
    kind: 'rest-api',
    url: 'https://api.example.com/v1/items',
    itemsPath: 'data',
    idField: 'slug',
    headers: [{ name: 'Authorization', env: 'STACKI_API_ITEMS', scheme: 'bearer' }],
    params: [],
    snapshot: 'src/data/items.snapshot.json',
  });
});

// --- load() at build -------------------------------------------------------------------------

const KEY = 'sk_test_c0ffee_DO_NOT_LEAK';

function fakeContext(root: string, collection = 'items'): FakeContext & Record<string, unknown> {
  const store = new Map<string, { id: string; data: unknown; digest?: string }>();
  const meta = new Map<string, string>();
  const logged: Logged = { warn: [], info: [] };
  return {
    collection,
    store,
    meta,
    logged,
    logger: { warn: (line: string) => logged.warn.push(line), info: (line: string) => logged.info.push(line), error: () => undefined, debug: () => undefined },
    config: { root: pathToFileURL(`${root}/`) },
    parseData: async ({ data }: { data: unknown }) => data,
    generateDigest: (data: unknown) => String(JSON.stringify(data).length),
  };
}

function astroStore(context: FakeContext) {
  return {
    clear: () => context.store.clear(),
    set: (entry: { id: string; data: unknown; digest?: string }) => {
      context.store.set(entry.id, entry);
      return true;
    },
    keys: () => [...context.store.keys()],
  };
}

function contextFor(root: string): { readonly fake: FakeContext; readonly context: unknown } {
  const fake = fakeContext(root);
  const context = {
    ...fake,
    store: astroStore(fake),
    meta: { get: (key: string) => fake.meta.get(key), set: (key: string, value: string) => fake.meta.set(key, value) },
  };
  return { fake, context };
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

const OPTIONS = {
  url: 'https://api.example.com/v1/items?lang=en',
  itemsPath: 'data',
  idField: 'slug',
  fields: FIELDS,
  params: [{ name: 'api_key', env: 'STACKI_API_ITEMS' }],
};

function noKeyIn(lines: readonly string[]): void {
  for (const line of lines) {
    assert.equal(line.includes(KEY), false, `a log line holds the key: ${line}`);
    assert.equal(line.includes('api_key'), false, `a log line holds the query: ${line}`);
    assert.equal(line.includes('lang=en'), false, `a log line holds the address's query: ${line}`);
  }
}

test('load(): fetches with the key from .env, by name, and stores the rows', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-rest-loader-'));
  testEnv['STACKI_API_ITEMS'] = KEY;
  seen.length = 0;
  answer = () => json({ data: [{ slug: 'a', title: 'A' }, { title: 'no id' }] });
  const { fake, context } = contextFor(root);
  await loader.restLoader(OPTIONS).load(context);
  assert.deepEqual([...fake.store.keys()], ['a']);
  assert.equal(seen[0]?.url, `https://api.example.com/v1/items?lang=en&api_key=${KEY}`);
  assert.equal(fake.meta.has('fetchedAt'), true);
  assert.match(fake.logged.warn.join('\n'), /Left out 1 items/);
  noKeyIn(fake.logged.warn);
  fs.rmSync(root, { recursive: true, force: true });
});

test('load(): a header key is sent only to the added host; another host is refused, the same host followed', async () => {
  testEnv['STACKI_API_ITEMS'] = KEY;
  const headerOptions = { ...OPTIONS, params: [], headers: [{ name: 'Authorization', env: 'STACKI_API_ITEMS', scheme: 'bearer' }] };
  seen.length = 0;
  answer = (url) =>
    url.hostname === 'api.example.com' ? new Response('', { status: 302, headers: { location: 'https://evil.example.net/steal' } }) : json({ data: [] });
  await assert.rejects(
    loader.fetchRows(headerOptions, (input, init) => Promise.resolve(answerFor(input, init))),
    /another site/,
  );
  assert.deepEqual(
    seen.map((each) => new URL(each.url).hostname),
    ['api.example.com'],
    'the other host is never asked',
  );
  seen.length = 0;
  answer = (url) => (url.pathname === '/v1/items' ? new Response('', { status: 301, headers: { location: '/v2/items' } }) : json({ data: [{ slug: 'z' }] }));
  const rows = await loader.fetchRows(headerOptions, (input, init) => Promise.resolve(answerFor(input, init)));
  assert.deepEqual(
    rows.rows.map((row) => row.id),
    ['z'],
  );
  assert.equal(seen[1]?.headers['Authorization'], `Bearer ${KEY}`, 'the key follows a same-host redirect');
  answer = () => new Response('', { status: 302, headers: { location: 'http://api.example.com/v1/items' } });
  await assert.rejects(
    loader.fetchRows(headerOptions, (input, init) => Promise.resolve(answerFor(input, init))),
    /another site/,
    'http is another site',
  );
});

function answerFor(input: unknown, init: RequestInit | undefined): Response {
  const url = new URL(String(input));
  seen.push({ url: url.href, headers: Object.fromEntries(Object.entries(init?.headers ?? {})) });
  return answer(url, init ?? {});
}

test('load(): replies that are not JSON data, too large or refused say so without the key', async () => {
  const fetcher = (input: URL | RequestInfo, init?: RequestInit) => Promise.resolve(answerFor(input, init));
  testEnv['STACKI_API_ITEMS'] = KEY;
  answer = () => new Response('<html></html>', { headers: { 'content-type': 'text/html' } });
  await assert.rejects(loader.fetchRows(OPTIONS, fetcher), /web page/);
  answer = () => json({ error: KEY }, 401);
  await assert.rejects(
    loader.fetchRows(OPTIONS, fetcher),
    (error: unknown) => error instanceof Error && /refused the key \(401\)/.test(error.message) && !error.message.includes(KEY),
  );
  answer = () => new Response('x', { headers: { 'content-type': 'application/json', 'content-length': String(REST_SOURCE_LIMITS.bodyBytesMax + 1) } });
  await assert.rejects(loader.fetchRows(OPTIONS, fetcher), /larger than 8 MB/);
  answer = () => new Response(new Uint8Array(REST_SOURCE_LIMITS.bodyBytesMax + 1).fill(32), { headers: { 'content-type': 'application/json' } });
  await assert.rejects(loader.fetchRows(OPTIONS, fetcher), /larger than 8 MB/, 'a body with no length is stopped while streaming');
  answer = () => json('['.repeat(70));
  await assert.rejects(loader.fetchRows(OPTIONS, fetcher), /no list of items|nested/);
  answer = () => new Response('['.repeat(REST_SOURCE_LIMITS.jsonDepthMax + 1), { headers: { 'content-type': 'application/json' } });
  await assert.rejects(loader.fetchRows(OPTIONS, fetcher), /nested more than 64/);
  answer = () => new Response('[{"slug":"a"}]', { headers: { 'content-type': 'text/plain' } });
  assert.equal((await loader.fetchRows({ ...OPTIONS, itemsPath: '' }, fetcher)).rows.length, 1, 'JSON sent as text/plain is read when it looks like JSON');
  await assert.rejects(loader.fetchRows({ ...OPTIONS, url: 'http://api.example.com/x' }, fetcher), /Only https/);
  await assert.rejects(loader.fetchRows({ ...OPTIONS, url: 'https://user:pass@api.example.com/x' }, fetcher), /Only https/);
});

test('load(): a missing or PUBLIC_ key falls back like an unreachable API, and is named, never shown', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-rest-loader-'));
  delete testEnv['STACKI_API_ITEMS'];
  const { context } = contextFor(root);
  await assert.rejects(loader.restLoader(OPTIONS).load(context), /STACKI_API_ITEMS is not set in \.env/);
  testEnv['PUBLIC_ITEMS'] = KEY;
  await assert.rejects(loader.restLoader({ ...OPTIONS, params: [{ name: 'k', env: 'PUBLIC_ITEMS' }] }).load(context), (error: unknown) => {
    return error instanceof Error && /PUBLIC_/.test(error.message) && !error.message.includes(KEY);
  });
  fs.rmSync(root, { recursive: true, force: true });
});

test('load(): keeps the last good rows (store, then snapshot), and fails only with no data at all', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-rest-loader-'));
  testEnv['STACKI_API_ITEMS'] = KEY;
  const failing = () => new Response('busy', { status: 503 });
  // 1. A warm store: the API is down, the rows stay, a warning names the host only.
  const warm = contextFor(root);
  answer = () => json({ data: [{ slug: 'kept' }] });
  await loader.restLoader(OPTIONS).load(warm.context);
  answer = failing;
  await loader.restLoader(OPTIONS).load(warm.context);
  assert.deepEqual([...warm.fake.store.keys()], ['kept']);
  assert.match(warm.fake.logged.warn.join('\n'), /Keeping the rows from .* \(api\.example\.com\)/);
  noKeyIn(warm.fake.logged.warn);
  // 2. A clean build with a snapshot: its rows.
  fs.mkdirSync(path.join(root, 'src/data'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'src/data/items.snapshot.json'),
    snapshotText({ fetchedAtMs: Date.UTC(2026, 0, 1), rows: [{ id: 'from-copy', data: { slug: 'from-copy', tags: ['a'] } }], skipped: 0, capped: 0 }),
  );
  const clean = contextFor(root);
  await loader.restLoader({ ...OPTIONS, snapshot: 'src/data/items.snapshot.json' }).load(clean.context);
  assert.deepEqual([...clean.fake.store.keys()], ['from-copy']);
  assert.match(clean.fake.logged.warn.join('\n'), /Using the copy saved in src\/data\/items\.snapshot\.json/);
  // 3. A clean build with no copy (or a copy that is not Stacki's): the build stops, naming the host only.
  fs.writeFileSync(path.join(root, 'src/data/bad.snapshot.json'), '{"items":[{"id":"x","data":{"__proto__":{}}}]}');
  for (const snapshot of [undefined, 'src/data/missing.snapshot.json', 'src/data/bad.snapshot.json']) {
    const empty = contextFor(root);
    const options = snapshot === undefined ? OPTIONS : { ...OPTIONS, snapshot };
    await assert.rejects(loader.restLoader(options).load(empty.context), (error: unknown) => {
      return error instanceof Error && /No earlier rows to keep \(api\.example\.com\)/.test(error.message) && !error.message.includes(KEY);
    });
  }
  fs.rmSync(root, { recursive: true, force: true });
});

test('the template is strict TypeScript against the LoaderContext Astro 5–7 share', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-rest-loader-types-'));
  try {
    const loaderFile = path.join(folder, 'rest-json.ts');
    fs.writeFileSync(loaderFile, REST_LOADER_SOURCE);
    fs.writeFileSync(
      path.join(folder, 'astro.d.ts'),
      "declare module 'astro/loaders' {\n" +
        '  export interface DataStore { set(entry: { id: string; data: Record<string, unknown>; digest?: string }): boolean; clear(): void; keys(): string[] }\n' +
        '  export interface MetaStore { get(key: string): string | undefined; set(key: string, value: string): void }\n' +
        '  export interface LoaderContext { collection: string; store: DataStore; meta: MetaStore; logger: { warn(message: string): void; info(message: string): void }; config: { root: URL }; parseData<T extends Record<string, unknown>>(props: { id: string; data: T }): Promise<T>; generateDigest(data: Record<string, unknown> | string): string }\n' +
        '  export interface Loader { name: string; load: (context: LoaderContext) => Promise<void> }\n' +
        '}\n' +
        "declare module 'node:fs/promises' { export function readFile(path: URL, encoding: 'utf8'): Promise<string> }\n" +
        // Astro's client types: import.meta.env is Vite's ImportMetaEnv, an index of unknown values.
        'interface ImportMetaEnv { readonly [key: string]: unknown }\ninterface ImportMeta { readonly env: ImportMetaEnv }\n',
    );
    const program = ts.createProgram([loaderFile, path.join(folder, 'astro.d.ts')], {
      strict: true,
      noUncheckedIndexedAccess: true,
      exactOptionalPropertyTypes: true,
      noImplicitReturns: true,
      noUnusedLocals: true,
      noUnusedParameters: true,
      verbatimModuleSyntax: true,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ES2022,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      types: [],
      noEmit: true,
    });
    const diagnostics = ts.getPreEmitDiagnostics(program).map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    assert.deepEqual(diagnostics, []);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

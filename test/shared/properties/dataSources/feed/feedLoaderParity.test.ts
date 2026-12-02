// Goal: the loader file Stacki writes into a site (src/loaders/stacki-feed.ts) reads every feed exactly as Stacki's
// own reader does, is the generated text of the current core files, type-checks in strict mode against Astro's
// loader types, stays under its size bound, carries the marker and descriptor Stacki recognises it by, and at build
// time keeps the last good posts, falls back to the snapshot, and fails only when it has neither, naming the host and
// never the full address.
// Method: `node scripts/build/feedLoader.mts --check` proves the generated module is fresh. The text is transpiled with
// the TypeScript compiler and run as a CommonJS module whose `fetch`, `AbortSignal` and `node:fs/promises` are stand-ins,
// so no network or disk is touched. Both readers run on the corpus and on seeded random text and must agree field for
// field. The loader's load() then runs against a fake Astro context (store, meta, logger, parseData) through each
// outcome: fresh, unchanged (304), redirected on and off its host, a web page, oversize, unreachable with posts kept,
// unreachable with a snapshot, and unreachable with nothing.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { FEED_LOADER_LIMITS, FEED_LOADER_PATH, FEED_LOADER_TEXT } from '#dist/shared/properties/dataSources/feed/feedLoaderFile.js';
import { readFeed } from '#dist/shared/properties/dataSources/feed/feedRead.js';
import { hasSourceMarker } from '#dist/shared/properties/cmsSources/loaderRecognition.js';
import { parseSourceConfig } from '#dist/shared/properties/cmsSources/sourceConfig.js';
import { FEED_CORPUS, randomFeedText, randomValidFeed, seededRandom } from '../../../../helpers/feedCorpus.ts';

type ReadOptions = { readonly base: string | undefined; readonly idFrom: 'link' | 'guid' | 'title' };

interface StoredEntry {
  readonly id: string;
  readonly data: Record<string, unknown>;
}

interface FakeContext {
  readonly store: {
    readonly keys: () => string[];
    readonly clear: () => void;
    readonly set: (entry: { readonly id: string; readonly data: Record<string, unknown>; readonly digest: string }) => boolean;
    readonly entries: Map<string, StoredEntry>;
  };
  readonly meta: Map<string, string>;
  readonly logger: { readonly info: (message: string) => void; readonly warn: (message: string) => void; readonly logged: string[] };
  readonly parseData: (entry: { readonly id: string; readonly data: Record<string, unknown> }) => Promise<Record<string, unknown>>;
  readonly generateDigest: (data: unknown) => string;
  readonly config: { readonly root: URL };
}

interface LoaderModule {
  readonly readFeed: (bytes: Uint8Array, options: ReadOptions) => unknown;
  readonly feedLoader: (options: { readonly url: string; readonly itemsMax?: number; readonly idFrom?: string; readonly snapshot?: string }) => {
    readonly name: string;
    readonly source: unknown;
    readonly load: (context: FakeContext) => Promise<void>;
  };
}

type FakeFetch = (url: URL, init: { readonly headers: Record<string, string>; readonly redirect: string }) => Promise<Response>;

// The network and disk the loader sees in a test: set per case.
let respond: FakeFetch = () => Promise.reject(new Error('no network in tests'));
const files = new Map<string, string>();

type ModuleFactory = (require: (name: string) => unknown, module: { exports: unknown }, exports: unknown, fetch: FakeFetch, AbortSignal: unknown) => void;

function isModuleFactory(value: unknown): value is ModuleFactory {
  return typeof value === 'function';
}

function isLoaderModule(value: unknown): value is LoaderModule {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'readFeed') === 'function' &&
    typeof Reflect.get(value, 'feedLoader') === 'function'
  );
}

function loadTemplate(): LoaderModule {
  const output = ts.transpileModule(FEED_LOADER_TEXT, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const factory: unknown = vm.runInThisContext(`(function (require, module, exports, fetch, AbortSignal) {\n${output}\n})`, { filename: 'stacki-feed.js' });
  assert.ok(isModuleFactory(factory));
  const module: { exports: unknown } = { exports: {} };
  const requireStub = (name: string): unknown => {
    assert.equal(name, 'node:fs/promises', 'the loader imports nothing at run time but Node’s file reading (its Astro import is a type)');
    return {
      readFile: (url: URL) => {
        const text = files.get(url.href);
        return text === undefined ? Promise.reject(new Error('ENOENT')) : Promise.resolve(text);
      },
    };
  };
  factory(requireStub, module, module.exports, (url, init) => respond(url, init), { timeout: () => new AbortController().signal });
  assert.ok(isLoaderModule(module.exports));
  return module.exports;
}

const loader = loadTemplate();
const encoder = new TextEncoder();

test('the generated module is fresh: it is exactly the current core files and loader', () => {
  const check = spawnSync(process.execPath, ['scripts/build/feedLoader.mts', '--check'], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
});

test('the loader text has its marker, its path, and stays under its size bound', () => {
  assert.equal(FEED_LOADER_PATH, 'src/loaders/stacki-feed.ts');
  assert.ok(hasSourceMarker(FEED_LOADER_TEXT, 'rss-feed'));
  assert.ok(FEED_LOADER_TEXT.length <= FEED_LOADER_LIMITS.sourceBytesMax, `${FEED_LOADER_TEXT.length} bytes`);
  assert.ok(!FEED_LOADER_TEXT.includes("from '../"), 'no import reaches outside the loader file');
  assert.ok(!/console\.(log|info)/.test(FEED_LOADER_TEXT), 'the loader logs only through Astro');
});

test('the loader text type-checks in strict mode against Astro loader types', () => {
  const declarations = `
    declare module 'astro/loaders' {
      export interface LoaderContext {
        collection: string;
        store: { keys(): string[]; clear(): void; set(entry: { id: string; data: Record<string, unknown>; digest?: string | number }): boolean };
        meta: { get(key: string): string | undefined; set(key: string, value: string): void };
        logger: { info(message: string): void; warn(message: string): void };
        config: { root: URL };
        parseData<T extends Record<string, unknown>>(props: { id: string; data: T }): Promise<T>;
        generateDigest(data: Record<string, unknown> | string): string;
      }
    }
    declare module 'node:fs/promises' { export function readFile(path: URL, encoding: 'utf8'): Promise<string>; }
  `;
  const files = new Map([
    ['/stacki-feed.ts', FEED_LOADER_TEXT],
    ['/astro.d.ts', declarations],
  ]);
  const options: ts.CompilerOptions = {
    strict: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    noImplicitReturns: true,
    verbatimModuleSyntax: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
    noEmit: true,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const read = host.readFile.bind(host);
  host.readFile = (name) => files.get(name) ?? read(name);
  const exists = host.fileExists.bind(host);
  host.fileExists = (name) => files.has(name) || exists(name);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (name, language) => {
    const text = files.get(name);
    return text === undefined ? getSourceFile(name, language) : ts.createSourceFile(name, text, language);
  };
  const program = ts.createProgram(['/stacki-feed.ts', '/astro.d.ts'], options, host);
  const problems = ts.getPreEmitDiagnostics(program).map((each) => ts.flattenDiagnosticMessageText(each.messageText, '\n'));
  assert.deepEqual(problems, []);
});

for (const each of FEED_CORPUS) {
  test(`parity: ${each.name}`, () => {
    const options: ReadOptions = { base: 'https://feed.example.com/feed.xml', idFrom: 'link' };
    assert.deepEqual(loader.readFeed(each.bytes, options), readFeed(each.bytes, options));
  });
}

test('parity on seeded random text and random valid feeds, every address source', () => {
  const random = seededRandom(7);
  const sources = ['link', 'guid', 'title'] as const;
  for (let run = 0; run < 2000; run += 1) {
    const text = run % 4 === 0 ? randomValidFeed(random) : randomFeedText(50, random);
    const options: ReadOptions = { base: undefined, idFrom: sources[run % 3] ?? 'link' };
    const bytes = encoder.encode(text);
    assert.deepEqual(loader.readFeed(bytes, options), readFeed(bytes, options), JSON.stringify(text));
  }
});

// --- load() at build time ------------------------------------------------------------------

const FEED = `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title>
<item><title>One</title><link>https://feed.example.com/one</link><description>&lt;p&gt;Hi&lt;/p&gt;</description></item>
<item><title>Two</title><link>https://feed.example.com/two</link></item>
<item><title>Three</title><link>https://feed.example.com/three</link></item></channel></rss>`;

function fakeContext(stored: readonly StoredEntry[] = []): FakeContext {
  const entries = new Map(stored.map((entry) => [entry.id, entry]));
  const logged: string[] = [];
  return {
    store: {
      keys: () => [...entries.keys()],
      clear: () => entries.clear(),
      set: (entry) => {
        entries.set(entry.id, { id: entry.id, data: entry.data });
        return true;
      },
      entries,
    },
    meta: new Map(),
    logger: { info: (message) => logged.push(`info: ${message}`), warn: (message) => logged.push(`warn: ${message}`), logged },
    parseData: (entry) => Promise.resolve(entry.data),
    generateDigest: (data) => JSON.stringify(data).length.toString(16),
    config: { root: new URL('file:///site/') },
  };
}

function reply(status: number, body: string, headers: Record<string, string> = { 'content-type': 'application/rss+xml' }): Promise<Response> {
  return Promise.resolve(new Response(status === 304 || (status >= 300 && status < 400) ? undefined : body, { status, headers }));
}

const SECRET_URL = 'https://feed.example.com/feed.xml?token=s3cret';

test('load: a fresh feed becomes entries, capped, with ids from the chosen source and meta for the next build', async () => {
  respond = () => reply(200, FEED, { 'content-type': 'application/rss+xml; charset=utf-8', etag: '"v1"' });
  const context = fakeContext();
  const instance = loader.feedLoader({ url: SECRET_URL, itemsMax: 2, idFrom: 'link', snapshot: 'src/data/news.snapshot.json' });
  assert.equal(instance.name, 'stacki-feed');
  const config = parseSourceConfig(JSON.parse(JSON.stringify(instance.source)));
  assert.deepEqual(config, { ok: true, value: { kind: 'rss-feed', url: SECRET_URL, itemsMax: 2, idFrom: 'link', snapshot: 'src/data/news.snapshot.json' } });
  await instance.load(context);
  assert.deepEqual([...context.store.entries.keys()], ['one', 'two']);
  assert.deepEqual(context.store.entries.get('one')?.data, { title: 'One', link: 'https://feed.example.com/one', summary: 'Hi', categories: [] });
  assert.equal(context.meta.get('etag'), '"v1"');
});

test('load: 304 keeps the entries; the conditional headers are sent only when entries are kept', async () => {
  const seen: Record<string, string>[] = [];
  respond = (_url, init) => {
    seen.push(init.headers);
    return reply(304, '');
  };
  const context = fakeContext([{ id: 'kept', data: { title: 'Kept' } }]);
  context.meta.set('etag', '"v1"');
  await loader.feedLoader({ url: SECRET_URL }).load(context);
  assert.deepEqual([...context.store.entries.keys()], ['kept']);
  assert.equal(seen[0]?.['if-none-match'], '"v1"');
  assert.match(context.logger.logged.join('\n'), /feed\.example\.com has not changed/);
});

test('load: a redirect on the same host is followed; one to another host or to http is not', async () => {
  respond = (url) => (url.pathname === '/feed.xml' ? reply(301, '', { location: '/moved.xml' }) : reply(200, FEED));
  const same = fakeContext();
  await loader.feedLoader({ url: SECRET_URL }).load(same);
  assert.equal(same.store.entries.size, 3);
  for (const location of ['https://elsewhere.example/feed.xml', 'http://feed.example.com/feed.xml']) {
    respond = () => reply(302, '', { location });
    await assert.rejects(loader.feedLoader({ url: SECRET_URL }).load(fakeContext()), /moved to another address/);
  }
});

test('load: a web page, a failing status and an oversize body are refused, naming the host only', async () => {
  const cases: readonly [FakeFetch, RegExp][] = [
    [() => reply(200, '<html></html>', { 'content-type': 'text/html; charset=utf-8' }), /web page, not a feed/],
    [() => reply(500, 'oops'), /answered 500/],
    [() => reply(200, 'x', { 'content-type': 'application/rss+xml', 'content-length': String(6 * 1024 * 1024) }), /larger than 5 MB/],
    [() => reply(200, '<rss><channel>'), /not well-formed XML/],
    [() => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })), /could not be reached \(ENOTFOUND\)/],
  ];
  for (const [fetcher, message] of cases) {
    respond = fetcher;
    const failure = await loader
      .feedLoader({ url: SECRET_URL })
      .load(fakeContext())
      .then(
        () => 'loaded',
        (error: unknown) => String(error),
      );
    assert.match(failure, message);
    assert.match(failure, /feed\.example\.com/);
    assert.doesNotMatch(failure, /s3cret|token|feed\.xml/, 'the error names the host, never the path or query');
  }
});

test('load: unreachable keeps the last good posts, then falls back to the snapshot, then fails', async () => {
  respond = () => Promise.reject(new Error('connect ETIMEDOUT'));
  const kept = fakeContext([{ id: 'old', data: { title: 'Old' } }]);
  await loader.feedLoader({ url: SECRET_URL, snapshot: 'src/data/news.snapshot.json' }).load(kept);
  assert.deepEqual([...kept.store.entries.keys()], ['old']);
  assert.match(kept.logger.logged.join('\n'), /Keeping the posts from the last build/);

  files.set(
    'file:///site/src/data/news.snapshot.json',
    JSON.stringify({ stacki: 1, kind: 'rss-feed', items: [{ id: 'snap', title: 'From the snapshot', categories: [] }] }),
  );
  const cold = fakeContext();
  await loader.feedLoader({ url: SECRET_URL, snapshot: 'src/data/news.snapshot.json' }).load(cold);
  assert.deepEqual([...cold.store.entries.keys()], ['snap']);
  assert.equal(cold.store.entries.get('snap')?.data['title'], 'From the snapshot');
  assert.match(cold.logger.logged.join('\n'), /Using the saved snapshot/);

  files.set('file:///site/src/data/bad.snapshot.json', JSON.stringify({ items: [{ id: '../escape', title: 'x' }] }));
  await assert.rejects(
    loader.feedLoader({ url: SECRET_URL, snapshot: 'src/data/bad.snapshot.json' }).load(fakeContext()),
    /Could not update the feed at feed\.example\.com/,
  );
  await assert.rejects(loader.feedLoader({ url: SECRET_URL }).load(fakeContext()), /Could not update the feed at feed\.example\.com/);
});

test('the loader refuses a feed address that is not https', () => {
  for (const url of ['http://feed.example.com/feed.xml', 'https://user:pw@feed.example.com/feed.xml', 'ftp://feed.example.com/x']) {
    assert.throws(() => loader.feedLoader({ url }), /must start with https/);
  }
});

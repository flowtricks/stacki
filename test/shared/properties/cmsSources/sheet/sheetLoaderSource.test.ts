// Goal: the loader Stacki writes for a sheet source (SHEET_LOADER_SOURCE) keeps its own guard and the "keep last good"
// rule without Stacki: https only, no credentials, redirects only to the hosts the link allows (Google's download
// hosts for a Google link, the same host otherwise), at most 3, an 8 MB body cap counted while streaming, a 15 s
// deadline, a Google sign-in page read as "not shared"; on a failed fetch it keeps the rows Astro kept, else reads the
// saved copy, else fails naming only the host; a schema mismatch is never hidden. It is strict TypeScript against the
// real Astro types, opens with its marker, carries the descriptor Stacki recognises, and states the same limits as
// Stacki's own fetch.
// Method: the template and the CSV loader it imports are transpiled with the TypeScript compiler and run as CommonJS
// with a scripted `fetch` (replies built per test, every request recorded) and an in-memory Astro loader context
// (store, meta, logger, parseData, config.root). No network. The type check compiles both files against the Astro
// in studio/node_modules and Node's own types.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { test } from 'node:test';
import ts from 'typescript';
import { SHEET_LOADER_SOURCE } from '#dist/shared/properties/cmsSources/sheet/sheetLoaderSource.js';
import { CSV_LOADER_SOURCE } from '#dist/shared/properties/dataSources/csv/csvLoaderSource.js';
import { hasSourceMarker } from '#dist/shared/properties/cmsSources/loaderRecognition.js';
import { parseSourceConfig } from '#dist/shared/properties/cmsSources/sourceConfig.js';
import { SOURCE_LOADER_NAMES } from '#dist/shared/properties/cmsSources/sourceKinds.js';
import { SHEET_FETCH_LIMITS } from '#dist/electron/content/sources/sheet/sheetFetch.js';

const SHEET_URL = 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd/export?format=csv&gid=0';
const CSV_URL = 'https://data.example.com/team.csv';
const ROWS = 'slug,name\nanna,Anna\nben,Ben\n';

// --- the scripted network ----------------------------------------------------------------------

type Reply = (url: URL, init: { readonly headers: Readonly<Record<string, string>>; readonly signal: AbortSignal }) => Promise<Response> | Response;
let replies: Reply[] = [];
const requests: { readonly url: string; readonly headers: Readonly<Record<string, string>>; readonly redirect: string | undefined }[] = [];

function scriptedFetch(
  input: URL | string,
  init: { readonly redirect?: string; readonly signal: AbortSignal; readonly headers: Record<string, string> },
): Promise<Response> {
  const url = new URL(String(input));
  requests.push({ url: url.toString(), headers: init.headers, redirect: init.redirect });
  const reply = replies.shift();
  assert.ok(reply !== undefined, `an unexpected request to ${url.hostname}`);
  return Promise.resolve(reply(url, init));
}

const csv =
  (text: string, headers: Record<string, string> = {}) =>
  () =>
    new Response(text, { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8', ...headers } });
const redirect =
  (location: string, status = 307) =>
  () =>
    new Response(undefined, { status, headers: { location } });

// --- the template as a module --------------------------------------------------------------------

interface SheetModule {
  readonly sheetLoader: (options: Readonly<Record<string, unknown>>) => {
    readonly name: string;
    readonly source: unknown;
    readonly load: (context: FakeContext) => Promise<void>;
  };
  readonly refusedHop: (hop: URL, link: URL) => string | undefined;
  readonly hostAllowed: (host: string, linkHost: string) => boolean;
  readonly fetchSheet: (link: string, etag: string | undefined) => Promise<{ readonly text: string; readonly etag: string | undefined } | undefined>;
}

type ModuleFactory = (require: (name: string) => unknown, module: { exports: unknown }, exports: unknown) => void;

// The transpiled text is code this test compiled itself; these guards are where its shape is taken on trust.
function isModuleFactory(value: unknown): value is ModuleFactory {
  return typeof value === 'function';
}

function isSheetModule(value: unknown): value is SheetModule {
  return ['sheetLoader', 'refusedHop', 'hostAllowed', 'fetchSheet'].every((name) => typeof Reflect.get(Object(value), name) === 'function');
}

function compiled(source: string, filename: string, context: vm.Context, requireStub: (name: string) => unknown): unknown {
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const factory: unknown = vm.runInContext(`(function (require, module, exports) {\n${output}\n})`, context, { filename });
  assert.ok(isModuleFactory(factory));
  const module: { exports: unknown } = { exports: {} };
  factory(requireStub, module, module.exports);
  return module.exports;
}

function loadTemplate(): SheetModule {
  // The loaders run with this test's globals, except fetch: every request goes to the script above.
  const context = vm.createContext({ ...globalThis, fetch: scriptedFetch, URL, Response, TextDecoder, AbortController, setTimeout, clearTimeout, console });
  const zod = { z: { string: () => ({ regex: () => ({ transform: () => ({}) }), transform: () => ({}) }) } };
  const tableFile = compiled(CSV_LOADER_SOURCE, 'table-file.js', context, (name) => {
    if (name === 'astro/zod') {
      return zod;
    }
    assert.equal(name, 'astro/loaders');
    return { file: () => ({ name: 'file-loader', load: async () => undefined }) };
  });
  const sheet = compiled(SHEET_LOADER_SOURCE, 'sheet-link.js', context, (name) => {
    if (name === 'node:fs') {
      return fs;
    }
    assert.equal(name, './table-file', 'the sheet loader imports nothing but Node, Astro types and the table-file loader');
    return tableFile;
  });
  assert.ok(isSheetModule(sheet));
  return sheet;
}

const loader = loadTemplate();

// --- an in-memory loader context ------------------------------------------------------------------

interface FakeContext {
  readonly store: {
    keys(): string[];
    clear(): void;
    set(entry: { id: string; data: Record<string, unknown>; digest: string }): boolean;
    values(): { id: string; data: Record<string, unknown> }[];
  };
  readonly meta: { get(key: string): string | undefined; set(key: string, value: string): void; has(key: string): boolean; delete(key: string): void };
  readonly logger: { info(message: string): void; warn(message: string): void };
  readonly logs: string[];
  readonly config: { readonly root: URL };
  parseData(props: { id: string; data: Record<string, unknown> }): Promise<Record<string, unknown>>;
  generateDigest(data: Record<string, unknown> | string): string;
}

function fakeContext(root: string, options: { readonly schemaFields?: readonly string[] } = {}): FakeContext {
  const entries = new Map<string, { id: string; data: Record<string, unknown> }>();
  const meta = new Map<string, string>();
  const logs: string[] = [];
  return {
    store: {
      keys: () => [...entries.keys()],
      clear: () => entries.clear(),
      set: (entry) => {
        entries.set(entry.id, { id: entry.id, data: entry.data });
        return true;
      },
      values: () => [...entries.values()],
    },
    meta: { get: (key) => meta.get(key), set: (key, value) => meta.set(key, value), has: (key) => meta.has(key), delete: (key) => meta.delete(key) },
    logger: { info: (message) => logs.push(`info: ${message}`), warn: (message) => logs.push(`warn: ${message}`) },
    logs,
    config: { root: new URL(`file://${root}/`) },
    // A schema of plain fields: a row with a field it does not know fails, as zod's strict object would in a mismatch.
    parseData: async ({ id, data }) => {
      const known = options.schemaFields;
      if (known !== undefined && Object.keys(data).some((key) => !known.includes(key))) {
        throw new Error(`InvalidContentEntryDataError: ${id} does not match the collection schema.`);
      }
      return data;
    },
    generateDigest: (data) => JSON.stringify(data),
  };
}

function withRoot(run: (root: string) => Promise<void>): () => Promise<void> {
  return async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-sheet-loader-')));
    replies = [];
    requests.length = 0;
    try {
      await run(root);
      assert.deepEqual(replies, [], 'every scripted reply was asked for');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  };
}

const ids = (context: FakeContext) => context.store.values().map((entry) => entry.id);
// Values made inside the loader's context have that context's prototypes: compared as plain data.
const plain = (value: unknown): unknown => {
  const copy: unknown = JSON.parse(JSON.stringify(value));
  return copy;
};
const messageOf = (error: unknown): string => String(Reflect.get(Object(error), 'message'));

// --- the guard -------------------------------------------------------------------------------------

test('the guard: https only, no credentials, and only the hosts the link allows', () => {
  const google = new URL(SHEET_URL);
  const plain = new URL(CSV_URL);
  assert.equal(loader.refusedHop(google, google), undefined);
  assert.equal(loader.refusedHop(new URL('https://doc-0s-sheets.googleusercontent.com/export/x'), google), undefined);
  assert.equal(loader.refusedHop(plain, plain), undefined);
  assert.match(loader.refusedHop(new URL('http://docs.google.com/spreadsheets'), google) ?? '', /Only https/);
  assert.match(loader.refusedHop(new URL('https://user:pass@data.example.com/a.csv'), plain) ?? '', /user name or password/);
  // A Google link never lands on Google's sign-in, nor anywhere else; a plain link never leaves its host.
  for (const [hop, link] of [
    ['https://accounts.google.com/ServiceLogin', google],
    ['https://googleusercontent.com.attacker.net/x', google],
    ['https://attacker.net/x', google],
    ['https://cdn.example.com/a.csv', plain],
    ['https://doc-0s-sheets.googleusercontent.com/export/x', plain],
  ] as const) {
    assert.match(loader.refusedHop(new URL(hop), link) ?? '', /moved to/, `${hop} from ${link.hostname}`);
  }
  assert.equal(loader.hostAllowed('docs.google.com', 'docs.google.com'), true);
  assert.equal(loader.hostAllowed('evilgoogleusercontent.com', 'docs.google.com'), false);
});

test(
  'a Google export that redirects to Google’s download host is read, with no cookie or credential sent',
  withRoot(async (root) => {
    replies = [redirect('https://doc-0s-sheets.googleusercontent.com/export/abc?format=csv'), csv(ROWS, { etag: '"v1"' })];
    const context = fakeContext(root);
    await loader.sheetLoader({ url: SHEET_URL, idColumn: 'slug' }).load(context);
    assert.deepEqual(ids(context), ['anna', 'ben']);
    assert.deepEqual(plain(context.store.values()[0]?.data), { slug: 'anna', name: 'Anna' });
    assert.equal(context.meta.get('etag'), '"v1"');
    assert.deepEqual(
      requests.map((request) => new URL(request.url).hostname),
      ['docs.google.com', 'doc-0s-sheets.googleusercontent.com'],
    );
    for (const request of requests) {
      assert.equal(request.redirect, 'manual', 'redirects are followed by hand');
      assert.deepEqual(plain(Object.keys(request.headers)), ['accept'], 'nothing but Accept is sent on a first fetch');
    }
  }),
);

test(
  'a redirect to Google’s sign-in, a 401 or an HTML page from Google all say the sheet is not shared',
  withRoot(async (root) => {
    for (const reply of [
      redirect('https://accounts.google.com/ServiceLogin?continue=x'),
      () => new Response('<html>Sign in</html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }),
      () => new Response('', { status: 401 }),
    ]) {
      replies = [reply];
      await assert.rejects(loader.sheetLoader({ url: SHEET_URL, idColumn: 'slug' }).load(fakeContext(root)), (error: unknown) => {
        const message = messageOf(error);
        assert.match(message, /docs\.google\.com/);
        assert.match(message, /isn't shared|moved to accounts\.google\.com/);
        assert.doesNotMatch(message, /export|gid|spreadsheets/, 'the message names the host, never the path or query');
        return true;
      });
    }
  }),
);

test(
  'a plain CSV link: a web page, a wrong type, an HTTP error, too many redirects and a redirect elsewhere are refused',
  withRoot(async (root) => {
    const cases: readonly (readonly [readonly Reply[], RegExp])[] = [
      [[() => new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } })], /web page, not a CSV/],
      [[() => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })], /did not return a CSV/],
      [[() => new Response('missing', { status: 404 })], /answered 404/],
      [
        [
          redirect('https://data.example.com/1'),
          redirect('https://data.example.com/2'),
          redirect('https://data.example.com/3'),
          redirect('https://data.example.com/4'),
        ],
        /more than 3 times/,
      ],
      [[redirect('https://cdn.attacker.net/a.csv')], /moved to cdn\.attacker\.net/],
      [[redirect('http://data.example.com/a.csv')], /Only https/],
    ];
    for (const [script, message] of cases) {
      replies = [...script];
      await assert.rejects(loader.sheetLoader({ url: CSV_URL, idColumn: 'slug' }).load(fakeContext(root)), message);
    }
  }),
);

test(
  'the body stops at 8 MB, by its declared length or while it streams',
  withRoot(async (root) => {
    const limit = SHEET_FETCH_LIMITS.bodyBytesMax;
    replies = [() => new Response('x', { status: 200, headers: { 'content-type': 'text/csv', 'content-length': String(limit + 1) } })];
    await assert.rejects(loader.sheetLoader({ url: CSV_URL, idColumn: 'slug' }).load(fakeContext(root)), /larger than 8 MB/);
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        sent += 1024 * 1024;
        controller.enqueue(new Uint8Array(1024 * 1024).fill(97));
      },
    });
    replies = [() => new Response(endless, { status: 200, headers: { 'content-type': 'text/csv' } })];
    await assert.rejects(loader.sheetLoader({ url: CSV_URL, idColumn: 'slug' }).load(fakeContext(root)), /larger than 8 MB/);
    assert.ok(sent <= limit + 2 * 1024 * 1024, `reading stopped near the cap (${sent} bytes pulled)`);
  }),
);

test(
  'a server that never answers ends at the deadline, naming the host',
  withRoot(async (root) => {
    replies = [
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    ];
    const started = Date.now();
    // The deadline is the loader's own 15 s; the test waits for it once.
    await assert.rejects(loader.sheetLoader({ url: CSV_URL, idColumn: 'slug' }).load(fakeContext(root)), /data\.example\.com did not answer within 15 seconds/);
    assert.ok(Date.now() - started >= SHEET_FETCH_LIMITS.timeoutMs - 100);
  }),
);

// --- keep last good ----------------------------------------------------------------------------------

test(
  'keep last good: a failed fetch keeps the rows Astro kept and warns; an unchanged sheet (304) keeps them quietly',
  withRoot(async (root) => {
    const context = fakeContext(root);
    const source = loader.sheetLoader({ url: CSV_URL, idColumn: 'slug' });
    replies = [csv(ROWS, { etag: '"v1"' })];
    await source.load(context);
    assert.deepEqual(ids(context), ['anna', 'ben']);
    replies = [() => new Response('down', { status: 503 })];
    await source.load(context);
    assert.deepEqual(ids(context), ['anna', 'ben'], 'the kept rows stay');
    assert.match(context.logs.at(-1) ?? '', /^warn: Couldn't update the sheet from data\.example\.com: data\.example\.com answered 503\. Keeping the rows/);
    replies = [() => new Response(undefined, { status: 304 })];
    await source.load(context);
    assert.equal(requests.at(-1)?.headers['if-none-match'], '"v1"', 'a conditional request once rows are kept');
    assert.match(context.logs.at(-1) ?? '', /^info: .* is unchanged/);
    // A sheet that now reads badly (a repeated page address) is a failed fetch too: the kept rows stay.
    replies = [csv('slug,name\nanna,A\nanna,B\n')];
    await source.load(context);
    assert.deepEqual(ids(context), ['anna', 'ben']);
    assert.match(context.logs.at(-1) ?? '', /same page address/);
    replies = [csv('slug,name\ncara,Cara\n')];
    await source.load(context);
    assert.deepEqual(ids(context), ['cara'], 'a good fetch replaces the kept rows');
    assert.equal(context.meta.has('etag'), false, 'a reply with no ETag clears the old one');
  }),
);

test(
  'with nothing kept, the saved copy is read; with neither, the build fails naming only the host',
  withRoot(async (root) => {
    fs.mkdirSync(path.join(root, 'src/data'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src/data/team.snapshot.csv'), '﻿slug,name\r\nzed,Zed\r\n');
    const withCopy = loader.sheetLoader({ url: SHEET_URL, idColumn: 'slug', snapshot: 'src/data/team.snapshot.csv' });
    replies = [() => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }))];
    const context = fakeContext(root);
    await withCopy.load(context);
    assert.deepEqual(ids(context), ['zed']);
    assert.match(context.logs.at(-1) ?? '', /couldn't be reached \(ECONNREFUSED\)\. Using the copy saved in src\/data\/team\.snapshot\.csv/);
    const without = loader.sheetLoader({ url: SHEET_URL, idColumn: 'slug' });
    replies = [() => Promise.reject(new TypeError('fetch failed'))];
    await assert.rejects(without.load(fakeContext(root)), (error: unknown) => {
      assert.equal(messageOf(error), "Couldn't fetch the sheet from docs.google.com: The sheet's server couldn't be reached.");
      return true;
    });
    const missingCopy = loader.sheetLoader({ url: SHEET_URL, idColumn: 'slug', snapshot: 'src/data/gone.snapshot.csv' });
    replies = [() => Promise.reject(new TypeError('fetch failed'))];
    await assert.rejects(missingCopy.load(fakeContext(root)), /Couldn't fetch the sheet from docs\.google\.com/);
  }),
);

test(
  'a schema mismatch fails loudly and keeps the rows it had',
  withRoot(async (root) => {
    const context = fakeContext(root, { schemaFields: ['slug', 'name'] });
    const source = loader.sheetLoader({ url: CSV_URL, idColumn: 'slug' });
    replies = [csv(ROWS)];
    await source.load(context);
    replies = [csv('slug,full name\nanna,Anna\n')];
    await assert.rejects(source.load(context), /does not match the collection schema/);
    assert.deepEqual(ids(context), ['anna', 'ben'], 'the rows are checked before the kept ones go');
  }),
);

test('header, delimiter and the descriptor Stacki recognises', async () => {
  const source = loader.sheetLoader({ url: CSV_URL, idColumn: 'Column 1', delimiter: 'semicolon', header: 'none', snapshot: 'src/data/a.snapshot.csv' });
  assert.equal(source.name, SOURCE_LOADER_NAMES['sheet-link']);
  const parsed = parseSourceConfig(plain(source.source));
  assert.deepEqual(parsed, {
    ok: true,
    value: { kind: 'sheet-link', url: CSV_URL, idColumn: 'Column 1', delimiter: 'semicolon', header: 'none', snapshot: 'src/data/a.snapshot.csv' },
  });
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-sheet-loader-')));
  try {
    replies = [csv('a;b\nc;d\n')];
    const context = fakeContext(root);
    await source.load(context);
    assert.deepEqual(ids(context), ['a', 'c']);
    assert.deepEqual(plain(context.store.values()[1]?.data), { column1: 'c', column2: 'd' });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  assert.equal(hasSourceMarker(SHEET_LOADER_SOURCE, 'sheet-link'), true);
  assert.equal(hasSourceMarker(SHEET_LOADER_SOURCE, 'csv-file'), false);
});

test('the template states Stacki’s own fetch limits', () => {
  const limits = /const LIMITS = \{([^}]*)\}/.exec(SHEET_LOADER_SOURCE)?.[1] ?? '';
  const stated: Record<string, string> = {};
  for (const pair of limits.split(',')) {
    const [key, value] = pair.split(':').map((part) => part.trim());
    stated[key ?? ''] = value ?? '';
  }
  assert.deepEqual(stated, {
    bytesMax: String(SHEET_FETCH_LIMITS.bodyBytesMax),
    timeoutMs: String(SHEET_FETCH_LIMITS.timeoutMs),
    redirectsMax: String(SHEET_FETCH_LIMITS.redirectsMax),
  });
  assert.equal(SHEET_LOADER_SOURCE.includes('`'), false, 'no backticks: the text sits in String.raw');
});

test('the template is strict TypeScript against the real Astro types', () => {
  const astro = path.resolve('studio/node_modules/astro');
  if (!fs.existsSync(path.join(astro, 'package.json'))) {
    assert.fail('studio/node_modules has no astro (run npm --prefix studio ci)');
  }
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-sheet-types-')));
  try {
    fs.mkdirSync(path.join(folder, 'src/loaders'), { recursive: true });
    fs.mkdirSync(path.join(folder, 'node_modules/@types'), { recursive: true });
    fs.symlinkSync(astro, path.join(folder, 'node_modules/astro'), 'dir');
    fs.symlinkSync(path.resolve('node_modules/@types/node'), path.join(folder, 'node_modules/@types/node'), 'dir');
    fs.writeFileSync(path.join(folder, 'src/loaders/sheet-link.ts'), SHEET_LOADER_SOURCE);
    fs.writeFileSync(path.join(folder, 'src/loaders/table-file.ts'), CSV_LOADER_SOURCE);
    const program = ts.createProgram([path.join(folder, 'src/loaders/sheet-link.ts')], {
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
      types: ['node'],
      skipLibCheck: true,
      noEmit: true,
    });
    const diagnostics = ts
      .getPreEmitDiagnostics(program)
      .filter((diagnostic) => diagnostic.file === undefined || diagnostic.file.fileName.includes('/src/loaders/'))
      .map((diagnostic) => `${diagnostic.file?.fileName ?? ''}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`);
    assert.deepEqual(diagnostics, []);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

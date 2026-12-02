// Goal: the loader file Stacki writes into a project (CSV_LOADER_SOURCE) reads every file exactly
// as Stacki's own codec does — same columns, rows, line numbers, entries and problems — is valid
// strict TypeScript, states the same limits, stays under its size cap, and makes a broken file
// fail the Astro build instead of building an empty collection (stage S0's finding).
// Method: the template is transpiled with the TypeScript compiler and run as a CommonJS module
// with a stand-in for 'astro/loaders' that behaves like Astro's file() (it catches and logs a
// parser error), and a stand-in for 'astro/zod' that records the column helpers' patterns. Both readers then run on the whole corpus and on seeded random text, with the
// delimiter the codec would detect; results are compared field by field. The template is also
// type-checked in strict mode against a declaration of the file() signature S0 recorded.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { CSV_LOADER_SOURCE } from '#dist/shared/properties/dataSources/csv/csvLoaderSource.js';
import { CSV_LIMITS } from '#dist/shared/properties/dataSources/csv/csvLimits.js';
import { parseCsv } from '#dist/shared/properties/dataSources/csv/csvParse.js';
import { detectCsvDelimiter } from '#dist/shared/properties/dataSources/csv/csvDelimiter.js';
import { csvEntries } from '#dist/shared/properties/dataSources/csv/csvEntries.js';
import { csvFieldKeys, csvSlugOf } from '#dist/shared/properties/dataSources/csv/csvFieldKeys.js';
import { csvBooleanValue, csvNumberValue } from '#dist/shared/properties/dataSources/csv/csvColumnTypes.js';
import { CSV_SCHEMA_PATTERNS } from '#dist/shared/properties/cmsSources/csvFields.js';
import { hasSourceMarker } from '#dist/shared/properties/cmsSources/loaderRecognition.js';
import { parseSourceConfig } from '#dist/shared/properties/cmsSources/sourceConfig.js';
import { CSV_CORPUS, randomCsvText, seededRandom } from '../../../../helpers/csvCorpus.ts';

type Delimiter = 'comma' | 'semicolon' | 'tab' | 'pipe';
type Header = 'first-row' | 'none';

interface LoaderTable {
  readonly columns: readonly string[];
  readonly rows: readonly { readonly cells: readonly string[]; readonly line: number }[];
}

interface FakeLoader {
  readonly name: string;
  readonly load: (context: { readonly logged: string[] }) => Promise<void>;
  readonly [tag: symbol]: string;
}

interface LoaderModule {
  readonly readTable: (text: string, options: { readonly delimiter: Delimiter; readonly header: Header }) => LoaderTable;
  readonly tableEntries: (table: LoaderTable, idColumn: string) => { id: string; data: Record<string, string> }[];
  readonly tableParser: (options: {
    readonly delimiter: Delimiter;
    readonly idColumn: string;
  }) => ((text: string) => Record<string, unknown>[]) & { readonly source: unknown };
  readonly tableFile: (fileName: string, options: { readonly delimiter: Delimiter; readonly idColumn: string }) => FakeLoader;
  readonly fieldKeys: (names: readonly string[]) => string[];
  readonly slugOf: (value: string) => string;
  readonly csvNumberValue: (value: string) => number | undefined;
  readonly csvBooleanValue: (value: string) => boolean | undefined;
}

// What Stacki's introspection reads off a file() loader; the wrapper must keep it.
const FILE_TAG = Symbol('stacki-file-loader');
// The text file() would read, set per test.
let fileText = '';

// A stand-in for Astro's file(): it runs the parser and, like the real one, only logs a failure.
function fakeFile(fileName: string, options: { readonly parser: (text: string) => unknown }): FakeLoader {
  return {
    name: 'file-loader',
    [FILE_TAG]: fileName,
    load: async (context) => {
      try {
        options.parser(fileText);
      } catch (error: unknown) {
        context.logged.push(`Error reading data from ${fileName}: ${String(error)}`);
      }
    },
  };
}

type ModuleFactory = (require: (name: string) => unknown, module: { exports: unknown }, exports: unknown) => void;

// The transpiled text is code this test compiled itself; these guards are the one place its
// shape is taken on trust, after checking every export is there and is a function.
function isModuleFactory(value: unknown): value is ModuleFactory {
  return typeof value === 'function';
}

// What the helpers asked of zod: each regular expression a column helper checks, in the order written.
const zodPatterns: RegExp[] = [];

// A chainable stand-in for zod: enough of string(), regex() and transform() to build the helpers once.
function fakeZod(): unknown {
  const chain = {
    regex: (pattern: RegExp) => {
      zodPatterns.push(pattern);
      return chain;
    },
    transform: () => chain,
  };
  return { z: { string: () => chain } };
}

const LOADER_EXPORTS = ['readTable', 'tableEntries', 'tableParser', 'tableFile', 'fieldKeys', 'slugOf', 'csvNumberValue', 'csvBooleanValue'] as const;

function isLoaderModule(value: unknown): value is LoaderModule {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  return LOADER_EXPORTS.every((name) => typeof Reflect.get(value, name) === 'function');
}

function loadTemplate(): LoaderModule {
  const output = ts.transpileModule(CSV_LOADER_SOURCE, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const factory: unknown = vm.runInThisContext(`(function (require, module, exports) {\n${output}\n})`, { filename: 'table-file.js' });
  assert.ok(isModuleFactory(factory));
  const module: { exports: unknown } = { exports: {} };
  const requireStub = (name: string): unknown => {
    if (name === 'astro/zod') {
      return fakeZod();
    }
    assert.equal(name, 'astro/loaders', 'the loader imports nothing but Astro');
    return { file: fakeFile };
  };
  factory(requireStub, module, module.exports);
  assert.ok(isLoaderModule(module.exports), 'the loader exports what Stacki writes into content.config.ts');
  return module.exports;
}

const loader = loadTemplate();

type Outcome =
  | { readonly kind: 'table'; readonly columns: readonly string[]; readonly rows: readonly { readonly cells: readonly string[]; readonly line: number }[] }
  | { readonly kind: 'problem'; readonly code: string; readonly message: string };

function appOutcome(text: string, delimiter: Delimiter, header: Header): Outcome {
  const parsed = parseCsv(text, { delimiter, header });
  if (!parsed.ok) {
    return { kind: 'problem', code: parsed.error.code, message: parsed.error.message };
  }
  return {
    kind: 'table',
    columns: parsed.value.columns.map((column) => column.name),
    rows: parsed.value.rows.map((row) => ({ cells: row.cells, line: row.line })),
  };
}

function loaderOutcome(text: string, delimiter: Delimiter, header: Header): Outcome {
  try {
    const table = loader.readTable(text, { delimiter, header });
    return { kind: 'table', columns: table.columns, rows: table.rows.map((row) => ({ cells: row.cells, line: row.line })) };
  } catch (error: unknown) {
    assert.ok(error instanceof Error, 'the loader throws Errors');
    assert.equal(error.name, 'TableFileError');
    return { kind: 'problem', code: String(Reflect.get(error, 'code')), message: error.message };
  }
}

function delimiterOf(text: string, choice: 'detect' | Delimiter): Delimiter {
  return choice === 'detect' ? detectCsvDelimiter(text.replace(/^\uFEFF/, '')) : choice;
}

for (const corpusCase of CSV_CORPUS) {
  test(`parity: ${corpusCase.name}`, () => {
    const delimiter = delimiterOf(corpusCase.text, corpusCase.options.delimiter);
    const app = appOutcome(corpusCase.text, delimiter, corpusCase.options.header);
    assert.deepEqual(loaderOutcome(corpusCase.text, delimiter, corpusCase.options.header), app);
    if (app.kind === 'table' && app.columns.length > 0) {
      checkEntries(corpusCase.text, delimiter, app.columns[0] ?? '');
    }
  });
}

// Entries for one address column, from both: the same ids and data, or the same problem.
function checkEntries(text: string, delimiter: Delimiter, idColumn: string): void {
  const parsed = parseCsv(text, { delimiter, header: 'first-row' });
  assert.ok(parsed.ok);
  const app = csvEntries(parsed.value, idColumn);
  let fromLoader: unknown;
  try {
    fromLoader = { ok: true, value: loader.tableEntries(loader.readTable(text, { delimiter, header: 'first-row' }), idColumn) };
  } catch (error: unknown) {
    fromLoader = { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  const expected = app.ok ? { ok: true, value: app.value.map((entry) => ({ id: entry.id, data: entry.data })) } : { ok: false, message: app.error.message };
  assert.deepEqual(fromLoader, expected);
}

test('parity on seeded random text, both header modes and every delimiter', () => {
  const random = seededRandom(1312);
  for (let index = 0; index < 3_000; index += 1) {
    const text = randomCsvText(50, random);
    const header: Header = random() < 0.5 ? 'first-row' : 'none';
    const delimiter = (['comma', 'semicolon', 'tab', 'pipe'] as const)[Math.floor(random() * 4)] ?? 'comma';
    assert.deepEqual(loaderOutcome(text, delimiter, header), appOutcome(text, delimiter, header), `case ${index}: ${JSON.stringify(text)}`);
    const app = appOutcome(text, delimiter, 'first-row');
    if (app.kind === 'table' && app.columns.length > 0) {
      checkEntries(text, delimiter, app.columns[0] ?? '');
    }
  }
});

test('field keys, slugs, numbers and switches agree', () => {
  const random = seededRandom(99);
  for (let index = 0; index < 500; index += 1) {
    const names = Array.from({ length: 1 + Math.floor(random() * 5) }, () => randomCsvText(10, random));
    assert.deepEqual(loader.fieldKeys(names), csvFieldKeys(names));
    for (const name of names) {
      assert.equal(loader.slugOf(name), csvSlugOf(name));
    }
  }
  for (const value of ['1', '007', '1e3', '-2.5', '1.50', 'true', 'No', ' 1', '', 'yes']) {
    assert.equal(loader.csvNumberValue(value), csvNumberValue(value), value);
    assert.equal(loader.csvBooleanValue(value), csvBooleanValue(value), value);
  }
});

test('tableParser: every row has an id and no empty cells, and says it is Stacki’s', () => {
  const parse = loader.tableParser({ delimiter: 'comma', idColumn: 'slug' });
  assert.deepEqual(parse('slug,name,photo\nAnna,Anna,\nben,,https://x.test/b.png\n'), [
    { slug: 'Anna', name: 'Anna', id: 'anna' },
    { slug: 'ben', photo: 'https://x.test/b.png', id: 'ben' },
  ]);
  assert.deepEqual(parse.source, { stacki: 1, kind: 'csv-file', delimiter: 'comma', idColumn: 'slug', header: 'first-row' });
  // The descriptor is what the registry's parser accepts as Stacki's own CSV source.
  assert.deepEqual(parseSourceConfig(parse.source), { ok: true, value: { kind: 'csv-file', delimiter: 'comma', idColumn: 'slug', header: 'first-row' } });
});

test('tableFile: a parser error fails the build; a good file loads; file()’s own tag survives', async () => {
  const loaderObject = loader.tableFile('src/data/team.csv', { delimiter: 'comma', idColumn: 'slug' });
  assert.equal(loaderObject[FILE_TAG], 'src/data/team.csv', 'spread keeps file()’s properties');
  assert.equal(loaderObject.name, 'file-loader');
  // The wrapper's own parser hides tableParser's descriptor, so the loader carries it (sourceConfig.ts contract).
  assert.deepEqual(Reflect.get(loaderObject, 'source'), { stacki: 1, kind: 'csv-file', delimiter: 'comma', idColumn: 'slug', header: 'first-row' });
  fileText = 'slug\na\nb\n';
  const good: string[] = [];
  await loaderObject.load({ logged: good });
  assert.deepEqual(good, []);
  fileText = 'slug\n"a\n';
  const bad: string[] = [];
  await assert.rejects(loaderObject.load({ logged: bad }), { name: 'TableFileError', message: 'A quote opened on line 2 is never closed.' });
  assert.equal(bad.length, 1, 'file() logged it, and the wrapper still threw');
  fileText = 'slug\na\n';
  await loaderObject.load({ logged: [] });
});

test('the template opens with the csv-file marker and its helpers check the patterns Stacki reads', () => {
  assert.equal(hasSourceMarker(CSV_LOADER_SOURCE, 'csv-file'), true);
  assert.equal(hasSourceMarker(CSV_LOADER_SOURCE, 'sheet-link'), false);
  assert.deepEqual(
    zodPatterns.map((pattern) => pattern.source),
    [CSV_SCHEMA_PATTERNS.number, CSV_SCHEMA_PATTERNS.boolean, CSV_SCHEMA_PATTERNS.image],
  );
  for (const pattern of zodPatterns) {
    assert.equal(pattern.flags.replace('i', ''), '', 'only case-insensitivity, which JSON Schema leaves out');
  }
  // The helpers accept what the codec reads as that type, and refuse what it does not.
  const [number, boolean, image] = zodPatterns;
  assert.ok(number !== undefined && boolean !== undefined && image !== undefined);
  for (const value of ['0', '12', '-3.5']) {
    assert.ok(number.test(value) && csvNumberValue(value) !== undefined, value);
  }
  assert.equal(number.test('1e3'), false);
  for (const value of ['true', 'NO', 'Yes', '1', '0']) {
    assert.ok(boolean.test(value) && csvBooleanValue(value) !== undefined, value);
  }
  assert.equal(boolean.test('maybe'), false);
  assert.ok(image.test('/images/a.JPG'));
  assert.ok(image.test('https://x.test/b.webp?w=10'));
  assert.equal(image.test('a picture'), false);
});

test('the template states the codec’s limits and stays small', () => {
  const limits = /const LIMITS = \{([^}]*)\}/.exec(CSV_LOADER_SOURCE)?.[1] ?? '';
  const stated: Record<string, number> = {};
  for (const pair of limits.split(',')) {
    const [key, value] = pair.split(':').map((part) => part.trim());
    stated[key ?? ''] = Number(value);
  }
  assert.deepEqual(stated, {
    bytesMax: CSV_LIMITS.bytesMax,
    rowsMax: CSV_LIMITS.rowsMax,
    columnsMax: CSV_LIMITS.columnsMax,
    cellCharsMax: CSV_LIMITS.cellCharsMax,
    headerCharsMax: CSV_LIMITS.headerCharsMax,
    blankLinesMax: CSV_LIMITS.blankLinesMax,
  });
  const size = Buffer.byteLength(CSV_LOADER_SOURCE, 'utf8');
  assert.ok(size <= CSV_LIMITS.loaderSourceBytesMax, `the loader is ${size} bytes, over ${CSV_LIMITS.loaderSourceBytesMax}`);
});

test('the template is strict TypeScript', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-csv-loader-'));
  try {
    const loaderFile = path.join(folder, 'table-file.ts');
    fs.writeFileSync(loaderFile, CSV_LOADER_SOURCE);
    // The file() signature stage S0 recorded for Astro 5–7.
    fs.writeFileSync(
      path.join(folder, 'astro-loaders.d.ts'),
      "declare module 'astro/loaders' {\n" +
        '  export function file(fileName: string, options?: { parser?: (text: string) => Record<string, Record<string, unknown>> | Array<Record<string, unknown>> }): { name: string; load: (context: { readonly collection: string }) => Promise<void> };\n' +
        '}\n' +
        // The part of zod 3 and 4 the helpers use: both versions have these, with these shapes.
        "declare module 'astro/zod' {\n" +
        '  interface ZodString { regex(pattern: RegExp, options?: { message?: string }): ZodString; transform<T>(map: (value: string) => T): unknown }\n' +
        '  export const z: { string(): ZodString };\n' +
        '}\n',
    );
    const program = ts.createProgram([loaderFile, path.join(folder, 'astro-loaders.d.ts')], {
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
      lib: ['lib.es2022.d.ts'],
      types: [],
      noEmit: true,
    });
    const diagnostics = ts.getPreEmitDiagnostics(program).map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    assert.deepEqual(diagnostics, []);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

// Goal: declarationLines (shared/engine/declarationLines.ts) finds the lines of the declaration a module exports under
// the name an import asks for, so the Frontmatter panel's "Other files" row can open `@/utils/content.ts` on
// `export async function getServices()…` with its doc comment, and answers undefined, never a wrong place, whenever
// it cannot tell (the caller then opens the file at the top).
// Method: one small module per declaration form (function, async and generator functions, const/let, destructured
// const, class, abstract class, interface, type, enum, namespace, export declare, default function/class/expression,
// default of a local, `export { a as b }`, `export { a as default }`, `type` members), each asserting the exact
// lines; leading comments (doc block, line comments, a blank line that ends them); then the negative space: a missing
// name, a re-export from another module and `export *`, an empty file, invalid names and non-string input; a
// 50,000-line module and a long minified line (no size cap: any file must work), and a .tsx module with JSX. The line arithmetic (lineSpan) has its assertions pinned.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { declarationLines, exportPairs, importedNameOf, lineSpan } from '#dist/shared/engine/declarationLines.js';

const named = (name: string) => ({ kind: 'named', name }) as const;
const DEFAULT = { kind: 'default' } as const;
const at = (text: string, wanted: Parameters<typeof declarationLines>[1], path = 'src/utils/content.ts') => declarationLines({ text, path }, wanted);

const CONTENT = [
  "import { getCollection } from 'astro:content';", // 1
  '', // 2
  'export interface Service {', // 3
  '  title: string;', // 4
  '}', // 5
  '', // 6
  '/**', // 7
  ' * Every service, sorted.', // 8
  ' */', // 9
  'export async function getServices(): Promise<Service[]> {', // 10
  "  const all = await getCollection('services');", // 11
  '  return all.map((entry) => entry.data);', // 12
  '}', // 13
  '', // 14
  '// The site name.', // 15
  '// Shown in the title.', // 16
  "export const SITE_NAME = 'Acme';", // 17
  '', // 18
  '// Not attached: a blank line follows.', // 19
  '', // 20
  'export type Slug = string;', // 21
  'export class Store {}', // 22
  'export abstract class Base {}', // 23
  'export enum Tone { Calm, Loud }', // 24
  'export namespace Tools {}', // 25
  'export declare const injected: number;', // 26
  'export function* ids() {}', // 27
  'export let counter = 0, other = 1;', // 28
  'export const { alpha, beta: gamma, ...rest } = config;', // 29
  'export const [first, [second]] = pairs;', // 30
  'function helper() {', // 31
  '  return 1;', // 32
  '}', // 33
  'const hidden = 2;', // 34
  'interface Shape {}', // 35
  'export { helper as aliasOfHelper, hidden, type Shape };', // 36
  "export { remote } from './remote';", // 37
  "export * as everything from './everything';", // 38
  "export * from './barrel';", // 39
  '', // 40
].join('\n');

test('the bug: a named async function resolves with its doc comment', () => {
  assert.deepEqual(at(CONTENT, named('getServices')), { line: 7, lineLast: 13 });
});

test('interfaces, types, classes, enums and namespaces resolve', () => {
  assert.deepEqual(at(CONTENT, named('Service')), { line: 3, lineLast: 5 });
  assert.deepEqual(at(CONTENT, named('Slug')), { line: 21, lineLast: 21 });
  assert.deepEqual(at(CONTENT, named('Store')), { line: 22, lineLast: 22 });
  assert.deepEqual(at(CONTENT, named('Base')), { line: 23, lineLast: 23 });
  assert.deepEqual(at(CONTENT, named('Tone')), { line: 24, lineLast: 24 });
  assert.deepEqual(at(CONTENT, named('Tools')), { line: 25, lineLast: 25 });
});

test('variables resolve: const, let with several declarators, destructured patterns, export declare', () => {
  assert.deepEqual(at(CONTENT, named('SITE_NAME')), { line: 15, lineLast: 17 });
  assert.deepEqual(at(CONTENT, named('counter')), { line: 28, lineLast: 28 });
  assert.deepEqual(at(CONTENT, named('other')), { line: 28, lineLast: 28 });
  assert.deepEqual(at(CONTENT, named('alpha')), { line: 29, lineLast: 29 });
  assert.deepEqual(at(CONTENT, named('gamma')), { line: 29, lineLast: 29 });
  assert.deepEqual(at(CONTENT, named('rest')), { line: 29, lineLast: 29 });
  assert.deepEqual(at(CONTENT, named('second')), { line: 30, lineLast: 30 });
  assert.deepEqual(at(CONTENT, named('injected')), { line: 26, lineLast: 26 });
  assert.deepEqual(at(CONTENT, named('ids')), { line: 27, lineLast: 27 });
});

test('a property key in a pattern is not a name it binds', () => {
  assert.equal(at(CONTENT, named('beta')), undefined);
});

test('an export list points at the local declaration: aliased, plain and type members', () => {
  assert.deepEqual(at(CONTENT, named('aliasOfHelper')), { line: 31, lineLast: 33 });
  assert.deepEqual(at(CONTENT, named('hidden')), { line: 34, lineLast: 34 });
  assert.deepEqual(at(CONTENT, named('Shape')), { line: 35, lineLast: 35 });
});

test('a blank line ends the comment above a declaration', () => {
  assert.deepEqual(at(CONTENT, named('Slug')), { line: 21, lineLast: 21 });
});

test('names from another module are not followed: re-export, namespace re-export, export *', () => {
  assert.equal(at(CONTENT, named('remote')), undefined);
  assert.equal(at(CONTENT, named('everything')), undefined);
  assert.equal(at(CONTENT, named('fromBarrel')), undefined);
});

test('a missing name and a module without a default answer undefined', () => {
  assert.equal(at(CONTENT, named('getPosts')), undefined);
  assert.equal(at(CONTENT, DEFAULT), undefined);
});

test('default exports resolve: function, anonymous function, class, expression, a local, `as default`', () => {
  assert.deepEqual(at('/** Doc. */\nexport default function render() {\n  return 1;\n}\n', DEFAULT), { line: 1, lineLast: 4 });
  assert.deepEqual(at('const x = 1;\nexport default async function () {}\n', DEFAULT), { line: 2, lineLast: 2 });
  assert.deepEqual(at('export default class Page {\n}\n', DEFAULT), { line: 1, lineLast: 2 });
  assert.deepEqual(at('export default {\n  a: 1,\n};\n', DEFAULT), { line: 1, lineLast: 3 });
  assert.deepEqual(at('const config = {\n  a: 1,\n};\n\nexport default config;\n', DEFAULT), { line: 1, lineLast: 3 });
  assert.deepEqual(at('function site() {}\nexport { site as default };\n', DEFAULT), { line: 1, lineLast: 1 });
  // The default's declared name is also findable by that name.
  assert.deepEqual(at('export default function render() {}\n', named('render')), { line: 1, lineLast: 1 });
});

test('a default of a name declared elsewhere answers undefined', () => {
  assert.equal(at("import other from './other';\nexport default other;\n", DEFAULT), undefined);
});

test('a non-exported declaration is still found by its name', () => {
  assert.deepEqual(at('const a = 1;\nfunction local() {}\n', named('local')), { line: 2, lineLast: 2 });
});

test('the first declaration wins when a type and a value share a name', () => {
  assert.deepEqual(at('export interface Item {}\nexport const Item = {};\n', named('Item')), { line: 1, lineLast: 1 });
});

test('JSX modules parse with the JSX dialect', () => {
  const text = 'export function Card() {\n  return <div className="card" />;\n}\n';
  assert.deepEqual(at(text, named('Card'), 'src/components/Card.tsx'), { line: 1, lineLast: 3 });
  assert.deepEqual(at(text, named('Card'), 'src/components/Card.jsx'), { line: 1, lineLast: 3 });
});

test('CRLF line endings count lines the same way', () => {
  assert.deepEqual(at('const a = 1;\r\nexport function b() {\r\n}\r\n', named('b')), { line: 2, lineLast: 3 });
});

test('an empty module answers undefined', () => {
  assert.equal(at('', named('a')), undefined);
});

test('a huge module has no size cap: a symbol near the end of 50,000 lines is found', () => {
  const filler = Array.from({ length: 49_990 }, (_, index) => `export const value${index} = ${index};`).join('\n');
  const text = `${filler}\n/** The last one. */\nexport function needle(): number {\n  return 1;\n}\n`;
  assert.deepEqual(at(text, named('needle')), { line: 49_991, lineLast: 49_994 });
  // A long single line (a minified module) is found too.
  assert.deepEqual(at(`${'export const x = 1; '.repeat(50_000)}export const tail = 2;`, named('tail')), { line: 1, lineLast: 1 });
});

test('a long identifier is still a name', () => {
  const name = `n${'a'.repeat(2_000)}`;
  assert.deepEqual(at(`export const ${name} = 1;`, named(name)), { line: 1, lineLast: 1 });
});

test('invalid names and input that is not text answer undefined', () => {
  assert.equal(at(CONTENT, named('')), undefined);
  assert.equal(at(CONTENT, named('get services')), undefined);
  assert.equal(at(CONTENT, named('1abc')), undefined);
  assert.equal(declarationLines({ text: 42, path: 'a.ts' }, named('a')), undefined);
  assert.equal(declarationLines({ text: 'export const a = 1;', path: undefined }, named('a')), undefined);
  assert.equal(declarationLines({ text: undefined, path: 'a.ts' }, DEFAULT), undefined);
});

test('text that does not parse still answers, never throws', () => {
  assert.equal(at('export function (((( {', named('x')), undefined);
  assert.deepEqual(at('export const ok = 1;\nexport function broken( {\n', named('ok')), { line: 1, lineLast: 1 });
});

test('importedNameOf picks the first default or named binding by its exported name', () => {
  const binding = (kind: 'default' | 'namespace' | 'named', imported: string) => ({ kind, imported });
  assert.deepEqual(importedNameOf([binding('named', 'getServices')]), named('getServices'));
  assert.deepEqual(importedNameOf([binding('named', 'a')]), named('a')); // `{ a as b }` asks for `a`.
  assert.deepEqual(importedNameOf([binding('default', 'default'), binding('named', 'b')]), DEFAULT);
  assert.deepEqual(importedNameOf([binding('named', 'default')]), DEFAULT); // `{ default as x }`.
  assert.deepEqual(importedNameOf([binding('namespace', '*'), binding('named', 'c')]), named('c'));
  assert.equal(importedNameOf([binding('namespace', '*')]), undefined);
  assert.equal(importedNameOf([]), undefined);
});

test('exportPairs reads aliases, type members and quoted names', () => {
  assert.deepEqual(exportPairs('{ a, b as c, type T, d as "e" }'), [
    { local: 'a', exported: 'a' },
    { local: 'b', exported: 'c' },
    { local: 'T', exported: 'T' },
    { local: 'd', exported: 'e' },
  ]);
  assert.deepEqual(exportPairs('{}'), []);
});

test('lineSpan counts 1-based lines and ignores a trailing line break', () => {
  assert.deepEqual(lineSpan('a\nb\nc', 0, 1), { line: 1, lineLast: 1 });
  assert.deepEqual(lineSpan('a\nb\nc', 2, 5), { line: 2, lineLast: 3 });
  assert.deepEqual(lineSpan('a\nb\n', 0, 4), { line: 1, lineLast: 2 });
  assert.deepEqual(lineSpan('', 0, 0), { line: 1, lineLast: 1 });
});

test('lineSpan asserts its offsets', () => {
  assert.throws(() => lineSpan('abc', -1, 2), { message: 'Assertion failed: lineSpan: a span starts inside the text' });
  assert.throws(() => lineSpan('abc', 2, 1), { message: 'Assertion failed: lineSpan: a span ends on or after its start' });
  assert.throws(() => lineSpan('abc', 0, 4), { message: 'Assertion failed: lineSpan: a span ends inside the text' });
  assert.throws(() => lineSpan('abc', 0.5, 1), { message: 'Assertion failed: lineSpan: an offset is a whole number' });
});

// Goal: "View file" shows a generated file exactly as the build wrote it. The view picks the file the person chose
// while a new result (after a rebuild) still has it, else the first; states the size in UTF-8 bytes; and caps a long
// file at its first lines, as an untouched prefix, saying how many lines there are. A missing result is shown as no
// file at all, never an empty one.
// Method: the pure helpers (src/ui/seo/fileViewModel.ts), bundled through the renderer's bundler
// (test/helpers/rendererModule.js), over hand-made results: valid ones, the cap's boundaries (exactly at, one over,
// a closing newline), multi-byte text, and a picked file that disappears.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import type * as ViewModule from '../../../../src/ui/seo/fileViewModel.ts';
import type { GeneratedResult } from '../../../../shared/properties/seo/seoGenerated.ts';

const loadRenderer: unknown = createRequire(import.meta.url)('../../../helpers/rendererModule.js');
const isLoader = (value: unknown): value is (file: string) => unknown => typeof value === 'function';
assert.ok(isLoader(loadRenderer));
const isView = (value: unknown): value is typeof ViewModule =>
  typeof value === 'object' && value !== null && 'cappedText' in value && 'shownFile' in value && 'sizeBytesOf' in value;
const view = loadRenderer('src/ui/seo/fileViewModel.ts');
assert.ok(isView(view));
const { cappedText, shownFile, sizeBytesOf } = view;

function built(paths: readonly string[]): GeneratedResult {
  return {
    origin: 'built',
    accuracy: 'exact',
    files: paths.map((path) => ({ path, text: `<?xml version="1.0"?>\n<!-- ${path} -->\n` })),
    filesSkipped: 0,
    madeAtMs: undefined,
  };
}

test('the first file is shown until one is picked', () => {
  const result = built(['/sitemap-index.xml', '/sitemap-0.xml']);
  assert.equal(shownFile(result, undefined)?.path, '/sitemap-index.xml');
  assert.equal(shownFile(result, '/sitemap-0.xml')?.path, '/sitemap-0.xml');
});

test('a picked file stays picked across a rebuild that still has it, and falls back when it is gone', () => {
  const before = built(['/sitemap-index.xml', '/sitemap-0.xml', '/sitemap-1.xml']);
  assert.equal(shownFile(before, '/sitemap-1.xml')?.path, '/sitemap-1.xml');
  const rebuilt: GeneratedResult = {
    ...built(['/sitemap-index.xml', '/sitemap-0.xml', '/sitemap-1.xml']),
    files: before.files.map((file) => ({ ...file, text: `${file.text}<new/>` })),
  };
  assert.equal(shownFile(rebuilt, '/sitemap-1.xml')?.text.endsWith('<new/>'), true);
  const smaller = built(['/sitemap-index.xml', '/sitemap-0.xml']);
  assert.equal(shownFile(smaller, '/sitemap-1.xml')?.path, '/sitemap-index.xml');
  assert.equal(shownFile(built([]), '/sitemap-0.xml'), undefined);
});

test('the size is the file in UTF-8 bytes', () => {
  assert.equal(sizeBytesOf(''), 0);
  assert.equal(sizeBytesOf('<urlset/>'), 9);
  assert.equal(sizeBytesOf('/café'), 6);
  assert.equal(sizeBytesOf('🦊'), 4);
});

test('text within the cap is shown whole and untouched', () => {
  const text = 'a\r\nb\nc\n';
  const whole = cappedText(text, 3);
  assert.equal(whole.text, text);
  assert.equal(whole.linesShown, 3);
  assert.equal(whole.linesTotal, 3);
  assert.deepEqual(cappedText('', 1), { text: '', linesShown: 1, linesTotal: 1 });
  assert.equal(cappedText('one line', 1).text, 'one line');
});

test('a longer file is cut to its first lines, as a prefix, with its line count', () => {
  const text = Array.from({ length: 10 }, (_, index) => `<url>${index}</url>`).join('\n');
  const cut = cappedText(text, 4);
  assert.equal(cut.linesShown, 4);
  assert.equal(cut.linesTotal, 10);
  assert.ok(text.startsWith(cut.text));
  assert.equal(cut.text.split('\n').length, 4);
  const oneOver = cappedText('a\nb\nc', 2);
  assert.deepEqual(oneOver, { text: 'a\nb', linesShown: 2, linesTotal: 3 });
});

test('a cap that is not a positive whole number is a programmer error', () => {
  assert.throws(() => cappedText('a', 0), /Assertion failed: A line cap shows at least one line/);
  assert.throws(() => cappedText('a', 1.5), /Assertion failed: A line cap is a whole number/);
});

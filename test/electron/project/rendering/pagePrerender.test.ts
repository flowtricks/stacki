// Goal: a page's `export const prerender` is read as Astro reads it, never guessed, and changed by one minimal edit.
// Methodology: real frontmatter variants (none, literal, typed, expressions, let, re-exports, comments and strings
// that mention it, two exports, no frontmatter, CRLF, BOM, an empty frontmatter) read in both project modes; then
// every edit is checked byte for byte: the only change is the literal or one added line, and a page whose mode is
// decided by code is refused.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasStaticPaths, pageRenderingOf, readPrerender, setPrerender } from '#dist/electron/project/rendering/pagePrerender.js';

const STATIC = { output: 'static', adapter: 'present' } as const;
const SERVER = { output: 'server', adapter: 'present' } as const;
const COMPUTED = { output: 'code', adapter: 'present' } as const;

const page = (frontmatter: string) => `---\n${frontmatter}\n---\n<h1>Hi</h1>\n`;

for (const [name, text, onStatic, onServer] of [
  ['no frontmatter', '<h1>Hi</h1>', 'static', 'server'],
  ['no export', page("import Base from '../layouts/Base.astro';"), 'static', 'server'],
  ['literal false', page('export const prerender = false;'), 'server', 'server'],
  ['literal true', page('export const prerender = true'), 'static', 'static'],
  ['typed literal', page('export const prerender: boolean = false;'), 'server', 'server'],
  ['expression', page("export const prerender = import.meta.env.MODE === 'production';"), 'unknown', 'unknown'],
  ['let', page('export let prerender = false;'), 'unknown', 'unknown'],
  ['re-export', page('const prerender = false;\nexport { prerender };'), 'unknown', 'unknown'],
  ['not exported', page('const prerender = false;'), 'static', 'server'],
  ['in a comment', page('// export const prerender = false;'), 'static', 'server'],
  ['in a string', page("const note = 'export const prerender = false';"), 'static', 'server'],
  ['twice', page('export const prerender = false;\nexport const prerender = true;'), 'unknown', 'unknown'],
] as const) {
  test(`read: ${name}`, () => {
    assert.equal(pageRenderingOf(text, STATIC), onStatic);
    assert.equal(pageRenderingOf(text, SERVER), onServer);
  });
}

test('read: a page that says nothing in a site whose output is computed is unknown', () => {
  assert.equal(pageRenderingOf(page(''), COMPUTED), 'unknown');
  assert.equal(pageRenderingOf(page('export const prerender = false;'), COMPUTED), 'server');
});

test('read: the literal is located exactly', () => {
  const text = page('export const prerender = false;');
  const read = readPrerender(text);
  assert.equal(read.kind, 'literal');
  if (read.kind === 'literal') {
    assert.equal(text.slice(read.start, read.end), 'false');
  }
});

test('edit: a literal is replaced and nothing else changes', () => {
  const before = page("import Base from '../layouts/Base.astro';\nexport const prerender = true; // keep this note");
  const after = setPrerender(before, 'server', STATIC);
  assert.deepEqual(after, { ok: true, value: before.replace('prerender = true', 'prerender = false') });
});

test('edit: a page with no export gets one line at the top of its frontmatter', () => {
  const before = page("import Base from '../layouts/Base.astro';");
  const after = setPrerender(before, 'server', STATIC);
  assert.deepEqual(after, { ok: true, value: "---\nexport const prerender = false;\nimport Base from '../layouts/Base.astro';\n---\n<h1>Hi</h1>\n" });
  // In a server site, building once is the explicit literal.
  const once = setPrerender(before, 'static', SERVER);
  assert.ok(once.ok && once.value.startsWith('---\nexport const prerender = true;\n'));
});

test('edit: a page with no frontmatter gets one, keeping CRLF and a byte-order mark', () => {
  assert.deepEqual(setPrerender('<h1>Hi</h1>\n', 'server', STATIC), { ok: true, value: '---\nexport const prerender = false;\n---\n<h1>Hi</h1>\n' });
  assert.deepEqual(setPrerender('﻿<h1>Hi</h1>\r\n', 'server', STATIC), {
    ok: true,
    value: '﻿---\r\nexport const prerender = false;\r\n---\r\n<h1>Hi</h1>\r\n',
  });
  assert.deepEqual(setPrerender('---\r\nconst a = 1;\r\n---\r\n<p/>', 'server', STATIC), {
    ok: true,
    value: '---\r\nexport const prerender = false;\r\nconst a = 1;\r\n---\r\n<p/>',
  });
});

test('edit: an empty frontmatter takes the line', () => {
  assert.deepEqual(setPrerender('---\n---\n<p/>', 'server', STATIC), { ok: true, value: '---\nexport const prerender = false;\n---\n<p/>' });
});

test('edit: choosing the mode a page already has changes nothing', () => {
  const text = page('export const prerender = false;');
  assert.deepEqual(setPrerender(text, 'server', STATIC), { ok: true, value: text });
  assert.deepEqual(setPrerender(page(''), 'static', STATIC), { ok: true, value: page('') });
});

test('edit: a mode decided by code is refused, never rewritten', () => {
  for (const frontmatter of ['export let prerender = false;', 'export const prerender = isProd;', 'export { prerender } from "./mode";']) {
    assert.deepEqual(setPrerender(page(frontmatter), 'static', STATIC), { ok: false, error: 'code' });
  }
});

test('getStaticPaths is found only in the frontmatter', () => {
  assert.equal(hasStaticPaths(page('export async function getStaticPaths() { return []; }')), true);
  assert.equal(hasStaticPaths(page('export const getStaticPaths = () => [];')), true);
  assert.equal(hasStaticPaths(page('const a = 1;') + '<p>getStaticPaths</p>'), false);
  assert.equal(hasStaticPaths('<p>getStaticPaths</p>'), false);
});

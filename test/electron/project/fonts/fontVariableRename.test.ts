// Goal: renaming a font's variable swaps exact references only: `var(--x)` with any spacing or fallback, a
// stylesheet's own `--x:` declaration and a `<Font cssVariable>`, never a longer name, a comment's prose or
// anything else; a file with no reference is left out, and a rename reaches every file, however many.
// Method: the pure rename given small stylesheets and `.astro` files, comparing the written text exactly.
import assert from 'node:assert/strict';
import test from 'node:test';
import { renameVariableFiles, renameVariableIn } from '#dist/electron/project/fonts/fontVariableRename.js';

function written(file: string, text: string): string | undefined {
  const result = renameVariableIn(file, text, '--font-a', '--font-b');
  assert.ok(result.ok, result.ok ? '' : result.error.code);
  return result.value?.after;
}

test('a stylesheet swaps reads and its own declaration, keeping spacing and fallbacks', () => {
  const css = ':root { --font-a: Inter; --head: var( --font-a , serif); }\np { font: 1rem var(--font-a); }\n.x { font-family: var(--font-ab); }\n';
  assert.equal(
    written('src/styles/site.css', css),
    ':root { --font-b: Inter; --head: var( --font-b , serif); }\np { font: 1rem var(--font-b); }\n.x { font-family: var(--font-ab); }\n',
  );
});

test('an .astro file swaps <Font> tags, inline var() and <style> declarations, but not a comment or a longer name', () => {
  const astro = [
    '---',
    "const note = 'uses --font-a';",
    '---',
    '<Font cssVariable="--font-a" />',
    "<Font cssVariable={'--font-a'} preload />",
    '<p style="font-family: var(--font-a-wide)">x</p>',
    '<style>',
    '  :global(:root) { --font-a: x; }',
    '  p { font-family: var(--font-a); }',
    '</style>',
  ].join('\n');
  assert.equal(
    written('src/components/Head.astro', astro),
    [
      '---',
      "const note = 'uses --font-a';",
      '---',
      '<Font cssVariable="--font-b" />',
      "<Font cssVariable={'--font-b'} preload />",
      '<p style="font-family: var(--font-a-wide)">x</p>',
      '<style>',
      '  :global(:root) { --font-b: x; }',
      '  p { font-family: var(--font-b); }',
      '</style>',
    ].join('\n'),
  );
  const result = renameVariableIn('src/components/Head.astro', astro, '--font-a', '--font-b');
  assert.ok(result.ok && result.value !== undefined);
  assert.equal(result.value.kind, 'edit-head', 'a file with a <Font> tag is shown as a head edit');
});

test('a file that only mentions the name in prose or a longer name is left out', () => {
  assert.equal(written('src/styles/a.css', '/* --font-a */ p { font-family: var(--font-abc); }\n'), undefined);
});

test('renaming to a malformed or identical variable is a programmer error', () => {
  assert.throws(() => renameVariableIn('a.css', 'p{}', '--font-a', '--Font-B'), /Assertion failed/);
  assert.throws(() => renameVariableIn('a.css', 'p{}', '--font-a', '--font-a'), /Assertion failed/);
});

test('files are read in order; a missing file refuses the rename whole, and any number of files is renamed', () => {
  const texts = new Map([
    ['a.css', 'p { font-family: var(--font-a); }'],
    ['b.astro', '<p>none</p>'],
    ['c.ts', 'var(--font-a)'],
  ]);
  const renamed = renameVariableFiles(['a.css', 'b.astro', 'c.ts'], { from: '--font-a', to: '--font-b' }, (file) => texts.get(file));
  assert.ok(renamed.ok);
  assert.deepEqual(
    renamed.value.map((each) => each.file),
    ['a.css'],
    'only files with a reference; scripts are not rewritten',
  );
  const missing = renameVariableFiles(['gone.css'], { from: '--font-a', to: '--font-b' }, () => undefined);
  assert.deepEqual(missing, { ok: false, error: { code: 'not-found' } });
  const many = Array.from({ length: 1_000 }, (_, index) => `s${String(index)}.css`);
  const long = 'p { font-family: var(--font-a); }\n'.repeat(500);
  const all = renameVariableFiles(many, { from: '--font-a', to: '--font-b' }, () => long);
  assert.ok(all.ok);
  assert.equal(all.value.length, 1_000);
  assert.ok(all.value.every((each) => !each.after.includes('--font-a)')));
});

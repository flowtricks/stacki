// Goal: the style readers take indentation and line width from every data form a config is written in (JSON, JSONC
// with comments and trailing commas, flat YAML, TOML, .editorconfig's [*] section) and ignore what is malformed or
// out of bounds; fragments (CSS rules, declarations, scripts, expressions) are wrapped so a formatter sees a whole
// file and come back out exactly, with the original's trailing break kept; a formatter answer that lost the wrapper
// is refused rather than guessed.
// Method: pure inputs and outputs, including nested YAML that must not leak, comments inside strings, huge sources,
// and each unwrap failure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseJsonc, styleFromBiomeSource, styleFromEditorConfig, styleFromPrettierSource } from '#dist/shared/properties/formatting/codeStyle.js';
import { unwrapFragment, wrapFragment } from '#dist/shared/properties/formatting/formatFragment.js';

test('Prettier config in each data form', () => {
  assert.deepEqual(styleFromPrettierSource('{"useTabs": true, "tabWidth": 3}', '.prettierrc.json'), { useTabs: true, tabWidth: 3 });
  assert.deepEqual(
    styleFromPrettierSource(
      'useTabs: false\ntabWidth: 4\nprintWidth: 100 # wide\noverrides:\n  - files: "*.md"\n    options:\n      tabWidth: 8\n',
      '.prettierrc',
    ),
    {
      useTabs: false,
      tabWidth: 4,
      printWidth: 100,
    },
  );
  assert.deepEqual(styleFromPrettierSource('tabWidth = 6\nuseTabs = true\n', '.prettierrc.toml'), { tabWidth: 6, useTabs: true });
  assert.deepEqual(styleFromPrettierSource('{ broken', '.prettierrc.json'), {});
  // A config of any length is read for style (AGENTS.md rule 11): past the old 65,536 characters.
  assert.deepEqual(styleFromPrettierSource(`{"tabWidth": 4, "x": "${'y'.repeat(100_000)}"}`, '.prettierrc.json'), { tabWidth: 4 });
});

test('JSONC keeps // inside strings and allows trailing commas', () => {
  assert.deepEqual(parseJsonc('{ "url": "https://x.test/a", /* c */ "n": [1, 2,], } // end'), { url: 'https://x.test/a', n: [1, 2] });
  assert.equal(parseJsonc('{ "a": '), undefined);
});

test('Biome and .editorconfig', () => {
  assert.deepEqual(styleFromBiomeSource('{ "formatter": { "indentStyle": "tab", "lineWidth": 120 } }'), { useTabs: true, printWidth: 120 });
  assert.deepEqual(styleFromBiomeSource('{ "linter": {} }'), {});
  assert.deepEqual(styleFromEditorConfig('root = true\n[*.md]\nindent_size = 8\n[*]\nindent_style = space\nindent_size = 4\n'), {
    useTabs: false,
    tabWidth: 4,
  });
  assert.deepEqual(styleFromEditorConfig('[*]\nindent_style = tab\nindent_size = tab\ntab_width = 3\nmax_line_length = off\n'), { useTabs: true, tabWidth: 3 });
  assert.deepEqual(styleFromEditorConfig('[*]\nindent_size = 99\n'), {});
});

test('fragments wrap beside their file and unwrap exactly', () => {
  assert.deepEqual(wrapFragment('file', 'src/pages/a.astro', 'x'), { path: 'src/pages/a.astro', text: 'x' });
  assert.equal(wrapFragment('css', 'src/pages/a.astro', '.a{}').path, 'src/pages/a.css');
  assert.equal(wrapFragment('script', 'src/pages/a.astro', 'let a').path, 'src/pages/a.ts');
  const expression = wrapFragment('expression', 'snippet.ts', 'items.map((item) => item.name)');
  assert.equal(expression.path, 'snippet.tsx');
  assert.deepEqual(unwrapFragment('expression', 'a', 'const __stackiExpression = items.map((item) => item.name);\n'), {
    ok: true,
    value: 'items.map((item) => item.name)',
  });
  assert.deepEqual(unwrapFragment('expression', 'a', 'const __stackiExpression = (\n  <div>\n    {a}\n  </div>\n);\n'), {
    ok: true,
    value: '<div>\n  {a}\n</div>',
  });
  // Prettier's `semi: false` writes no semicolon.
  assert.deepEqual(unwrapFragment('expression', 'a', 'const __stackiExpression = a + b\n'), { ok: true, value: 'a + b' });
  const declarations = wrapFragment('declarations', 'snippet.css', 'color:red;margin:0');
  assert.equal(declarations.path, 'snippet.css');
  assert.deepEqual(unwrapFragment('declarations', 'color:red;\n', '.__stackiDeclarations {\n  color: red;\n  margin: 0;\n}\n'), {
    ok: true,
    value: 'color: red;\nmargin: 0;\n',
  });
});

test('an answer that lost the wrapper is refused', () => {
  assert.deepEqual(unwrapFragment('expression', 'a', 'items.map(f);\n'), { ok: false, error: 'unwrap' });
  assert.deepEqual(unwrapFragment('expression', 'a', 'const __stackiExpression = ;\n'), { ok: false, error: 'unwrap' });
  assert.deepEqual(unwrapFragment('declarations', 'a', 'color: red;\n'), { ok: false, error: 'unwrap' });
});

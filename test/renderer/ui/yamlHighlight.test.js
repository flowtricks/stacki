// Goal: a `.yml` or `.yaml` file is colored wherever Stacki shows code. Reported: `.github/workflows/release.yml`
// opened from the Files panel showed as plain text, because no table named YAML (the Files editor opened it as
// `plaintext`, and CodeBlock had no YAML grammar). Now both tables send `.yml` and `.yaml` to the YAML lexer
// (src/ui/yamlSyntax.ts).
//
// Method: the real modules are bundled with esbuild and driven through their public entries: the Files editor's
// language for a file name (editorLanguageFor), the language CodeBlock and Studio pick for a path or a fence name
// (languageFor, languageNamed), the SEO code view's choice, and the colored lines CodeBlock draws (codeTokenLines). A
// GitHub workflow is the sample: keys, strings, comments, booleans, numbers and a `run: |` block scalar must take the
// colors of the editor's rule table, and every character of the text must come back. The negative space follows: names
// that are not YAML stay out, a block scalar's text that looks like a key or a comment stays text, and the block ends
// at the first line indented no deeper than its key. The editable editor's colors in real Chromium are held by
// yamlHighlightChromium.test.js.

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const KEY = '#80cbc4';
const STRING = '#c3e88d';
const NUMBER = '#f78c6c';
const COMMENT = '#8a8a8a';
const PUNCTUATION = '#89ddff';

const WORKFLOW = [
  '# Builds and publishes a release.',
  'name: Release',
  'on:',
  '  push:',
  '    tags: ["v*"]',
  'jobs:',
  '  build:',
  '    runs-on: macos-latest',
  '    timeout-minutes: 30',
  '    steps:',
  '      - uses: actions/checkout@v4',
  '      - name: "Install"',
  '        run: |',
  '          npm ci # not a comment',
  '          echo key: value',
  '',
  '          npm test',
  '        continue-on-error: false',
].join('\n');

let code;
before(async () => {
  const output = repoPath('node_modules/.stacki-test/yaml-highlight.cjs');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  await build({
    stdin: {
      contents: `
        export { codeLineBatches, codeTokenLines, languageFor, languageNamed } from './src/ui/codeHighlight';
        export { editorLanguageFor } from './src/features/files/fileLanguage';
        export { seoCodeLanguage } from './src/ui/seo/SeoCodeView';
      `,
      resolveDir: ROOT,
      loader: 'ts',
    },
    outfile: output,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
    loader: { '.css': 'empty', '.svg': 'text', '.png': 'empty' },
    logLevel: 'silent',
  });
  delete require.cache[output];
  code = require(output);
});

const sourceOf = (lines) => lines.map((line) => line.map((token) => token.text).join('')).join('\n');
const lineColors = (line) => line.map((token) => [token.text, token.style?.color]);
const colorOf = (line, text) => line.find((token) => token.text === text)?.style?.color;

test('the Files editor opens .yml and .yaml files as YAML, and other names as before', () => {
  const { editorLanguageFor } = code;
  assert.equal(editorLanguageFor('release.yml'), 'yaml');
  assert.equal(editorLanguageFor('pnpm-lock.yaml'), 'yaml');
  assert.equal(editorLanguageFor('pnpm-workspace.YAML'), 'yaml', 'The extension is read without case');
  assert.equal(editorLanguageFor('.env'), 'plaintext');
  assert.equal(editorLanguageFor('notes.txt'), 'plaintext');
  assert.equal(editorLanguageFor('yml'), 'plaintext', 'A bare name is not an extension');
  assert.equal(editorLanguageFor('release.yml.bak'), 'plaintext');
  assert.equal(editorLanguageFor('netlify.toml'), 'toml');
});

test('CodeBlock, Studio and the SEO view pick YAML by path and by fence name', () => {
  const { languageFor, languageNamed, seoCodeLanguage } = code;
  assert.equal(languageFor('.github/workflows/release.yml'), 'yaml');
  assert.equal(languageFor('src/content/home.yaml'), 'yaml');
  assert.equal(languageNamed('yaml'), 'yaml');
  assert.equal(languageNamed('YML'), 'yaml');
  assert.equal(languageNamed('yamlish'), undefined);
  assert.equal(languageFor('release.yml.bak'), undefined);
  assert.equal(seoCodeLanguage('public/robots.yml'), 'yaml');
  assert.equal(seoCodeLanguage('src/data/seo.yaml'), 'yaml');
});

test('a workflow is colored by kind and keeps every character', () => {
  const lines = code.codeTokenLines(WORKFLOW, 'yaml');
  assert.equal(sourceOf(lines), WORKFLOW);
  assert.equal(lines.length, WORKFLOW.split('\n').length);
  assert.deepEqual(lineColors(lines[0]), [['# Builds and publishes a release.', COMMENT]]);
  assert.equal(colorOf(lines[1], 'name'), KEY);
  assert.equal(colorOf(lines[1], ':'), PUNCTUATION);
  assert.equal(colorOf(lines[1], 'Release'), STRING);
  assert.equal(colorOf(lines[4], '"v*"'), STRING);
  assert.equal(colorOf(lines[8], '30'), NUMBER);
  assert.equal(colorOf(lines[10], '-'), PUNCTUATION);
  assert.equal(colorOf(lines[10], 'actions/checkout@v4'), STRING);
  assert.equal(colorOf(lines[11], '"Install"'), STRING);
  assert.equal(colorOf(lines[17], 'false'), NUMBER, 'A boolean takes the constants color');
  const kinds = new Set([colorOf(lines[1], 'name'), colorOf(lines[1], 'Release'), lines[0][0].style?.color]);
  assert.equal(kinds.size, 3, 'A key, a string and a comment are three different colors');
});

test('a block scalar is text to its end, and YAML again after it', () => {
  const lines = code.codeTokenLines(WORKFLOW, 'yaml');
  assert.equal(colorOf(lines[12], '|'), PUNCTUATION, 'The block indicator is marked');
  assert.deepEqual(lineColors(lines[13]).at(-1), ['npm ci # not a comment', STRING], 'A # inside the block is text');
  assert.deepEqual(lineColors(lines[14]).at(-1), ['echo key: value', STRING], 'A key inside the block is text');
  assert.deepEqual(lines[15], [], 'A blank line inside the block stays empty');
  assert.deepEqual(lineColors(lines[16]).at(-1), ['npm test', STRING], 'A blank line does not end the block');
  assert.equal(colorOf(lines[17], 'continue-on-error'), KEY, 'The first line back at the key indentation is YAML');
});

test('a folded block, a document marker and text that cannot be read keep their text', () => {
  const sample = ['---', 'description: >-', '  Folded # text', 'next: ~', 'broken: "unterminated', ': {]'].join('\n');
  const lines = code.codeTokenLines(sample, 'yaml');
  assert.equal(sourceOf(lines), sample);
  assert.equal(lines[0][0].text, '---');
  assert.notEqual(lines[0][0].style, undefined, 'The document marker is colored');
  assert.equal(colorOf(lines[1], '>-'), PUNCTUATION);
  assert.deepEqual(lineColors(lines[2]).at(-1), ['Folded # text', STRING]);
  assert.equal(colorOf(lines[3], 'next'), KEY);
  assert.equal(colorOf(lines[3], '~'), NUMBER, 'null takes the constants color');
  assert.equal(colorOf(lines[4], '"unterminated'), STRING);
});

test('a lockfile of any length is colored in batches that join to the whole file', async () => {
  const entries = [];
  for (let index = 0; index < 4_000; index++) {
    entries.push(`  /package-${index}@1.0.${index}:`, `    resolution: {integrity: sha512-${index}}`, '    dev: false');
  }
  const lockfile = ['lockfileVersion: 5.4', 'packages:', ...entries].join('\n');
  const lines = [];
  for await (const batch of code.codeLineBatches(lockfile, 'yaml')) {
    lines.push(...batch);
  }
  assert.equal(sourceOf(lines), lockfile);
  assert.equal(colorOf(lines.at(-2), 'resolution'), KEY, 'The end of the file is colored too');
});

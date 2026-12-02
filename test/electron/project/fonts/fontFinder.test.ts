// Goal: "Needs attention" says only what is real. CSS-wide keywords (`inherit`, `initial`, `unset`, `revert`,
// `revert-layer`), `var()` values, generic families, system font stacks, fallback lists whose first family is
// loaded, and variables set in a template's inline style are never flagged; a family nothing loads and a variable
// nothing defines still are. Method: one project per CSS value, read by the service, its problems compared.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { plainFontPort } from '#dist/electron/project/fonts/fontFiles.js';
import { testFontService } from '../../../helpers/fontServiceHost.ts';

const CONFIG = [
  "import { defineConfig, fontProviders } from 'astro/config';",
  'export default defineConfig({',
  "  fonts: [{ name: 'Fraunces', cssVariable: '--font-fraunces', provider: fontProviders.google(), weights: [400], styles: ['normal'], subsets: ['latin'], fallbacks: ['serif'] }],",
  '});',
  '',
].join('\n');

function problemsFor(css: string, template = '<p>Hi</p>'): readonly string[] {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-font-finder-')));
  const files: Readonly<Record<string, string>> = {
    'package.json': '{}\n',
    'node_modules/astro/package.json': '{ "version": "7.4.13" }\n',
    'astro.config.mjs': CONFIG,
    'src/layouts/Base.astro':
      '---\nimport { Font } from \'astro:assets\';\nimport \'../styles/global.css\';\n---\n<html><head><meta charset="utf-8" /><Font cssVariable="--font-fraunces" /></head><body><slot /></body></html>\n',
    'src/pages/index.astro': `---\nimport Base from '../layouts/Base.astro';\n---\n<Base>${template}</Base>\n`,
    'src/styles/global.css': css,
  };
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
  const state = testFontService({ port: plainFontPort }).read(root, { fonts: true, code: true, assets: true });
  assert.ok(state.ok);
  return state.value.problems.map((problem) => `${problem.code}:${problem.subject}`);
}

const QUIET: readonly string[] = [
  'inherit',
  'INHERIT',
  'initial',
  'unset',
  'revert',
  'revert-layer',
  'var(--font-fraunces)',
  'var(--font-fraunces), serif',
  'var(--nothing, inherit)',
  'sans-serif',
  'monospace',
  'system-ui',
  'ui-monospace',
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  'BlinkMacSystemFont, sans-serif',
  '"Segoe UI", sans-serif',
  'Menlo, Consolas, monospace',
  '"Fraunces", Georgia, serif',
  'fraunces',
];

test('keywords, variables, generic families, system stacks and loaded families are never flagged', () => {
  for (const value of QUIET) {
    assert.deepEqual(problemsFor(`.footer { font-family: ${value}; }\n`), [], value);
  }
});

test('a family nothing loads and a variable nothing defines are still flagged, once each', () => {
  assert.deepEqual(problemsFor('h1 { font-family: "Comic Neue", serif; }\nh2 { font-family: "Comic Neue"; }\n'), ['name-not-loaded:Comic Neue']);
  assert.deepEqual(problemsFor('p { font-family: var(--brand-font); }\n'), ['variable-undefined:--brand-font']);
});

test('a variable set in a template’s inline style is defined', () => {
  assert.deepEqual(problemsFor('p { font-family: var(--brand-font); }\n', '<p style="--brand-font: var(--font-fraunces)">Hi</p>'), []);
});

// The command lines Stacki gives the project's own tools, made here and nowhere else (docs/lint-audits.md, "Running
// the tools"). Every flag that matters is written out rather than left to the tool's default: the output format, where
// it goes, which files. Paths are passed as arguments, never through a shell.
import type { LintRunScope, LintTool } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import { LINT_GENERATED_GLOBS } from '../../../shared/properties/lintAudits/lintGenerated';

/** Files Stylelint reads on a project run: stylesheets and the `<style>` blocks of component files. */
const STYLELINT_PROJECT_GLOB = '**/*.{css,pcss,scss,sass,less,astro,html,vue,svelte}';
/** Generated and vendored folders (lintGenerated.ts) and Lighthouse CI's reports are not the project's source. */
const STYLELINT_IGNORED = [...LINT_GENERATED_GLOBS, '.lighthouseci/**'];

/** A file whose effective config stands for the project's when no real file is named: the tools accept a path that does not exist. */
export const REPRESENTATIVE_FILES: Readonly<Record<Exclude<LintTool, 'lighthouse'>, readonly string[]>> = {
  eslint: ['src/pages/index.astro', 'src/scripts/index.js', 'src/scripts/index.ts'],
  stylelint: ['src/pages/index.astro', 'src/styles/global.css'],
};

export function eslintRunArguments(scope: LintRunScope): readonly string[] {
  const files = scope.kind === 'file' ? ['--no-warn-ignored', scope.file] : ['.'];
  return ['--format', 'json-with-metadata', ...files];
}

export function eslintPrintConfigArguments(file: string): readonly string[] {
  return ['--print-config', file];
}

/** Stylelint 16 and later print a report to stderr, so the JSON goes to a file of Stacki's (`--output-file`). */
export function stylelintRunArguments(scope: LintRunScope, outputFile: string): readonly string[] {
  const files = scope.kind === 'file' ? [scope.file] : [STYLELINT_PROJECT_GLOB, ...STYLELINT_IGNORED.flatMap((pattern) => ['--ignore-pattern', pattern])];
  return [...files, '--formatter', 'json', '--output-file', outputFile, '--allow-empty-input'];
}

export function stylelintPrintConfigArguments(file: string): readonly string[] {
  return ['--print-config', file];
}

/** Lighthouse CI's whole run (collect, assert, and upload only when the config asks for it), as the project set it up. */
export function lighthouseRunArguments(): readonly string[] {
  return ['autorun'];
}

/**
 * Prints the description and docs link ESLint's own rules and plugins give for every rule a file's config runs
 * (`meta.docs.description`, `meta.docs.url`, `meta.fixable`), through the project's ESLint API: the CLI's
 * `json-with-metadata` names only rules that reported something. Run with `node --input-type=module -e`, the project
 * as working directory and the files as arguments; it prints one JSON object and nothing else.
 */
export const ESLINT_DESCRIBE_SCRIPT = [
  "import { createRequire } from 'node:module';",
  "import { join } from 'node:path';",
  "import { pathToFileURL } from 'node:url';",
  "const require = createRequire(join(process.cwd(), 'package.json'));",
  "const { ESLint } = await import(pathToFileURL(require.resolve('eslint')).href);",
  'const engine = new ESLint({ cwd: process.cwd() });',
  'const described = {};',
  'for (const file of process.argv.slice(1)) {',
  '  const config = await engine.calculateConfigForFile(file);',
  '  for (const id of Object.keys(config?.rules ?? {})) {',
  "    const slash = id.lastIndexOf('/');",
  "    const plugin = config.plugins?.[slash < 0 ? '@' : id.slice(0, slash)];",
  '    const meta = plugin?.rules?.[slash < 0 ? id : id.slice(slash + 1)]?.meta;',
  '    described[id] ??= { description: meta?.docs?.description, url: meta?.docs?.url, fixable: meta?.fixable };',
  '  }',
  '}',
  'process.stdout.write(JSON.stringify(described));',
].join('\n');

/**
 * Prints a Lighthouse CI config written as code as JSON, the way Lighthouse CI itself loads it (require, or import
 * for an ES module). Stacki never parses the file; the project's Node evaluates it, as `lhci` would.
 */
export const LIGHTHOUSE_CONFIG_SCRIPT = [
  "import { createRequire } from 'node:module';",
  "import { join } from 'node:path';",
  "import { pathToFileURL } from 'node:url';",
  'const file = join(process.cwd(), process.argv[1]);',
  "const loaded = file.endsWith('.mjs') ? (await import(pathToFileURL(file).href)).default : createRequire(file)(file);",
  'process.stdout.write(JSON.stringify(loaded ?? {}));',
].join('\n');

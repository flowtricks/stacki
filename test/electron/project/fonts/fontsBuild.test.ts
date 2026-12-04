// Goal: what the Fonts screen writes is what real Astro builds. A page that asks for a font that is not set up
// fails the build with Astro's FontFamilyNotFound; the finder names it; the one-click upload setup repairs it,
// and the built page then carries the font's CSS variable and the preload link for its regular face only. Every
// online provider's entry (Google, Fontsource, Bunny, Fontshare, Adobe, npm, Google Icons; written, not built, so no test
// contacts a provider) passes Astro's own font schema.
// Method: a small Astro site under the OS temp directory, its node_modules linked to the Astro that Studio
// installs (studio/node_modules, 7.4.13), driven through the same service Desktop calls, and `astro build` run
// on it. Without that Astro installed the suite says so and skips.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { plainFontPort } from '#dist/electron/project/fonts/fontFiles.js';
import { fontTagCode } from '#dist/electron/project/fonts/fontHead.js';
import { testFontService } from '../../../helpers/fontServiceHost.ts';

const ASTRO_BIN = path.resolve('studio/node_modules/astro/bin/astro.mjs');
const INTER = path.resolve('studio/test/fixtures/site/src/assets/fonts/inter-regular.woff2');
// A build of this small site takes seconds; this bound only stops a hung one.
const BUILD_TIMEOUT_MS = 180_000;
const ALL = { fonts: true, code: true, assets: true };

const SITE: Readonly<Record<string, string>> = {
  'package.json': '{ "name": "fonts-build", "type": "module", "private": true }\n',
  'astro.config.mjs': "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({});\n",
  'src/layouts/Base.astro':
    '---\nimport { Font } from \'astro:assets\';\n---\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n    <Font cssVariable="--font-clash" />\n    <title>Fonts</title>\n  </head>\n  <body><slot /></body>\n</html>\n',
  'src/pages/index.astro': '---\nimport Base from \'../layouts/Base.astro\';\n---\n<Base><h1 style="font-family: var(--font-clash)">Hello</h1></Base>\n',
};

function build(project: string): { readonly status: number | undefined; readonly output: string } {
  const environment: NodeJS.ProcessEnv = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' };
  delete environment['ELECTRON_RUN_AS_NODE'];
  const run = spawnSync(process.execPath, [ASTRO_BIN, 'build'], { cwd: project, encoding: 'utf8', timeout: BUILD_TIMEOUT_MS, env: environment });
  return { status: run.status ?? undefined, output: `${run.stdout}\n${run.stderr}` };
}

test('FontFamilyNotFound is found, repaired by an upload, and the repaired site builds with the font', async (context) => {
  if (!fs.existsSync(ASTRO_BIN)) {
    context.skip('Astro is not installed in studio/node_modules');
    return;
  }
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-fonts-build-')));
  context.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const project = path.join(parent, 'site');
  for (const [file, text] of Object.entries(SITE)) {
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), text);
  }
  fs.symlinkSync(path.resolve('studio/node_modules'), path.join(project, 'node_modules'), 'dir');

  const broken = build(project);
  assert.notEqual(broken.status, 0, 'the unconfigured font fails the build');
  assert.match(broken.output, /FontFamilyNotFound|--font-clash/);

  const service = testFontService({ port: plainFontPort });
  const described = service.read(project, ALL);
  assert.ok(described.ok);
  assert.deepEqual(
    described.value.problems.map((problem) => `${problem.code} ${problem.subject}`),
    ['tag-not-configured --font-clash'],
  );
  const chosen = path.join(parent, 'Clash-Regular.woff2');
  fs.copyFileSync(INTER, chosen);
  const inspected = await service.inspect(project, { paths: [chosen], projectFiles: [] }, ALL);
  assert.ok(inspected.ok);
  const file = inspected.value.files[0];
  assert.ok(file?.kind === 'ready');
  const setUp = service.setUp(
    project,
    {
      revision: described.value.revision,
      family: 'Clash Display',
      cssVariable: '--font-clash',
      fallback: 'sans-serif',
      preload: true,
      // The tag is already there: the fix only sets the font up.
      head: undefined,
      source: { kind: 'upload', faces: [{ token: file.token, weight: '400', style: 'normal' }] },
    },
    ALL,
  );
  assert.ok(setUp.ok, setUp.ok ? '' : setUp.error.code);
  assert.deepEqual(setUp.value.state.problems, []);

  // The preload filter is the one Stacki writes for "Load early": the regular upright face only.
  const layout = path.join(project, 'src/layouts/Base.astro');
  fs.writeFileSync(
    layout,
    fs.readFileSync(layout, 'utf8').replace('<Font cssVariable="--font-clash" />', fontTagCode({ cssVariable: '--font-clash', preload: true })),
  );
  const repaired = build(project);
  assert.equal(repaired.status, 0, repaired.output);
  const page = fs.readFileSync(path.join(project, 'dist/index.html'), 'utf8');
  assert.match(page, /--font-clash:/, 'the font variable is defined');
  assert.match(page, /font-family:\s*"?Clash Display/i, 'the face is declared under its family');
  const preloads = [...page.matchAll(/<link rel="preload"[^>]*as="font"[^>]*>/g)];
  assert.equal(preloads.length, 1, 'only the regular face is preloaded');
  const fonts = fs.readdirSync(path.join(project, 'dist/_astro/fonts'));
  assert.ok(
    fonts.some((name) => name.endsWith('.woff2')),
    'the uploaded file is served from the site itself',
  );
});

test('an online entry Stacki writes passes Astro’s own font schema', async (context) => {
  if (!fs.existsSync(ASTRO_BIN)) {
    context.skip('Astro is not installed in studio/node_modules');
    return;
  }
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-fonts-schema-')));
  context.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const project = path.join(parent, 'site');
  for (const [file, text] of Object.entries(SITE)) {
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), text);
  }
  fs.symlinkSync(path.resolve('studio/node_modules'), path.join(project, 'node_modules'), 'dir');
  const service = testFontService({ port: plainFontPort });
  const described = service.read(project, ALL);
  assert.ok(described.ok);
  // One entry per online provider, each as Astro takes it (fontProviderRegistry.ts).
  const sources = [
    { family: 'Roboto', cssVariable: '--font-roboto', choice: { provider: 'google' } },
    { family: 'Inter', cssVariable: '--font-inter', choice: { provider: 'fontsource' } },
    { family: 'Lobster', cssVariable: '--font-lobster', choice: { provider: 'bunny' } },
    { family: 'Satoshi', cssVariable: '--font-satoshi', choice: { provider: 'fontshare' } },
    { family: 'Proxima Nova', cssVariable: '--font-proxima', choice: { provider: 'adobe', project: 'nfx3ygt' } },
    { family: 'DM Sans', cssVariable: '--font-dm-sans', choice: { provider: 'npm', package: '@fontsource/dm-sans' } },
    { family: 'Material Symbols Outlined', cssVariable: '--font-icons', choice: { provider: 'googleicons' } },
  ] as const;
  for (const { family, cssVariable, choice } of sources) {
    const state = service.read(project, ALL);
    assert.ok(state.ok);
    const written = service.setUp(
      project,
      {
        revision: state.value.revision,
        family,
        cssVariable,
        fallback: 'sans-serif',
        preload: false,
        head: 'src/layouts/Base.astro',
        source: { kind: 'online', weights: [400, 700], italic: true, subsets: ['latin'], ...choice },
      },
      ALL,
    );
    assert.ok(written.ok, written.ok ? '' : `${choice.provider}: ${written.error.code}`);
  }
  // Loading the config runs only its own module: fontProviders.<name>() makes an object and fetches nothing.
  const loaded: unknown = await import(pathToFileURL(path.join(project, 'astro.config.mjs')).href);
  const schema: unknown = await import(pathToFileURL(path.resolve('studio/node_modules/astro/dist/assets/fonts/config.js')).href);
  assert.ok(typeof loaded === 'object' && loaded !== null && 'default' in loaded);
  assert.ok(typeof schema === 'object' && schema !== null && 'FontFamilySchema' in schema);
  const config = loaded.default;
  const family = schema.FontFamilySchema;
  assert.ok(typeof config === 'object' && config !== null && 'fonts' in config && Array.isArray(config.fonts));
  assert.ok(typeof family === 'object' && family !== null && 'safeParse' in family && typeof family.safeParse === 'function');
  assert.equal(config.fonts.length, sources.length);
  for (const entry of config.fonts) {
    const parsed: unknown = Reflect.apply(family.safeParse, family, [entry]);
    assert.ok(typeof parsed === 'object' && parsed !== null && 'success' in parsed && parsed.success === true, JSON.stringify(parsed));
  }
});

// Goal: what "Move to Astro fonts" writes is what real Astro builds. A site that loads a family with hand-written
// `@font-face` rules over a file in `public/` is moved: the file is copied into `src/assets/fonts`, the family is
// added to astro.config with its `<Font>` tag, its role variable points at Astro's variable, and `astro build`
// succeeds with the font served from the site itself, the original rules left in place. A Google link moved the
// same way (written, not built, so no test contacts Google) passes Astro's own font schema.
// Method: a small Astro site under the OS temp directory, its node_modules linked to the Astro Studio installs
// (studio/node_modules, 7.4.13), driven through the service Desktop calls. Without that Astro the suite skips.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { plainFontPort } from '#dist/electron/project/fonts/fontFiles.js';
import { testFontService } from '../../../helpers/fontServiceHost.ts';
import { linkStudioModules } from '../../../helpers/linkedStudioModules.ts';
import { removeFolder } from '../../../helpers/removeFolder.ts';

const ASTRO_BIN = path.resolve('studio/node_modules/astro/bin/astro.mjs');
const INTER = path.resolve('studio/test/fixtures/site/src/assets/fonts/inter-regular.woff2');
// A build of this small site takes seconds; this bound only stops a hung one.
const BUILD_TIMEOUT_MS = 180_000;
const ALL = { fonts: true, code: true, assets: true };

const SITE: Readonly<Record<string, string>> = {
  'package.json': '{ "name": "fonts-migrate", "type": "module", "private": true }\n',
  // Its own cache folder, kept beside the site's own node_modules (linkedStudioModules.ts) as a second guard.
  'astro.config.mjs': "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({ cacheDir: './.astro-cache' });\n",
  'src/styles/global.css':
    '@font-face { font-family: "Old Inter"; src: url("/fonts/inter.woff2") format("woff2"); font-weight: 400; font-style: normal; }\n:root { --body-font: "Old Inter", sans-serif; }\nbody { font-family: var(--body-font); }\n',
  'src/layouts/Base.astro':
    '---\nimport \'../styles/global.css\';\n---\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n    <link href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&display=swap" rel="stylesheet" />\n    <title>Fonts</title>\n  </head>\n  <body><slot /></body>\n</html>\n',
  'src/pages/index.astro': "---\nimport Base from '../layouts/Base.astro';\n---\n<Base><h1>Hello</h1></Base>\n",
};

function site(parent: string): string {
  const project = path.join(parent, 'site');
  for (const [file, text] of Object.entries(SITE)) {
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), text);
  }
  fs.mkdirSync(path.join(project, 'public/fonts'), { recursive: true });
  fs.copyFileSync(INTER, path.join(project, 'public/fonts/inter.woff2'));
  linkStudioModules(path.join(project, 'node_modules'));
  return project;
}

function build(project: string): { readonly status: number | undefined; readonly output: string } {
  const environment: NodeJS.ProcessEnv = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' };
  delete environment['ELECTRON_RUN_AS_NODE'];
  const run = spawnSync(process.execPath, [ASTRO_BIN, 'build'], { cwd: project, encoding: 'utf8', timeout: BUILD_TIMEOUT_MS, env: environment });
  return { status: run.status ?? undefined, output: `${run.stdout}\n${run.stderr}` };
}

test('a hand-written @font-face family moved to Astro fonts builds, served from the site itself', (context) => {
  if (!fs.existsSync(ASTRO_BIN) || !fs.existsSync(INTER)) {
    context.skip('Astro or the Inter fixture is not installed');
    return;
  }
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-fonts-migrate-')));
  context.after(() => removeFolder(parent));
  const project = site(parent);
  const service = testFontService({ port: plainFontPort });
  const state = service.read(project, ALL);
  assert.ok(state.ok);
  const moved = service.change(
    project,
    {
      kind: 'migrate',
      revision: state.value.revision,
      setup: { kind: 'font-face', file: 'src/styles/global.css', family: 'Old Inter' },
      head: 'src/layouts/Base.astro',
      connectRoles: true,
    },
    ALL,
  );
  assert.ok(moved.ok, moved.ok ? '' : moved.error.code);
  assert.equal(fs.existsSync(path.join(project, 'src/assets/fonts/inter.woff2')), true);
  assert.equal(fs.existsSync(path.join(project, 'public/fonts/inter.woff2')), true, 'the original stays');
  const built = build(project);
  assert.equal(built.status, 0, built.output.slice(-2000));
  const page = fs.readFileSync(path.join(project, 'dist/index.html'), 'utf8');
  assert.match(page, /--font-old-inter/, 'the page carries Astro’s variable');
  const fonts = fs.readdirSync(path.join(project, 'dist/_astro/fonts'));
  assert.ok(fonts.some((name) => name.endsWith('.woff2')));
});

test('a moved Google link passes Astro’s own font schema', async (context) => {
  if (!fs.existsSync(ASTRO_BIN) || !fs.existsSync(INTER)) {
    context.skip('Astro or the Inter fixture is not installed');
    return;
  }
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-fonts-migrate-schema-')));
  context.after(() => removeFolder(parent));
  const project = site(parent);
  const service = testFontService({ port: plainFontPort });
  const state = service.read(project, ALL);
  assert.ok(state.ok);
  const moved = service.change(
    project,
    {
      kind: 'migrate',
      revision: state.value.revision,
      setup: { kind: 'google-link', file: 'src/layouts/Base.astro', family: 'DM Mono' },
      head: undefined,
      connectRoles: false,
    },
    ALL,
  );
  assert.ok(moved.ok, moved.ok ? '' : moved.error.code);
  const loaded: unknown = await import(pathToFileURL(path.join(project, 'astro.config.mjs')).href);
  const schema: unknown = await import(pathToFileURL(path.resolve('studio/node_modules/astro/dist/assets/fonts/config.js')).href);
  assert.ok(typeof loaded === 'object' && loaded !== null && 'default' in loaded);
  assert.ok(typeof schema === 'object' && schema !== null && 'FontFamilySchema' in schema);
  const config = loaded.default;
  const family = schema.FontFamilySchema;
  assert.ok(typeof config === 'object' && config !== null && 'fonts' in config && Array.isArray(config.fonts));
  assert.ok(typeof family === 'object' && family !== null && 'safeParse' in family && typeof family.safeParse === 'function');
  const parsed: unknown = Reflect.apply(family.safeParse, family, [config.fonts[0]]);
  assert.ok(typeof parsed === 'object' && parsed !== null && 'success' in parsed && parsed.success === true, JSON.stringify(parsed));
});

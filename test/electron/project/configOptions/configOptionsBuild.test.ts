// Goal: what the Config screen writes is a config real Astro accepts and builds as asked. A set of options written
// through the service (a build folder, page files, an asset folder name, HTML compression off, a component style
// method, an import shortcut under `vite.resolve.alias`, and `vite.build.cssTarget` created where no `vite` block
// exists) passes Astro's own schema and builds; the output shows each one: files land in the new folder as
// `about.html`, stylesheets under the new asset folder name, the HTML keeps its line breaks, scoped styles use classes, the aliased
// import resolves, and CSS nesting is flattened for an older CSS target but kept for `esnext`.
// Method: a small Astro site under the OS temp directory, its node_modules a folder of its own linking each of Studio's installs
// (studio/node_modules, Astro 7.4.13, Vite 8; linkedStudioModules.ts says why not one link), driven through the service Desktop calls, and `astro build` run on it.
// Without that Astro installed the suite says so and skips. Nothing reaches the network.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { plainTextPort } from '#dist/electron/project/changeSteps/textFiles.js';
import { ConfigOptionsService } from '#dist/electron/project/configOptions/configOptionsService.js';
import { parseConfigChangeRequest } from '#dist/shared/properties/configOptions/configOptionsContract.js';
import { linkStudioModules } from '../../../helpers/linkedStudioModules.ts';
import { removeFolder } from '../../../helpers/removeFolder.ts';

const ASTRO_BIN = path.resolve('studio/node_modules/astro/bin/astro.mjs');
// A build of this small site takes seconds; this bound only stops a hung one.
const BUILD_TIMEOUT_MS = 180_000;
const ALL = { config: true, code: true };

const SITE: Readonly<Record<string, string>> = {
  'package.json': '{ "name": "config-options-build", "type": "module", "private": true }\n',
  'astro.config.mjs': "import { defineConfig } from 'astro/config';\n\n// Our site.\nexport default defineConfig({\n  site: 'https://example.com',\n});\n",
  'src/styles/site.css': '.card {\n  color: rebeccapurple;\n  .title {\n    color: tomato;\n  }\n}\n',
  'src/lib/greeting.ts': "export const greeting = 'Hello from the alias';\n",
  'src/layouts/Base.astro':
    '---\nimport \'../styles/site.css\';\n---\n<html lang="en">\n  <head><meta charset="utf-8" /><title>Site</title></head>\n  <body>\n    <slot />\n  </body>\n</html>\n',
  'src/pages/index.astro':
    '---\nimport Base from \'../layouts/Base.astro\';\nimport { greeting } from \'@lib/greeting\';\n---\n<Base><h1 class="card">{greeting}</h1><p class="note">Note</p></Base>\n<style>\n  .note { color: teal; }\n</style>\n',
  'src/pages/about.astro': "---\nimport Base from '../layouts/Base.astro';\n---\n<Base><h1>About</h1></Base>\n",
};

function build(project: string): void {
  const environment: NodeJS.ProcessEnv = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' };
  delete environment['ELECTRON_RUN_AS_NODE'];
  const run = spawnSync(process.execPath, [ASTRO_BIN, 'build'], { cwd: project, encoding: 'utf8', timeout: BUILD_TIMEOUT_MS, env: environment });
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
}

function site(context: { readonly after: (fn: () => void) => void }): string {
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-config-build-')));
  context.after(() => removeFolder(parent));
  const project = path.join(parent, 'site');
  for (const [file, text] of Object.entries(SITE)) {
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), text);
  }
  linkStudioModules(path.join(project, 'node_modules'));
  return project;
}

function change(service: ConfigOptionsService, project: string, changes: readonly { readonly id: string; readonly value?: unknown }[]): void {
  const state = service.read(project, ALL);
  assert.ok(state.ok);
  assert.equal(state.value.block, undefined, 'Studio’s Astro 7 may be written');
  const written = service.change(project, parseConfigChangeRequest({ revision: state.value.revision, changes }), ALL);
  assert.ok(written.ok, JSON.stringify(written));
}

function builtCss(folder: string): string {
  const files = fs.readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.css'));
  return files.map((file) => fs.readFileSync(path.join(folder, file), 'utf8')).join('\n');
}

test('options written by the Config screen pass Astro’s schema and build as asked', (context) => {
  if (!fs.existsSync(ASTRO_BIN)) {
    context.skip('Astro is not installed in studio/node_modules');
    return;
  }
  const project = site(context);
  const service = new ConfigOptionsService({ port: plainTextPort });
  change(service, project, [
    { id: 'outDir', value: './build' },
    { id: 'build.format', value: 'file' },
    { id: 'build.assets', value: 'static-assets' },
    { id: 'build.inlineStylesheets', value: 'never' },
    { id: 'compressHTML', value: false },
    { id: 'scopedStyleStrategy', value: 'class' },
    { id: 'vite.resolve.alias', value: { '@lib': '/src/lib' } },
    { id: 'vite.build.cssTarget', value: 'chrome100' },
  ]);
  const config = fs.readFileSync(path.join(project, 'astro.config.mjs'), 'utf8');
  assert.match(config, /\/\/ Our site\./, 'the comment stays');
  assert.ok(config.includes("  vite: {\n    build: { cssTarget: 'chrome100' },\n    resolve: {\n      alias: { '@lib': '/src/lib' },\n    },\n  },"), config);
  build(project);
  const output = path.join(project, 'build');
  assert.ok(fs.existsSync(path.join(output, 'about.html')), 'page files, in the new build folder');
  assert.ok(!fs.existsSync(path.join(project, 'dist')), 'nothing in the old folder');
  assert.ok(fs.existsSync(path.join(output, 'static-assets')), 'assets under the new name');
  const home = fs.readFileSync(path.join(output, 'index.html'), 'utf8');
  assert.match(home, /Hello from the alias/, 'the aliased import resolved');
  assert.match(home, /\n/, 'HTML compression is off: line breaks stay');
  assert.match(home, /class="note astro-[a-z0-9]+"/i, 'scoped styles use a class');
  const older = builtCss(output);
  assert.match(older, /\.card \.title\s*\{/, 'nesting is flattened for Chrome 100');

  change(service, project, [{ id: 'vite.build.cssTarget', value: 'esnext' }]);
  removeFolder(output);
  build(project);
  const modern = builtCss(output);
  assert.doesNotMatch(modern, /\.card \.title\s*\{/, 'esnext keeps nesting');
  assert.match(modern, /\.card\s*\{[^}]*\.title\s*\{/, 'the nested rule is inside .card');
});

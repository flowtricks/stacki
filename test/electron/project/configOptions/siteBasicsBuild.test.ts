// Goal: what Settings > Config and Redirects write is what real Astro builds. Changing the web address,
// base path, trailing slash and build format through the Config service (the old Site screen's basics) changes the built site the way the screen's
// preview said (addresses, asset paths, file layout); a redirect saved to astro.config, with no hosting adapter,
// builds as a small page that forwards visitors (instantly for a permanent one, after two seconds for a
// temporary one) and asks search engines not to index it; a redirect saved to `_redirects` is published as that
// file, unchanged, for the host to answer with a real 301.
// Method: a small Astro site under the OS temp directory, its node_modules a folder of its own linking each of the Astro Studio installs
// (studio/node_modules, 7.4.13; linkedStudioModules.ts says why not one link), driven through the same services Desktop calls, and `astro build` run on it.
// Without that Astro installed the suite says so and skips. Nothing reaches the network.
// The site's folder is named by its long real path (longTemporaryFolder.ts): on Windows an 8.3 short temporary path
// makes Astro attach no stylesheet to any page, which the base-path asset check would read as a base-path bug.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { plainTextPort } from '#dist/electron/project/changeSteps/textFiles.js';
import { RedirectsService } from '#dist/electron/project/redirects/redirectsService.js';
import { ConfigOptionsService } from '#dist/electron/project/configOptions/configOptionsService.js';
import { longTemporaryFolder } from '../../../helpers/longTemporaryFolder.ts';
import { linkStudioModules } from '../../../helpers/linkedStudioModules.ts';
import { removeFolder } from '../../../helpers/removeFolder.ts';

const ASTRO_BIN = path.resolve('studio/node_modules/astro/bin/astro.mjs');
// A build of this small site takes seconds; this bound only stops a hung one.
const BUILD_TIMEOUT_MS = 180_000;
const ALL = { siteSettings: true, code: true };
const CONFIG = { config: true, code: true };

const SITE: Readonly<Record<string, string>> = {
  'package.json': '{ "name": "site-settings-build", "type": "module", "private": true }\n',
  'astro.config.mjs':
    "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({\n  site: 'https://old.example.com',\n  build: { inlineStylesheets: 'never' },\n});\n",
  'src/styles/site.css': 'body { color: rebeccapurple; }\n',
  'src/layouts/Base.astro':
    '---\nimport \'../styles/site.css\';\nconst canonical = new URL(Astro.url.pathname, Astro.site);\n---\n<html lang="en"><head><meta charset="utf-8" /><link rel="canonical" href={canonical.href} /><title>Site</title></head><body><p id="path">{Astro.url.pathname}</p><p id="base">{import.meta.env.BASE_URL}</p><slot /></body></html>\n',
  'src/pages/index.astro': "---\nimport Base from '../layouts/Base.astro';\n---\n<Base><h1>Home</h1></Base>\n",
  'src/pages/about.astro': "---\nimport Base from '../layouts/Base.astro';\n---\n<Base><h1>About</h1></Base>\n",
};

function build(project: string): void {
  const environment: NodeJS.ProcessEnv = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' };
  delete environment['ELECTRON_RUN_AS_NODE'];
  removeFolder(path.join(project, 'dist'));
  const run = spawnSync(process.execPath, [ASTRO_BIN, 'build'], { cwd: project, encoding: 'utf8', timeout: BUILD_TIMEOUT_MS, env: environment });
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
}

function site(context: { readonly after: (fn: () => void) => void }, extra: Readonly<Record<string, string>> = {}): string {
  const parent = longTemporaryFolder('stacki-site-build-');
  context.after(() => removeFolder(parent));
  const project = path.join(parent, 'site');
  for (const [file, text] of Object.entries({ ...SITE, ...extra })) {
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), text);
  }
  linkStudioModules(path.join(project, 'node_modules'));
  return project;
}

const built = (project: string, file: string): string => fs.readFileSync(path.join(project, 'dist', file), 'utf8');

test('site address, base path, trailing slash and build format change the built site as previewed', (context) => {
  if (!fs.existsSync(ASTRO_BIN)) {
    context.skip('Astro is not installed in studio/node_modules');
    return;
  }
  const project = site(context);
  build(project);
  assert.match(built(project, 'about/index.html'), /rel="canonical" href="https:\/\/old\.example\.com\/about\/?"/);
  assert.match(built(project, 'about/index.html'), /<p id="base">\/<\/p>/);
  assert.match(built(project, 'about/index.html'), /href="\/_astro\/[^"]+\.css"/, 'the stylesheet is linked before any change');

  const service = new ConfigOptionsService({ port: plainTextPort });
  const state = service.read(project, CONFIG);
  assert.ok(state.ok);
  const request = {
    revision: state.value.revision,
    changes: [
      { id: 'site', value: 'https://new.example.com' },
      { id: 'base', value: '/docs' },
      { id: 'trailingSlash', value: 'never' },
    ],
  } as const;
  const plan = service.preview(project, request, CONFIG);
  assert.ok(plan.ok);
  const about = plan.value.impact.examples.find((example) => example.before.endsWith('/about/'));
  assert.equal(about?.after, 'https://new.example.com/docs/about');
  assert.ok(service.change(project, request, CONFIG).ok);
  build(project);
  const page = built(project, 'about/index.html');
  assert.match(page, /rel="canonical" href="https:\/\/new\.example\.com\/docs\/about"/, 'the new address and base, without the slash');
  assert.match(page, /<p id="path">\/docs\/about<\/p>/);
  assert.match(page, /<p id="base">\/docs<\/p>/);
  assert.match(page, /href="\/docs\/_astro\/[^"]+\.css"/, 'assets are served under the base');

  const next = service.read(project, CONFIG);
  assert.ok(next.ok);
  assert.ok(service.change(project, { revision: next.value.revision, changes: [{ id: 'build.format', value: 'file' }] }, CONFIG).ok);
  build(project);
  assert.ok(fs.existsSync(path.join(project, 'dist/about.html')), 'file format writes about.html');
  assert.ok(!fs.existsSync(path.join(project, 'dist/about/index.html')));
});

test('a redirect in astro.config builds as a forwarding page; one in _redirects is published for the host', (context) => {
  if (!fs.existsSync(ASTRO_BIN)) {
    context.skip('Astro is not installed in studio/node_modules');
    return;
  }
  const project = site(context);
  const service = new RedirectsService({ port: plainTextPort });
  const add = (from: string, to: string, status: 301 | 302): void => {
    const state = service.read(project, ALL);
    assert.ok(state.ok);
    const changed = service.change(project, { revision: state.value.revision, edit: { kind: 'add', rule: { from, to, status } } }, ALL);
    assert.ok(changed.ok, changed.ok ? '' : changed.error.code);
  };
  const first = service.read(project, ALL);
  assert.ok(first.ok);
  assert.equal(first.value.target.kind, 'config');
  assert.equal(first.value.forwarding, true);
  add('/old-about', '/about', 301);
  add('/later', '/about', 302);
  build(project);
  const permanent = built(project, 'old-about/index.html');
  assert.match(permanent, /<meta http-equiv="refresh" content="0;url=\/about">/);
  assert.match(permanent, /<meta name="robots" content="noindex">/);
  assert.match(built(project, 'later/index.html'), /content="2;url=\/about"/, 'a temporary one waits two seconds');
  assert.ok(!fs.existsSync(path.join(project, 'dist/_redirects')));

  // The same site published to Cloudflare: the list moves to `_redirects`, which the build copies as it is.
  fs.writeFileSync(path.join(project, 'wrangler.toml'), 'name = "site"\n');
  const hosted = service.read(project, ALL);
  assert.ok(hosted.ok);
  assert.deepEqual(hosted.value.target, { kind: 'file', file: 'public/_redirects', host: 'cloudflare' });
  add('/old-contact', '/about', 301);
  build(project);
  assert.equal(built(project, '_redirects'), '/old-contact  /about  301\n');
});

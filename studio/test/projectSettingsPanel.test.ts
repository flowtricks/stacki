// Goal: hosted Studio offers the project's Settings panel under the same permission Desktop uses
// (`panel:projectSettings`: admin until a role is given it) plus Robots.txt and Sitemap (`panel:searchFiles`), draws Desktop's own Settings frame with a root of
// links (Secrets and MCP; Instructions is not ported, so it has no link), and says honestly in each view that
// hosted Studio cannot read `.env` or `.mcp.json` yet. It never draws a control that could not work and never
// prints a secret.
// Method: the role rules are asked directly (canStudioPanel over the real role views). The real frame and
// notices are bundled with esbuild (stylesheets emptied), rendered to static markup for the root and every view, and the
// rail's source is held to the same gate and anchoring as Desktop's rail, since the rail itself needs a
// browser. Browser-free, so it runs with the unit tests.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { build } from 'esbuild';
import { canStudioPanel } from '../src/features/roles/roleStore';
import { ADMIN_VIEW, DEFAULT_PROJECT_ROLES, parseProjectRoles, roleViewOf } from '../vendor/stacki/shared/properties/projectRoles';

const studio = path.resolve(import.meta.dirname, '..');
// Parsed as the app parses a roles file, so each role carries the defaults the parser gives it.
const roles = parseProjectRoles({
  version: 1,
  defaultRole: 'client',
  roles: [
    { id: 'admin', name: 'Admin', members: ['owner'] },
    { id: 'client', name: 'Client', members: ['acme'] },
    { id: 'writer', name: 'Writer', members: ['sam'], access: ['panel:cms', 'panel:variables'] },
    { id: 'ops', name: 'Ops', members: ['kim'], access: ['panel:projectSettings'] },
  ],
});

test('Settings shows for admin and for a role granted it, and for no one else', () => {
  assert.equal(canStudioPanel(ADMIN_VIEW, 'projectSettings'), true);
  assert.equal(canStudioPanel(roleViewOf(roles, 'ops'), 'projectSettings'), true);
  // This file's client states no list of its own, so it is the built-in one.
  assert.equal(canStudioPanel(roleViewOf(roles, 'client'), 'projectSettings'), true);
  assert.equal(canStudioPanel(roleViewOf(roles, 'writer'), 'projectSettings'), false);
  // The built-in client manages robots.txt and the sitemap, so it has Settings, with only those views.
  assert.equal(canStudioPanel(roleViewOf(DEFAULT_PROJECT_ROLES, 'client'), 'projectSettings'), true);
});

test('the rail gates and anchors Settings like Desktop: same feature, above the AI button, outside More', () => {
  const rail = readFileSync(path.join(studio, 'src/app/EditorRail.tsx'), 'utf8');
  assert.match(rail, /canStudioPanel\(role, SETTINGS_PANEL\.id\)/, 'the button asks the role store');
  assert.match(rail, /FEATURE_ICONS\['panel:projectSettings'\]/, 'it draws the shared access icon');
  assert.match(rail, /className="rail-anchor"/, 'it sits in the anchored foot');
  assert.ok(rail.indexOf('SETTINGS_PANEL.labelKey') < rail.indexOf("select('ai')"), 'Settings comes before the AI button');
  const sidebar = readFileSync(path.join(studio, 'src/app/EditorSidebar.tsx'), 'utf8');
  assert.match(sidebar, /panel === 'projectSettings' && \(\s*<StudioProjectSettings/);
});

async function render(view: string | undefined): Promise<string> {
  const outDir = path.join(studio, 'node_modules/.studio-test');
  mkdirSync(outDir, { recursive: true });
  const outfile = path.join(outDir, 'project-settings-panel.mjs');
  await build({
    stdin: {
      contents: [
        "import { renderToStaticMarkup } from 'react-dom/server';",
        "import { createElement } from 'react';",
        "import { HostedViewNotice, StudioProjectSettings } from './src/features/projectSettings/StudioProjectSettings';",
        'export const frame = () => renderToStaticMarkup(createElement(StudioProjectSettings));',
        'export const notice = (view) => renderToStaticMarkup(createElement(HostedViewNotice, { view }));',
      ].join('\n'),
      resolveDir: studio,
      loader: 'tsx',
    },
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    jsx: 'automatic',
    loader: { '.css': 'empty', '.svg': 'empty' },
    external: ['react', 'react-dom', 'react/jsx-runtime'],
    logLevel: 'silent',
  });
  // The bundle's two functions are checked as they are picked, so nothing is cast.
  const loaded: unknown = await import(pathToFileURL(outfile).href + '?v=' + String(Math.random()));
  assert.ok(typeof loaded === 'object' && loaded !== null);
  const frame: unknown = Reflect.get(loaded, 'frame');
  const notice: unknown = Reflect.get(loaded, 'notice');
  assert.ok(typeof frame === 'function' && typeof notice === 'function');
  const html: unknown = view === undefined ? Reflect.apply(frame, undefined, []) : Reflect.apply(notice, undefined, [view]);
  assert.ok(typeof html === 'string');
  return html;
}

test('the root lists Secrets, MCP, Packages, Robots.txt, Sitemap and Roles as links, and not Instructions', async () => {
  const html = await render(undefined);
  assert.equal((html.match(/settings-link/g) ?? []).length, 6, 'six views, all in the shared frame');
  assert.doesNotMatch(html, /data-hosted-roles-link/, 'no extra row below the list');
  for (const view of ['Secrets', 'MCP', 'Packages', 'Robots\\.txt', 'Sitemap', 'Roles']) {
    assert.match(html, new RegExp(`settings-link[^>]*>.*?<span class="label">${view}</span>`), `${view} link`);
  }
  assert.doesNotMatch(html, /Instructions/, 'Instructions is not ported to hosted Studio');
  assert.doesNotMatch(html, /<input/, 'the root has no search box');
});

test('each view states its hosted limit, names no endpoint and draws no form control', async () => {
  const mcp = await render('mcp');
  assert.match(mcp, /Not available in hosted Studio yet\. Use Stacki Desktop\./);
  assert.match(mcp, /MCP servers/);
  assert.match(mcp, /\.mcp\.json/, 'the long explanation sits behind the info hint');
  const secrets = await render('secrets');
  assert.match(secrets, /Not available in hosted Studio\. Use Stacki Desktop\./);
  assert.match(secrets, /\.env/);
  // Packages: hosted Studio never runs a package manager, so it says where packages change instead of drawing a list.
  const packages = await render('packages');
  assert.match(packages, /Not available in hosted Studio\. Use Stacki Desktop\./);
  assert.match(packages, /redeploy Studio/);
  assert.doesNotMatch(packages, /data-package=/, 'no package list it could not keep true');
  for (const html of [mcp, secrets, packages]) {
    assert.doesNotMatch(html, /<input|<textarea|<select|https?:\/\//, 'no field, no invented endpoint');
    assert.doesNotMatch(html, /Restart Stacki/, 'Desktop’s restart message is not the hosted answer');
  }
});

// Goal: hiding a page from a generated sitemap writes through the project's own exclusion mechanism, detected from
// its files, and nothing else: a list of paths the site's filter reads (the owner's starter: `filter: (page) =>
// !isNoindexRoute(new URL(page).pathname)` over `NOINDEX_ROUTES`) gets one entry added or removed in its own style;
// a config with no filter yet gets Stacki's filter and settings file and the rule in one step; a filter that is
// any other code is never touched. Every code write needs code permission, a dry run lists every file it would
// write, the result is one undo step, and a folder is never written as many entries.
// Method: temporary projects in the shape of the owner's site (astro.config.mjs, src/utils/seo.ts,
// src/consts.ts, src/sitemap.settings.json), driven through the same service Desktop and Studio call, with the
// whole folder compared before and after; the list editor is also held directly against tricky list layouts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SeoService } from '#dist/electron/project/seo/seoService.js';
import { editHideList, entryFor } from '#dist/electron/project/seo/sitemapHideList.js';
import type { IntegrationView, SeoChanged, SeoResult } from '#dist/shared/properties/seo/seoContract.js';
import { parseSeoChanged, parseSeoState } from '#dist/shared/properties/seo/seoContract.js';
import { projectContents, seoProject } from '../../../helpers/seoProject.ts';

const CODE = { code: true };
const CLIENT = { code: false };

const CONFIG = `// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import { SITE_URL } from "./src/consts.ts";
import { isNoindexRoute } from "./src/utils/seo.ts";
import sitemapSettings from "./src/sitemap.settings.json" with { type: "json" };

export default defineConfig({
  site: SITE_URL,
  integrations: [
    sitemap({
      customPages: sitemapSettings.extraUrls,
      filter: (page) => !isNoindexRoute(new URL(page).pathname),
    }),
  ],
});
`;

const SEO = `import { NOINDEX_ROUTES } from "../consts.ts";

const normalize = (path: string) => \`/\${path.replace(/^\\/+|\\/+$/g, "")}\`;

const excluded = new Set(NOINDEX_ROUTES.map(normalize));

/** Checks whether a route should be hidden from search. Used by BaseHead. */
export function isNoindexRoute(pathname: string): boolean {
  return excluded.has(normalize(pathname));
}
`;

const CONSTS = `/** Site name. */
export const SITE_NAME = "Fernlow Veterinary";
/** Canonical origin. */
export const SITE_URL = "https://fernlow.example";
/** Routes excluded from search and the sitemap. Surrounding slashes are ignored. */
export const NOINDEX_ROUTES: string[] = ["/404"];
`;

const FERNLOW = {
  'package.json': '{ "dependencies": { "astro": "^7", "@astrojs/sitemap": "^3" } }\n',
  'astro.config.mjs': CONFIG,
  'src/utils/seo.ts': SEO,
  'src/consts.ts': CONSTS,
  'src/sitemap.settings.json': '{\n  "exclude": [],\n  "extraUrls": []\n}\n',
  'src/layouts/BaseHead.astro': '---\nimport { isNoindexRoute } from "../utils/seo";\n---\n',
  'src/pages/index.astro': '<h1>Home</h1>\n',
  'src/pages/about.astro': '<h1>About</h1>\n',
  'src/pages/book.astro': '<h1>Book</h1>\n',
  'src/pages/services/index.astro': '<h1>Services</h1>\n',
  'src/pages/services/[service].astro': '---\nexport function getStaticPaths() { return []; }\n---\n',
  'src/pages/vets/[vet].astro': '---\nexport function getStaticPaths() { return []; }\n---\n',
  'src/pages/404.astro': '<h1>No</h1>\n',
};

function service(): SeoService {
  return new SeoService({ canSave: () => true });
}

function value(result: SeoResult<SeoChanged>): SeoChanged {
  assert.ok(result.ok, result.ok ? '' : result.error.code);
  // Every reply crosses to the screens through their parser.
  parseSeoChanged(JSON.parse(JSON.stringify(result.value)));
  return result.value;
}

function code(result: SeoResult<SeoChanged>): string {
  assert.ok(!result.ok);
  return result.error.code;
}

function integration(state: { readonly view: unknown }): IntegrationView {
  const parsed = parseSeoState(JSON.parse(JSON.stringify(state)));
  assert.ok(parsed.target === 'sitemap' && parsed.view.kind === 'integration', JSON.stringify(state.view));
  return parsed.view;
}

test('the owner shape: the list the filter reads is found, with the files that also read it', () => {
  const root = seoProject(FERNLOW);
  const state = service().read(root, { target: 'sitemap', file: undefined });
  const view = integration(state);
  assert.equal(view.exclude, 'list');
  assert.deepEqual(view.hiding, { file: 'src/consts.ts', list: 'NOINDEX_ROUTES', readers: ['src/layouts/BaseHead.astro'] });
  assert.deepEqual(view.rules, ['/404']);
  assert.equal(view.accuracy, 'estimate', 'the filter is still code: the list stays approximate until a build');
  assert.ok(view.preview.filter((row) => row.from === 'page').every((row) => row.state === 'in'));
  assert.ok(
    state.codeFiles.some((file) => file.file === 'src/consts.ts'),
    'a change to the list changes the revision',
  );
});

test('hiding a page adds one entry in the list own style; review, permission, undo and show', async () => {
  const root = seoProject(FERNLOW);
  const editor = service();
  const before = projectContents(root);
  const state = editor.read(root, { target: 'sitemap', file: undefined });
  const hide = { op: 'rules' as const, add: ['/about'], remove: [] };
  assert.equal(
    code(await editor.change(root, { target: 'sitemap', revision: state.revision, file: undefined, dryRun: true, edit: hide }, CLIENT)),
    'needs-code',
  );
  const planned = value(await editor.change(root, { target: 'sitemap', revision: state.revision, file: undefined, dryRun: true, edit: hide }, CODE));
  assert.equal(planned.planned?.file, 'src/consts.ts');
  assert.equal(planned.plannedMore, undefined, 'one file');
  assert.deepEqual(projectContents(root), before, 'a dry run writes nothing');
  const hidden = value(await editor.change(root, { target: 'sitemap', revision: state.revision, file: undefined, dryRun: false, edit: hide }, CODE));
  const consts = CONSTS.replace('["/404"]', '["/404", "/about"]');
  assert.deepEqual(projectContents(root), { ...before, 'src/consts.ts': consts }, 'only the entry, nothing else');
  const view = integration(hidden.state);
  assert.equal(view.preview.find((row) => row.path === '/about/')?.state, 'out');
  assert.equal(view.preview.find((row) => row.path === '/book/')?.state, 'in');
  // A folder is many entries in a list of single pages: refused, never written as many.
  const folder = await editor.change(
    root,
    { target: 'sitemap', revision: hidden.state.revision, file: undefined, dryRun: false, edit: { op: 'rules', add: ['/services/*'], remove: [] } },
    CODE,
  );
  assert.equal(code(folder), 'invalid');
  value(await editor.revert(root, { token: hidden.undo ?? '', direction: 'undo' }, CODE));
  assert.deepEqual(projectContents(root), before, 'undo puts every byte back');
  value(await editor.revert(root, { token: hidden.undo ?? '', direction: 'redo' }, CODE));
  const again = editor.read(root, { target: 'sitemap', file: undefined });
  value(
    await editor.change(
      root,
      { target: 'sitemap', revision: again.revision, file: undefined, dryRun: false, edit: { op: 'rules', add: [], remove: ['/about'] } },
      CODE,
    ),
  );
  assert.deepEqual(projectContents(root), before, 'showing it again removes exactly that entry');
});

test('a filter that is any other code stays the site own: nothing is offered or written', async () => {
  const variants = [
    CONFIG.replace('!isNoindexRoute(new URL(page).pathname)', '!isNoindexRoute(new URL(page).pathname) && !page.includes("draft")'),
    CONFIG.replace('!isNoindexRoute(', '!isNoindexRoute(page) || !isNoindexRoute('),
  ];
  const helpers = [
    SEO.replace('excluded.has(normalize(pathname))', 'excluded.has(pathname)'),
    SEO.replace('new Set(NOINDEX_ROUTES.map(normalize))', 'new Set([...NOINDEX_ROUTES, "/x"].map(normalize))'),
  ];
  const lists = [CONSTS.replace('["/404"]', '[...OTHERS, "/404"]'), CONSTS.replace('["/404"]', '[`/${"404"}`]')];
  const projects = [
    ...variants.map((config) => ({ ...FERNLOW, 'astro.config.mjs': config })),
    ...helpers.map((helper) => ({ ...FERNLOW, 'src/utils/seo.ts': helper })),
    ...lists.map((list) => ({ ...FERNLOW, 'src/consts.ts': list })),
  ];
  for (const files of projects) {
    const root = seoProject(files);
    const editor = service();
    const state = editor.read(root, { target: 'sitemap', file: undefined });
    assert.equal(integration(state).exclude, 'custom');
    const before = projectContents(root);
    const refused = await editor.change(
      root,
      { target: 'sitemap', revision: state.revision, file: undefined, dryRun: false, edit: { op: 'rules', add: ['/about'], remove: [] } },
      CODE,
    );
    assert.equal(code(refused), 'unusual-config');
    assert.deepEqual(projectContents(root), before);
  }
});

test('no filter yet: the first hide adds Stacki filter, the settings file and the rule as one reviewed step', async () => {
  const config = `import { defineConfig } from 'astro/config';\nimport sitemap from '@astrojs/sitemap';\n\nexport default defineConfig({\n  site: 'https://example.com',\n  integrations: [sitemap()],\n});\n`;
  // No settings file yet: connecting makes it.
  const files = { ...FERNLOW, 'astro.config.mjs': config };
  const fresh = seoProject(Object.fromEntries(Object.entries(files).filter(([file]) => file !== 'src/sitemap.settings.json')));
  const editor = service();
  const state = editor.read(fresh, { target: 'sitemap', file: undefined });
  assert.equal(integration(state).exclude, 'connectable');
  const before = projectContents(fresh);
  const edit = { op: 'rules' as const, add: ['/services/*'], remove: [] };
  assert.equal(code(await editor.change(fresh, { target: 'sitemap', revision: state.revision, file: undefined, dryRun: false, edit }, CLIENT)), 'needs-code');
  const planned = value(await editor.change(fresh, { target: 'sitemap', revision: state.revision, file: undefined, dryRun: true, edit }, CODE));
  assert.deepEqual([planned.planned?.file, ...(planned.plannedMore ?? []).map((each) => each.file)], ['src/sitemap.settings.json', 'astro.config.mjs']);
  assert.deepEqual(projectContents(fresh), before);
  const done = value(await editor.change(fresh, { target: 'sitemap', revision: state.revision, file: undefined, dryRun: false, edit }, CODE));
  const after = projectContents(fresh);
  assert.deepEqual(JSON.parse(after['src/sitemap.settings.json'] ?? ''), { exclude: ['/services/*'], extraUrls: [] }, 'one pattern for the folder');
  assert.ok((after['astro.config.mjs'] ?? '').includes('filter: keepInSitemap'));
  const view = integration(done.state);
  assert.equal(view.exclude, 'ready');
  assert.equal(view.preview.find((row) => row.path === '/services/')?.state, 'out');
  value(await editor.revert(fresh, { token: done.undo ?? '', direction: 'undo' }, CODE));
  assert.deepEqual(projectContents(fresh), before, 'one undo step takes back both files');
});

test('an address added where the config keeps none connects the same way, as one step', async () => {
  const config = `import { defineConfig } from 'astro/config';\nimport sitemap from '@astrojs/sitemap';\n\nexport default defineConfig({\n  site: 'https://example.com',\n  integrations: [sitemap()],\n});\n`;
  const files = { ...FERNLOW, 'astro.config.mjs': config };
  const root = seoProject(Object.fromEntries(Object.entries(files).filter(([file]) => file !== 'src/sitemap.settings.json')));
  const editor = service();
  const state = editor.read(root, { target: 'sitemap', file: undefined });
  assert.equal(integration(state).extra, 'none');
  const done = value(
    await editor.change(
      root,
      {
        target: 'sitemap',
        revision: state.revision,
        file: undefined,
        dryRun: false,
        edit: { op: 'addresses', add: ['https://example.com/events/spring'], remove: [] },
      },
      CODE,
    ),
  );
  const view = integration(done.state);
  assert.equal(view.extra, 'settings');
  assert.deepEqual(view.extraUrls, ['https://example.com/events/spring']);
});

test('the list editor adds and removes single entries and keeps every other byte', () => {
  const file = 'src/consts.ts';
  const change = (text: string, add: readonly string[], remove: readonly string[]): string | undefined =>
    editHideList(text, file, { name: 'NOINDEX_ROUTES', add, remove });
  assert.equal(change('export const NOINDEX_ROUTES = [];\n', ['/a'], []), 'export const NOINDEX_ROUTES = ["/a"];\n');
  assert.equal(change("export const NOINDEX_ROUTES = ['/x'];\n", ['/a'], []), "export const NOINDEX_ROUTES = ['/x', '/a'];\n", 'the list own quotes');
  const multiline = 'export const NOINDEX_ROUTES = [\n  "/x",\n  "/y",\n] as const;\n';
  assert.equal(change(multiline, ['/a'], []), 'export const NOINDEX_ROUTES = [\n  "/x",\n  "/y",\n  "/a",\n] as const;\n');
  assert.equal(change(multiline, [], ['/x']), 'export const NOINDEX_ROUTES = [\n  "/y",\n] as const;\n');
  assert.equal(change(multiline, [], ['/y']), 'export const NOINDEX_ROUTES = [\n  "/x",\n] as const;\n');
  assert.equal(change(multiline, [], ['/x', '/y']), 'export const NOINDEX_ROUTES = [] as const;\n');
  assert.equal(change('export const NOINDEX_ROUTES = ["/x", "/y", "/z"];\n', [], ['/y', '/z']), 'export const NOINDEX_ROUTES = ["/x"];\n');
  assert.equal(change('export const NOINDEX_ROUTES = ["/x"];\n', ['/x'], []), 'export const NOINDEX_ROUTES = ["/x"];\n', 'already there: nothing to write');
  // A comment where an edit goes belongs to the person: the list is left alone.
  assert.equal(change('export const NOINDEX_ROUTES = ["/x" /* keep */, "/y"];\n', [], ['/x']), undefined);
  assert.equal(change('const NOINDEX_ROUTES = ["/x"];\n', ['/a'], []), undefined, 'only an exported list');
  assert.equal(change('export const NOINDEX_ROUTES = [...BASE];\n', ['/a'], []), undefined, 'a spread is code');
  assert.equal(entryFor(['/404'], '/about/'), '/about');
  assert.equal(entryFor(['/404/', '/x/'], '/about'), '/about/', 'the slash style of the list');
  assert.equal(entryFor([], '/'), '/');
});

// Goal: a robots.txt or sitemap made by code is shown as what it produces. Endpoint-made files are asked of the
// project's own preview over loopback only, bounded in size, time and redirects, and read with the editors'
// parsers; a stopped preview says so and offers the last build beside; files an integration writes are worked out
// from settings; files only a build makes come from a build into a temporary folder that is always removed and
// never touches the project's own output; and every reply passes the screens' parser.
// Method: temporary projects (test/helpers/seoProject.ts) and a stand-in dev server, a plain HTTP server on
// 127.0.0.1 whose routes play an Astro endpoint, an index with its sitemaps, the preview's `/__avb/paths` route,
// a slow route, an oversized one and a redirect off the computer. The temporary build runs a stand-in for
// `astro build` (a short Node program) in the temporary folder, so no Astro is needed here; the real build is
// checked against these previews in seoGeneratedAstro.test.ts.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { readGenerated, type GeneratedAccess } from '#dist/electron/project/seo/generatedResult.js';
import { collectionOf } from '#dist/electron/project/seo/generatedRoutes.js';
import { loopbackOrigin, readPreviewText } from '#dist/electron/project/seo/previewText.js';
import { SEO_BUILD_PREFIX, type SeoBuildSeams } from '#dist/electron/project/seo/seoBuild.js';
import { SeoGenerated } from '#dist/electron/project/seo/seoGeneratedService.js';
import { readSiteModel } from '#dist/electron/project/seo/siteModel.js';
import { parseRobots, outlineRobots } from '#dist/shared/properties/seo/robots/robotsDocument.js';
import { parseGeneratedReply, type GeneratedReply } from '#dist/shared/properties/seo/seoGenerated.js';
import { parseSitemapFile } from '#dist/shared/properties/seo/sitemap/sitemapXml.js';
import { measureSpeedFactor } from '../../../helpers/scaleFixtures.ts';
import { projectContents, seoProject } from '../../../helpers/seoProject.ts';
import { waitFor } from '../../../helpers/waitFor.js';
import { hostsIn } from '../../../helpers/urlHosts.js';
import { ownValue } from '../../../helpers/allowlist.js';

type Route = (request: http.IncomingMessage, response: http.ServerResponse) => void;

// A stand-in for the project's dev server, on loopback, answering only the routes it is given.
async function standIn(
  routes: Readonly<Record<string, Route>>,
): Promise<{ readonly origin: string; readonly asked: string[]; readonly close: () => Promise<void> }> {
  const asked: string[] = [];
  const server = http.createServer((request, response) => {
    asked.push(request.url ?? '');
    const route = ownValue(routes, (request.url ?? '').split('?')[0] ?? '');
    if (route === undefined) {
      response.writeHead(404, { 'content-type': 'text/html' });
      response.end('<!doctype html><title>404</title>');
      return;
    }
    route(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(typeof address === 'object' && address !== null, 'the stand-in listens on a port');
  const { port } = address;
  return {
    origin: `http://127.0.0.1:${port}`,
    asked,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

const text =
  (body: string, type = 'text/plain'): Route =>
  (_request, response) => {
    response.writeHead(200, { 'content-type': type });
    response.end(body);
  };

// How long one ask of the stand-in preview may take.
const ASK_TIMEOUT_MS = 1500;

function access(origin: string | undefined, canBuild = false): GeneratedAccess {
  return { previewOrigin: origin, ask: { timeoutMs: ASK_TIMEOUT_MS }, canBuild };
}

// Every reply crosses to the screens as JSON and must pass their parser unchanged.
async function generated(root: string, target: 'robots' | 'sitemap', given: GeneratedAccess): Promise<GeneratedReply> {
  const reply = await readGenerated(readSiteModel(root), target, given);
  const wire: unknown = JSON.parse(JSON.stringify(reply));
  assert.deepEqual(JSON.parse(JSON.stringify(parseGeneratedReply(wire))), wire);
  return reply;
}

const ENDPOINT = "export const GET = () => new Response('User-agent: *\\nDisallow: /admin\\n');\n";
const SITE = "import { defineConfig } from 'astro/config';\nexport default defineConfig({ site: 'https://example.com' });\n";

test('an endpoint-made robots.txt is read from the running preview and drawn with the editor’s parser', async (context) => {
  const root = seoProject({ 'astro.config.mjs': SITE, 'src/pages/robots.txt.ts': ENDPOINT, 'src/pages/index.astro': '<h1>Home</h1>\n' });
  let body = 'User-agent: *\nDisallow: /admin\n\nUser-agent: GPTBot\nDisallow: /\n\nSitemap: https://example.com/sitemap-index.xml\n';
  const server = await standIn({ '/robots.txt': (_request, response) => text(body)(_request, response) });
  context.after(server.close);
  const reply = await generated(root, 'robots', access(server.origin));
  assert.equal(reply.served, true);
  assert.equal(reply.running, true);
  assert.equal(reply.problem, undefined);
  assert.equal(reply.result?.origin, 'served');
  assert.equal(reply.result?.accuracy, 'exact');
  assert.equal(reply.result?.files[0]?.text, body);
  const outline = outlineRobots(parseRobots(reply.result?.files[0]?.text ?? ''));
  assert.equal(outline.groups.length, 2, 'the rules per crawler are what the controls draw');
  assert.deepEqual(
    outline.sitemaps.map((each) => each.url),
    ['https://example.com/sitemap-index.xml'],
  );
  // The endpoint changes (its file was saved): the next read, which a file change asks for, shows the new result.
  body = 'User-agent: *\nAllow: /\n';
  const again = await generated(root, 'robots', access(server.origin));
  assert.equal(again.result?.files[0]?.text, body);
});

test('with the preview stopped the reply says so and offers the last build, labelled with its age', async () => {
  const root = seoProject({ 'astro.config.mjs': SITE, 'src/pages/robots.txt.ts': ENDPOINT, 'dist/robots.txt': 'User-agent: *\nDisallow: /old\n' });
  const reply = await generated(root, 'robots', access(undefined));
  assert.equal(reply.problem, 'stopped');
  assert.equal(reply.result, undefined);
  assert.equal(reply.served, true);
  assert.equal(reply.running, false);
  assert.equal(reply.lastBuild?.origin, 'last-build');
  assert.equal(reply.lastBuild?.files[0]?.text, 'User-agent: *\nDisallow: /old\n');
  assert.ok(reply.lastBuild?.madeAtMs !== undefined && reply.lastBuild.madeAtMs <= Date.now(), 'the age is the file’s own time');
  const bare = await generated(seoProject({ 'src/pages/robots.txt.ts': ENDPOINT }), 'robots', access(undefined));
  assert.deepEqual(
    [bare.problem, bare.result, bare.lastBuild, bare.buildable],
    ['stopped', undefined, undefined, false],
    'nothing to show: the screen’s one empty state',
  );
});

test('the last build of a Cloudflare site is read where its adapter writes it, under the site’s base', async () => {
  const based = SITE.replace("site: '", "base: '/docs', site: '");
  const site = (version: string): string =>
    seoProject({
      'astro.config.mjs': based,
      'src/pages/robots.txt.ts': ENDPOINT,
      'node_modules/@astrojs/cloudflare/package.json': JSON.stringify({ name: '@astrojs/cloudflare', version }),
      'dist/client/docs/robots.txt': '# made by 14\n',
      '.cloudflare/output/v1/workers/default/assets/docs/robots.txt': '# made by 15\n',
    });
  const text15 = (await generated(site('15.0.1'), 'robots', access(undefined))).lastBuild?.files[0]?.text;
  assert.equal(text15, '# made by 15\n', 'a dist from before the site moved is never shown as its last build');
  const text14 = (await generated(site('14.4.11'), 'robots', access(undefined))).lastBuild?.files[0]?.text;
  assert.equal(text14, '# made by 14\n');
});

test('the preview’s failures are named, never shown as a file', async (context) => {
  const root = seoProject({ 'src/pages/robots.txt.ts': ENDPOINT });
  // A robots.txt of several megabytes, far past the old one-million-character bound, is the site's own and is shown whole.
  const large = 'Disallow: /x\n'.repeat(300_000);
  const server = await standIn({ '/robots.txt': text(large) });
  context.after(server.close);
  assert.equal((await generated(root, 'robots', access(server.origin))).result?.files[0]?.text.length, large.length);

  const html = await standIn({ '/robots.txt': text('<!DOCTYPE html><html><body>Error</body></html>', 'text/html') });
  context.after(html.close);
  assert.equal((await generated(root, 'robots', access(html.origin))).problem, 'unreadable', 'an error page is not robots.txt');

  const missing = await standIn({});
  context.after(missing.close);
  assert.equal((await generated(root, 'robots', access(missing.origin))).problem, 'not-served');

  const slow = await standIn({ '/robots.txt': () => undefined });
  context.after(slow.close);
  // Bounded by the ask's own deadline, plus the time to see it pass, which a slower machine is given in proportion.
  const answeredWithinMs = ASK_TIMEOUT_MS + Math.round(1_500 * measureSpeedFactor());
  const started = performance.now();
  assert.equal((await generated(root, 'robots', access(slow.origin))).problem, 'slow');
  const answeredAfterMs = performance.now() - started;
  assert.ok(answeredAfterMs <= answeredWithinMs, `the wait is bounded (${Math.round(answeredAfterMs)} ms, bound ${answeredWithinMs} ms)`);

  // Nothing listens on this port any more.
  const gone = await standIn({});
  await gone.close();
  assert.equal((await generated(root, 'robots', access(gone.origin))).problem, 'unreachable');
});

test('only this computer is asked, and a redirect never leaves the preview', async (context) => {
  assert.equal(loopbackOrigin('http://localhost:4321/'), 'http://localhost:4321');
  assert.equal(loopbackOrigin('http://127.0.0.1:4321'), 'http://127.0.0.1:4321');
  assert.equal(loopbackOrigin('http://[::1]:4321'), 'http://[::1]:4321');
  assert.equal(loopbackOrigin('http://site.localhost:4321'), 'http://site.localhost:4321');
  for (const outside of [
    'https://example.com',
    'http://192.168.1.4:4321',
    'http://10.0.0.1',
    'file:///etc/passwd',
    'http://127.0.0.1.example.com',
    'not a url',
  ]) {
    assert.equal(loopbackOrigin(outside), undefined, outside);
  }
  await assert.rejects(readPreviewText('https://example.com', '/robots.txt'), /Only the project’s own preview/);
  const server = await standIn({
    '/robots.txt': (_request, response) => {
      response.writeHead(302, { location: 'https://example.com/robots.txt' });
      response.end();
    },
    '/hop': (_request, response) => {
      response.writeHead(301, { location: '/robots-real.txt' });
      response.end();
    },
    '/robots-real.txt': text('User-agent: *\n'),
  });
  context.after(server.close);
  assert.deepEqual(await readPreviewText(server.origin, '/robots.txt'), { kind: 'missing', status: 302 });
  const followed = await readPreviewText(server.origin, '/hop');
  assert.equal(followed.kind === 'text' ? followed.text : followed.kind, 'User-agent: *\n');
});

test('an endpoint-made sitemap index is followed into its sitemaps, bounded, each read with the sitemap parser', async (context) => {
  const root = seoProject({
    'astro.config.mjs': SITE,
    'src/pages/sitemap-index.xml.ts': 'export const GET = () => new Response("")\n',
    'src/pages/index.astro': '',
  });
  const urlset = (paths: readonly string[]): string =>
    `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((each) => `<url><loc>https://example.com${each}</loc><priority>0.8</priority></url>`).join('')}</urlset>`;
  const server = await standIn({
    '/sitemap-index.xml': text(
      '<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
        '<sitemap><loc>https://example.com/sitemap-0.xml</loc></sitemap><sitemap><loc>https://example.com/sitemap-1.xml</loc></sitemap>' +
        '<sitemap><loc>https://example.com/broken.xml</loc></sitemap></sitemapindex>',
      'application/xml',
    ),
    '/sitemap-0.xml': text(urlset(['/', '/about/']), 'application/xml'),
    '/sitemap-1.xml': text(urlset(['/blog/a/']), 'application/xml'),
    '/broken.xml': text('<html>nope</html>', 'text/html'),
  });
  context.after(server.close);
  const reply = await generated(root, 'sitemap', access(server.origin));
  assert.equal(reply.result?.origin, 'served');
  assert.deepEqual(
    reply.result?.files.map((file) => file.path),
    ['/sitemap-index.xml', '/sitemap-0.xml', '/sitemap-1.xml'],
  );
  assert.equal(reply.result?.filesSkipped, 1, 'a named sitemap that is not one is counted, not shown');
  const urls = (reply.result?.files ?? []).flatMap((file) => {
    const parsed = parseSitemapFile(file.text);
    return parsed.kind === 'urlset' ? parsed.entries.map((entry) => entry.url) : [];
  });
  assert.deepEqual(urls, ['https://example.com/', 'https://example.com/about/', 'https://example.com/blog/a/']);
  assert.ok(
    server.asked.every((asked) => hostsIn(asked).every((host) => host !== 'example.com' && !host.endsWith('.example.com'))),
    'children are asked of the preview, never the live site',
  );
});

test('a sitemap index reads every sitemap it names, however many', async (context) => {
  const root = seoProject({ 'astro.config.mjs': SITE, 'src/pages/sitemap-index.xml.ts': '' });
  const count = 120;
  const names = Array.from({ length: count }, (_unused, index) => `/part-${index}.xml`);
  const routes: Record<string, Route> = {
    '/sitemap-index.xml': text(
      `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${names.map((name) => `<sitemap><loc>https://example.com${name}</loc></sitemap>`).join('')}</sitemapindex>`,
    ),
  };
  for (const name of names) {
    routes[name] = text(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://example.com${name}</loc></url></urlset>`);
  }
  const server = await standIn(routes);
  context.after(server.close);
  const reply = await generated(root, 'sitemap', access(server.origin));
  assert.equal(reply.result?.files.length, count + 1, 'the index and every part');
  assert.equal(reply.result?.filesSkipped, 0);
});

test('pages made from content are listed from the preview’s own paths route, or counted from their collection', async (context) => {
  const config =
    "import { defineConfig } from 'astro/config';\nimport sitemap from '@astrojs/sitemap';\n" +
    "export default defineConfig({ site: 'https://example.com', integrations: [sitemap()] });\n";
  const root = seoProject({
    'package.json': '{ "dependencies": { "astro": "^7", "@astrojs/sitemap": "^3" } }\n',
    'astro.config.mjs': config,
    'src/pages/index.astro': '',
    'src/pages/private.astro': '---\n---\n<BaseLayout title="x" noindex>\n',
    'src/pages/vets/[slug].astro': "---\nimport { getCollection } from 'astro:content';\nconst vets = await getCollection('vets');\n---\n",
    'src/pages/locations/[clinic].astro': '---\nconst all = await getCollection("locations");\n---\n',
    'src/content/locations/north.md': '',
    'src/content/locations/south.md': '',
    'src/content/locations/_draft.md': '',
  });
  const server = await standIn({
    '/__avb/paths': (request, response) => {
      const asked = new URL(request.url ?? '', 'http://x').searchParams.get('p');
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(
        asked === 'src/pages/vets/[slug].astro'
          ? // The route writes JSON's null for no error.
            '{"entries":[{"params":{"slug":"ann"}},{"params":{"slug":"bo b"}},{"params":{}}],"error":null}'
          : JSON.stringify({ entries: [], error: 'Page not found' }),
      );
    },
  });
  context.after(server.close);
  const running = await generated(root, 'sitemap', access(server.origin));
  const vets = running.routes.find((route) => route.file.endsWith('[slug].astro'));
  assert.deepEqual(vets?.paths, ['/vets/ann/', '/vets/bo%20b/'], 'a missing parameter makes no page');
  assert.equal(vets?.collection, 'vets');
  assert.equal(vets?.total, 2);
  const locations = running.routes.find((route) => route.file.endsWith('[clinic].astro'));
  assert.equal(locations?.paths, undefined, 'the preview could not say');
  assert.equal(locations?.total, 2, 'counted from the collection’s entries, drafts left out');
  assert.deepEqual(running.noindex, ['/private/']);
  const stopped = await generated(root, 'sitemap', access(undefined));
  assert.equal(stopped.routes.find((route) => route.collection === 'vets')?.paths, undefined);
  assert.equal(stopped.result, undefined, '@astrojs/sitemap’s list is the editor’s own preview');
  assert.equal(stopped.served, false);
  assert.equal(collectionOf("const posts = await getCollection('blog-posts')"), 'blog-posts');
  assert.equal(collectionOf('const posts = await getCollection(name)'), undefined, 'a name in a variable is not read');
});

test('astro-robots-txt’s plain options are the preview; another sitemap integration is an approximate one', async () => {
  const robots = seoProject({
    'package.json': '{ "dependencies": { "astro": "^7", "astro-robots-txt": "^1" } }\n',
    'astro.config.mjs':
      "import { defineConfig } from 'astro/config';\nimport robotsTxt from 'astro-robots-txt';\n" +
      "export default defineConfig({ site: 'https://example.com', integrations: [robotsTxt({ policy: [{ userAgent: '*', disallow: '/admin' }] })] });\n",
  });
  const reply = await generated(robots, 'robots', access(undefined, true));
  assert.equal(reply.result?.origin, 'preview');
  assert.equal(reply.result?.accuracy, 'exact');
  assert.equal(reply.result?.files[0]?.text, 'User-agent: *\nDisallow: /admin\nSitemap: https://example.com/sitemap-index.xml\n');
  assert.equal(reply.served, false);
  assert.equal(reply.buildable, true);

  const other = seoProject({
    'package.json': '{ "dependencies": { "astro": "^7", "astro-sitemap": "^1" } }\n',
    'astro.config.mjs':
      "import { defineConfig } from 'astro/config';\nimport sitemap from 'astro-sitemap';\n" +
      "export default defineConfig({ site: 'https://example.com', integrations: [sitemap({ filter: (page) => true })] });\n",
    'src/pages/index.astro': '',
    'src/pages/a & b.astro': '',
    'src/pages/blog/[slug].astro': '',
  });
  const approximate = await generated(other, 'sitemap', access(undefined));
  assert.equal(approximate.result?.origin, 'preview');
  assert.equal(approximate.result?.accuracy, 'approximate');
  const parsed = parseSitemapFile(approximate.result?.files[0]?.text ?? '');
  assert.deepEqual(
    parsed.entries.map((entry) => entry.url),
    ['https://example.com/', 'https://example.com/a%20&%20b/'],
    'static pages, escaped; pages made from content are left to a build',
  );
});

test('a plain public file is not made by code: nothing is asked', async () => {
  const root = seoProject({
    'public/robots.txt': 'User-agent: *\n',
    'public/sitemap.xml': '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>',
  });
  for (const target of ['robots', 'sitemap'] as const) {
    const reply = await generated(root, target, access('http://127.0.0.1:9'));
    assert.deepEqual([reply.result, reply.problem, reply.served, reply.buildable], [undefined, undefined, false, false], target);
  }
});

// A stand-in for `astro build`: a short Node program that writes what `script` says into the output folder.
function standInBuild(script: string, timeoutMs = 20_000): SeoBuildSeams & { readonly sites: string[] } {
  const sites: string[] = [];
  const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-seo-build-root-')));
  return {
    sites,
    temporaryRoot: () => temporary,
    timeoutMs,
    start: (site, out) => {
      sites.push(site);
      return spawn(process.execPath, ['-e', script, site, out], { stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
    },
  };
}

const WRITES_ROBOTS = `
const fs = require('fs'); const path = require('path');
const [site, out] = process.argv.slice(1);
fs.mkdirSync(out, { recursive: true });
const own = fs.readFileSync(path.join(site, 'src/pages/robots.txt.ts'), 'utf8');
fs.writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\\nDisallow: /built\\n# ' + own.length + '\\n');
`;

function leftovers(seams: { readonly temporaryRoot: () => string }): readonly string[] {
  return fs.readdirSync(seams.temporaryRoot()).filter((name) => name.startsWith(SEO_BUILD_PREFIX));
}

test('a build runs on a copy in a temporary folder, shows the real file, and leaves nothing behind', async () => {
  const root = seoProject({
    'src/pages/robots.txt.ts': ENDPOINT,
    'dist/robots.txt': 'User-agent: *\nDisallow: /old\n',
    'node_modules/astro/package.json': '{}',
    '.git/HEAD': 'ref: refs/heads/main\n',
  });
  const before = projectContents(root);
  const seams = standInBuild(WRITES_ROBOTS);
  const service = new SeoGenerated();
  const reply = await service.build(root, 'robots', access(undefined, true), seams);
  assert.equal(reply.result?.origin, 'built');
  assert.equal(reply.result?.files[0]?.text, `User-agent: *\nDisallow: /built\n# ${ENDPOINT.length}\n`);
  assert.equal(reply.lastBuild?.files[0]?.text, 'User-agent: *\nDisallow: /old\n', 'the project’s own last build is untouched and still offered');
  assert.deepEqual(projectContents(root), before, 'nothing in the project changed, dist included');
  const site = seams.sites[0] ?? '';
  assert.ok(!site.startsWith(root), 'the build ran outside the project');
  assert.deepEqual(leftovers(seams), [], 'the temporary folder is gone');
});

test('a failed, slow or cancelled build reports why and still removes its folder; one build runs at a time', async () => {
  const root = seoProject({ 'src/pages/robots.txt.ts': ENDPOINT });
  const failing = standInBuild('process.exit(3)');
  const failed = await new SeoGenerated().build(root, 'robots', access(undefined, true), failing);
  assert.equal(failed.problem, 'build-failed');
  assert.deepEqual(leftovers(failing), []);

  const slow = standInBuild('setTimeout(() => {}, 60000)', 300);
  const stopped = await new SeoGenerated().build(root, 'robots', access(undefined, true), slow);
  assert.equal(stopped.problem, 'build-slow');
  assert.deepEqual(leftovers(slow), []);

  const waiting = standInBuild('setTimeout(() => {}, 60000)');
  const service = new SeoGenerated();
  const first = service.build(root, 'robots', access(undefined, true), waiting);
  // The first build has started its process before another is asked for.
  await waitFor({ what: 'the first build started', read: () => waiting.sites.length, until: (count: number) => count === 1 });
  const second = await service.build(root, 'robots', access(undefined, true), waiting);
  assert.equal(second.problem, 'busy');
  service.cancel();
  assert.equal((await first).problem, 'cancelled');
  assert.deepEqual(leftovers(waiting), []);

  const empty = standInBuild('');
  const nothing = await new SeoGenerated().build(root, 'robots', access(undefined, true), empty);
  assert.equal(nothing.problem, 'not-built', 'a build that wrote no robots.txt says so');
  assert.deepEqual(leftovers(empty), []);
});

test('a host that cannot build refuses at once', async () => {
  const root = seoProject({ 'src/pages/robots.txt.ts': ENDPOINT });
  const reply = await new SeoGenerated().build(root, 'robots', access(undefined, false), standInBuild(WRITES_ROBOTS));
  assert.equal(reply.problem, 'build-failed');
  assert.equal(reply.buildable, false);
});

test('the reply parser refuses every shape it does not know', () => {
  const good = {
    result: { origin: 'served', accuracy: 'exact', files: [{ path: '/robots.txt', text: 'User-agent: *\n' }], filesSkipped: 0 },
    problem: undefined,
    lastBuild: { origin: 'last-build', accuracy: 'exact', files: [{ path: '/robots.txt', text: '' }], filesSkipped: 0, madeAtMs: 1 },
    served: true,
    running: true,
    buildable: false,
    routes: [{ file: 'src/pages/[a].astro', path: '/[a]/', paths: ['/x/'], total: 1 }],
    noindex: ['/private/'],
  };
  assert.equal(parseGeneratedReply(good).result?.origin, 'served');
  const files = Array.from({ length: 500 }, () => ({ path: '/a', text: 'x'.repeat(10_000) }));
  const routes = Array.from({ length: 2_000 }, () => good.routes[0]);
  const huge = parseGeneratedReply({ ...good, result: { ...good.result, files }, routes });
  assert.equal(huge.result?.files.length, 500);
  assert.equal(huge.routes.length, 2_000);
  const bad: readonly (readonly [string, unknown])[] = [
    ['unknown origin', { ...good, result: { ...good.result, origin: 'internet' } }],
    ['unknown problem', { ...good, problem: 'oops' }],
    ['a relative served path', { ...good, result: { ...good.result, files: [{ path: 'robots.txt', text: '' }] } }],
    ['no files', { ...good, result: { ...good.result, files: [] } }],
    ['a negative count', { ...good, result: { ...good.result, filesSkipped: -1 } }],
    ['a missing flag', { ...good, served: undefined }],
  ];
  for (const [name, input] of bad) {
    assert.throws(() => parseGeneratedReply(input), Error, name);
  }
  assert.throws(
    () => parseGeneratedReply({ ...good, lastBuild: { ...good.lastBuild, origin: 'served' } }),
    /Assertion failed: A last build is labelled as one/,
  );
});

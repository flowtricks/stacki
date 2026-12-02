// Goal: what Stacki writes for a feed source builds with a real Astro, and the built site shows exactly the posts
// Stacki's table shows; then the generated loader's safety net holds at build time: a second build sends a
// conditional request and keeps its posts on 304; a feed that is down keeps the last good posts from the cache; with
// no cache it uses the committed snapshot; with neither it fails, naming the feed's host and never its path or query.
// Method: throwaway projects get Stacki's generated config, loader and snapshot through the content service (exactly
// the add the dialog makes, fetched through safeFetch's test seams). Then `astro build` runs there against a local
// HTTPS server with a throwaway CA: the build's Node trusts it through NODE_EXTRA_CA_CERTS and resolves the feed's
// name to 127.0.0.1 through a small preload written into the project. No case touches the network. Astro 7 is
// Studio's install (linked); further installs can be named in STACKI_ASTRO_NODE_MODULES (comma-separated
// node_modules folders, e.g. Astro 5 and 6 copies), each run as its own project. Without Astro 7 the suite skips.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { readContentConfig, stopAllServices } from '#dist/electron/content/contentConfig.js';
import { parseContentConfig } from '#dist/electron/app/mainValidation.js';
import { astroRemoteService } from '#dist/electron/content/astroRemoteService.js';
import { forgetFeedReads } from '#dist/electron/content/sources/feed/feedSourceService.js';
import { parseSourcePlan } from '#dist/shared/properties/cmsSources/csvSourceContract.js';
import { parseRemoteDocumentList } from '#dist/shared/properties/cmsRemote.js';
import { CERTIFICATES, PUBLIC_IPV4, startTestServer, testFetch } from '../../../../helpers/safeFetchServer.ts';

const ROOT = process.cwd();
const STUDIO_MODULES = path.join(ROOT, 'studio/node_modules');
const REAL = ['astro', 'rolldown'].every((name) => fs.existsSync(path.join(STUDIO_MODULES, name, 'package.json')));
const realOnly = REAL ? {} : { skip: 'studio/node_modules has no astro and rolldown (run npm --prefix studio ci)' };
const EXTRA = (process.env['STACKI_ASTRO_NODE_MODULES'] ?? '')
  .split(',')
  .map((folder) => folder.trim())
  .filter((folder) => folder !== '' && fs.existsSync(path.join(folder, 'astro', 'package.json')));

const CONFIG = `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const posts = defineCollection({
\tloader: glob({ base: './src/content/posts', pattern: '**/*.md' }),
\tschema: z.object({ title: z.string() }),
});

export const collections = { posts };
`;

const PAGE = `---
import { getCollection } from 'astro:content';
const news = (await getCollection('news')).map((entry) => ({ id: entry.id, data: entry.data }));
---
<pre id="rows" set:html={JSON.stringify(news)} />
`;

// Resolves the feed's name to this computer inside the build's Node, and nothing else.
const DNS_PRELOAD = `const dns = require('node:dns');
const lookup = dns.lookup;
dns.lookup = function (name, options, callback) {
  if (name === 'news.example.com') {
    const done = typeof options === 'function' ? options : callback;
    const all = typeof options === 'object' && options !== null && options.all;
    process.nextTick(() => (all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4)));
    return;
  }
  return lookup.apply(this, arguments);
};
`;

const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel><title>Studio News</title><link>https://news.example.com/</link>
<item><title>Caf&#233; opening</title><link>https://news.example.com/2026/cafe-opening/</link><guid isPermaLink="false">https://news.example.com/?p=1</guid>
<dc:creator><![CDATA[Anna Lee]]></dc:creator><pubDate>Mon, 30 Nov 2026 18:04:11 +0000</pubDate><category>Events</category>
<description><![CDATA[We open on Friday&#8230;]]></description>
<content:encoded><![CDATA[<p>We open on <strong>Friday</strong>.</p><script>alert(1)</script><p>Come by!</p><img src="https://news.example.com/cafe.jpg">]]></content:encoded></item>
<item><title>Second post</title><link>https://news.example.com/2026/second/</link><pubDate>Sun, 29 Nov 2026 10:00:00 GMT</pubDate><description>Plain words</description></item>
<item><title>Bad link</title><link>javascript:alert(1)</link><description>x</description></item>
</channel></rss>`;

const projects: string[] = [];
test.after(() => {
  stopAllServices();
  for (const directory of projects) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function project(modules: string | undefined): string {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-feed-build-')));
  projects.push(directory);
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'fixture', private: true, type: 'module' }),
    // The content cache stays in the project, so a linked node_modules shared between projects never carries it.
    'astro.config.mjs': "export default { cacheDir: './.astro-cache' };\n",
    'src/content.config.ts': CONFIG,
    'src/content/posts/hello.md': '---\ntitle: Hello\n---\nHi\n',
    'src/pages/index.astro': PAGE,
    'test-dns.cjs': DNS_PRELOAD,
    'test-ca.pem': CERTIFICATES.testCa,
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), text);
  }
  if (modules === undefined) {
    fs.mkdirSync(path.join(directory, 'node_modules'), { recursive: true });
    for (const name of ['astro', 'rolldown']) {
      fs.symlinkSync(path.join(STUDIO_MODULES, name), path.join(directory, 'node_modules', name), 'dir');
    }
  } else {
    fs.symlinkSync(modules, path.join(directory, 'node_modules'), 'dir');
  }
  return directory;
}

// Async on purpose: the feed server lives in this process, and a blocking spawn would stop it answering the build.
async function build(projectPath: string) {
  const manifest: unknown = JSON.parse(fs.readFileSync(path.join(projectPath, 'node_modules/astro/package.json'), 'utf8'));
  const binField: unknown = typeof manifest === 'object' && manifest !== null ? Reflect.get(manifest, 'bin') : undefined;
  const bin = typeof binField === 'string' ? binField : String(typeof binField === 'object' && binField !== null ? Reflect.get(binField, 'astro') : '');
  fs.rmSync(path.join(projectPath, 'dist'), { recursive: true, force: true });
  const child = spawn(process.execPath, [path.join(projectPath, 'node_modules/astro', bin), 'build'], {
    cwd: projectPath,
    env: {
      ...process.env,
      ASTRO_TELEMETRY_DISABLED: '1',
      ELECTRON_RUN_AS_NODE: '1',
      NODE_EXTRA_CA_CERTS: path.join(projectPath, 'test-ca.pem'),
      NODE_OPTIONS: `--require ${path.join(projectPath, 'test-dns.cjs')}`,
    },
  });
  const chunks: string[] = [];
  child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk.toString('utf8')));
  child.stderr.on('data', (chunk: Buffer) => chunks.push(chunk.toString('utf8')));
  const timer = setTimeout(() => child.kill(), 180_000);
  const status = await new Promise<number | undefined>((resolve) => child.on('close', (code) => resolve(code ?? undefined)));
  clearTimeout(timer);
  const output = chunks.join('');
  if (status !== 0) {
    return { ok: false as const, output, rows: [] };
  }
  const html = fs.readFileSync(path.join(projectPath, 'dist/index.html'), 'utf8');
  const text = /<pre id="rows">([\s\S]*?)<\/pre>/.exec(html)?.[1] ?? '[]';
  const parsed: unknown = JSON.parse(text);
  assert.ok(Array.isArray(parsed));
  const rows = parsed.map((row: unknown) => {
    const id: unknown = typeof row === 'object' && row !== null ? Reflect.get(row, 'id') : undefined;
    const data: unknown = typeof row === 'object' && row !== null ? Reflect.get(row, 'data') : undefined;
    return { id: String(id), data: typeof data === 'object' && data !== null ? Object.fromEntries(Object.entries(data)) : {} };
  });
  return { ok: true as const, output, rows };
}

async function runOn(context: { after: (run: () => void | Promise<void>) => void; diagnostic: (message: string) => void }, modules: string | undefined) {
  forgetFeedReads();
  let mode: 'up' | 'down' = 'up';
  const conditional: string[] = [];
  const server = await startTestServer(context, (request, response) => {
    if (mode === 'down') {
      response.writeHead(503);
      response.end();
      return;
    }
    if (request.headers['if-none-match'] === '"v1"') {
      conditional.push(request.url ?? '');
      response.writeHead(304);
      response.end();
      return;
    }
    response.writeHead(200, { 'content-type': 'application/rss+xml; charset=utf-8', etag: '"v1"' });
    response.end(FEED);
  });
  const projectPath = project(modules);
  const astroManifest: unknown = JSON.parse(fs.readFileSync(path.join(projectPath, 'node_modules/astro/package.json'), 'utf8'));
  const version: unknown = typeof astroManifest === 'object' && astroManifest !== null ? Reflect.get(astroManifest, 'version') : undefined;
  const major = Number(String(version).split('.')[0]);
  const { fetcher } = testFetch(server.port, { names: { 'news.example.com': [PUBLIC_IPV4] } });
  const service = astroRemoteService(projectPath, {
    readConfig: async () => parseContentConfig(await readContentConfig(projectPath, { force: true })),
    trash: async () => assert.fail('nothing is trashed'),
    feedNetwork: { fetcher, timeoutMs: 5000, refreshDev: async () => undefined, now: () => Date.now() },
  });
  const url = `https://news.example.com:${server.port}/feed.xml?token=s3cret`;
  const spec = { collection: 'news', url, itemsMax: 50, idFrom: 'link' as const, snapshot: 'committed' as const };
  const plan = parseSourcePlan(await service.sourcePlan({ kind: 'add-feed', spec }));
  assert.ok(plan.kind === 'plan', JSON.stringify(plan));
  if (plan.kind !== 'plan') {
    return;
  }
  await service.feedEdit({ kind: 'add', spec, revision: plan.revision });

  // 1. The build lists the same posts, with the same words, as Stacki's table.
  const first = await build(projectPath);
  assert.ok(first.ok, `Astro ${String(major)} builds a feed source:\n${first.output}`);
  assert.doesNotMatch(first.output, /Could not update the feed/, 'the first build read the feed itself');
  const listed = parseRemoteDocumentList(await service.documents('news'));
  assert.deepEqual(first.rows.map((row) => row.id).sort(), ['bad-link', 'cafe-opening', 'second']);
  assert.deepEqual(listed.documents.map((document) => document.title).sort(), ['Bad link', 'Café opening', 'Second post']);
  const cafe = first.rows.find((row) => row.id === 'cafe-opening');
  assert.ok(cafe !== undefined);
  assert.equal(cafe.data['title'], 'Café opening');
  assert.equal(cafe.data['author'], 'Anna Lee');
  assert.equal(cafe.data['published'], '2026-11-30T18:04:11.000Z');
  assert.equal(cafe.data['summary'], 'We open on Friday…');
  assert.equal(cafe.data['content'], 'We open on Friday.\n\nCome by!', 'plain text: no tags, no script');
  assert.equal(cafe.data['image'], 'https://news.example.com/cafe.jpg');
  assert.deepEqual(cafe.data['categories'], ['Events']);
  const bad = first.rows.find((row) => row.id === 'bad-link');
  assert.equal(bad?.data['link'], undefined, 'a javascript: link never reaches the site');
  for (const document of listed.documents) {
    const opened = await service.document(document.id);
    const title = opened.fields.find((field) => field.name === 'title');
    const row = first.rows.find((each) => each.data['title'] === title?.value);
    assert.ok(row !== undefined, `${String(title?.value)} is on the page`);
    assert.ok(
      opened.fields.every((field) => field.readOnly === 'always'),
      'a feed post opens with every field locked',
    );
  }

  // 2. A second build asks conditionally and keeps its posts on 304.
  const second = await build(projectPath);
  assert.ok(second.ok, second.output);
  assert.equal(second.rows.length, 3);
  assert.match(second.output, /has not changed/);
  assert.ok(conditional.length >= 1, `Astro ${String(major)}: the second build sent If-None-Match`);

  // 3. The feed is down, the cache is warm: the last good posts stay.
  mode = 'down';
  const warm = await build(projectPath);
  assert.ok(warm.ok, warm.output);
  assert.equal(warm.rows.length, 3);
  assert.match(warm.output, /Keeping the posts from the last build/);

  // 4. Down and no cache (a clean CI build): the committed snapshot stands in.
  fs.rmSync(path.join(projectPath, '.astro-cache'), { recursive: true, force: true });
  fs.rmSync(path.join(projectPath, '.astro'), { recursive: true, force: true });
  const cold = await build(projectPath);
  assert.ok(cold.ok, cold.output);
  assert.deepEqual(cold.rows.map((row) => row.id).sort(), ['bad-link', 'cafe-opening', 'second']);
  assert.match(cold.output, /Using the saved snapshot/);

  // 5. Down, no cache, no snapshot: the build fails, naming the host only.
  fs.rmSync(path.join(projectPath, 'src/data/news.snapshot.json'));
  fs.rmSync(path.join(projectPath, '.astro-cache'), { recursive: true, force: true });
  fs.rmSync(path.join(projectPath, '.astro'), { recursive: true, force: true });
  const failed = await build(projectPath);
  assert.equal(failed.ok, false, `Astro ${String(major)}: a feed with nothing to fall back on fails the build`);
  assert.match(failed.output, /Could not update the feed at news\.example\.com:\d+: it answered 503\./);
  assert.doesNotMatch(failed.output, /s3cret|token=/, 'the build log never shows the feed’s query');
  context.diagnostic(`Astro ${String(major)}: build, conditional rebuild, warm cache, snapshot and failure checked`);
}

test('Stacki’s feed source builds on Astro 7, keeps the last good posts and falls back to its snapshot', realOnly, async (context) => {
  await runOn(context, undefined);
});

for (const modules of EXTRA) {
  test(`Stacki’s feed source builds on the Astro in ${modules}`, realOnly, async (context) => {
    await runOn(context, modules);
  });
}

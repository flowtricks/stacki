// Goal: an RSS or Atom feed source end to end in the content service, as Desktop's handlers call it: the feed step's
// preview of a pasted link (a feed; a web page whose <link rel="alternate"> names feeds; a page with none; a
// redirect; a reply too large, too slow or of the wrong type; addresses that resolve to private networks), adding
// exactly what the plan showed (config, loader, snapshot: one undo step), the read-only listing with its address and
// fetch time, Refresh (rows rewritten, the dev server asked to reload only the feed loader, the 30 s limit, a failed
// fetch keeping the last good rows), replacing the link, removing the source, and Studio's server, which has no
// network: it lists the snapshot's posts and refuses every fetch in words.
// Method: throwaway projects whose node_modules link Studio's real astro and rolldown, read by Stacki's real content
// config reader. "The internet" is a local HTTPS server with a throwaway CA, reached through safeFetch's test seams
// (test/helpers/safeFetchServer.ts): names resolve from a table, every checked public address dials the local server.
// No case touches the network. Without Studio's dependencies the checks skip and say why.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { readContentConfig, stopAllServices } from '#dist/electron/content/contentConfig.js';
import { parseContentConfig } from '#dist/electron/app/mainValidation.js';
import { astroRemoteService } from '#dist/electron/content/astroRemoteService.js';
import { forgetFeedReads } from '#dist/electron/content/sources/feed/feedSourceService.js';
import { FEED_LOADER_TEXT } from '#dist/shared/properties/dataSources/feed/feedLoaderFile.js';
import { parseFeedPreview, parseFeedRefreshAnswer } from '#dist/shared/properties/cmsSources/feedSourceContract.js';
import { parseSourcePlan, parseSourceStep } from '#dist/shared/properties/cmsSources/csvSourceContract.js';
import { parseRemoteDocumentList } from '#dist/shared/properties/cmsRemote.js';
import { startTestServer, testFetch, PUBLIC_IPV4 } from '../../../../helpers/safeFetchServer.ts';
import { removeFolder } from '../../../../helpers/removeFolder.ts';

const ROOT = process.cwd();
const STUDIO_MODULES = path.join(ROOT, 'studio/node_modules');
const REAL = ['astro', 'rolldown'].every((name) => fs.existsSync(path.join(STUDIO_MODULES, name, 'package.json')));
const realOnly = REAL ? {} : { skip: 'studio/node_modules has no astro and rolldown (run npm --prefix studio ci)' };

const CONFIG = `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const posts = defineCollection({
\tloader: glob({ base: './src/content/posts', pattern: '**/*.md' }),
\tschema: z.object({ title: z.string() }),
});

export const collections = { posts };
`;

const feedXml = (titles: readonly string[]) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>News</title><link>https://news.example.com/</link>${titles
    .map(
      (title) =>
        `<item><title>${title}</title><link>https://news.example.com/${title.toLowerCase()}</link><description>&lt;p&gt;About ${title}&lt;/p&gt;</description><pubDate>Tue, 01 Dec 2026 09:30:00 GMT</pubDate></item>`,
    )
    .join('')}</channel></rss>`;

const PAGE = (port: number) => `<!doctype html><html><head><title>News</title>
<link rel="alternate" type="application/rss+xml" title="All posts" href="/feed.xml">
<link rel="alternate" type="application/atom+xml" title="Comments" href="https://news.example.com:${port}/comments.atom">
<link rel="alternate" type="application/rss+xml" href="http://news.example.com/insecure.xml">
<link rel="stylesheet" href="/site.css"></head><body>Hi</body></html>`;

const projects: string[] = [];
test.after(() => {
  stopAllServices();
  for (const directory of projects) {
    removeFolder(directory);
  }
});

function project(): string {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-feed-source-')));
  projects.push(directory);
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'fixture', private: true, type: 'module' }),
    'astro.config.mjs': 'export default {};\n',
    'src/content.config.ts': CONFIG,
    'src/content/posts/hello.md': '---\ntitle: Hello\n---\nHi\n',
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), text);
  }
  fs.mkdirSync(path.join(directory, 'node_modules'), { recursive: true });
  for (const name of ['astro', 'rolldown']) {
    fs.symlinkSync(path.join(STUDIO_MODULES, name), path.join(directory, 'node_modules', name), 'dir');
  }
  return directory;
}

interface Network {
  readonly fetcher: ReturnType<typeof testFetch>['fetcher'];
  readonly timeoutMs: number;
  readonly refreshDev: (loaders: readonly string[]) => Promise<void>;
  readonly now: () => number;
}

function serviceOf(projectPath: string, network: Network | undefined) {
  return astroRemoteService(projectPath, {
    readConfig: async () => parseContentConfig(await readContentConfig(projectPath, { force: true })),
    trash: async () => assert.fail('nothing is trashed'),
    feedNetwork: network,
  });
}

const read = (projectPath: string, file: string) => {
  const absolute = path.join(projectPath, file);
  return fs.existsSync(absolute) ? fs.readFileSync(absolute, 'utf8') : undefined;
};

async function refusal(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
  return 'no refusal';
}

// The local "internet": a feed, a page that names feeds, a page that names none, a redirect, and the bad replies.
async function internet(context: { after: (run: () => void | Promise<void>) => void }) {
  let titles: readonly string[] = ['One', 'Two', 'Three'];
  let down = false;
  const server = await startTestServer(context, (request, response) => {
    const url = request.url ?? '';
    if (down) {
      response.writeHead(503);
      response.end();
      return;
    }
    if (url.startsWith('/feed.xml') || url.startsWith('/moved.xml')) {
      response.writeHead(200, { 'content-type': 'application/rss+xml; charset=utf-8' });
      response.end(feedXml(titles));
    } else if (url === '/') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(PAGE(port));
    } else if (url === '/plain') {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end('<!doctype html><html><head><title>No feeds</title></head><body></body></html>');
    } else if (url === '/old-feed') {
      response.writeHead(301, { location: '/moved.xml' });
      response.end();
    } else if (url === '/huge.xml') {
      response.writeHead(200, { 'content-type': 'application/rss+xml', 'content-length': String(6 * 1024 * 1024) });
      response.end();
    } else if (url === '/slow.xml') {
      response.writeHead(200, { 'content-type': 'application/rss+xml' });
      response.write('<rss>');
      // Never finishes: the deadline ends it.
    } else if (url === '/data.json') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{"items":[]}');
    } else if (url === '/broken.xml') {
      response.writeHead(200, { 'content-type': 'application/rss+xml' });
      response.end('<rss><channel><title>x</title>\n<item></channel></rss>');
    } else {
      response.writeHead(404);
      response.end();
    }
  });
  const port = server.port;
  const dev: string[][] = [];
  let clock = Date.UTC(2026, 11, 1, 12);
  const seams = testFetch(port, {
    names: { 'news.example.com': [PUBLIC_IPV4], 'intranet.example.com': ['10.0.0.5'], 'meta.example.com': ['169.254.169.254'] },
  });
  const network: Network = {
    fetcher: seams.fetcher,
    timeoutMs: 1_500,
    refreshDev: (loaders) => {
      dev.push([...loaders]);
      return Promise.resolve();
    },
    now: () => clock,
  };
  return {
    base: `https://news.example.com:${port}`,
    port,
    server,
    network,
    dev,
    events: seams.events,
    setTitles: (next: readonly string[]) => {
      titles = next;
    },
    setDown: (value: boolean) => {
      down = value;
    },
    tick: (ms: number) => {
      clock += ms;
    },
  };
}

test('preview: a feed, a page that names feeds, a page that names none, a redirect, and every bad reply', realOnly, async (context) => {
  forgetFeedReads();
  const web = await internet(context);
  const service = serviceOf(project(), web.network);
  const feed = parseFeedPreview(await service.feedRead({ kind: 'preview', preview: { url: `${web.base}/feed.xml?token=s3cret`, idFrom: undefined } }));
  assert.equal(feed.kind, 'feed');
  if (feed.kind === 'feed') {
    assert.equal(feed.title, 'News');
    assert.equal(feed.itemCount, 3);
    assert.equal(feed.idSuggestion, 'link');
    assert.deepEqual(
      feed.items.map((item) => [item.id, item.summary]),
      [
        ['one', 'About One'],
        ['two', 'About Two'],
        ['three', 'About Three'],
      ],
    );
  }
  const page = parseFeedPreview(await service.feedRead({ kind: 'preview', preview: { url: `${web.base}/`, idFrom: undefined } }));
  assert.deepEqual(page, {
    kind: 'choices',
    feeds: [
      { url: `${web.base}/feed.xml`, title: 'All posts', format: 'rss' },
      { url: `${web.base}/comments.atom`, title: 'Comments', format: 'atom' },
    ],
  });
  const moved = parseFeedPreview(await service.feedRead({ kind: 'preview', preview: { url: `${web.base}/old-feed`, idFrom: 'title' } }));
  assert.equal(moved.kind === 'feed' ? moved.url : '', `${web.base}/moved.xml`, 'a redirected feed is saved at the address it ended on');
  const cases: readonly (readonly [string, RegExp])[] = [
    [`${web.base}/plain`, /doesn’t name a feed/],
    [`${web.base}/huge.xml`, /larger than 5 MB/],
    [`${web.base}/slow.xml`, /didn’t answer within 2 seconds/],
    [`${web.base}/data.json`, /didn’t return the kind of data/],
    [`${web.base}/broken.xml`, /mistake in its markup \(line 2, column 7\)/],
    [`${web.base}/missing`, /404/],
    [`http://news.example.com:${web.port}/feed.xml`, /https/i],
    [`https://intranet.example.com:${web.port}/feed.xml`, /private|this computer|local network|isn’t on the public internet/i],
    [`https://meta.example.com:${web.port}/feed.xml`, /private|this computer|local network|isn’t on the public internet/i],
    [`https://localhost:${web.port}/feed.xml`, /.+/],
  ];
  for (const [url, message] of cases) {
    const said = await refusal(() => service.feedRead({ kind: 'preview', preview: { url, idFrom: undefined } }));
    assert.match(said, message, url);
    assert.doesNotMatch(said, /s3cret|feed\.xml|news\.example/, 'a refusal never names the link');
  }
  for (const event of web.events) {
    assert.doesNotMatch(JSON.stringify(event), /token|s3cret|\/feed\.xml/, 'safeFetch logs hosts and codes only');
  }
});

test('add, list, refresh, replace, remove, with undo: a feed source end to end', realOnly, async (context) => {
  forgetFeedReads();
  const web = await internet(context);
  const projectPath = project();
  const service = serviceOf(projectPath, web.network);
  const url = `${web.base}/feed.xml`;
  await service.feedRead({ kind: 'preview', preview: { url, idFrom: undefined } });
  const spec = { collection: 'news', url, itemsMax: 2, idFrom: 'link' as const, snapshot: 'committed' as const };
  const plan = parseSourcePlan(await service.sourcePlan({ kind: 'add-feed', spec }));
  assert.equal(plan.kind, 'plan');
  if (plan.kind !== 'plan') {
    return;
  }
  assert.deepEqual(
    plan.files.map((file) => [file.path, file.action]),
    [
      ['src/content.config.ts', 'change'],
      ['src/loaders/stacki-feed.ts', 'create'],
      ['src/data/news.snapshot.json', 'create'],
    ],
  );
  const config = plan.files[0]?.text ?? '';
  assert.match(config, /import \{ feedLoader \} from '\.\/loaders\/stacki-feed';/);
  assert.match(
    config,
    /loader: feedLoader\(\{ url: 'https:\/\/news\.example\.com:\d+\/feed\.xml', itemsMax: 2, idFrom: 'link', snapshot: 'src\/data\/news\.snapshot\.json' \}\),/,
  );
  assert.match(config, /export const collections = \{ posts, news \};/);

  // The feed changes after the review: the plan the person saw (the kept read) is what lands.
  web.setTitles(['Changed']);
  const step = parseSourceStep(await service.feedEdit({ kind: 'add', spec, revision: plan.revision }));
  assert.equal(read(projectPath, 'src/loaders/stacki-feed.ts'), FEED_LOADER_TEXT);
  const snapshot: unknown = JSON.parse(read(projectPath, 'src/data/news.snapshot.json') ?? '{}');
  const items: unknown = typeof snapshot === 'object' && snapshot !== null ? Reflect.get(snapshot, 'items') : undefined;
  assert.ok(Array.isArray(items));
  assert.deepEqual(
    items.map((item: unknown): unknown => (typeof item === 'object' && item !== null ? Reflect.get(item, 'id') : undefined)),
    ['one', 'two'],
  );

  const listed = parseRemoteDocumentList(await service.documents('news'));
  assert.deepEqual(
    listed.documents.map((document) => document.title),
    ['One', 'Two'],
  );
  assert.equal(listed.source?.kind, 'rss-feed');
  assert.deepEqual(listed.source?.access, { kind: 'read', reason: 'web-source' });
  assert.equal(listed.source?.web?.url, url);
  assert.equal(listed.source?.web?.fetchedAtMs, Date.UTC(2026, 11, 1, 12));
  await assert.rejects(service.write({ id: listed.documents[0]?.id ?? '', field: 'title', value: 'x' }), /read-only|can’t be changed|change it/i);

  // Refresh too soon, then after the limit; the dev server reloads only the feed loader.
  web.tick(31_000);
  const refreshed = parseFeedRefreshAnswer(await service.feedEdit({ kind: 'refresh', collection: 'news' }));
  assert.equal(refreshed.itemCount, 1);
  assert.deepEqual(web.dev.at(-1), ['stacki-feed']);
  assert.match(await refusal(() => service.feedEdit({ kind: 'refresh', collection: 'news' })), /Try again in \d+ seconds/);
  assert.deepEqual(
    parseRemoteDocumentList(await service.documents('news')).documents.map((document) => document.title),
    ['Changed'],
  );
  // A failed refresh keeps the last good rows.
  web.setDown(true);
  web.tick(31_000);
  assert.match(await refusal(() => service.feedEdit({ kind: 'refresh', collection: 'news' })), /503/);
  assert.deepEqual(
    parseRemoteDocumentList(await service.documents('news')).documents.map((document) => document.title),
    ['Changed'],
  );
  web.setDown(false);

  // Replace the link: the config's url and the snapshot change together, as one step.
  const other = `${web.base}/moved.xml`;
  const replacePlan = parseSourcePlan(await service.sourcePlan({ kind: 'replace-feed', collection: 'news', url: other }));
  assert.equal(replacePlan.kind, 'plan');
  if (replacePlan.kind === 'plan') {
    assert.deepEqual(
      replacePlan.files.map((file) => file.path),
      ['src/content.config.ts', 'src/data/news.snapshot.json'],
    );
    await service.feedEdit({ kind: 'replace', collection: 'news', url: other, revision: replacePlan.revision });
    assert.match(read(projectPath, 'src/content.config.ts') ?? '', /moved\.xml/);
  }

  // Remove: config, loader and snapshot go in one step; undo brings all three back.
  const removePlan = parseSourcePlan(await service.sourcePlan({ kind: 'remove', collection: 'news' }));
  assert.equal(removePlan.kind, 'plan');
  if (removePlan.kind !== 'plan') {
    return;
  }
  assert.deepEqual(
    removePlan.files.map((file) => [file.path, file.action]),
    [
      ['src/content.config.ts', 'change'],
      ['src/loaders/stacki-feed.ts', 'remove'],
      ['src/data/news.snapshot.json', 'remove'],
    ],
  );
  const removed = parseSourceStep(await service.sourceRemove('news', removePlan.revision));
  assert.equal(read(projectPath, 'src/content.config.ts'), CONFIG);
  assert.equal(read(projectPath, 'src/loaders/stacki-feed.ts'), undefined);
  await service.sourceRevert(removed.undo, 'undo');
  assert.equal(read(projectPath, 'src/loaders/stacki-feed.ts'), FEED_LOADER_TEXT);
  // Undo of the add itself takes the source out again.
  await service.sourceRevert(removed.undo, 'redo');
  await assert.rejects(service.sourceRevert(step.undo, 'undo'), 'an add whose files moved on since is not undone blindly');
});

test('no snapshot: the rows live in Stacki’s preview cache, and the config names no snapshot', realOnly, async (context) => {
  forgetFeedReads();
  const web = await internet(context);
  const projectPath = project();
  const service = serviceOf(projectPath, web.network);
  const url = `${web.base}/feed.xml`;
  const spec = { collection: 'news', url, itemsMax: 50, idFrom: 'title' as const, snapshot: 'none' as const };
  const plan = parseSourcePlan(await service.sourcePlan({ kind: 'add-feed', spec }));
  assert.ok(plan.kind === 'plan');
  if (plan.kind !== 'plan') {
    return;
  }
  assert.doesNotMatch(plan.files[0]?.text ?? '', /snapshot/);
  await service.feedEdit({ kind: 'add', spec, revision: plan.revision });
  assert.ok(read(projectPath, '.stacki/preview/sources/news.json') !== undefined);
  assert.equal(read(projectPath, 'src/data/news.snapshot.json'), undefined);
  assert.equal(parseRemoteDocumentList(await service.documents('news')).documents.length, 3);
});

test('Studio’s server has no network: it lists the snapshot and refuses every fetch in words', realOnly, async (context) => {
  forgetFeedReads();
  const web = await internet(context);
  const projectPath = project();
  const desktop = serviceOf(projectPath, web.network);
  const url = `${web.base}/feed.xml`;
  const spec = { collection: 'news', url, itemsMax: 50, idFrom: 'link' as const, snapshot: 'committed' as const };
  const plan = parseSourcePlan(await desktop.sourcePlan({ kind: 'add-feed', spec }));
  assert.ok(plan.kind === 'plan');
  if (plan.kind === 'plan') {
    await desktop.feedEdit({ kind: 'add', spec, revision: plan.revision });
  }
  const studio = serviceOf(projectPath, undefined);
  assert.equal(parseRemoteDocumentList(await studio.documents('news')).documents.length, 3);
  for (const run of [
    () => studio.feedRead({ kind: 'preview', preview: { url, idFrom: undefined } }),
    () => studio.feedEdit({ kind: 'refresh', collection: 'news' }),
  ]) {
    assert.match(await refusal(run), /Works in Stacki Desktop/);
  }
});

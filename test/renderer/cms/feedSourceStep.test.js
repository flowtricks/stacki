// Goal: the Add source dialog's feed step, as a designer meets it: paste a website's address, choose one of the feeds
// it names from a Dropdown, see the first posts as plain text with their page addresses, pick where addresses come
// from (the suggestion marked), how many posts to keep and whether a copy is saved in the site, review every file as
// highlighted code, add it as one undo step. A link that is not a feed, or a page that names none, is a toast; the
// step never appends a paragraph. The table header of a feed source offers Refresh and the feed's menu.
// Method: the real components are bundled with esbuild and mounted in jsdom. Their calls pass the real renderer
// boundary (src/ipc/feedSource.ts, remoteSource.ts) and are answered by the real feed source service from dist over a
// throwaway project, fetching through safeFetch's test seams from a local HTTPS server (no network, no Astro run).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { feedSourceService, forgetFeedReads } = require('#dist/electron/content/sources/feed/feedSourceService.js');
const { csvSourceService } = require('#dist/electron/content/sources/csvSourceService.js');
const { parseAstroRemoteEdit, parseAstroRemoteRead } = require('#dist/shared/properties/astroContent.js');
const { FEED_LOADER_TEXT } = require('#dist/shared/properties/dataSources/feed/feedLoaderFile.js');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor: pollFor } = require('../../helpers/waitFor.js');

const output = repoPath('node_modules/.stacki-test/feed-source-step.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: [
      "export { AddSourceDialog } from './src/features/cms/sources/addSource/AddSourceDialog';",
      "export { AddSourceMenu } from './src/features/cms/sources/AddSourceMenu';",
      "export { ReadOnlyTools } from './src/features/cms/sources/SourceStatus';",
      "export { SourceUndoContext } from './src/features/cms/sources/sourceUndo';",
      "export { subscribeErrorToasts } from './src/ui/errorNotices';",
      "export { setActualRole } from './src/lib/currentRole';",
      "export { ADMIN_VIEW } from './shared/properties/projectRoles';",
    ].join('\n'),
    resolveDir: repoPath('.'),
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  loader: { '.css': 'empty' },
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  logLevel: 'silent',
});
const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
global.window = dom.window;
for (const name of [
  'document',
  'navigator',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLTextAreaElement',
  'HTMLDialogElement',
  'HTMLFormElement',
  'Element',
  'Node',
  'localStorage',
  'requestAnimationFrame',
  'cancelAnimationFrame',
]) {
  global[name] = dom.window[name];
}
global.IS_REACT_ACT_ENVIRONMENT = true;
global.ResizeObserver = class {
  observe() {}
  disconnect() {}
};
window.HTMLDialogElement.prototype.showModal ??= function showModal() {
  this.setAttribute('open', '');
};
window.HTMLDialogElement.prototype.close ??= function close() {
  this.removeAttribute('open');
};
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { AddSourceDialog, AddSourceMenu, ReadOnlyTools, SourceUndoContext, subscribeErrorToasts, setActualRole, ADMIN_VIEW } = require(output);

const CONFIG = `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const posts = defineCollection({
\tloader: glob({ base: './src/content/posts', pattern: '**/*.md' }),
\tschema: z.object({ title: z.string() }),
});

export const collections = { posts };
`;

const feedXml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Studio News</title>
<item><title>Hello world</title><link>https://news.example.com/hello-world</link><description>&lt;p&gt;First &lt;b&gt;post&lt;/b&gt;&lt;/p&gt;</description><pubDate>Tue, 01 Dec 2026 09:30:00 GMT</pubDate></item>
<item><title>Second post</title><link>https://news.example.com/second</link><description>Plain words</description></item>
</channel></rss>`;

const toasts = [];
subscribeErrorToasts(
  (notice) => toasts.push(notice.message),
  () => undefined,
);
const projects = [];
test.after(() => {
  for (const directory of projects) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function project() {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-feed-step-')));
  projects.push(directory);
  for (const [file, text] of Object.entries({
    'node_modules/astro/package.json': JSON.stringify({ name: 'astro', version: '7.4.13' }),
    'src/content.config.ts': CONFIG,
  })) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), text);
  }
  return directory;
}

// The local "internet" and the host: the real feed service behind the real request parsers.
async function host(context, projectPath) {
  const { startTestServer, testFetch, PUBLIC_IPV4 } = await import('../../helpers/safeFetchServer.ts');
  const server = await startTestServer(context, (request, response) => {
    if (request.url === '/feed.xml') {
      response.writeHead(200, { 'content-type': 'application/rss+xml' });
      response.end(feedXml);
    } else if (request.url === '/') {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end('<html><head><link rel="alternate" type="application/rss+xml" title="All posts" href="/feed.xml"></head></html>');
    } else if (request.url === '/about') {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end('<html><head><title>About</title></head></html>');
    } else {
      response.writeHead(404);
      response.end();
    }
  });
  const { fetcher } = testFetch(server.port, { names: { 'news.example.com': [PUBLIC_IPV4] } });
  const collections = async () => [{ name: 'posts', loader: { kind: 'glob' } }];
  const feeds = feedSourceService(projectPath, {
    collections,
    network: { fetcher, timeoutMs: 3000, refreshDev: async () => undefined, now: () => Date.UTC(2026, 11, 2) },
  });
  const csv = csvSourceService(projectPath, { collections, documentId: (collection, id) => `${collection}.${id}` });
  const answer = async (run) => {
    try {
      return { ok: true, value: await run() };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  };
  window.avb = {
    contentRemoteRead: async ({ request }) => {
      const read = parseAstroRemoteRead(request);
      return answer(() => {
        switch (read.operation) {
          case 'sourceStart':
            return csv.start();
          case 'feed':
            return feeds.preview(read.request.preview);
          case 'sourcePlan':
            return feeds.plan(read.plan);
          default:
            throw new Error(`unexpected read ${read.operation}`);
        }
      });
    },
    contentRemoteEdit: async ({ request }) => {
      const edit = parseAstroRemoteEdit(request);
      return answer(() =>
        edit.operation === 'feed' && edit.request.kind === 'add' ? feeds.add(edit.request.spec, edit.request.revision) : csv.revert(edit.token, edit.direction),
      );
    },
    openExternal: async () => ({ ok: true }),
  };
  return `https://news.example.com:${server.port}`;
}

const roots = [];
async function render(element) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(element));
  return container;
}
test.afterEach(async () => {
  for (const root of roots.splice(0)) {
    await act(async () => root.unmount());
  }
  document.body.innerHTML = '';
  toasts.length = 0;
  forgetFeedReads();
});

const waitFor = (read, what = 'the dialog state') =>
  pollFor({
    what,
    read: async () => {
      await act(async () => undefined);
      return read();
    },
    until: (value) => Boolean(value),
  });
const click = (element) => act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
const buttonNamed = (name) => [...document.querySelectorAll('button')].find((button) => button.textContent.trim() === name);
const read = (projectPath, file) => (fs.existsSync(path.join(projectPath, file)) ? fs.readFileSync(path.join(projectPath, file), 'utf8') : undefined);
async function type(input, text) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, text);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
const submit = (form) => act(async () => form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));

test('the menu offers the feed beside the spreadsheet file, with its icon and one line', async () => {
  setActualRole(ADMIN_VIEW);
  await render(React.createElement(AddSourceMenu, { start: undefined, onCollection: () => undefined, onSource: () => undefined }));
  await click(document.querySelector('button[aria-haspopup="menu"]'));
  const rows = [...document.querySelectorAll('[role="menuitem"]')];
  assert.deepEqual(
    rows.map((row) => row.querySelector('.menu-label').textContent),
    ['Collection', 'Spreadsheet file (CSV)', 'Google Sheet or CSV link', 'API (JSON link)', 'Blog or news feed (RSS)'],
  );
  const feed = rows[4];
  assert.equal(feed.querySelector('.menu-description').textContent, 'Posts from any blog or news feed.');
  assert.equal(feed.querySelector('svg')?.getAttribute('data-central-icon'), 'live-full');
});

test('a website address: its feed chosen, previewed as plain text, reviewed and added as one undo step', async (context) => {
  setActualRole(ADMIN_VIEW);
  const projectPath = project();
  const base = await host(context, projectPath);
  const recorded = [];
  const added = [];
  await render(
    React.createElement(
      SourceUndoContext.Provider,
      { value: (step) => recorded.push(step) },
      React.createElement(AddSourceDialog, {
        projectPath,
        kind: 'rss-feed',
        onOpenFile: undefined,
        onAdded: (name) => added.push(name),
        onClose: () => undefined,
      }),
    ),
  );
  const input = await waitFor(() => document.querySelector('#feed-step-address'), 'the address field');
  assert.equal(buttonNamed('Review changes')?.disabled ?? buttonNamed('Review')?.disabled, true, 'nothing to review before a feed is read');
  // A page with no feed: a toast, and the step stays as it was.
  await type(input, `${base}/about`);
  await submit(input.closest('form'));
  await waitFor(() => toasts.length > 0, 'the toast');
  assert.match(toasts[0], /doesn’t name a feed/);
  assert.ok(document.querySelector('.feed-preview') === null, 'no preview after a refusal');
  assert.equal(document.querySelectorAll('.modal-body p').length, 0, 'no paragraph is appended');
  // The website: its feeds in a Dropdown.
  await type(input, `${base}/`);
  await submit(input.closest('form'));
  const chooser = await waitFor(() => document.querySelector('[aria-label="Feed"]'), 'the feed chooser');
  await click(chooser);
  await click(await waitFor(() => [...document.querySelectorAll('.dd-option')].find((option) => option.textContent.includes('All posts'))));
  await waitFor(() => document.querySelectorAll('.feed-preview-item').length === 2, 'the posts');
  const items = [...document.querySelectorAll('.feed-preview-item')];
  assert.equal(items[0].querySelector('.feed-preview-title').textContent, 'Hello world');
  assert.equal(items[0].querySelector('.feed-preview-summary').textContent, 'First post', 'a post is plain text, never HTML');
  assert.equal(items[0].querySelector('.feed-preview-address').textContent, '/hello-world');
  assert.ok(document.querySelector('.feed-preview b') === null, 'no markup from the feed');
  assert.match(document.querySelector('.feed-preview-count').textContent, /RSS · 2 posts/);
  assert.equal(document.querySelector('.csv-field input:not(#feed-step-address)').value, 'studioNews');
  // Review: every file as code; Add writes exactly that.
  const review = [...document.querySelectorAll('.modal-footer button.primary')].at(-1);
  assert.equal(review.disabled, false);
  await click(review);
  await waitFor(
    () =>
      document.querySelectorAll('.add-source-review-file, .add-source-review [data-path]').length > 0 ||
      document.querySelector('.add-source-review:not([aria-busy])'),
    'the review',
  );
  const reviewText = document.querySelector('.add-source-review').textContent;
  assert.match(reviewText, /src\/content\.config\.ts/);
  assert.match(reviewText, /src\/loaders\/stacki-feed\.ts/);
  assert.match(reviewText, /src\/data\/studioNews\.snapshot\.json/);
  await click([...document.querySelectorAll('.modal-footer button.primary')].at(-1));
  await waitFor(() => added.length === 1, 'the add');
  assert.deepEqual(added, ['studioNews']);
  assert.equal(read(projectPath, 'src/loaders/stacki-feed.ts'), FEED_LOADER_TEXT);
  assert.match(
    read(projectPath, 'src/content.config.ts'),
    /studioNews = defineCollection\(\{\n\tloader: feedLoader\(\{ url: 'https:\/\/news\.example\.com:\d+\/feed\.xml', itemsMax: 50, idFrom: 'link'/,
  );
  assert.equal(recorded.length, 1, 'one undo step');
});

test('the feed’s table header: Refresh with its last fetch in a tooltip, and the feed menu', async () => {
  setActualRole(ADMIN_VIEW);
  const fetchedAtMs = Date.now() - 5 * 60_000;
  await render(
    React.createElement(ReadOnlyTools, {
      access: {
        kind: 'read',
        reason: 'Rows come from a feed.',
        errored: false,
        refresh: {
          projectPath: '/project',
          collection: 'news',
          kind: 'rss-feed',
          web: { url: 'https://news.example.com/feed.xml', fetchedAtMs, stale: false },
        },
        items: 'view',
      },
    }),
  );
  const refresh = document.querySelector('.cms-source-refresh');
  assert.match(refresh.getAttribute('data-tooltip'), /Last fetched 5 min ago/);
  // The menu every web kind shares: Open, the kind's change, Remove source…, in that order.
  await click(document.querySelector('button[aria-haspopup="menu"].cms-source-refresh'));
  assert.deepEqual(
    [...document.querySelectorAll('[role="menuitem"]')].map((row) => row.textContent.trim()),
    ['Open feed in browser', 'Replace link…', 'Remove source…'],
  );
});

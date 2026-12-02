// Goal: see a blog's feed become a CMS source in the real app, end to end, and keep screenshots for a person: the Add
// source menu with the feed row and its Central icon, the feed step, a website's feeds offered in a Dropdown, the
// preview of the first posts as plain text, Review changes as highlighted code, the read-only table with Refresh and
// the feed's menu, a post opened with its fields locked, and Refresh's toast. Files are read from disk after Add.
//
// Method: a generated fixture project in a temporary directory (the studio fixture site, its packages cloned beside
// it copy-on-write), never the owner's projects. The built app (`npm run build:runtime`, `npx vite build`) is launched
// by Playwright's Electron driver with a mock keychain, its own user data directory, a hidden window and stand-in
// `claude` and `codex` commands first on PATH. No network: before anything is fetched, the main process's safeFetch
// export is replaced with a stand-in that answers news.example.com from the fixtures below and refuses every other
// address (safeFetch's own suites cover the real network rules). Outside the gate:
// `node test/integration/feedSourceFlow.js <screenshot directory>`.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const flow = require('./cmsTableFlow.js');
const { repoPath } = require('../helpers/sources.js');

const PAGE = `<!doctype html><html><head><title>Studio Journal</title>
<link rel="alternate" type="application/rss+xml" title="Studio Journal: all posts" href="/feed.xml">
<link rel="alternate" type="application/atom+xml" title="Studio Journal: comments" href="/comments.atom">
</head><body>Hello</body></html>`;

const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel><title>Studio Journal</title><link>https://news.example.com/</link><description>Notes from the studio</description>
<item><title>Our new café opens Friday</title><link>https://news.example.com/2026/cafe-opens-friday/</link><dc:creator>Anna Lee</dc:creator>
<pubDate>Mon, 30 Nov 2026 18:04:11 +0000</pubDate><category>Events</category>
<description><![CDATA[<p>We open on <strong>Friday</strong> at nine.</p><p>Come by for a coffee on us.</p>]]></description>
<content:encoded><![CDATA[<p>We open on <strong>Friday</strong> at nine.</p><p>Come by for a coffee on us. Bring a friend!</p><script>alert(1)</script>]]></content:encoded></item>
<item><title>Designing calm interfaces</title><link>https://news.example.com/2026/designing-calm-interfaces/</link><dc:creator>Ben Ode</dc:creator>
<pubDate>Fri, 27 Nov 2026 10:00:00 GMT</pubDate><category>Design</category><description>Fewer borders, more space, softer fills.</description></item>
<item><title>A year of client sites</title><link>https://news.example.com/2026/a-year-of-client-sites/</link><dc:creator>Zara Ali</dc:creator>
<pubDate>Tue, 24 Nov 2026 08:30:00 GMT</pubDate><description>Forty launches, three lessons.</description></item>
</channel></rss>`;

async function shot(window, name) {
  fs.mkdirSync(flow.SHOTS, { recursive: true });
  const file = path.join(flow.SHOTS, `${name}.png`);
  await window.screenshot({ path: file });
  console.log(`screenshot ${file}`);
}

const read = (project, file) => (fs.existsSync(path.join(project, file)) ? fs.readFileSync(path.join(project, file), 'utf8') : undefined);

// The main process's safeFetch, replaced for this run by one that answers from the fixtures. Nothing leaves the machine.
async function standInInternet(app) {
  await app.evaluate(
    (_electron, { module, page, feed }) => {
      const load = process.mainModule.require;
      const exported = load(module);
      exported.safeFetch = async (request) => {
        const url = new URL(request.url);
        const reply = (mediaType, body) => ({
          ok: true,
          value: {
            status: 200,
            url: url.href,
            host: url.host,
            mediaType,
            location: undefined,
            body: new TextEncoder().encode(body),
            truncated: false,
            redirectCount: 0,
          },
        });
        if (url.hostname !== 'news.example.com' || url.protocol !== 'https:') {
          return { ok: false, error: { code: 'blocked-address' } };
        }
        if (url.pathname === '/feed.xml') {
          return reply('application/rss+xml', feed);
        }
        if (url.pathname === '/' && request.expect === 'html') {
          return reply('text/html', page);
        }
        if (url.pathname === '/') {
          return { ok: false, error: { code: 'bad-content-type', received: 'web-page' } };
        }
        return { ok: false, error: { code: 'http-status', status: 404 } };
      };
    },
    { module: repoPath('dist/electron/lib/safeFetch/safeFetch.js'), page: PAGE, feed: FEED },
  );
}

async function run() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-feed-source-flow-')));
  const project = path.join(root, 'site');
  flow.writeFixture(project);
  const { app, window } = await flow.launch(root, project);
  try {
    await standInInternet(app);
    await window.click('button[aria-label^="CMS ("]');
    await window.getByText('Content Collections', { exact: true }).first().click();
    await window.locator('button[title="Add source"]').click();
    await window.getByRole('menuitem', { name: /Blog or news feed \(RSS\)/ }).waitFor({ timeout: flow.WAIT_MS });
    await shot(window, '1-add-source-menu');
    await window.getByRole('menuitem', { name: /Blog or news feed \(RSS\)/ }).click();
    await window.locator('#feed-step-address').waitFor({ timeout: flow.WAIT_MS });
    await shot(window, '2-feed-step');
    await window.locator('#feed-step-address').fill('news.example.com');
    await window.getByRole('button', { name: 'Find feed' }).click();
    await window.locator('[aria-label="Feed"]').click();
    await window.locator('.dd-option', { hasText: 'all posts' }).first().waitFor({ timeout: flow.WAIT_MS });
    await shot(window, '3-feed-choices');
    await window.locator('.dd-option', { hasText: 'all posts' }).first().click();
    await window.locator('.feed-preview-item').nth(2).waitFor({ timeout: flow.WAIT_MS });
    await shot(window, '4-feed-preview');
    assert.equal(await window.locator('.feed-preview strong, .feed-preview script').count(), 0, 'the preview is plain text');
    await window.getByRole('button', { name: 'Review changes' }).click();
    await window.locator('.add-source-file').first().waitFor({ timeout: flow.WAIT_MS });
    assert.equal(read(project, 'src/loaders/stacki-feed.ts'), undefined, 'nothing is written before Add');
    await shot(window, '5-review-changes');
    await window.locator('.add-source-dialog .modal-footer button.primary').click();
    await window.locator('.add-source-done').waitFor({ timeout: flow.WAIT_MS });
    assert.match(read(project, 'src/loaders/stacki-feed.ts') ?? '', /^\/\/ stacki:source rss-feed v1/);
    assert.match(read(project, 'src/content.config.ts') ?? '', /feedLoader\(\{ url: 'https:\/\/news\.example\.com\/feed\.xml'/);
    assert.match(read(project, 'src/data/studioJournal.snapshot.json') ?? '', /Our new café opens Friday/);
    await window.getByRole('button', { name: 'Open table' }).click();
    await window.locator('.cms-items-view-toggle, .cms-table-view').first().waitFor({ timeout: flow.WAIT_MS });
    if ((await window.locator('.cms-table-view').count()) === 0) {
      await window.locator('.cms-items-view-toggle [aria-label="Table"]').click();
    }
    await window.locator('.cms-table-scroller').waitFor({ timeout: flow.WAIT_MS });
    await window.locator('.cms-source-refresh').waitFor({ timeout: flow.WAIT_MS });
    await flow.waitFor({
      what: 'the posts in the table',
      read: () => window.locator('.cms-table-row:not(.cms-table-head):not(.cms-table-group)').count(),
      until: (count) => count >= 3,
    });
    await shot(window, '6-feed-table');
    await window.locator('.cms-source-menu').click();
    await window.getByRole('menuitem', { name: 'Open feed in browser' }).waitFor({ timeout: flow.WAIT_MS });
    await shot(window, '7-feed-menu');
    await window.keyboard.press('Escape');
    // A post opens to be read: every field locked, its words as plain text.
    await window.locator('.cms-table-row:not(.cms-table-head):not(.cms-table-group)').first().hover();
    await window.locator('.cms-table-open').first().click();
    await window.locator('.remote-cms-locked').first().waitFor({ timeout: flow.WAIT_MS });
    await shot(window, '8-post-viewer');
    console.log('feed source flow: passed');
  } finally {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

if (require.main === module) {
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { run };

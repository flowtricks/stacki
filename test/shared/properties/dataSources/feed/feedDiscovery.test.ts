// Goal: autodiscovery offers exactly the https feeds a page names in <link rel="alternate"> tags, resolved against the
// page (or its <base>), in page order, without repeats, within its bounds; it ignores everything else on the page.
// Method: hand-written pages, including hostile ones (huge pages, thousands of link tags, javascript: and http feeds,
// credentials, odd attribute quoting), run through the shipped scanner from dist.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { discoverFeeds, FEED_DISCOVERY_LIMITS } from '#dist/shared/properties/dataSources/feed/feedDiscovery.js';
import { timeGrowth } from '../../../../helpers/scaleFixtures.ts';

const PAGE = 'https://site.example/blog/';

test('the feeds a page names, resolved, typed, titled, in order and without repeats', () => {
  const html = `<!doctype html><html><head>
    <link rel="stylesheet" href="/a.css">
    <link rel="alternate" type="application/rss+xml" title="Posts &amp; news" href="feed.xml">
    <LINK REL="Alternate home" TYPE="application/atom+xml" HREF='/atom.xml' title='Atom'>
    <link rel=alternate type=application/rss+xml href=/feed.xml>
    <link rel="alternate" type="application/rdf+xml" href="https://site.example/rdf">
    <link rel="alternate" hreflang="fr" href="/fr/">
  </head><body><a rel="alternate" type="application/rss+xml" href="/not-a-link-tag.xml">x</a></body></html>`;
  assert.deepEqual(discoverFeeds(html, PAGE), [
    { url: 'https://site.example/blog/feed.xml', title: 'Posts & news', format: 'rss' },
    { url: 'https://site.example/atom.xml', title: 'Atom', format: 'atom' },
    { url: 'https://site.example/feed.xml', title: undefined, format: 'rss' },
    { url: 'https://site.example/rdf', title: undefined, format: 'rss' },
  ]);
});

test('only https feeds without credentials are offered; a <base> moves relative links', () => {
  const html = `<head><base href="https://cdn.example/root/">
    <link rel="alternate" type="application/rss+xml" href="javascript:alert(1)">
    <link rel="alternate" type="application/rss+xml" href="http://site.example/insecure.xml">
    <link rel="alternate" type="application/rss+xml" href="https://user:pw@site.example/x.xml">
    <link rel="alternate" type="application/rss+xml" href="data:text/xml,<rss/>">
    <link rel="alternate" type="application/rss+xml" href="feed">`;
  assert.deepEqual(discoverFeeds(html, PAGE), [{ url: 'https://cdn.example/root/feed', title: undefined, format: 'rss' }]);
});

test('bounds: at most 8 feeds, 400 link tags and the first 512 KB of the page are read, quickly', () => {
  const many = Array.from({ length: 50 }, (_, index) => `<link rel="alternate" type="application/rss+xml" href="/f${index}.xml">`).join('');
  assert.equal(discoverFeeds(many, PAGE).length, FEED_DISCOVERY_LIMITS.feedsMax);
  const late = `${'<link rel="icon" href="/i.png">'.repeat(500)}<link rel="alternate" type="application/rss+xml" href="/late.xml">`;
  assert.deepEqual(discoverFeeds(late, PAGE), [], 'a feed past the 400th link tag is not read');
  const far = `${' '.repeat(FEED_DISCOVERY_LIMITS.pageCharsMax)}<link rel="alternate" type="application/rss+xml" href="/far.xml">`;
  assert.deepEqual(discoverFeeds(far, PAGE), []);
  // Linear, measured against itself: the same hostile pages at an eighth of the size and at full size. Linear work
  // grows about 8x; quadratic, 64x.
  const hostile = (fraction: number) => [
    `<link ${'a'.repeat(Math.floor(FEED_DISCOVERY_LIMITS.pageCharsMax * fraction))}`,
    '<link rel="alternate" '.repeat(Math.floor(30_000 * fraction)),
  ];
  const [smallPages, largePages] = [hostile(1 / 8), hostile(1)];
  const scan = (pages: readonly string[]) => () => {
    for (const page of pages) {
      discoverFeeds(page, PAGE);
    }
  };
  const growth = timeGrowth({ small: scan(smallPages), large: scan(largePages) });
  assert.ok(growth < 24, `hostile pages are scanned in linear time (8x the page took ${growth.toFixed(1)}x as long)`);
});

// Goal: static sitemaps are edited by splicing only the entry the gesture owns, values are XML escaped, the
// reader refuses documents it cannot edit safely, and the leave-out rules match as the config's filter does.
// Method: exact-text comparisons over hand-formatted XML with comments and extension elements, hostile
// documents and values, and a table of rules against paths.
import assert from 'node:assert/strict';
import test from 'node:test';
import { addSitemapUrls, parseSitemapFile, removeSitemapUrls, setSitemapField, starterSitemap } from '#dist/shared/properties/seo/sitemap/sitemapXml.js';
import { isLeftOut, parseSitemapSettings, printSitemapSettings, leaveOutRule } from '#dist/shared/properties/seo/sitemap/sitemapRules.js';
import { parseSitemapEdit } from '#dist/shared/properties/seo/sitemap/sitemapEdits.js';
import { parseSeoChangeRequest, parseSeoSaveRequest, parseSeoSetupRequest } from '#dist/shared/properties/seo/seoContract.js';

const FILE = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <!-- Home first. -->
  <url>
    <loc>https://x.test/</loc>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>https://x.test/a?b=1&amp;c=2</loc>
    <image:image><image:loc>https://x.test/i.png</image:loc></image:image>
  </url>
</urlset>
`;

test('entries are read with entities and extension elements left alone', () => {
  const parsed = parseSitemapFile(FILE);
  assert.deepEqual(
    parsed.entries.map((entry) => entry.url),
    ['https://x.test/', 'https://x.test/a?b=1&c=2'],
  );
  assert.equal(parsed.entries[0]?.values.priority, '1.0');
});

test('adding then removing an address returns the original bytes', () => {
  const added = addSitemapUrls(FILE, ['https://x.test/new?q=<&>"\'']);
  assert.ok(added.includes('<loc>https://x.test/new?q=&lt;&amp;&gt;&quot;&apos;</loc>'));
  assert.equal(removeSitemapUrls(added, new Set(['https://x.test/new?q=<&>"\''])), FILE);
});

test('removing an entry takes its lines and nothing else', () => {
  const next = removeSitemapUrls(FILE, new Set(['https://x.test/']));
  assert.equal(next, FILE.replace('  <url>\n    <loc>https://x.test/</loc>\n    <priority>1.0</priority>\n  </url>\n', ''));
});

test('a field is set, replaced and removed in place', () => {
  const dated = setSitemapField(FILE, 'https://x.test/', 'lastmod', '2026-12-01');
  assert.ok(dated.includes('<loc>https://x.test/</loc>\n    <lastmod>2026-12-01</lastmod>\n'));
  assert.equal(setSitemapField(dated, 'https://x.test/', 'lastmod', undefined), FILE);
  assert.ok(setSitemapField(FILE, 'https://x.test/', 'priority', '0.4').includes('<priority>0.4</priority>'));
});

test('compact, CRLF, empty and index files stay in their own style', () => {
  const compact = '<urlset><url><loc>https://x.test/</loc></url></urlset>';
  assert.equal(parseSitemapFile(addSitemapUrls(compact, ['https://x.test/b'])).entries.length, 2);
  const windows = FILE.replaceAll('\n', '\r\n');
  assert.ok(!/[^\r]\n/.test(addSitemapUrls(windows, ['https://x.test/b'])));
  assert.equal(parseSitemapFile(addSitemapUrls('<urlset xmlns="x"/>', ['https://x.test/'])).entries.length, 1);
  const index = '<sitemapindex>\n  <sitemap>\n    <loc>https://x.test/one.xml</loc>\n  </sitemap>\n</sitemapindex>\n';
  assert.ok(addSitemapUrls(index, ['https://x.test/two.xml']).includes('<sitemap>\n    <loc>https://x.test/two.xml</loc>'));
  assert.equal(parseSitemapFile(starterSitemap(['https://x.test/'])).entries.length, 1);
});

test('documents that cannot be edited safely are refused', () => {
  const hostile = [
    '<!DOCTYPE urlset [<!ENTITY a "aaaa">]><urlset/>',
    '<rss><channel/></rss>',
    '<urlset><url><loc>https://x.test</url></loc></urlset>',
    '<urlset>',
    '<urlset/><url/>',
    '<!-- never closed',
    '',
  ];
  for (const source of hostile) {
    assert.throws(() => parseSitemapFile(source), Error, source);
  }
});

test('rules name a page or a folder', () => {
  assert.ok(isLeftOut(['/thanks'], '/thanks/'));
  assert.ok(isLeftOut(['/blog/*'], '/blog/'));
  assert.ok(isLeftOut(['/blog/*'], '/blog/a/b'));
  assert.ok(!isLeftOut(['/blog/*'], '/blogger/'));
  assert.ok(!isLeftOut(['/thanks'], '/thanks/more/'));
  assert.ok(isLeftOut(['/café'], '/caf%C3%A9/'));
  assert.ok(isLeftOut(['/'], '/'));
  for (const rule of ['thanks', '/a b', '/a*b', '/a\n', '/a?x', '']) {
    assert.throws(() => leaveOutRule(rule), Error, rule);
  }
});

test('the settings file keeps keys it does not know and refuses bad entries', () => {
  const source = '{\n    "note": "mine",\n    "exclude": ["/a"],\n    "extraUrls": []\n}\n';
  const next = printSitemapSettings(source, { exclude: ['/a', '/b'], extraUrls: [] });
  assert.ok(next.includes('\n    "note": "mine"'));
  assert.deepEqual(parseSitemapSettings(next).exclude, ['/a', '/b']);
  for (const bad of ['[]', '{"exclude":"x"}', '{"exclude":[1]}', '{"extraUrls":["ftp://x"]}', '{', 'null']) {
    assert.throws(() => parseSitemapSettings(bad), Error, bad);
  }
});

test('sitemap changes and requests are parsed with bounds', () => {
  assert.throws(() => parseSitemapEdit({ op: 'addresses', add: ['https://x.test/<script>'], remove: [] }));
  assert.throws(() => parseSitemapEdit({ op: 'entry', url: 'a', field: 'lastmod', value: 'yesterday' }));
  assert.throws(() => parseSitemapEdit({ op: 'entry', url: 'a', field: 'loc', value: 'x' }));
  assert.throws(() => parseSitemapEdit({ op: 'option', name: 'priority', value: 2 }));
  assert.throws(() => parseSitemapEdit({ op: 'option', name: 'filter', value: '() => true' }));
  const rules = Array.from({ length: 6_000 }, (_, index) => `/a${index}`);
  assert.deepEqual(parseSitemapEdit({ op: 'rules', add: rules, remove: [] }), { op: 'rules', add: rules, remove: [] });
  const revision = 'a'.repeat(64);
  for (const file of ['../x', '/etc/passwd', 'a\\b', 'a//b', '']) {
    assert.throws(() => parseSeoSaveRequest({ target: 'robots', file, revision, text: '' }), Error, file);
  }
  const large = 'x'.repeat(3_000_000);
  assert.equal(parseSeoSaveRequest({ target: 'robots', file: 'public/robots.txt', revision, text: large }).text.length, large.length);
  assert.throws(() => parseSeoChangeRequest({ target: 'other', revision, edit: {} }));
  assert.throws(() => parseSeoSetupRequest({ target: 'robots', setup: 'sitemap-install', revision }));
  assert.throws(() => parseSeoSetupRequest({ target: 'sitemap', setup: 'sitemap-file', revision, site: 'x.test' }));
});

// Goal: every feed source shape that crosses IPC is parsed with its bounds, known-good passes and each known-bad
// shape fails; the feed descriptor a loader carries parses with its defaults and refuses bad fields.
// Method: tables of requests, answers and descriptors through the shipped parsers from dist.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FEED_SOURCE_LIMITS,
  parseFeedEditRequest,
  parseFeedLink,
  parseFeedPreview,
  parseFeedReadRequest,
  parseFeedRefreshAnswer,
  parseFeedSourceSpec,
} from '#dist/shared/properties/cmsSources/feedSourceContract.js';
import { parseSourcePlanRequest } from '#dist/shared/properties/cmsSources/csvSourceContract.js';
import { isSnapshotPath, parseSourceConfig, SOURCE_CONFIG_LIMITS } from '#dist/shared/properties/cmsSources/sourceConfig.js';

const SPEC = { collection: 'news', url: 'https://news.example/feed.xml', itemsMax: 50, idFrom: 'link', snapshot: 'committed' };

test('a spec: known-good passes; each bad field fails', () => {
  assert.deepEqual(parseFeedSourceSpec(SPEC), SPEC);
  for (const bad of [
    { ...SPEC, collection: '1news' },
    { ...SPEC, url: 'http://news.example/feed.xml' },
    { ...SPEC, url: 'https://user:pw@news.example/feed.xml' },
    { ...SPEC, url: 'javascript:alert(1)' },
    { ...SPEC, itemsMax: 0 },
    { ...SPEC, itemsMax: FEED_SOURCE_LIMITS.itemsMax + 1 },
    { ...SPEC, itemsMax: 2.5 },
    { ...SPEC, idFrom: 'slug' },
    { ...SPEC, snapshot: true },
  ]) {
    assert.throws(() => parseFeedSourceSpec(bad), JSON.stringify(bad));
  }
});

test('a typed link: trimmed, https added when no scheme is typed, bounded', () => {
  assert.equal(parseFeedLink('  news.example/feed  '), 'https://news.example/feed');
  assert.equal(parseFeedLink('http://news.example/'), 'http://news.example/', 'safeFetch refuses http in words, not the parser');
  assert.throws(() => parseFeedLink(''));
  assert.throws(() => parseFeedLink('x'.repeat(FEED_SOURCE_LIMITS.urlCharsMax + 1)));
  assert.throws(() => parseFeedLink(42));
});

test('requests: reads, edits and plans', () => {
  assert.deepEqual(parseFeedReadRequest({ kind: 'preview', preview: { url: 'news.example' } }), {
    kind: 'preview',
    preview: { url: 'https://news.example', idFrom: undefined },
  });
  assert.throws(() => parseFeedReadRequest({ kind: 'fetch', preview: { url: 'x' } }));
  const revision = 'a'.repeat(64);
  assert.deepEqual(parseFeedEditRequest({ kind: 'refresh', collection: 'news' }), { kind: 'refresh', collection: 'news' });
  assert.equal(parseFeedEditRequest({ kind: 'add', spec: SPEC, revision }).kind, 'add');
  assert.throws(() => parseFeedEditRequest({ kind: 'add', spec: SPEC, revision: 'nope' }));
  assert.throws(() => parseFeedEditRequest({ kind: 'replace', collection: 'news', url: 'http://x.example', revision }));
  assert.deepEqual(parseSourcePlanRequest({ kind: 'replace-feed', collection: 'news', url: 'https://a.example/f' }), {
    kind: 'replace-feed',
    collection: 'news',
    url: 'https://a.example/f',
  });
  assert.equal(parseSourcePlanRequest({ kind: 'add-feed', spec: SPEC }).kind, 'add-feed');
});

test('answers: previews, choices and refreshes are bounded and their links checked', () => {
  const item = { id: 'one', title: 'One', published: '2026-12-01T00:00:00.000Z', summary: 'About', image: 'https://i.example/a.png' };
  const preview = { kind: 'feed', url: 'https://n.example/f', title: 'News', format: 'rss', itemCount: 3, idSuggestion: 'link', idFrom: 'guid', items: [item] };
  assert.equal(parseFeedPreview(preview).kind, 'feed');
  for (const bad of [
    { ...preview, items: Array.from({ length: FEED_SOURCE_LIMITS.previewItemsMax + 1 }, () => item) },
    { ...preview, itemCount: 0 },
    { ...preview, format: 'json' },
    { ...preview, items: [{ ...item, id: '../x' }] },
    { ...preview, items: [{ ...item, image: 'javascript:alert(1)' }] },
    { ...preview, items: [{ ...item, summary: 'x'.repeat(FEED_SOURCE_LIMITS.previewTextCharsMax + 1) }] },
  ]) {
    assert.throws(() => parseFeedPreview(bad));
  }
  assert.deepEqual(parseFeedPreview({ kind: 'choices', feeds: [{ url: 'https://n.example/f', format: 'atom' }] }), {
    kind: 'choices',
    feeds: [{ url: 'https://n.example/f', title: undefined, format: 'atom' }],
  });
  assert.throws(() => parseFeedPreview({ kind: 'choices', feeds: [] }));
  assert.throws(() => parseFeedPreview({ kind: 'choices', feeds: [{ url: 'http://n.example/f', format: 'rss' }] }));
  assert.deepEqual(parseFeedRefreshAnswer({ fetchedAtMs: 1, itemCount: 0 }), { fetchedAtMs: 1, itemCount: 0 });
  assert.throws(() => parseFeedRefreshAnswer({ fetchedAtMs: -1, itemCount: 0 }));
  assert.throws(() => parseFeedRefreshAnswer({ fetchedAtMs: 1, itemCount: FEED_SOURCE_LIMITS.itemsMax + 1 }));
});

test('the loader descriptor: defaults for older loaders, bounds and snapshot paths checked', () => {
  assert.deepEqual(parseSourceConfig({ stacki: 1, kind: 'rss-feed', url: 'https://n.example/f' }), {
    ok: true,
    value: { kind: 'rss-feed', url: 'https://n.example/f', itemsMax: 50, idFrom: 'link', snapshot: undefined },
  });
  for (const bad of [
    { stacki: 1, kind: 'rss-feed', url: 'https://n.example/f', itemsMax: SOURCE_CONFIG_LIMITS.feedItemsMax + 1 },
    { stacki: 1, kind: 'rss-feed', url: 'https://n.example/f', idFrom: 'x' },
    { stacki: 1, kind: 'rss-feed', url: 'https://n.example/f', snapshot: '../escape.json' },
    { stacki: 1, kind: 'rss-feed', url: 'https://n.example/f', snapshot: '/etc/passwd' },
    { stacki: 1, kind: 'rss-feed', url: 'http://n.example/f' },
  ]) {
    assert.deepEqual(parseSourceConfig(bad), { ok: false, error: 'bad-field' }, JSON.stringify(bad));
  }
  assert.equal(isSnapshotPath('src/data/news.snapshot.json'), true);
  for (const bad of ['src/../x.json', 'data/news.json', 'src/data/news.snapshot.js', 'src/./x.json', 7]) {
    assert.equal(isSnapshotPath(bad), false, String(bad));
  }
});

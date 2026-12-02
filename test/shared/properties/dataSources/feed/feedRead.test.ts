// Goal: the feed reader turns every real-shaped feed in the corpus into the table it should, refuses every hostile or
// broken document with the problem (and place) it should, and stays total on random input: it never throws, never
// runs past its bounds, never keeps a link that is not http or https, and never keeps HTML.
// Method: the shared corpus (test/helpers/feedCorpus.ts) states each case's result; the reader from dist runs on each.
// Then focused tables pin the text rules (HTML to text, dates, links, page addresses), the bounds, and a seeded fuzz
// over random XML-ish text and random valid feeds checks the invariants every result must keep.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FEED_LIMITS, feedProblemMessage, FEED_PROBLEM_CODES, FEED_PROBLEM_MESSAGES } from '#dist/shared/properties/dataSources/feed/feedLimits.js';
import { readFeed, suggestedIdSource, withIdSource, feedItemData, type FeedItem } from '#dist/shared/properties/dataSources/feed/feedRead.js';
import { feedDate, htmlToText, linkSlugOf, safeLink, slugOf } from '#dist/shared/properties/dataSources/feed/feedText.js';
import { decodeEntities, parseXml } from '#dist/shared/properties/dataSources/feed/feedXml.js';
import { FEED_CORPUS, randomFeedText, randomValidFeed, seededRandom } from '../../../../helpers/feedCorpus.ts';
import { timeGrowth } from '../../../../helpers/scaleFixtures.ts';

const encoder = new TextEncoder();
const read = (text: string, idFrom: 'link' | 'guid' | 'title' = 'link') => readFeed(encoder.encode(text), { base: undefined, idFrom });

for (const each of FEED_CORPUS) {
  test(`corpus: ${each.name}`, () => {
    const result = readFeed(each.bytes, { base: 'https://feed.example.com/feed.xml', idFrom: 'link' });
    const expect = each.expect;
    if (expect.kind === 'problem') {
      assert.equal(result.ok, false, `${each.name} is refused`);
      if (!result.ok) {
        assert.equal(result.error.code, expect.code);
        if (expect.line !== undefined) {
          assert.equal(result.error.at?.line, expect.line);
        }
      }
      return;
    }
    assert.equal(result.ok, true, result.ok ? '' : feedProblemMessage(result.error));
    if (!result.ok) {
      return;
    }
    assert.equal(result.value.format, expect.format);
    assert.equal(result.value.title, expect.title);
    assert.equal(result.value.items.length, expect.count);
    const first = result.value.items[0];
    assert.ok(first !== undefined);
    for (const [key, value] of Object.entries(expect.first)) {
      assert.deepEqual(Reflect.get(first, key), value, `${each.name}: first item's ${key}`);
    }
  });
}

test('every problem code has a sentence, and the sentence names the place when there is one', () => {
  for (const code of FEED_PROBLEM_CODES) {
    assert.ok(FEED_PROBLEM_MESSAGES[code].endsWith('.'), code);
  }
  assert.equal(feedProblemMessage({ code: 'malformed', at: { line: 3, column: 7 } }), 'This feed is not well-formed XML. (line 3, column 7)');
  assert.equal(feedProblemMessage({ code: 'too-large', at: undefined }), 'This feed is larger than 5 MB.');
});

test('bounds: a document past 5 MB is refused before it is decoded, one at the bound is read', () => {
  const over = new Uint8Array(FEED_LIMITS.bytesMax + 1);
  const refused = readFeed(over, { base: undefined, idFrom: 'link' });
  assert.equal(refused.ok ? 'read' : refused.error.code, 'too-large');
  const head = '<rss><channel><title>t</title><item><title>i</title><description>';
  const tail = '</description></item></channel></rss>';
  const fill = 'x'.repeat(FEED_LIMITS.textCharsMax - 10);
  const atBound = read(head + fill + tail);
  assert.equal(atBound.ok, true);
  if (atBound.ok) {
    assert.equal(atBound.value.items[0]?.summary?.length, FEED_LIMITS.fieldCharsMax, 'an output field is clipped to its bound');
  }
  const tooMuch = read(head + 'y'.repeat(FEED_LIMITS.textCharsMax + 1) + tail);
  assert.equal(tooMuch.ok ? 'read' : tooMuch.error.code, 'text-too-long');
});

test('bounds: nodes past 200,000 are refused', () => {
  const comments = '<!---->'.repeat(FEED_LIMITS.nodesMax + 1);
  const result = read(`<rss><channel>${comments}</channel></rss>`);
  assert.equal(result.ok ? 'read' : result.error.code, 'too-many-nodes');
});

test('bounds: depth 32 is read, 33 is refused', () => {
  const nested = (depth: number) => '<rss>' + '<a>'.repeat(depth - 1) + '</a>'.repeat(depth - 1) + '</rss>';
  assert.equal(parseXml(nested(FEED_LIMITS.depthMax)).ok, true);
  const deeper = parseXml(nested(FEED_LIMITS.depthMax + 1));
  assert.equal(deeper.ok ? 'read' : deeper.error.code, 'too-deep');
});

test('entities: a fixed table, numeric references checked, unknown names kept as written, never expanded twice', () => {
  assert.equal(decodeEntities('a &amp;amp; b'), 'a &amp; b');
  assert.equal(decodeEntities('&#233;&#xE9;&eacute;&hellip;'), 'ééé…');
  assert.equal(decodeEntities('&lol3; & &; &#; &#xZZ;'), '&lol3; & &; &#; &#xZZ;');
  assert.equal(decodeEntities('&#0;'), undefined);
  assert.equal(decodeEntities('&#x110000;'), undefined);
  assert.equal(decodeEntities('&#xDFFF;'), undefined);
  assert.equal(decodeEntities('&#x1F600;'), '😀');
  assert.equal(decodeEntities('&constructor; &__proto__; &toString;'), '&constructor; &__proto__; &toString;');
});

test('HTML becomes plain text: tags gone, hidden elements dropped, paragraphs kept, linear on hostile input', () => {
  assert.equal(htmlToText('<p>One</p><p>Two<br/>Three</p>'), 'One\n\nTwo\nThree');
  assert.equal(htmlToText('<ul><li>a</li><li>b</li></ul>'), 'a\nb');
  assert.equal(htmlToText('Hi<script>alert(1)</script> <style>p{}</style>there<!-- note -->!'), 'Hi there!');
  assert.equal(htmlToText('<SCRIPT>x</SCRIPT>ok'), 'ok');
  assert.equal(htmlToText('<script>never closed'), '');
  assert.equal(htmlToText('1 < 2 and 3 > 2'), '1 < 2 and 3 > 2');
  assert.equal(htmlToText('a &amp; b &lt;c&gt; &nbsp;d'), 'a & b <c> d');
  assert.equal(htmlToText('<a href="javascript:alert(1)" onclick="x()">link</a>'), 'link');
  assert.equal(htmlToText('<p>\n  spaced   out \n</p>\n\n\n\n<p>next</p>'), 'spaced out\n\nnext');
  // A run of stray `<` and an unclosed hidden element stay linear (a quadratic reader would take minutes here),
  // measured against itself: the same hostile HTML at an eighth of the size and at full size. Linear work grows
  // about 8x; quadratic, 64x.
  const hostile = (fraction: number) => [
    '<'.repeat(Math.floor(FEED_LIMITS.textCharsMax * fraction)),
    '<script>'.repeat(Math.floor(100_000 * fraction)),
    '<p'.repeat(Math.floor(300_000 * fraction)),
  ];
  const [smallHtml, largeHtml] = [hostile(1 / 8), hostile(1)];
  const read = (texts: readonly string[]) => () => {
    for (const text of texts) {
      htmlToText(text);
    }
  };
  const growth = timeGrowth({ small: read(smallHtml), large: read(largeHtml) });
  assert.ok(growth < 24, `hostile HTML is read in linear time (8x the text took ${growth.toFixed(1)}x as long)`);
});

test('links: http and https only, resolved against the feed, no credentials, bounded', () => {
  assert.equal(safeLink('https://a.example/x', undefined), 'https://a.example/x');
  assert.equal(safeLink('http://a.example/x', undefined), 'http://a.example/x');
  assert.equal(safeLink('/post', 'https://a.example/feed.xml'), 'https://a.example/post');
  for (const bad of [
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'data:text/html,x',
    'file:///etc/passwd',
    'ftp://a.example',
    'https://user:pw@a.example/',
    'vbscript:x',
    '//',
  ]) {
    assert.equal(safeLink(bad, undefined), undefined, bad);
  }
  assert.equal(safeLink(' java\nscript:alert(1)', 'https://a.example/'), undefined, 'whitespace inside a link is refused, not reinterpreted');
  assert.equal(safeLink('https://a.example/' + 'x'.repeat(FEED_LIMITS.urlCharsMax), undefined), undefined);
});

test('dates: RFC 822 and ISO 8601 become ISO in UTC; anything else stays as written', () => {
  const cases: readonly (readonly [string, string | undefined])[] = [
    ['Tue, 01 Dec 2026 09:30:00 GMT', '2026-12-01T09:30:00.000Z'],
    ['01 Dec 2026 09:30 +0100', '2026-12-01T08:30:00.000Z'],
    ['Mon, 30 Nov 26 18:04:11 EST', '2026-11-30T23:04:11.000Z'],
    ['Sunday, 29 November 2026 12:00:00 PDT', '2026-11-29T19:00:00.000Z'],
    ['2026-11-28', '2026-11-28T00:00:00.000Z'],
    ['2026-11-28T09:00:00-05:00', '2026-11-28T14:00:00.000Z'],
    ['2026-11-28T09:00:00.5Z', '2026-11-28T09:00:00.500Z'],
    ['2026-02-30', '2026-02-30'],
    ['Mon, 30 Feb 2026 10:00:00 GMT', 'Mon, 30 Feb 2026 10:00:00 GMT'],
    ['Mon, 30 Nov 2026 10:00:00 XYZ', 'Mon, 30 Nov 2026 10:00:00 XYZ'],
    ['yesterday', 'yesterday'],
    ['   ', undefined],
  ];
  for (const [raw, expected] of cases) {
    assert.equal(feedDate(raw), expected, raw);
  }
});

test('page addresses: slugs from links, guids or titles; unique; never empty', () => {
  assert.equal(slugOf('Café Opening — This Week!'), 'cafe-opening-this-week');
  assert.equal(linkSlugOf('https://a.example/2026/11/my-post.html'), 'my-post');
  assert.equal(linkSlugOf('https://a.example/?p=123'), 'p-123');
  assert.equal(linkSlugOf('https://a.example/'), 'a-example');
  const feed = read(
    '<rss><channel><title>t</title>' +
      '<item><title>Same</title><guid>g-1</guid><link>https://a.example/same</link></item>' +
      '<item><title>Same</title><guid>g-2</guid><link>https://a.example/same</link></item>' +
      '<item><title>!!!</title></item>' +
      '</channel></rss>',
  );
  assert.ok(feed.ok);
  if (!feed.ok) {
    return;
  }
  assert.deepEqual(
    feed.value.items.map((item: FeedItem) => item.id),
    ['same', 'same-2', 'item-3'],
  );
  assert.equal(suggestedIdSource(feed.value), 'title', 'links repeat and one item has no guid, so no source is clean');
  assert.deepEqual(
    withIdSource(feed.value.items, 'guid').map((item: FeedItem) => item.id),
    ['g-1', 'g-2', 'item-3'],
  );
  const clean = read(
    '<rss><channel><title>t</title><item><title>A</title><link>https://a.example/a</link></item><item><title>B</title><link>https://a.example/b</link></item></channel></rss>',
  );
  assert.ok(clean.ok);
  if (clean.ok) {
    assert.equal(suggestedIdSource(clean.value), 'link');
  }
});

test('stored data leaves out absent values and the address', () => {
  const feed = read('<rss><channel><title>t</title><item><title>A</title></item></channel></rss>');
  assert.ok(feed.ok);
  if (feed.ok) {
    const item = feed.value.items[0];
    assert.ok(item !== undefined);
    assert.deepEqual(feedItemData(item), { title: 'A', categories: [] });
  }
});

test('namespaces: prefixes are resolved by URI, not by spelling; undeclared common prefixes still read', () => {
  const renamed = read(
    '<rss xmlns:x="http://purl.org/dc/elements/1.1/" xmlns:c="http://purl.org/rss/1.0/modules/content/"><channel><title>t</title>' +
      '<item><title>A</title><x:creator>Renamed</x:creator><c:encoded>&lt;p&gt;Body&lt;/p&gt;</c:encoded></item></channel></rss>',
  );
  assert.ok(renamed.ok);
  if (renamed.ok) {
    assert.equal(renamed.value.items[0]?.author, 'Renamed');
    assert.equal(renamed.value.items[0]?.content, 'Body');
  }
  const undeclared = read('<rss><channel><title>t</title><item><title>A</title><dc:creator>Loose</dc:creator></item></channel></rss>');
  assert.ok(undeclared.ok);
  if (undeclared.ok) {
    assert.equal(undeclared.value.items[0]?.author, 'Loose');
  }
  const wrongNamespace = read('<rss xmlns:dc="urn:other"><channel><title>t</title><item><title>A</title><dc:creator>Other</dc:creator></item></channel></rss>');
  assert.ok(wrongNamespace.ok);
  if (wrongNamespace.ok) {
    assert.equal(wrongNamespace.value.items[0]?.author, undefined, 'a prefix bound to another namespace is not Dublin Core');
  }
});

test('fuzz: random XML-ish text never throws, and every result keeps the invariants', () => {
  const random = seededRandom(20261201);
  for (let run = 0; run < 3000; run += 1) {
    const text = run % 5 === 0 ? randomValidFeed(random) : randomFeedText(60, random);
    const result = read(text);
    if (!result.ok) {
      assert.ok(FEED_PROBLEM_CODES.includes(result.error.code), text);
      continue;
    }
    const ids = new Set<string>();
    for (const item of result.value.items) {
      assert.match(item.id, /^[a-z0-9][a-z0-9-]{0,127}$/, text);
      assert.ok(!ids.has(item.id), 'addresses are unique');
      ids.add(item.id);
      for (const link of [item.link, item.image, item.enclosure]) {
        assert.ok(link === undefined || /^https?:\/\//.test(link), `${String(link)} is http(s)`);
      }
      // Summaries and contents went through the HTML reader; a title is text as written (the site escapes it).
      for (const words of [item.summary ?? '', item.content ?? '']) {
        assert.ok(!/<(p|b|script|img)\b/i.test(words), `no HTML tag survives in ${JSON.stringify(words)}`);
      }
    }
    if (run % 5 === 0) {
      assert.ok(result.value.items.length <= 8);
    }
  }
});

// Goal: a CMS field holding a video link gets a card (title, description, author, host,
// thumbnail), only links to known video hosts are ever fetched, and every fetched value
// stays inside its bound — while a private video, a broken page or a bad thumbnail costs
// the card only what it could not get.
// Method: links are classified directly; the fetch runs through safeFetch with test seams
// (test/helpers/safeFetchServer.ts): video hosts' names resolve to a public address that is
// dialled onto a local HTTPS server answering like YouTube and Vimeo do, so no network is
// used; the parser is fed known-good and known-bad previews.
const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchLinkPreview, metaDescription } = require('#dist/electron/content/linkPreview.js');
const { LINK_PREVIEW_LIMITS, parseLinkPreview, parseVideoLinkURL, videoLinkOf } = require('#dist/shared/properties/linkPreview.js');

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

const VIDEO_NAMES = ['www.youtube.com', 'youtu.be', 'i.ytimg.com', 'vimeo.com', 'example.com'];

// A local HTTPS "internet" for these hosts. Each route is [host, path prefix, status, headers, body].
async function fakeHosts(context, routes) {
  const { startTestServer, testFetch, PUBLIC_IPV4 } = await import('../../helpers/safeFetchServer.ts');
  const server = await startTestServer(context, (request, response) => {
    const host = request.headers.host;
    const route = routes.find(([name, prefix]) => name === host && request.url.startsWith(prefix));
    if (!route) {
      response.writeHead(404);
      response.end('missing');
      return;
    }
    const [, , status, headers, body] = route;
    response.writeHead(status, headers);
    response.end(body);
  });
  const names = Object.fromEntries(VIDEO_NAMES.map((name) => [name, [PUBLIC_IPV4]]));
  const { fetcher } = testFetch(server.port, { names });
  return { fetcher, requests: server.requests };
}

const JSON_TYPE = { 'content-type': 'application/json' };

test('only links to known video hosts are previewed', () => {
  for (const link of [
    'https://youtu.be/gQIJRzTjvCA',
    'https://www.youtube.com/watch?v=gQIJRzTjvCA',
    'https://m.youtube.com/watch?v=x',
    'https://vimeo.com/76979871',
    'https://player.vimeo.com/video/76979871',
    'https://www.loom.com/share/abc',
    'https://home.wistia.com/medias/abc',
    '  https://dai.ly/x8abc  ',
  ]) {
    assert.ok(videoLinkOf(link), link);
  }
  for (const text of [
    '',
    'Pastor Mark',
    'https://example.com/watch?v=1',
    'https://notyoutube.com/x',
    'https://youtube.com.evil.example/x',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'http://localhost:4321/',
    'https://youtu.be/' + 'a'.repeat(LINK_PREVIEW_LIMITS.urlCharsMax),
  ]) {
    assert.equal(videoLinkOf(text), undefined, text);
  }
  assert.equal(videoLinkOf('https://youtu.be/x').host.name, 'YouTube');
  assert.throws(() => parseVideoLinkURL('https://example.com'), /not a link to a known video/);
  assert.throws(() => parseVideoLinkURL(7), /expected text/);
});

test('a YouTube card takes oEmbed details and the page description', async (context) => {
  const { fetcher, requests } = await fakeHosts(context, [
    [
      'www.youtube.com',
      '/oembed',
      200,
      JSON_TYPE,
      JSON.stringify({
        title: 'On The Move Part 2',
        author_name: 'The Church International',
        thumbnail_url: 'https://i.ytimg.com/vi/gQIJRzTjvCA/hqdefault.jpg',
      }),
    ],
    // The short link redirects to the watch page, as youtu.be does; the redirect hop is checked like the first.
    ['youtu.be', '/gQIJRzTjvCA', 301, { location: 'https://www.youtube.com/watch?v=gQIJRzTjvCA' }, ''],
    ['www.youtube.com', '/watch', 200, { 'content-type': 'text/html' }, '<meta property="og:description" content="It&#39;s time to take ground! &amp; more">'],
    ['i.ytimg.com', '/', 200, { 'content-type': 'image/png' }, PNG],
  ]);
  const preview = await fetchLinkPreview('https://youtu.be/gQIJRzTjvCA', fetcher);
  assert.deepEqual(preview, {
    url: 'https://youtu.be/gQIJRzTjvCA',
    title: 'On The Move Part 2',
    source: 'YouTube',
    description: "It's time to take ground! & more",
    author: 'The Church International',
    thumbnail: `data:image/png;base64,${PNG.toString('base64')}`,
  });
  assert.match(requests[0].url, /^\/oembed\?format=json&url=https%3A/);
  assert.equal(requests[0].headers.host, 'www.youtube.com');
  assert.deepEqual(parseLinkPreview(preview), preview, 'the fetched card passes its own parser');
});

test('a Vimeo description comes from oEmbed, so the page is never fetched', async (context) => {
  const { fetcher, requests } = await fakeHosts(context, [
    ['vimeo.com', '/api/oembed.json', 200, JSON_TYPE, JSON.stringify({ title: 'Sermon', description: 'From oEmbed', author_name: 'TCI' })],
  ]);
  const preview = await fetchLinkPreview('https://vimeo.com/76979871', fetcher);
  assert.equal(preview.description, 'From oEmbed');
  assert.equal(preview.thumbnail, undefined);
  assert.equal(requests.length, 1);
});

test('a private video has no card, and what is optional fails quietly', async (context) => {
  const gone = await fakeHosts(context, [['www.youtube.com', '/oembed', 401, JSON_TYPE, '{}']]);
  assert.equal(await fetchLinkPreview('https://youtu.be/private', gone.fetcher), undefined);
  const down = await fakeHosts(context, [['www.youtube.com', '/oembed', 503, JSON_TYPE, '{}']]);
  await assert.rejects(fetchLinkPreview('https://youtu.be/x', down.fetcher), /YouTube returned 503/);
  const partial = await fakeHosts(context, [
    ['www.youtube.com', '/oembed', 200, JSON_TYPE, JSON.stringify({ title: 'T', thumbnail_url: 'http://insecure.example/x.png' })],
    // The page wandered off the video host: its description is not read.
    ['youtu.be', '/x', 302, { location: 'https://example.com/' }, ''],
    ['example.com', '/', 200, { 'content-type': 'text/html' }, '<meta name="description" content="elsewhere">'],
  ]);
  const preview = await fetchLinkPreview('https://youtu.be/x', partial.fetcher);
  assert.deepEqual(preview, { url: 'https://youtu.be/x', title: 'T', source: 'YouTube' });
  assert.ok(!partial.requests.some((seen) => seen.headers.host === 'insecure.example'), 'no HTTP thumbnail');
  // A thumbnail address on a private network, or a thumbnail that is not the image it claims, is left out.
  const hostile = await fakeHosts(context, [
    ['www.youtube.com', '/oembed', 200, JSON_TYPE, JSON.stringify({ title: 'T', description: 'd', thumbnail_url: 'https://169.254.169.254/latest/x.png' })],
  ]);
  assert.deepEqual(await fetchLinkPreview('https://youtu.be/x', hostile.fetcher), {
    url: 'https://youtu.be/x',
    title: 'T',
    source: 'YouTube',
    description: 'd',
  });
  assert.equal(hostile.requests.length, 1, 'only oEmbed was asked');
  const fake = await fakeHosts(context, [
    ['www.youtube.com', '/oembed', 200, JSON_TYPE, JSON.stringify({ title: 'T', description: 'd', thumbnail_url: 'https://i.ytimg.com/x.png' })],
    ['i.ytimg.com', '/', 200, { 'content-type': 'image/png' }, '<svg onload="x">'],
  ]);
  assert.equal((await fetchLinkPreview('https://youtu.be/x', fake.fetcher)).thumbnail, undefined);
  const huge = await fakeHosts(context, [['www.youtube.com', '/oembed', 200, JSON_TYPE, JSON.stringify({ title: 'T', description: 'd'.repeat(9000) })]]);
  const clipped = await fetchLinkPreview('https://youtu.be/x', huge.fetcher);
  assert.equal(clipped.description.length, LINK_PREVIEW_LIMITS.descriptionCharsMax);
  await assert.rejects(fetchLinkPreview('https://example.com/x'), /video host link/);
});

test('page descriptions are read from Open Graph, then standard tags', () => {
  assert.equal(metaDescription('<meta content="A" property="og:description">'), 'A');
  assert.equal(metaDescription('<meta name="description" content=" Plain &quot;x&quot; ">'), 'Plain "x"');
  assert.equal(metaDescription('<meta name="description" content="B"><meta property="og:description" content="A">'), 'A');
  assert.equal(metaDescription('<title>None</title>'), undefined);
});

test('the card parser rejects every shape it was not built for', () => {
  const good = { url: 'https://youtu.be/x', title: 'T', source: 'YouTube' };
  assert.deepEqual(parseLinkPreview(good), good);
  for (const [bad, message] of [
    [undefined, /expected object/],
    [[], /expected object/],
    [{ ...good, url: 'https://example.com' }, /known video host/],
    [{ ...good, title: undefined }, /title: expected text/],
    [{ ...good, source: 3 }, /source: expected text/],
    [{ ...good, title: 't'.repeat(LINK_PREVIEW_LIMITS.titleCharsMax + 1) }, /title: exceeds/],
    [{ ...good, thumbnail: 'https://i.ytimg.com/x.jpg' }, /image data URL/],
    [{ ...good, thumbnail: 'data:image/svg+xml;base64,PHN2Zz4=' }, /image data URL/],
  ]) {
    assert.throws(() => parseLinkPreview(bad), message);
  }
});

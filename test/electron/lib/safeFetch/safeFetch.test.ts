// Goal: safeFetch reaches public https sites and nothing else, and every reply stays inside its bounds. Covered:
// public names and addresses pass; names that resolve to private ranges are refused; DNS rebinding cannot move a
// connection; redirects are re-checked per hop (private, http, loops, too many, credentials off-site); TLS is
// verified against the link's name; bodies are capped while streaming (oversize, gzip bomb, slow drip); content types
// are checked and sniffed; huge response headers fail; caller headers cannot inject; concurrency is capped; and the
// log never sees a path, a query or a header.
// Method: a local HTTPS server with a throwaway test CA (test/helpers/safeFetchServer.ts) stands in for the internet.
// The safeFetch under test is built with test seams: its resolver answers from a table, and its dialer sends every
// checked address to the local server, recording what was resolved and dialled. No suite touches the network.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import * as zlib from 'node:zlib';
import { SAFE_FETCH_LIMITS } from '#dist/electron/lib/safeFetch/safeFetchLimits.js';
import { createTestSafeFetch, TEST_SEAMS_VARIABLE } from '#dist/electron/lib/safeFetch/safeFetchTesting.js';
import type { SafeFetchRequestInput } from '#dist/electron/lib/safeFetch/safeFetcher.js';
import { PUBLIC_IPV4, PUBLIC_IPV6, startTestServer, testFetch } from '../../../helpers/safeFetchServer.ts';
import { measureSpeedFactor } from '../../../helpers/scaleFixtures.ts';
import { waitFor } from '../../../helpers/waitFor.js';

const json = (body: unknown) => JSON.stringify(body);

type RequestOverrides = { readonly [K in keyof SafeFetchRequestInput]?: SafeFetchRequestInput[K] };

function request(url: string, overrides: RequestOverrides = {}): SafeFetchRequestInput {
  return {
    url,
    expect: 'json',
    redirects: 'follow',
    statuses: 'success',
    body: { mode: 'whole', bytesMax: 1024 * 1024 },
    secretHeaders: [],
    reach: 'public',
    timeoutMs: SAFE_FETCH_LIMITS.totalTimeoutMs,
    ...overrides,
  };
}

const codeOf = (outcome: { readonly ok: boolean; readonly error?: { readonly code: string } }) => (outcome.ok ? 'ok' : outcome.error?.code);

test('a public name is resolved once, pinned, and fetched over verified TLS with fixed headers', async (context) => {
  const server = await startTestServer(context, (_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(json({ items: [1, 2] }));
  });
  const { fetcher, lookups, dialled } = testFetch(server.port);
  const outcome = await fetcher(
    request(`https://data.example.com:${server.port}/items?page=2`, { secretHeaders: [{ name: 'Authorization', value: 'Bearer t0ken' }] }),
  );
  assert.ok(outcome.ok, JSON.stringify(outcome));
  assert.equal(outcome.value.status, 200);
  assert.equal(outcome.value.mediaType, 'application/json');
  assert.deepEqual(JSON.parse(new TextDecoder().decode(outcome.value.body)), { items: [1, 2] });
  assert.deepEqual(lookups, ['data.example.com']);
  assert.deepEqual(dialled, [PUBLIC_IPV4]);
  const seen = server.requests[0];
  assert.ok(seen);
  assert.equal(seen.url, '/items?page=2');
  assert.equal(seen.headers.host, `data.example.com:${server.port}`);
  assert.equal(seen.headers['user-agent'], 'Stacki (+https://stacki.build)');
  assert.equal(seen.headers.authorization, 'Bearer t0ken');
  assert.equal(seen.headers.accept, 'application/json');
  assert.equal(seen.headers.cookie, undefined);
  assert.equal(seen.headers['accept-encoding'], 'gzip, deflate, br');
});

test('an IPv6-only name and a public literal are fetched', async (context) => {
  const server = await startTestServer(context, (_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end('[]');
  });
  const { fetcher, dialled } = testFetch(server.port, { names: { 'v6.example.com': [PUBLIC_IPV6] } });
  assert.equal(codeOf(await fetcher(request(`https://v6.example.com:${server.port}/`))), 'ok');
  assert.deepEqual(dialled, [PUBLIC_IPV6]);
});

test('a name that resolves to any private, loopback, link-local, metadata or mapped address is refused before connecting', async (context) => {
  const server = await startTestServer(context, (_request, response) => response.end('{}'));
  for (const addresses of [
    ['127.0.0.1'],
    ['10.0.0.5'],
    ['169.254.169.254'],
    ['100.64.1.1'],
    ['0.0.0.0'],
    ['::1'],
    ['fd00::1'],
    ['fe80::1'],
    ['::ffff:127.0.0.1'],
    ['64:ff9b::a9fe:a9fe'],
    [PUBLIC_IPV4, '192.168.1.10'], // One bad answer among good ones is enough to refuse.
  ]) {
    const { fetcher, dialled } = testFetch(server.port, { names: { 'data.example.com': addresses } });
    assert.equal(codeOf(await fetcher(request(`https://data.example.com:${server.port}/`))), 'blocked-address', addresses.join(','));
    assert.deepEqual(dialled, [], 'nothing was dialled');
  }
  assert.equal(server.requests.length, 0);
  const missing = testFetch(server.port, { names: {} });
  assert.equal(codeOf(await missing.fetcher(request(`https://nowhere.example.com:${server.port}/`))), 'dns-failure');
});

test('blocked links never reach the resolver: schemes, credentials, literals and local names', async (context) => {
  const server = await startTestServer(context, (_request, response) => response.end('{}'));
  const { fetcher, lookups, dialled } = testFetch(server.port);
  const cases: readonly (readonly [string, string])[] = [
    ['http://data.example.com/', 'blocked-scheme'],
    ['http://2130706433/', 'blocked-address'],
    ['https://0x7f.1/', 'blocked-address'],
    ['https://[::1]/', 'blocked-address'],
    ['https://localhost/', 'blocked-address'],
    ['https://localhost./', 'blocked-address'],
    ['https://foo.localhost/', 'blocked-address'],
    ['https://169.254.169.254/latest/meta-data/', 'blocked-address'],
    ['https://data.example.com@evil.example.net/', 'credentials-in-address'],
    ['https://data.example.com:25/', 'blocked-port'],
    ['https://[fe80::1%25en0]/', 'bad-address'],
  ];
  for (const [url, code] of cases) {
    assert.equal(codeOf(await fetcher(request(url))), code, url);
  }
  assert.deepEqual(lookups, []);
  assert.deepEqual(dialled, []);
});

test('DNS rebinding: the hop connects to the address it checked, even when the next lookup would answer private', async (context) => {
  const server = await startTestServer(context, (request, response) => {
    if (request.url === '/again') {
      response.writeHead(302, { location: '/landed' });
      response.end();
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end('{}');
  });
  const rebinding = (_name: string, lookup: number) => (lookup === 0 ? [PUBLIC_IPV4] : ['127.0.0.1']);
  const first = testFetch(server.port, { names: rebinding });
  assert.equal(codeOf(await first.fetcher(request(`https://data.example.com:${server.port}/`))), 'ok');
  assert.deepEqual(first.lookups, ['data.example.com'], 'one lookup per hop: nothing resolves the name behind the check');
  assert.deepEqual(first.dialled, [PUBLIC_IPV4]);
  // A redirect is a new hop: it resolves again, and this time the answer is private.
  const second = testFetch(server.port, { names: rebinding });
  assert.equal(codeOf(await second.fetcher(request(`https://data.example.com:${server.port}/again`))), 'blocked-address');
  assert.deepEqual(second.dialled, [PUBLIC_IPV4]);
});

test('redirects: followed and re-checked per hop; private, http, loops and too many are refused', async (context) => {
  const server = await startTestServer(context, (request, response) => {
    const url = request.url ?? '';
    const redirect = (location: string) => {
      response.writeHead(302, { location });
      response.end();
    };
    if (url === '/ok') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{"landed":true}');
    } else if (url.startsWith('/chain/')) {
      const left = Number(url.slice('/chain/'.length));
      redirect(left === 0 ? '/ok' : `/chain/${left - 1}`);
    } else if (url === '/loop') {
      redirect('/loop');
    } else if (url === '/to-private') {
      redirect('https://127.0.0.1/');
    } else if (url === '/to-metadata') {
      redirect('https://169.254.169.254/latest/meta-data/');
    } else if (url === '/to-http') {
      redirect(`http://data.example.com:${server.port}/ok`);
    } else if (url === '/to-localhost') {
      redirect('https://localhost/');
    } else if (url === '/no-location') {
      response.writeHead(302);
      response.end();
    } else if (url === '/garbled') {
      redirect('https://exa mple.com/');
    } else {
      response.writeHead(404);
      response.end();
    }
  });
  const { fetcher } = testFetch(server.port);
  const base = `https://data.example.com:${server.port}`;
  const followed = await fetcher(request(`${base}/chain/${SAFE_FETCH_LIMITS.redirectsMax - 1}`));
  assert.ok(followed.ok);
  assert.equal(followed.value.redirectCount, SAFE_FETCH_LIMITS.redirectsMax);
  assert.equal(followed.value.url, `${base}/ok`);
  assert.equal(codeOf(await fetcher(request(`${base}/chain/${SAFE_FETCH_LIMITS.redirectsMax}`))), 'too-many-redirects');
  assert.equal(codeOf(await fetcher(request(`${base}/loop`))), 'too-many-redirects');
  assert.equal(codeOf(await fetcher(request(`${base}/to-private`))), 'blocked-address');
  assert.equal(codeOf(await fetcher(request(`${base}/to-metadata`))), 'blocked-address');
  assert.equal(codeOf(await fetcher(request(`${base}/to-http`))), 'blocked-scheme');
  assert.equal(codeOf(await fetcher(request(`${base}/to-localhost`))), 'blocked-address');
  assert.equal(codeOf(await fetcher(request(`${base}/no-location`))), 'bad-redirect');
  assert.equal(codeOf(await fetcher(request(`${base}/garbled`))), 'bad-redirect');
  const reported = await fetcher(request(`${base}/loop`, { redirects: 'report', statuses: 'any' }));
  assert.ok(reported.ok);
  assert.equal(reported.value.status, 302);
  assert.equal(reported.value.location, '/loop');
});

test('credentials stay on their own site: a cross-origin redirect is refused, the same origin is followed', async (context) => {
  const server = await startTestServer(context, (request, response) => {
    if (request.url === '/elsewhere') {
      response.writeHead(302, { location: `https://other.example.net:${server.port}/ok` });
      response.end();
    } else if (request.url === '/same') {
      response.writeHead(302, { location: '/ok' });
      response.end();
    } else {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{}');
    }
  });
  const { fetcher } = testFetch(server.port, { names: { 'data.example.com': [PUBLIC_IPV4], 'other.example.net': [PUBLIC_IPV4] } });
  const base = `https://data.example.com:${server.port}`;
  const secretHeaders = [{ name: 'X-Api-Key', value: 'sekrit' }];
  assert.equal(codeOf(await fetcher(request(`${base}/elsewhere`, { secretHeaders }))), 'bad-redirect');
  assert.ok(!server.requests.some((seen) => seen.url === '/ok' && seen.headers['x-api-key'] !== undefined && seen.headers.host?.startsWith('other')));
  assert.equal(codeOf(await fetcher(request(`${base}/same`, { secretHeaders }))), 'ok');
  assert.equal(server.requests.at(-1)?.headers['x-api-key'], 'sekrit', 'the same site gets the key on the next hop');
  // Without credentials, crossing sites is an ordinary redirect (a Google Sheets export lands on another host).
  assert.equal(codeOf(await fetcher(request(`${base}/elsewhere`))), 'ok');
  assert.equal(server.requests.at(-1)?.headers.host, `other.example.net:${server.port}`);
});

test('TLS: a certificate the trusted CA did not sign, or one for another name, is refused', async (context) => {
  const rogue = await startTestServer(context, (_request, response) => response.end('{}'), { certificate: 'self-signed' });
  const first = testFetch(rogue.port);
  assert.equal(codeOf(await first.fetcher(request(`https://data.example.com:${rogue.port}/`))), 'tls-failure');
  assert.equal(rogue.requests.length, 0, 'no request is sent over an unverified connection');
  const server = await startTestServer(context, (_request, response) => response.end('{}'));
  const misnamed = testFetch(server.port, { names: { 'data.example.org': [PUBLIC_IPV4] } });
  assert.equal(codeOf(await misnamed.fetcher(request(`https://data.example.org:${server.port}/`))), 'tls-failure');
});

test('size: an oversized body stops streaming at the bound; a prefix read keeps what fits', async (context) => {
  const chunk = Buffer.alloc(64 * 1024, 'a');
  let writtenBytes = 0;
  const server = await startTestServer(context, (request, response) => {
    if (request.url === '/declared') {
      response.writeHead(200, { 'content-type': 'text/plain', 'content-length': String(64 * 1024 * 1024) });
      response.end();
      return;
    }
    response.writeHead(200, { 'content-type': 'text/plain' });
    // An endless body: it only ends when the client hangs up.
    const pump = (): void => {
      while (!response.destroyed && writtenBytes < 256 * 1024 * 1024 && response.write(chunk)) {
        writtenBytes += chunk.length;
      }
      if (!response.destroyed) {
        response.once('drain', pump);
      }
    };
    pump();
  });
  const { fetcher } = testFetch(server.port);
  const base = `https://data.example.com:${server.port}`;
  const whole = await fetcher(request(`${base}/endless`, { expect: 'text', body: { mode: 'whole', bytesMax: 1024 * 1024 } }));
  assert.deepEqual(whole, { ok: false, error: { code: 'too-large', bytesMax: 1024 * 1024 } });
  assert.ok(writtenBytes < 64 * 1024 * 1024, `the server stopped early (${writtenBytes} bytes written)`);
  const prefix = await fetcher(request(`${base}/endless`, { expect: 'text', body: { mode: 'prefix', bytesMax: 100_000 } }));
  assert.ok(prefix.ok);
  assert.equal(prefix.value.body.length, 100_000);
  assert.equal(prefix.value.truncated, true);
  assert.equal(codeOf(await fetcher(request(`${base}/declared`, { expect: 'text' }))), 'too-large');
});

test('a gzip bomb is stopped by the decoded bound and the ratio, a normal gzip body is decoded', async (context) => {
  const bomb = zlib.gzipSync(Buffer.alloc(64 * 1024 * 1024, 0x20));
  const ratioBomb = zlib.gzipSync(Buffer.alloc(4 * 1024 * 1024, 0x20));
  const normal = zlib.gzipSync(Buffer.from(json({ items: Array.from({ length: 50 }, (_, index) => ({ index, name: `item ${index}` })) })));
  const server = await startTestServer(context, (request, response) => {
    const body = request.url === '/bomb' ? bomb : request.url === '/ratio' ? ratioBomb : normal;
    response.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip', 'content-length': String(body.length) });
    response.end(body);
  });
  const { fetcher } = testFetch(server.port);
  const base = `https://data.example.com:${server.port}`;
  assert.deepEqual(await fetcher(request(`${base}/bomb`, { body: { mode: 'whole', bytesMax: SAFE_FETCH_LIMITS.bodyBytesMax } })), {
    ok: false,
    error: { code: 'too-large', bytesMax: SAFE_FETCH_LIMITS.bodyBytesMax },
  });
  assert.ok(ratioBomb.length * SAFE_FETCH_LIMITS.decodeRatioMax < 4 * 1024 * 1024, 'the fixture compresses past the ratio');
  assert.equal(codeOf(await fetcher(request(`${base}/ratio`, { body: { mode: 'whole', bytesMax: SAFE_FETCH_LIMITS.bodyBytesMax } }))), 'too-large');
  const decoded = await fetcher(request(`${base}/normal`));
  assert.ok(decoded.ok);
  const parsed: unknown = JSON.parse(new TextDecoder().decode(decoded.value.body));
  assert.ok(typeof parsed === 'object' && parsed !== null && 'items' in parsed && Array.isArray(parsed.items));
  assert.equal(parsed.items.length, 50);
});

test('time: a server that drips its body or never answers runs into the deadline', async (context) => {
  const server = await startTestServer(context, (request, response) => {
    if (request.url === '/silent') {
      return; // Never answers.
    }
    response.writeHead(200, { 'content-type': 'text/plain' });
    const drip = setInterval(() => {
      if (response.destroyed) {
        clearInterval(drip);
      } else {
        response.write('a');
      }
    }, 50);
    response.on('close', () => clearInterval(drip));
  });
  const { fetcher } = testFetch(server.port);
  const base = `https://data.example.com:${server.port}`;
  // Near the deadline, not at it: the deadline plus the time to see it and tear the connection down, which a slower
  // machine is given in proportion (scaleFixtures.ts). A deadline that restarted on every dripped byte never ends.
  const deadlineMs = 1_000;
  const endedWithinMs = deadlineMs + Math.round(1_500 * measureSpeedFactor());
  for (const [route, expect] of [
    ['/drip', 'text'],
    ['/silent', 'json'],
  ] as const) {
    const started = performance.now();
    assert.deepEqual(await fetcher(request(`${base}${route}`, { expect, timeoutMs: deadlineMs })), {
      ok: false,
      error: { code: 'timeout', timeoutMs: deadlineMs },
    });
    const endedAfterMs = performance.now() - started;
    assert.ok(endedAfterMs <= endedWithinMs, `${route} ended near its deadline (${Math.round(endedAfterMs)} ms, bound ${endedWithinMs} ms)`);
  }
});

test('content: a web page instead of data, and a body that lies about its type, are refused', async (context) => {
  const server = await startTestServer(context, (request, response) => {
    if (request.url === '/page') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end('<!doctype html><title>Sign in</title>');
    } else if (request.url === '/lying') {
      response.writeHead(200, { 'content-type': 'text/csv' });
      response.end('<html><body>Sign in to continue</body></html>');
    } else if (request.url === '/binary') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    } else {
      response.writeHead(500, { 'content-type': 'application/json' });
      response.end('{"message":"down"}');
    }
  });
  const { fetcher } = testFetch(server.port);
  const base = `https://data.example.com:${server.port}`;
  assert.deepEqual(await fetcher(request(`${base}/page`)), { ok: false, error: { code: 'bad-content-type', received: 'web-page' } });
  assert.deepEqual(await fetcher(request(`${base}/lying`, { expect: 'csv' })), { ok: false, error: { code: 'bad-content-type', received: 'web-page' } });
  assert.deepEqual(await fetcher(request(`${base}/binary`)), { ok: false, error: { code: 'bad-content-type', received: 'other' } });
  assert.deepEqual(await fetcher(request(`${base}/error`)), { ok: false, error: { code: 'http-status', status: 500 } });
  const any = await fetcher(request(`${base}/error`, { statuses: 'any' }));
  assert.ok(any.ok);
  assert.equal(any.value.status, 500);
  assert.equal(new TextDecoder().decode(any.value.body), '{"message":"down"}');
});

test('response headers past their bounds are a bad response', async (context) => {
  const server = await startTestServer(context, (request, response) => {
    if (request.url === '/huge') {
      response.setHeader('x-filler', 'a'.repeat(SAFE_FETCH_LIMITS.responseHeaderBytesMax + 1));
    } else {
      for (let index = 0; index <= SAFE_FETCH_LIMITS.responseHeadersMax; index += 1) {
        response.setHeader(`x-h${index}`, '1');
      }
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end('{}');
  });
  const { fetcher } = testFetch(server.port);
  const base = `https://data.example.com:${server.port}`;
  assert.equal(codeOf(await fetcher(request(`${base}/huge`))), 'bad-response');
  assert.equal(codeOf(await fetcher(request(`${base}/many`))), 'bad-response');
});

test('caller headers cannot inject: a CRLF value or a reserved name is refused before anything is sent', async (context) => {
  const server = await startTestServer(context, (_request, response) => response.end('{}'));
  const { fetcher, lookups } = testFetch(server.port);
  const url = `https://data.example.com:${server.port}/`;
  for (const secretHeaders of [
    [{ name: 'X-Key', value: 'a\r\nCookie: stolen=1' }],
    [{ name: 'Host', value: 'evil.example.net' }],
    [{ name: 'Cookie', value: 'a=1' }],
  ]) {
    assert.equal(codeOf(await fetcher(request(url, { secretHeaders }))), 'bad-header');
  }
  assert.deepEqual(lookups, []);
  assert.equal(server.requests.length, 0);
});

test('concurrency: requests past the per-host bound wait, past the queue they are refused, and the rate window holds', async (context) => {
  const held: (() => void)[] = [];
  const server = await startTestServer(context, (_request, response) => {
    held.push(() => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{}');
    });
  });
  const admission = { ...SAFE_FETCH_LIMITS, inFlightMax: 3, inFlightPerHostMax: 2, queueDepthMax: 2 };
  const { fetcher, lookups } = testFetch(server.port, { admission });
  const url = `https://data.example.com:${server.port}/`;
  const running = Array.from({ length: 4 }, () => fetcher(request(url)));
  const refused = await fetcher(request(url));
  assert.deepEqual(refused, { ok: false, error: { code: 'busy' } }, 'two in flight and two queued: the fifth is refused');
  await waitUntil('two requests at the host', () => held.length === 2);
  // Admission is decided when each request is made: two started and two were queued (the fifth found the queue full).
  // A request resolves its name only once admitted, so two lookups for four requests is two let through, at once.
  assert.equal(lookups.length, 2, 'only two were admitted; the others wait for a slot');
  assert.equal(held.length, 2, 'only two reached the host at once');
  // Release whatever reached the host until all four are done: the queued two start as slots free up. Each round
  // releases at least one of the four, so four rounds are enough.
  let settled = false;
  const all = Promise.all(running).finally(() => {
    settled = true;
  });
  for (let round = 0; round < 4 && !settled; round += 1) {
    await waitUntil('a request at the host, or all four done', () => settled || held.length > 0);
    for (const release of held.splice(0)) {
      release();
    }
  }
  await all;
  const outcomes = await Promise.all(running);
  assert.deepEqual(
    outcomes.map((outcome) => outcome.ok),
    [true, true, true, true],
  );
  let now = 0;
  const limited = testFetch(server.port, { admission: { ...SAFE_FETCH_LIMITS, perHostRequestsPerWindowMax: 1 }, now: () => now });
  const first = limited.fetcher(request(url));
  await waitUntil('one request at the host', () => held.length === 1);
  assert.deepEqual(await limited.fetcher(request(url)), { ok: false, error: { code: 'rate-limited' } });
  held.splice(0)[0]?.();
  assert.equal(codeOf(await first), 'ok');
  now += SAFE_FETCH_LIMITS.rateWindowMs;
  const later = limited.fetcher(request(url));
  await waitUntil('one request at the host', () => held.length === 1);
  held.splice(0)[0]?.();
  assert.equal(codeOf(await later), 'ok', 'the window moved on');
});

test('the log sees hosts and codes only: never a path, a query string or a header value', async (context) => {
  const server = await startTestServer(context, (request, response) => {
    if (request.url?.startsWith('/hop')) {
      response.writeHead(302, { location: '/landed?token=SECRET_IN_LOCATION' });
      response.end();
      return;
    }
    response.writeHead(403, { 'content-type': 'application/json' });
    response.end('{"error":"SECRET_IN_BODY"}');
  });
  const { fetcher, events } = testFetch(server.port);
  const secretHeaders = [{ name: 'Authorization', value: 'Bearer SECRET_IN_HEADER' }];
  await fetcher(request(`https://data.example.com:${server.port}/hop/SECRET_IN_PATH?api_key=SECRET_IN_QUERY`, { secretHeaders }));
  await fetcher(request('https://user:SECRET_IN_USERINFO@data.example.com/?key=SECRET_IN_QUERY'));
  await fetcher(request('http://169.254.169.254/latest?token=SECRET_IN_QUERY'));
  const logged = JSON.stringify(events);
  assert.ok(events.length >= 4, logged);
  assert.doesNotMatch(logged, /SECRET/);
  assert.ok(events.some((event) => event.kind === 'redirect'));
  assert.ok(events.some((event) => event.kind === 'problem' && event.code === 'http-status' && event.host === 'data.example.com'));
});

test('loopback: refused unless the fetcher allows it, then reachable over http on any port, and never redirected from', async (context) => {
  const http = await import('node:http');
  const local = http.createServer((request, response) => {
    if (request.url === '/moved') {
      response.writeHead(302, { location: 'https://data.example.com/' });
      response.end();
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end('{"local":true}');
  });
  await new Promise<void>((resolve) => local.listen(0, '127.0.0.1', resolve));
  context.after(() => new Promise<void>((resolve) => local.close(() => resolve())));
  const address = local.address();
  assert.ok(address !== null && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}/api`;
  const refused = testFetch(address.port);
  assert.equal(codeOf(await refused.fetcher(request(url, { reach: 'public-or-loopback' }))), 'blocked-address', 'the fetcher did not allow loopback');
  const allowed = testFetch(address.port, { loopbackAllowed: true, names: { localhost: ['127.0.0.1'] } });
  assert.equal(codeOf(await allowed.fetcher(request(url))), 'blocked-address', 'the request did not ask for loopback');
  assert.equal(codeOf(await allowed.fetcher(request(url, { reach: 'public-or-loopback' }))), 'ok');
  assert.equal(codeOf(await allowed.fetcher(request(`http://localhost:${address.port}/api`, { reach: 'public-or-loopback' }))), 'ok');
  assert.equal(codeOf(await allowed.fetcher(request(`http://127.0.0.1:${address.port}/moved`, { reach: 'public-or-loopback' }))), 'bad-redirect');
  const rebound = testFetch(address.port, { loopbackAllowed: true, names: { localhost: ['127.0.0.1', '10.0.0.1'] } });
  assert.equal(codeOf(await rebound.fetcher(request(`http://localhost:${address.port}/api`, { reach: 'public-or-loopback' }))), 'blocked-address');
});

test('bounds a caller passes are programmer errors past the module limits', async () => {
  const { fetcher } = testFetch(1);
  await assert.rejects(
    fetcher(request('https://data.example.com/', { body: { mode: 'whole', bytesMax: SAFE_FETCH_LIMITS.bodyBytesMax + 1 } })),
    /Assertion failed: safeFetch: body.bytesMax is within the module limit/,
  );
  await assert.rejects(
    fetcher(request('https://data.example.com/', { timeoutMs: SAFE_FETCH_LIMITS.totalTimeoutMs + 1 })),
    /Assertion failed: safeFetch: timeoutMs is within the module limit/,
  );
  await assert.rejects(fetcher(request('https://data.example.com/', { timeoutMs: 10 })), /Assertion failed: safeFetch: timeoutMs is at least the minimum/);
});

test('test seams are refused without their variable, and no source file imports them', () => {
  const saved = process.env[TEST_SEAMS_VARIABLE];
  delete process.env[TEST_SEAMS_VARIABLE];
  try {
    assert.throws(
      () => createTestSafeFetch({ resolve: async () => [], dial: (host, port) => ({ host, port }), ca: undefined }),
      /Assertion failed: createSafeFetcher: test seams need STACKI_SAFE_FETCH_TEST_SEAMS=1/,
    );
  } finally {
    process.env[TEST_SEAMS_VARIABLE] = saved;
  }
  // Suites run from the repository root.
  const root = process.cwd();
  const importers: string[] = [];
  for (const folder of ['electron', 'shared', 'src', 'studio/src']) {
    for (const file of fs.readdirSync(path.join(root, folder), { recursive: true, encoding: 'utf8' })) {
      if (/\.(?:ts|tsx|mts)$/.test(file) && !file.endsWith('safeFetchTesting.ts')) {
        const text = fs.readFileSync(path.join(root, folder, file), 'utf8');
        if (text.includes('safeFetchTesting')) {
          importers.push(`${folder}/${file}`);
        }
      }
    }
  }
  assert.deepEqual(importers, []);
});

async function waitUntil(what: string, condition: () => boolean): Promise<void> {
  await waitFor({ what, read: condition, until: (held: boolean) => held });
}

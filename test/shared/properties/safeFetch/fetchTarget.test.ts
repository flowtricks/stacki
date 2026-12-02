// Goal: the pure half of safeFetch refuses every link, address, header and reply shape it must, and accepts the
// ordinary ones: IP ranges (IPv4, IPv6, mapped, NAT64, 6to4, zone ids), link parsing (schemes, userinfo tricks,
// ports, numeric IP spellings, localhost forms, single-label and special-use names, punycode), credential headers
// (reserved names, CRLF injection, bounds), content checks (types and sniffing) and the problem sentences.
// Method: tables of known-good and known-bad inputs run through the shipped parsers from dist; each refusal pins its
// problem code, and every problem code is turned into its English sentence once.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judgeContent, mediaTypeOf } from '#dist/shared/properties/safeFetch/contentKinds.js';
import { FETCH_HEADER_LIMITS, parseSecretHeaders } from '#dist/shared/properties/safeFetch/fetchHeaders.js';
import { describeFetchProblem, FETCH_PROBLEM_CODES, sizeLabel, type FetchProblem } from '#dist/shared/properties/safeFetch/fetchProblem.js';
import { FETCH_TARGET_LIMITS, isSameOrigin, parseFetchTarget } from '#dist/shared/properties/safeFetch/fetchTarget.js';
import { addressReach, parseIPv6 } from '#dist/shared/properties/safeFetch/ipAddress.js';

test('IPv4: public addresses pass; loopback, private, link-local, CGNAT, metadata and reserved ranges do not', () => {
  for (const address of ['93.184.216.34', '8.8.8.8', '1.1.1.1', '172.15.255.255', '172.32.0.0', '100.63.255.255', '100.128.0.0', '198.17.255.255']) {
    assert.equal(addressReach(address), 'public', address);
  }
  for (const address of ['127.0.0.1', '127.255.255.254']) {
    assert.equal(addressReach(address), 'loopback', address);
  }
  for (const address of [
    '0.0.0.0',
    '0.1.2.3',
    '10.0.0.1',
    '100.64.0.1',
    '100.127.255.255',
    '169.254.169.254',
    '169.254.0.1',
    '172.16.0.1',
    '172.31.255.255',
    '192.0.0.170',
    '192.0.2.1',
    '192.88.99.1',
    '192.168.1.1',
    '198.18.0.1',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '239.255.255.250',
    '240.0.0.1',
    '255.255.255.255',
  ]) {
    assert.equal(addressReach(address), 'blocked', address);
  }
});

test('IPv4: only canonical dotted decimal is read; other spellings are refused, never guessed', () => {
  for (const spelling of ['2130706433', '0x7f.1', '0177.0.0.1', '127.1', '127.0.0.01', '1.2.3.256', '1.2.3', '', 'a.b.c.d']) {
    assert.equal(addressReach(spelling), 'blocked', spelling);
  }
});

test('IPv6: global unicast passes; loopback, unique local, link-local, multicast, mapped and embedded private do not', () => {
  for (const address of ['2606:2800:220:1:248:1893:25c8:1946', '2a00:1450:4001:80b::200e', '2001:4860:4860::8888', '64:ff9b::808:808']) {
    assert.equal(addressReach(address), 'public', address);
  }
  assert.equal(addressReach('::1'), 'loopback');
  assert.equal(addressReach('0:0:0:0:0:0:0:1'), 'loopback');
  for (const address of [
    '::',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:8.8.8.8', // Mapped is refused even when public: a resolver has no reason to answer with it.
    '::ffff:169.254.169.254',
    '::127.0.0.1',
    '64:ff9b::a00:1', // NAT64 of 10.0.0.1.
    '64:ff9b::7f00:1', // NAT64 of 127.0.0.1.
    '64:ff9b::a9fe:a9fe', // NAT64 of 169.254.169.254.
    '64:ff9b:1::1',
    'fc00::1',
    'fd12:3456:789a::1',
    'fe80::1',
    'febf::1',
    'ff02::1',
    '100::1',
    '2001::1', // Teredo.
    '2001:db8::1',
    '2002:7f00:1::1', // 6to4 of 127.0.0.1.
    '3fff::1',
    'fe80::1%en0',
    'fe80::1%25en0',
    '1::2::3',
    '12345::',
    '1:2:3:4:5:6:7:8:9',
    'gggg::1',
  ]) {
    assert.equal(addressReach(address), 'blocked', address);
  }
  assert.deepEqual(parseIPv6('::ffff:1.2.3.4'), [0, 0, 0, 0, 0, 0xffff, 0x0102, 0x0304]);
  assert.deepEqual(parseIPv6('1:2:3:4:5:6:7:8'), [1, 2, 3, 4, 5, 6, 7, 8]);
});

const target = (text: string, reach: 'public' | 'public-or-loopback' = 'public') => parseFetchTarget(text, reach);
const problem = (text: string, reach: 'public' | 'public-or-loopback' = 'public'): string => {
  const parsed = target(text, reach);
  return parsed.ok ? 'ok' : parsed.error.code;
};

test('a public https link parses into a branded target; the fragment is dropped and the host stays ASCII', () => {
  const parsed = target('https://Data.Example.com/items?page=2#top');
  assert.ok(parsed.ok);
  assert.equal(parsed.value.url, 'https://data.example.com/items?page=2');
  assert.equal(parsed.value.host, 'data.example.com');
  assert.equal(parsed.value.hostKind, 'name');
  assert.equal(parsed.value.port, 443);
  assert.equal(parsed.value.origin, 'https://data.example.com:443');
  assert.equal(parsed.value.loopback, false);
  const international = target('https://еxample.com/'); // The first letter is Cyrillic.
  assert.ok(international.ok);
  assert.equal(international.value.host, 'xn--xample-2of.com', 'a lookalike name is shown in its ASCII form');
  const trailingDot = target('https://data.example.com./x');
  assert.ok(trailingDot.ok);
  assert.equal(trailingDot.value.host, 'data.example.com');
  const literal = target('https://93.184.216.34/x');
  assert.ok(literal.ok);
  assert.equal(literal.value.hostKind, 'ipv4');
  const bracketed = target('https://[2606:2800:220:1:248:1893:25c8:1946]:8443/x');
  assert.ok(bracketed.ok);
  assert.equal(bracketed.value.origin, 'https://[2606:2800:220:1:248:1893:25c8:1946]:8443');
});

test('schemes other than https are refused', () => {
  for (const text of [
    'http://data.example.com/',
    'ftp://data.example.com/',
    'file:///etc/passwd',
    'data:text/plain,hi',
    'blob:https://data.example.com/1',
    'ws://data.example.com/',
    'wss://data.example.com/',
    'javascript:alert(1)',
    'gopher://data.example.com/',
  ]) {
    assert.equal(problem(text), 'blocked-scheme', text);
  }
});

test('credentials in a link are refused, including the good.com@evil.com trick and an empty userinfo', () => {
  for (const text of [
    'https://user:pass@data.example.com/',
    'https://user@data.example.com/',
    'https://good.example.com@evil.example.net/',
    'https://@evil.example.net/',
    'https://:@evil.example.net/',
  ]) {
    assert.equal(problem(text), 'credentials-in-address', text);
  }
});

test('ports: the default and 1024 and above pass; other low ports are refused', () => {
  assert.equal(problem('https://data.example.com:443/'), 'ok');
  assert.equal(problem('https://data.example.com:1024/'), 'ok');
  assert.equal(problem('https://data.example.com:65535/'), 'ok');
  for (const port of [1, 22, 25, 80, 1023]) {
    assert.equal(problem(`https://data.example.com:${port}/`), 'blocked-port', String(port));
  }
  assert.equal(problem('https://data.example.com:65536/'), 'bad-address');
});

test('IP literals: every numeric spelling of a private address is refused after the URL parser normalises it', () => {
  for (const text of [
    'https://127.0.0.1/',
    'https://2130706433/',
    'https://0x7f.1/',
    'https://0177.0.0.1/',
    'https://127.1/',
    'https://0/',
    'https://0.0.0.0/',
    'https://10.1.2.3/',
    'https://169.254.169.254/latest/meta-data/',
    'https://[::1]/',
    'https://[::ffff:127.0.0.1]/',
    'https://[::ffff:a9fe:a9fe]/',
    'https://[fd00::1]/',
    'https://[fe80::1]/',
    'https://[64:ff9b::a00:1]/',
  ]) {
    assert.equal(problem(text), 'blocked-address', text);
  }
  assert.equal(problem('https://[fe80::1%25en0]/'), 'bad-address', 'the URL parser refuses zone ids');
});

test('names for this computer, the local network, metadata and special use are refused', () => {
  for (const text of [
    'https://localhost/',
    'https://localhost./',
    'https://LOCALHOST/',
    'https://foo.localhost/',
    'https://printer.local/',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://router.home.arpa/',
    'https://nas.lan/',
    'https://site.test/',
    'https://x.invalid/',
    'https://intranet/',
    'https://metadata/',
  ]) {
    assert.equal(problem(text), 'blocked-address', text);
  }
});

test('malformed links are refused: too long, hidden whitespace, backslashes, bad labels', () => {
  for (const text of [
    '',
    'not a link',
    `https://data.example.com/${'a'.repeat(FETCH_TARGET_LIMITS.urlCharsMax)}`,
    'https://data.exa\nmple.com/',
    'https://data.example.com/\tx',
    ' https://data.example.com/',
    'https://evil.example.net\\@data.example.com/',
    `https://${'a'.repeat(64)}.example.com/`,
    'https://-bad.example.com/',
  ]) {
    assert.equal(problem(text), 'bad-address', JSON.stringify(text.slice(0, 60)));
  }
});

test('this computer is reachable only with the loopback reach, over http or https, on any port', () => {
  for (const text of ['http://localhost:4000/api', 'http://127.0.0.1:4000/', 'http://[::1]:4000/', 'https://localhost/', 'http://localhost/']) {
    const parsed = target(text, 'public-or-loopback');
    assert.ok(parsed.ok, text);
    assert.equal(parsed.value.loopback, true, text);
    assert.equal(problem(text), 'blocked-address', `${text} with the public reach`);
  }
  assert.equal(problem('http://data.example.com/', 'public-or-loopback'), 'blocked-scheme', 'http stays refused off this computer');
  assert.equal(problem('http://10.0.0.1/', 'public-or-loopback'), 'blocked-address', 'the loopback reach is not the local network');
  assert.equal(problem('http://foo.localhost/', 'public-or-loopback'), 'blocked-address');
});

test('a relative redirect resolves against its base; origins compare scheme, host and port', () => {
  const base = target('https://data.example.com/a/b');
  assert.ok(base.ok);
  const next = parseFetchTarget('/c?d=1', 'public', base.value);
  assert.ok(next.ok);
  assert.equal(next.value.url, 'https://data.example.com/c?d=1');
  assert.ok(isSameOrigin(base.value, next.value));
  const other = target('https://data.example.com:8443/');
  assert.ok(other.ok);
  assert.ok(!isSameOrigin(base.value, other.value));
  assert.equal(parseFetchTarget('http://data.example.com/', 'public', base.value).ok, false);
});

test('credential headers: names and values are checked, reserved names refused, and line breaks never pass', () => {
  const good = parseSecretHeaders([
    { name: 'Authorization', value: 'Bearer abc.def' },
    { name: 'X-Api-Key', value: 'k' },
  ]);
  assert.ok(good.ok);
  assert.equal(good.value.length, 2);
  for (const bad of [
    [{ name: 'X-Key', value: 'a\r\nCookie: stolen=1' }],
    [{ name: 'X-Key', value: 'a\nb' }],
    [{ name: 'X-Key', value: 'a\u0000' }],
    [{ name: 'X-Key', value: 'näive' }],
    [{ name: 'X-Key', value: '' }],
    [{ name: 'X-Key', value: 'v'.repeat(FETCH_HEADER_LIMITS.valueCharsMax + 1) }],
    [{ name: 'X Key', value: 'v' }],
    [{ name: 'X-Key:', value: 'v' }],
    [{ name: 'x'.repeat(FETCH_HEADER_LIMITS.nameCharsMax + 1), value: 'v' }],
    [{ name: 'Cookie', value: 'a=1' }],
    [{ name: 'host', value: 'evil.example.net' }],
    [{ name: 'Transfer-Encoding', value: 'chunked' }],
    [{ name: 'Proxy-Authorization', value: 'Basic x' }],
    [{ name: 'X-Forwarded-For', value: '127.0.0.1' }],
    [{ name: 'User-Agent', value: 'me' }],
    [{ name: 'Accept-Encoding', value: 'identity' }],
    [
      { name: 'X-Key', value: 'a' },
      { name: 'x-key', value: 'b' },
    ],
    Array.from({ length: FETCH_HEADER_LIMITS.headersMax + 1 }, (_, index) => ({ name: `X-K${index}`, value: 'v' })),
  ]) {
    const parsed = parseSecretHeaders(bad);
    assert.equal(parsed.ok ? 'ok' : parsed.error.code, 'bad-header', JSON.stringify(bad).slice(0, 80));
  }
});

const bytes = (text: string) => new TextEncoder().encode(text);

test('content: the declared type must be allowed and the first bytes must agree', () => {
  assert.deepEqual(judgeContent('json', 'application/json', bytes('{"a":1}')), { kind: 'ok' });
  assert.deepEqual(judgeContent('json', 'application/vnd.api+json', bytes(' [1]')), { kind: 'ok' });
  assert.deepEqual(judgeContent('json', undefined, bytes('﻿{}')), { kind: 'ok' });
  assert.deepEqual(judgeContent('json', 'text/html', bytes('<!doctype html>')), { kind: 'refused', received: 'web-page' });
  assert.deepEqual(judgeContent('json', 'text/plain', bytes('<!DOCTYPE html><html>')), { kind: 'refused', received: 'web-page' });
  assert.deepEqual(judgeContent('json', 'application/json', bytes('hello')), { kind: 'refused', received: 'other' });
  assert.deepEqual(judgeContent('json', 'application/octet-stream', bytes('{}')), { kind: 'refused', received: 'other' });
  assert.deepEqual(judgeContent('csv', 'text/csv', bytes('a,b\n1,2')), { kind: 'ok' });
  assert.deepEqual(judgeContent('csv', 'text/plain', bytes('a\u0000b')), { kind: 'refused', received: 'other' });
  assert.deepEqual(judgeContent('csv', 'text/csv', bytes('<html><body>Sign in</body>')), { kind: 'refused', received: 'web-page' });
  assert.deepEqual(judgeContent('feed', 'application/rss+xml', bytes('<?xml version="1.0"?><rss>')), { kind: 'ok' });
  assert.deepEqual(judgeContent('feed', 'application/atom+xml', bytes('{"items":[]}')), { kind: 'refused', received: 'other' });
  assert.deepEqual(judgeContent('html', 'text/html', bytes('<!doctype html>')), { kind: 'ok' });
  assert.deepEqual(judgeContent('html', undefined, bytes('<!doctype html>')), { kind: 'refused', received: 'other' });
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
  assert.deepEqual(judgeContent('image', 'image/png', png), { kind: 'ok' });
  assert.deepEqual(judgeContent('image', 'image/jpeg', png), { kind: 'refused', received: 'other' });
  assert.deepEqual(judgeContent('image', 'image/svg+xml', bytes('<svg>')), { kind: 'refused', received: 'other' });
  assert.equal(mediaTypeOf('Text/CSV; charset=utf-8'), 'text/csv');
  assert.equal(mediaTypeOf('nonsense'), undefined);
  assert.equal(mediaTypeOf(undefined), undefined);
});

test('every problem has a plain sentence that never needs the link', () => {
  const samples: readonly FetchProblem[] = [
    { code: 'bad-content-type', received: 'web-page' },
    { code: 'http-status', status: 503 },
    { code: 'timeout', timeoutMs: 15_000 },
    { code: 'too-large', bytesMax: 8 * 1024 * 1024 },
    { code: 'bad-address' },
    { code: 'bad-header' },
    { code: 'bad-redirect' },
    { code: 'bad-response' },
    { code: 'blocked-address' },
    { code: 'blocked-port' },
    { code: 'blocked-scheme' },
    { code: 'busy' },
    { code: 'connect-failure' },
    { code: 'credentials-in-address' },
    { code: 'dns-failure' },
    { code: 'rate-limited' },
    { code: 'tls-failure' },
    { code: 'too-many-redirects' },
  ];
  assert.deepEqual([...samples.map((sample) => sample.code)].sort(), [...FETCH_PROBLEM_CODES].sort(), 'every code is sampled once');
  const sentences = samples.map((sample) => describeFetchProblem(sample));
  assert.equal(new Set(sentences.map((sentence) => sentence.message)).size, samples.length, 'each code has its own sentence');
  for (const sentence of sentences) {
    assert.ok(sentence.messageRef?.key.startsWith('safeFetch.'), sentence.message);
    assert.doesNotMatch(sentence.message, /\{|\}/, 'every placeholder is filled');
  }
  assert.equal(describeFetchProblem({ code: 'timeout', timeoutMs: 8_000 }).message, 'That website didn’t answer within 8 seconds.');
  assert.equal(describeFetchProblem({ code: 'http-status', status: 503 }).message, 'That website answered with an error (503).');
  assert.equal(describeFetchProblem({ code: 'bad-content-type', received: 'other' }).message, 'That link didn’t return the kind of data Stacki expected.');
  assert.equal(sizeLabel(8 * 1024 * 1024), '8 MB');
  assert.equal(sizeLabel(256 * 1024), '256 KB');
  assert.throws(() => sizeLabel(0), /Assertion failed: sizeLabel: bytes are positive/);
});

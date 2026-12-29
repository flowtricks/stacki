// Goal: a release says when npm has a newer major than Stacki has been tested with, and never stops for it: no network,
// a page that is gone or an answer that is not a version is one line each.
// Methodology: testedMajorWarnings gets a fetcher that answers from memory, so what npm has today is never part of a suite.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HttpFetcher } from '../../../scripts/release/releaseCommands.mts';
import { testedMajorWarnings } from '../../../scripts/release/testedMajors.mts';

const TESTED = { '@astrojs/cloudflare': [13, 14, 15], wrangler: [4] };

function answering(pages: Readonly<Record<string, string>>): HttpFetcher {
  return (request) => {
    const page = pages[request.url.replace('https://registry.npmjs.org/', '')];
    return Promise.resolve({ ok: true, value: { status: page === undefined ? 404 : 200, body: page ?? '', location: undefined } });
  };
}

test('a newer major is named; a newer minor is not worth a word', async () => {
  const current = { '@astrojs/cloudflare/latest': '{"version":"15.9.2"}', 'wrangler/latest': '{"version":"4.999.0"}' };
  assert.deepEqual(await testedMajorWarnings(TESTED, answering(current)), []);
  assert.deepEqual(await testedMajorWarnings(TESTED, answering({ ...current, '@astrojs/cloudflare/latest': '{"version":"16.0.0"}' })), [
    '@astrojs/cloudflare: npm has 16.0.0, and Stacki has been tested up to 15.',
  ]);
});

test('without npm, or with an answer that says nothing, it is one line each and nothing throws', async () => {
  const offline: HttpFetcher = () => Promise.resolve({ ok: false, error: { code: 'http-failed', message: 'fetch failed' } });
  assert.deepEqual(await testedMajorWarnings(TESTED, offline), ['@astrojs/cloudflare: not checked (fetch failed)', 'wrangler: not checked (fetch failed)']);
  const broken = await testedMajorWarnings(TESTED, answering({ 'wrangler/latest': '{"version":"new"}' }));
  assert.equal(broken.length, 2);
  assert.match(broken[0] ?? '', /not checked .*404/);
  assert.match(broken[1] ?? '', /not checked .*not a version/);
});

// Goal: "Test an address" answers what a host would: which redirect an address meets (both a host's `*`, `:splat`
// and `:slug` and Astro's `[slug]` and `[...path]`), what the captured parts make of the new address, which rule wins
// (the first in `_redirects`; in astro.config an exact address before a pattern, then the last), and where a visit
// ends: a page, a pattern page, another site, no page, or a loop, a long chain followed to its end. Method: small
// lists with the exact trace expected, valid and invalid addresses, and a 200-step chain and loop.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fillAddress, isPattern, matchAddress, ruleFor, traceRedirects } from '#dist/shared/properties/redirects/redirectMatch.js';

const CONTEXT = { pages: ['/', '/about/', '/news/'], routes: ['/blog/[slug]'], winner: 'first' } as const;
const rule = (from: string, to: string, status?: number) => ({ from, to, status });

test('patterns match the addresses they stand for, and no others', () => {
  assert.deepEqual([...(matchAddress('/news/*', '/news/2024/hello') ?? [])], [['splat', '2024/hello']]);
  assert.deepEqual([...(matchAddress('/news/*', '/news') ?? [])], [['splat', '']], 'a splat may be empty');
  assert.deepEqual([...(matchAddress('/posts/:slug', '/posts/hi/') ?? [])], [['slug', 'hi']], 'an ending slash does not count');
  assert.deepEqual([...(matchAddress('/posts/[slug]', '/posts/hi') ?? [])], [['slug', 'hi']]);
  assert.deepEqual([...(matchAddress('/docs/[...path]', '/docs/a/b') ?? [])], [['path', 'a/b']]);
  assert.equal(matchAddress('/posts/:slug', '/posts/a/b'), undefined, 'one part, not two');
  assert.equal(matchAddress('/posts/:slug', '/posts'), undefined);
  assert.equal(matchAddress('/About', '/about'), undefined, 'addresses are case-sensitive');
  assert.deepEqual([...(matchAddress('/shop', '/shop?ref=mail') ?? [])], [], 'the query is not the path');
  assert.equal(isPattern('/news/*'), true);
  assert.equal(isPattern('/news/today'), false);
});

test('captured parts fill the new address where it names them', () => {
  assert.equal(fillAddress('/blog/:splat', new Map([['splat', '2024/hi']])), '/blog/2024/hi');
  assert.equal(fillAddress('/b/[slug]', new Map([['slug', 'x']])), '/b/x');
  assert.equal(fillAddress('https://ex.com/:slug', new Map([['slug', 'x']])), 'https://ex.com/x', 'the scheme’s // stays');
  assert.equal(fillAddress('/b/:missing', new Map()), '/b/:missing', 'a name nothing captured stays as written');
});

test('the host’s order decides which rule an address meets', () => {
  const rules = [rule('/blog/*', '/news/'), rule('/blog/old', '/about/')];
  assert.equal(ruleFor(rules, '/blog/old', 'first')?.index, 0, '_redirects: the first that matches');
  assert.equal(ruleFor(rules, '/blog/old', 'last')?.index, 1, 'astro.config: an exact address before a pattern');
  assert.equal(ruleFor(rules, '/elsewhere', 'first'), undefined);
});

test('a visit ends at a page, another site, no page, or a loop', () => {
  const rules = [
    rule('/old', '/older'),
    rule('/older', '/about/'),
    rule('/out', 'https://example.com/', 302),
    rule('/a', '/b'),
    rule('/b', '/a'),
    rule('/p/:slug', '/blog/:slug'),
  ];
  const page = traceRedirects(rules, '/old', CONTEXT);
  assert.deepEqual(
    page.steps.map((step) => [step.from, step.to, step.status]),
    [
      ['/old', '/older', 301],
      ['/older', '/about/', 301],
    ],
  );
  assert.deepEqual(page.end, { kind: 'page', address: '/about/' });
  assert.deepEqual(traceRedirects(rules, '/out', CONTEXT).end, { kind: 'external', address: 'https://example.com/' });
  assert.equal(traceRedirects(rules, '/out', CONTEXT).steps[0]?.status, 302);
  assert.deepEqual(traceRedirects(rules, '/a', CONTEXT).end, { kind: 'loop', address: '/a' });
  assert.deepEqual(traceRedirects(rules, '/p/hi', CONTEXT).end, { kind: 'page', address: '/blog/hi' }, 'a pattern page counts');
  assert.deepEqual(traceRedirects(rules, '/nothing', CONTEXT), { steps: [], end: { kind: 'missing', address: '/nothing' } });
  assert.deepEqual(traceRedirects(rules, '/news', CONTEXT), { steps: [], end: { kind: 'page', address: '/news' } });
});

test('a long chain is followed to its end, a long loop found, and an address off the site refused', () => {
  const rules = Array.from({ length: 200 }, (_, index) => rule(`/p${index}`, `/p${index + 1}`));
  const trace = traceRedirects(rules, '/p0', CONTEXT);
  assert.equal(trace.end.kind, 'missing', 'bounded by the list, not by a count');
  assert.equal(trace.steps.length, 200);
  const looped = traceRedirects([...rules, rule('/p200', '/p0')], '/p0', CONTEXT);
  assert.equal(looped.end.kind, 'loop');
  assert.equal(looped.steps.length, 201);
  assert.throws(() => traceRedirects(rules, 'p0', CONTEXT), /path on this site/);
});

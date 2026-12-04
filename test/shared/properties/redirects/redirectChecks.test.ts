// Goal: the Redirects list finds what will go wrong before it is published: a loop (directly, or through other
// rules), a chain that should point straight at its end, the same old address twice (the host's own winner kept),
// an old address that hides a real page, a new address with no page, an ending slash that will not match the
// site's trailingSlash, and capital letters. Valid lists report nothing. Method: a matrix of small lists, each
// with the exact problems expected; then lists far past the old caps (2,000 rules, 500 problems, 64 chain steps),
// which are checked whole in time that grows with the list (AGENTS.md rule 11).
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkRedirects, comparable } from '#dist/shared/properties/redirects/redirectChecks.js';

const PAGES = ['/', '/about/', '/blog/', '/contact/'];
const IGNORE = { pages: PAGES, routes: ['/posts/[slug]'], trailingSlash: 'ignore', winner: 'first' } as const;

function codes(rules: readonly (readonly [string, string])[], context: Parameters<typeof checkRedirects>[1] = IGNORE): readonly string[] {
  return checkRedirects(
    rules.map(([from, to]) => ({ from, to })),
    context,
  ).map((problem) => `${problem.index}:${problem.code}`);
}

test('a clean list reports nothing', () => {
  assert.deepEqual(
    codes([
      ['/old-about', '/about'],
      ['/team', 'https://example.com/team'],
      ['/posts/*', '/blog/:splat'],
    ]),
    [],
  );
});

test('loops, directly or through other rules', () => {
  assert.deepEqual(codes([['/a', '/a']]), ['0:loop']);
  assert.deepEqual(
    codes([
      ['/a', '/b'],
      ['/b', '/a'],
    ]),
    ['0:loop', '1:loop'],
  );
  assert.deepEqual(
    codes([
      ['/a', '/b/'],
      ['/b', '/c'],
      ['/c', '/a'],
    ]),
    ['0:loop', '1:loop', '2:loop'],
  );
});

test('chains point at the redirect they land on', () => {
  const problems = checkRedirects(
    [
      { from: '/a', to: '/b' },
      { from: '/b', to: '/about' },
    ],
    IGNORE,
  );
  assert.deepEqual(problems, [{ index: 0, code: 'chain', detail: '/about' }]);
});

test('the same old address twice: the host’s order decides which one is ignored', () => {
  assert.deepEqual(
    codes([
      ['/x', '/about'],
      ['/x/', '/contact'],
    ]),
    ['1:duplicate'],
  );
  assert.deepEqual(
    codes(
      [
        ['/x', '/about'],
        ['/x', '/contact'],
      ],
      { ...IGNORE, winner: 'last' },
    ),
    ['0:duplicate'],
  );
});

test('an old address that is a page hides it; a new one with no page is flagged', () => {
  assert.deepEqual(codes([['/about', '/contact']]), ['0:page-hidden']);
  assert.deepEqual(codes([['/gone', '/nowhere']]), ['0:no-page']);
  // Without the page list, nothing is guessed.
  assert.deepEqual(codes([['/gone', '/nowhere']], { ...IGNORE, pages: [] }), []);
  // Patterns are not pages and are not checked.
  assert.deepEqual(codes([['/gone', '/blog/[slug]']]), []);
});

test('ending slashes against trailingSlash, and capital letters', () => {
  assert.deepEqual(codes([['/old', '/about']], { ...IGNORE, trailingSlash: 'always' }), ['0:slash']);
  assert.deepEqual(codes([['/old/', '/about']], { ...IGNORE, trailingSlash: 'never' }), ['0:slash']);
  assert.deepEqual(
    codes(
      [
        ['/old/', '/about'],
        ['/new', '/about'],
      ],
      IGNORE,
    ),
    [],
  );
  assert.deepEqual(codes([['/Old-Page', '/about']]), ['0:case']);
  assert.deepEqual(codes([['/old?Ref=1', '/about']]), [], 'a query is not the path');
});

test('a long chain is a chain, a long loop a loop: each rule walked once, bounded by the list', () => {
  const rules = Array.from({ length: 20_000 }, (_, index) => [`/p${index}`, `/p${index + 1}`] as const);
  const found = codes(rules, { ...IGNORE, pages: [] });
  assert.equal(found.length, 19_999, 'every rule but the last lands on another');
  assert.ok(found.every((code) => code.endsWith(':chain')));
  const chain = checkRedirects(
    rules.map(([from, to]) => ({ from, to })),
    { ...IGNORE, pages: [] },
  );
  assert.equal(chain[0]?.detail, '/p20000', 'the first names where the whole chain lands');
  const loop = codes([...rules.slice(0, 19_999), ['/p19999', '/p0']], { ...IGNORE, pages: [] });
  assert.equal(loop.length, 20_000);
  assert.ok(loop.every((code) => code.endsWith(':loop')));
  assert.equal(comparable('/a/?x#y'), '/a');
  assert.equal(comparable('/'), '/');
});

test('a chain names where it finally lands, so one press can point the first redirect there', () => {
  const problems = checkRedirects(
    [
      { from: '/a', to: '/b' },
      { from: '/b', to: '/c' },
      { from: '/c', to: '/about' },
    ],
    IGNORE,
  );
  assert.deepEqual(
    problems.filter((problem) => problem.code === 'chain'),
    [
      { index: 0, code: 'chain', detail: '/about' },
      { index: 1, code: 'chain', detail: '/about' },
    ],
  );
  // A chain that leaves the site ends at the outside address.
  const outside = checkRedirects(
    [
      { from: '/a', to: '/b' },
      { from: '/b', to: 'https://example.com/x' },
    ],
    IGNORE,
  );
  assert.deepEqual(outside, [{ index: 0, code: 'chain', detail: 'https://example.com/x' }]);
});

test('an address a pattern page makes is a page, not "no page there"', () => {
  assert.deepEqual(codes([['/old-post', '/posts/hello']]), []);
  assert.deepEqual(codes([['/old-post', '/posts/hello/extra']]), ['0:no-page'], 'one [slug] part, not two');
  assert.deepEqual(codes([['/old-post', '/posts/hello']], { ...IGNORE, routes: [] }), ['0:no-page']);
});

test('every problem of a long list is reported, none cut off', () => {
  const rules = Array.from({ length: 5_000 }, (_, index) => [`/Old${index}`, '/about'] as const);
  assert.equal(codes(rules).length, 5_000, 'one case problem per rule, past the old 500');
});

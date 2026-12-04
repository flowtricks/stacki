// Goal: the Redirects list finds what will go wrong before it is published: a loop (directly, or through other
// rules), a chain that should point straight at its end, the same old address twice (the host's own winner kept),
// an old address that hides a real page, a new address with no page, an ending slash that will not match the
// site's trailingSlash, and capital letters. Valid lists report nothing. Method: a matrix of small lists, each
// with the exact problems expected; then lists far past the old caps (2,000 rules, 500 problems, 64 chain steps),
// which are checked whole in time that grows with the list (AGENTS.md rule 11). Timing bounds are generous: they catch
// quadratic work, not a slow machine.
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkRedirects, comparable } from '#dist/shared/properties/redirects/redirectChecks.js';

const PAGES = ['/', '/about/', '/blog/', '/contact/'];
const IGNORE = { pages: PAGES, trailingSlash: 'ignore', winner: 'first' } as const;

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

test('a long chain is followed to its end, and a long loop is found, fast', () => {
  const chain = Array.from({ length: 20_000 }, (_, index) => [`/p${index}`, `/p${index + 1}`] as const);
  const started = performance.now();
  const chained = codes(chain, { ...IGNORE, pages: [] });
  assert.ok(!chained.includes('0:loop'), 'a 20,000-step chain that ends is no loop');
  assert.equal(chained.filter((entry) => entry.endsWith(':chain')).length, 19_999, 'every rule but the last chains');
  const ring = [...chain.slice(0, -1), ['/p19999', '/p0'] as const];
  const looped = codes(ring, { ...IGNORE, pages: [] });
  assert.equal(looped.filter((entry) => entry.endsWith(':loop')).length, 20_000, 'every rule of a 20,000-step loop');
  const elapsedMs = performance.now() - started;
  assert.ok(elapsedMs < 5_000, `checked in ${elapsedMs.toFixed(0)} ms`);
  assert.equal(comparable('/a/?x#y'), '/a');
  assert.equal(comparable('/'), '/');
});

test('a duplicate the host never uses still finds the loop back to its own address', () => {
  // `/a` decides by the first rule; the second `/a` leads to /b, which leads back to /a.
  assert.ok(
    codes([
      ['/a', '/about'],
      ['/a', '/b'],
      ['/b', '/a'],
    ]).includes('1:loop'),
  );
});

test('every problem of a long list is reported, none cut off', () => {
  const rules = Array.from({ length: 5_000 }, (_, index) => [`/Old${index}`, '/about'] as const);
  assert.equal(codes(rules).length, 5_000, 'one case problem per rule, past the old 500');
});

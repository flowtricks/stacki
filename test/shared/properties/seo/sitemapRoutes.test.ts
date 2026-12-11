// Goal: a route with brackets (`/vets/[slug]/`) is read the way Astro serves it: which paths it makes, and the path
// one set of parameters makes, so pages made from content can be found in a built sitemap and listed from the
// preview's own getStaticPaths.
// Method: tables of routes against paths that match and paths that must not (the negative space), and parameter
// sets that fill a route, including ones that cannot.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fillRoute, isDynamicRoute, routeMatcher } from '#dist/shared/properties/seo/sitemap/sitemapRoutes.js';

test('a route matches the paths it makes and no others', () => {
  const cases: readonly (readonly [string, readonly string[], readonly string[]])[] = [
    ['/vets/[slug]/', ['/vets/ann/', '/vets/ann', '/vets/bo%20b/'], ['/vets/', '/vets/a/b/', '/vet/ann/', '/vets/ann/extra']],
    ['/docs/[...rest]', ['/docs', '/docs/', '/docs/a', '/docs/a/b/c/'], ['/doc', '/other/a']],
    ['/[lang]/blog/[slug]', ['/en/blog/a', '/fr/blog/b/'], ['/en/blog', '/blog/a', '/en/news/a']],
    ['/a.b/[x]', ['/a.b/1'], ['/aXb/1']],
    ['/', ['/'], ['/a']],
  ];
  for (const [route, yes, no] of cases) {
    const matches = routeMatcher(route);
    for (const path of yes) {
      assert.equal(matches(path), true, `${route} makes ${path}`);
    }
    for (const path of no) {
      assert.equal(matches(path), false, `${route} does not make ${path}`);
    }
  }
  assert.throws(() => routeMatcher('vets/[slug]'), /Assertion failed: A route starts with \//);
});

test('parameters fill a route as Astro writes the path', () => {
  assert.equal(fillRoute('/vets/[slug]/', { slug: 'ann' }), '/vets/ann/');
  assert.equal(fillRoute('/vets/[slug]/', { slug: 'bo b' }), '/vets/bo%20b/');
  assert.equal(fillRoute('/p/[id]', { id: 7 }), '/p/7');
  assert.equal(fillRoute('/docs/[...rest]/', { rest: 'a/b' }), '/docs/a/b/');
  assert.equal(fillRoute('/docs/[...rest]/', {}), '/docs/', 'an absent rest parameter drops its segment');
  assert.equal(fillRoute('/vets/[slug]/', {}), undefined, 'a plain parameter with no value makes no page');
  assert.equal(fillRoute('/vets/[slug]/', { slug: { nested: true } }), undefined);
  assert.equal(fillRoute('/x/[a]', { a: 'y'.repeat(2 * 1024 * 1024) }), undefined, 'a path no browser can open is refused');
  assert.equal(fillRoute('/x/[a]', { a: 'y'.repeat(5000) }), `/x/${'y'.repeat(5000)}`);
  assert.equal(isDynamicRoute('/vets/[slug]/'), true);
  assert.equal(isDynamicRoute('/vets/'), false);
});

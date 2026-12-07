// Goal: the file name (and URL) a new page gets is a lower-case, hyphenated slug of what was typed.
// Method: known-good names become their slug; dynamic parameters and other alphabets survive; names with nothing
// usable give an empty slug, which the page creator refuses.
import assert from 'node:assert/strict';
import test from 'node:test';
import { pageFileSlug } from '#dist/shared/properties/pageSlug.js';

test('capitals and spaces become a lower-case, hyphenated slug', () => {
  assert.equal(pageFileSlug('About'), 'about');
  assert.equal(pageFileSlug('  Our Team  '), 'our-team');
  assert.equal(pageFileSlug('Contact   Us!!'), 'contact-us');
  assert.equal(pageFileSlug('Pricing & Plans'), 'pricing-plans');
  assert.equal(pageFileSlug('about.astro'), 'about');
  assert.equal(pageFileSlug('snake_case Page'), 'snake_case-page');
});

test('each folder of a path is a slug, and empty parts are dropped', () => {
  assert.equal(pageFileSlug('Blog/First Post'), 'blog/first-post');
  assert.equal(pageFileSlug('/Blog//Posts/'), 'blog/posts');
});

test('a dynamic route parameter keeps its name; other alphabets keep their letters', () => {
  assert.equal(pageFileSlug('Blog/[postId]'), 'blog/[postId]');
  assert.equal(pageFileSlug('docs/[...path]'), 'docs/[...path]');
  assert.equal(pageFileSlug('关于 我们'), '关于-我们');
  assert.equal(pageFileSlug('Über uns'), 'über-uns');
});

test('a name with nothing a file name can hold gives an empty slug', () => {
  assert.equal(pageFileSlug(''), '');
  assert.equal(pageFileSlug('  !!! '), '');
  assert.equal(pageFileSlug('///'), '');
});

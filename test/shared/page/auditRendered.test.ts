// Goal: the rendered checks that stayed built in judge the final page — the h1 across layouts and components, page-wide
// ids, the description length and canonical the layout wrote — and locate each finding in the file its marker names; the
// site checks find what no file holds. What moved to Lighthouse CI (language, title, missing description, noindex, heading
// order, link and button names, link text, contrast) and to ESLint (placeholder copy) is no rendered finding any more.
// Method: build plain rendered trees by hand (the shape renderedDom.ts makes),
// with and without markers, and pin each check's positive and negative case and
// the case that turns invalid; run the site checks over fixed facts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditRenderedPage, parseMarker, renderedText, type RenderedElement, type RenderedNode } from '#dist/shared/page/auditRendered.js';
import { SITE_FILE_ENDPOINTS, auditSite, configMakes } from '#dist/shared/page/auditSite.js';

type Child = RenderedNode | string;
const element = (
  tag: string,
  attrs: Record<string, string> = {},
  children: readonly Child[] = [],
  extra: Pick<RenderedElement, 'source'> = { source: undefined },
): RenderedElement => ({
  kind: 'element',
  tag,
  attrs,
  children: children.map((child) => (typeof child === 'string' ? { kind: 'text', value: child } : child)),
  ...extra,
});
const GOOD_HEAD = element('head', {}, [
  element('title', {}, ['Home']),
  element('meta', { name: 'description', content: 'A description long enough to sit inside the snippet range, well past fifty.' }),
  element('link', { rel: 'canonical', href: 'https://acme.example/' }),
]);
const page = (body: readonly Child[], head: RenderedElement = GOOD_HEAD, lang = 'en') => ({
  file: 'src/pages/index.astro',
  route: '/',
  root: element('html', lang === '' ? {} : { lang }, [head, element('body', {}, body)]),
});
const checks = (input: ReturnType<typeof page>) => auditRenderedPage(input, {}).findings.map((finding) => finding.check);

test('a good page renders no findings', () => {
  assert.deepEqual(checks(page([element('h1', {}, ['Hi']), element('a', { href: '/a' }, ['About us'])])), []);
});

test('the document checks read the final head', () => {
  const short = element('head', {}, [
    element('title', {}, ['T']),
    element('meta', { name: 'description', content: 'Short' }),
    element('link', { rel: 'canonical', href: '/' }),
  ]);
  assert.ok(checks(page([element('h1', {}, ['x'])], short)).includes('description-short'));
  const wrong = element('head', {}, [
    element('title', {}, ['T']),
    element('meta', { name: 'description', content: 'x'.repeat(80) }),
    element('link', { rel: 'canonical', href: 'https://acme.example/other' }),
  ]);
  assert.ok(checks(page([element('h1', {}, ['x'])], wrong)).includes('canonical'));
  // A missing language, title or description and a noindex are Lighthouse CI's audits now.
  const robots = element('head', {}, [element('link', { rel: 'canonical', href: '/' }), element('meta', { name: 'robots', content: 'noindex' })]);
  assert.deepEqual(checks(page([element('h1', {}, ['x'])], robots, '')), []);
});

test('the outline runs across the whole page', () => {
  assert.ok(checks(page([element('h2', {}, ['x'])])).includes('h1-count'), 'no h1');
  assert.ok(checks(page([element('h1', {}, ['a']), element('h1', {}, ['b'])])).includes('h1-count'), 'two h1');
  assert.deepEqual(checks(page([element('h1', {}, ['a']), element('div', {}, [element('h3', {}, ['b'])])])), [], 'a skipped level is Lighthouse’s');
});

test('ids collide across files, and the finding is located by its marker', () => {
  const source = { file: 'src/components/Card.astro', path: [0, 1] };
  const result = auditRenderedPage(page([element('h1', {}, ['x']), element('p', { id: 'a' }, ['1']), element('p', { id: 'a' }, ['2'], { source })]), {});
  const duplicate = result.findings.find((finding) => finding.check === 'duplicate-id');
  assert.equal(duplicate?.file, 'src/components/Card.astro');
  assert.equal(duplicate?.fileKind, 'component');
  assert.deepEqual(duplicate?.element?.path, [0, 1]);
  assert.deepEqual(duplicate?.routes, ['/'], 'a component finding names the routes it shows on');
  assert.equal(result.title, 'Home');
});

test('markers name the page or a component file and a structural path', () => {
  assert.deepEqual(parseMarker('avb-s:n0.2.1', 'src/pages/index.astro'), { file: 'src/pages/index.astro', path: [0, 2, 1] });
  assert.deepEqual(parseMarker('avb-s:src/components/Card.astro|n1', 'src/pages/index.astro'), { file: 'src/components/Card.astro', path: [1] });
  assert.equal(parseMarker('avb-e:n0', 'src/pages/index.astro'), undefined);
  assert.equal(parseMarker('avb-s:layout', 'src/pages/index.astro'), undefined);
  assert.deepEqual(parseMarker('avb-s:0.3', 'src/pages/index.astro'), { file: 'src/pages/index.astro', path: [0, 3] }, 'the dev server’s bare form');
  assert.deepEqual(parseMarker('avb-s:src/components/Card.astro|2', 'src/pages/index.astro'), { file: 'src/components/Card.astro', path: [2] });
  assert.equal(parseMarker('avb-s:|n0', 'src/pages/index.astro'), undefined);
  assert.equal(renderedText(element('p', {}, ['a ', element('script', {}, ['x']), element('b', {}, ['b'])])), 'a b');
});

test('site checks: sitemap, robots, structured data and duplicates', () => {
  const pages = [
    { file: 'src/pages/index.astro', route: '/', title: 'Acme', description: 'Same' },
    { file: 'src/pages/about.astro', route: '/about', title: 'Acme', description: 'Same' },
    { file: 'src/pages/blog.astro', route: '/blog', title: 'Blog', description: undefined },
  ];
  const found = auditSite({
    astroConfig: { file: 'astro.config.mjs' },
    sitemap: false,
    robots: false,
    pages,
    summaries: [{ head: true, structuredData: false }],
    launch: undefined,
  });
  const names = found.map((finding) => finding.check).sort();
  assert.deepEqual(names, ['description-duplicate', 'description-duplicate', 'robots', 'sitemap', 'structured-data', 'title-duplicate', 'title-duplicate']);
  const clean = auditSite({
    astroConfig: { file: 'astro.config.mjs' },
    sitemap: true,
    robots: true,
    pages: pages.map((entry, index) => ({ ...entry, title: `T${index}`, description: `D${index}` })),
    summaries: [{ head: true, structuredData: true }],
    launch: undefined,
  });
  assert.deepEqual(clean, []);
});

test('the rendered pages are the truth for structured data, and config integrations count as made', () => {
  const pages = [{ file: 'src/pages/index.astro', route: '/', title: 'A', description: 'B', structuredData: true }];
  assert.deepEqual(
    auditSite({ astroConfig: undefined, sitemap: true, robots: true, pages, summaries: [{ head: true, structuredData: false }], launch: undefined }),
    [],
    'a rendered ld+json counts over the source',
  );
  assert.equal(configMakes("integrations: [sitemap()], import sitemap from '@astrojs/sitemap'", 'sitemap'), true);
  assert.equal(configMakes("import robotsTxt from 'astro-robots-txt'", 'robots'), true);
  assert.equal(configMakes('export default {}', 'robots'), false);
  assert.ok(SITE_FILE_ENDPOINTS.robots.includes('src/pages/robots.txt.ts'));
});

test('what moved to Lighthouse CI and ESLint is no rendered finding', () => {
  const body = [
    element('h1', {}, ['Lorem ipsum dolor sit amet']),
    element('h3', {}, ['Skipped']),
    element('a', { href: '/' }, [element('span', { 'aria-hidden': 'true' }, ['→'])]),
    element('a', { href: '/about' }, ['Click here']),
    element('button'),
    element('img', { src: 'https://placehold.co/600x400', alt: 'Hero' }),
  ];
  assert.deepEqual(checks(page(body, element('head', {}, [element('link', { rel: 'canonical', href: '/' })]), '')), []);
});

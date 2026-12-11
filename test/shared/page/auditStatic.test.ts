// Goal: every static audit check that stayed built in (the rest are the project's own ESLint, Stylelint and Lighthouse
// CI audits now, docs/lint-audits.md) flags exactly the markup it is about, leaves
// alone the markup that is fine or that only the render can judge (expressions,
// spreads, components, slots), and every deterministic fix plans the edit the
// rule names, with a before and after preview.
// Method: parse real .astro sources with the editor's own parser (located, so
// lines are known), run `auditFile` against fixed facts, and for each check pin
// a positive fixture, a negative one, and the negative made invalid by one
// change; then pin each fix's patch and preview, and the bounds and helpers. The markup of every check that moved is
// pinned too: it is no built-in finding any more.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePage } from '#dist/electron/parse/astroParser.js';
import { parsePageResult } from '#dist/shared/page/pageNode.js';
import { auditFile, markedDecorative, routeExists, type AuditFacts } from '#dist/shared/page/auditStatic.js';
import { AUDIT_CHECK_IDS, type AuditFinding } from '#dist/shared/page/auditFindings.js';

const facts = (over: { readonly routes?: AuditFacts['routes'] } = {}): AuditFacts => ({
  routes: ['/', '/about', '/blog/[slug]', '/docs/[...path]'],
  publicFiles: new Map([
    ['/hero.png', 2_000],
    ['/big.jpg', 900 * 1024],
    ['/files/guide.pdf', 10],
  ]),
  ...over,
});

function audit(
  source: string,
  options: { readonly kind?: 'page' | 'component' | 'layout'; readonly route?: string | undefined; readonly facts?: AuditFacts } = {},
) {
  const parsed = parsePageResult(parsePage(source, { locs: true }));
  assert.ok(parsed.editable, 'the fixture parses');
  const frontmatter = /^---\n([\s\S]*?)\n---/.exec(source)?.[1] ?? '';
  return auditFile(
    {
      file: 'src/pages/index.astro',
      kind: options.kind ?? 'page',
      nodes: parsed.model.nodes,
      imports: parsed.model.imports,
      frontmatter,
      source,
      route: 'route' in options ? options.route : '/',
    },
    options.facts ?? facts(),
  );
}

const checks = (source: string, options?: Parameters<typeof audit>[1]) => audit(source, options).findings.map((finding): string => finding.check);
const only = (source: string, check: string, options?: Parameters<typeof audit>[1]): AuditFinding => {
  const found = audit(source, options).findings.filter((finding) => finding.check === check);
  assert.equal(found.length, 1, `exactly one ${check} in ${source}`);
  const [first] = found;
  assert.ok(first !== undefined);
  return first;
};

// [check, flagged, fine, fine made invalid by one change]
const CASES: readonly (readonly [string, string, string, string])[] = [
  [
    'img-decorative',
    '<img src="/x.png" role="presentation" alt="Swirl">',
    '<img src="/x.png" role="presentation" alt="">',
    '<img src="/x.png" role="presentation" alt="x">',
  ],
  ['h1-count', '<h1>A</h1><h1>B</h1>', '<h1>A</h1><h2>B</h2>', '<h1>A</h1><h2>B</h2><h1>C</h1>'],
  ['duplicate-id', '<p id="a">1</p><p id="a">2</p>', '<p id="a">1</p><p id="b">2</p>', '<p id="a">1</p><p id="b">2</p><p id="b">3</p>'],
  [
    'video-autoplay',
    '<video src="/v.mp4" autoplay></video>',
    '<video src="/v.mp4" autoplay muted controls></video>',
    '<video src="/v.mp4" autoplay muted></video>',
  ],
  ['link-broken', '<a href="/missing">Missing page</a>', '<a href="/blog/first-post">First post</a>', '<a href="/blog/first-post/extra">First post</a>'],
  [
    'link-noopener',
    '<a href="https://example.com" target="_blank">Example site</a>',
    '<a href="https://example.com" target="_blank" rel="noopener">Example site</a>',
    '<a href="https://example.com" target="_blank" rel="external">Example site</a>',
  ],
  [
    'description-short',
    '<html lang="en"><head><title>Home</title><meta name="description" content="Too short"></head></html>',
    '<html lang="en"><head><title>Home</title><meta name="description" content="A description that is long enough to sit inside the snippet range."></head></html>',
    '<html lang="en"><head><title>Home</title><meta name="description" content="Now too short again"></head></html>',
  ],
  [
    'description-long',
    `<html lang="en"><head><title>Home</title><meta name="description" content="${'Long '.repeat(40)}"></head></html>`,
    '<html lang="en"><head><title>Home</title><meta name="description" content="A description that is long enough to sit inside the snippet range."></head></html>',
    `<html lang="en"><head><title>Home</title><meta name="description" content="${'Longer '.repeat(30)}"></head></html>`,
  ],
  [
    'canonical',
    '<html lang="en"><head><title>T</title></head></html>',
    '<html lang="en"><head><title>T</title><link rel="canonical" href="https://a.example/"></head></html>',
    '<html lang="en"><head><title>T</title><link rel="stylesheet" href="https://a.example/"></head></html>',
  ],
  [
    'social-tags',
    '<html lang="en"><head><title>T</title></head></html>',
    '<html lang="en"><head><title>T</title><meta property="og:title" content="T"><meta property="og:description" content="D"><meta property="og:image" content="/i.png"><meta name="twitter:card" content="summary"></head></html>',
    '<html lang="en"><head><title>T</title><meta property="og:title" content="T"><meta property="og:description" content="D"><meta property="og:image" content="/i.png"></head></html>',
  ],
];

for (const [check, flagged, fine, broken] of CASES) {
  test(`${check}: flags the bad shape, passes the good one, and flags it once it breaks`, () => {
    assert.ok(checks(flagged).includes(check), `flagged: ${flagged}`);
    assert.ok(!checks(fine).includes(check), `fine: ${fine}`);
    assert.ok(checks(broken).includes(check), `broken: ${broken}`);
  });
}

test('what only the render knows is never flagged statically', () => {
  for (const source of [
    '<img src="/x.png" {...rest}>',
    '<img src="/x.png" alt={alt}>',
    '<a href="/about">{label}</a>',
    '<a href="/about"><Icon /></a>',
    '<a href="/about"><slot /></a>',
    '<button aria-label={label}></button>',
    '<input type="text" id={id}>',
    '<input type="hidden" name="token">',
    '<html lang={lang}></html>',
    '<a href={url}>Go somewhere useful</a>',
  ]) {
    const found = checks(source).filter((check) => ['img-decorative', 'link-broken'].includes(check));
    assert.deepEqual(found, [], source);
  }
  // A head that renders a component may write any of its tags.
  const head = checks('<html lang="en"><head><BaseHead /></head></html>');
  for (const check of ['canonical', 'social-tags']) {
    assert.ok(!head.includes(check), check);
  }
});

test('findings carry the element’s path, tag and line', () => {
  const finding = only('<div>\n  <p>x</p>\n  <a href="/missing">Gone</a>\n</div>', 'link-broken');
  assert.equal(finding.element?.tag, 'a');
  assert.equal(finding.element?.line, 3);
  assert.equal(finding.file, 'src/pages/index.astro');
  assert.equal(finding.source, 'static');
  assert.ok(finding.id.startsWith('link-broken|src/pages/index.astro|'));
  assert.equal(finding.fix, undefined, 'where a link should go is never guessed');
});

test('duplicate ids are renamed only when nothing points at them', () => {
  const renamed = only('<p id="a">1</p><p id="a">2</p><p id="a-2">3</p>', 'duplicate-id');
  assert.equal(renamed.fix?.label, 'Rename to "a-3"', 'the rename skips ids the file already holds');
  const referenced = only('<label for="a">A</label><input id="a" type="text"><input id="a" type="text">', 'duplicate-id');
  assert.equal(referenced.fix, undefined);
  assert.match(only('{items.map((item) => <li id="row">{item}</li>)}', 'duplicate-id').detail, /loop/);
});

test('autoplay gets muted and controls; a decorative image gets alt=""; new tabs get noopener', () => {
  assert.equal(only('<video src="/v.mp4" autoplay></video>', 'video-autoplay').fix?.after, '<video src="/v.mp4" autoplay muted controls>');
  assert.equal(only('<img src="/x.png" role="presentation" alt="Swirl">', 'img-decorative').fix?.after, '<img src="/x.png" role="presentation" alt="">');
  assert.equal(markedDecorative({ class: { type: 'string', value: 'hero decorative' } }), true);
  assert.equal(markedDecorative({ class: { type: 'string', value: 'hero' } }), false);
  assert.equal(
    only('<a href="https://x.example" target="_blank" rel="external">X site</a>', 'link-noopener').fix?.after,
    '<a href="https://x.example" target="_blank" rel="external noopener">',
  );
  assert.equal(only('<html lang="en"><head><title>T</title></head></html>', 'canonical').fix?.label, 'Add canonical link');
});

test('internal links match static routes, dynamic segments, rest parameters and public files', () => {
  assert.equal(routeExists('/', ['/']), true);
  assert.equal(routeExists('/blog/a', ['/blog/[slug]']), true);
  assert.equal(routeExists('/blog/a/b', ['/blog/[slug]']), false);
  assert.equal(routeExists('/docs/a/b/c', ['/docs/[...path]']), true);
  assert.equal(routeExists('/about/', ['/about']), true);
  assert.ok(!checks('<a href="/files/guide.pdf">The guide</a>').includes('link-broken'));
  assert.ok(!checks('<a href="/missing">Missing</a>', { facts: facts({ routes: [] }) }).includes('link-broken'), 'no routes known: nothing is judged');
});

test('the summary notes heads and structured data', () => {
  const summary = audit('<html lang="en"><head><title>T</title><script type="application/ld+json">{}</script></head></html>').summary;
  assert.deepEqual(summary, { structuredData: true, head: true });
});

test('the markup of every check that moved to the lint audits is no built-in finding', () => {
  // ESLint (eslint-plugin-astro's jsx-a11y rules, No placeholder text or images), Stylelint and Lighthouse CI judge these now.
  const moved = [
    '<img src="/x.png">',
    '<a href="/about"></a>',
    '<a href="/about">Click here</a>',
    '<button></button>',
    '<button><svg viewBox="0 0 1 1"></svg></button>',
    '<input type="text" name="q">',
    '<h2>A</h2><h4>B</h4>',
    '<html><body></body></html>',
    '<div role="buton">x</div>',
    '<a href="/" aria-hidden="true">Home</a>',
    '<div tabindex="3">x</div>',
    '<iframe src="https://www.youtube.com/embed/x"></iframe>',
    '<img src="/hero.png" alt="Hero">',
    '<img src="/big.jpg" alt="Big" width="1" height="1">',
    '<html lang="en"><head><link rel="canonical" href="/"><meta name="robots" content="noindex"></head></html>',
    '<p>Lorem ipsum dolor sit amet</p><h2>Heading</h2><img src="https://placehold.co/600x400" alt="x">',
    '<div style="padding: 13px; color: #fff">x</div><style is:global>@layer a { .a { margin: 12px; color: red; } }</style>',
    `---\nimport { Image } from 'astro:assets';\n---\n<Image src={hero} />`,
  ];
  for (const source of moved) {
    const found = checks(source).filter((check) => !['canonical', 'social-tags', 'description-short'].includes(check));
    assert.deepEqual(found, [], source);
  }
  for (const id of ['img-alt', 'link-name', 'html-lang', 'contrast', 'placeholder-text', 'token-value', 'perf-lcp']) {
    assert.equal(
      AUDIT_CHECK_IDS.some((known) => known === id),
      false,
      `${id} is no built-in check`,
    );
  }
});

test('a page of any size is audited whole: every finding past the old per-file and element bounds is listed', () => {
  const images = '<video autoplay src="/a.mp4"></video>'.repeat(1_500);
  const filler = '<p>text</p>'.repeat(25_000);
  const found = audit(`<main>${filler}${images}</main>`).findings.filter((finding) => finding.check === 'video-autoplay');
  assert.equal(found.length, 1_500);
  assert.equal(new Set(found.map((finding) => finding.id)).size, 1_500);
});

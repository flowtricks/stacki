// Goal: the built-in checks that stayed after the raw-value, color, unit and placeholder checks moved to the project's
// own Stylelint and ESLint (docs/lint-audits.md, "Built-in checks that moved"): a scoped or unlayered <style> is flagged
// and never fixed, a style block's raw values are no longer the built-in's to judge, the launch checklist reports a
// missing favicon, 404 page and analytics, and a speed measurement parses at the boundary, scores, and leaves only the
// one finding Lighthouse 13 has no audit for: an offscreen image that loads eagerly.
// Method: run the static pass on small .astro sources, the site pass on launch facts, and the performance boundary on a
// canned report, each with a passing and a failing case.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditFile } from '#dist/shared/page/auditStatic.js';
import { auditSite } from '#dist/shared/page/auditSite.js';
import { parseMeasurement, performanceFindings, performanceScore } from '#dist/shared/page/auditPerformance.js';
import { parsePage } from '#dist/electron/parse/astroParser.js';
import { parsePageResult } from '#dist/shared/page/pageNode.js';

function audit(source: string, kind: 'page' | 'component' = 'component') {
  const parsed = parsePageResult(parsePage(source, { locs: true }));
  assert.ok(parsed.editable);
  return auditFile(
    { file: 'src/components/Card.astro', kind, nodes: parsed.model.nodes, imports: parsed.model.imports, frontmatter: '', source, route: undefined },
    { routes: ['/'], publicFiles: new Map() },
  ).findings;
}

test('style blocks: scoped and unlayered blocks are flagged, never fixed; their raw values are left to Stylelint', () => {
  const scoped = audit('<div>x</div><style>.a { color: red; }</style>');
  assert.equal(scoped.find((finding) => finding.check === 'style-global')?.fix, undefined, 'scoping is the person’s call');
  const global = audit('<style is:global>.a { padding: 1rem; color: #121212; }</style>');
  assert.deepEqual(
    global.map((finding) => finding.check),
    ['style-layer'],
    'a raw size or color is no built-in finding any more',
  );
  assert.deepEqual(audit('<div style="padding: 13px; color: #fff">x</div>'), [], 'an inline style is Stylelint’s too');
  assert.ok(!audit('<style is:global>@layer base { .a { color: var(--color-ink); } }</style>').some((finding) => finding.check.startsWith('style-')));
  // BaseHead's own block in my-site: inline, and only the layer order.
  assert.ok(
    !audit('<style is:inline>@layer base, patterns, components, utilities;</style>').some((finding) => finding.check.startsWith('style-')),
    'is:inline is global; a layer order statement is layered',
  );
  assert.ok(audit('<style is:inline>.a { color: red; }</style>').some((finding) => finding.check === 'style-layer'));
  for (const parent of ['noscript', 'template', 'svg']) {
    assert.ok(
      !audit(`<${parent}><style>.a { display: none; }</style></${parent}>`).some((finding) => finding.check.startsWith('style-')),
      `a <style> in <${parent}> is its own`,
    );
  }
});

test('markup the lint audits cover is no built-in finding; what they cannot see still is', () => {
  // Missing alt, an unnamed link, a bad role, a positive tabindex, an untitled frame, placeholder copy and images: ESLint's now.
  const moved = audit(
    '<img src="/a.png"><a href="/"></a><div role="buton">x</div><div tabindex="3">x</div><iframe src="https://example.com"></iframe>' +
      '<p>Lorem ipsum dolor sit amet</p><img src="https://placehold.co/600x400" alt="x">',
  );
  assert.deepEqual(moved, []);
  // An image marked decorative that still has alt text has no lint rule, so it stays built in, with its fix.
  const decorative = audit('<img src="/a.png" alt="A line" role="presentation">');
  assert.deepEqual(
    decorative.map((finding) => [finding.check, finding.fix?.label]),
    [['img-decorative', 'Set alt=""']],
  );
  // A second h1 in one file, and an id a loop repeats: no lint rule counts across a file or a loop.
  assert.deepEqual(
    audit('<h1>a</h1><h1>b</h1>').map((finding) => finding.check),
    ['h1-count'],
  );
  assert.deepEqual(
    audit('<ul>{items.map((item) => <li id="row">{item}</li>)}</ul>').map((finding) => finding.check),
    ['duplicate-id'],
  );
});

test('the launch checklist reports a missing favicon, 404 page and analytics', () => {
  const launch = (over: Record<string, unknown>) =>
    auditSite({
      astroConfig: undefined,
      sitemap: true,
      robots: true,
      pages: [],
      summaries: [],
      launch: { favicon: true, notFound: true, analytics: true, headFile: 'src/layouts/Base.astro', ...over },
    }).map((finding) => finding.check);
  assert.deepEqual(launch({}), []);
  assert.deepEqual(launch({ favicon: false, notFound: false, analytics: false }), ['launch-favicon', 'launch-404', 'launch-analytics']);
});

const REPORT = {
  lcpMs: 3_200,
  lcpElement: { tag: 'IMG', marker: 'avb-s:0.1', label: '/hero.jpg' },
  cls: 0.18,
  shifts: [{ tag: 'DIV', marker: 'avb-s:src/components/Banner.astro|0', label: '' }],
  tbtMs: 350,
  transferBytes: 3_500_000,
  requests: 80,
  blocking: ['http://localhost:4321/styles.css'],
  thirdParty: ['https://www.googletagmanager.com/gtag/js'],
  images: [
    {
      element: { tag: 'IMG', marker: 'avb-s:0.1', label: '' },
      url: 'http://localhost:4321/hero.jpg',
      naturalWidth: 4000,
      naturalHeight: 3000,
      displayWidth: 600,
      displayHeight: 450,
      belowFold: false,
      loading: '',
      fetchPriority: '',
    },
    {
      element: { tag: 'IMG', marker: 'avb-s:src/components/Gallery.astro|0.5', label: '' },
      url: 'http://localhost:4321/a.webp',
      naturalWidth: 600,
      naturalHeight: 400,
      displayWidth: 600,
      displayHeight: 400,
      belowFold: true,
      loading: '',
      fetchPriority: '',
    },
  ],
  fontsWithoutDisplay: ['Inter'],
  devicePixelRatio: 1,
};

test('a measurement parses at the boundary and scores; only an eager offscreen image is a finding, with its fix', () => {
  const measurement = parseMeasurement(REPORT);
  assert.equal(performanceScore(measurement), 100 - 15 - 10 - 10 - 5);
  const findings = performanceFindings(measurement, { file: 'src/pages/index.astro', route: '/' });
  // Largest paint, layout shift, blocking time, weight, render-blocking, third parties, font-display, image size, format and
  // priority are Lighthouse CI's audits now.
  assert.deepEqual(
    findings.map((finding) => finding.check),
    ['perf-lazy'],
  );
  const [lazy] = findings;
  assert.equal(lazy?.file, 'src/components/Gallery.astro', 'located by the dev server’s marker');
  assert.deepEqual(lazy?.fix?.edits, [{ tag: 'attributes', path: [0, 5], expect: 'img', patch: { loading: { type: 'string', value: 'lazy' } } }]);
  assert.equal(performanceScore({ lcpMs: 1_000, cls: 0, tbtMs: 0, transferBytes: 0, requests: 1 }), 100);
  assert.throws(() => parseMeasurement({ ...REPORT, cls: -1 }), /cls/);
  assert.throws(() => parseMeasurement({ ...REPORT, images: 'x' }), /images: expected an array/);
  assert.throws(() => parseMeasurement(undefined), /expected an object/);
  assert.equal(parseMeasurement({ ...REPORT, images: Array.from({ length: 5_000 }, () => REPORT.images[0]) }).images.length, 5_000, 'every image of the page');
  const long = 'x'.repeat(10_000);
  assert.deepEqual(parseMeasurement({ ...REPORT, blocking: Array.from({ length: 2_000 }, () => long) }).blocking.at(-1), long, 'whole, however long');
});

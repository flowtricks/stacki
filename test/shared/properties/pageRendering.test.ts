// Goal: the rendering contract shared by Desktop and Studio parses only what it promises, and offers a page only the
// modes it can take, with the reason for each it cannot.
// Methodology: known-good and known-bad values for each parser; every branch of renderingChoices (Markdown, code,
// dynamic with and without getStaticPaths, each adapter state) including a page whose current mode would be refused;
// and the host-to-adapter table, unknown hosts included.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ADAPTER_PACKAGE_NAMES,
  ADAPTER_PACKAGES,
  adapterForHost,
  parsePageRendering,
  parseProjectRendering,
  parseRenderingAdapter,
  parseRenderingMode,
  projectDefaultMode,
  renderingChoices,
} from '#dist/shared/properties/pageRendering.js';
import { parseAdapterPlan } from '#dist/shared/properties/adapterPlan.js';

test('rendering parsers accept their values and refuse everything else', () => {
  assert.equal(parsePageRendering('unknown'), 'unknown');
  assert.equal(parseRenderingMode('server'), 'server');
  assert.throws(() => parseRenderingMode('unknown'), /static or server/);
  for (const bad of ['', 'hybrid', 'SERVER', 1, undefined, {}]) {
    assert.throws(() => parsePageRendering(bad));
  }
  assert.deepEqual(parseProjectRendering({ output: 'server', adapter: 'present' }), { output: 'server', adapter: 'present' });
  assert.throws(() => parseProjectRendering({ output: 'hybrid', adapter: 'none' }), /output/);
  assert.throws(() => parseProjectRendering({ output: 'static', adapter: true }), /adapter/);
  assert.throws(() => parseProjectRendering('static'));
  assert.equal(parseRenderingAdapter('node'), 'node');
  assert.throws(() => parseRenderingAdapter('deno'), /unknown adapter/);
});

test('a project default follows output, and code decides nothing', () => {
  assert.equal(projectDefaultMode({ output: 'static', adapter: 'none' }), 'static');
  assert.equal(projectDefaultMode({ output: 'server', adapter: 'present' }), 'server');
  assert.equal(projectDefaultMode({ output: 'code', adapter: 'code' }), undefined);
});

const withAdapter = { output: 'static', adapter: 'present' } as const;

test('choices: an ordinary page in a site with an adapter can take either mode', () => {
  const choices = renderingChoices({ name: 'about.astro', rendering: 'static', hasStaticPaths: false }, withAdapter);
  assert.deepEqual(choices, { current: 'static', static: { kind: 'ready' }, server: { kind: 'ready' } });
});

test('choices: without an adapter, each visit first offers to add one; an adapter set by code is refused', () => {
  const none = renderingChoices({ name: 'about.astro', rendering: 'static', hasStaticPaths: false }, { output: 'static', adapter: 'none' });
  assert.deepEqual(none.server, { kind: 'needs-adapter' });
  const code = renderingChoices({ name: 'about.astro', rendering: 'static', hasStaticPaths: false }, { output: 'static', adapter: 'code' });
  assert.deepEqual(code.server, { kind: 'refused', reason: 'adapter-code' });
});

test('choices: a dynamic page is built once only with getStaticPaths, but its current mode is never refused', () => {
  const missing = renderingChoices({ name: 'blog/[slug].astro', rendering: 'server', hasStaticPaths: false }, withAdapter);
  assert.deepEqual(missing.static, { kind: 'refused', reason: 'needs-paths' });
  const listed = renderingChoices({ name: 'blog/[slug].astro', rendering: 'server', hasStaticPaths: true }, withAdapter);
  assert.deepEqual(listed.static, { kind: 'ready' });
  const current = renderingChoices({ name: 'blog/[slug].astro', rendering: 'static', hasStaticPaths: false }, { output: 'static', adapter: 'none' });
  assert.deepEqual(current.static, { kind: 'ready' });
});

test('choices: Markdown pages and pages set in code are read-only', () => {
  const markdown = renderingChoices({ name: 'post.md', rendering: 'static', hasStaticPaths: false }, withAdapter);
  assert.deepEqual(markdown.static, { kind: 'refused', reason: 'not-astro' });
  assert.deepEqual(markdown.server, { kind: 'refused', reason: 'not-astro' });
  const code = renderingChoices({ name: 'about.astro', rendering: 'unknown', hasStaticPaths: false }, withAdapter);
  assert.deepEqual(code.server, { kind: 'refused', reason: 'code' });
});

test('choices: a page is named', () => {
  assert.throws(() => renderingChoices({ name: '', rendering: 'static', hasStaticPaths: false }, withAdapter), /A page is named/);
});

test('each known host gets its own adapter, and only adapters are installable', () => {
  assert.equal(adapterForHost('netlify'), 'netlify');
  assert.equal(adapterForHost('vercel'), 'vercel');
  assert.equal(adapterForHost('cloudflare'), 'cloudflare');
  assert.equal(adapterForHost('cloudflare-workers'), 'cloudflare');
  assert.equal(adapterForHost('none'), undefined);
  assert.equal(adapterForHost(undefined), undefined);
  assert.deepEqual([...ADAPTER_PACKAGE_NAMES].sort(), ['@astrojs/cloudflare', '@astrojs/netlify', '@astrojs/node', '@astrojs/vercel']);
  for (const adapter of Object.values(ADAPTER_PACKAGES)) {
    assert.ok(adapter.call.startsWith(adapter.binding + '('), `${adapter.packageName}: the call uses its binding`);
  }
});

const goodPlan = {
  adapter: 'node',
  fromHost: false,
  packageName: '@astrojs/node',
  files: [{ file: 'astro.config.mjs', before: 'a', after: 'b' }],
};

test('adapter plan: a known-good plan passes; each bad shape fails', () => {
  assert.deepEqual(parseAdapterPlan(goodPlan), goodPlan);
  const bad = [
    { ...goodPlan, packageName: '@astrojs/netlify' },
    { ...goodPlan, adapter: 'deno' },
    { ...goodPlan, files: [] },
    { ...goodPlan, files: [goodPlan.files[0], goodPlan.files[0], goodPlan.files[0]] },
    { ...goodPlan, files: [{ file: '../astro.config.mjs', before: 'a', after: 'b' }] },
    { ...goodPlan, files: [{ file: '/etc/passwd', before: 'a', after: 'b' }] },
    { ...goodPlan, files: [{ file: 'src\\pages\\a.astro', before: 'a', after: 'b' }] },
    { ...goodPlan, files: [{ file: 'astro.config.mjs', before: 'same', after: 'same' }] },
    { ...goodPlan, fromHost: 'yes' },
  ];
  for (const plan of bad) {
    assert.throws(() => parseAdapterPlan(plan));
  }
});

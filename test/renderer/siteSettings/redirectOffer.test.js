// Goal: after a page is renamed or deleted in Page settings, Stacki offers (never forces) a redirect from the old
// address: a rename always offers one from the old route to the new; a deletion offers one only when links point
// at the page; the homepage, duplicates and dynamic routes offer none. Taking the offer hands the addresses to the
// Redirects screen once and asks Settings to open there.
// Method: the real modules (src/app/shell/redirectOffer.ts and the draft store it hands to), bundled for Node with
// esbuild; the toast is caught through the app's own toast subscription and its action run as a click would.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const esbuild = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

function load() {
  const entry = `
    export { redirectFor, offerRedirect } from ${JSON.stringify(repoPath('src/app/shell/redirectOffer.ts'))};
    export { takeRedirectDraft } from ${JSON.stringify(repoPath('src/lib/redirectDraft.ts'))};
    export { subscribeErrorToasts } from ${JSON.stringify(repoPath('src/ui/errorNotices.ts'))};
    export { takeSettingsRequest } from ${JSON.stringify(repoPath('src/lib/settingsSections.ts'))};
  `;
  const { outputFiles } = esbuild.buildSync({
    stdin: { contents: entry, resolveDir: repoPath('.'), loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', 'react-dom'],
    write: false,
    logLevel: 'silent',
  });
  const bundled = outputFiles[0];
  assert.ok(bundled);
  const module = { exports: {} };
  new Function('require', 'module', 'exports', bundled.text)(createRequire(repoPath('node_modules/.stacki-test/redirect-offer.cjs')), module, module.exports);
  return module.exports;
}

const offer = load();
const summary = (links) => ({ summary: { files: 0, links, moves: [], reviews: [], reviewsMore: 0 } });

test('a rename offers a redirect from the old route to the new; a deletion only when links point at the page', () => {
  assert.deepEqual(offer.redirectFor({ kind: 'rename', from: 'about.astro', to: 'company/about.astro' }, summary(0)), { from: '/about', to: '/company/about' });
  assert.deepEqual(offer.redirectFor({ kind: 'rename', from: 'blog/index.astro', to: 'news/index.astro' }, summary(3)), { from: '/blog', to: '/news' });
  assert.deepEqual(offer.redirectFor({ kind: 'remove', page: 'pricing.astro' }, summary(2)), { from: '/pricing', to: undefined });
  assert.equal(offer.redirectFor({ kind: 'remove', page: 'pricing.astro' }, summary(0)), undefined, 'nothing links to it: no offer');
  assert.equal(offer.redirectFor({ kind: 'rename', from: 'blog/[slug].astro', to: 'news/[slug].astro' }, summary(1)), undefined, 'a dynamic route');
  assert.equal(offer.redirectFor({ kind: 'remove', page: 'index.astro' }, summary(5)), undefined, 'the homepage');
  assert.equal(offer.redirectFor({ kind: 'duplicate', page: 'about.astro' }, summary(0)), undefined);
  assert.equal(offer.redirectFor({ kind: 'home', page: 'about.astro' }, summary(0)), undefined);
});

test('taking the offer hands the addresses to Redirects once and opens Settings there', async () => {
  const toasts = [];
  const stop = offer.subscribeErrorToasts(
    (notice) => toasts.push(notice),
    () => undefined,
  );
  let opened = 0;
  const translate = (key, values) => `${key} ${JSON.stringify(values ?? {})}`;
  offer.offerRedirect({ from: '/about', to: '/company/about' }, translate, () => {
    opened += 1;
  });
  stop();
  assert.equal(toasts.length, 1);
  const [toast] = toasts;
  assert.equal(toast.kind, 'info', 'an offer, not an error');
  assert.match(toast.message, /redirects\.offer\.renamed/);
  assert.equal(toast.recovery.length, 1);
  assert.equal(offer.takeRedirectDraft(), undefined, 'nothing is handed over until the action is taken');
  await toast.recovery[0].run();
  assert.equal(opened, 1);
  assert.equal(offer.takeSettingsRequest(), 'redirects');
  assert.deepEqual(offer.takeRedirectDraft(), { from: '/about', to: '/company/about' });
  assert.equal(offer.takeRedirectDraft(), undefined, 'taken once');
});

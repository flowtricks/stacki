// Goal: a canvas page asked for at the component preview route (`/__avb/preview?defaults=<id>`) renders on the canvas
// route, whose glob reaches canvas pages only, so the canvas carries its own components' styles and not every
// component's; every other request passes untouched, and every host writes the route's page.
// Method: the pure rewrite over known-good and known-bad addresses, the middleware on request objects, the generated
// page's text, and the support files a host writes beside the preview route's page.
const test = require('node:test');
const assert = require('node:assert/strict');
const { CANVAS_ROUTE_FILE, canvasRouteMiddleware, canvasRouteRewrite, renderComponentCanvasPage } = require('#dist/electron/previewServer/canvasRoute.js');
const { previewSupportFiles, renderComponentPreviewPage } = require('#dist/electron/previewServer/componentPreview.js');

const ID = '12345678-1234-1234-1234-123456789abc';

test('a canvas page request is handed to the canvas route, its query kept', () => {
  assert.equal(canvasRouteRewrite(`/__avb/preview?defaults=${ID}`), `/__avb/canvas?defaults=${ID}`);
  assert.equal(canvasRouteRewrite(`/__avb/preview/?defaults=${ID}`), `/__avb/canvas/?defaults=${ID}`);
  assert.equal(canvasRouteRewrite(`/__avb/preview?defaults=${ID}&t=1`), `/__avb/canvas?defaults=${ID}&t=1`);
});

test('everything else passes untouched', () => {
  for (const url of [
    undefined,
    '/',
    '/__avb/preview',
    '/__avb/preview?c=Button&p=src%2Fcomponents%2FButton.astro&layout=snapshot',
    '/__avb/preview?defaults=not-a-uuid',
    `/__avb/previewx?defaults=${ID}`,
    `/about?defaults=${ID}`,
    `/__avb/preview?defaults=${ID}`.padEnd(2049, 'x'),
  ]) {
    assert.equal(canvasRouteRewrite(url), undefined, String(url));
  }
});

test('the middleware rewrites in place and always calls next', () => {
  const request = { url: `/__avb/preview?defaults=${ID}` };
  let called = 0;
  canvasRouteMiddleware(request, {}, () => (called += 1));
  assert.equal(request.url, `/__avb/canvas?defaults=${ID}`);
  const other = { url: '/about' };
  canvasRouteMiddleware(other, {}, () => (called += 1));
  assert.equal(other.url, '/about');
  assert.equal(called, 2);
});

// Cloudflare's Vite plugin puts originalUrl back into url before it renders.
test('the rewrite holds for a handler that goes back to the original address', () => {
  const asked = `/__avb/preview?defaults=${ID}`;
  const request = { url: asked, originalUrl: asked };
  canvasRouteMiddleware(request, {}, () => {});
  assert.equal(request.originalUrl, `/__avb/canvas?defaults=${ID}`);
  const other = { url: '/about', originalUrl: '/about' };
  canvasRouteMiddleware(other, {}, () => {});
  assert.equal(other.originalUrl, '/about');
});

test('the canvas route globs canvas pages only, and every host writes it beside the preview page', () => {
  const page = renderComponentCanvasPage();
  assert.match(page, /import\.meta\.glob\('\/\.stacki\/canvas\/\*\.astro'\)/);
  assert.doesNotMatch(page, /src\/components|__STACKI_PREVIEW_GLOBS__/, 'no component glob: their styles would all be gathered');
  assert.match(page, /export const prerender = false;/);
  assert.equal(previewSupportFiles()[CANVAS_ROUTE_FILE], page);
  assert.doesNotMatch(renderComponentPreviewPage(), /\.stacki\/canvas/, 'the preview route no longer renders canvas pages');
});

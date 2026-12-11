import type { MiddlewareHandler } from 'astro';
import { renderBaselineScript } from './renderBaseline';
import { renderScope } from './renderRequest';

// Keep the exact initial server rendering. A second request can already contain
// a collaborator's newer edit, making the first DOM patch incorrectly a no-op.
export const onRequest: MiddlewareHandler = async ({ request }, next) => {
  const response = await next();
  // Internal pushes already have an initial baseline in the browser. Streaming
  // their response directly avoids copying and JSON-escaping the entire page twice.
  if (renderScope.getStore() === 'patch') {
    return response;
  }
  if (request.method !== 'GET' || !response.headers.get('content-type')?.includes('text/html') || (!response.ok && response.status !== 404)) {
    return response;
  }
  // An authored 404 page is an editable HTML rendering, despite its status.
  return withRenderBaseline(response);
};

export async function withRenderBaseline(response: Response): Promise<Response> {
  if (response.body === null) {
    return response;
  }
  // The whole page, however large: it is the user's own rendering.
  const html = await response.text();
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  return new Response(html + renderBaselineScript(html), { status: response.status, headers });
}

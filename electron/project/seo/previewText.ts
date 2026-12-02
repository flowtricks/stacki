// Asks the project's own preview (its dev server) for a file it serves, the way the canvas and the Audits
// panel ask it for a page: from main, over loopback only. This is not the app's fetch for the public internet:
// it refuses any origin that is not this computer, follows a redirect only within that origin, stops after
// `previewAnswerMsMax`, and reads no more than `fileCharsMax` characters, so a route that answers with a
// stream that never ends, or a megabyte of error page, cannot hold or flood main.
import { assert } from '../../../shared/core/assert';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';

export type PreviewAnswer =
  | { readonly kind: 'text'; readonly text: string; readonly type: string }
  | { readonly kind: 'missing'; readonly status: number }
  | { readonly kind: 'too-large' }
  | { readonly kind: 'slow' }
  | { readonly kind: 'unreachable' };

export type PreviewFetch = (url: string, init: { readonly redirect: 'manual'; readonly signal: AbortSignal }) => Promise<Response>;

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The origin of a preview address when it is this computer's, or undefined for any other. */
export function loopbackOrigin(address: string): string | undefined {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return undefined;
  }
  const host = url.hostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(host) || host.endsWith('.localhost') || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) {
    return url.origin;
  }
  return undefined;
}

// Reads the body as text up to the bound; undefined when it is longer.
async function boundedBody(response: Response, charsMax: number): Promise<string | undefined> {
  const declared = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > charsMax * 4) {
    await response.body?.cancel();
    return undefined;
  }
  const reader = response.body?.getReader();
  if (reader === undefined) {
    return '';
  }
  const decoder = new TextDecoder();
  let text = '';
  // Each read takes at least one byte, and the loop ends at the bound, so it is bounded by charsMax reads.
  for (let reads = 0; reads <= charsMax; reads += 1) {
    const chunk = await reader.read();
    if (chunk.done) {
      return text + decoder.decode();
    }
    text += decoder.decode(chunk.value, { stream: true });
    if (text.length > charsMax) {
      await reader.cancel();
      return undefined;
    }
  }
  await reader.cancel();
  return undefined;
}

/** One file from the preview at `origin`, at `path` (base included). */
export interface PreviewAsk {
  readonly fetchText?: PreviewFetch;
  /** Tests shorten the wait; it never exceeds `previewAnswerMsMax`. */
  readonly timeoutMs?: number;
}

export async function readPreviewText(origin: string, path: string, ask: PreviewAsk = {}): Promise<PreviewAnswer> {
  assert(loopbackOrigin(origin) === origin, 'Only the project’s own preview, on this computer, is asked');
  assert(path.startsWith('/'), 'A served path starts with /');
  const fetchText = ask.fetchText ?? fetch;
  const signal = AbortSignal.timeout(Math.min(ask.timeoutMs ?? SEO_LIMITS.previewAnswerMsMax, SEO_LIMITS.previewAnswerMsMax));
  let url = new URL(path, origin);
  try {
    for (let hop = 0; hop <= SEO_LIMITS.previewRedirectsMax; hop += 1) {
      const response = await fetchText(url.href, { redirect: 'manual', signal });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        const next = new URL(response.headers.get('location') ?? '', url);
        if (next.origin !== origin) {
          return { kind: 'missing', status: response.status };
        }
        url = next;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        return { kind: 'missing', status: response.status };
      }
      const text = await boundedBody(response, SEO_LIMITS.fileCharsMax);
      if (text === undefined) {
        return { kind: 'too-large' };
      }
      return { kind: 'text', text, type: response.headers.get('content-type') ?? '' };
    }
    return { kind: 'missing', status: 310 };
  } catch (failure: unknown) {
    if (signal.aborted) {
      return { kind: 'slow' };
    }
    console.warn('The preview did not answer.', String(failure));
    return { kind: 'unreachable' };
  }
}

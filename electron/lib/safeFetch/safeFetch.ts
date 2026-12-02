// The app's safeFetch: production seams only (system DNS, Node's bundled certificate authorities, the real address),
// one shared admission queue per process. Desktop's main process and the Studio server import this; nothing here
// accepts a seam (docs/safe-fetch.md).
import { createSafeFetcher, type SafeFetch } from './safeFetcher';

export type { SafeFetch, SafeFetchRequestInput, SafeResponse } from './safeFetcher';
export { SAFE_FETCH_LIMITS } from './safeFetchLimits';

let production: SafeFetch | undefined;

export const safeFetch: SafeFetch = (request) => {
  production ??= createSafeFetcher({ kind: 'production' });
  return production(request);
};

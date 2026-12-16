// What Enter in the URL bar opens. A typed address names a page file of the project first; failing that, a route an
// integration injected (`injectRoute()`), which has no file here and is opened as a preview-only page. Before issue
// #157 only the files were searched, so an injected page answered "No page matches" though the dev server served it.
import type { WireInjectedRoute } from '../../../shared/ipc/ipcResults';

export type AddressTarget<Page> =
  | { readonly kind: 'page'; readonly page: Page }
  | { readonly kind: 'injected'; readonly route: WireInjectedRoute }
  | { readonly kind: 'none'; readonly route: string };

// The path a typed address names: a full URL's path, or a bare path with its leading slash added. Query and hash
// are dropped, because a page is chosen by its path alone. Empty input names nothing.
export function addressPath(typed: string): string | undefined {
  const raw = typed.trim();
  if (raw.length === 0) {
    return undefined;
  }
  let route = raw;
  const match = raw.match(/^https?:\/\/[^/]+(\/.*)?$/i);
  if (match) {
    route = match[1] ?? '/';
  }
  if (!route.startsWith('/')) {
    route = '/' + route;
  }
  return route.replace(/\?.*$|#.*$/, '');
}

// A page file wins over an injected route of the same path: it is the one the editor can open with a model.
export function addressTarget<Page extends { readonly route: string }>(
  route: string,
  pages: readonly Page[],
  injected: readonly WireInjectedRoute[],
): AddressTarget<Page> {
  const wanted = withoutTrailingSlash(route);
  const page = pages.find((candidate) => withoutTrailingSlash(candidate.route) === wanted);
  if (page !== undefined) {
    return { kind: 'page', page };
  }
  const entry = injected.find((candidate) => withoutTrailingSlash(candidate.route) === wanted);
  if (entry !== undefined) {
    return { kind: 'injected', route: entry };
  }
  return { kind: 'none', route };
}

function withoutTrailingSlash(value: string): string {
  if (value === '/') {
    return value;
  }
  return value.replace(/\/$/, '');
}

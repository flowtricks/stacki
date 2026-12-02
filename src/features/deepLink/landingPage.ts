// The page a `stacki://` link asked to land on (`page=`), carried to the moment the project's pages are known.
//
// Opening another project reloads the window (leaveProject), so the page is kept in sessionStorage: it survives the
// reload of this window and no other. It is tied to the project it was asked for and consumed on read, so it never
// lands a later project on a page nobody asked for. The page only selects one of the project's own pages; nothing
// ever navigates to it as an address.
import type { DeepLinkPage } from '../../../shared/ipc/deepLink';
import { parsePage } from '../../../shared/ipc/deepLink';
import { record, text } from '../../../shared/core/boundary';

const STORAGE_KEY = 'stacki.deepLink.landingPage';

/** Remembers `page` for the next open of `projectPath`. */
export function rememberLandingPage(projectPath: string, page: DeepLinkPage): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ projectPath, page: page.kind === 'route' ? page.route : page.name }));
  } catch {
    // Storage refused (a locked-down session): the project opens on its home page, as any open does.
  }
}

/** The page asked for `projectPath`, consumed; undefined when none was, or it was for another project. */
export function takeLandingPage(projectPath: string): DeepLinkPage | undefined {
  let stored: string | undefined;
  try {
    stored = sessionStorage.getItem(STORAGE_KEY) ?? undefined;
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    return undefined;
  }
  if (stored === undefined) {
    return undefined;
  }
  try {
    const input: unknown = JSON.parse(stored);
    const fields = record(input);
    if (text(fields['projectPath']) !== projectPath) {
      return undefined;
    }
    const page = parsePage(text(fields['page']));
    return page.ok ? page.value : undefined;
  } catch {
    return undefined;
  }
}

/** The project's page a link names: a route matched against each page's route, a file against its name under the pages folder. */
export function findLandingPage<Page extends { readonly name: string; readonly route: string }>(
  pages: readonly Page[],
  wanted: DeepLinkPage,
): Page | undefined {
  if (wanted.kind === 'file') {
    return pages.find((page) => page.name === wanted.name);
  }
  const route = normalizedRoute(wanted.route);
  return pages.find((page) => normalizedRoute(page.route) === route);
}

function normalizedRoute(route: string): string {
  const trimmed = route.length > 1 ? route.replace(/\/+$/, '') : route;
  return trimmed.toLowerCase();
}

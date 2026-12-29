import { assert } from '../../../shared/core/assert';
import { routeMatchesTemplate } from '../../features/props/linkType';

// The interactive preview and the page switcher drive each other on Desktop, as
// they do in Studio (studio/src/features/preview/previewRoute.ts): a page picked
// while previewing loads in the preview, and a link followed in the preview opens
// the page it landed on, so the switcher names what the preview shows.

/** A path the preview frame reported, as the route it stands for: no query, hash or trailing slash. */
export function previewRouteOf(path: string): string {
  assert(path.startsWith('/'), 'A preview frame reports a site path');
  const pathname = path.split(/[?#]/)[0] ?? '';
  return pathname.replace(/\/+$/, '') || '/';
}

/** The project page a preview path shows, matched by its exact route; undefined for any other path. */
export function previewPageFor<Page extends { readonly route: string }>(pages: readonly Page[], path: string): Page | undefined {
  const route = previewRouteOf(path);
  return pages.find((page) => (page.route.replace(/\/+$/, '') || '/') === route);
}

/** Whether the switcher's page is somewhere other than where the preview is. */
export function previewNeedsPath(shown: string | undefined, wanted: string | undefined): wanted is string {
  if (wanted === undefined) {
    return false;
  }
  if (shown === undefined) {
    return true;
  }
  return previewRouteOf(shown) !== previewRouteOf(wanted);
}

/**
 * Where the preview should be for the page the editor has open, or undefined while
 * that is not known yet. `canvasPath` is the canvas's own address, which for a dynamic
 * page is one entry's URL, and which still holds the previous page's entry for the
 * render in which the page changes (the entries are cleared by an effect after it).
 * So a page with a route of its own is at that route, whatever the canvas says, and a
 * dynamic page waits until the canvas names one of its entries: its pattern is a 404.
 */
export function previewPathOfPage(page: { readonly route: string; readonly path: string } | undefined, canvasPath: string): string | undefined {
  assert(canvasPath.startsWith('/'), 'A canvas path is a site path');
  if (page === undefined) {
    return canvasPath;
  }
  if (!page.route.includes('[')) {
    return page.path;
  }
  return canvasPath.includes('[') ? undefined : canvasPath;
}

/** The page a canvas frame landed on, and for a dynamic page the entry it shows (its route, e.g. `/projects/p1`). */
export interface CanvasLanding<Page> {
  readonly page: Page;
  readonly entry: string | undefined;
}

/**
 * The project page a canvas frame in interact mode followed a link to. A page with a
 * route of its own wins; otherwise the dynamic page whose pattern the path fits, with
 * that path as its entry. Followed into a template (a card linking to its project at
 * `/projects/[slug]`), the canvas has to show that page at that entry: reloading the
 * page the editor had open instead took the visitor straight back, a flash of the
 * project and then the grid again. The most specific template wins, as Astro ranks
 * them: one without a rest parameter before one with.
 */
export function canvasLandingFor<Page extends { readonly route: string }>(pages: readonly Page[], path: string): CanvasLanding<Page> | undefined {
  const exact = previewPageFor(pages, path);
  if (exact !== undefined) {
    return { page: exact, entry: undefined };
  }
  const route = previewRouteOf(path);
  const templates = pages.filter((page) => page.route.includes('[') && routeMatchesTemplate(route, trimmedRoute(page.route)));
  const plain = templates.find((page) => !page.route.includes('[...'));
  const page = plain ?? templates[0];
  if (page === undefined) {
    return undefined;
  }
  assert(!route.includes('['), 'A followed path is an address, not a pattern');
  return { page, entry: route };
}

/** Which of a dynamic page's entries is the one at `route`; undefined when none is. */
export function dynamicEntryIndexOf(entries: readonly { readonly route: string }[], route: string): number | undefined {
  assert(route.startsWith('/'), 'An entry is found by its site path');
  const wanted = previewRouteOf(route);
  const index = entries.findIndex((entry) => entry.route.startsWith('/') && previewRouteOf(entry.route) === wanted);
  if (index < 0) {
    return undefined;
  }
  assert(index < entries.length, 'An entry index is within the entries');
  return index;
}

/**
 * Where the entry at `index` is once a page's entries were read again: at its own route, wherever that moved to. One
 * that is gone leaves its place to the entry now there.
 */
export function entryIndexAfterReread(before: readonly { readonly route: string }[], after: readonly { readonly route: string }[], index: number): number {
  const route = before[index]?.route;
  const moved = route === undefined ? -1 : after.findIndex((entry) => entry.route === route);
  if (moved >= 0) {
    return moved;
  }
  return index < after.length ? index : 0;
}

/** The page a project opens on, and for a template the entry to show it at. */
export interface OpeningPage<Page> {
  readonly page: Page;
  /** `/` when the page is a template that serves the home page as one of its entries. */
  readonly entry: '/' | undefined;
}

/** Astro's error pages: real files, but never where somebody means to start. */
export function isErrorPage(page: { readonly route: string }): boolean {
  const route = trimmedRoute(page.route);
  return route === '/404' || route === '/500';
}

/** A route made of rest parameters alone (`/[...slug]`): the only kind of template that can serve `/`. */
const ROOT_TEMPLATE = /^(?:\/\[\.\.\.[^\]/]+\])+$/;

/**
 * The page to show when none was asked for: whatever serves `/`. A page whose route is `/` (index.astro,
 * index.md), else the root rest template at its `/` entry (a CMS site's `[...slug].astro`). A site with neither
 * starts on its first ordinary page, then its first template. An error page only when there is nothing else:
 * `404.astro` sorts first, so taking the first file opened most of those sites on their 404.
 */
export function homeOpeningOf<Page extends { readonly route: string }>(pages: readonly Page[]): OpeningPage<Page> | undefined {
  const index = pages.find((page) => page.route === '/');
  if (index !== undefined) {
    return { page: index, entry: undefined };
  }
  const template = pages.find((page) => ROOT_TEMPLATE.test(trimmedRoute(page.route)));
  if (template !== undefined) {
    return { page: template, entry: '/' };
  }
  const ordinary = pages.filter((page) => !isErrorPage(page));
  const page = ordinary.find((candidate) => !candidate.route.includes('[')) ?? ordinary[0] ?? pages[0];
  return page === undefined ? undefined : { page, entry: undefined };
}

/**
 * The page a project opens on: the one a link asked for, else the one the last session was on, else home.
 * An error page is restored only from a session that recorded it as chosen: older versions opened on the 404 by
 * themselves and then kept restoring it.
 */
export function projectOpeningOf<Page extends { readonly route: string; readonly name: string }>(
  pages: readonly Page[],
  asked: { readonly linked: Page | undefined; readonly last: { readonly pageName?: string; readonly pageChosen?: true } | undefined },
): OpeningPage<Page> | undefined {
  if (asked.linked !== undefined) {
    return { page: asked.linked, entry: undefined };
  }
  const remembered = pages.find((page) => page.name === asked.last?.pageName);
  const home = homeOpeningOf(pages);
  if (remembered === undefined) {
    return home;
  }
  if (isErrorPage(remembered)) {
    if (asked.last?.pageChosen !== true) {
      return home;
    }
  }
  // The home template comes back at home, not at its pattern, which the site answers with the 404.
  return remembered === home?.page ? home : { page: remembered, entry: undefined };
}

function trimmedRoute(route: string): string {
  return route.replace(/\/+$/, '') || '/';
}

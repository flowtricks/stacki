// A page file that makes many pages (`src/pages/vets/[slug].astro`) has a route with brackets in it:
// `/vets/[slug]/`. These read such a route: which addresses it makes (to find them in a built sitemap) and the
// address one set of parameters makes (from what the running preview's getStaticPaths returned). Pure, and
// shared by Desktop, the Studio server and the screens.
import { assert } from '../../../core/assert';
import { SEO_LIMITS } from '../seoLimits';

const SEGMENT = /\[(\.\.\.)?([^\]/]+)\]/g;

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|\\]/g, '\\$&');
}

/** Whether a route makes many pages. */
export function isDynamicRoute(route: string): boolean {
  return /\[[^\]/]+\]/.test(route);
}

/**
 * The test for the paths a route makes. A `[name]` part is one segment, `[...name]` any number (none
 * included); a closing slash is optional, since builds and trailing-slash settings differ on it.
 */
export function routeMatcher(route: string): (path: string) => boolean {
  assert(route.startsWith('/'), 'A route starts with /');
  assert(route.length <= SEO_LIMITS.pathCharsMax, 'A route is bounded');
  const trimmed = route.length > 1 ? route.replace(/\/+$/, '') : route;
  let source = '';
  let last = 0;
  for (const match of trimmed.matchAll(SEGMENT)) {
    const before = escaped(trimmed.slice(last, match.index));
    if (match[1] === undefined) {
      source += `${before}[^/]+`;
    } else if (before.endsWith('/')) {
      // `/docs/[...rest]` makes `/docs` too: the rest and its slash are both optional.
      source += `${before.slice(0, -1)}(?:/.*)?`;
    } else {
      source += `${before}.*`;
    }
    last = match.index + match[0].length;
  }
  source += escaped(trimmed.slice(last));
  const pattern = new RegExp(`^${source}/?$`);
  return (path) => {
    const bare = decodeSafely(path);
    return pattern.test(bare);
  };
}

function decodeSafely(path: string): string {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

/**
 * The path one set of parameters makes, as Astro writes it: each `[name]` filled with its value, a rest
 * parameter that is absent dropping its segment. Undefined when a plain parameter has no value.
 */
export function fillRoute(route: string, params: Readonly<Record<string, unknown>>): string | undefined {
  assert(route.startsWith('/'), 'A route starts with /');
  let missing = false;
  const filled = route.replace(SEGMENT, (_whole, rest: string | undefined, name: string) => {
    const value = params[name];
    if (typeof value === 'string' || typeof value === 'number') {
      return encodeURI(String(value));
    }
    if (rest === undefined) {
      missing = true;
    }
    return '';
  });
  if (missing) {
    return undefined;
  }
  const collapsed = filled.replace(/\/{2,}/g, '/');
  return collapsed.length > SEO_LIMITS.pathCharsMax ? undefined : collapsed;
}

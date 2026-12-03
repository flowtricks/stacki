// The links of a homepage swap: `/` becomes the other page's route and that route becomes `/`, in one pass over
// each file so no link is swapped twice (a second pass would swap it back). Literal links only, never project
// JavaScript interpreted: the same contexts a page rename rewrites (pageRenameLinks.ts) — attributes, Markdown
// destinations, sitemap locations and string literals — with one difference. A bare `'/'` string is everywhere in
// code (`split('/')`, `endsWith('/')`), so it is read as the homepage only where a key names a link
// (`href: '/'`, `"url": "/"`, `to="/"`); anywhere else it is left alone.
import { assert } from '../../shared/core/assert';
import { isStringQuote, plainStringBody, stringBody } from '../../shared/core/codeLiteral';
import { pageURLPath } from '../../shared/properties/pageRename';
import { NON_PAGE_FILE, readsRelative } from './pageRenameLinks';

export interface SwapRoutes {
  /** The route that leaves `/` and the one that arrives: the other page's route, `/about`. */
  readonly other: string;
  /** The site's `base` (astro.config), without a trailing slash; '' when the site sits at the root. */
  readonly base: string;
  /** `always` when astro.config asks for trailing slashes, so the old homepage's links read `/about/`. */
  readonly trailing: 'always' | 'as-written';
  /** Site origins a link may name absolutely (astro.config `site`, the publish settings). */
  readonly origins: readonly string[];
}

export interface SwapLinkContext {
  readonly routes: SwapRoutes;
  /** The file, relative to the project root, with forward slashes. */
  readonly file: string;
  /** For the two pages that move, their route before and after: relative links in them are resolved against it. */
  readonly owner: { readonly before: string; readonly after: string } | undefined;
}

export interface SwapLinkResult {
  readonly text: string;
  readonly links: number;
}

const LINK_KEY_BEFORE = /(?:\b(?:href|url|link|to|path|permalink|canonical)\s*[:=]\s*\{?\s*|["'](?:href|url|link|to|path|permalink|canonical)["']\s*:\s*)$/i;
const CONTEXT_CHARS = 48;
const SOURCE_CHARS_MAX = 5_000_000;
const LINK_CHARS_MAX = 32_768;

/**
 * One left-to-right scan, each match handled once:
 *   1 2 3  an `href`/`action` attribute with a quoted value
 *   4 5    a quoted string on one line (code files only); a prose apostrophe opens none (pageRenameLinks.ts)
 *   6      a template literal (code files only)
 *   7      a Markdown destination `](…)`
 *   8      an unquoted `href=`/`src=`/`action=` value
 *   9      a sitemap `<loc>`
 */
const SCANNER_CODE =
  /(\b(?:href|action)\s*=\s*)(["'])([^"'\r\n]*)\2|(["'])(?!(?<=[A-Za-zÀ-ɏ]')[A-Za-zÀ-ɏ\s])((?:\\[\s\S]|(?!\4)[^\\\r\n])*)\4|`((?:\\[\s\S]|[^\\`])*)`|\]\(\s*([^\s<>"'`)]+)|\b(?:href|src|action)=([^\s<>"'`)]+)|<loc>([^\s<]+)/g;
const SCANNER_PROSE = /(\b(?:href|action)\s*=\s*)(["'])([^"'\r\n]*)\2|()()()\]\(\s*([^\s<>"'`)]+)|\b(?:href|src|action)=([^\s<>"'`)]+)|<loc>([^\s<]+)/g;
// The match offset follows the nine groups in the replacer's arguments.
const OFFSET_ARGUMENT = 10;

export function swapPageLinks(source: string, context: SwapLinkContext): SwapLinkResult {
  assert(source.length <= SOURCE_CHARS_MAX, 'Swap links: source size is bounded');
  assert(context.routes.other !== '/', 'Swap links: the other route is not the homepage');
  assert(context.routes.origins.length <= 32, 'Swap links: origin count is bounded');
  // Prose files hold apostrophes, which a string-literal reading would pair across whole paragraphs.
  const prose = /\.(md|markdown|txt)$/i.test(context.file);
  const scanner = new RegExp((prose ? SCANNER_PROSE : SCANNER_CODE).source, 'g');
  let links = 0;
  const text = source.replace(scanner, (...groups: readonly unknown[]) => {
    const match = String(groups[0]);
    const offset = groups[OFFSET_ARGUMENT];
    assert(typeof offset === 'number', 'Swap links: the match offset follows its groups');
    const swapped = swapMatch(match, groups, offset, source, context);
    if (swapped !== match) {
      links += 1;
    }
    return swapped;
  });
  assert(links >= 0, 'Swap links: a count is never negative');
  return { text, links };
}

function swapMatch(match: string, groups: readonly unknown[], offset: number, source: string, context: SwapLinkContext): string {
  const piece = (index: number): string | undefined => (typeof groups[index] === 'string' ? groups[index] : undefined);
  const attribute = piece(3);
  if (attribute !== undefined) {
    return (piece(1) ?? '') + (piece(2) ?? '') + swapLink(attribute, context, { kind: 'link' }) + (piece(2) ?? '');
  }
  const literal = piece(5) ?? piece(6);
  if (literal !== undefined && (match.startsWith('`') || (piece(4) ?? '') !== '')) {
    return swapLiteral(match, literal, source.slice(Math.max(0, offset - CONTEXT_CHARS), offset), context);
  }
  const destination = piece(7);
  if (destination !== undefined) {
    const prefix = match.slice(0, match.length - destination.length);
    return prefix + swapLink(destination, context, bareKind(prefix, { source, offset, file: context.file }));
  }
  const unquoted = piece(8);
  if (unquoted !== undefined) {
    const prefix = match.slice(0, match.length - unquoted.length);
    return prefix + swapLink(unquoted, context, bareKind(prefix, { source, offset, file: context.file }));
  }
  const location = piece(9);
  if (location !== undefined) {
    return '<loc>' + swapLink(location, context, { kind: 'link' });
  }
  return match;
}

function swapLiteral(match: string, literal: string, before: string, context: SwapLinkContext): string {
  const quote = match.charAt(0);
  assert(isStringQuote(quote), 'Swap links: a string literal opens with a quote');
  assert(match.endsWith(quote), 'Swap links: a string literal closes with its own quote');
  // A literal spelled with escapes beyond one character each is more than a plain path: it is left as written.
  const plain = plainStringBody(literal);
  if (plain === undefined) {
    return match;
  }
  // A key names many things besides links (`to: 'top'`), so only a value spelled as a relative path is rebased.
  const relative = /^\.{1,2}\//.test(plain) ? 'rebase' : 'keep';
  const next = swapLink(plain, context, LINK_KEY_BEFORE.test(before) ? { kind: 'link', relative } : { kind: 'string' });
  // Only a link that changes is written: re-spelling anything else would edit text the swap does not own.
  if (next === plain) {
    return match;
  }
  return quote + stringBody(next, quote, { escapedSlashes: literal.includes('\\/') }) + quote;
}

function bareKind(prefix: string, at: { readonly source: string; readonly offset: number; readonly file: string }): ValueKind {
  return { kind: 'link', relative: readsRelative(prefix, at) ? 'rebase' : 'keep' };
}

/** Where a value sits: a link context, where `/` is the homepage, or a bare string, where only the other route is. */
type ValueKind = { readonly kind: 'link' | 'string'; readonly relative?: 'rebase' | 'keep' };

export function swapLink(value: string, context: SwapLinkContext, where: ValueKind): string {
  if (value.length === 0 || value.length > LINK_CHARS_MAX || /[\s]/.test(value)) {
    return value;
  }
  const absolute = /^(https?:\/\/[^/?#]+)(\/[^]*)?$/.exec(value);
  if (absolute) {
    const origin = absolute[1] ?? '';
    const suffix = absolute[2];
    if (suffix === undefined || !context.routes.origins.includes(origin)) {
      return value;
    }
    // A full address of this site is a link wherever it is written: nothing else looks like one.
    return origin + swapPath(suffix, context.routes, 'link');
  }
  if (value.startsWith('//')) {
    return value;
  }
  if (value.startsWith('/')) {
    return swapPath(value, context.routes, where.kind);
  }
  return swapRelative(value, context, where);
}

// A relative link in one of the two moving pages points somewhere from where the page was; once it moves, it is
// written as the root-relative link it meant, the way a page rename does.
function swapRelative(value: string, context: SwapLinkContext, where: ValueKind): string {
  const owner = context.owner;
  if (owner === undefined || where.kind !== 'link' || where.relative === 'keep') {
    return value;
  }
  if (value.startsWith('#') || value.startsWith('?') || /^[a-z][a-z0-9+.-]*:/i.test(value) || value.includes('{')) {
    return value;
  }
  if (NON_PAGE_FILE.test(value)) {
    return value;
  }
  const base = 'https://stacki.invalid' + context.routes.base + (owner.before === '/' ? '/' : owner.before);
  const resolved = new URL(value, base);
  const meant = resolved.pathname + resolved.search + resolved.hash;
  return swapPath(meant, context.routes, 'link');
}

function swapPath(value: string, routes: SwapRoutes, kind: 'link' | 'string'): string {
  const boundary = value.search(/[?#]/);
  const pathname = boundary < 0 ? value : value.slice(0, boundary);
  const suffix = boundary < 0 ? '' : value.slice(boundary);
  const inside = withinBase(pathname, routes.base);
  if (inside === undefined) {
    return value;
  }
  if (inside === '/') {
    if (kind === 'string') {
      // A bare '/' in code is a path separator far more often than the homepage.
      return value;
    }
    const target = routes.other + (routes.trailing === 'always' ? '/' : '');
    return routes.base + target + suffix;
  }
  const trimmed = inside.endsWith('/') ? inside.slice(0, -1) : inside;
  if (trimmed === routes.other) {
    return (routes.base === '' ? '/' : routes.base + '/') + suffix;
  }
  return value;
}

// The path below the site's base, or undefined for a path outside it (another app on the same host).
function withinBase(pathname: string, base: string): string | undefined {
  if (base === '') {
    return pathname;
  }
  if (pathname === base) {
    return '/';
  }
  if (pathname.startsWith(base + '/')) {
    return pathname.slice(base.length);
  }
  return undefined;
}

/** The route a page file answers at, for the owner context: `/` for the homepage. */
export function ownerRoute(page: string): string {
  return pageURLPath(page);
}

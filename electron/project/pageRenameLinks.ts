import { REDIRECT_LIMITS } from '../../shared/properties/redirects/redirectLimits';
import path from 'node:path';
import { assert } from '../../shared/core/assert';
import { isStringQuote, plainStringBody, stringBody } from '../../shared/core/codeLiteral';
import { pageURLPath, type PageRename } from '../../shared/properties/pageRename';

export interface LinkRenameContext {
  readonly change: PageRename;
  readonly origins: readonly string[];
  readonly file: string;
  readonly relative?: 'url';
}

/** A relative value naming a file, not a page. */
export const NON_PAGE_FILE = /\.(astro|mdx?|[cm]?[jt]sx?|css|json|svg|png|jpe?g|webp|gif|avif|mp4|webm)(?:[?#]|$)/i;
// A quote ends on its own line, so one in prose cannot pair with a quote further down the file. Nor does the
// apostrophe of `isn't` or `users' ` open a string, which would swallow a link later on the same line.
const STRING_LITERAL = /(["'])(?!(?<=[A-Za-zÀ-ɏ]')[A-Za-zÀ-ɏ\s])((?:\\[\s\S]|(?!\1)[^\\\r\n])*)\1|`((?:\\[\s\S]|[^\\`])*)`/g;
const OPEN_TAG_BEFORE = /<[A-Za-z][^<>]*\s$/;

/** Rewrite literal links without interpreting project JavaScript or changing external sites. */
export function renamePageLinks(source: string, context: LinkRenameContext): string {
  const quoted = source.replace(
    STRING_LITERAL,
    (match: string, quote: string | undefined, quotedBody: string | undefined, templateBody: string | undefined) => {
      const body = quotedBody ?? templateBody ?? '';
      const mark = quote ?? '`';
      assert(isStringQuote(mark), 'Link rename: a literal opens with a quote or a backtick');
      // A literal spelled with escapes beyond one character each is more than a plain path: it is left as written.
      const literal = plainStringBody(body);
      if (literal === undefined) {
        return match;
      }
      const next = renamePageLink(literal, context);
      // Only a link that changes is written: re-spelling anything else would edit text the rename does not own.
      if (next === literal) {
        return match;
      }
      return mark + stringBody(next, mark, { escapedSlashes: body.includes('\\/') }) + mark;
    },
  );
  // Markdown destinations, unquoted HTML links and XML sitemap locations are not JS strings.
  const attributes = quoted.replace(/(\b(?:href|action)\s*=\s*)(["'])([^"']*)\2/g, (match: string, prefix: string, quote: string, value: string) => {
    const next = renamePageLink(value, { ...context, relative: 'url' });
    return next === value ? match : prefix + quote + next + quote;
  });
  return attributes.replace(
    /(\]\(\s*|\b(?:href|src|action)=|<loc>)([^\s<>"'`)]+)/g,
    (_match: string, prefix: string, value: string, offset: number, text: string) => {
      const relative = readsRelative(prefix, { source: text, offset, file: context.file });
      return prefix + renamePageLink(value, relative ? { ...context, relative: 'url' } : context);
    },
  );
}

/**
 * Whether a bare value after `prefix` can be a relative URL. Code spells the same characters: `rows[i](next)` is a
 * call and `link.href=next` an assignment, so a relative value is read only where markup puts one.
 */
export function readsRelative(prefix: string, at: { readonly source: string; readonly offset: number; readonly file: string }): boolean {
  assert(at.offset >= 0, 'Relative link: the match starts inside its source');
  assert(at.offset < at.source.length, 'Relative link: the match starts inside its source');
  if (prefix.startsWith('](')) {
    return /\.(md|mdx|markdown)$/i.test(at.file);
  }
  if (prefix === '<loc>') {
    return true;
  }
  // An open tag holds no other `<`, so the nearest one before the value is the only place it can start, however far.
  const open = at.source.lastIndexOf('<', at.offset);
  return open >= 0 && OPEN_TAG_BEFORE.test(at.source.slice(open, at.offset));
}

export function renamePageLink(value: string, context: LinkRenameContext): string {
  if (/[\r\n\s]/.test(value) || value.length > REDIRECT_LIMITS.addressCharsMax) {
    return value;
  }
  const absolute = /^(https?:\/\/[^/?#]+)(\/[^]*)$/.exec(value);
  if (absolute) {
    const origin = absolute[1];
    const suffix = absolute[2];
    if (origin === undefined || suffix === undefined || !context.origins.includes(origin)) {
      return value;
    }
    return origin + renameURLPath(suffix, context.change);
  }
  if (value.startsWith('//')) {
    return value;
  }
  if (value.startsWith('/')) {
    return renameURLPath(value, context.change);
  }
  if (context.relative !== 'url' || !context.file.startsWith('src/pages/')) {
    return value;
  }
  if (value.startsWith('#') || value.startsWith('?') || /^[a-z][a-z0-9+.-]*:/i.test(value)) {
    return value;
  }
  // A brace is an expression or a template hole, and a file is not a page: neither is a relative page link.
  if (value.includes('{') || NON_PAGE_FILE.test(value)) {
    return value;
  }
  const route = pageURLPath(context.file.slice('src/pages/'.length));
  const resolved = new URL(value, 'https://stacki.invalid' + route);
  const before = resolved.pathname + resolved.search + resolved.hash;
  const after = renameURLPath(before, context.change);
  // Root-relative links remain stable when the referring page itself also moves.
  const ownerMoved = renameURLPath(route, context.change) !== route;
  return before === after && !ownerMoved ? value : after;
}

function renameURLPath(value: string, change: PageRename): string {
  const boundary = value.search(/[?#]/);
  const pathname = boundary < 0 ? value : value.slice(0, boundary);
  const suffix = boundary < 0 ? '' : value.slice(boundary);
  const from = change.kind === 'folder' ? '/' + change.from : pageURLPath(change.from);
  const to = change.kind === 'folder' ? '/' + change.to : pageURLPath(change.to);
  if (change.kind === 'folder' && pathname.startsWith(from + '/')) {
    return to + pathname.slice(from.length) + suffix;
  }
  const trailing = pathname !== '/' && pathname.endsWith('/');
  const route = trailing ? pathname.slice(0, -1) : pathname;
  const next = renameRoutePattern(route, from, to, { descendants: change.kind === 'folder' });
  return next === undefined ? value : next + (trailing && next !== '/' ? '/' : '') + suffix;
}

function renameRoutePattern(route: string, from: string, to: string, options: { readonly descendants: boolean }): string | undefined {
  if (!from.includes('[')) {
    return route === from ? to : undefined;
  }
  const parameters = /\[(\.\.\.)?[^\]]+\]/g;
  const pattern = from
    .split(/(\[(?:\.\.\.)?[^\]]+\])/g)
    .map((part, index) => {
      if (index % 2 === 1) {
        return part.startsWith('[...') ? '(.+)' : '([^/]+)';
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('');
  const match = new RegExp('^' + pattern + (options.descendants ? '(/.*)?' : '') + '$').exec(route);
  if (!match) {
    return undefined;
  }
  let index = 0;
  const next = to.replace(parameters, () => match[++index] ?? '');
  return next + (options.descendants ? (match[index + 1] ?? '') : '');
}

/** Preserve relative and aliased module references when either end of the import moves. */
export function renamePageImports(
  source: string,
  file: string,
  relocated: ReadonlyMap<string, string>,
  aliases: readonly (readonly [string, readonly string[]])[] = [],
): string {
  const rewrite = (specifier: string) => renameModulePath(specifier, file, relocated, aliases);
  const modules = source.replace(
    /((?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\(\s*)['"])([^'"]+)(['"])/g,
    (_match: string, prefix: string, specifier: string, quote: string) => prefix + rewrite(specifier) + quote,
  );
  return modules.replace(
    /^(\s*layout:\s*['"]?)([^'"\s]+)(['"]?\s*)$/gm,
    (_match: string, prefix: string, specifier: string, suffix: string) => prefix + rewrite(specifier) + suffix,
  );
}

function renameModulePath(
  specifier: string,
  file: string,
  relocated: ReadonlyMap<string, string>,
  aliases: readonly (readonly [string, readonly string[]])[],
): string {
  const relative = specifier.startsWith('./') || specifier.startsWith('../');
  const alias = aliases.find(([prefix]) => specifier === prefix || specifier.startsWith(prefix + '/'));
  const aliasTarget = alias?.[1][0];
  if (!relative && aliasTarget === undefined) {
    return specifier;
  }
  const target = relative
    ? path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier))
    : path.posix.normalize((aliasTarget ?? '') + specifier.slice(alias?.[0].length ?? 0));
  const suffix = ['', '.astro', '.md', '.mdx', '.ts', '.js', '/index.astro', '/index.ts', '/index.js'].find((extension) => relocated.has(target + extension));
  const nextFile = relocated.get(file) ?? file;
  const nextTarget = suffix === undefined ? target : relocated.get(target + suffix);
  assert(nextTarget !== undefined, 'A matched relocation has a destination');
  // A specifier whose two ends stay where they are relative to each other keeps its spelling.
  if (nextTarget === target && (!relative || path.posix.dirname(nextFile) === path.posix.dirname(file))) {
    return specifier;
  }
  let next = path.posix.relative(path.posix.dirname(nextFile), nextTarget);
  if (suffix === '.ts' || suffix === '.js') {
    next = next.slice(0, -suffix.length);
  }
  return next.startsWith('.') ? next : './' + next;
}

// Where a lint finding goes when it is clicked. A tool names a file and a place in it (line and column, sometimes an
// end); the canvas selects elements, so for a page or component the place is turned into the deepest element whose
// source holds it (the tree the built-in audit read, with its source offsets). A place inside code the canvas does not
// draw goes to that code, at the exact place: inside a `<style>` or `<script>` block, the block's code window at the
// offset into the block's own text (the text the window shows); inside the frontmatter, the frontmatter's window at its
// line. Any other file (a script, a stylesheet, a config) opens as code at the line.
// Lighthouse names a page by address, as the browser fetched it from the built site (`/about/index.html`,
// `http://localhost:4321/about/`): the page whose route serves that address opens.
import { assert } from '../../../../shared/core/assert';
import type { PageNode } from '../../../../shared/page/pageNode';
import { nodeChildren } from '../../../../shared/page/auditMarkup';

/** The 0-based offset where 1-based `line` starts in `source`; the end of the source for a line past it. */
export function offsetOfLine(source: string, line: number): number {
  let offset = 0;
  // Bounded by the line asked for and by the source: each turn moves past one newline.
  for (let current = 1; current < line; current += 1) {
    const next = source.indexOf('\n', offset);
    if (next < 0) {
      return source.length;
    }
    offset = next + 1;
  }
  return offset;
}

/**
 * The 0-based offset of a 1-based line and column, as a tool reports them. A column past the line's text is the line's
 * end (before its `\r\n` or `\n`); a line past the source is the source's end; no column is the line's start.
 */
export function offsetOfPlace(source: string, line: number, column: number | undefined): number {
  assert(Number.isSafeInteger(line), 'offsetOfPlace: a whole line number');
  const start = offsetOfLine(source, Math.max(1, line));
  const newline = source.indexOf('\n', start);
  const lineEnd = newline < 0 ? source.length : newline > start && source.charCodeAt(newline - 1) === 13 ? newline - 1 : newline;
  const offset = column === undefined ? start : start + Math.min(Math.max(column, 1) - 1, lineEnd - start);
  assert(offset >= start, 'offsetOfPlace: on its line');
  assert(offset <= source.length, 'offsetOfPlace: inside the source');
  return offset;
}

/** The trail (child indexes from the roots) of the deepest node whose source range holds `offset`; undefined when none does. */
export function trailAtOffset(nodes: readonly PageNode[], offset: number): readonly number[] | undefined {
  const trail: number[] = [];
  let list = nodes;
  // Each turn goes one level deeper, so the walk ends within the tree's depth.
  while (list.length > 0) {
    const index = list.findIndex((node) => node.start !== undefined && node.end !== undefined && node.start <= offset && offset < node.end);
    const found = index < 0 ? undefined : list[index];
    if (found === undefined) {
      break;
    }
    trail.push(index);
    list = nodeChildren(found);
  }
  return trail.length === 0 ? undefined : trail;
}

/** A place a tool reported: 1-based, its end when the tool gave one. */
export interface LintPlace {
  readonly line: number;
  readonly column?: number | undefined;
  readonly endLine?: number | undefined;
  readonly endColumn?: number | undefined;
}

/**
 * Where a finding in a page or component goes:
 * - `element`: the deepest element holding it (none when nothing does: the file opens, nothing selected);
 * - `block`: a `<style>` or `<script>` block (`trail`), at `offset`..`end` of the block's own text;
 * - `frontmatter`: the frontmatter's code, at its own 1-based line and column (the line after the opening fence is 1).
 */
export type MarkupPlace =
  | { readonly tag: 'element'; readonly trail: readonly number[] | undefined }
  | { readonly tag: 'block'; readonly trail: readonly number[]; readonly offset: number; readonly end: number }
  | { readonly tag: 'frontmatter'; readonly line: number; readonly lineLast: number; readonly column: number | undefined };

export function markupPlace(nodes: readonly PageNode[], source: string, place: LintPlace): MarkupPlace {
  const offset = offsetOfPlace(source, place.line, place.column);
  const fence = frontmatterBody(source);
  if (fence !== undefined && fence.from <= offset && offset < fence.to) {
    const first = lineOfOffset(source, fence.from);
    const line = place.line - first + 1;
    assert(line >= 1, 'markupPlace: a line inside the frontmatter is on or after its first');
    const lastLine = lineOfOffset(source, Math.max(fence.from, fence.to - 1)) - first + 1;
    const lineLast = Math.min(Math.max(line, (place.endLine ?? place.line) - first + 1), lastLine);
    return { tag: 'frontmatter', line, lineLast: Math.max(line, lineLast), column: place.column };
  }
  const trail = trailAtOffset(nodes, offset);
  const node = trail === undefined ? undefined : nodeAtTrail(nodes, trail);
  if (trail === undefined || node === undefined || node.kind !== 'raw' || node.start === undefined) {
    return { tag: 'element', trail };
  }
  // The block's text as the parser kept it; the offset is counted in it, since that is what its window shows.
  const innerFrom = source.indexOf(node.inner, node.start);
  const innerTo = innerFrom + node.inner.length;
  if (innerFrom < 0 || offset < innerFrom || offset > innerTo) {
    // On the tag itself (`<style is:global>`), or a block whose text is not the file's: the block is selected.
    return { tag: 'element', trail };
  }
  const endAt = place.endLine === undefined ? offset : offsetOfPlace(source, place.endLine, place.endColumn);
  const end = Math.min(Math.max(endAt, offset), innerTo);
  assert(end >= offset, 'markupPlace: a block range ends on or after its start');
  return { tag: 'block', trail, offset: offset - innerFrom, end: end - innerFrom };
}

/** The frontmatter's code between its fences, in offsets of `source`; undefined when the file has none. */
export function frontmatterBody(source: string): { readonly from: number; readonly to: number } | undefined {
  // A byte-order mark is an encoding signal, not content: the fence is read past it.
  const start = source.startsWith('﻿') ? 1 : 0;
  const fence = /---[ \t]*\r?\n/y;
  fence.lastIndex = start;
  const opening = fence.exec(source);
  if (opening === null) {
    return undefined;
  }
  const from = start + opening[0].length;
  // The closing fence is the first line after it that is `---` alone.
  const closing = /^---[ \t]*\r?$/m.exec(source.slice(from));
  if (closing === null) {
    return undefined;
  }
  const to = from + closing.index;
  assert(to >= from, 'frontmatterBody: the closing fence follows the opening one');
  return { from, to };
}

/** The 1-based line `offset` is on. */
function lineOfOffset(source: string, offset: number): number {
  let line = 1;
  // Bounded by the offset: one turn per newline before it.
  for (let at = source.indexOf('\n'); at >= 0 && at < offset; at = source.indexOf('\n', at + 1)) {
    line += 1;
  }
  return line;
}

function nodeAtTrail(nodes: readonly PageNode[], trail: readonly number[]): PageNode | undefined {
  let list = nodes;
  let node: PageNode | undefined;
  for (const index of trail) {
    node = list[index];
    if (node === undefined) {
      return undefined;
    }
    list = nodeChildren(node);
  }
  return node;
}

/** A page of the project and the route it serves (`/blog/[slug]` for a template). */
export interface ProjectPage {
  readonly route: string;
  readonly file: string;
}

/**
 * The page that serves a measured address. Every form Lighthouse CI reports is read: an http(s) URL on any host and
 * port, or a bare path, with or without a query and hash, its built file named (`/about/index.html`, `/about.html`,
 * `/404.html`) or not (`/about/`, `/about`), percent-encoded or not. A page whose route is the address wins; otherwise
 * a template whose dynamic segments match it (`/blog/[slug]`, `/docs/[...path]`). Undefined when no page serves it.
 */
export function pageOfAddress(address: string, pages: readonly ProjectPage[]): ProjectPage | undefined {
  const wanted = routeOfAddress(address);
  if (wanted === undefined) {
    return undefined;
  }
  const exact = pages.find((page) => normalRoute(page.route) === wanted);
  if (exact !== undefined) {
    return exact;
  }
  const segments = wanted === '/' ? [] : wanted.slice(1).split('/');
  // A template with fewer dynamic parts is the more specific one, and a rest parameter the least, as Astro ranks routes.
  const templates = pages.filter((page) => page.route.includes('[')).sort(byTemplateRank);
  return templates.find((page) => templateMatches(normalRoute(page.route), segments));
}

/** The route an address names: `/about`, `/` for the home page; undefined for an address that names no path. */
export function routeOfAddress(address: string): string | undefined {
  const trimmed = address.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  let path: string;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      return undefined;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return undefined; // A file:, data: or other address is not a page the site serves.
    }
    path = url.pathname;
  } else {
    path = trimmed.replace(/[?#].*$/, '');
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    decoded = path; // A stray `%` stays as written.
  }
  const withRoot = decoded.startsWith('/') ? decoded : `/${decoded}`;
  const route = withRoot
    .replace(/\/{2,}/g, '/')
    .replace(/\/index\.html?$/i, '/')
    .replace(/\.html?$/i, '')
    .replace(/\/+$/, '');
  return route === '' ? '/' : route;
}

/** A route as compared: no trailing slash, `/` for the home page. */
function normalRoute(route: string): string {
  const trimmed = route.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/** Templates from the most specific: one without a rest parameter first, then the one with fewer dynamic segments. */
function byTemplateRank(first: ProjectPage, second: ProjectPage): number {
  const rest = Number(hasRest(first.route)) - Number(hasRest(second.route));
  return rest !== 0 ? rest : dynamicCount(first.route) - dynamicCount(second.route);
}

function hasRest(route: string): boolean {
  return route.split('/').some((segment) => segment.startsWith('[...'));
}

function dynamicCount(route: string): number {
  return route.split('/').filter((segment) => segment.includes('[')).length;
}

/** Whether a template route (`/blog/[slug]`, `/docs/[...path]`) serves the address's segments. */
function templateMatches(route: string, segments: readonly string[]): boolean {
  const parts = route === '/' ? [] : route.slice(1).split('/');
  // Bounded by the template's parts: each turn reads one.
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] ?? '';
    if (/^\[\.\.\.[^\]]+\]$/.test(part)) {
      // A rest parameter takes every segment left, or none.
      return index === parts.length - 1;
    }
    const segment = segments[index];
    if (segment === undefined) {
      return false;
    }
    if (!segmentMatches(part, segment)) {
      return false;
    }
  }
  return parts.length === segments.length;
}

/** One route segment against one address segment: literal text must be equal, each `[param]` takes at least a character. */
function segmentMatches(part: string, segment: string): boolean {
  if (!part.includes('[')) {
    return part === segment;
  }
  const pattern = part
    .split(/(\[[^\]]+\])/)
    .map((piece) => (/^\[[^\]]+\]$/.test(piece) ? '.+' : piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('');
  return new RegExp(`^${pattern}$`).test(segment);
}

/** A file the canvas edits (its elements can be selected); any other opens as code. */
export function isMarkupFile(file: string): boolean {
  return /\.(astro|md|mdx)$/.test(file);
}

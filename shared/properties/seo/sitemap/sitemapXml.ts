// A hand-written or generated static sitemap, read for editing without reprinting it. The reader finds where
// each entry and each of its fields starts and ends in the file's own text, and a change splices only those
// ranges, so comments, namespaces, image and language annotations, order and spacing stay byte for byte.
//
// It is deliberately strict: a document type declaration (where XML entity attacks live), unmatched tags or a
// root that is neither `urlset` nor `sitemapindex` make the file unreadable here, and it is edited as code.
import { assert } from '../../../core/assert';
import { withoutHtmlComments } from '../../../core/markupStrip';
import { SEO_LIMITS } from '../seoLimits';

export const ENTRY_FIELDS = ['lastmod', 'changefreq', 'priority'] as const;
export type EntryField = (typeof ENTRY_FIELDS)[number];

interface Span {
  readonly start: number;
  readonly end: number;
}

export interface SitemapFileEntry extends Span {
  /** The address, with XML entities read. */
  readonly url: string;
  readonly values: Readonly<Partial<Record<EntryField, string>>>;
  /** Where each field element is, and where `<loc>` ends, for a splice. */
  readonly fields: Readonly<Partial<Record<EntryField, Span>>>;
  readonly locEnd: number;
}

export interface SitemapFile {
  /** `urlset` lists pages; `sitemapindex` lists other sitemaps. */
  readonly kind: 'urlset' | 'sitemapindex';
  readonly entries: readonly SitemapFileEntry[];
  /** Where the root's closing tag starts; undefined for a self-closing root. */
  readonly closeAt: number | undefined;
  readonly root: Span;
  /** The root's name with any prefix, and the prefix entries use (`` or `sm:`). */
  readonly rootName: string;
}

interface Tag extends Span {
  readonly name: string;
  readonly closing: boolean;
  readonly selfClosing: boolean;
}

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function unescapeXml(value: string): string {
  assert(value.length <= SEO_LIMITS.fileCharsMax, 'XML text is within the file limit');
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (whole: string, name: string) => {
    if (name.startsWith('#')) {
      const code = name.startsWith('#x') ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name] ?? whole;
  });
}

export function escapeXml(value: string): string {
  assert(value.length <= SEO_LIMITS.fileCharsMax, 'An escaped value is within the file limit');
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

// The end of a comment, CDATA block or processing instruction that opens at `at`; undefined for a tag.
function skipped(source: string, at: number): number | undefined {
  assert(source.charAt(at) === '<', 'A block or tag starts with <');
  const closers = [
    ['<!--', '-->'],
    ['<![CDATA[', ']]>'],
    ['<?', '?>'],
  ] as const;
  for (const [open, close] of closers) {
    if (source.startsWith(open, at)) {
      const end = source.indexOf(close, at + open.length);
      if (end < 0) {
        throw new Error('The XML has an unfinished comment or block');
      }
      return end + close.length;
    }
  }
  if (source.startsWith('<!', at)) {
    throw new Error('A document type declaration is not edited here');
  }
  return undefined;
}

function readTags(source: string): readonly Tag[] {
  const tags: Tag[] = [];
  const pattern = /<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[^\s=<>/]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
  for (let at = source.indexOf('<'); at >= 0; at = source.indexOf('<', at)) {
    const past = skipped(source, at);
    if (past !== undefined) {
      at = past;
      continue;
    }
    pattern.lastIndex = at;
    const match = pattern.exec(source);
    if (match === null) {
      throw new Error('The XML has a tag that cannot be read');
    }
    const [whole, slash = '', name = '', , empty = ''] = match;
    tags.push({ start: at, end: at + whole.length, name, closing: slash === '/', selfClosing: empty === '/' });
    at += whole.length;
  }
  return tags;
}

function localName(name: string): string {
  return name.slice(name.indexOf(':') + 1);
}

function innerText(source: string, start: number, end: number): string {
  assert(start <= end, 'An element ends after it starts');
  const inner = source.slice(start, end);
  const data = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(inner)?.[1];
  return data !== undefined ? data.trim() : unescapeXml(withoutHtmlComments(inner).trim());
}

interface OpenEntry {
  readonly start: number;
  readonly url: string | undefined;
  readonly locEnd: number;
  readonly values: Readonly<Partial<Record<EntryField, string>>>;
  readonly fields: Readonly<Partial<Record<EntryField, Span>>>;
}

// A direct child of an entry. Extension elements (`image:image`, `xhtml:link`) are never fields.
function withChild(source: string, entry: OpenEntry, open: Tag, close: Tag): OpenEntry {
  assert(open.end <= close.start, 'A child closes after it opens');
  const value = innerText(source, open.end, close.start);
  if (localName(open.name) === 'loc') {
    return { ...entry, url: value, locEnd: close.end };
  }
  const field = ENTRY_FIELDS.find((each) => each === localName(open.name));
  if (field === undefined) {
    return entry;
  }
  return { ...entry, values: { ...entry.values, [field]: value }, fields: { ...entry.fields, [field]: { start: open.start, end: close.end } } };
}

export function parseSitemapFile(source: string): SitemapFile {
  assert(source.length <= SEO_LIMITS.fileCharsMax, 'A sitemap file is within its size limit');
  const tags = readTags(source);
  const root = tags[0];
  const kind = root === undefined ? undefined : localName(root.name);
  if (root === undefined || root.closing || (kind !== 'urlset' && kind !== 'sitemapindex')) {
    throw new Error('A sitemap starts with <urlset> or <sitemapindex>');
  }
  const entryName = kind === 'urlset' ? 'url' : 'sitemap';
  const stack: Tag[] = root.selfClosing ? [] : [root];
  const entries: SitemapFileEntry[] = [];
  let entry: OpenEntry | undefined;
  let closeAt: number | undefined;
  for (const tag of tags.slice(1)) {
    if (stack.length === 0) {
      throw new Error('The XML has content after its root element');
    }
    if (!tag.closing) {
      if (stack.length === 1 && localName(tag.name) === entryName && !tag.selfClosing) {
        entry = { start: tag.start, url: undefined, locEnd: tag.end, values: {}, fields: {} };
      }
      if (!tag.selfClosing) {
        stack.push(tag);
      }
      continue;
    }
    const open = stack.pop();
    if (open === undefined || open.name !== tag.name) {
      throw new Error('The XML has tags that do not match');
    }
    if (stack.length === 2 && entry !== undefined) {
      entry = withChild(source, entry, open, tag);
    }
    if (stack.length === 1 && entry !== undefined && localName(tag.name) === entryName) {
      if (entry.url !== undefined) {
        entries.push({ start: entry.start, end: tag.end, url: entry.url, values: entry.values, fields: entry.fields, locEnd: entry.locEnd });
      }
      entry = undefined;
      if (entries.length > SEO_LIMITS.sitemapEntriesMax) {
        throw new Error('The sitemap has more entries than the protocol allows');
      }
    }
    if (stack.length === 0) {
      closeAt = tag.start;
    }
  }
  if (stack.length > 0) {
    throw new Error('The XML is not closed');
  }
  return { kind, entries, closeAt, root, rootName: root.name };
}

function ending(source: string): string {
  return source.includes('\r\n') ? '\r\n' : '\n';
}

// The whitespace a line starts with, when only whitespace comes before `at` on it.
function indentBefore(source: string, at: number): string | undefined {
  assert(at >= 0, 'An indent is read before a position in the text');
  const from = source.lastIndexOf('\n', at - 1) + 1;
  const lead = source.slice(from, at);
  return /^[ \t]*$/.test(lead) ? lead : undefined;
}

// A removed element takes its own line with it, when it had the line to itself.
function cut(source: string, span: Span): string {
  assert(span.start >= 0, 'A cut starts inside the text');
  assert(span.end <= source.length, 'A cut ends inside the text');
  const indent = indentBefore(source, span.start);
  const after = /^[ \t]*\r?\n/.exec(source.slice(span.end))?.[0];
  if (indent !== undefined && after !== undefined) {
    return source.slice(0, span.start - indent.length) + source.slice(span.end + after.length);
  }
  return source.slice(0, span.start) + source.slice(span.end);
}

export function removeSitemapUrls(source: string, urls: ReadonlySet<string>): string {
  const file = parseSitemapFile(source);
  assert(
    file.entries.every((entry) => entry.start < entry.end),
    'Every entry has a range to cut',
  );
  // From the end, so earlier ranges stay where they were read.
  return [...file.entries].reverse().reduce((text, entry) => (urls.has(entry.url) ? cut(text, entry) : text), source);
}

export function addSitemapUrls(source: string, urls: readonly string[]): string {
  const file = parseSitemapFile(source);
  assert(
    file.entries.every((entry) => entry.end <= source.length),
    'Entries lie inside the text they were read from',
  );
  const present = new Set(file.entries.map((entry) => entry.url));
  const added = [...new Set(urls)].filter((url) => !present.has(url));
  if (added.length === 0) {
    return source;
  }
  const eol = ending(source);
  const prefix = file.rootName.slice(0, file.rootName.indexOf(':') + 1);
  const element = `${prefix}${file.kind === 'urlset' ? 'url' : 'sitemap'}`;
  const last = file.entries.at(-1);
  const indent = (last === undefined ? undefined : indentBefore(source, last.start)) ?? '  ';
  const compact = last !== undefined && !source.slice(last.start, last.end).includes('\n');
  const step = indent.length > 0 ? indent : '  ';
  const written = added.map((url) => {
    const location = `<${prefix}loc>${escapeXml(url)}</${prefix}loc>`;
    return compact ? `${indent}<${element}>${location}</${element}>` : `${indent}<${element}>${eol}${indent}${step}${location}${eol}${indent}</${element}>`;
  });
  if (file.closeAt === undefined) {
    const open = source.slice(file.root.start, file.root.end).replace(/\s*\/>$/, '>');
    return `${source.slice(0, file.root.start)}${open}${eol}${written.join(eol)}${eol}</${file.rootName}>${source.slice(file.root.end)}`;
  }
  const closingIndent = indentBefore(source, file.closeAt);
  const at = closingIndent === undefined ? file.closeAt : file.closeAt - closingIndent.length;
  const lead = at === 0 || source.charAt(at - 1) === '\n' ? '' : eol;
  return `${source.slice(0, at)}${lead}${written.join(eol)}${eol}${source.slice(at)}`;
}

/** Sets or removes one field of every entry for `url`. */
export function setSitemapField(source: string, url: string, field: EntryField, value: string | undefined): string {
  const file = parseSitemapFile(source);
  assert(ENTRY_FIELDS.includes(field), 'A changed field is one the protocol defines');
  return [...file.entries].reverse().reduce((text, entry) => {
    if (entry.url !== url) {
      return text;
    }
    const span = entry.fields[field];
    if (value === undefined) {
      return span === undefined ? text : cut(text, span);
    }
    const prefix = file.rootName.slice(0, file.rootName.indexOf(':') + 1);
    const element = `<${prefix}${field}>${escapeXml(value)}</${prefix}${field}>`;
    if (span !== undefined) {
      return text.slice(0, span.start) + element + text.slice(span.end);
    }
    const locStart = text.lastIndexOf(`<${prefix}loc`, entry.locEnd);
    const indent = indentBefore(text, locStart);
    const lead = indent === undefined ? '' : `${ending(text)}${indent}`;
    return text.slice(0, entry.locEnd) + lead + element + text.slice(entry.locEnd);
  }, source);
}

export function starterSitemap(urls: readonly string[]): string {
  assert(urls.length <= SEO_LIMITS.sitemapEntriesMax, 'A new sitemap is within the protocol limit');
  const empty = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>\n';
  return addSitemapUrls(empty, urls);
}

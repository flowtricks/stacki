// What a Markdown or MDX body may hold beyond CommonMark that Astro renders by default, read for the rich text editor:
// GitHub's footnotes and bare links (GFM is on in Astro's Markdown and MDX unless a project turns `markdown.gfm` off),
// the figure pattern that gives an image a caption, and, in MDX only, Astro's own `<Image />` component.
//
// docs/richtext-astro.md says what Astro supports and why each choice here was made. In short:
// - A caption is `<figure>`, a blank line, the image as Markdown, a blank line, `<figcaption>` and `</figure>`. The
//   blank lines make the image Markdown again inside the HTML, so Astro still optimizes an image from `src/` (an
//   `<img>` tag would not), and the same text is valid MDX.
// - `<Image src={name} alt="…" />` needs `import { Image } from 'astro:assets'` and the file imported as `name`. Only
//   a tag every attribute of which is a plain string, number, boolean or identifier is shown as an image; anything else
//   (a spread, an expression) stays kept as written.
//
// These helpers are pure: markdownRead.ts calls them while it reads, markdownWrite.ts while it writes.
import { assert } from '../core/assert';
import { plainStringBody } from '../core/codeLiteral';
import { PLATFORM_LIMITS } from '../core/limits';

// A person's tags and captions are read whole, however long (AGENTS.md rule 11): their bounds are the platform's.
export const MARKDOWN_ASTRO_LIMITS = {
  /** The longest `<Image />` tag read, in characters: the string ceiling. */
  imageTagCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** The most attributes one `<Image />` tag may have: as many as an array holds. */
  imagePropsMax: PLATFORM_LIMITS.arrayLengthMax,
  /** The longest footnote label. */
  noteLabelCharsMax: 200,
  /** The longest caption, in characters: the string ceiling. */
  captionCharsMax: PLATFORM_LIMITS.stringUnitsMax,
} as const;

/** A footnote's note (its definition), shown as a block. */
export const NOTE_CLASS = 'stacki-note';
/** A footnote reference in the text. */
export const NOTE_REF_CLASS = 'stacki-note-ref';
/** The label a note or reference has, as the body writes it (`1` for `[^1]`). */
export const NOTE_ATTRIBUTE = 'data-stacki-note';
/** On an `<img>` that is an Astro `<Image />` in MDX: its import name and its other settings (astroImageData). */
export const ASTRO_IMAGE_ATTRIBUTE = 'data-stacki-astro';

export const NOTE_DEFINITION = /^ {0,3}\[\^([^\]\s]{1,200})\]:(?:[ \t]+(.*))?$/;
export const NOTE_REFERENCE = /^\[\^([^\]\s]{1,200})\]/;

/** One setting of an `<Image />`, as written: `{800}`, `"constrained"`, or empty for a bare `priority`. */
export interface AstroImageProp {
  readonly name: string;
  readonly value: string;
}

export interface AstroImageTag {
  /** The image's address: the imported file's path, or the string written. */
  readonly address: string;
  /** The import's name for a `src={name}`; undefined for a `src="…"`. */
  readonly importName: string | undefined;
  readonly alt: string;
  /** Every other attribute, in the order written. */
  readonly props: readonly AstroImageProp[];
}

// ---------------------------------------------------------------------------
// Footnotes
// ---------------------------------------------------------------------------

/** Where a footnote's note ends: its lines, and the indented paragraphs that continue it after blank lines. */
export function noteEnd(lines: readonly string[], index: number): number {
  assert(NOTE_DEFINITION.test(lines[index] ?? ''), 'noteEnd: a note opens on its label');
  let end = index + 1;
  while (end < lines.length && !blank(lines[end] ?? '')) {
    end += 1;
  }
  // A continuation is indented by four columns after one blank line or more.
  for (let guard = 0; guard < lines.length; guard += 1) {
    let next = end;
    while (next < lines.length && blank(lines[next] ?? '')) {
      next += 1;
    }
    if (next === end || next >= lines.length || !/^(?: {4}|\t)/.test(lines[next] ?? '')) {
      break;
    }
    end = next + 1;
    while (end < lines.length && !blank(lines[end] ?? '')) {
      end += 1;
    }
  }
  assert(end > index, 'noteEnd: a note has its own line');
  return end;
}

// ---------------------------------------------------------------------------
// Bare links (GFM's autolink literals)
// ---------------------------------------------------------------------------

const LITERAL = /^(?:https?:\/\/|www\.)[^\s<]+/i;
const EMAIL_LITERAL = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/;

/** A bare link at the start of `text`: the text it covers and where it goes; undefined when there is none. */
export function literalLink(text: string): { readonly text: string; readonly href: string } | undefined {
  const web = LITERAL.exec(text);
  if (web !== null) {
    const link = trimmedLiteral(web[0]);
    // A domain needs a dot after `www.` or the scheme, as GFM asks.
    const host = link.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
    if (!/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*/.test(host) || link.length < 5) {
      return undefined;
    }
    if (/^www\./i.test(link) && !host.includes('.')) {
      return undefined;
    }
    return { text: link, href: /^www\./i.test(link) ? `http://${link}` : link };
  }
  const email = EMAIL_LITERAL.exec(text);
  if (email !== null && !/[-_]$/.test(email[0])) {
    const address = email[0].replace(/\.$/, '');
    return { text: address, href: `mailto:${address}` };
  }
  return undefined;
}

// GFM leaves trailing punctuation, and a `)` the link did not open, outside the link.
function trimmedLiteral(link: string): string {
  let end = link.length;
  for (let guard = 0; guard < link.length; guard += 1) {
    const last = link[end - 1] ?? '';
    if ('?!.,:*_~\'"'.includes(last)) {
      end -= 1;
      continue;
    }
    if (last === ')') {
      const kept = link.slice(0, end);
      const opens = (kept.match(/\(/g) ?? []).length;
      const closes = (kept.match(/\)/g) ?? []).length;
      if (closes > opens) {
        end -= 1;
        continue;
      }
    }
    break;
  }
  return link.slice(0, end);
}

// ---------------------------------------------------------------------------
// MDX: imports and <Image />
// ---------------------------------------------------------------------------

// The path is a single- or double-quoted literal, escapes and all; it is decoded before use, the same way the writer
// encodes it (markdownWrite.ts), so a path holding a backslash or a quote reads back as the file it names.
const DEFAULT_IMPORT = /^import[ \t]+([A-Za-z_$][\w$]*)[ \t]+from[ \t]+(?:'((?:[^'\\\n]|\\.)+)'|"((?:[^"\\\n]|\\.)+)")[ \t]*;?[ \t]*$/;
const IMAGE_IMPORT = /^import[ \t]*\{[^}]*\bImage\b[^}]*\}[ \t]*from[ \t]*['"]astro:assets['"]/m;

/** Every `import name from 'path'` line of the body: name → path. A literal with escapes that are more than plain
 * characters (`\n`, a `\u` code) is not a file path the editor shows, and is left out. */
export function defaultImports(lines: readonly string[]): ReadonlyMap<string, string> {
  const imports = new Map<string, string>();
  for (const line of lines) {
    const match = DEFAULT_IMPORT.exec(line.trim());
    if (match !== null) {
      const path = plainStringBody(match[2] ?? match[3] ?? '');
      if (path !== undefined) {
        imports.set(match[1] ?? '', path);
      }
    }
  }
  return imports;
}

/** Whether the body imports Astro's `<Image />` already. */
export function importsImage(markdown: string): boolean {
  return IMAGE_IMPORT.test(markdown);
}

/** An `<Image … />` tag read; undefined when it is anything the editor cannot show as an image. */
export function parseAstroImageTag(source: string, imports: ReadonlyMap<string, string>): AstroImageTag | undefined {
  const text = source.trim();
  if (text.length > MARKDOWN_ASTRO_LIMITS.imageTagCharsMax || !text.startsWith('<Image') || !text.endsWith('/>')) {
    return undefined;
  }
  const attributes = jsxAttributes(text.slice('<Image'.length, -2));
  if (attributes === undefined) {
    return undefined;
  }
  let address: string | undefined;
  let importName: string | undefined;
  let alt = '';
  const props: AstroImageProp[] = [];
  for (const attribute of attributes) {
    if (attribute.name === 'src') {
      const name = /^\{\s*([A-Za-z_$][\w$]*)\s*\}$/.exec(attribute.value)?.[1];
      importName = name;
      address = name === undefined ? stringValue(attribute.value) : imports.get(name);
    } else if (attribute.name === 'alt') {
      const written = stringValue(attribute.value);
      if (written === undefined) {
        return undefined;
      }
      alt = written;
    } else {
      props.push(attribute);
    }
  }
  if (address === undefined || address === '') {
    return undefined;
  }
  return { address, importName, alt, props };
}

// A value the editor can show and write back: a string, or braces holding a number, a boolean, a name or a string.
// Anything computed (`{size(1)}`, `{[1, 2]}`) keeps the whole tag as written.
const ATTRIBUTE_VALUE = /^(?:"[^"]*"|'[^']*'|\{\s*(?:-?\d+(?:\.\d+)?|true|false|[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*|"[^"]*"|'[^']*')\s*\})/;
const WHOLE_VALUE = new RegExp(`${ATTRIBUTE_VALUE.source}$`);

// `name`, `name="…"`, `name='…'` or `name={…}`, in order.
function jsxAttributes(text: string): readonly AstroImageProp[] | undefined {
  const attributes: AstroImageProp[] = [];
  let index = 0;
  // Each attribute read takes at least one character, so the tag's length bounds the walk.
  for (let guard = 0; guard <= text.length; guard += 1) {
    while (index < text.length && /\s/.test(text[index] ?? '')) {
      index += 1;
    }
    if (index >= text.length) {
      return attributes;
    }
    const name = /^[A-Za-z_][\w-]*/.exec(text.slice(index))?.[0];
    if (name === undefined) {
      return undefined;
    }
    index += name.length;
    if (text[index] !== '=') {
      attributes.push({ name, value: '' });
      continue;
    }
    index += 1;
    const value = ATTRIBUTE_VALUE.exec(text.slice(index))?.[0];
    if (value === undefined) {
      return undefined;
    }
    index += value.length;
    attributes.push({ name, value });
  }
  return undefined;
}

function stringValue(value: string): string | undefined {
  const quoted = /^(?:"([^"]*)"|'([^']*)')$/.exec(value);
  if (quoted === null) {
    return undefined;
  }
  return decodeAttribute(quoted[1] ?? quoted[2] ?? '');
}

function decodeAttribute(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** The settings an `<img>` carries in the editor for an `<Image />`: its import name, then its other attributes. */
export function astroImageData(importName: string | undefined, props: readonly AstroImageProp[]): string {
  assert(props.length <= MARKDOWN_ASTRO_LIMITS.imagePropsMax, 'astroImageData: a bounded number of settings');
  assert(
    props.every((prop) => prop.name !== 'src' && prop.name !== 'alt'),
    'astroImageData: src and alt are the image itself',
  );
  return JSON.stringify({ name: importName ?? '', props: props.map((prop) => [prop.name, prop.value]) });
}

/** The settings back from the editor's attribute; undefined when it is not settings this module wrote. */
export function parseAstroImageData(text: string): { readonly importName: string | undefined; readonly props: readonly AstroImageProp[] } | undefined {
  let input: unknown;
  try {
    input = JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
  if (typeof input !== 'object' || input === null || !('name' in input) || !('props' in input)) {
    return undefined;
  }
  const { name, props } = input;
  if (typeof name !== 'string' || !Array.isArray(props) || props.length > MARKDOWN_ASTRO_LIMITS.imagePropsMax) {
    return undefined;
  }
  const read: AstroImageProp[] = [];
  for (const entry of props as readonly unknown[]) {
    if (!Array.isArray(entry) || entry.length !== 2) {
      return undefined;
    }
    const [propName, value] = entry as readonly unknown[];
    if (typeof propName !== 'string' || typeof value !== 'string' || !/^[A-Za-z_][\w-]*$/.test(propName)) {
      return undefined;
    }
    if (propName === 'src' || propName === 'alt' || !(value === '' || WHOLE_VALUE.test(value))) {
      return undefined;
    }
    read.push({ name: propName, value });
  }
  return { importName: /^[A-Za-z_$][\w$]*$/.test(name) ? name : undefined, props: read };
}

/** An `<Image />` tag as the writer prints it: src, alt, then the other settings in their order. */
export function astroImageTag(image: { readonly name: string } | { readonly address: string }, alt: string, props: readonly AstroImageProp[]): string {
  const source = 'name' in image ? `{${image.name}}` : `"${encodeAttribute(image.address)}"`;
  const rest = props.map((prop) => (prop.value === '' ? ` ${prop.name}` : ` ${prop.name}=${prop.value}`)).join('');
  const tag = `<Image src=${source} alt="${encodeAttribute(alt)}"${rest} />`;
  assert(tag.startsWith('<Image '), 'astroImageTag: one Image tag');
  assert(tag.endsWith(' />'), 'astroImageTag: closing itself');
  return tag;
}

function encodeAttribute(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

/** A name to import an image file as: its file name in camel case, then `Image`, unlike every name taken. */
export function importNameFor(path: string, taken: ReadonlySet<string>): string {
  const file = path.split('/').pop() ?? 'image';
  const words = file
    .replace(/\.[^.]*$/, '')
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== '');
  const camel = words.map((word, at) => (at === 0 ? word.charAt(0).toLowerCase() + word.slice(1) : word.charAt(0).toUpperCase() + word.slice(1))).join('');
  const base = `${/^[A-Za-z_$]/.test(camel) ? camel : `image${camel}`}Image`;
  let name = base;
  for (let suffix = 2; taken.has(name) && suffix < taken.size + 3; suffix += 1) {
    name = `${base}${suffix}`;
  }
  assert(!taken.has(name), 'importNameFor: a name no import has');
  assert(/^[A-Za-z_$][\w$]*$/.test(name), 'importNameFor: a JavaScript name');
  return name;
}

/** Whether an image address must be imported to be an `<Image />`'s src: one in the project's files outside public/. */
export function importedAddress(address: string): boolean {
  return !/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(address);
}

// ---------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------

/** A figure's lines read apart: the image's own lines, and its caption's text (empty when it has none). */
export function figureParts(lines: readonly string[]): { readonly image: readonly string[]; readonly caption: string } | undefined {
  const trimmed = lines.map((line) => line.trim());
  if (trimmed[0] !== '<figure>' || trimmed[trimmed.length - 1] !== '</figure>') {
    return undefined;
  }
  let last = trimmed.length - 1;
  let caption = '';
  let at = last - 1;
  while (at > 0 && trimmed[at] === '') {
    at -= 1;
  }
  const captionLine = /^<figcaption>([^<{}]*)<\/figcaption>$/.exec(trimmed[at] ?? '');
  if (captionLine !== null) {
    caption = captionLine[1] ?? '';
    last = at;
  }
  const inner = trimmed.slice(1, last);
  const first = inner.findIndex((line) => line !== '');
  const end = inner.length - [...inner].reverse().findIndex((line) => line !== '');
  if (first < 1 || end > inner.length - 1 || inner.slice(first, end).some((line) => line === '')) {
    // The image is set apart by blank lines, so it is Markdown, and is one paragraph.
    return undefined;
  }
  if (caption.length > MARKDOWN_ASTRO_LIMITS.captionCharsMax) {
    return undefined;
  }
  return { image: lines.slice(1 + first, 1 + end), caption };
}

/** A figure as the writer prints it, around an image already written. */
export function figureMarkdown(image: string, caption: string): string {
  assert(image.trim() !== '', 'figureMarkdown: a figure holds an image');
  assert(!caption.includes('\n'), 'figureMarkdown: a caption is one line');
  const captionLine = caption === '' ? '' : `<figcaption>${caption}</figcaption>\n`;
  return `<figure>\n\n${image}\n\n${captionLine}</figure>`;
}

function blank(line: string): boolean {
  return /^[ \t]*$/.test(line);
}

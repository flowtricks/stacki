// A small, bounded XML reader for feeds: bytes to UTF-8 text, then text to a tree of elements and text. It reads the
// part of XML that RSS and Atom use (elements, attributes, text, CDATA, comments, processing instructions, the five
// predefined entities, numeric character references, namespaces) and refuses the rest.
//
// Safety by construction, not by configuration:
//   - No document type is ever read. A DOCTYPE with an internal subset, or any entity declaration, is refused, so
//     entity expansion (billion laughs) and external entities (XXE, `file:///etc/passwd`) cannot happen: there is no
//     code that expands a declared entity or fetches anything.
//   - Named entities come from one fixed table of single characters; an unknown name stays as written.
//   - Every loop moves forward through the text; depth, nodes, attributes, names and text are bounded (feedLimits).
//   - UTF-8 only, decoded strictly; characters XML forbids (NUL and other controls) are refused.
//
// Core file: imports only other feed core files (see feedLimits.ts).
import { FEED_LIMITS, feedAssert, feedPlaceOf, type FeedProblemCode, type FeedResult } from './feedLimits';

export interface XmlAttribute {
  /** The attribute's namespace URI; '' for an unprefixed attribute. */
  readonly namespace: string;
  readonly local: string;
  readonly value: string;
}

export interface XmlText {
  readonly kind: 'text';
  readonly text: string;
}

export interface XmlElement {
  readonly kind: 'element';
  /** The element's namespace URI after prefixes are resolved; '' for none. */
  readonly namespace: string;
  readonly local: string;
  readonly attributes: readonly XmlAttribute[];
  readonly children: readonly XmlNode[];
}

export type XmlNode = XmlElement | XmlText;

/** The namespaces feeds use, by URI. */
export const FEED_NAMESPACES = {
  atom: 'http://www.w3.org/2005/Atom',
  rss1: 'http://purl.org/rss/1.0/',
  rss090: 'http://my.netscape.com/rdf/simple/0.9/',
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  dc: 'http://purl.org/dc/elements/1.1/',
  content: 'http://purl.org/rss/1.0/modules/content/',
  media: 'http://search.yahoo.com/mrss/',
  itunes: 'http://www.itunes.com/dtds/podcast-1.0.dtd',
  xml: 'http://www.w3.org/XML/1998/namespace',
} as const;

// Prefixes some feeds use without declaring them; read as their usual namespace rather than refused.
const UNDECLARED_PREFIXES: Readonly<Record<string, string>> = {
  atom: FEED_NAMESPACES.atom,
  dc: FEED_NAMESPACES.dc,
  content: FEED_NAMESPACES.content,
  media: FEED_NAMESPACES.media,
  itunes: FEED_NAMESPACES.itunes,
  rdf: FEED_NAMESPACES.rdf,
  xml: FEED_NAMESPACES.xml,
};

/**
 * Named character references, each one fixed character: XML's five and the HTML names feeds use most. A table of
 * literal characters cannot expand into more references, so decoding stays linear in the input.
 */
export const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  trade: '™',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  sbquo: '‚',
  ldquo: '“',
  rdquo: '”',
  bdquo: '„',
  laquo: '«',
  raquo: '»',
  bull: '•',
  middot: '·',
  deg: '°',
  times: '×',
  divide: '÷',
  euro: '€',
  pound: '£',
  yen: '¥',
  cent: '¢',
  sect: '§',
  para: '¶',
  shy: '­',
  thinsp: ' ',
  ensp: ' ',
  emsp: ' ',
  frac12: '½',
  frac14: '¼',
  frac34: '¾',
  aacute: 'á',
  agrave: 'à',
  acirc: 'â',
  auml: 'ä',
  aring: 'å',
  atilde: 'ã',
  ccedil: 'ç',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  euml: 'ë',
  iacute: 'í',
  igrave: 'ì',
  icirc: 'î',
  iuml: 'ï',
  ntilde: 'ñ',
  oacute: 'ó',
  ograve: 'ò',
  ocirc: 'ô',
  ouml: 'ö',
  otilde: 'õ',
  oslash: 'ø',
  uacute: 'ú',
  ugrave: 'ù',
  ucirc: 'û',
  uuml: 'ü',
  yacute: 'ý',
  szlig: 'ß',
  Aacute: 'Á',
  Agrave: 'À',
  Auml: 'Ä',
  Aring: 'Å',
  Ccedil: 'Ç',
  Eacute: 'É',
  Egrave: 'È',
  Ntilde: 'Ñ',
  Oacute: 'Ó',
  Ouml: 'Ö',
  Oslash: 'Ø',
  Uacute: 'Ú',
  Uuml: 'Ü',
  aelig: 'æ',
  AElig: 'Æ',
  oelig: 'œ',
  OElig: 'Œ',
  iexcl: '¡',
  iquest: '¿',
  prime: '′',
  Prime: '″',
  larr: '←',
  rarr: '→',
  hearts: '♥',
  zwj: '‍',
  zwnj: '‌',
};

// The longest reference read: `&#x10FFFF;` and the names above fit well inside it.
const REFERENCE_CHARS_MAX = 32;
// Characters XML 1.0 never allows in a document, even as references.
const FORBIDDEN_CHARACTER = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/;
const NAME = /[A-Za-z_À-￯][\w.\-:·À-￯]*/y;
const SPACE = /[ \t\r\n]*/y;
// Encodings whose bytes read the same as UTF-8 when every byte is ASCII.
const UTF8_LABELS = ['utf-8', 'utf8', 'us-ascii', 'ascii'];

/**
 * The document's text: UTF-8 (with or without a byte order mark), strictly decoded. A UTF-16 or UTF-32 document, or
 * one that declares another encoding and uses bytes outside ASCII, is refused with a plain problem.
 */
export function decodeFeedBytes(bytes: Uint8Array): FeedResult<string> {
  if (bytes.length > FEED_LIMITS.bytesMax) {
    return failed('too-large', undefined, 0);
  }
  if (startsWithWideText(bytes)) {
    return failed('other-encoding', undefined, 0);
  }
  const body = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
  // The declaration is ASCII in every encoding this reader could meet, so it is read before the body is decoded.
  const head = String.fromCharCode(...body.subarray(0, 256));
  const declared = /^<\?xml[^>]*?\sencoding\s*=\s*["']([^"']{1,40})["']/.exec(head);
  const label = declared?.[1]?.toLowerCase();
  if (label !== undefined && !UTF8_LABELS.includes(label) && !isAscii(body)) {
    return failed('other-encoding', undefined, 0);
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body);
  } catch {
    return failed('not-utf8', undefined, 0);
  }
  feedAssert(text.length <= FEED_LIMITS.bytesMax, 'Decoded text is no longer than its bytes');
  return { ok: true, value: text };
}

/** The document element of `text`, with every element below it; or the first problem, with its place. */
export function parseXml(text: string): FeedResult<XmlElement> {
  feedAssert(text.length <= FEED_LIMITS.bytesMax, 'The text was decoded within the byte bound');
  const forbidden = FORBIDDEN_CHARACTER.exec(text);
  if (forbidden !== null) {
    return failed('bad-character', text, forbidden.index);
  }
  const reader = new XmlReader(text);
  const read = reader.read();
  if (read !== undefined) {
    return failed(read.code, text, read.index);
  }
  const root = reader.root;
  if (root === undefined) {
    return failed('malformed', text, text.length);
  }
  return { ok: true, value: root };
}

/** Decodes character references. Undefined for a numeric reference to a character XML forbids. */
export function decodeEntities(raw: string): string | undefined {
  let at = raw.indexOf('&');
  if (at < 0) {
    return raw;
  }
  let out = raw.slice(0, at);
  // Each pass consumes at least one character, so the passes are bounded by the text's length.
  for (let pass = 0; at >= 0; pass += 1) {
    feedAssert(pass <= raw.length, 'Entity decoding moves forward');
    const end = raw.indexOf(';', at + 1);
    const name = end > at && end - at <= REFERENCE_CHARS_MAX ? raw.slice(at + 1, end) : undefined;
    const character = name === undefined ? undefined : referenceOf(name);
    if (character === false) {
      return undefined;
    }
    let next: number;
    if (character === undefined) {
      // Not a reference Stacki knows: the ampersand stays as written (lenient, and never an expansion).
      out += '&';
      next = at + 1;
    } else {
      out += character;
      next = end + 1;
    }
    at = raw.indexOf('&', next);
    out += raw.slice(next, at < 0 ? raw.length : at);
  }
  return out;
}

// --- the reader -------------------------------------------------------------------------------

interface Building {
  readonly kind: 'element';
  readonly namespace: string;
  readonly local: string;
  readonly qualified: string;
  readonly attributes: readonly XmlAttribute[];
  readonly children: XmlNode[];
  textChars: number;
}

interface ReadProblem {
  readonly code: FeedProblemCode;
  readonly index: number;
}

type Scope = ReadonlyMap<string, string>;

class XmlReader {
  root: XmlElement | undefined = undefined;
  private index = 0;
  private nodes = 0;
  private readonly open: Building[] = [];
  private readonly scopes: Scope[] = [new Map([['xml', FEED_NAMESPACES.xml]])];

  constructor(private readonly text: string) {}

  /** Reads the whole document; undefined when it is well-formed. */
  read(): ReadProblem | undefined {
    const text = this.text;
    for (let steps = 0; this.index < text.length; steps += 1) {
      feedAssert(steps <= text.length, 'Every step of the reader consumes text');
      const start = this.index;
      const problem = text.charCodeAt(start) === 60 ? this.markup() : this.characters();
      if (problem !== undefined) {
        return problem;
      }
      feedAssert(this.index > start, 'A step moves forward');
    }
    if (this.open.length > 0) {
      return { code: 'malformed', index: text.length };
    }
    return undefined;
  }

  private markup(): ReadProblem | undefined {
    const text = this.text;
    const at = this.index;
    if (text.startsWith('<?', at)) {
      return this.skipTo('?>', at);
    }
    if (text.startsWith('<!--', at)) {
      return this.counted(at) ?? this.skipTo('-->', at);
    }
    if (text.startsWith('<![CDATA[', at)) {
      const end = text.indexOf(']]>', at + 9);
      if (end < 0 || this.open.length === 0) {
        return { code: 'malformed', index: at };
      }
      this.index = end + 3;
      return this.addText(text.slice(at + 9, end), at);
    }
    if (text.startsWith('<!', at)) {
      return this.declaration(at);
    }
    if (text.startsWith('</', at)) {
      return this.closeTag(at);
    }
    return this.openTag(at);
  }

  // A DOCTYPE without an internal subset is skipped and never resolved; anything with one, or any entity
  // declaration, is refused before a single reference could be expanded.
  private declaration(at: number): ReadProblem | undefined {
    const text = this.text;
    const word = text.slice(at + 2, at + 9).toUpperCase();
    if (text.startsWith('<!ENTITY', at)) {
      return { code: 'entity-declaration', index: at };
    }
    if (word !== 'DOCTYPE' || this.root !== undefined || this.open.length > 0) {
      return { code: 'malformed', index: at };
    }
    let quote = '';
    for (let i = at + 9; i < text.length; i += 1) {
      const character = text.charAt(i);
      if (quote !== '') {
        quote = character === quote ? '' : quote;
      } else if (character === '"' || character === "'") {
        quote = character;
      } else if (character === '[') {
        return { code: text.indexOf('<!ENTITY', i) >= 0 ? 'entity-declaration' : 'doctype-subset', index: at };
      } else if (character === '>') {
        this.index = i + 1;
        return undefined;
      }
    }
    return { code: 'malformed', index: at };
  }

  private openTag(at: number): ReadProblem | undefined {
    const text = this.text;
    const qualified = this.name(at + 1);
    if (typeof qualified !== 'string') {
      return qualified;
    }
    if (this.root !== undefined && this.open.length === 0) {
      // A second document element.
      return { code: 'malformed', index: at };
    }
    if (this.open.length >= FEED_LIMITS.depthMax) {
      return { code: 'too-deep', index: at };
    }
    const counted = this.counted(at);
    if (counted !== undefined) {
      return counted;
    }
    const raw: { readonly name: string; readonly value: string }[] = [];
    let closed = false;
    let ended = false;
    // One more pass than the attribute bound: the last pass either ends the tag or refuses one attribute too many.
    for (let attributes = 0; attributes <= FEED_LIMITS.attributesMax && !ended; attributes += 1) {
      SPACE.lastIndex = this.index;
      SPACE.exec(text);
      const spaced = SPACE.lastIndex > this.index;
      this.index = SPACE.lastIndex;
      if (text.startsWith('/>', this.index)) {
        this.index += 2;
        closed = true;
        ended = true;
        continue;
      }
      if (text.charAt(this.index) === '>') {
        this.index += 1;
        ended = true;
        continue;
      }
      if (!spaced || attributes >= FEED_LIMITS.attributesMax) {
        return { code: spaced ? 'too-many-attributes' : 'malformed', index: this.index };
      }
      const attribute = this.attribute();
      if ('code' in attribute) {
        return attribute;
      }
      if (raw.some((each) => each.name === attribute.name)) {
        return { code: 'malformed', index: this.index };
      }
      raw.push(attribute);
    }
    feedAssert(ended, 'A start tag ends, or its attributes were refused past the bound');
    const scope = this.scopeWith(raw);
    const element = this.element(qualified, raw, scope);
    this.attach(element);
    if (closed) {
      this.finish(element);
    } else {
      this.open.push(element);
      this.scopes.push(scope);
    }
    return undefined;
  }

  private attribute(): { readonly name: string; readonly value: string } | ReadProblem {
    const text = this.text;
    const name = this.name(this.index);
    if (typeof name !== 'string') {
      return name;
    }
    SPACE.lastIndex = this.index;
    SPACE.exec(text);
    if (text.charAt(SPACE.lastIndex) !== '=') {
      return { code: 'malformed', index: SPACE.lastIndex };
    }
    SPACE.lastIndex += 1;
    SPACE.exec(text);
    const quoteAt = SPACE.lastIndex;
    const quote = text.charAt(quoteAt);
    if (quote !== '"' && quote !== "'") {
      return { code: 'malformed', index: quoteAt };
    }
    const end = text.indexOf(quote, quoteAt + 1);
    if (end < 0) {
      return { code: 'malformed', index: quoteAt };
    }
    if (end - quoteAt - 1 > FEED_LIMITS.attributeCharsMax) {
      return { code: 'attribute-too-long', index: quoteAt };
    }
    const raw = text.slice(quoteAt + 1, end);
    if (raw.includes('<')) {
      return { code: 'malformed', index: quoteAt };
    }
    const value = decodeEntities(raw.replace(/[\t\r\n]/g, ' '));
    if (value === undefined) {
      return { code: 'bad-character', index: quoteAt };
    }
    this.index = end + 1;
    return { name, value };
  }

  private closeTag(at: number): ReadProblem | undefined {
    const text = this.text;
    const name = this.name(at + 2);
    if (typeof name !== 'string') {
      return name;
    }
    SPACE.lastIndex = this.index;
    SPACE.exec(text);
    const current = this.open.at(-1);
    if (text.charAt(SPACE.lastIndex) !== '>' || current === undefined || current.qualified !== name) {
      return { code: 'malformed', index: at };
    }
    this.index = SPACE.lastIndex + 1;
    this.open.pop();
    this.scopes.pop();
    this.finish(current);
    return undefined;
  }

  // Text between tags: only whitespace outside the document element; references decoded inside it.
  private characters(): ReadProblem | undefined {
    const text = this.text;
    const at = this.index;
    const next = text.indexOf('<', at);
    const end = next < 0 ? text.length : next;
    const raw = text.slice(at, end);
    this.index = end;
    if (this.open.length === 0) {
      return raw.trim() === '' ? undefined : { code: 'malformed', index: at };
    }
    const decoded = decodeEntities(raw);
    if (decoded === undefined) {
      return { code: 'bad-character', index: at };
    }
    return this.addText(decoded, at);
  }

  private addText(value: string, at: number): ReadProblem | undefined {
    const parent = this.open.at(-1);
    feedAssert(parent !== undefined, 'Text is added inside an element');
    if (value === '') {
      return undefined;
    }
    parent.textChars += value.length;
    if (parent.textChars > FEED_LIMITS.textCharsMax) {
      return { code: 'text-too-long', index: at };
    }
    const counted = this.counted(at);
    if (counted !== undefined) {
      return counted;
    }
    parent.children.push({ kind: 'text', text: value });
    return undefined;
  }

  private name(at: number): string | ReadProblem {
    NAME.lastIndex = at;
    const match = NAME.exec(this.text);
    if (match === null) {
      return { code: 'malformed', index: at };
    }
    if (match[0].length > FEED_LIMITS.nameCharsMax) {
      return { code: 'name-too-long', index: at };
    }
    this.index = at + match[0].length;
    return match[0];
  }

  private counted(at: number): ReadProblem | undefined {
    this.nodes += 1;
    return this.nodes > FEED_LIMITS.nodesMax ? { code: 'too-many-nodes', index: at } : undefined;
  }

  private skipTo(end: string, at: number): ReadProblem | undefined {
    const found = this.text.indexOf(end, at + 2);
    if (found < 0) {
      return { code: 'malformed', index: at };
    }
    this.index = found + end.length;
    return undefined;
  }

  private scopeWith(raw: readonly { readonly name: string; readonly value: string }[]): Scope {
    const parent = this.scopes.at(-1);
    feedAssert(parent !== undefined, 'There is always a namespace scope');
    const declared = raw.filter((attribute) => attribute.name === 'xmlns' || attribute.name.startsWith('xmlns:'));
    if (declared.length === 0) {
      return parent;
    }
    const scope = new Map(parent);
    for (const attribute of declared) {
      scope.set(attribute.name === 'xmlns' ? '' : attribute.name.slice(6), attribute.value.trim());
    }
    return scope;
  }

  private element(qualified: string, raw: readonly { readonly name: string; readonly value: string }[], scope: Scope): Building {
    const [prefix, local] = splitName(qualified);
    const attributes: XmlAttribute[] = [];
    for (const attribute of raw) {
      if (attribute.name === 'xmlns' || attribute.name.startsWith('xmlns:')) {
        continue;
      }
      const [attributePrefix, attributeLocal] = splitName(attribute.name);
      // An unprefixed attribute has no namespace, whatever the default namespace is.
      const namespace = attributePrefix === '' ? '' : resolve(scope, attributePrefix);
      attributes.push({ namespace, local: attributeLocal, value: attribute.value });
    }
    feedAssert(attributes.length <= FEED_LIMITS.attributesMax, 'Attributes stay within their bound');
    return { kind: 'element', namespace: resolve(scope, prefix), local, qualified, attributes, children: [], textChars: 0 };
  }

  private attach(element: Building): void {
    const parent = this.open.at(-1);
    if (parent === undefined) {
      feedAssert(this.root === undefined, 'A document has one root');
      return;
    }
    parent.children.push(element);
  }

  private finish(element: Building): void {
    if (this.open.length === 0) {
      this.root = element;
    }
  }
}

function splitName(qualified: string): readonly [string, string] {
  const colon = qualified.indexOf(':');
  return colon < 0 ? ['', qualified] : [qualified.slice(0, colon), qualified.slice(colon + 1)];
}

function resolve(scope: Scope, prefix: string): string {
  const declared = scope.get(prefix);
  if (declared !== undefined) {
    return declared;
  }
  if (prefix === '') {
    return '';
  }
  return UNDECLARED_PREFIXES[prefix] ?? 'urn:undeclared:' + prefix;
}

// The character a reference names; undefined for a name not in the table (kept as written); false for a numeric
// reference to a character XML forbids.
function referenceOf(name: string): string | undefined | false {
  if (name.startsWith('#')) {
    const hex = name.startsWith('#x') || name.startsWith('#X');
    const digits = name.slice(hex ? 2 : 1);
    if (!(hex ? /^[0-9A-Fa-f]{1,6}$/ : /^[0-9]{1,7}$/).test(digits)) {
      return undefined;
    }
    const point = Number.parseInt(digits, hex ? 16 : 10);
    if (point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) {
      return false;
    }
    const character = String.fromCodePoint(point);
    return FORBIDDEN_CHARACTER.test(character) ? false : character;
  }
  return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : undefined;
}

function startsWithWideText(bytes: Uint8Array): boolean {
  const [first, second] = [bytes[0], bytes[1]];
  if ((first === 0xfe && second === 0xff) || (first === 0xff && second === 0xfe)) {
    return true;
  }
  // `<` in UTF-16 or UTF-32 without a byte order mark.
  return (first === 0 && second === 0x3c) || (first === 0x3c && second === 0);
}

function isAscii(bytes: Uint8Array): boolean {
  for (const byte of bytes) {
    if (byte > 0x7f) {
      return false;
    }
  }
  return true;
}

function failed<T>(code: FeedProblemCode, text: string | undefined, index: number): FeedResult<T> {
  return { ok: false, error: { code, at: text === undefined ? undefined : feedPlaceOf(text, index) } };
}

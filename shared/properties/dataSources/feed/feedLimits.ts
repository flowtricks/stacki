// The bounds of the feed reader, its problem codes and its one assertion helper. This is the first of the feed
// reader's core files (feedLimits, feedXml, feedText, feedRead): they import nothing but each other, because their
// text is also the body of the loader Stacki writes into a site (scripts/build/feedLoader.mts copies them into
// shared/properties/generated/feedLoaderSource.ts). Stacki and the built site therefore read a feed with the same
// code, and a feed that previews in Stacki builds the same rows.
//
// Every bound is stated here, checked where the work accumulates, and fails fast with a problem the person can read;
// nothing is silently cut except output fields, which are clipped to their stated size.

export const FEED_LIMITS = {
  /** Bytes of one feed document, before decoding. */
  bytesMax: 5 * 1024 * 1024,
  /** Items (RSS `item`, Atom `entry`) one document may hold; past it the feed is refused, not cut. */
  itemsMax: 1000,
  /** Elements open at once. Real feeds nest about 6 deep; HTML kept as text never becomes elements. */
  depthMax: 32,
  /** Elements, text runs and comments in one document. */
  nodesMax: 200_000,
  attributesMax: 32,
  attributeCharsMax: 4096,
  nameCharsMax: 128,
  /** Text inside one element, after entities are decoded. */
  textCharsMax: 1_000_000,
  /** One output field (summary, content), after HTML is turned into plain text. */
  fieldCharsMax: 100_000,
  titleCharsMax: 1000,
  urlCharsMax: 2048,
  categoriesMax: 32,
  categoryCharsMax: 200,
  authorCharsMax: 300,
  /** An entry id after it is made into a page address. */
  idCharsMax: 128,
  /** Line breaks in a row kept in plain text; more collapse into one paragraph break. */
  blankLinesMax: 2,
} as const satisfies Record<string, number>;

export const FEED_PROBLEM_CODES = [
  'too-large',
  'not-utf8',
  'other-encoding',
  'bad-character',
  'doctype-subset',
  'entity-declaration',
  'too-deep',
  'too-many-nodes',
  'too-many-attributes',
  'attribute-too-long',
  'name-too-long',
  'text-too-long',
  'malformed',
  'not-a-feed',
  'too-many-items',
] as const;

/**
 * Why a document is not read as a feed. `at` is the 1-based line and column of the place it went wrong, when the
 * problem has one (a document too large has none).
 */
export type FeedProblemCode = (typeof FEED_PROBLEM_CODES)[number];

export interface FeedPlace {
  readonly line: number;
  readonly column: number;
}

export interface FeedProblem {
  readonly code: FeedProblemCode;
  readonly at: FeedPlace | undefined;
}

/** A value or a problem; the same shape as Stacki's Result, declared here so the loader file needs nothing else. */
export type FeedResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: FeedProblem };

/** A broken invariant of the reader itself: a programmer error, never a feed's fault. */
export function feedAssert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error('Feed reader assertion failed: ' + message);
  }
}

/** The 1-based line and column of `index` in `text`; counted only when a problem is reported. */
export function feedPlaceOf(text: string, index: number): FeedPlace {
  feedAssert(index >= 0, 'A place is inside the text');
  const end = Math.min(index, text.length);
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < end; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: end - lineStart + 1 };
}

/** One English sentence per problem: what the loader throws at build time, and Stacki's fallback text. */
export const FEED_PROBLEM_MESSAGES: { readonly [K in FeedProblemCode]: string } = {
  'too-large': 'This feed is larger than 5 MB.',
  'not-utf8': 'This feed is not valid UTF-8 text.',
  'other-encoding': 'This feed uses a text encoding other than UTF-8.',
  'bad-character': 'This feed contains a character XML does not allow.',
  'doctype-subset': 'This feed declares its own document type, which is not read for safety.',
  'entity-declaration': 'This feed declares its own entities, which are not read for safety.',
  'too-deep': 'This feed nests elements more than 32 deep.',
  'too-many-nodes': 'This feed has more than 200,000 elements.',
  'too-many-attributes': 'An element in this feed has more than 32 attributes.',
  'attribute-too-long': 'An attribute in this feed is longer than 4,096 characters.',
  'name-too-long': 'An element name in this feed is longer than 128 characters.',
  'text-too-long': 'An element in this feed holds more than 1,000,000 characters.',
  malformed: 'This feed is not well-formed XML.',
  'not-a-feed': 'This is XML, but not an RSS or Atom feed.',
  'too-many-items': 'This feed has more than 1,000 items.',
};

/** A problem's sentence with its place, for logs and build errors. */
export function feedProblemMessage(problem: FeedProblem): string {
  const sentence = FEED_PROBLEM_MESSAGES[problem.code];
  feedAssert(sentence.length > 0, 'Every problem has a sentence');
  return problem.at === undefined ? sentence : sentence + ' (line ' + problem.at.line + ', column ' + problem.at.column + ')';
}

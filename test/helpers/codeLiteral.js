// Safe pieces for the source text tests build: JavaScript literals, regular
// expressions, and markup stripped to its text.
//
// Goal: many suites write code as a string and run it elsewhere (a page's
// executeJavaScript, `node -e`, an esbuild stub, an HTML <script>), build a
// RegExp from a selector or a path, or read text out of rendered markup. Each
// of those needs the same escaping every time, so it lives here once instead
// of as a hand-rolled replace in every file, where one forgotten character
// (a backslash, a second occurrence, `</script>`) quietly changes the test.
//
// Method: each helper is a pure function of its input whose result means
// exactly what the input meant — a literal that evaluates to the same value,
// a pattern that matches the text literally, markup minus its tags — so a
// suite that switches to it keeps identical assertions.
'use strict';

// JSON.stringify leaves these characters as they are, and each can break the
// code the literal lands in: `<` and `>` can close an HTML <script> or comment
// around it, `/` can end one too (`</script>`), and the two Unicode line
// separators end a line in JavaScript before ES2019 and in some tooling still.
const UNSAFE_LITERAL_CHARACTERS = /[<>/\u2028\u2029]/g;
const LITERAL_ESCAPES = {
  '<': '\\u003C',
  '>': '\\u003E',
  '/': '\\u002F',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

// Every character that has a meaning in a JavaScript regular expression,
// backslash first among them, so no input can change what the pattern means.
const REGEXP_SPECIAL_CHARACTERS = /[\\^$.*+?()[\]{}|/-]/g;

// A tag strip removes one layer per pass; nested or overlapping fragments such
// as `<scr<b>ipt>` can leave a new tag behind, so passes repeat until nothing
// changes. Every pass removes at least one `<`, so the input length bounds the
// passes; the cap below only turns a broken invariant into a loud failure.
const STRIP_PASS_COUNT_MAX = 64;

/**
 * A JavaScript expression that evaluates to `value`: JSON.stringify, with the
 * characters it leaves alone that could end the surrounding script escaped.
 */
function jsLiteral(value) {
  const json = JSON.stringify(value);
  if (typeof json !== 'string') {
    throw new Error(`jsLiteral: ${typeof value} has no JSON form`);
  }
  const literal = json.replace(UNSAFE_LITERAL_CHARACTERS, (character) => LITERAL_ESCAPES[character]);
  // `search` ignores the global flag's lastIndex, unlike `test`.
  if (literal.search(UNSAFE_LITERAL_CHARACTERS) !== -1) {
    throw new Error('jsLiteral: an unsafe character survived escaping');
  }
  return literal;
}

/** `text` with every regular-expression metacharacter escaped, for `new RegExp`. */
function escapeRegExp(text) {
  if (typeof text !== 'string') {
    throw new Error(`escapeRegExp: expected a string, got ${typeof text}`);
  }
  return text.replace(REGEXP_SPECIAL_CHARACTERS, '\\$&');
}

/**
 * `markup` with every match of `pattern` (a global RegExp) removed, repeated
 * until a pass removes nothing, so removal cannot assemble a new match.
 */
function removeAll(markup, pattern) {
  if (!pattern.global) {
    throw new Error('removeAll: the pattern must be global');
  }
  let current = markup;
  for (let pass = 0; pass < STRIP_PASS_COUNT_MAX; pass += 1) {
    const next = current.replace(pattern, '');
    if (next === current) {
      return current;
    }
    current = next;
  }
  throw new Error(`removeAll: still changing after ${STRIP_PASS_COUNT_MAX} passes`);
}

/** The text of `markup`: tags removed until none is left. */
function stripTags(markup) {
  return removeAll(markup, /<[^>]*>/g);
}

/**
 * The text escaped markup shows: tags removed, then the three entities an
 * HTML escaper writes decoded, `&amp;` last so `&amp;lt;` reads as `&lt;`
 * rather than being decoded twice into `<`.
 */
function markupText(markup) {
  return stripTags(markup).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

module.exports = { escapeRegExp, jsLiteral, markupText, removeAll, stripTags };

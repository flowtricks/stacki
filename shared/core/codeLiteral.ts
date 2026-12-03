// Values written into generated JavaScript, and the bodies of string literals Stacki rewrites in place.
//
// `JSON.stringify` gives a correct JavaScript literal, but not one that is safe everywhere code is placed: inside an
// HTML `<script>` or an Astro template, a string holding `</script>` or `<!--` ends or bends the block around it, and
// U+2028 and U+2029 end a line in older JavaScript. `codeLiteral` escapes those characters inside the literal, so it
// reads back as the same value wherever it lands.

import { assert } from './assert';

// The characters JSON leaves as they are that can end the block around generated code. Each becomes its `\u` escape,
// which reads as the same character inside a string literal. Outside strings JSON never holds any of them.
const UNSAFE_CODE_CHARACTERS: Readonly<Record<string, string>> = {
  '<': '\\u003C',
  '>': '\\u003E',
  '/': '\\u002F',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

/** A JSON value as a JavaScript literal that is safe to place in a script, a module or a template expression. */
export function codeLiteral(value: unknown): string {
  const json: unknown = JSON.stringify(value);
  assert(typeof json === 'string', 'codeLiteral: the value has a JSON form');
  const literal = json.replace(/[<>/\u2028\u2029]/g, (character) => UNSAFE_CODE_CHARACTERS[character] ?? character);
  assert(!/[<>/\u2028\u2029]/.test(literal), 'codeLiteral: no unsafe character is left');
  return literal;
}

export type StringQuote = '"' | "'" | '`';

/** Whether a character opens a JavaScript string: a double or single quote, or a template literal's backtick. */
export function isStringQuote(character: string): character is StringQuote {
  return character === '"' || character === "'" || character === '`';
}

// The escapes a link literal may hold that read as one character. Any other (`\n`, a `\u` code, a line continuation)
// means the literal is more than a plain path, and the rewriting caller leaves it as it is.
// `\$` is left out on purpose: in a template literal it guards an interpolation, which the rewrite keeps as written.
const SIMPLE_ESCAPES: Readonly<Record<string, string>> = { '\\\\': '\\', '\\/': '/', "\\'": "'", '\\"': '"', '\\`': '`' };

/** The text a string literal's body spells, when its only escapes stand for one character each; otherwise undefined. */
export function plainStringBody(body: string): string | undefined {
  let plain = '';
  for (let index = 0; index < body.length; index += 1) {
    const character = body.charAt(index);
    if (character === '\\') {
      const meaning = SIMPLE_ESCAPES[body.slice(index, index + 2)];
      if (meaning === undefined) {
        return undefined;
      }
      plain += meaning;
      index += 1;
    } else {
      plain += character;
    }
  }
  assert(plain.length <= body.length, 'plainStringBody: decoding never lengthens the text');
  return plain;
}

/**
 * Text as the body of a string literal in `quote`: every backslash and the closing quote escaped, and `/` written `\/`
 * when the literal spelled its slashes that way. A template literal's `${…}` stays an interpolation, as it was read.
 */
export function stringBody(text: string, quote: StringQuote, options: { readonly escapedSlashes: boolean }): string {
  if (quote !== '`') {
    assert(!/[\r\n\u2028\u2029]/.test(text), 'stringBody: a quoted literal holds no line break');
  }
  let body = text.replace(/\\/g, '\\\\');
  body = body.split(quote).join(`\\${quote}`);
  if (options.escapedSlashes) {
    body = body.split('/').join('\\/');
  }
  assert(plainStringBody(body) === text, 'stringBody: the body reads back as the text');
  return body;
}

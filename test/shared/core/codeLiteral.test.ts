// Goal: values written into generated code read back as the same values and cannot end the block around them, and
// a rewritten string literal's body reads back as the text it was given, whatever backslashes or quotes it holds.
// Code scanning flagged JSON.stringify placed in generated scripts and link bodies that escaped `/` but not `\`.
// Method: codeLiteral round-trips through JSON.parse and through evaluation, and leaves no `</script>`, `<!--`, U+2028
// or U+2029 in its text; plainStringBody accepts single-character escapes and refuses every other kind; stringBody
// escapes backslashes and the closing quote for each quote and reads back exactly, the hostile trailing backslash too.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { codeLiteral, isStringQuote, plainStringBody, stringBody } from '#dist/shared/core/codeLiteral.js';

const LINE_SEPARATOR = String.fromCharCode(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029);

test('codeLiteral reads back as the same value', () => {
  const values: readonly unknown[] = [
    'plain',
    '</script><script>alert(1)</script>',
    '<!-- x -->',
    `a${LINE_SEPARATOR}b${PARAGRAPH_SEPARATOR}c`,
    7,
    true,
    ['/a', { key: '<b>' }],
  ];
  for (const value of values) {
    const literal = codeLiteral(value);
    assert.deepEqual(JSON.parse(literal), value);
    const evaluated: unknown = vm.runInThisContext(`(${literal})`);
    assert.deepEqual(evaluated, value);
  }
});

test('codeLiteral leaves nothing that can end a script, a comment or a line', () => {
  const literal = codeLiteral(`</script><!--${LINE_SEPARATOR}${PARAGRAPH_SEPARATOR}-->`);
  assert.ok(!literal.includes('</'));
  assert.ok(!literal.includes('<!--'));
  assert.ok(!literal.includes(LINE_SEPARATOR));
  assert.ok(!literal.includes(PARAGRAPH_SEPARATOR));
  assert.equal(codeLiteral('plain words'), '"plain words"', 'a value without unsafe characters is plain JSON');
});

test('codeLiteral refuses a value without a JSON form', () => {
  assert.throws(() => codeLiteral(undefined), /Assertion failed: codeLiteral: the value has a JSON form/);
});

test('plainStringBody reads single-character escapes and refuses the rest', () => {
  assert.equal(plainStringBody('\\/blog\\/post'), '/blog/post');
  assert.equal(plainStringBody('it\\\'s \\"x\\" \\\\ \\`'), 'it\'s "x" \\ `');
  assert.equal(plainStringBody('/blog/${slug}'), '/blog/${slug}', 'an interpolation is text to the rewrite');
  assert.equal(plainStringBody('\\n'), undefined);
  assert.equal(plainStringBody('\\u0041'), undefined);
  assert.equal(plainStringBody('\\$'), undefined, 'an escaped interpolation is left as written');
  assert.equal(plainStringBody('trailing\\'), undefined);
});

test('stringBody escapes backslashes and the closing quote, and reads back', () => {
  assert.equal(stringBody('/about', '"', { escapedSlashes: false }), '/about');
  assert.equal(stringBody('/about', '"', { escapedSlashes: true }), '\\/about');
  assert.equal(stringBody('a\\', "'", { escapedSlashes: true }), 'a\\\\', 'a trailing backslash cannot escape the quote');
  assert.equal(stringBody('it\'s "x"', "'", { escapedSlashes: false }), 'it\\\'s "x"');
  assert.equal(stringBody('a`b', '`', { escapedSlashes: false }), 'a\\`b');
  for (const quote of ['"', "'", '`'] as const) {
    for (const text of ['/x', 'a\\b', 'a\\/b', `${quote}/${quote}`, '\\']) {
      for (const escapedSlashes of [false, true]) {
        const body = stringBody(text, quote, { escapedSlashes });
        assert.equal(plainStringBody(body), text);
        const evaluated: unknown = vm.runInThisContext(`${quote}${body}${quote}`);
        assert.equal(evaluated, text);
      }
    }
  }
});

test('a quoted literal refuses a line break', () => {
  assert.throws(() => stringBody('a\nb', '"', { escapedSlashes: false }), /a quoted literal holds no line break/);
  assert.equal(stringBody('a\nb', '`', { escapedSlashes: false }), 'a\nb');
});

test('isStringQuote accepts the three quotes only', () => {
  assert.ok(isStringQuote('"'));
  assert.ok(isStringQuote("'"));
  assert.ok(isStringQuote('`'));
  assert.ok(!isStringQuote(''));
  assert.ok(!isStringQuote('<'));
});

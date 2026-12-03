// Goal: comments, scripts and styles taken out of markup leave no comment, script or style behind, however the pieces
// are nested. Code scanning flagged single-pass removals (`<!<!-- -->-- -->` becomes `<!-- -->`), comments ended only
// at `-->` (browsers also end one at `--!>`), and closing script tags that must be spelled exactly `</script>`.
// Method: plain markup passes through; the hostile shapes code scanning names are removed whole; comments are kept or
// removed as asked; a removing pattern without the global flag is a programmer error.
import assert from 'node:assert/strict';
import test from 'node:test';
import { removeUntilStable, withoutHtmlComments, withoutRawTextElements } from '#dist/shared/core/markupStrip.js';

test('markup without comments or raw-text elements passes through', () => {
  assert.equal(withoutHtmlComments('<p>Hello</p>'), '<p>Hello</p>');
  assert.equal(withoutRawTextElements('<p>a</p>', ['script', 'style'], { comments: 'remove' }), '<p>a</p>');
  assert.equal(withoutHtmlComments(''), '');
});

test('a comment that a removal would rebuild is removed too', () => {
  assert.equal(withoutHtmlComments('<!<!-- x -->-- y -->z'), 'z');
  assert.equal(withoutHtmlComments('a<!-- one -->b<!-- two -->c'), 'abc');
});

test('a comment ends at --!> as browsers end it', () => {
  assert.equal(withoutHtmlComments('<!-- x --!><script src="https://example.com/a.js"></script>'), '<script src="https://example.com/a.js"></script>');
});

test('a script or style ends at a closing tag in any case and with junk before its >', () => {
  const hostile = '<p>a</p><SCRIPT>x()</SCRIPT ><script>y()</script\t\n bar><style>p{}</style foo><p>b</p>';
  assert.equal(withoutRawTextElements(hostile, ['script', 'style'], { comments: 'keep' }), '<p>a</p><p>b</p>');
});

test('nested pieces that a removal would join are removed too', () => {
  assert.equal(withoutRawTextElements('<scr<script>x</script>ipt>alert(1)</script>', ['script'], { comments: 'keep' }), '');
  assert.equal(withoutRawTextElements('<scr<!-- -->ipt>alert(1)</script>', ['script'], { comments: 'remove' }), '');
});

test('comments are kept when asked', () => {
  assert.equal(withoutRawTextElements('<!-- note --><style>p{}</style>', ['style'], { comments: 'keep' }), '<!-- note -->');
});

test('a removing pattern must be global', () => {
  assert.throws(() => removeUntilStable('a', /a/), /Assertion failed: removeUntilStable: the pattern removes every match in a pass/);
  assert.equal(removeUntilStable('aabb', /ab/g), '', 'the removal that joins a new match removes it too');
});

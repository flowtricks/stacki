// Goal: a failure answered to a client says the error's own sentence and never a stack trace. Code scanning
// (js/stack-trace-exposure) flagged replies built with `String(error)`, which prints whatever a thrown object prints.
// Method: an Error gives its message (an empty one the fallback); a thrown object whose printing carries a stack,
// a thrown string and undefined all give the fallback; the apps wire message keeps the same rule.
import assert from 'node:assert/strict';
import test from 'node:test';
import { errorMessage } from '#dist/shared/core/errorText.js';
import { appsFailureMessage } from '#dist/shared/properties/apps.js';

const STACKED = { toString: () => 'Error: boom\n    at secret (/srv/studio/internal.js:10:5)' };

test('an Error gives its own message, never its stack', () => {
  const error = new Error('The file is too large.');
  assert.equal(errorMessage(error, 'Failed.'), 'The file is too large.');
  assert.ok(!errorMessage(error, 'Failed.').includes(' at '));
  assert.equal(errorMessage(new Error(''), 'Failed.'), 'Failed.');
});

test('anything else thrown gives the fallback and is never printed', () => {
  for (const thrown of [STACKED, 'a thrown string', undefined, 42]) {
    assert.equal(errorMessage(thrown, 'Failed.'), 'Failed.');
  }
});

test('the fallback is a sentence', () => {
  assert.throws(() => errorMessage(new Error('x'), ''), /Assertion failed: errorMessage: the fallback is a sentence/);
});

test('the apps failure message never prints a thrown object', () => {
  assert.equal(appsFailureMessage(STACKED), 'The app operation failed.');
  assert.equal(appsFailureMessage(new Error('Not installed')), 'Not installed');
});

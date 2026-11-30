// Goal: the key parser (shared/properties/ai/claudeApiKey.ts) accepts an Anthropic API key and nothing else: right
// prefix, allowed characters, within the bounds; subscription tokens, admin keys, other providers' keys and anything
// pasted by mistake are refused, with a reason that never contains the value.
// Methodology: known-good keys (made up), then the negative space: each boundary of length, every kind of wrong
// prefix and character, non-strings, and the redaction of keys quoted back by another program's output.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLAUDE_API_KEY_LIMITS, CLAUDE_API_KEY_REFUSALS, parseClaudeApiKey, withoutClaudeApiKeys } from '#dist/shared/properties/ai/claudeApiKey.js';

const GOOD = 'sk-ant-api03-made-up-for-this-test_AbC-123';

test('a key shaped like an Anthropic API key is accepted, trimmed of the whitespace a copy adds', () => {
  for (const input of [GOOD, `  ${GOOD}\n`, `\t${GOOD}\r\n`, 'sk-ant-api03-' + 'a'.repeat(100)]) {
    const parsed = parseClaudeApiKey(input);
    assert.ok(parsed.ok, input);
    assert.equal(parsed.value, input.trim());
  }
});

test('length is bounded on both sides', () => {
  const prefix = 'sk-ant-';
  const shortest = prefix + 'a'.repeat(CLAUDE_API_KEY_LIMITS.charsMin - prefix.length);
  const longest = prefix + 'a'.repeat(CLAUDE_API_KEY_LIMITS.charsMax - prefix.length);
  assert.ok(parseClaudeApiKey(shortest).ok, 'the shortest key');
  assert.ok(parseClaudeApiKey(longest).ok, 'the longest key');
  assert.deepEqual(parseClaudeApiKey(shortest.slice(1)), { ok: false, error: 'length' });
  assert.deepEqual(parseClaudeApiKey(`${longest}a`), { ok: false, error: 'length' });
  assert.deepEqual(parseClaudeApiKey('sk-ant-'.padEnd(100_000, 'a')), { ok: false, error: 'length' }, 'a pasted page never reaches the pattern');
});

test('empty, wrong, and mistaken values are refused', () => {
  assert.deepEqual(parseClaudeApiKey(''), { ok: false, error: 'empty' });
  assert.deepEqual(parseClaudeApiKey('   \n'), { ok: false, error: 'empty' });
  for (const input of [
    'sk-proj-' + 'a'.repeat(40), // Another provider's key.
    'SK-ANT-' + 'a'.repeat(40), // Case matters.
    'sk-ant-oat01-' + 'a'.repeat(40), // A subscription token is not an API key.
    'sk-ant-admin01-' + 'a'.repeat(40), // An admin key cannot send messages.
    'sk-ant-api03-has a space-inside-it-1234',
    'sk-ant-api03-has\nnewline-inside-it-1234',
    'sk-ant-api03-quote"inside-it-1234567',
    'sk-ant-api03-ünïcode-inside-it-1234567',
    'xsk-ant-api03-' + 'a'.repeat(40),
    '"sk-ant-api03-' + 'a'.repeat(40) + '"',
    'Bearer sk-ant-api03-' + 'a'.repeat(40),
    'ANTHROPIC_API_KEY=sk-ant-api03-' + 'a'.repeat(40),
  ]) {
    assert.deepEqual(parseClaudeApiKey(input), { ok: false, error: 'shape' }, input);
  }
  for (const input of [undefined, Number.NaN, 7, true, {}, [], ['sk-ant-api03-' + 'a'.repeat(40)]]) {
    assert.deepEqual(parseClaudeApiKey(input), { ok: false, error: 'shape' }, String(input));
  }
});

test('a refusal is only a reason, never the value', () => {
  assert.deepEqual([...CLAUDE_API_KEY_REFUSALS], ['empty', 'length', 'shape']);
  const refused = parseClaudeApiKey('sk-ant-oat01-' + 'z'.repeat(40));
  assert.ok(!refused.ok);
  assert.equal(JSON.stringify(refused).includes('zzz'), false);
});

test('anything shaped like a key is left out of text another program printed', () => {
  assert.equal(withoutClaudeApiKeys(`Invalid API key ${GOOD} for this request`), 'Invalid API key [key] for this request');
  assert.equal(withoutClaudeApiKeys('two sk-ant-aaaaaaaa and sk-ant-bbbbbbbb-cc'), 'two [key] and [key]');
  assert.equal(withoutClaudeApiKeys('no key here, sk-ant- alone stays'), 'no key here, sk-ant- alone stays');
});

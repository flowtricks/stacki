// Goal: every name and value a person types for a REST source's key is checked at the boundary, and a refusal names
// the rule, never the text. Header names are tokens safeFetch will send (no CR/LF, no reserved names); query
// parameter names need no encoding; `.env` names are private (never PUBLIC_); values are one line of visible ASCII
// within the bound. A new key's variable is free and private; the descriptor round-trips each placement.
// Method: known-good inputs pass; each bad shape fails with its code (CRLF, NUL, spaces, reserved, overlong, empty,
// PUBLIC_, lower case, non-ASCII); generated names are checked against taken sets.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  keyDescriptor,
  keyEnvNameFor,
  keyOfDescriptor,
  keyRequest,
  parseKeyEnvName,
  parseKeyHeaderName,
  parseKeyParamName,
  parseKeyValue,
} from '#dist/shared/properties/cmsSources/rest/restKey.js';

test('header names are tokens safeFetch sends', () => {
  assert.deepEqual(parseKeyHeaderName('X-API-Key'), { ok: true, value: 'X-API-Key' });
  assert.deepEqual(parseKeyHeaderName(' Authorization '), { ok: true, value: 'Authorization' });
  for (const bad of [
    '',
    'X API',
    'X-Key\r\nSet-Cookie: a=b',
    'X\nY',
    'X\0Y',
    'Host',
    'cookie',
    'Content-Length',
    'Proxy-Authorization',
    'If-None-Match',
    '1Key',
    'Ключ',
    'x'.repeat(65),
  ]) {
    assert.deepEqual(parseKeyHeaderName(bad), { ok: false, error: 'header-name' }, JSON.stringify(bad));
  }
});

test('query parameter names never need encoding', () => {
  assert.deepEqual(parseKeyParamName('api_key'), { ok: true, value: 'api_key' });
  assert.deepEqual(parseKeyParamName('key.v2~x-y'), { ok: true, value: 'key.v2~x-y' });
  for (const bad of ['', 'a&b', 'a=b', 'a#b', 'a b', 'a\r\nb', 'a%20', 'ключ', 'x'.repeat(65)]) {
    assert.deepEqual(parseKeyParamName(bad), { ok: false, error: 'param-name' }, JSON.stringify(bad));
  }
});

test('.env names are private variable names', () => {
  assert.deepEqual(parseKeyEnvName('STACKI_API_PRODUCTS'), { ok: true, value: 'STACKI_API_PRODUCTS' });
  assert.deepEqual(parseKeyEnvName('PUBLIC_SHOP_KEY'), { ok: false, error: 'env-public' });
  for (const bad of ['', 'shop_key', 'SHOP-KEY', '1KEY', 'KEY\n', 'K'.repeat(129)]) {
    assert.deepEqual(parseKeyEnvName(bad), { ok: false, error: 'env-name' }, JSON.stringify(bad));
  }
});

test('key values are one line of visible ASCII, within the bound', () => {
  assert.deepEqual(parseKeyValue('  sk_live_abc123  '), { ok: true, value: 'sk_live_abc123' });
  assert.deepEqual(parseKeyValue('   '), { ok: false, error: 'value-empty' });
  assert.deepEqual(parseKeyValue('a\r\nb'), { ok: false, error: 'value-chars' });
  assert.deepEqual(parseKeyValue('a\tb'), { ok: false, error: 'value-chars' });
  assert.deepEqual(parseKeyValue('clé'), { ok: false, error: 'value-chars' });
  assert.deepEqual(parseKeyValue('k'.repeat(4097)), { ok: false, error: 'value-long' });
  // The refusal is the rule's code only: a typed value never reaches an error.
  const refused = parseKeyValue('secret\nvalue');
  assert.equal(JSON.stringify(refused).includes('secret'), false);
});

test('a new key gets a free, private STACKI_API_ name', () => {
  assert.equal(keyEnvNameFor('products', new Set()), 'STACKI_API_PRODUCTS');
  assert.equal(keyEnvNameFor('blogPosts', new Set()), 'STACKI_API_BLOG_POSTS');
  assert.equal(keyEnvNameFor('products', new Set(['STACKI_API_PRODUCTS'])), 'STACKI_API_PRODUCTS_2');
  assert.equal(keyEnvNameFor('products', new Set(['STACKI_API_PRODUCTS', 'STACKI_API_PRODUCTS_2'])), 'STACKI_API_PRODUCTS_3');
  assert.equal(keyEnvNameFor('', new Set()), 'STACKI_API_KEY');
});

test('each placement round-trips through the descriptor, and sends the key one way only', () => {
  const keys = [{ kind: 'none' }, { kind: 'bearer', env: 'K' }, { kind: 'header', name: 'X-Key', env: 'K' }, { kind: 'query', name: 'key', env: 'K' }] as const;
  for (const key of keys) {
    assert.deepEqual(keyOfDescriptor(keyDescriptor(key)), key);
  }
  assert.deepEqual(keyRequest({ kind: 'bearer', env: 'K' }, 'v'), { header: { name: 'Authorization', value: 'Bearer v' }, param: undefined });
  assert.deepEqual(keyRequest({ kind: 'query', name: 'key', env: 'K' }, 'v'), { header: undefined, param: { name: 'key', value: 'v' } });
  assert.throws(() => keyRequest({ kind: 'none' }, 'v'), /only a source with a key/);
  assert.throws(() => keyRequest({ kind: 'bearer', env: 'K' }, ''), /a key has a value/);
});

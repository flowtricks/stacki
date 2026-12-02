// Goal: the contract of Claude API billing (shared/ipc/claudeBillingChannel.ts, docs/contracts.md "Claude billing") lets
// through only what main means to hear and say. The one that matters most: turning pay-per-use on is a request that
// cannot be written without the confirmation, so no code path can switch billing on by leaving something out.
// Methodology: known-good and each known-bad request through the shared payload inventory (the same parser main's
// registrar runs), then the replies the renderer reads, including shapes a mismatched build might send. Every key
// here is made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BILLING_ACKNOWLEDGEMENT,
  CLAUDE_BILLING_FAILURES,
  parseClaudeBillingReply,
  parseClaudeBillingRequest,
  parseClaudeBillingState,
} from '#dist/shared/ipc/claudeBillingChannel.js';
import { parseIpcPayload } from '#dist/shared/ipc/ipcPayloads.js';

const KEY = 'sk-ant-api03-made-up-for-this-test';

test('the channel is in the payload inventory and reads, disables and removes with nothing else', () => {
  for (const kind of ['read', 'disable', 'remove'] as const) {
    assert.deepEqual(parseIpcPayload('ai:billing', { kind }), { kind });
    // Extra fields are dropped, never passed on.
    assert.deepEqual(parseIpcPayload('ai:billing', { kind, key: KEY, acknowledgement: BILLING_ACKNOWLEDGEMENT }), { kind });
  }
});

test('enabling needs the acknowledgement: without it, or with any other, the request does not parse', () => {
  assert.deepEqual(parseIpcPayload('ai:billing', { kind: 'enable', acknowledgement: BILLING_ACKNOWLEDGEMENT }), {
    kind: 'enable',
    acknowledgement: BILLING_ACKNOWLEDGEMENT,
  });
  assert.deepEqual(parseIpcPayload('ai:billing', { kind: 'enable', acknowledgement: BILLING_ACKNOWLEDGEMENT, key: KEY }), {
    kind: 'enable',
    acknowledgement: BILLING_ACKNOWLEDGEMENT,
    key: KEY,
  });
  for (const acknowledgement of [undefined, true, false, '', 'yes', 'BILLED-PER-TOKEN', 1, {}]) {
    assert.throws(
      () => parseClaudeBillingRequest({ kind: 'enable', acknowledgement, key: KEY }),
      /confirmation/,
      `acknowledgement ${JSON.stringify(acknowledgement)}`,
    );
  }
  assert.throws(() => parseClaudeBillingRequest({ kind: 'enable', key: KEY }), /confirmation/, 'a key alone enables nothing');
});

test('the key is bounded at the boundary, and nothing else shaped like a request passes', () => {
  assert.throws(() => parseClaudeBillingRequest({ kind: 'enable', acknowledgement: BILLING_ACKNOWLEDGEMENT, key: 'k'.repeat(5_000) }));
  assert.throws(() => parseClaudeBillingRequest({ kind: 'enable', acknowledgement: BILLING_ACKNOWLEDGEMENT, key: 42 }));
  for (const bad of [undefined, Number.NaN, 'enable', 7, [], {}, { kind: 'on' }, { kind: 'Enable' }, { kind: ['read'] }]) {
    assert.throws(() => parseClaudeBillingRequest(bad), JSON.stringify(bad));
  }
});

test('a refusal never quotes the key', () => {
  for (const request of [
    { kind: 'enable', acknowledgement: 'no', key: KEY },
    { kind: 'enable', acknowledgement: BILLING_ACKNOWLEDGEMENT, key: `${KEY}${'k'.repeat(400)}` },
  ]) {
    try {
      parseClaudeBillingRequest(request);
      assert.fail('should have been refused');
    } catch (error: unknown) {
      assert.equal(String(error).includes('sk-ant-'), false);
    }
  }
});

test('the state and reply the renderer reads: known shapes pass, every other fails', () => {
  assert.deepEqual(parseClaudeBillingState({ kind: 'api-key' }), { kind: 'api-key' });
  assert.deepEqual(parseClaudeBillingState({ kind: 'unavailable' }), { kind: 'unavailable' });
  assert.deepEqual(parseClaudeBillingState({ kind: 'subscription', key: 'saved' }), { kind: 'subscription', key: 'saved' });
  assert.deepEqual(parseClaudeBillingState({ kind: 'subscription', key: 'none' }), { kind: 'subscription', key: 'none' });
  // A reply that smuggled a key through is read as the state alone.
  assert.deepEqual(parseClaudeBillingState({ kind: 'api-key', key: KEY }), { kind: 'api-key' });
  for (const bad of [{ kind: 'subscription' }, { kind: 'subscription', key: 'maybe' }, { kind: 'other' }, 'api-key', undefined]) {
    assert.throws(() => parseClaudeBillingState(bad), JSON.stringify(bad));
  }
  assert.deepEqual(parseClaudeBillingReply({ ok: true, value: { kind: 'api-key' } }), { ok: true, value: { kind: 'api-key' } });
  for (const error of CLAUDE_BILLING_FAILURES) {
    assert.deepEqual(parseClaudeBillingReply({ ok: false, error }), { ok: false, error });
  }
  assert.throws(() => parseClaudeBillingReply({ ok: false, error: 'boom' }));
  assert.throws(() => parseClaudeBillingReply({ ok: true, value: { kind: 'bill-everything' } }));
  assert.throws(() => parseClaudeBillingReply('ok'));
});

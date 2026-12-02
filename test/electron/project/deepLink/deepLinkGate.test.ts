// Goal: the order in which `stacki://` links are asked about (electron/project/deepLink/deepLinkGate.ts): one at a
// time, one waiting (a newer one replaces it), a cooldown after Cancel for the same link, bounded, and an offer left
// unanswered too long stops blocking.
// Method: drive the gate with a fake clock through each sequence and check every answer; violated preconditions throw.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEEP_LINK_GATE_LIMITS, createDeepLinkGate } from '#dist/electron/project/deepLink/deepLinkGate.js';

test('one link at a time; the next waits, and a newer one replaces it', () => {
  const gate = createDeepLinkGate<string>();
  assert.deepEqual(gate.arrive('a', 'A', 0), { kind: 'start' });
  assert.equal(gate.busy(), true);
  assert.deepEqual(gate.arrive('b', 'B', 1), { kind: 'wait', replaced: false });
  assert.deepEqual(gate.arrive('c', 'C', 2), { kind: 'wait', replaced: true });
  gate.offered(3);
  assert.deepEqual(gate.finish('done', 4), { kind: 'start', key: 'c', link: 'C' });
  assert.equal(gate.busy(), true);
  assert.deepEqual(gate.finish('done', 5), { kind: 'none' });
  assert.equal(gate.busy(), false);
});

test('a canceled link is cooled down, then allowed again', () => {
  const gate = createDeepLinkGate<string>();
  gate.arrive('a', 'A', 0);
  gate.offered(0);
  gate.finish('canceled', 100);
  assert.deepEqual(gate.arrive('a', 'A', 100 + DEEP_LINK_GATE_LIMITS.cooldownMs - 1), { kind: 'cooldown' });
  assert.equal(gate.busy(), false);
  assert.deepEqual(gate.arrive('b', 'B', 200), { kind: 'start' }, 'another link is not held back');
  gate.finish('done', 201);
  assert.deepEqual(gate.arrive('a', 'A', 100 + DEEP_LINK_GATE_LIMITS.cooldownMs + 1), { kind: 'start' });
});

test('a waiting link that is the one just canceled is answered by its cooldown', () => {
  const gate = createDeepLinkGate<string>();
  gate.arrive('a', 'A', 0);
  gate.offered(0);
  gate.arrive('a', 'A', 1);
  assert.deepEqual(gate.finish('canceled', 2), { kind: 'cooldown' });
  assert.equal(gate.busy(), false);
});

test('the cooldown list is bounded: the oldest canceled link is forgotten first', () => {
  const gate = createDeepLinkGate<string>();
  for (let index = 0; index <= DEEP_LINK_GATE_LIMITS.cooldownEntriesMax; index++) {
    gate.arrive(`k${index}`, 'L', index);
    gate.finish('canceled', index);
  }
  assert.deepEqual(gate.arrive('k0', 'L', 100), { kind: 'start' }, 'the oldest entry made room');
  gate.finish('done', 101);
  assert.deepEqual(gate.arrive(`k${DEEP_LINK_GATE_LIMITS.cooldownEntriesMax}`, 'L', 102), { kind: 'cooldown' });
});

test('an offer nobody answers stops blocking after its age limit', () => {
  const gate = createDeepLinkGate<string>();
  gate.arrive('a', 'A', 0);
  gate.offered(0);
  assert.deepEqual(gate.arrive('b', 'B', DEEP_LINK_GATE_LIMITS.offerAgeMsMax), { kind: 'wait', replaced: false });
  assert.deepEqual(gate.arrive('c', 'C', DEEP_LINK_GATE_LIMITS.offerAgeMsMax + 1), { kind: 'start' });
});

test('finishing or offering with nothing active is a programmer error', () => {
  const gate = createDeepLinkGate<string>();
  assert.throws(() => gate.finish('done', 0), /Assertion failed: DeepLinkGate.finish: a link is active/);
  assert.throws(() => gate.offered(0), /Assertion failed: DeepLinkGate.offered: a link is active/);
  assert.throws(() => gate.arrive('', 'A', 0), /Assertion failed: DeepLinkGate.arrive: a key/);
});

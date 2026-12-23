// Goal: a model or mode picked in a chat changes that chat. The regression: a chat with messages whose session had not
// reported its settings yet (just reopened) sent the pick only to what the next new chat remembers, so the next message
// still used the old model.
// Methodology: the pure choice is checked for all four states of a chat.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickTarget } from '../../../src/features/ai/composer/pickTarget.ts';

test('a pick reaches the chat unless it has neither a session nor a message', () => {
  assert.equal(pickTarget({ live: true, started: true }), 'chat');
  assert.equal(pickTarget({ live: true, started: false }), 'chat');
  assert.equal(pickTarget({ live: false, started: true }), 'chat');
  assert.equal(pickTarget({ live: false, started: false }), 'next-chats');
});

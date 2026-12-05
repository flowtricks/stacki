// Goal: a replayed history (`session/load`) becomes turns in the transcript:
// each message of the person, gathered from its chunks by message id, opens a
// turn; the agent's updates land in the open turn; a history that begins with
// the agent gets a turn with no message of the person; `finish` closes the last
// turn; a subagent's prompt stays inside the turn; the recorder refuses use
// after `finish`.
// Methodology: the `ReplayRecorder` from dist/, driven with updates parsed by
// the wire parser, a counting clock and a `convert` that tags each update with
// the turn it was given. Every event is run back through `parseChatEvent`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayRecorder } from '#dist/electron/handlers/ai/replayRecorder.js';
import { parseSessionNotification } from '#dist/shared/properties/ai/acpWire.js';
import { AI_LIMITS } from '#dist/shared/properties/ai/aiLimits.js';
import { type ChatEvent, parseChatEvent, toTurnId, type TurnId } from '#dist/shared/properties/ai/chatModel.js';

type Update = Parameters<ReplayRecorder['take']>[0];
type Event = ChatEvent;

function updateOf(body: Record<string, unknown>): Update {
  const parsed = parseSessionNotification({ sessionId: 's', update: body });
  assert.ok(parsed.ok);
  return parsed.value.update;
}

function userChunk(text: string, messageId?: string, parent?: string): Update {
  return updateOf({
    sessionUpdate: 'user_message_chunk',
    content: { type: 'text', text },
    ...(messageId === undefined ? {} : { messageId }),
    ...(parent === undefined ? {} : { _meta: { claudeCode: { parentToolUseId: parent } } }),
  });
}

function agentChunk(text: string): Update {
  return updateOf({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
}

function recorder(): ReplayRecorder {
  let turns = 0;
  let clock = 0;
  return new ReplayRecorder({
    newTurn: () => {
      turns += 1;
      return toTurnId(`t${String(turns).padStart(16, '0')}`);
    },
    now: () => {
      clock += 1;
      return clock;
    },
  });
}

// Each converted update becomes an agent `text` event of the turn it was given, so the test sees where it landed.
function convert(update: Update, turn: TurnId): readonly Event[] {
  assert.equal(update.kind, 'message');
  return [{ kind: 'text', turn, role: 'agent', text: 'agent words' }];
}

function play(updates: readonly Update[]): readonly Event[] {
  const replay = recorder();
  const events = updates.flatMap((update) => replay.take(update, convert));
  return [...events, ...replay.finish()];
}

function shape(events: readonly Event[]): readonly string[] {
  return events.map((event) => {
    const stored: unknown = JSON.parse(JSON.stringify(event));
    assert.equal(parseChatEvent(stored).kind, event.kind);
    // The recorder writes only turn events; a kind without a turn shows as `-` and fails the comparison.
    const turn = ('turn' in event ? event.turn : undefined)?.slice(-1) ?? '-';
    return event.kind === 'user' ? `${turn}:user:${event.text}` : `${turn}:${event.kind}`;
  });
}

test('chunks of one message make one turn; the next message id starts the next turn', () => {
  const events = play([userChunk('Fix the', 'm1'), userChunk('hero', 'm1'), agentChunk('a'), userChunk('Thanks', 'm2'), agentChunk('b')]);
  assert.deepEqual(shape(events), ['1:turn-start', '1:user:Fix the\nhero', '1:text', '1:turn-end', '2:turn-start', '2:user:Thanks', '2:text', '2:turn-end']);
});

test('two messages of the person in a row are two turns, and the last one is written by finish', () => {
  const events = play([userChunk('One', 'm1'), userChunk('Two', 'm2')]);
  assert.deepEqual(shape(events), ['1:turn-start', '1:user:One', '1:turn-end', '2:turn-start', '2:user:Two', '2:turn-end']);
});

test('a chunk without a message id joins the message being gathered', () => {
  const events = play([userChunk('Start', 'm1'), userChunk('more'), agentChunk('a')]);
  assert.deepEqual(shape(events), ['1:turn-start', '1:user:Start\nmore', '1:text', '1:turn-end']);
});

test('a history that begins with the agent gets a turn with no message of the person', () => {
  const events = play([agentChunk('resumed'), userChunk('Go on', 'm1'), agentChunk('b')]);
  assert.deepEqual(shape(events), ['1:turn-start', '1:text', '1:turn-end', '2:turn-start', '2:user:Go on', '2:text', '2:turn-end']);
});

test('a subagent prompt is converted inside the open turn, never a turn of the person', () => {
  const replay = recorder();
  const seen: string[] = [];
  const events = [
    ...replay.take(userChunk('Audit the site', 'm1'), convert),
    ...replay.take(userChunk('Check the links', 'm9', 'toolu_1'), (update, turn) => {
      assert.equal(update.kind, 'message');
      seen.push(turn);
      return [];
    }),
    ...replay.finish(),
  ];
  assert.deepEqual(shape(events), ['1:turn-start', '1:user:Audit the site', '1:turn-end']);
  assert.equal(seen.length, 1);
  assert.equal(seen[0]?.slice(-1), '1');
});

test('an empty replay writes nothing, and a long message is cut to the prompt limit', () => {
  assert.deepEqual(play([]), []);
  const long = 'x'.repeat(AI_LIMITS.promptCharsMax + 10);
  const user = play([userChunk(long, 'm1')]).find((event) => event.kind === 'user');
  assert.ok(user !== undefined && user.kind === 'user');
  assert.equal(user.text.length, AI_LIMITS.promptCharsMax);
});

test('the recorder refuses an update after finish, and a second finish', () => {
  const replay = recorder();
  replay.finish();
  assert.throws(() => replay.take(agentChunk('late'), convert), /ReplayRecorder\.take: the replay has not finished/);
  assert.throws(() => replay.finish(), /ReplayRecorder\.finish: once/);
});

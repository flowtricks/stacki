// Goal: a catch-up adds only the replayed turns a chat does not hold. A replayed turn is held when it carries an agent
// message id the chat holds, or, for an agent that renames its messages on replay (Codex), when its whole answer is one
// the chat holds, whitespace aside. A turn the chat does not hold is added only after a held one, or after a compaction
// no held turn follows; a replay that matches nothing adds nothing. `heldTurns` reads what a transcript holds, and
// `parseSessionSeen` reads the chat record's mark, refusing every damaged shape.
// Methodology: the `ReplaySieve` from dist/ is given events as a replay recorder emits them (turn-start, user, text,
// compaction, turn-end), in one call and split across calls, then `finish` releases the turns that waited behind a
// compaction and counts the kept turns. The negative space: a replay that matches nothing, a compaction older than a
// held turn, an unfinished compaction, a new turn whose answer repeats a held one, an event outside a turn, a turn left
// open at `finish`, a mark of the wrong types.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplaySieve, heldTurns } from '#dist/electron/handlers/ai/replaySieve.js';
import { parseSessionSeen } from '#dist/electron/handlers/ai/chatStore.js';
import { type ChatEvent, type TurnId, toTurnId } from '#dist/shared/properties/ai/chatModel.js';

/** A turn id named `t<n>` here: the number padded to the 16 hex digits a turn id holds, and back. */
const turnIdOf = (name: string): TurnId => toTurnId(`t${name.slice(1).padStart(16, '0')}`);
const nameOf = (turn: TurnId): string => `t${Number.parseInt(String(turn).slice(1), 16)}`;

/** One turn: the person's words, the agent's answer in `chunks` (each with the id `message`, or none) and the turn's end. */
function turnOf(name: string, message: string | undefined, chunks: readonly string[] = [`answered ${name}`]): readonly ChatEvent[] {
  const turn = turnIdOf(name);
  return [
    { kind: 'turn-start', turn, at: 1 },
    { kind: 'user', turn, text: `asked ${name}`, attachments: [], at: 1 },
    ...chunks.map((text): ChatEvent => ({ kind: 'text', turn, role: 'agent', text, ...(message === undefined ? {} : { message }) })),
    { kind: 'turn-end', turn, stop: 'end_turn', message: undefined, at: 1 },
  ];
}

/** A turn with only a compaction in it, as a compacted session's replay opens: `status` as the agent reported it. */
function compactionOf(name: string, status: 'completed' | 'in_progress' = 'completed'): readonly ChatEvent[] {
  const turn = turnIdOf(name);
  return [
    { kind: 'turn-start', turn, at: 1 },
    { kind: 'compaction', turn, id: 'summary-1', status, at: 1 },
    { kind: 'turn-end', turn, stop: 'end_turn', message: undefined, at: 1 },
  ];
}

const turnsOf = (events: readonly ChatEvent[]): readonly string[] => events.flatMap((event) => (event.kind === 'turn-start' ? [nameOf(event.turn)] : []));

/** What a chat holding the turns `events` recognises. */
const sieveOf = (events: readonly ChatEvent[]): ReplaySieve => new ReplaySieve(heldTurns(events));

test('by id: held turns are skipped, and a turn of unknown ids after them is kept whole', () => {
  const sieve = sieveOf([...turnOf('t1', 'a1'), ...turnOf('t2', 'a2')]);
  const kept = sieve.take([...turnOf('t1', 'a1'), ...turnOf('t2', 'a2'), ...turnOf('t3', 'a3')]);
  assert.deepEqual(turnsOf(kept), ['t3']);
  assert.equal(kept.length, 4, 'the kept turn comes whole: start, words, answer, end');
  assert.deepEqual(sieve.finish(), { events: [], turns: 1 });
});

test('a turn is decided at its end, so events may arrive split across calls', () => {
  const sieve = sieveOf(turnOf('t1', 'a1'));
  const events = [...turnOf('t1', 'a1'), ...turnOf('t2', 'a2')];
  const kept = events.flatMap((event) => sieve.take([event]));
  assert.deepEqual(turnsOf(kept), ['t2']);
  assert.equal(sieve.finish().turns, 1);
});

test('by answer: turns said in Stacki and replayed under new ids are held, however the answer was cut', () => {
  // Live, Codex streamed the answer in chunks under its own ids; replayed, it numbers each message anew.
  const live = [...turnOf('t1', 'live-1', ['Looking at', ' the hero.']), ...turnOf('t2', 'live-2', ['Done:\n', 'three edits.'])];
  const sieve = sieveOf(live);
  const replay = [...turnOf('t1', 'item-2', ['Looking at the\nhero.']), ...turnOf('t2', 'item-4', ['Done: three edits.']), ...turnOf('t3', 'item-6')];
  assert.deepEqual(turnsOf(sieve.take(replay)), ['t3']);
  assert.equal(sieve.finish().turns, 1);
  // An agent that sends no ids is matched the same way.
  const plain = sieveOf(live);
  assert.deepEqual(turnsOf(plain.take([...turnOf('t1', undefined, ['Looking at the hero.']), ...turnOf('t3', undefined)])), ['t3']);
});

test('nothing is added before a held turn: a replay that matches nothing adds nothing', () => {
  const held = [...turnOf('t1', 'a1'), ...turnOf('t2', 'a2')];
  const renamed = sieveOf(held);
  assert.deepEqual(renamed.take([...turnOf('t1', 'x1', ['other words']), ...turnOf('t2', 'x2', ['more words'])]), [], 'never the whole conversation again');
  assert.deepEqual(renamed.finish(), { events: [], turns: 0 });
  const unplaced = sieveOf(held);
  assert.deepEqual(unplaced.take(turnOf('t3', 'a3')), [], 'no held turn and no compaction: nothing places it');
  assert.deepEqual(unplaced.finish(), { events: [], turns: 0 });
  // A turn before the first held one is left out too, even when unknown.
  const before = sieveOf(held);
  assert.deepEqual(turnsOf(before.take([...turnOf('t0', 'a0'), ...turnOf('t1', 'a1'), ...turnOf('t3', 'a3')])), ['t3']);
});

test('a compaction no held turn follows was made after the chat: it and every turn after it are added at the end', () => {
  const held = [...turnOf('t1', 'a1'), ...turnOf('t2', 'a2')];
  const sieve = sieveOf(held);
  assert.deepEqual(sieve.take([...compactionOf('t5'), ...turnOf('t6', 'a6'), ...turnOf('t7', 'a7')]), [], 'they wait for the end of the replay');
  const end = sieve.finish();
  assert.deepEqual(turnsOf(end.events), ['t5', 't6', 't7']);
  assert.equal(end.turns, 3);
  assert.deepEqual(sieve.finish(), { events: [], turns: 3 }, 'released once');
});

test("a compaction a held turn follows is older than the chat's turns: only the turns after the held one are added", () => {
  const held = [...turnOf('t1', 'a1'), ...turnOf('t2', 'a2')];
  const sieve = sieveOf(held);
  const kept = sieve.take([...compactionOf('t5'), ...turnOf('t6', 'x6'), ...turnOf('t2', 'a2'), ...turnOf('t7', 'a7')]);
  assert.deepEqual(turnsOf(kept), ['t7'], 'the compaction and the unknown turn before the held one are dropped');
  assert.deepEqual(sieve.finish(), { events: [], turns: 1 });
  // An unfinished compaction places nothing.
  const unfinished = sieveOf(held);
  unfinished.take([...compactionOf('t5', 'in_progress'), ...turnOf('t6', 'a6')]);
  assert.deepEqual(unfinished.finish(), { events: [], turns: 0 });
  // After a held turn, a later compaction is new like any unknown turn, and is added at once.
  const later = sieveOf(held);
  assert.deepEqual(turnsOf(later.take([...turnOf('t2', 'a2'), ...compactionOf('t5'), ...turnOf('t6', 'a6')])), ['t5', 't6']);
  assert.deepEqual(later.finish(), { events: [], turns: 2 });
});

test('a turn with no answer is new after a held turn; a new turn whose answer repeats a held one is not added', () => {
  const sieve = sieveOf(turnOf('t1', 'a1'));
  assert.deepEqual(turnsOf(sieve.take([...turnOf('t1', 'a1'), ...turnOf('t2', undefined, [])])), ['t2']);
  // The cost of matching by answer: two turns answered word for word alike read as one.
  const repeated = sieveOf(turnOf('t1', 'live-1', ['Done.']));
  assert.deepEqual(repeated.take([...turnOf('t1', 'item-2', ['Done.']), ...turnOf('t2', 'item-4', ['Done.'])]), []);
});

test('every replayed event is inside a turn, and no turn is left open at the end', () => {
  const outside = sieveOf([]);
  assert.throws(
    () => outside.take([{ kind: 'notice', severity: 'info', text: 'stray' }]),
    /Assertion failed: ReplaySieve.take: a replayed event is inside a turn/,
  );
  const open = sieveOf([]);
  open.take(turnOf('t1', 'a1').slice(0, 2));
  assert.throws(() => open.finish(), /Assertion failed: ReplaySieve.finish: every replayed turn has ended/);
});

test("a transcript holds its agent message ids and each turn's whole answer; thoughts and empty answers add none", () => {
  const thought: ChatEvent = { kind: 'text', turn: turnIdOf('t2'), role: 'thought', text: 'thinking' };
  const held = heldTurns([...turnOf('t1', 'a1', ['Two ', 'parts.']), ...turnOf('t2', undefined, []), thought, ...turnOf('t3', 'a3')]);
  assert.deepEqual([...held.messages].sort(), ['a1', 'a3']);
  assert.deepEqual([...held.answers].sort(), ['Twoparts.', 'answeredt3']);
  assert.equal(heldTurns([]).messages.size, 0);
  assert.equal(heldTurns([]).answers.size, 0);
});

test('the session mark is read back as written, and any damaged shape is no mark', () => {
  assert.deepEqual(parseSessionSeen({ sessionId: 's1', updatedAt: 1_700 }), { sessionId: 's1', updatedAt: 1_700 });
  for (const damaged of [
    undefined,
    'mark',
    {},
    { sessionId: '', updatedAt: 1 },
    { sessionId: 's1' },
    { sessionId: 's1', updatedAt: -1 },
    { sessionId: 's1', updatedAt: 1.5 },
    { sessionId: 's1', updatedAt: '1' },
    { sessionId: 7, updatedAt: 1 },
    { sessionId: 'x'.repeat(10_000), updatedAt: 1 },
  ]) {
    assert.equal(parseSessionSeen(damaged), undefined, JSON.stringify(damaged));
  }
});

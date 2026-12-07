// Which turns of a replayed session a chat does not hold yet. A chat's session can be continued outside Stacki (the
// Claude app, the Codex app, a terminal) and then replayed into the chat again (`session/load`, agentHost.ts
// `catchUp`): the replay is the whole conversation, and only what was said elsewhere may be added.
//
// A replayed turn is recognised as one the chat holds in two ways:
//   - by the ids of the agent's messages (ACP `messageId`), which the transcript keeps on each text event
//     (chatEvents.ts). The Claude adapter gives a message the same id live and replayed;
//   - by the agent's whole answer in that turn, whitespace aside. Codex numbers replayed messages anew (`item-1`,
//     `item-2`, …) instead of reusing the ids it sent live, so a turn said in Stacki comes back under another id. The
//     person's words are not compared: Stacki sends the agent more than they typed (pins, instructions, code), and
//     the replay carries all of it.
// A turn the chat does not hold is added only after a replayed turn it does hold, the one place where order says it
// was said later. Before any such turn nothing tells a new turn from a held one the agent renamed, so nothing is
// added: a replay that matches nothing adds nothing, rather than the whole conversation a second time. Counts and
// positions are never used.
//
// A compaction is the other place order can be read from. A compacted session replays from its last compaction on
// (the Claude adapter sends the compaction first, as a completed `compaction` event), so a session compacted outside
// Stacki after the chat's last turn replays nothing the chat holds. A turn with a compaction the chat does not hold
// therefore opens a wait: the turns from it on are kept aside until the replay ends. If a later turn is one the chat
// holds, the compaction is older than that turn and what waited is dropped (the chat holds it, or it predates the
// chat); if none is, the compaction and every turn after it happened outside Stacki, and they are added.
//
// The sieve holds one turn's events at a time, since a turn's verdict comes with its end, plus the turns waiting
// behind a compaction, which are the replay's own tail and so bounded by it.
import { assert } from '../../../shared/core/assert';
import type { ChatEvent, TurnId } from '../../../shared/properties/ai/chatModel';

/** What a transcript holds that a replayed turn is recognised by: its agent message ids and its turns' whole answers. */
export interface HeldTurns {
  readonly messages: ReadonlySet<string>;
  readonly answers: ReadonlySet<string>;
}

/** The agent message ids and the turns' answers the transcript `events` holds. */
export function heldTurns(events: readonly ChatEvent[]): HeldTurns {
  const messages = new Set<string>();
  const answers = new Map<TurnId, string[]>();
  for (const event of events) {
    if (event.kind === 'text') {
      if (event.message !== undefined) {
        messages.add(event.message);
      }
      if (event.role === 'agent') {
        const parts = answers.get(event.turn) ?? [];
        parts.push(event.text);
        answers.set(event.turn, parts);
      }
    }
  }
  const held = new Set<string>();
  for (const parts of answers.values()) {
    const answer = answerOf(parts);
    if (answer !== undefined) {
      held.add(answer);
    }
  }
  return { messages, answers: held };
}

/** What the replay's end releases: the turns that waited behind a compaction, and how many turns were new in all. */
export interface SieveEnd {
  readonly events: readonly ChatEvent[];
  readonly turns: number;
}

/**
 * Where the replay stands. `before`: no turn placed yet, so an unknown turn is dropped. `waiting`: after a compaction
 * the chat does not hold, its turns kept aside. `after`: after a turn the chat holds, so an unknown turn is new.
 */
type Place = { readonly kind: 'before' } | { readonly kind: 'waiting'; readonly turns: ChatEvent[][] } | { readonly kind: 'after' };

export class ReplaySieve {
  private turn: ChatEvent[] | undefined = undefined;
  private place: Place = { kind: 'before' };
  private kept = 0;

  constructor(private readonly held: HeldTurns) {}

  /** The replayed `events` (a replay recorder's, in order) that belong to turns the chat does not hold; a turn is given whole, at its end. */
  take(events: readonly ChatEvent[]): readonly ChatEvent[] {
    const kept: ChatEvent[] = [];
    for (const event of events) {
      if (event.kind === 'turn-start') {
        assert(this.turn === undefined, 'ReplaySieve.take: one turn at a time');
        this.turn = [event];
        continue;
      }
      const turn = this.turn;
      assert(turn !== undefined, 'ReplaySieve.take: a replayed event is inside a turn');
      turn.push(event);
      if (event.kind === 'turn-end') {
        this.turn = undefined;
        kept.push(...this.decide(turn));
      }
    }
    return kept;
  }

  /** The turns that waited behind a compaction no later held turn came after, and the count of new turns. Called after the replay's last events were taken. */
  finish(): SieveEnd {
    assert(this.turn === undefined, 'ReplaySieve.finish: every replayed turn has ended');
    const place = this.place;
    this.place = { kind: 'after' };
    if (place.kind === 'waiting') {
      this.kept += place.turns.length;
      return { events: place.turns.flat(), turns: this.kept };
    }
    return { events: [], turns: this.kept };
  }

  private decide(turn: ChatEvent[]): readonly ChatEvent[] {
    if (this.holds(turn)) {
      this.place = { kind: 'after' };
      return [];
    }
    const place = this.place;
    switch (place.kind) {
      case 'after':
        this.kept += 1;
        return turn;
      case 'waiting':
        place.turns.push(turn);
        return [];
      case 'before':
        if (turn.some((event) => event.kind === 'compaction' && event.status === 'completed')) {
          this.place = { kind: 'waiting', turns: [turn] };
        }
        return [];
      default: {
        const exhaustive: never = place;
        return exhaustive;
      }
    }
  }

  private holds(turn: readonly ChatEvent[]): boolean {
    const ids = turn.flatMap((event) => (event.kind === 'text' && event.message !== undefined ? [event.message] : []));
    if (ids.some((id) => this.held.messages.has(id))) {
      return true;
    }
    const answer = answerOf(turn.flatMap((event) => (event.kind === 'text' && event.role === 'agent' ? [event.text] : [])));
    if (answer === undefined) {
      return false;
    }
    return this.held.answers.has(answer);
  }
}

// A turn's answer as compared: every agent text joined with no whitespace, since live chunks and replayed messages
// are cut and joined in different places. A turn with no answer has none to compare.
function answerOf(parts: readonly string[]): string | undefined {
  const answer = parts.join('').replace(/\s+/gu, '');
  return answer === '' ? undefined : answer;
}

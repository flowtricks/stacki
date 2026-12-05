// The history an agent replays when a session started outside Stacki (a
// terminal, an editor, another app) is opened as a chat: `session/load` sends
// the whole conversation as ordinary session updates before it answers. A
// replay has no prompts and no prompt answers, so it has no turns of its own.
// The recorder makes them: each message of the person starts a turn, and the
// next one, or the end of the replay, closes the turn before it.
//
// A message of the person arrives as one or more `user_message_chunk` updates
// that share a message id; they are gathered and written as one `user` event
// when the next update that is not part of that message arrives. A history
// that begins with the agent's words gets a turn with no message of the person.
// Everything else is converted by the caller (`convert`), which knows the
// chat's per-update rules, and lands in the turn that is open.
//
// The recorder holds one turn and one message at a time, so its memory is
// bounded by the transcript limits the caller already enforces.
import { assert } from '../../../shared/core/assert';
import type { AcpUpdate } from '../../../shared/properties/ai/acpWire';
import { AI_LIMITS } from '../../../shared/properties/ai/aiLimits';
import type { ChatEvent, TurnId } from '../../../shared/properties/ai/chatModel';
import { contentText } from './chatEvents';

export interface ReplayClock {
  /** A fresh turn id. */
  readonly newTurn: () => TurnId;
  /** The host's clock: a replayed turn is stamped when it is recorded, since a replay carries no times. */
  readonly now: () => number;
}

/** A message of the person still being gathered: its words so far and the message id its chunks share. */
interface PendingMessage {
  readonly text: string;
  readonly message: string | undefined;
}

export class ReplayRecorder {
  private turn: TurnId | undefined = undefined;
  private pending: PendingMessage | undefined = undefined;
  private finished = false;

  constructor(private readonly clock: ReplayClock) {}

  /** The transcript events one replayed update makes. `convert` turns any update but the person's words into events of `turn`. */
  take(update: AcpUpdate, convert: (update: AcpUpdate, turn: TurnId) => readonly ChatEvent[]): readonly ChatEvent[] {
    assert(!this.finished, 'ReplayRecorder.take: the replay has not finished');
    // A subagent's prompt is the coordinator's words to it, shown under its call, never a turn of the person.
    if (update.kind === 'message' && update.role === 'user' && update.parent === undefined) {
      return this.gather(contentText(update.content), update.message);
    }
    const events = [...this.flush()];
    if (this.turn === undefined) {
      events.push(...this.open());
    }
    const turn = this.turn;
    assert(turn !== undefined, 'ReplayRecorder.take: a turn is open for the agent’s update');
    events.push(...convert(update, turn));
    return events;
  }

  /** The events that close the replay: the last message of the person, if it is still gathered, and the end of the last turn. */
  finish(): readonly ChatEvent[] {
    assert(!this.finished, 'ReplayRecorder.finish: once');
    const events = [...this.flush(), ...this.close()];
    this.finished = true;
    assert(this.turn === undefined, 'ReplayRecorder.finish: no turn is left open');
    return events;
  }

  // A chunk of the same message joins it; a chunk of another message writes the gathered one first.
  private gather(text: string, message: string | undefined): readonly ChatEvent[] {
    const pending = this.pending;
    if (pending !== undefined) {
      // A chunk without an id cannot start another message: an adapter that names none sends each message whole.
      const same = message === undefined || message === pending.message;
      if (same) {
        const joined = [pending.text, text].filter((part) => part !== '').join('\n');
        this.pending = { text: joined.slice(0, AI_LIMITS.promptCharsMax), message: pending.message };
        return [];
      }
    }
    const events = this.flush();
    this.pending = { text: text.slice(0, AI_LIMITS.promptCharsMax), message };
    return events;
  }

  // The gathered message of the person, written as the start of a new turn after the end of the one before.
  private flush(): readonly ChatEvent[] {
    const pending = this.pending;
    if (pending === undefined) {
      return [];
    }
    this.pending = undefined;
    const events = [...this.close(), ...this.open()];
    const turn = this.turn;
    assert(turn !== undefined, 'ReplayRecorder.flush: the message has a turn');
    events.push({ kind: 'user', turn, text: pending.text.trim(), attachments: [], at: this.clock.now() });
    return events;
  }

  private open(): readonly ChatEvent[] {
    assert(this.turn === undefined, 'ReplayRecorder.open: one turn at a time');
    const turn = this.clock.newTurn();
    this.turn = turn;
    return [{ kind: 'turn-start', turn, at: this.clock.now() }];
  }

  private close(): readonly ChatEvent[] {
    const turn = this.turn;
    if (turn === undefined) {
      return [];
    }
    this.turn = undefined;
    return [{ kind: 'turn-end', turn, stop: 'end_turn', message: undefined, at: this.clock.now() }];
  }
}

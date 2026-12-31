// An ACP form waits on a chat's active turn. Its RPC id belongs to the adapter connection.
// The transcript can show that a form closed without retaining any submitted answers.
import { randomBytes } from 'node:crypto';
import { assert } from '../../../shared/core/assert';
import { ok } from '../../../shared/core/result';
import type { JsonRpcId } from '../../../shared/properties/ai/acpWire';
import { AI_LIMITS } from '../../../shared/properties/ai/aiLimits';
import type { ChatId } from '../../../shared/properties/ai/chatModel';
import {
  matchesElicitationForm,
  toElicitationId,
  type ElicitationAnswer,
  type ElicitationForm,
  type ElicitationId,
} from '../../../shared/properties/ai/elicitation';
import type { AcpAnswer, AcpConnection } from './acpConnection';

interface PendingForm {
  readonly chat: ChatId;
  readonly form: ElicitationForm;
  readonly connection: AcpConnection;
  readonly rpcId: JsonRpcId;
  readonly finish: (reply: AcpAnswer, outcome: 'submitted' | 'cancelled') => void;
}

export const CANCELLED_ELICITATION = ok({ action: 'cancel' });

export class ElicitationBroker {
  private readonly pending = new Map<ElicitationId, PendingForm>();

  ask(
    chat: ChatId,
    form: ElicitationForm,
    connection: AcpConnection,
    rpcId: JsonRpcId,
    closed: (id: ElicitationId, outcome: 'submitted' | 'cancelled') => void,
  ): { readonly id: ElicitationId; readonly answer: Promise<AcpAnswer> } | undefined {
    if (this.pending.size >= AI_LIMITS.permissionsPendingMax) {
      return undefined;
    }
    const id = toElicitationId(`e${randomBytes(12).toString('hex')}`);
    assert(!this.pending.has(id), 'ElicitationBroker.ask: a fresh request id');
    const answer = new Promise<AcpAnswer>((resolve) => {
      this.pending.set(id, {
        chat,
        form,
        connection,
        rpcId,
        finish: (reply, outcome) => {
          assert(this.pending.delete(id), 'ElicitationBroker.finish: a pending request closes once');
          closed(id, outcome);
          resolve(reply);
        },
      });
    });
    return { id, answer };
  }

  answer(chat: ChatId, id: ElicitationId, answer: ElicitationAnswer): 'accepted' | 'invalid' | 'expired' {
    const pending = this.pending.get(id);
    if (pending === undefined || pending.chat !== chat) {
      return 'expired';
    }
    if (answer.kind === 'cancel') {
      pending.finish(CANCELLED_ELICITATION, 'cancelled');
    } else {
      if (!matchesElicitationForm(pending.form, answer.values)) {
        return 'invalid';
      }
      pending.finish(ok({ action: 'accept', content: answer.values }), 'submitted');
    }
    return 'accepted';
  }

  /** Whether a form of `chat` still waits on the person (a wake turn must not end under one). */
  hasPending(chat: ChatId): boolean {
    for (const pending of this.pending.values()) {
      if (pending.chat === chat) {
        return true;
      }
    }
    return false;
  }

  cancelChat(chat: ChatId | undefined): void {
    for (const pending of this.pending.values()) {
      if (chat === undefined || pending.chat === chat) {
        pending.finish(CANCELLED_ELICITATION, 'cancelled');
      }
    }
  }

  cancelRequest(connection: AcpConnection, rpcId: unknown): void {
    for (const pending of this.pending.values()) {
      if (pending.connection === connection && pending.rpcId === rpcId) {
        pending.finish(CANCELLED_ELICITATION, 'cancelled');
      }
    }
  }
}

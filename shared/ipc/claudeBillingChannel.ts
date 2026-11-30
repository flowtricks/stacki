// Who pays for Claude in the AI panel, and the one channel that changes it: `ai:billing` (docs/contracts.md, "Claude billing").
//
// Default and rule: the panel runs Claude on the person's subscription. Billing per token through an API key happens
// only after the person chose it in the app, entered their own key, and confirmed in a dialog that said so in plain
// words. Nothing else turns it on: not an environment variable, not a project file, not a setting left by an
// earlier version. The state lives in the main process, sealed by the operating system (electron/handlers/ai/
// claudeBillingStore.ts); the renderer only ever sees the state below, never the key.
//
// The confirmation is part of the request, not a flag next to it: `enable` carries `acknowledgement`, a fixed
// phrase that only the dialog's confirm button sends, and the parser refuses an `enable` without it. That keeps
// "was the person asked?" a fact the request proves, so a bug elsewhere cannot switch billing on by omission.
import { assert } from '../core/assert';
import { optional, record, text } from '../core/boundary';
import { err, ok, type Result } from '../core/result';
import { CLAUDE_API_KEY_LIMITS } from '../properties/ai/claudeApiKey';

/** The phrase an `enable` request must carry: what the person's confirmation said yes to. */
export const BILLING_ACKNOWLEDGEMENT = 'billed-per-token';

/**
 * Where the billing choice stands.
 * - `subscription`: the default. `key` says whether a key of the person's is saved (and unused).
 * - `api-key`: the person opted in; Claude's usage is billed to their API account.
 * - `unavailable`: this computer cannot seal secrets, so no key can be kept and only the subscription is offered.
 */
export type ClaudeBillingState =
  { readonly kind: 'subscription'; readonly key: 'none' | 'saved' } | { readonly kind: 'api-key' } | { readonly kind: 'unavailable' };

/**
 * What the person asks for.
 * - `read`: the state, nothing changed.
 * - `enable`: bill per use. `key` is a newly typed key; without it the saved key is used. Needs the acknowledgement.
 * - `disable`: back to the subscription, the key stays saved.
 * - `remove`: forget the key and go back to the subscription.
 */
export type ClaudeBillingRequest =
  | { readonly kind: 'read' }
  | { readonly kind: 'enable'; readonly acknowledgement: typeof BILLING_ACKNOWLEDGEMENT; readonly key?: string }
  | { readonly kind: 'disable' }
  | { readonly kind: 'remove' };

/** Why a request changed nothing. Each is a toast in the renderer, in the person's language. */
export const CLAUDE_BILLING_FAILURES = ['bad-key', 'no-key', 'unavailable', 'save-failed'] as const;
export type ClaudeBillingFailure = (typeof CLAUDE_BILLING_FAILURES)[number];

export type ClaudeBillingReply = Result<ClaudeBillingState, ClaudeBillingFailure>;

export function parseClaudeBillingRequest(input: unknown): ClaudeBillingRequest {
  const value = record(input);
  switch (value['kind']) {
    case 'read':
    case 'disable':
    case 'remove':
      return { kind: value['kind'] };
    case 'enable': {
      if (value['acknowledgement'] !== BILLING_ACKNOWLEDGEMENT) {
        throw new Error('billing: turning on pay-per-use needs the confirmation');
      }
      // Bounded here, judged by the key parser in main: a refusal there is a message the person reads, not a thrown error.
      const key = optional((field: unknown) => {
        const typed = text(field);
        if (typed.length > CLAUDE_API_KEY_LIMITS.charsMax + 64) {
          throw new Error('billing.key: too long');
        }
        return typed;
      })(value['key']);
      assert(key === undefined || key.length <= CLAUDE_API_KEY_LIMITS.charsMax + 64, 'parseClaudeBillingRequest: the key is bounded');
      return key === undefined
        ? { kind: 'enable', acknowledgement: BILLING_ACKNOWLEDGEMENT }
        : { kind: 'enable', acknowledgement: BILLING_ACKNOWLEDGEMENT, key };
    }
    default:
      throw new Error('billing: unknown request');
  }
}

export function parseClaudeBillingState(input: unknown): ClaudeBillingState {
  const value = record(input);
  switch (value['kind']) {
    case 'api-key':
      return { kind: 'api-key' };
    case 'unavailable':
      return { kind: 'unavailable' };
    case 'subscription': {
      const key = value['key'] === 'saved' ? 'saved' : value['key'] === 'none' ? 'none' : undefined;
      assert(key !== undefined, 'billing state: a subscription says whether a key is saved');
      return { kind: 'subscription', key };
    }
    default:
      throw new Error('billing state: unknown kind');
  }
}

export function parseClaudeBillingReply(input: unknown): ClaudeBillingReply {
  const value = record(input);
  if (value['ok'] === true) {
    return ok(parseClaudeBillingState(value['value']));
  }
  const failure = CLAUDE_BILLING_FAILURES.find((candidate) => candidate === value['error']);
  if (failure === undefined) {
    throw new Error('billing reply: unknown failure');
  }
  return err(failure);
}

/** The payload of `ai:billing`, for the table in shared/ipc/aiChat.ts. */
export const CLAUDE_BILLING_PAYLOADS = {
  'ai:billing': parseClaudeBillingRequest,
} as const;

// Who pays for Claude, kept once in the renderer so the panel's chip and Settings show the same choice at once. The
// main process owns it (shared/ipc/claudeBillingChannel.ts); this file reads it and asks for changes. The key is typed in a
// field, handed to `ai:billing` once, and never held here: the state below says only whether a key is saved.
//
// Nothing here turns billing on by itself: `enableClaudeBilling` is called only by the confirmation dialog's own
// button (ClaudeBillingSetting.tsx), and the request it sends carries the acknowledgement the main process requires.
import { useEffect, useSyncExternalStore } from 'react';
import {
  BILLING_ACKNOWLEDGEMENT,
  type ClaudeBillingFailure,
  type ClaudeBillingRequest,
  type ClaudeBillingState,
} from '../../../shared/ipc/claudeBillingChannel';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { reportErrorToast } from '../../ui/errorNotices';
import { aiBilling } from './aiBridge';

/** What is shown before the main process has answered: nothing is switched on. */
const SUBSCRIPTION_UNKNOWN: ClaudeBillingState = { kind: 'subscription', key: 'none' };

/** How a request ended: it changed the choice, the main process refused it (a toast words why), or it never got there (already a toast). */
export type BillingOutcome =
  { readonly kind: 'changed' } | { readonly kind: 'refused'; readonly failure: ClaudeBillingFailure } | { readonly kind: 'unreachable' };

let current: ClaudeBillingState | undefined;
let requested = false;
const listeners = new Set<() => void>();

function publish(next: ClaudeBillingState): void {
  current = next;
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The failure's sentence, as a message key: every one is a toast, never a line in the panel. */
export function billingFailureKey(failure: ClaudeBillingFailure): MessageKey {
  switch (failure) {
    case 'bad-key':
      return 'ai.apiBilling.error.badKey';
    case 'no-key':
      return 'ai.apiBilling.error.noKey';
    case 'unavailable':
      return 'ai.apiBilling.error.unavailable';
    case 'save-failed':
      return 'ai.apiBilling.error.saveFailed';
    default: {
      const exhaustive: never = failure;
      return exhaustive;
    }
  }
}

/** The choice, the subscription until the main process says otherwise. It is read once, the first time anything asks. */
export function useClaudeBilling(): ClaudeBillingState {
  useEffect(() => {
    if (!requested) {
      requested = true;
      void aiBilling({ kind: 'read' }).then((reply) => {
        if (reply.ok && reply.value.ok) {
          publish(reply.value.value);
        }
      });
    }
  }, []);
  return useSyncExternalStore(subscribe, () => current ?? SUBSCRIPTION_UNKNOWN);
}

async function send(request: ClaudeBillingRequest): Promise<BillingOutcome> {
  const reply = await aiBilling(request);
  if (!reply.ok) {
    reportErrorToast(reply.error.message);
    return { kind: 'unreachable' };
  }
  if (!reply.value.ok) {
    return { kind: 'refused', failure: reply.value.error };
  }
  publish(reply.value.value);
  return { kind: 'changed' };
}

/**
 * Turns pay-per-use on. Call only after the person confirmed in the dialog that says what it costs; without `key` the
 * key already saved is used.
 */
export function enableClaudeBilling(key: string | undefined): Promise<BillingOutcome> {
  return send(
    key === undefined ? { kind: 'enable', acknowledgement: BILLING_ACKNOWLEDGEMENT } : { kind: 'enable', acknowledgement: BILLING_ACKNOWLEDGEMENT, key },
  );
}

/** Back to the subscription; a saved key stays saved. */
export function switchToSubscription(): Promise<BillingOutcome> {
  return send({ kind: 'disable' });
}

/** Forgets the saved key and goes back to the subscription. */
export function removeClaudeKey(): Promise<BillingOutcome> {
  return send({ kind: 'remove' });
}

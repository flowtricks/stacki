import { useLayoutEffect } from 'react';
import { cleanError } from '../lib/cleanError';
import { TOAST_LIMIT, toastsAfterSignal, type ToastNotice } from './toastNotice';
import { signalToastKey, subscribeToastSignals, toastBindingStale, toastTicket, type ToastBinding } from './toastRelevance';

export interface ToastRecovery {
  readonly label: string;
  readonly run: () => void | Promise<void>;
}

/** What a toast says about its own lifetime, beyond its words (toastNotice.ts, toastRelevance.ts). */
export interface ToastOptions {
  readonly key?: string;
  readonly binding?: ToastBinding;
}

type Listener = (notice: ToastNotice) => void;
let listener: Listener | undefined;
let dismissListener: ((id: string) => void) | undefined;
let pending: readonly ToastNotice[] = [];

// The early queue drops what goes stale before the toast owner mounts, as the owner's stack would.
subscribeToastSignals((signal) => {
  pending = toastsAfterSignal(pending, signal, { now: toastTicket() });
});

// A bounded handoff lets child mount effects report before the application's toast owner mounts.
// This is an internal renderer channel, never an IPC or browser-message boundary.
export function reportErrorToast(message: string, recovery: readonly ToastRecovery[] = []): string | undefined {
  return reportActionToast(message, 'error', recovery);
}

/**
 * A toast that offers actions; it stays up until it is dismissed, acted on, replaced by a newer toast under the same `key`,
 * or made stale by its `binding`. A binding already stale when reported shows nothing: its news is already untrue.
 */
export function reportActionToast(
  message: string,
  kind: ToastNotice['kind'],
  recovery: readonly ToastRecovery[],
  options: ToastOptions = {},
): string | undefined {
  if (message.trim().length === 0) {
    return;
  }
  if (options.binding !== undefined && toastBindingStale(options.binding, toastTicket())) {
    return;
  }
  const notice: ToastNotice = { id: crypto.randomUUID(), kind, message, recovery, ...options };
  if (listener) {
    listener(notice);
  } else {
    const kept = pending.filter((item) => item.message !== message && (notice.key === undefined || item.key !== notice.key));
    pending = [...kept, notice].slice(-TOAST_LIMIT);
  }
  return notice.id;
}

export function useErrorToasts(push: Listener, dismiss: (id: string) => void): void {
  useLayoutEffect(() => subscribeErrorToasts(push, dismiss), [push, dismiss]);
}

export function subscribeErrorToasts(push: Listener, dismiss: (id: string) => void): () => void {
  listener = push;
  dismissListener = dismiss;
  const queued = pending;
  pending = [];
  for (const notice of queued) {
    push(notice);
  }
  return () => {
    if (listener === push) {
      listener = undefined;
      dismissListener = undefined;
    }
  };
}

export async function runToastRecovery(action: ToastRecovery): Promise<void> {
  try {
    await action.run();
  } catch (error: unknown) {
    reportErrorToast(cleanError(error));
  }
}

export function dismissErrorToast(id: string): void {
  pending = pending.filter((notice) => notice.id !== id);
  dismissListener?.(id);
}

/** Withdraws every toast under `key`, queued or shown: what they said was replaced (a failed save that has now saved). */
export function dismissToastKey(key: string): void {
  signalToastKey(key);
}

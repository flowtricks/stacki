// When a toast stops being true. Owner rule: a toast that is no longer relevant goes away by itself; a "Binding removed"
// toast whose change ⌘Z already took back must not stay up with an Undo that does nothing.
//
// One mechanism for every host (Desktop and Studio): the hosts say what happened to the document, as counted events, and a
// toast that depends on the document carries a ticket, the counts as they stood just before its change was made. The toast
// is stale once the counts have moved past what its own change explains:
// - any undo or redo after the ticket: its own step was taken back (⌘Z, the menu, the History, a toolbar button), or the
//   steps it sits among moved, so its Undo would no longer act on the state it describes;
// - more edits than its own (`editsOwn`, 0 or 1): a newer edit means Undo would either take back that newer edit (when the
//   action runs the history's undo) or write an old value over it (when it rewrites the field). Neither is what the toast
//   says, and the toast cannot tell which, so it is dismissed; ⌘Z and the History still reach the step, in order;
// - the document was switched, closed or reloaded;
// - for a toast about a field (`selection: 'dismiss'`), the selection changed, so the field it restores is not on screen.
// Why counters and not a callback per toast: reporters keep no registry, the check is a pure comparison of two small
// records, and memory stays constant however many events arrive.
import { assert } from '../../shared/core/assert';

/** What happened to the document, as the hosts report it. */
export type ToastEvent = 'edit' | 'undo' | 'redo' | 'document' | 'selection';

/** The event counts at one moment. */
export interface ToastTicket {
  readonly edits: number;
  readonly steps: number;
  readonly documents: number;
  readonly selections: number;
}

/** What makes a toast stale: the counts before its change, how many edits are its own, and whether a new selection ends it. */
export interface ToastBinding {
  readonly ticket: ToastTicket;
  readonly editsOwn: 0 | 1;
  readonly selection: 'keep' | 'dismiss';
}

/** A toast store re-checks its toasts on every signal: an event moved the counts, or a key's toasts were withdrawn. */
export type ToastSignal = { readonly kind: 'event' } | { readonly kind: 'key'; readonly key: string };

// A toast store per window (Desktop's, Studio's) and the early queue: a handful, so more is a leak.
const LISTENERS_MAX = 8;

let counts: ToastTicket = { edits: 0, steps: 0, documents: 0, selections: 0 };
const listeners = new Set<(signal: ToastSignal) => void>();

/** The counts now: take it before making the change a toast will describe. */
export function toastTicket(): ToastTicket {
  return counts;
}

/** A host reports an event; every toast store drops the toasts it made stale. */
export function noteToastEvent(event: ToastEvent): void {
  counts = counted(counts, event);
  assert(Number.isSafeInteger(counts.edits + counts.steps + counts.documents + counts.selections), 'noteToastEvent: the counts stay exact');
  signalToasts({ kind: 'event' });
}

/** Tells every toast store that toasts under `key` are withdrawn (their state was replaced, e.g. a failed save now saved). */
export function signalToastKey(key: string): void {
  assert(key.length > 0, 'signalToastKey: a key has characters');
  signalToasts({ kind: 'key', key });
}

export function subscribeToastSignals(listener: (signal: ToastSignal) => void): () => void {
  assert(listeners.size < LISTENERS_MAX, 'subscribeToastSignals: toast stores are bounded');
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Whether `binding` is stale at `now`. Pure: the store passes the counts it read. */
export function toastBindingStale(binding: ToastBinding, now: ToastTicket): boolean {
  const ticket = binding.ticket;
  assert(now.edits >= ticket.edits, 'toastBindingStale: edits only grow');
  assert(now.steps >= ticket.steps, 'toastBindingStale: steps only grow');
  assert(now.documents >= ticket.documents, 'toastBindingStale: documents only grow');
  assert(now.selections >= ticket.selections, 'toastBindingStale: selections only grow');
  if (now.steps > ticket.steps) {
    return true;
  }
  if (now.documents > ticket.documents) {
    return true;
  }
  if (now.edits - ticket.edits > binding.editsOwn) {
    return true;
  }
  if (binding.selection === 'dismiss') {
    return now.selections > ticket.selections;
  }
  return false;
}

function counted(current: ToastTicket, event: ToastEvent): ToastTicket {
  switch (event) {
    case 'edit':
      return { ...current, edits: current.edits + 1 };
    case 'undo':
    case 'redo':
      return { ...current, steps: current.steps + 1 };
    case 'document':
      return { ...current, documents: current.documents + 1 };
    case 'selection':
      return { ...current, selections: current.selections + 1 };
    default: {
      const exhaustive: never = event;
      return exhaustive;
    }
  }
}

function signalToasts(signal: ToastSignal): void {
  for (const listener of [...listeners]) {
    listener(signal);
  }
}

// The order in which `stacki://` links are asked about, as plain state: one link at a time, one waiting, and a short
// cooldown for a link the person just canceled. No timers, no I/O; the service (deepLinkService.ts) feeds it the time.
//
// Why each rule:
// - One at a time: a web page can fire a link per millisecond. Only one dialog is ever up, so a page cannot bury
//   the window in them, and the person always answers the question they are looking at.
// - One waiting, newer replaces older: a burst collapses to the last link, which is the one the person clicked last;
//   the replacement is said (a toast), never silent.
// - Cooldown after Cancel for the same link: a page that re-fires the link the moment it is refused gets a toast,
//   not the dialog again. Bounded, so a page cannot grow it by sending different links.
// - An offer nobody answers for ten minutes stops blocking: a window that went away without answering (a crash)
//   must not hold every later link forever.
import { assert } from '../../../shared/core/assert';

export const DEEP_LINK_GATE_LIMITS = {
  /** How long a canceled link is answered with a toast instead of the dialog. */
  cooldownMs: 30_000,
  /** Canceled links remembered at once; the oldest goes first. */
  cooldownEntriesMax: 16,
  /** An offer left unanswered this long no longer blocks the next link. */
  offerAgeMsMax: 10 * 60_000,
} as const satisfies Record<string, number>;

/** What the gate makes of a link that parsed, keyed by its canonical form. */
export type GateArrival =
  /** Nothing else is going on: work out the offer for this link now. */
  | { readonly kind: 'start' }
  /** Another link is being asked about; this one waits. `replaced`: an older waiting link was dropped for it. */
  | { readonly kind: 'wait'; readonly replaced: boolean }
  /** Canceled a moment ago: a toast, not the dialog. */
  | { readonly kind: 'cooldown' };

/** The waiting link after the active one finishes: none, started (now active), or answered by its cooldown. */
export type GateNext<Link> = { readonly kind: 'none' } | { readonly kind: 'start'; readonly key: string; readonly link: Link } | { readonly kind: 'cooldown' };

interface Cooldown {
  readonly key: string;
  readonly untilMs: number;
}

export interface DeepLinkGate<Link> {
  /** A link arrived. When the answer is `start`, the link is now the active one. */
  readonly arrive: (key: string, link: Link, nowMs: number) => GateArrival;
  /** The active link's offer is up (or its planning ended in a notice and nothing is up: `finish` follows). */
  readonly offered: (nowMs: number) => void;
  /** The active link is done. `canceled` starts its cooldown. Says what becomes of the waiting link, if any. */
  readonly finish: (how: 'canceled' | 'done', nowMs: number) => GateNext<Link>;
  /** Whether a link is active (being planned, asked about or opened). */
  readonly busy: () => boolean;
}

export function createDeepLinkGate<Link>(): DeepLinkGate<Link> {
  let active: { readonly key: string; readonly offeredAtMs: number | undefined } | undefined;
  let waiting: { readonly key: string; readonly link: Link } | undefined;
  let cooldowns: readonly Cooldown[] = [];

  const coolingDown = (key: string, nowMs: number): boolean => cooldowns.some((entry) => entry.key === key && entry.untilMs > nowMs);
  // An offer that has been up too long is let go of as if the person had closed it without a word: no cooldown.
  // The link that waited behind it goes too: the link arriving now is newer, and takes the free place.
  const expire = (nowMs: number): void => {
    if (active?.offeredAtMs !== undefined && nowMs - active.offeredAtMs > DEEP_LINK_GATE_LIMITS.offerAgeMsMax) {
      active = undefined;
      waiting = undefined;
    }
  };

  return {
    arrive: (key, link, nowMs) => {
      assert(key.length > 0, 'DeepLinkGate.arrive: a key');
      if (coolingDown(key, nowMs)) {
        return { kind: 'cooldown' };
      }
      expire(nowMs);
      if (active === undefined) {
        assert(waiting === undefined, 'DeepLinkGate: nothing waits while nothing is active');
        active = { key, offeredAtMs: undefined };
        return { kind: 'start' };
      }
      const replaced = waiting !== undefined;
      waiting = { key, link };
      return { kind: 'wait', replaced };
    },
    offered: (nowMs) => {
      assert(active !== undefined, 'DeepLinkGate.offered: a link is active');
      active = { key: active.key, offeredAtMs: nowMs };
    },
    finish: (how, nowMs) => {
      assert(active !== undefined, 'DeepLinkGate.finish: a link is active');
      if (how === 'canceled') {
        const kept = cooldowns.filter((entry) => entry.untilMs > nowMs && entry.key !== active?.key);
        cooldowns = [...kept, { key: active.key, untilMs: nowMs + DEEP_LINK_GATE_LIMITS.cooldownMs }].slice(-DEEP_LINK_GATE_LIMITS.cooldownEntriesMax);
      }
      active = undefined;
      const next = waiting;
      waiting = undefined;
      assert(cooldowns.length <= DEEP_LINK_GATE_LIMITS.cooldownEntriesMax, 'DeepLinkGate: the cooldown list is bounded');
      if (next === undefined) {
        return { kind: 'none' };
      }
      // The waiting link may be the one just canceled: it is answered by its cooldown, not promoted.
      if (coolingDown(next.key, nowMs)) {
        return { kind: 'cooldown' };
      }
      active = { key: next.key, offeredAtMs: undefined };
      return { kind: 'start', key: next.key, link: next.link };
    },
    busy: () => active !== undefined,
  };
}

// How an opened card's details come and go: they grow out of the header and shrink back into it (fontsRows.css
// animates the one grid track from nothing to its height), so the cards below slide instead of jumping. The
// details stay mounted while they close and are dropped once the shrink has run. A card drawn open at first (the
// one remembered per project) is open at once, with no motion: the first frame is the real screen.
import { useEffect, useState } from 'react';
import { assert } from '../../../../shared/core/assert';

export type CardPhase = 'closed' | 'opening' | 'open' | 'closing';

/** The motion's length (fontsRows.css), plus room for a late frame before the details are dropped anyway. */
export const CARD_MOTION_MS = 200;
const CARD_SETTLE_MS = CARD_MOTION_MS + 120;

/** The phase after a motion has run: opening settles open, closing settles closed. */
export function settledPhase(phase: CardPhase): CardPhase {
  switch (phase) {
    case 'opening':
      return 'open';
    case 'closing':
      return 'closed';
    case 'open':
    case 'closed':
      return phase;
    default: {
      const exhaustive: never = phase;
      return exhaustive;
    }
  }
}

/** The phase a card moves to when it is asked to be `expanded`. */
export function nextPhase(phase: CardPhase, asked: { readonly expanded: boolean }): CardPhase {
  if (asked.expanded) {
    return phase === 'open' ? 'open' : 'opening';
  }
  return phase === 'closed' ? 'closed' : 'closing';
}

export function useCardPhase({ expanded }: { readonly expanded: boolean }): { readonly phase: CardPhase; readonly settle: () => void } {
  const [phase, setPhase] = useState<CardPhase>(expanded ? 'open' : 'closed');
  const [asked, setAsked] = useState(expanded);
  // Adjusted during render, React's pattern for state that follows a prop: no frame shows the old phase.
  if (asked !== expanded) {
    setAsked(expanded);
    setPhase(nextPhase(phase, { expanded }));
  }
  const moving = phase === 'opening' || phase === 'closing';
  useEffect(() => {
    if (!moving) {
      return undefined;
    }
    // The transition's end settles it; this bound settles it when no transition runs (reduced motion, a hidden window).
    const timer = window.setTimeout(() => setPhase(settledPhase), CARD_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [moving, phase]);
  assert(CARD_SETTLE_MS > CARD_MOTION_MS, 'useCardPhase: the fallback waits past the motion');
  return { phase, settle: () => setPhase(settledPhase) };
}

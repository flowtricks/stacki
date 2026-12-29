// The Navigator during a drag from the Add elements panel. The Navigator is a drop target, so it must be on screen
// the moment a tile is picked up; but switching the left panel to it would take the dragged tile out of the page,
// and a drag whose source is gone never reports its end. So the Navigator is drawn over the panel for the drag
// (AppShell.tsx, ElementsOrNavigatorTab), and how the drag ends decides what stays:
//
// - A tile dropped in the Navigator that was really inserted keeps the Navigator: it becomes the left panel. The
//   switch waits for the drag's own end, for the reason above: everything that clears up after a drag listens for it.
// - Any other end (dropped on the canvas or a refused place, released over nothing, Escape, an insert that wrote
//   nothing) takes the Navigator away. The panel underneath was never touched, so it comes back exactly as it was.
//
// A small state machine, pure so its transitions are tested without a DOM; the hook below feeds it the panel's drag
// phases, the insert's success and, as a safety net, the window's own `dragend` and `drop`.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { assert } from '../../../shared/core/assert';

export type ElementDragState =
  | { readonly kind: 'idle' }
  /** `navigator` is whether the Navigator is drawn: a role without it drags onto the canvas alone. */
  | { readonly kind: 'dragging'; readonly navigator: 'overlay' | 'none' }
  /** The tile was inserted from the Navigator and the drag has not reported its end yet. */
  | { readonly kind: 'landed' }
  /** Inserted, and no drag is under way: the left panel becomes the Navigator now. */
  | { readonly kind: 'arrived' };

export type ElementDragEvent =
  | { readonly kind: 'start'; readonly navigator: 'allowed' | 'denied' }
  /** A drop in the Navigator wrote its element. An insert that reads files first can say so after the drag's end. */
  | { readonly kind: 'inserted' }
  | { readonly kind: 'end' }
  /** The left panel is the Navigator. */
  | { readonly kind: 'switched' };

export const ELEMENT_DRAG_IDLE: ElementDragState = { kind: 'idle' };

export function nextElementDragState(state: ElementDragState, event: ElementDragEvent): ElementDragState {
  switch (event.kind) {
    case 'start': {
      // A second start without an end (one drag cannot overlap another) keeps the picture as it is.
      if (state.kind === 'dragging') {
        return state;
      }
      const next: ElementDragState = { kind: 'dragging', navigator: event.navigator === 'allowed' ? 'overlay' : 'none' };
      assert(next.navigator === 'none' || event.navigator === 'allowed', 'nextElementDragState: the Navigator shows only where the role has it');
      return next;
    }
    case 'inserted':
      switch (state.kind) {
        case 'idle':
          return { kind: 'arrived' };
        case 'dragging':
          // With no Navigator drawn there was none to drop in, and none to switch to.
          return state.navigator === 'overlay' ? { kind: 'landed' } : state;
        case 'landed':
        case 'arrived':
          return state;
        default: {
          const exhaustive: never = state;
          return exhaustive;
        }
      }
    case 'end':
      switch (state.kind) {
        case 'landed':
          return { kind: 'arrived' };
        case 'arrived':
          // The tile and the window both report one drag's end.
          return state;
        case 'idle':
        case 'dragging':
          return ELEMENT_DRAG_IDLE;
        default: {
          const exhaustive: never = state;
          return exhaustive;
        }
      }
    case 'switched':
      return ELEMENT_DRAG_IDLE;
    default: {
      const exhaustive: never = event;
      return exhaustive;
    }
  }
}

/** Whether the Navigator is drawn over the panel now. */
export function navigatorShown(state: ElementDragState): boolean {
  switch (state.kind) {
    case 'idle':
      return false;
    case 'dragging':
      return state.navigator === 'overlay';
    case 'landed':
    case 'arrived':
      return true;
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}

/** The drag's state, and the callbacks the panel reports its drag phases to and the Navigator's drop its success. */
export function useElementDragNavigator(
  navigator: 'allowed' | 'denied',
  onArrive: () => void,
): {
  readonly state: ElementDragState;
  readonly onDragPhase: (phase: 'start' | 'end') => void;
  readonly onInserted: () => void;
} {
  const [state, setState] = useState<ElementDragState>(ELEMENT_DRAG_IDLE);
  const send = useCallback((event: ElementDragEvent): void => setState((previous) => nextElementDragState(previous, event)), []);
  const onDragPhase = useCallback(
    (phase: 'start' | 'end'): void => send(phase === 'start' ? { kind: 'start', navigator } : { kind: 'end' }),
    [navigator, send],
  );
  const onInserted = useCallback((): void => send({ kind: 'inserted' }), [send]);
  const underWay = state.kind === 'dragging' || state.kind === 'landed';
  // The tile reports its own end; the window's events cover an end the tile missed (its drop removed it, say).
  useEffect(() => {
    if (!underWay) {
      return undefined;
    }
    const finish = (): void => send({ kind: 'end' });
    window.addEventListener('dragend', finish);
    window.addEventListener('drop', finish);
    return () => {
      window.removeEventListener('dragend', finish);
      window.removeEventListener('drop', finish);
    };
  }, [underWay, send]);
  const arrive = useRef(onArrive);
  arrive.current = onArrive;
  const arrived = state.kind === 'arrived';
  // Before paint, and in one commit with the switch: no frame shows the panel between the drag's Navigator and the tab.
  useLayoutEffect(() => {
    if (arrived) {
      arrive.current();
      send({ kind: 'switched' });
    }
  }, [arrived, send]);
  return { state, onDragPhase, onInserted };
}

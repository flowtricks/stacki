// A panel that opens from what it belongs to, with no backdrop: the view bar's Fields, Filter, Sort and Group panels
// open below their buttons, and a cell's editor opens over the cell, growing over its neighbours, as Airtable's do.
// It is the app's popover (Popup.tsx), so focus, Escape, an outside press and nested menus behave as every other
// popover's do. Where it sits is measured from the anchor once it is drawn, and kept inside the window.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { assert } from '../../../../shared/core/assert';
import Popup from '../../../ui/Popup';

/** `below`: under the anchor, its start edges aligned. `over`: on top of the anchor, at least as wide. */
export type PanelPlacement = 'below' | 'over';

const EDGE_PX = 8;
const GAP_PX = 4;

export function AnchoredPanel(props: {
  readonly anchor: HTMLElement | undefined;
  readonly placement: PanelPlacement;
  readonly label: string;
  readonly className: string;
  /** The panel's least width; an `over` panel is never narrower than its cell either. */
  readonly widthPxMin: number;
  /** An outside press or a scroll elsewhere closes it: a cell editor saves then. */
  readonly onClose: () => void;
  /** Escape: a cell editor drops its draft. Absent, Escape closes as `onClose` does. */
  readonly onEscape?: () => void;
  readonly children: ReactNode;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<CSSProperties | undefined>(undefined);
  const { anchor, placement, widthPxMin } = props;
  useLayoutEffect(() => {
    const element = surface.current;
    if (element === null || anchor === undefined) {
      return;
    }
    setBox(placeBox(anchor.getBoundingClientRect(), element.getBoundingClientRect(), { placement, widthPxMin }));
  }, [anchor, placement, widthPxMin]);
  return (
    <Popup
      ref={surface}
      mode="popover"
      anchor={anchor}
      within={placement === 'below' ? anchor : undefined}
      onClose={props.onClose}
      {...(props.onEscape === undefined ? {} : { onEscape: props.onEscape })}
      role="dialog"
      label={props.label}
      className={`cms-grid-panel ${props.className}`}
      style={{ position: 'fixed', ...(box ?? initialBox(anchor, { placement, widthPxMin })) }}
    >
      {props.children}
    </Popup>
  );
}

function initialBox(anchor: HTMLElement | undefined, how: { readonly placement: PanelPlacement; readonly widthPxMin: number }): CSSProperties {
  if (anchor === undefined) {
    return { left: EDGE_PX, top: EDGE_PX, minWidth: Math.min(how.widthPxMin, window.innerWidth - EDGE_PX * 2) };
  }
  const rect = anchor.getBoundingClientRect();
  return {
    left: rect.left,
    top: how.placement === 'over' ? rect.top : rect.bottom + GAP_PX,
    minWidth: Math.min(Math.max(how.widthPxMin, how.placement === 'over' ? rect.width : 0), window.innerWidth - EDGE_PX * 2),
  };
}

/** Where the panel sits: by its anchor, flipped above when there is no room below, never past the window's edges. */
export function placeBox(
  anchor: Pick<DOMRect, 'left' | 'top' | 'bottom' | 'width'>,
  panel: Pick<DOMRect, 'width' | 'height'>,
  how: { readonly placement: PanelPlacement; readonly widthPxMin: number },
): CSSProperties {
  const windowWidth = window.innerWidth;
  const windowHeight = window.innerHeight;
  const widthMin = Math.max(how.widthPxMin, how.placement === 'over' ? anchor.width : 0);
  const width = Math.min(Math.max(panel.width, widthMin), windowWidth - EDGE_PX * 2);
  const left = Math.min(Math.max(anchor.left, EDGE_PX), Math.max(EDGE_PX, windowWidth - width - EDGE_PX));
  const below = how.placement === 'over' ? anchor.top : anchor.bottom + GAP_PX;
  const roomBelow = windowHeight - below - EDGE_PX;
  const fitsBelow = panel.height <= roomBelow;
  const top = fitsBelow ? below : Math.max(EDGE_PX, (how.placement === 'over' ? anchor.top + 0 : anchor.top - GAP_PX) - panel.height);
  const heightMax = windowHeight - top - EDGE_PX;
  assert(left >= 0, 'placeBox: the panel starts inside the window');
  assert(heightMax > 0 || windowHeight <= EDGE_PX * 2, 'placeBox: the panel has room to show');
  // A phone is narrower than a panel's least width: the window's width wins, and the panel's rows wrap.
  return {
    left,
    top: fitsBelow ? top : Math.max(EDGE_PX, top),
    minWidth: Math.min(widthMin, windowWidth - EDGE_PX * 2),
    maxWidth: windowWidth - EDGE_PX * 2,
    maxHeight: Math.max(heightMax, 120),
  };
}

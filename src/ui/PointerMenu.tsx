// A right-click menu opened where the pointer was: an empty fixed point at the click is the menu's anchor, so the shared
// Menu places, sizes and dismisses it as it does every other menu. Used by the code editors (Code panel, Files editor).
import { useState } from 'react';
import Menu, { type MenuEntry } from './Menu';

export interface PointerMenuPoint {
  readonly left: number;
  readonly top: number;
}

export function PointerMenu(props: {
  readonly at: PointerMenuPoint;
  readonly label: string;
  readonly entries: readonly MenuEntry[];
  readonly onClose: () => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | undefined>(undefined);
  return (
    <>
      <span ref={(element) => setAnchor(element ?? undefined)} style={{ position: 'fixed', left: props.at.left, top: props.at.top, width: 0, height: 0 }} />
      <Menu open={anchor !== undefined} anchor={anchor} label={props.label} onClose={props.onClose} placement="below-start" entries={props.entries} />
    </>
  );
}

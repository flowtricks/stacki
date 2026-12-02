// What a key does in the table while no cell is being typed into, as a pure
// function of the key, so the mapping is tested without a DOM. Typing into a
// cell (InlineEditor.tsx) has its own few keys: Enter and Tab save and move,
// Escape puts the value back.
import type { GridMove } from './gridSelection';

export type GridKeyAction =
  | { readonly kind: 'move'; readonly move: GridMove; readonly extend: boolean }
  | { readonly kind: 'edit' }
  | { readonly kind: 'type'; readonly text: string }
  | { readonly kind: 'toggle' }
  | { readonly kind: 'collapse' }
  /** Delete or Backspace empties the chosen cells, as a spreadsheet does; one step, like a paste of nothing. */
  | { readonly kind: 'clear' }
  | { readonly kind: 'none' };

export interface GridKey {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}

const ARROWS: Readonly<Record<string, GridMove>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Home: 'rowStart',
  End: 'rowEnd',
};

export function gridKeyAction(event: GridKey): GridKeyAction {
  const command = event.ctrlKey || event.metaKey;
  const arrow = ARROWS[event.key];
  if (arrow !== undefined) {
    // Cmd with an arrow belongs to the system (scrolling a page, history): left alone.
    return command ? { kind: 'none' } : { kind: 'move', move: arrow, extend: event.shiftKey };
  }
  if (command || event.altKey) {
    return { kind: 'none' };
  }
  switch (event.key) {
    case 'Tab':
      return { kind: 'move', move: event.shiftKey ? 'previous' : 'next', extend: false };
    case 'Enter':
      return event.shiftKey ? { kind: 'move', move: 'up', extend: false } : { kind: 'edit' };
    case 'F2':
      return { kind: 'edit' };
    case ' ':
      return { kind: 'toggle' };
    case 'Escape':
      return { kind: 'collapse' };
    case 'Delete':
    case 'Backspace':
      return { kind: 'clear' };
    default:
      // One printable character starts typing over the cell, as a spreadsheet does.
      return [...event.key].length === 1 ? { kind: 'type', text: event.key } : { kind: 'none' };
  }
}

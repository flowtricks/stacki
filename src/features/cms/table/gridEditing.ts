// What starting an edit on a cell does, as a pure function of the cell, the pointer and the key that started it, so
// the Airtable rules are tested without a DOM:
//
// - Enter, F2 or a double click edits the cell where it is: a line of text or a number in the cell, long text in a
//   box that grows over the cells beside it, a choice from a list dropped from the cell, anything else (a picture, a
//   reference, tags, a date, a colour, rich text) in the field's own editor in a panel anchored to the cell.
// - Typing a character replaces the value with what is typed, as in a spreadsheet: into the cell for text and
//   numbers, into the long-text box, into the choice list's search, and into a one-line box for a value that reads
//   from text (a date, a colour). Rich text and pictures keep their value: typing opens their editor instead.
// - A switch flips; the name column (a source without a title field) opens the item.
// - With a finger every edit but a switch opens as a sheet from the bottom, above the keyboard.
import { assert } from '../../../../shared/core/assert';
import type { GridPoint } from './gridSelection';
import type { CellState } from './tableTypes';

export type GridEditing =
  | { readonly kind: 'none' }
  | { readonly kind: 'inline'; readonly at: GridPoint; readonly initial: string; readonly edit: 'text' | 'number' }
  | { readonly kind: 'longtext'; readonly at: GridPoint; readonly initial: string }
  | { readonly kind: 'choice'; readonly at: GridPoint; readonly query: string }
  | { readonly kind: 'sheet'; readonly at: GridPoint; readonly row: number; readonly column: string }
  | { readonly kind: 'bulk' };

export type EditStart = GridEditing | { readonly kind: 'toggle' } | { readonly kind: 'open' };

export interface EditRequest {
  readonly at: GridPoint;
  /** The source row and the column's key. */
  readonly row: number;
  readonly column: string;
  /** The name column of a source without a title field: not a field, so it opens the item. */
  readonly nameColumn: boolean;
  /** The character typed to start the edit; undefined for Enter, F2, a double click or a tap. */
  readonly typed: string | undefined;
  readonly coarse: boolean;
  /** The text an in-cell editor starts from when nothing was typed. */
  readonly text: () => string;
}

export function editStart(state: CellState, request: EditRequest): EditStart {
  assert(request.row >= 0, 'editStart: rows start at zero');
  assert(request.typed === undefined || request.typed.length > 0, 'editStart: a typed start carries what was typed');
  if (state.loading) {
    return { kind: 'none' };
  }
  if (request.nameColumn) {
    return request.typed === undefined ? { kind: 'open' } : { kind: 'none' };
  }
  const sheet: GridEditing = { kind: 'sheet', at: request.at, row: request.row, column: request.column };
  switch (state.edit) {
    case 'locked':
      return { kind: 'none' };
    case 'toggle':
      return request.typed === undefined ? { kind: 'toggle' } : { kind: 'none' };
    case 'text':
    case 'number':
      if (request.coarse) {
        return sheet;
      }
      return { kind: 'inline', at: request.at, initial: request.typed ?? request.text(), edit: state.edit };
    case 'longtext':
      if (request.coarse) {
        return sheet;
      }
      return { kind: 'longtext', at: request.at, initial: request.typed ?? request.text() };
    case 'choice':
      if (request.coarse) {
        return sheet;
      }
      return { kind: 'choice', at: request.at, query: request.typed ?? '' };
    case 'sheet':
      // A value that reads from text (a date, a colour) takes typing in the cell, as a spreadsheet does.
      if (request.typed !== undefined && state.pasteable && !request.coarse) {
        return { kind: 'inline', at: request.at, initial: request.typed, edit: 'text' };
      }
      return sheet;
    default: {
      const exhaustive: never = state.edit;
      return exhaustive;
    }
  }
}

/** The cell an open editor sits on, to anchor it and to keep the keyboard off the grid meanwhile. */
export function editedPoint(editing: GridEditing): GridPoint | undefined {
  switch (editing.kind) {
    case 'inline':
    case 'longtext':
    case 'choice':
    case 'sheet':
      return editing.at;
    case 'none':
    case 'bulk':
      return undefined;
    default: {
      const exhaustive: never = editing;
      return exhaustive;
    }
  }
}

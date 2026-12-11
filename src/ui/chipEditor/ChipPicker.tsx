// The list that opens above the caret when the trigger character is typed: optional filter tabs, then
// candidates in groups, one highlighted, chosen by the keys `pickerKeymap` routes from the editor or by a
// click. It knows candidates, not what they stand for.
//
// The box has one fixed height whatever it holds (rows, groups, an empty state, an answer still on its
// way), and opens above the caret with its bottom edge fixed, so typing never makes it jump or flicker;
// results scroll inside it. Callers put the best match first; a new list opens scrolled to the top, and the
// highlighted row is kept in view.
//
// The editor keeps focus the whole time (a press anywhere on the box, tabs included, is stopped from taking
// it), so the highlight is controlled from outside (`activeIndex`) and the rows carry ids a caller can point
// the editor's aria-activedescendant at (`chipPickerOptionId`). Any number of candidates is taken: rows are
// drawn a batch at a time as the list is scrolled, and the highlighted one is always drawn.
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { ReactNode, RefCallback } from 'react';
import { assert } from '../../../shared/core/assert';
import { EmptyState } from '../EmptyState';
import { useGrowingSlice } from '../growingSlice';
import Popup from '../Popup';
import { placeMenu } from '../menuModel';
import { SegmentedTabs, type SegmentedTab } from '../SegmentedTabs';
import { SearchIcon } from '../Icons';
import './chipEditor.css';

/** The rows drawn first, and added each time the list's end comes into reach. */
const CHIP_PICKER_BATCH_ROWS = 100;
/** The box's one height: it never changes while the person types (clamped to the window when that is smaller). */
export const CHIP_PICKER_HEIGHT_PX = 320;

export interface ChipPickerCandidate {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  /** Candidates with the same group are listed together under its name, in the order groups first appear. */
  readonly group?: string;
  readonly icon?: ReactNode;
}

export interface ChipPickerTabs<T extends string> {
  readonly tabs: readonly SegmentedTab<T>[];
  readonly value: T;
  readonly label: string;
  readonly onPick: (value: T) => void;
}

export interface ChipPickerProps<T extends string> {
  readonly open: boolean;
  /** Viewport coordinates of the caret: the list opens above it, or below when there is no room. */
  readonly anchor: { readonly left: number; readonly top: number; readonly bottom: number } | undefined;
  readonly candidates: readonly ChipPickerCandidate[];
  readonly activeIndex: number;
  /** The listbox's accessible name and the prefix of its row ids. */
  readonly label: string;
  readonly listId: string;
  readonly emptyText: string;
  /** Filter tabs above the rows. */
  readonly tabs?: ChipPickerTabs<T> | undefined;
  readonly onActiveChange: (index: number) => void;
  readonly onChoose: (candidate: ChipPickerCandidate) => void;
  readonly onClose: () => void;
}

export function chipPickerOptionId(listId: string, index: number): string {
  return `${listId}-option-${index}`;
}

const WIDTH_PX = 320;
const EDGE_PX = 8;

export function ChipPicker<T extends string>(props: ChipPickerProps<T>) {
  assert(props.activeIndex >= 0, 'ChipPicker: the active row is not negative');
  const [list, setList] = useState<HTMLDivElement | undefined>(undefined);
  const slice = useGrowingSlice(`${props.listId}:${props.tabs?.value ?? ''}`, props.candidates.length, CHIP_PICKER_BATCH_ROWS);
  const drawn = Math.max(slice.shown, Math.min(props.activeIndex + 1, props.candidates.length));
  const { reveal, rootRef } = slice;
  useEffect(() => reveal(props.activeIndex + 1), [reveal, props.activeIndex]);
  const attachList = useCallback<RefCallback<HTMLDivElement>>(
    (element) => {
      setList(element ?? undefined);
      rootRef(element);
    },
    [rootRef],
  );
  const anchor = props.anchor;
  // The highlighted row stays in view; a new list starts at its top, where the best match is.
  useLayoutEffect(() => {
    if (list === undefined) {
      return;
    }
    const row = list.ownerDocument.getElementById(chipPickerOptionId(props.listId, props.activeIndex));
    if (row !== null && list.contains(row) && typeof row.scrollIntoView === 'function') {
      row.scrollIntoView({ block: 'nearest' });
    } else {
      list.scrollTop = 0;
    }
  }, [list, props.listId, props.activeIndex, props.candidates]);
  if (anchor === undefined) {
    return undefined;
  }
  const height = Math.max(1, Math.min(CHIP_PICKER_HEIGHT_PX, window.innerHeight - 2 * EDGE_PX));
  // Placed from its fixed size only, never re-measured: nothing it shows can move it.
  const shown = placeMenu(
    { left: anchor.left, top: anchor.top, width: 0, height: anchor.bottom - anchor.top },
    { width: WIDTH_PX, height },
    { width: window.innerWidth, height: window.innerHeight },
    'above-start',
  );
  let lastGroup: string | undefined;
  return (
    <Popup
      mode="popover"
      open={props.open}
      onClose={props.onClose}
      keepOnScroll
      role="listbox"
      label={props.label}
      className="chip-picker"
      style={{ position: 'fixed', left: shown.left, top: shown.top, width: WIDTH_PX, height }}
      // A press anywhere on the box, a tab included, must not move focus out of the editor.
      onMouseDown={(event) => event.preventDefault()}
    >
      {props.tabs !== undefined && (
        <div className="chip-picker-tabs">
          <SegmentedTabs tabs={props.tabs.tabs} value={props.tabs.value} label={props.tabs.label} onPick={props.tabs.onPick} />
        </div>
      )}
      <div ref={attachList} className="chip-picker-list">
        {props.candidates.length === 0 ? (
          <div className="chip-picker-empty">
            <EmptyState icon={<SearchIcon size={16} />} title={props.emptyText} align="center" />
          </div>
        ) : (
          props.candidates.slice(0, drawn).map((candidate, index) => {
            const heading = candidate.group !== undefined && candidate.group !== lastGroup ? candidate.group : undefined;
            lastGroup = candidate.group;
            return (
              <div key={candidate.id} role="presentation">
                {heading !== undefined && (
                  <div role="presentation" className="chip-picker-heading">
                    {heading}
                  </div>
                )}
                <div
                  role="option"
                  id={chipPickerOptionId(props.listId, index)}
                  aria-selected={index === props.activeIndex}
                  className={index === props.activeIndex ? 'chip-picker-option is-active' : 'chip-picker-option'}
                  onMouseEnter={() => props.onActiveChange(index)}
                  onClick={() => props.onChoose(candidate)}
                >
                  {candidate.icon !== undefined && <span className="chip-picker-icon">{candidate.icon}</span>}
                  <span className="chip-picker-text">
                    <span className="chip-picker-label">{candidate.label}</span>
                    {candidate.description !== undefined && <span className="chip-picker-description">{candidate.description}</span>}
                  </span>
                </div>
              </div>
            );
          })
        )}
        {drawn < props.candidates.length && <div ref={slice.sentinelRef} aria-hidden="true" />}
      </div>
    </Popup>
  );
}

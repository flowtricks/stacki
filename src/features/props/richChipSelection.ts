// Selecting across the Content field's data chips (RichContent.tsx).
//
// A chip is a `contenteditable="false"` pill inside the editable field. Two things kept a
// selection from taking chips along: the chip was `user-select: none` (styles.css), so a drag
// or a Shift+click that reached one stopped short of it, and a press on a chip was taken
// whole for the chip's menu (preventDefault on mousedown), so a drag that started on a chip
// selected nothing. The stylesheet now lets the chips be selected (richChipSelection.css), a
// Shift+click or a double or triple click on a chip is the browser's own, and a press on a
// chip is a click only when it does not move: one that moves selects from the chip to the
// pointer, as a drag from a word does. Chips inside the selection are marked so they show a
// fill: the browser's own highlight only tints a chip's letters, which reads as "not taken".
import { PLATFORM_LIMITS } from '../../../shared/core/limits';
import { assert } from '../../../shared/core/assert';
import { isDOMElement } from './richContentModel';

/** On a chip inside the selection; never read back (richContentModel.ts reads a chip's data-expr alone). */
export const CHIP_SELECTED_CLASS = 'is-selected';
const CHIP_SELECTOR = '.expr-chip';

export const RICH_CHIP_LIMITS = {
  // A press that moves less than this is a click that wobbled, not a drag (the canvas's rule too).
  dragDistancePxMin: 4,
  // Chips one field marks; a field holds a few, and past this the rest go unmarked rather than stall a selection.
  chipsMarkedMax: PLATFORM_LIMITS.arrayLengthMax,
} as const satisfies Record<string, number>;

/** Marks each chip in `host` that the document's selection covers, and unmarks the rest. */
export function markSelectedChips(host: HTMLElement): void {
  const selection = host.ownerDocument.getSelection();
  const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : undefined;
  const chips = host.querySelectorAll(CHIP_SELECTOR);
  const count = Math.min(chips.length, RICH_CHIP_LIMITS.chipsMarkedMax);
  for (let index = 0; index < count; index++) {
    const chip = chips[index];
    assert(chip !== undefined, 'markSelectedChips: a chip at every index below the count');
    const selected = range !== undefined && !range.collapsed && chipInRange(chip, range);
    if (chip.classList.contains(CHIP_SELECTED_CLASS) !== selected) {
      chip.classList.toggle(CHIP_SELECTED_CLASS, selected);
    }
  }
}

// A chip is selected when the range starts at or before it and ends at or after it: an atomic
// chip is never half taken, and one the range only touches at an edge is not taken at all.
function chipInRange(chip: Element, range: Range): boolean {
  const parent = chip.parentNode;
  if (parent === null) {
    return false;
  }
  const index = Array.prototype.indexOf.call(parent.childNodes, chip);
  assert(index >= 0, 'chipInRange: a chip is one of its parent’s children');
  const startsBefore = range.comparePoint(parent, index) >= 0;
  const endsAfter = range.comparePoint(parent, index + 1) <= 0;
  return startsBefore && endsAfter;
}

/** What a press on a chip turned out to be, for the field to answer. */
export interface ChipPressHandlers {
  /** The press did not move: the chip's menu. */
  readonly onClick: (chip: Element) => void;
}

/**
 * Handles a primary-button press on a chip in `host`. A press that moves selects from the
 * chip to the pointer; one that does not is a click. Returns false when the press is not one
 * this handles (another button, a modifier, a double or triple click, not on a chip), which
 * the browser then answers as it answers any press in an editable field.
 */
export function richChipPress(event: MouseEvent, host: HTMLElement, handlers: ChipPressHandlers): boolean {
  // The field's own realm, so a press in a test document or a frame narrows as one in the app does.
  const NodeType = host.ownerDocument.defaultView?.Node;
  const target = event.target;
  const chip = NodeType !== undefined && target instanceof NodeType ? chipOf(target, host) : undefined;
  if (chip === undefined) {
    return false;
  }
  if (event.button !== 0) {
    return false;
  }
  if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) {
    return false; // Shift+click extends the selection over the chip; the browser does that.
  }
  if (event.detail > 1) {
    return selectChipByCount(chip, host, event.detail);
  }
  event.preventDefault(); // The caret never lands in the chip, and the press waits to see whether it moves.
  followPress(event, chip, host, handlers);
  return true;
}

function chipOf(target: Node, host: HTMLElement): Element | undefined {
  const element = isDOMElement(target) ? target : (target.parentElement ?? undefined);
  const chip = element?.closest(CHIP_SELECTOR) ?? undefined;
  return chip !== undefined && host.contains(chip) ? chip : undefined;
}

// A double click takes the chip, as it takes a word; a triple click takes the field's whole text, as it takes a line.
function selectChipByCount(chip: Element, host: HTMLElement, count: number): boolean {
  assert(count > 1, 'selectChipByCount: a double or triple click');
  const selection = host.ownerDocument.getSelection();
  if (selection === null) {
    return false;
  }
  const range = host.ownerDocument.createRange();
  if (count === 2) {
    range.selectNode(chip);
  } else {
    range.selectNodeContents(host);
  }
  host.focus({ preventScroll: true });
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}

// The rest of a press that began on a chip, followed on the document until the button comes up.
function followPress(event: MouseEvent, chip: Element, host: HTMLElement, handlers: ChipPressHandlers): void {
  const view = host.ownerDocument.defaultView;
  assert(view !== null, 'followPress: the field is in a window');
  const startX = event.clientX;
  const startY = event.clientY;
  let dragging = false;
  const move = (next: MouseEvent): void => {
    if (!dragging) {
      if (Math.hypot(next.clientX - startX, next.clientY - startY) < RICH_CHIP_LIMITS.dragDistancePxMin) {
        return;
      }
      dragging = true;
      host.focus({ preventScroll: true });
    }
    selectFromChip(chip, host, next.clientX, next.clientY);
  };
  const up = (): void => {
    view.removeEventListener('mousemove', move, true);
    view.removeEventListener('mouseup', up, true);
    if (!dragging) {
      handlers.onClick(chip);
    }
  };
  view.addEventListener('mousemove', move, true);
  view.addEventListener('mouseup', up, true);
}

// The selection from the chip's far side to the point under the pointer: dragging forward
// takes the chip from its start, dragging back takes it from its end.
function selectFromChip(chip: Element, host: HTMLElement, x: number, y: number): void {
  const document = host.ownerDocument;
  const selection = document.getSelection();
  const point = document.caretRangeFromPoint(x, y) ?? undefined;
  if (selection === null || point === undefined) {
    return;
  }
  const focus = editablePoint(point, host, x);
  if (focus === undefined) {
    return; // Outside the field: the selection stays where the pointer last was inside it.
  }
  const around = document.createRange();
  around.selectNode(chip);
  const forward = around.comparePoint(focus.node, focus.offset) >= 0;
  const anchor = around.cloneRange();
  anchor.collapse(forward);
  selection.setBaseAndExtent(anchor.startContainer, anchor.startOffset, focus.node, focus.offset);
}

// The point under the pointer as a place in the field's editable text: inside a chip, the side of it nearer the pointer.
function editablePoint(point: Range, host: HTMLElement, x: number): { readonly node: Node; readonly offset: number } | undefined {
  if (!host.contains(point.startContainer)) {
    return undefined;
  }
  const chip = chipOf(point.startContainer, host);
  if (chip === undefined) {
    return { node: point.startContainer, offset: point.startOffset };
  }
  const parent = chip.parentNode;
  assert(parent !== null, 'editablePoint: a chip in the field has a parent');
  const index = Array.prototype.indexOf.call(parent.childNodes, chip);
  const box = chip.getBoundingClientRect();
  const after = x >= box.left + Math.floor(box.width / 2);
  return { node: parent, offset: after ? index + 1 : index };
}

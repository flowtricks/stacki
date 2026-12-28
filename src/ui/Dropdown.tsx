import Popup from './Popup';
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, MutableRefObject, ReactNode, RefCallback, RefObject } from 'react';
import { endDragNotes, hoverNote } from './sound';
import { useSoundHere } from './soundScope';
import { useHeldRow } from './heldRow';
import { ChevronDownIcon, CheckIcon } from './Icons';
import { SkeletonRows } from './Skeleton';
import { assert } from '../../shared/core/assert';
import { useGrowingSlice, type GrowingSlice } from './growingSlice';
import { LIMITS } from '../../shared/core/limits';
import { useTranslate } from '../lib/i18n/useTranslate';
import { foldForSearch, searchMatches } from './dropdownSearch';

export { foldForSearch, searchMatches } from './dropdownSearch';

export const POPUP_GAP = 4;
const POPUP_EDGE = 8;
const POPUP_MIN = 120;
const POPUP_PADDING_HEIGHT = 8;
const OPTION_HEIGHT = 26;
// A row with its description beneath the label (styles.css `.dd-stacked`): 40px for a one-line description, at most
// 52px when it wraps to its second (and last) line. The list's height is worked out at the taller one, so a menu of
// short descriptions only ends sooner than planned.
const STACKED_OPTION_HEIGHT = 52;
// A menu of described rows is never wider than this, or than the panel it opens from less POPUP_EDGE on each side:
// its descriptions wrap instead of stretching it across the canvas (owner report, 2026-12-03).
const STACKED_MENU_WIDTH_MAX = 280;
const SEARCH_HEIGHT = 36;
// A searchable menu is never narrower than this (styles.css `.dd-searchable`),
// so its position is worked out at this width, inside the window.
const SEARCHABLE_WIDTH_MIN = 300;
// The tallest a list grows before it scrolls: about a dozen options, so a long
// list (time zones, locales) is a list to scroll, not a wall down the window.
const MENU_HEIGHT_MAX = 320;
/** A horizontal span on screen, in CSS pixels. */
export interface Span {
  readonly left: number;
  readonly right: number;
}

/**
 * Where a menu of described rows goes across: its trigger's (or stated least) width, capped at
 * STACKED_MENU_WIDTH_MAX and at the panel less POPUP_EDGE each side. It hangs from the trigger's start edge, and from
 * its end edge when that would run past the panel, so a menu opened at the panel's right stays inside it.
 */
export function stackedMenuSpan(trigger: Span, bound: Span, widthPxMin: number, direction: 'ltr' | 'rtl'): { readonly left: number; readonly width: number } {
  assert(trigger.right >= trigger.left, 'stackedMenuSpan: the trigger has a width');
  assert(bound.right - bound.left > POPUP_EDGE * 2, 'stackedMenuSpan: the bound has room inside its edges');
  const inner: Span = { left: bound.left + POPUP_EDGE, right: bound.right - POPUP_EDGE };
  const width = Math.min(Math.max(trigger.right - trigger.left, widthPxMin), STACKED_MENU_WIDTH_MAX, inner.right - inner.left);
  const fromStart = direction === 'rtl' ? trigger.right - width : trigger.left;
  const fromEnd = direction === 'rtl' ? trigger.left : trigger.right - width;
  let left = fromStart;
  if (left + width > inner.right || left < inner.left) {
    left = fromEnd;
  }
  left = Math.max(inner.left, Math.min(left, inner.right - width));
  assert(left >= inner.left, 'stackedMenuSpan: the menu starts inside the bound');
  assert(left + width <= inner.right + 0.5, 'stackedMenuSpan: the menu ends inside the bound');
  return { left, width };
}

/** The panel a trigger sits in, within the window; the window itself for a trigger in no panel. */
function menuBound(trigger: HTMLElement): Span {
  const panel = trigger.closest('.panel')?.getBoundingClientRect();
  if (panel === undefined) {
    return { left: 0, right: window.innerWidth };
  }
  return { left: Math.max(0, panel.left), right: Math.min(window.innerWidth, panel.right) };
}

export function popupBox(rectangle: Pick<DOMRect, 'top' | 'bottom'>, wanted: number, windowHeight: number) {
  const below = windowHeight - rectangle.bottom - POPUP_GAP - POPUP_EDGE;
  const above = rectangle.top - POPUP_GAP - POPUP_EDGE;
  const up = wanted > below && above > below;
  const room = Math.max(POPUP_MIN, up ? above : below);
  return {
    top: up ? undefined : rectangle.bottom + POPUP_GAP,
    bottom: up ? windowHeight - rectangle.top + POPUP_GAP : undefined,
    maxHeight: wanted > room ? room : undefined,
  };
}
/** A row's color family; absent is the default text color. */
export type DropdownOptionTone = 'collection';
export interface DropdownOption<T = string> {
  readonly value: T;
  readonly label: string;
  /**
   * The trigger's words when this option is chosen, where they differ from the row's: robots.txt's "Same as Everyone"
   * row reads as the answer it inherits ("Allowed") on the closed field.
   */
  readonly triggerLabel?: string;
  readonly hint?: string;
  readonly group?: string;
  /** A mark beside the group's heading (a CMS's logo); taken from the group's first option. */
  readonly groupIcon?: ReactNode;
  readonly description?: string;
  /** The row's tooltip: more than its label says (what a computed value is computed from). */
  readonly title?: string;
  readonly icon?: ReactNode;
  /**
   * What the menu row draws in place of its `icon` and `label`: a colored tag (an audit's Error, Warning or Off). The
   * `label` stays the words a search matches and the closed trigger shows beside the `icon`.
   */
  readonly rowView?: ReactNode;
  /**
   * `collection`: a page a CMS collection generates, purple as it is in the Pages panel (label, icon,
   * and the group heading over it). The highlighted row keeps the highlight's white for contrast.
   */
  readonly tone?: DropdownOptionTone;
  readonly dim?: boolean;
  /** Listed but not choosable; its `description` says why. */
  readonly disabled?: boolean;
  /** Extra words a search matches (the description, synonyms) without showing them twice. */
  readonly keywords?: string;
  /** Listed whatever the search says, so a way out (a "None" row) is never filtered away. */
  readonly pinned?: boolean;
}
export interface DropdownProps<T = string> {
  readonly disabled?: boolean;
  readonly ariaLabel?: string;
  readonly value: T;
  readonly options: readonly DropdownOption<T>[];
  readonly onChange: (value: T) => void;
  readonly className?: string;
  /** The field is refused and empty: the trigger takes the error fill and `aria-invalid` (why is told by a toast, not here). */
  readonly invalid?: boolean;
  readonly menuClassName?: string;
  /** The menu's least width; it is never narrower than its trigger either way. */
  readonly menuWidthMin?: number;
  /**
   * Which edge of the trigger the menu hangs from. `start` (the default) lines the menu up with the trigger's text;
   * `end` lines its far edge up with the trigger's, for a trigger at the end of a row or a block, so the menu opens
   * back over the row instead of past it. An `end` menu keeps its least width, so its far edge stays put.
   */
  readonly menuAlign?: 'start' | 'end';
  /** `stacked` draws each option's description beneath its label; the trigger still shows the label alone. */
  readonly optionLayout?: 'line' | 'stacked';
  readonly placeholder?: string;
  /**
   * Whether hovering or arrowing to an option previews it before it is picked.
   * Preview is opt-in and reserved for live canvas previews of a component prop:
   * everywhere else (dialogs, settings forms) a hover only highlights the row, and
   * the field keeps showing the committed value until a click or Enter.
   * It defaults to on exactly when `onPreview` is passed. Set it without `onPreview`
   * to preview by writing through `onChange`, reverted on close.
   */
  readonly livePreview?: boolean;
  readonly onPrepare?: () => void;
  /** The list was opened (not merely approached): a live preview renders its options ahead from here. */
  readonly onOpen?: () => void;
  readonly onPreview?: (value: T) => void;
  readonly onCancelPreview?: () => void;
  readonly onCommitPreview?: () => void;
  /**
   * The row the person is on while the menu is open, by pointer or arrow keys, for a
   * preview outside the field (an app's canvas highlight). It is heard once per change:
   * `undefined` when the pointer leaves the rows, the row is disabled, or the menu
   * closes. It never changes the value, and opening the menu announces nothing.
   */
  readonly onHighlight?: (value: T | undefined) => void;
  readonly searchable?: boolean;
  readonly searchPlaceholder?: string;
  /** More options are still arriving: the list ends with skeleton rows, and an empty list is not yet "nothing matches". */
  readonly loading?: boolean;
  /** A last row that makes a new option from a typed name, in place inside the menu (a new folder). */
  readonly createRow?: DropdownCreateRow<T>;
}

/**
 * The menu's "New …" row. Choosing it turns the row into a text field in place; Enter makes the option when
 * `validate` has no objection and selects the value `onCreate` answers, Escape (or a press elsewhere) puts the row
 * back, and a second Escape closes the menu. Shown whatever a search says, after every option.
 */
export interface DropdownCreateRow<T> {
  readonly label: string;
  readonly icon?: ReactNode;
  readonly placeholder: string;
  /** Why the typed text cannot be made, in the language on screen; undefined when it can. */
  readonly validate: (text: string) => string | undefined;
  /** Makes the option from text `validate` accepted and answers the value to select. */
  readonly onCreate: (text: string) => T;
}

/** The rows a menu draws first and adds each time its end comes into reach. */
const DROPDOWN_BATCH_ROWS = 200;

/**
 * The ref of the element after a menu's last drawn row: it is the slice's sentinel, and it names the element that
 * scrolls, which in a searchable menu is the list around it and in a plain one the popup around that.
 */
export function useMenuEnd(
  { rootRef, sentinelRef }: Pick<GrowingSlice, 'rootRef' | 'sentinelRef'>,
  { searchable }: { readonly searchable: boolean },
): RefCallback<HTMLElement> {
  return useCallback<RefCallback<HTMLElement>>(
    (element) => {
      const list = element?.parentElement ?? undefined;
      const scroller = searchable ? list : (list?.closest<HTMLElement>('.dd-popup') ?? undefined);
      if (scroller !== undefined) {
        rootRef(scroller);
      }
      sentinelRef(element);
    },
    [rootRef, sentinelRef, searchable],
  );
}

/** The longest name the create row takes: a field, not a document. */
export const DROPDOWN_CREATE_CHARS_MAX = 200;
interface Selection<T> {
  readonly open: boolean;
  readonly highlight: number;
  readonly query: string;
  readonly visible: readonly DropdownOption<T>[];
  readonly selected: DropdownOption<T> | undefined;
  readonly setOpen: (open: boolean) => void;
  readonly setHighlight: (highlight: number) => void;
  readonly setQuery: (query: string) => void;
  readonly triggerRef: RefObject<HTMLButtonElement>;
  readonly popupRef: RefObject<HTMLDivElement>;
  readonly listRef: RefObject<HTMLDivElement>;
  readonly searchRef: RefObject<HTMLInputElement>;
  readonly committed: MutableRefObject<T>;
  // Boxed, so previewing an option whose value is itself undefined still counts.
  readonly previewed: MutableRefObject<{ readonly value: T } | undefined>;
}
interface Actions<T> {
  readonly openPopup: () => void;
  readonly close: () => void;
  readonly preview: (index: number) => void;
  readonly hover: (index: number) => void;
  /** The pointer left the options: a preview that can be dropped without a write is dropped. */
  readonly leave: () => void;
  readonly pick: (option: DropdownOption<T>) => void;
}
type Controller<T> = Selection<T> & Actions<T>;
type PopupPosition = ReturnType<typeof popupBox> & {
  readonly left: number;
  readonly width: number;
  /** A menu of described rows keeps the width it was given (its descriptions wrap); others grow to their longest. */
  readonly widthFixed: boolean;
  /** The right edge the menu grows to at most: the panel's, less the gap, so a menu at its right stays inside it. */
  readonly rightMax: number;
};

// Hover previews are opt-in (see `livePreview`) and remain distinct from committed
// choices: closing reverts, while selecting an already-previewed row avoids writing
// the same value twice. Without a preview, hovering and arrowing move the highlight only.
export default function Dropdown<T>(props: DropdownProps<T>) {
  const state = useDropdownSelection(props);
  const actions = useDropdownActions(props, state);
  const control = { ...state, ...actions };
  const position = useDropdownPosition(state, {
    optionHeightPx: props.optionLayout === 'stacked' ? STACKED_OPTION_HEIGHT : OPTION_HEIGHT,
    searchable: props.searchable ?? false,
    stacked: props.optionLayout === 'stacked',
    widthPxMin: props.menuWidthMin ?? 0,
    align: props.menuAlign ?? 'start',
  });
  useDropdownSound(state);
  useDropdownFocus(state, { searchable: props.searchable ?? false });
  useEffect(() => {
    if (props.disabled && state.open) {
      actions.close();
    }
  }, [props.disabled, state.open, actions]);
  const onKey = (event: KeyboardEvent<HTMLElement>) => dropdownKey(event, control, props);
  return (
    <>
      <button
        type="button"
        disabled={props.disabled}
        aria-label={props.ariaLabel}
        aria-expanded={state.open}
        aria-invalid={props.invalid === true ? true : undefined}
        ref={state.triggerRef}
        className={`dd-trigger ${props.className || ''}`}
        // The chosen row's tooltip is the trigger's too: what it names is the same.
        data-tooltip={state.selected?.title}
        onMouseEnter={props.onPrepare}
        onFocus={props.onPrepare}
        onClick={() => (state.open ? actions.close() : actions.openPopup())}
        onKeyDown={onKey}
      >
        {state.selected?.icon && <span className="dd-icon">{state.selected.icon}</span>}
        <span className={`dd-label ${state.selected && !state.selected.dim ? '' : 'dim'}`}>
          {state.selected ? (state.selected.triggerLabel ?? state.selected.label) : props.placeholder || ''}
        </span>
        <span className="dd-chevron">
          <ChevronDownIcon size={11} />
        </span>
      </button>
      {position && <DropdownPopup control={control} props={props} position={position} onKey={onKey} />}
    </>
  );
}

function useDropdownSelection<T>(props: DropdownProps<T>): Selection<T> {
  assert(props.options.length <= LIMITS.scanEntriesMax, 'Dropdown option count exceeds limit');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const committed = useRef(props.value);
  const previewed = useRef<{ readonly value: T } | undefined>(undefined);
  const queryText = foldForSearch(query.trim());
  const matches = props.searchable && queryText ? searchMatches(props.options, queryText) : props.options;
  // Every match: the keyboard moves over all of them, while the list draws them a batch at a time.
  const visible = matches;
  useHeldRow({ open, query, rows: visible, index: highlight, setIndex: setHighlight });
  return {
    open,
    setOpen,
    highlight,
    setHighlight,
    query,
    setQuery,
    visible,
    selected: props.options.find((option) => option.value === props.value),
    triggerRef,
    popupRef,
    listRef,
    searchRef,
    committed,
    previewed,
  };
}

// One frame lets an immediate press commit before hover preview rerenders its row.
// Waiting longer makes the canvas feel stale as the pointer crosses options.
function useDropdownActions<T>(props: DropdownProps<T>, state: Selection<T>): Actions<T> {
  const { setOpen, setHighlight, committed, previewed, visible } = state;
  const { value, options, onChange, onPreview, onPrepare, onOpen, onCancelPreview } = props;
  const announceHighlight = useHighlightAnnouncer(props.onHighlight, { open: state.open });
  // No handler, no preview: a stray hover must never change a form's value.
  const livePreview = props.livePreview ?? onPreview !== undefined;
  const hoverFrame = useRef<number | undefined>(undefined);
  const cancelHover = useCallback((): void => {
    if (hoverFrame.current !== undefined) {
      window.cancelAnimationFrame(hoverFrame.current);
      hoverFrame.current = undefined;
    }
  }, []);
  useEffect(() => () => cancelHover(), [cancelHover]);
  // A panel can go while its list is open (a new selection, a remount). No close runs
  // then, so a preview on the canvas would outlive the control that could end it.
  const cancelPreview = useRef(onCancelPreview);
  cancelPreview.current = onCancelPreview;
  useEffect(
    () => () => {
      if (previewed.current !== undefined) {
        previewed.current = undefined;
        cancelPreview.current?.();
      }
    },
    [previewed],
  );
  const previewOption = (option: DropdownOption<T>): void => {
    if (option.disabled === true) {
      return;
    }
    if (!livePreview) {
      return;
    }
    const applied = previewed.current?.value ?? committed.current;
    if (option.value !== applied) {
      previewed.current = { value: option.value };
      (onPreview ?? onChange)(option.value);
    }
  };
  const close = useCallback(() => {
    cancelHover();
    setOpen(false);
    if (onCancelPreview) {
      onCancelPreview();
    } else if (previewed.current !== undefined && previewed.current.value !== committed.current) {
      onChange(committed.current);
    }
    previewed.current = undefined;
  }, [setOpen, previewed, committed, onChange, cancelHover, onCancelPreview]);
  return {
    close,
    openPopup: () => {
      cancelHover();
      onPrepare?.();
      onOpen?.();
      initializeDropdown(state, value);
      setHighlight(options.findIndex((option) => option.value === value));
      setOpen(true);
    },
    preview: (index) => {
      cancelHover();
      setHighlight(index);
      const option = visible[index];
      announceHighlight(option);
      if (option) {
        previewOption(option);
      }
    },
    hover: (index) => {
      cancelHover();
      setHighlight(index);
      const option = visible[index];
      announceHighlight(option);
      if (option && livePreview) {
        hoverFrame.current = window.requestAnimationFrame(() => previewOption(option));
      }
    },
    leave: () => {
      announceHighlight(undefined);
      // Only a canvas preview (onCancelPreview) is dropped on the way out. A dropdown
      // that previews by writing keeps its row until it closes, as it always has.
      if (onCancelPreview === undefined) {
        return;
      }
      cancelHover();
      if (previewed.current !== undefined) {
        previewed.current = undefined;
        onCancelPreview();
      }
    },
    pick: (option) => {
      if (option.disabled === true) {
        return;
      }
      cancelHover();
      commitDropdownOption(props, state, option);
    },
  };
}

/**
 * Tells `onHighlight` about the row the person moved to, only when it changed, and
 * `undefined` when the menu closes or the dropdown goes while open. Nothing told yet
 * reads as `undefined`, so a close before any highlight tells nothing.
 */
function useHighlightAnnouncer<T>(
  onHighlight: ((value: T | undefined) => void) | undefined,
  { open }: { readonly open: boolean },
): (option: DropdownOption<T> | undefined) => void {
  const told = useRef<T | undefined>(undefined);
  const listener = useRef(onHighlight);
  listener.current = onHighlight;
  const announce = useCallback((option: DropdownOption<T> | undefined): void => {
    const value = option === undefined || option.disabled === true ? undefined : option.value;
    if (Object.is(told.current, value)) {
      return; // Once per change: the pointer moving within one row tells nothing new.
    }
    told.current = value;
    listener.current?.(value);
  }, []);
  useEffect(() => {
    if (!open) {
      announce(undefined);
    }
  }, [open, announce]);
  useEffect(() => () => announce(undefined), [announce]);
  return announce;
}

function initializeDropdown<T>(state: Selection<T>, value: T): void {
  const { committed, previewed, setQuery } = state;
  committed.current = value;
  previewed.current = undefined;
  setQuery('');
}

function commitDropdownOption<T>(props: DropdownProps<T>, state: Selection<T>, option: DropdownOption<T>): void {
  const { onPreview, onCancelPreview, onCommitPreview, onChange } = props;
  const { committed, previewed, setOpen, triggerRef } = state;
  const applied = onPreview ? committed.current : (previewed.current?.value ?? committed.current);
  if (onPreview) {
    onPreview(option.value);
    if (option.value === committed.current) {
      onCancelPreview?.();
    } else {
      onCommitPreview?.();
    }
  }
  committed.current = option.value;
  previewed.current = undefined;
  setOpen(false);
  if (option.value !== applied) {
    onChange(option.value);
  }
  triggerRef.current?.focus();
}

function useDropdownPosition<T>(
  state: Selection<T>,
  options: {
    readonly optionHeightPx: number;
    readonly searchable: boolean;
    readonly stacked: boolean;
    readonly widthPxMin: number;
    readonly align: 'start' | 'end';
  },
) {
  const [position, setPosition] = useState<PopupPosition | undefined>(undefined);
  const { open, triggerRef, visible } = state;
  const { optionHeightPx, searchable, stacked, widthPxMin, align } = options;
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) {
      return;
    }
    const rectangle = triggerRef.current.getBoundingClientRect();
    // The popup constrains its scrolling list. Measuring the constrained popup
    // makes a long list alternate between capped and uncapped heights until
    // React aborts the render loop, so derive its intrinsic height from the
    // dimensions this component owns instead.
    const wanted = visible.length * optionHeightPx + dropdownGroupCount(visible) * OPTION_HEIGHT + POPUP_PADDING_HEIGHT + (searchable ? SEARCH_HEIGHT : 0);
    const shown = Math.min(wanted, MENU_HEIGHT_MAX);
    const box = popupBox(rectangle, shown, window.innerHeight);
    // A menu wider than its trigger (a compact "Match all") grows to its
    // minimum and slides as far as it must to stay inside the window.
    const least = searchable ? Math.max(widthPxMin, SEARCHABLE_WIDTH_MIN) : widthPxMin;
    const direction = document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr';
    let span: { readonly left: number; readonly width: number };
    const bound = menuBound(triggerRef.current);
    if (stacked) {
      span = stackedMenuSpan(rectangle, bound, least, direction);
    } else {
      // Inside the panel the trigger sits in, as a menu of described rows is: one opened at the panel's right edge
      // slides left until it fits, rather than running over the next panel or out of the window.
      const inner = { left: bound.left + POPUP_EDGE, right: bound.right - POPUP_EDGE };
      const width = Math.min(Math.max(rectangle.width, least), inner.right - inner.left);
      // The menu hangs from the edge where the trigger's text starts: its right edge in a right-to-left interface.
      const fromRight = (direction === 'rtl') === (align === 'start');
      const startLeft = fromRight ? rectangle.right - width : rectangle.left;
      span = { left: Math.max(inner.left, Math.min(startLeft, inner.right - width)), width };
    }
    const next = {
      ...span,
      widthFixed: stacked || align === 'end',
      rightMax: bound.right - POPUP_EDGE,
      ...box,
      maxHeight: wanted > shown ? Math.min(box.maxHeight ?? shown, shown) : box.maxHeight,
    };
    setPosition((previous) =>
      previous &&
      previous.left === next.left &&
      previous.width === next.width &&
      previous.top === next.top &&
      previous.bottom === next.bottom &&
      previous.maxHeight === next.maxHeight &&
      previous.rightMax === next.rightMax
        ? previous
        : next,
    );
  }, [open, triggerRef, visible, optionHeightPx, searchable, stacked, widthPxMin, align]);
  return position;
}

function useDropdownSound<T>({ open, highlight, visible }: Selection<T>): void {
  const sounds = useSoundHere();
  const placed = useRef(false);
  useEffect(() => {
    if (!sounds) {
      return;
    }
    if (!open) {
      if (placed.current) {
        placed.current = false;
        endDragNotes();
      }
      return;
    }
    if (!placed.current) {
      placed.current = true;
      return;
    }
    if (visible[highlight]) {
      hoverNote(highlight, visible.length);
    }
  }, [sounds, open, highlight, visible]);
}

function useDropdownFocus<T>(state: Selection<T>, options: { readonly searchable: boolean }): void {
  const { open, highlight, listRef, popupRef, searchRef } = state;
  const { searchable } = options;
  useEffect(() => {
    if (!open || highlight < 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      (listRef.current || popupRef.current)?.querySelectorAll('.dd-option')[highlight]?.scrollIntoView({
        block: 'nearest',
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, highlight, listRef, popupRef]);
  useEffect(() => {
    if (!open || !searchable) {
      return undefined;
    }
    const timer = setTimeout(() => searchRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [open, searchable, searchRef]);
}

function dropdownKey<T>(event: KeyboardEvent<HTMLElement>, control: Controller<T>, props: DropdownProps<T>): void {
  if (!control.open) {
    if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      control.openPopup();
    }
    return;
  }
  switch (event.key) {
    case 'Escape':
      event.preventDefault();
      control.close();
      break;
    case 'ArrowDown':
      event.preventDefault();
      control.preview(Math.min(control.highlight + 1, control.visible.length - 1));
      break;
    case 'ArrowUp':
      event.preventDefault();
      control.preview(Math.max(control.highlight - 1, 0));
      break;
    case ' ': {
      if (props.searchable) {
        return;
      }
      event.preventDefault();
      const option = control.visible[control.highlight];
      if (option) {
        control.pick(option);
      }
      break;
    }
    case 'Enter': {
      event.preventDefault();
      const option = control.visible[control.highlight];
      if (option) {
        control.pick(option);
      }
      break;
    }
    case 'Tab':
      control.close();
      break;
  }
}

interface PopupProps<T> {
  readonly control: Controller<T>;
  readonly props: DropdownProps<T>;
  readonly position: PopupPosition;
  readonly onKey: (event: KeyboardEvent<HTMLElement>) => void;
}
// The menu is never narrower than its trigger (or its stated least width), and
// grows to its longest option so none is clipped, up to the window's edge. A
// menu of described rows keeps its given width instead: its descriptions wrap.
function menuStyle(position: PopupPosition): CSSProperties {
  const { widthFixed, rightMax, ...box } = position;
  if (widthFixed) {
    return { ...box, width: box.width };
  }
  const room = Math.max(box.width, rightMax - box.left);
  assert(room >= box.width, 'menuStyle: the menu has at least its least width');
  return { ...box, width: 'max-content', minWidth: box.width, maxWidth: room };
}

function DropdownPopup<T>({ control, props, position, onKey }: PopupProps<T>) {
  const translate = useTranslate();
  const iconSample = control.visible.find((option) => option.icon)?.icon;
  const slice = useGrowingSlice(control.query, control.visible.length, DROPDOWN_BATCH_ROWS);
  // The highlighted row is always drawn, however far down the list the keys (or the chosen value) put it.
  const drawn = Math.max(slice.shown, control.highlight + 1);
  const { reveal } = slice;
  useEffect(() => reveal(control.highlight + 1), [reveal, control.highlight]);
  const endRef = useMenuEnd(slice, { searchable: props.searchable === true });
  return (
    <Popup
      mode="popover"
      open={control.open}
      anchor={control.triggerRef.current ?? undefined}
      onClose={control.close}
      ref={control.popupRef}
      className={`dd-popup ${props.searchable ? 'dd-searchable' : ''} ${props.optionLayout === 'stacked' ? 'dd-stacked' : ''} ${props.menuClassName || ''}`}
      style={menuStyle(position)}
    >
      {props.searchable && (
        <input
          ref={control.searchRef}
          className="dd-search"
          value={control.query}
          placeholder={props.searchPlaceholder ?? translate('ui.search')}
          spellCheck={false}
          onChange={(event) => {
            control.setQuery(event.target.value);
            control.setHighlight(0);
          }}
          onKeyDown={onKey}
        />
      )}
      <div className="dd-list" role="listbox" ref={control.listRef} onMouseLeave={control.leave}>
        {control.visible.slice(0, drawn).map((option, index) => (
          <Fragment key={`${String(option.value)}-${index}`}>
            {option.group && option.group !== control.visible[index - 1]?.group && (
              <div className={`dd-group-label ${option.tone === 'collection' ? 'collection' : ''}`}>
                {option.groupIcon && <span className="dd-group-icon">{option.groupIcon}</span>}
                {option.group}
              </div>
            )}
            <DropdownRow option={option} index={index} control={control} iconSample={iconSample} />
          </Fragment>
        ))}
        {drawn < control.visible.length && <div ref={endRef} aria-hidden="true" />}
        {props.loading === true && (
          <div className="dd-loading">
            <SkeletonRows count={2} />
          </div>
        )}
        {/* A pinned row is not a match, so the list still says nothing matched beside it. */}
        {props.loading !== true && !control.visible.some((option) => option.pinned !== true) && (
          <div className="dd-empty">{translate('ui.dropdown.noMatch')}</div>
        )}
        {props.createRow !== undefined && <DropdownCreate row={props.createRow} control={control} onChange={props.onChange} />}
      </div>
    </Popup>
  );
}
type CreateMode = { readonly kind: 'row' } | { readonly kind: 'editing'; readonly text: string; readonly tried: boolean };

// The create row and its field. The field holds its own keys: arrows, Space and typeahead stay in it, Enter and
// Escape are answered here and go no further, so neither the search field nor the menu acts on them.
function DropdownCreate<T>({
  row,
  control,
  onChange,
}: {
  readonly row: DropdownCreateRow<T>;
  readonly control: Controller<T>;
  readonly onChange: (value: T) => void;
}) {
  const [mode, setMode] = useState<CreateMode>({ kind: 'row' });
  const errorId = useId();
  if (mode.kind === 'row') {
    return (
      <div
        className="dd-option dd-create"
        role="option"
        aria-selected={false}
        onMouseEnter={() => control.setHighlight(-1)}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setMode({ kind: 'editing', text: '', tried: false })}
      >
        {row.icon && <span className="dd-icon">{row.icon}</span>}
        <span className="dd-option-label">{row.label}</span>
      </div>
    );
  }
  const problem = row.validate(mode.text);
  // Nothing typed yet is not a mistake to point out; a refused Enter is.
  const shown = mode.text.length > 0 || mode.tried ? problem : undefined;
  return (
    <div className="dd-create-edit" role="group">
      <div className="dd-create-field">
        {row.icon && <span className="dd-icon">{row.icon}</span>}
        <input
          autoFocus
          value={mode.text}
          maxLength={DROPDOWN_CREATE_CHARS_MAX}
          placeholder={row.placeholder}
          aria-label={row.placeholder}
          aria-invalid={shown !== undefined}
          aria-describedby={shown === undefined ? undefined : errorId}
          spellCheck={false}
          onChange={(event) => setMode({ kind: 'editing', text: event.currentTarget.value, tried: mode.tried })}
          onBlur={() => setMode({ kind: 'row' })}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Escape') {
              event.preventDefault();
              setMode({ kind: 'row' });
              return;
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              if (problem !== undefined) {
                setMode({ kind: 'editing', text: mode.text, tried: true });
                return;
              }
              const value = row.onCreate(mode.text);
              setMode({ kind: 'row' });
              control.close();
              onChange(value);
            }
          }}
        />
      </div>
      {shown !== undefined && (
        <div className="dd-create-error" id={errorId} role="alert">
          {shown}
        </div>
      )}
    </div>
  );
}

// Rows with no icon of their own ("None", "Default") take an invisible copy of a sibling's icon, so their label
// starts where every other label does; a row's icon is the only thing that moves the label.
function DropdownRow<T>({
  option,
  index,
  control,
  iconSample,
}: {
  readonly option: DropdownOption<T>;
  readonly index: number;
  readonly control: Controller<T>;
  readonly iconSample: ReactNode;
}) {
  const highlight = index === control.highlight ? 'highlight' : '';
  const selected = option.value === control.committed.current && control.open ? 'selected' : '';
  return (
    <div
      className={`dd-option ${highlight} ${selected} ${option.dim ? 'dim' : ''} ${option.disabled === true ? 'disabled' : ''} ${option.tone === 'collection' ? 'collection' : ''} ${option.description ? 'described' : ''}`}
      role="option"
      aria-selected={option.value === control.committed.current}
      aria-disabled={option.disabled === true ? true : undefined}
      data-tooltip={option.title}
      onMouseEnter={() => control.hover(index)}
      onPointerDown={(event) => {
        if (event.pointerType === 'mouse' && event.button === 0) {
          event.preventDefault();
          control.pick(option);
        }
      }}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => control.pick(option)}
    >
      {/* The check sits at the end, so icons and images line up down the left edge. */}
      {option.rowView !== undefined ? (
        <span className="dd-option-label dd-row-view">{option.rowView}</span>
      ) : (
        <>
          {option.icon ? (
            <span className="dd-icon">{option.icon}</span>
          ) : (
            iconSample && (
              <span className="dd-icon dd-icon-spacer" aria-hidden="true">
                {iconSample}
              </span>
            )
          )}
          <span className="dd-option-label">{option.label}</span>
        </>
      )}
      {option.description && <span className="dd-description">{option.description}</span>}
      {option.hint && <span className="dd-hint">{option.hint}</span>}
      <span className="dd-check">{option.value === control.committed.current ? <CheckIcon size={11} /> : undefined}</span>
    </div>
  );
}

function dropdownGroupCount<T>(options: readonly DropdownOption<T>[]): number {
  return options.filter((option, index) => option.group && option.group !== options[index - 1]?.group).length;
}

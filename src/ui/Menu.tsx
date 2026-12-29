// The shared Menu: a rounded popover of rows, the way the model, effort, mode and chat menus
// of the AI panel are drawn. It is generic: it knows rows, not what they choose.
//
// A row is an item (title, optional muted description, optional "Recommended" style pill,
// a number or key told in a tooltip after a rest (never printed in the row), a blue check on the chosen one), a submenu (current value and
// a chevron that opens a menu to the side), a toggle (a switch at the end) or, between
// them, a heading, a muted note or a divider. `menuModel.ts` holds the row types and the
// keyboard model; this file draws them.
//
// Keyboard: Up/Down/Home/End move, Right opens a submenu and Left closes it, Enter/Space
// choose, a digit chooses the row with that `numberKey`, a letter chooses the row with that
// `accelerator`, Escape closes the topmost menu (the popup does that itself, so a submenu
// closes before the menu that owns it). Focus is real focus on the row buttons, so a screen
// reader hears the row, its description and whether it is checked.
//
// Pointer: hovering a row focuses it; hovering a submenu row opens it after a short
// delay and hovering another row closes it after one, so a pointer crossing the corner on
// its way to the submenu does not lose it. The check ends the row, so icons line up on the left.
//
// Usage: keep `open` and the anchor in the caller (useMenuTrigger does both) and pass the rows.
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode, RefCallback } from 'react';
import { assert } from '../../shared/core/assert';
import Popup from './Popup';
import { CheckIcon, ChevronRightIcon } from './Icons';
import { centralIcon } from './central/CentralIcon';
import { info as centralInfo } from './central/centralGeometry';
import { assertMenuEntries, decideKey, initialIndex, isMenuRow, isNavigable, placeInfoTip, placeMenu, revealScrollTop } from './menuModel';
import { tooltipAnchor, tooltipHost, useDelayedPlacement, type TooltipAnchor, type TooltipSide } from './delayedTooltip';
import FittedTooltip from './FittedTooltip';
import { useShortcutTip } from './shortcutTip';
import type { Box, MenuEntry, MenuPlacement, MenuPosition, MenuRow, Size } from './menuModel';
import './menu.css';

export type { MenuEntry, MenuItem, MenuSubmenu, MenuToggle, MenuHeading, MenuNote, MenuDivider, MenuPlacement } from './menuModel';

const InfoIcon = centralIcon(centralInfo, 12);

export interface MenuProps {
  readonly open: boolean;
  /** The element the menu opens from; it also gets focus back when the menu closes. */
  readonly anchor: HTMLElement | undefined;
  readonly entries: readonly MenuEntry[];
  /** The menu's accessible name. */
  readonly label: string;
  readonly onClose: () => void;
  readonly placement?: MenuPlacement;
  /** The narrowest the menu may be, in pixels. */
  readonly widthPxMin?: number;
  readonly className?: string;
}

export default function Menu(props: MenuProps) {
  assertMenuEntries(props.entries);
  return (
    <MenuLayer
      open={props.open}
      anchor={props.anchor}
      entries={props.entries}
      label={props.label}
      placement={props.placement ?? 'below-start'}
      widthPxMin={props.widthPxMin ?? MENU_WIDTH_PX_MIN}
      className={props.className ?? ''}
      autoFocus
      onDismiss={props.onClose}
      closeAll={undefined}
      onCloseSelf={undefined}
      onPointerInside={undefined}
    />
  );
}

/** The open state and the anchor a button needs to drive a Menu. */
export function useMenuTrigger() {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLElement | undefined>(undefined);
  const toggle = useCallback(() => setOpen((current) => !current), []);
  const close = useCallback(() => setOpen(false), []);
  const ref = useCallback<RefCallback<HTMLElement>>((element) => setAnchor(element ?? undefined), []);
  return { open, anchor, ref, toggle, close };
}

const MENU_WIDTH_PX_MIN = 220;
const SUBMENU_WIDTH_PX_MIN = 240;
// How long the pointer must rest on a submenu row before it opens, and how long it may sit on
// another row before the open one closes; long enough to cross a corner, short enough to feel direct.
const SUBMENU_OPEN_DELAY_MS = 120;
const SUBMENU_CLOSE_DELAY_MS = 160;

interface LayerProps {
  readonly open: boolean;
  readonly anchor: HTMLElement | undefined;
  readonly entries: readonly MenuEntry[];
  readonly label: string;
  readonly placement: MenuPlacement;
  readonly widthPxMin: number;
  readonly className: string;
  readonly autoFocus: boolean;
  /** Called after the popup has finished closing itself (an outside press, Escape). */
  readonly onDismiss: () => void;
  /** Closes the whole tree; absent on the root, which closes itself. */
  readonly closeAll: (() => void) | undefined;
  /** Present on a submenu: closes just this layer and returns focus to its row. */
  readonly onCloseSelf: (() => void) | undefined;
  /** The pointer is inside this layer (a submenu cancels its parent's pending close). */
  readonly onPointerInside: (() => void) | undefined;
}

function MenuLayer(props: LayerProps) {
  const [surface, setSurface] = useState<HTMLDivElement | undefined>(undefined);
  const [position, setPosition] = useState<MenuPosition | undefined>(undefined);
  const estimate = useRef<MenuPosition | undefined>(undefined);
  // Stable, so the ref is not detached and re-attached (and the state set twice) on every render.
  const attachSurface = useCallback<RefCallback<HTMLDivElement>>((element) => setSurface(element ?? undefined), []);
  useMenuPlacement({ surface, anchor: props.anchor, placement: props.placement, open: props.open, setPosition });
  const widthPx = Math.max(props.widthPxMin, 0);
  if (estimate.current === undefined && props.anchor) {
    estimate.current = placeMenuInReadingDirection(
      boxOf(props.anchor),
      { width: widthPx, height: estimateHeightPx(props.entries) },
      windowSize(),
      props.placement,
    );
  }
  const shown = position ?? estimate.current;
  const style: CSSProperties = {
    position: 'fixed',
    left: shown?.left ?? 0,
    top: shown?.top ?? 0,
    minWidth: widthPx,
    ...(shown?.heightMax === undefined ? {} : { maxHeight: shown.heightMax, overflowY: 'auto', scrollbarGutter: 'stable' }),
  };
  return (
    <Popup
      mode="popover"
      open={props.open}
      anchor={props.anchor}
      onClose={props.onDismiss}
      ref={attachSurface}
      className={`menu-surface ${props.className}`}
      role="menu"
      label={props.label}
      style={style}
      onMouseDown={(event) => event.stopPropagation()}
      onMouseEnter={props.onPointerInside}
    >
      {(actions) => (
        <MenuRows
          entries={props.entries}
          autoFocus={props.autoFocus}
          closeAll={props.closeAll ?? (() => actions.finish(props.onDismiss))}
          onCloseSelf={props.onCloseSelf}
        />
      )}
    </Popup>
  );
}

interface SubmenuPanelProps {
  readonly anchor: HTMLElement | undefined;
  /** Whether focus moves into the panel (opened by key or click) or stays on its row (opened by hover). */
  readonly focusInto: boolean;
  readonly label: string;
  readonly className: string;
  readonly onDismiss: () => void;
  readonly onPointerInside: () => void;
  readonly children: ReactNode;
}

// A submenu row's own panel (menuModel's `panel`): drawn like a submenu layer beside its row, with the same
// placement and dismissal, but the caller's surface inside. Opening by hover leaves focus on the row, exactly
// as a submenu does; opening by key or click puts it on the panel's first field, else its first button.
function SubmenuPanel(props: SubmenuPanelProps) {
  const [surface, setSurface] = useState<HTMLDivElement | undefined>(undefined);
  const [position, setPosition] = useState<MenuPosition | undefined>(undefined);
  const attachSurface = useCallback<RefCallback<HTMLDivElement>>((element) => {
    setSurface(element ?? undefined);
  }, []);
  useMenuPlacement({ surface, anchor: props.anchor, placement: 'right-start', open: true, setPosition });
  useLayoutEffect(() => {
    if (props.focusInto && surface !== undefined) {
      (surface.querySelector('input') ?? surface.querySelector('button'))?.focus({ preventScroll: true });
    }
  }, [props.focusInto, surface]);
  const estimate =
    position ??
    (props.anchor === undefined
      ? undefined
      : placeMenuInReadingDirection(
          boxOf(props.anchor),
          { width: SUBMENU_PANEL_ESTIMATE_WIDTH_PX, height: SUBMENU_PANEL_ESTIMATE_HEIGHT_PX },
          windowSize(),
          'right-start',
        ));
  const style: CSSProperties = {
    position: 'fixed',
    left: estimate?.left ?? 0,
    top: estimate?.top ?? 0,
    ...(estimate?.heightMax === undefined ? {} : { maxHeight: estimate.heightMax }),
  };
  return (
    <Popup
      mode="popover"
      open
      anchor={props.anchor}
      onClose={props.onDismiss}
      ref={attachSurface}
      className={`menu-surface ${props.className}`}
      role="dialog"
      label={props.label}
      style={style}
      onMouseDown={(event) => event.stopPropagation()}
      onMouseEnter={props.onPointerInside}
    >
      {props.children}
    </Popup>
  );
}

// Before the panel is measured, placeMenu needs some size: a wide panel's height is its own max-height's job,
// and the measure corrects the rest before anything paints.
const SUBMENU_PANEL_ESTIMATE_WIDTH_PX = 300;
const SUBMENU_PANEL_ESTIMATE_HEIGHT_PX = 560;

interface PlacementInput {
  readonly surface: HTMLDivElement | undefined;
  readonly anchor: HTMLElement | undefined;
  readonly placement: MenuPlacement;
  readonly open: boolean;
  readonly setPosition: (position: MenuPosition) => void;
}

// The menu's real size is only known once it is drawn; measuring in a layout effect
// corrects the estimate before the browser paints, so nothing visibly jumps.
function useMenuPlacement({ surface, anchor, placement, open, setPosition }: PlacementInput): void {
  useLayoutEffect(() => {
    if (!open || surface === undefined || anchor === undefined) {
      return;
    }
    const rectangle = surface.getBoundingClientRect();
    if (rectangle.width > 0 && rectangle.height > 0) {
      // A menu that scrolls was capped to the window: its natural height is its content's.
      const height = Math.max(rectangle.height, surface.scrollHeight);
      // The surface scales in as it opens (popup.css), so its box is a little narrower than the menu will be.
      const width = Math.max(rectangle.width, surface.offsetWidth);
      setPosition(placeMenuInReadingDirection(boxOf(anchor), { width, height }, windowSize(), placement));
    }
  }, [surface, anchor, placement, open, setPosition]);
}

// A placement names reading-order sides: `below-start` lines the menu up with where its trigger's text starts, and a
// submenu opens on the side reading continues to. In a right-to-left interface that is the right edge and the left
// side, so the window is mirrored, the menu placed in the mirror, and the result mirrored back. Left to right is unchanged.
function placeMenuInReadingDirection(anchor: Box, size: Size, viewport: Size, placement: MenuPlacement): MenuPosition {
  if (document.documentElement.dir !== 'rtl') {
    return placeMenu(anchor, size, viewport, placement);
  }
  const mirrored = placeMenu({ ...anchor, left: viewport.width - anchor.left - anchor.width }, size, viewport, placement);
  const left = viewport.width - mirrored.left - size.width;
  assert(Number.isFinite(left), 'placeMenuInReadingDirection: a mirrored menu has a finite left edge');
  return { ...mirrored, left };
}

function boxOf(element: HTMLElement) {
  const rectangle = element.getBoundingClientRect();
  return { left: rectangle.left, top: rectangle.top, width: rectangle.width, height: rectangle.height };
}

function windowSize() {
  return { width: window.innerWidth, height: window.innerHeight };
}

const ROW_PX = 34;
const ROW_DESCRIPTION_PX = 17;
function estimateHeightPx(entries: readonly MenuEntry[]): number {
  let total = 12;
  for (const entry of entries) {
    switch (entry.kind) {
      case 'heading':
        total += 26;
        break;
      case 'note':
        total += 54;
        break;
      case 'divider':
        total += 9;
        break;
      case 'item':
      case 'submenu':
      case 'toggle':
        total += ROW_PX + (entry.description === undefined ? 0 : ROW_DESCRIPTION_PX);
        break;
      default: {
        const exhaustive: never = entry;
        return exhaustive;
      }
    }
  }
  return total;
}

interface OpenSubmenu {
  readonly index: number;
  /** Whether focus moves into the submenu (opened by key or click) or stays on its row (opened by hover). */
  readonly focusInto: boolean;
}
interface RowsProps {
  readonly entries: readonly MenuEntry[];
  readonly autoFocus: boolean;
  readonly closeAll: () => void;
  readonly onCloseSelf: (() => void) | undefined;
}

function MenuRows({ entries, autoFocus, closeAll, onCloseSelf }: RowsProps) {
  const rowRefs = useRef<(HTMLButtonElement | undefined)[]>([]);
  const [submenu, setSubmenu] = useState<OpenSubmenu | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hasIcons = entries.some((entry) => isMenuRow(entry) && entry.icon !== undefined);
  // Focus never lets the browser scroll (it would scroll the page behind a fixed menu too); the menu's own box is
  // scrolled instead, just far enough to show the row, so a long menu follows the keyboard and hover never jumps it.
  const focusRow = useCallback((index: number | undefined) => {
    if (index !== undefined) {
      const row = rowRefs.current[index];
      row?.focus({ preventScroll: true });
      if (row !== undefined) {
        revealRow(row, 'nearest');
      }
    }
  }, []);
  const clearTimer = useCallback(() => {
    if (timer.current !== undefined) {
      clearTimeout(timer.current);
      timer.current = undefined;
    }
  }, []);
  useLayoutEffect(() => {
    const initial = initialIndex(entries);
    // A long menu (a catalog of models) opens on its checked row, in the middle of the box so its neighbours show,
    // whether it took focus or was opened by hover.
    const row = initial === undefined ? undefined : rowRefs.current[initial];
    if (row !== undefined) {
      revealRow(row, 'center');
    }
    if (autoFocus) {
      focusRow(initial);
    }
    return clearTimer;
    // Focus is taken once, when the layer opens; later entry changes must not steal it back.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- focus is taken once, on open, by design
  }, []);
  const closeSubmenu = useCallback(
    (restoreFocusTo: number | undefined) => {
      clearTimer();
      setSubmenu(undefined);
      focusRow(restoreFocusTo);
    },
    [clearTimer, focusRow],
  );
  const choose = (entry: MenuRow, index: number): void => {
    if (entry.kind === 'submenu') {
      clearTimer();
      setSubmenu({ index, focusInto: true });
    } else if (entry.kind === 'toggle') {
      entry.onChange(!entry.on);
    } else {
      entry.onSelect();
      if (entry.keepOpen !== true) {
        closeAll();
      }
    }
  };
  const hover = (entry: MenuRow, index: number): void => {
    clearTimer();
    if (isNavigable(entry)) {
      focusRow(index);
    }
    if (entry.kind === 'submenu' && entry.disabled !== true) {
      if (submenu?.index !== index) {
        timer.current = setTimeout(() => setSubmenu({ index, focusInto: false }), SUBMENU_OPEN_DELAY_MS);
      }
    } else if (submenu !== undefined) {
      timer.current = setTimeout(() => setSubmenu(undefined), SUBMENU_CLOSE_DELAY_MS);
    }
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    // A submenu is drawn in its own portal but belongs to this tree, so its keys bubble here.
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) {
      return;
    }
    const focusedIndex = rowRefs.current.findIndex((row) => row !== undefined && row === document.activeElement);
    const decision = decideKey(entries, focusedIndex < 0 ? undefined : focusedIndex, event.key, event);
    if (decision.kind === 'ignore') {
      return;
    }
    if (decision.kind === 'close-submenu' && onCloseSelf === undefined) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    switch (decision.kind) {
      case 'focus':
        focusRow(decision.index);
        return;
      case 'choose': {
        const entry = entries[decision.index];
        if (entry !== undefined && isMenuRow(entry)) {
          choose(entry, decision.index);
        }
        return;
      }
      case 'open-submenu':
        clearTimer();
        setSubmenu({ index: decision.index, focusInto: true });
        return;
      case 'close-submenu':
        onCloseSelf?.();
        return;
      case 'close':
        closeAll();
        return;
      default: {
        const exhaustive: never = decision;
        return exhaustive;
      }
    }
  };
  const open = submenu === undefined ? undefined : entries[submenu.index];
  return (
    <div
      className="menu-rows"
      role="presentation"
      onKeyDown={onKeyDown}
      // Space activates a button on key release; the keydown already chose, so the release must not choose again.
      // A submenu's panel is not this layer's: Space on a button there is what presses it.
      onKeyUp={(event) => {
        if (event.key === ' ' && event.target instanceof Node && event.currentTarget.contains(event.target)) {
          event.preventDefault();
        }
      }}
    >
      {entries.map((entry, index) => {
        if (!isMenuRow(entry)) {
          return <StaticEntry key={entry.id} entry={entry} />;
        }
        return (
          <RowButton
            key={entry.id}
            entry={entry}
            hasIcons={hasIcons}
            expanded={submenu?.index === index}
            buttonRef={(element) => {
              rowRefs.current[index] = element ?? undefined;
            }}
            onChoose={() => choose(entry, index)}
            onHover={() => hover(entry, index)}
          />
        );
      })}
      {submenu !== undefined &&
        open?.kind === 'submenu' &&
        (open.panel !== undefined ? (
          <SubmenuPanel
            anchor={rowRefs.current[submenu.index]}
            focusInto={submenu.focusInto}
            label={open.label}
            className={open.panelClassName ?? ''}
            onDismiss={() => closeSubmenu(submenu.index)}
            onPointerInside={clearTimer}
          >
            {open.panel}
          </SubmenuPanel>
        ) : (
          <MenuLayer
            open
            anchor={rowRefs.current[submenu.index]}
            entries={open.entries}
            label={open.label}
            placement="right-start"
            widthPxMin={SUBMENU_WIDTH_PX_MIN}
            className=""
            autoFocus={submenu.focusInto}
            onDismiss={() => closeSubmenu(submenu.index)}
            closeAll={closeAll}
            onCloseSelf={() => closeSubmenu(submenu.index)}
            onPointerInside={clearTimer}
          />
        ))}
    </div>
  );
}

// Scrolls the menu box that holds `row` so the row shows. A box that does not scroll is left alone.
function revealRow(row: HTMLElement, align: 'nearest' | 'center'): void {
  const box = row.closest<HTMLElement>('.menu-surface');
  if (box === null) {
    return;
  }
  if (box.scrollHeight > box.clientHeight) {
    box.scrollTop = revealScrollTop(
      { scrollTop: box.scrollTop, height: box.clientHeight, contentHeight: box.scrollHeight },
      { top: offsetWithin(row, box), height: row.offsetHeight },
      align,
    );
  }
}

// The row's top in the box's content, from layout offsets: a menu scales in as it opens (popup.css), so a box read
// through getBoundingClientRect then is a few percent short, and deep in a long list that is hundreds of pixels.
function offsetWithin(row: HTMLElement, box: HTMLElement): number {
  let top = 0;
  let element: Element | undefined = row;
  // Bounded by the row's ancestors: each step moves to an element strictly above the last.
  while (element instanceof HTMLElement && element !== box) {
    top += element.offsetTop;
    element = element.offsetParent ?? undefined;
  }
  if (element === box) {
    return top;
  }
  // The box is not on the row's offset chain (it is not positioned): measure, unscaled by the opening motion.
  return row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
}

function StaticEntry({ entry }: { readonly entry: Exclude<MenuEntry, MenuRow> }): ReactNode {
  switch (entry.kind) {
    case 'heading':
      return (
        <div role="presentation" className="menu-heading">
          {entry.label}
        </div>
      );
    case 'note':
      return (
        <div role="presentation" className="menu-note">
          {entry.text}
        </div>
      );
    case 'divider':
      return <div role="separator" className="menu-divider" />;
    default: {
      const exhaustive: never = entry;
      return exhaustive;
    }
  }
}

interface RowButtonProps {
  readonly entry: MenuRow;
  readonly hasIcons: boolean;
  readonly expanded: boolean;
  readonly buttonRef: RefCallback<HTMLButtonElement>;
  readonly onChoose: () => void;
  readonly onHover: () => void;
}

function RowButton({ entry, hasIcons, expanded, buttonRef, onChoose, onHover }: RowButtonProps) {
  const classes = ['menu-row'];
  if (entry.kind === 'item' && entry.danger === true) {
    classes.push('is-danger');
  }
  if (expanded) {
    classes.push('is-open');
  }
  assert(entry.label.length > 0, 'Menu: every row has a label');
  const infoText = entry.kind === 'submenu' ? undefined : entry.info;
  const tip = useDelayedPlacement(placeTipFor);
  // The row's own explanation, told after a rest on the row itself (not on a mark), beside the menu like the info tip.
  const rowTipText = entry.kind === 'item' ? entry.tooltip : undefined;
  const rowTip = useDelayedPlacement(placeTipFor);
  // A row's key (its shortcut, or the digit that chooses it) is told in a tip after a rest, never printed in the row.
  const key = entry.kind === 'item' ? (entry.shortcut ?? (entry.numberKey === undefined ? undefined : String(entry.numberKey))) : undefined;
  const keyTip = useShortcutTip(entry.label, key);
  // The row's own element, to draw its info tip inside the open modal (tooltipHost).
  const rowElement = useRef<HTMLButtonElement | undefined>(undefined);
  return (
    <button
      ref={(element) => {
        rowElement.current = element ?? undefined;
        buttonRef(element);
      }}
      type="button"
      className={classes.join(' ')}
      disabled={entry.disabled === true}
      onClick={(event) => {
        event.stopPropagation();
        onChoose();
      }}
      aria-keyshortcuts={keyTip.props['aria-keyshortcuts']}
      onMouseEnter={(event) => {
        onHover();
        keyTip.props.onMouseEnter(event);
        if (rowTipText !== undefined) {
          rowTip.show(event.currentTarget);
        }
      }}
      onFocus={(event) => {
        keyTip.props.onFocus(event);
        if (rowTipText !== undefined) {
          rowTip.show(event.currentTarget);
        }
        // Keyboard focus explains the row at once; a pointer's hover-focus waits for the mark (below).
        if (infoText !== undefined && isKeyboardFocus(event.currentTarget)) {
          const mark = event.currentTarget.querySelector<HTMLElement>('.menu-info');
          if (mark !== null) {
            tip.showNow(mark);
          }
        }
      }}
      onBlur={() => {
        tip.hide();
        rowTip.hide();
        keyTip.props.onBlur();
      }}
      onMouseLeave={() => {
        tip.hide();
        rowTip.hide();
        keyTip.props.onMouseLeave();
      }}
      {...rowSemantics(entry, { expanded })}
    >
      {hasIcons && <span className="menu-icon">{entry.icon}</span>}
      <span className="menu-text">
        <span className="menu-title">
          <span className="menu-label">{entry.label}</span>
          {entry.kind === 'item' && entry.pill !== undefined && <span className="menu-pill">{entry.pill}</span>}
        </span>
        {entry.description !== undefined && <span className="menu-description">{entry.description}</span>}
      </span>
      <RowEnd entry={entry} onMarkEnter={infoText === undefined ? undefined : tip.show} onMarkLeave={tip.hide} />
      {infoText !== undefined && tip.value !== undefined && createPortal(<InfoTip text={infoText} target={tip.value} />, tooltipHost(rowElement.current))}
      {rowTipText !== undefined &&
        rowTip.value !== undefined &&
        createPortal(<InfoTip text={rowTipText} target={rowTip.value} />, tooltipHost(rowElement.current))}
      {keyTip.tip}
    </button>
  );
}

// Why not the native `title`: the operating system draws it, late, in its own place, and not at all over
// some popups. The tip is the app's own, drawn on the body so the menu's scroll and clip never cut it.
// The tip is anchored to the menu's edge, level with the mark, so it sits beside the menu and never over a row. The side
// (`placeInfoTip`) is only the one tried first: FittedTooltip flips it, and shifts it up or down, to stay inside the window.
interface InfoTipTarget {
  readonly side: TooltipSide;
  readonly anchor: TooltipAnchor;
}

function placeTipFor(mark: HTMLElement): InfoTipTarget {
  const menu = (mark.closest('.menu-surface') ?? mark).getBoundingClientRect();
  const box = mark.getBoundingClientRect();
  const { side } = placeInfoTip(menu, box, window.innerWidth);
  return { side, anchor: tooltipAnchor({ left: side === 'right' ? menu.right : menu.left, width: 0, top: box.top, bottom: box.bottom }) };
}

function isKeyboardFocus(element: HTMLElement): boolean {
  try {
    return element.matches(':focus-visible');
  } catch {
    return false;
  }
}

function InfoTip({ text, target }: { readonly text: string; readonly target: InfoTipTarget }) {
  return (
    <FittedTooltip className="menu-info-tip" role="tooltip" anchor={target.anchor} preferred={target.side}>
      {text}
    </FittedTooltip>
  );
}

function rowSemantics(entry: MenuRow, options: { readonly expanded: boolean }) {
  switch (entry.kind) {
    case 'item':
      if (entry.checked === undefined) {
        return { role: 'menuitem' as const };
      }
      return entry.checkRole === 'checkbox'
        ? { role: 'menuitemcheckbox' as const, 'aria-checked': entry.checked }
        : { role: 'menuitemradio' as const, 'aria-checked': entry.checked };
    case 'toggle':
      return { role: 'menuitemcheckbox' as const, 'aria-checked': entry.on };
    case 'submenu':
      return { role: 'menuitem' as const, 'aria-haspopup': 'menu' as const, 'aria-expanded': options.expanded };
    default: {
      const exhaustive: never = entry;
      return exhaustive;
    }
  }
}

function RowEnd({
  entry,
  onMarkEnter,
  onMarkLeave,
}: {
  readonly entry: MenuRow;
  readonly onMarkEnter: ((mark: HTMLElement) => void) | undefined;
  readonly onMarkLeave: () => void;
}) {
  switch (entry.kind) {
    case 'item': {
      return (
        <span className="menu-end">
          <InfoMark text={entry.info} onEnter={onMarkEnter} onLeave={onMarkLeave} />
          {entry.checked === true && (
            <span className="menu-check">
              <CheckIcon size={14} />
            </span>
          )}
        </span>
      );
    }
    case 'toggle':
      return (
        <span className="menu-end">
          <InfoMark text={entry.info} onEnter={onMarkEnter} onLeave={onMarkLeave} />
          <span className="menu-switch" data-on={entry.on} aria-hidden="true">
            <span className="menu-switch-thumb" />
          </span>
        </span>
      );
    case 'submenu':
      return (
        <span className="menu-end">
          {entry.value !== undefined && <span className="menu-value">{entry.value}</span>}
          <ChevronRightIcon size={12} />
        </span>
      );
    default: {
      const exhaustive: never = entry;
      return exhaustive;
    }
  }
}

function InfoMark({
  text,
  onEnter,
  onLeave,
}: {
  readonly text: string | undefined;
  readonly onEnter: ((mark: HTMLElement) => void) | undefined;
  readonly onLeave: () => void;
}) {
  if (text === undefined) {
    return undefined;
  }
  return (
    <span className="menu-info" onMouseEnter={(event) => onEnter?.(event.currentTarget)} onMouseLeave={onLeave}>
      <InfoIcon />
      <span className="menu-visually-hidden">{text}</span>
    </span>
  );
}

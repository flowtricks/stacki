// Extracted without behavioral changes from Stacki PreviewPane.tsx.
import { assert } from '../../../shared/core/assert';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePointerDrag } from '../../ui/usePointerDrag';
import { activeDeviceFor, deviceForShortcut, deviceWidth, type PreviewDevice } from './breakpointDevices';
import type { ResolvedBreakpoint } from '../../../shared/properties/projectBreakpoints';
import { readCanvasHeight, storeCanvasHeight } from './canvasHeightPreference';
import {
  FILL_UNBOUNDED,
  fluidFrameStyle,
  fluidFrameWidthPx,
  frameRoomHeightPx,
  PREVIEW_HEIGHT_LIMITS,
  PREVIEW_WIDTH_LIMITS,
  previewViewport,
  type FillBounds,
} from './previewViewport';
import { panelDragPhase, setPanelDragPhase, subscribePanelDragPhase, usePanelDragPhase, type PanelDragPhase } from '../../ui/panelDragPhase';
/** A width asked of the canvas from outside it (the style panel picking a media
 *  query). `serial` counts the asks, so the same width asked again still applies. */
export type CanvasWidthRequest = { readonly widthPx: number; readonly serial: number };

/** The canvas pane's size, as measured. */
export interface PaneSize {
  readonly width: number;
  readonly height: number;
}

/** How long after a pick the pane may still move without ending it: the pick's own layout (the style panel moving to
 *  Base, a toolbar that changes) settles inside it. */
export const DESKTOP_PICK_SETTLE_MS = 400;

/** The most a held pick's pane may differ, in pixels either way, and still be the same pane: rounding and a
 *  scrollbar's jitter, not a resize. Measured from the size held, so many small steps add up. */
export const DESKTOP_PICK_JITTER_PX = 4;

/** Whether the pane is no longer the size a pick was held at. Nothing held, or a pane not measured, has not moved. */
export function paneResized(held: PaneSize | undefined, pane: PaneSize): boolean {
  if (held === undefined || pane.width === 0) {
    return false;
  }
  if (Math.abs(pane.width - held.width) > DESKTOP_PICK_JITTER_PX) {
    return true;
  }
  return Math.abs(pane.height - held.height) > DESKTOP_PICK_JITTER_PX;
}

/**
 * What an explicit pick of Desktop has left to do. `none` is the ordinary editing canvas: the pane's own width at
 * 100%, reflowing as the window and panels move. `asked` is a pick the canvas has not measured yet. A pick made
 * where filling would not show the desktop layout holds the canvas until the pane can: `narrow` draws the Desktop
 * width, framed and scaled to fit, as typing it would; `wide` (the pane reaches an `up` breakpoint) stops short of it.
 * Either is one look: the next resize of the pane ends it (paneResized).
 */
export type DesktopPick = 'none' | 'asked' | 'narrow' | 'wide';

/** A height dragged on the canvas: undefined for one dragged out to the pane's end, which fills it. */
interface DraggedHeight {
  readonly projectKey: string | undefined;
  readonly heightPx: number | undefined;
}

export function usePreviewDimensions(projectKey?: string) {
  const [customWidth, setCustomWidth] = useState<number | undefined>(undefined);
  // A typed height is the person's own (canvasHeightPreference.ts): it holds on every device, in every project and across
  // restarts, until it is cleared or the canvas is reset with Fit. A dragged one is a look at this page: it covers the
  // typed one in this project until the window closes and is never stored, so a stray drag cannot change every project.
  const [typedHeight, setTypedHeight] = useState<number | undefined>(readCanvasHeight);
  const [dragged, setDragged] = useState<DraggedHeight | undefined>(undefined);
  const looking = dragged !== undefined && dragged.projectKey === projectKey ? dragged : undefined;
  const customHeight = looking === undefined ? typedHeight : looking.heightPx;
  const setCustomHeight = useCallback((heightPx: number | undefined): void => {
    storeCanvasHeight(heightPx);
    setTypedHeight(heightPx);
    setDragged(undefined);
  }, []);
  const dragHeight = useCallback((heightPx: number | undefined): void => setDragged({ projectKey, heightPx }), [projectKey]);
  const [desktopPick, setDesktopPick] = useState<DesktopPick>('none');
  // The pane a held pick is being looked at in, once the pick has settled; absent while it settles.
  const [pickPane, setPickPane] = useState<PaneSize | undefined>(undefined);
  // The page and rendering the pick was made on: another one opens on the ordinary canvas.
  const pickViewRef = useRef<string | undefined>(undefined);
  return { customWidth, setCustomWidth, customHeight, setCustomHeight, dragHeight, desktopPick, setDesktopPick, pickPane, setPickPane, pickViewRef };
}
export type PreviewDimensions = ReturnType<typeof usePreviewDimensions>;
export type PreviewSizing = ReturnType<typeof usePreviewSizing>;

/** How a sized frame takes part in the window. `deviceShortcuts` listens for the device
 *  keys (1 to 5): only one frame per window does, so a second frame over the canvas (the
 *  preview mode) does not set the same device twice for one key. */
export interface PreviewSizingOptions {
  readonly deviceShortcuts: boolean;
  /** The project's Desktop width in pixels (Settings, `useProjectBreakpoints`). */
  readonly desktopFramePx: number;
  /** What the canvas shows (project, page, reload count): a change drops a held Desktop pick. Only the frame that
   *  listens for the device keys owns the pick; a second frame (the preview mode) leaves this out and only reads it. */
  readonly viewKey?: string;
  /** `pane` ignores the chosen height and offers none: the component canvas is a board to pan and zoom, not a page with a
   *  viewport, so a shorter one only takes room from it. `chosen`, the default, is every page. */
  readonly pageHeight?: 'chosen' | 'pane';
}

/**
 * The scale a drag of the bottom handle left a frame at. The drag holds the frame's scale, so the handle stays under the
 * pointer; fitting the shorter page to the pane at release would throw the frame out from under it. It lasts while the
 * pane and the size do, and any size or device chosen after it fits the frame again.
 */
interface HeldScale {
  readonly scale: number;
  readonly pane: PaneSize;
  readonly width: number | undefined;
  readonly heightPx: number;
}

function heldScaleNow(held: HeldScale | undefined, pane: PaneSize, width: number | undefined, heightPx: number | undefined): number | undefined {
  if (held === undefined || held.heightPx !== heightPx || held.width !== width) {
    return undefined;
  }
  return held.pane.width === pane.width && held.pane.height === pane.height ? held.scale : undefined;
}

export function usePreviewSizing(
  device: PreviewDevice,
  dimensions: PreviewDimensions,
  breakpoints: readonly ResolvedBreakpoint[],
  options: PreviewSizingOptions,
  onDevice: (device: PreviewDevice) => void,
) {
  const startDrag = usePointerDrag();
  const wrapRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState({ width: 0, height: 0 });
  const { customWidth, setCustomWidth, setCustomHeight, dragHeight } = dimensions;
  const heightOffered = options.pageHeight !== 'pane';
  const customHeight = heightOffered ? dimensions.customHeight : undefined;
  const [held, setHeld] = useState<HeldScale | undefined>(undefined);
  const [resizing, setResizing] = useState(false);
  // The frame that owns the pick reads a resized pane as the pick's end in the same render, so no frame is drawn
  // rescaled in between. A second frame has a pane of its own and only reads what the owner decided.
  const resized = options.deviceShortcuts && paneResized(dimensions.pickPane, available);
  const pick: DesktopPick = resized ? 'none' : dimensions.desktopPick;
  const room = { desktopFramePx: options.desktopFramePx, paneWidthPx: available.width, pick };
  const width = previewFrameWidth(device, customWidth, breakpoints, room);
  // A fluid frame fills the canvas by CSS, so it follows a side-panel drag without React.
  useMeasuredSize(wrapRef, { fluid: width === undefined }, setAvailable);
  // Every explicit choice of a device goes through here: the buttons, their keys and Fit.
  const pickDevice = (next: PreviewDevice): void => {
    setHeld(undefined);
    if (next === 'desktop') {
      dimensions.setPickPane(undefined);
      dimensions.setDesktopPick('asked');
    }
    onDevice(next);
  };
  useDeviceShortcuts(breakpoints, options, pickDevice);
  useDesktopPickOwner(device, dimensions, breakpoints, available, options);
  useEffect(() => {
    if (device !== 'custom') {
      setCustomWidth(undefined);
    }
  }, [device, setCustomWidth]);
  const panelSettling = usePanelSettling(usePanelDragPhase());
  const fill = previewFillBounds(device, breakpoints, room);
  const fitted = previewViewport(width, available, customHeight, fill);
  const heldScale = heldScaleNow(held, available, width, customHeight);
  const viewport = heldScale === undefined ? fitted : { ...fitted, scale: Math.min(fitted.scale, heldScale) };
  // A filling Desktop frame has no width of its own: the pane's less its gutters (0 before the first measure, which keeps Desktop pressed) is the one it draws at.
  const activeDevice = activeDeviceFor(device, width ?? fluidFrameWidthPx(available.width, fill), breakpoints);
  const setWidth = (next: number): void => {
    setHeld(undefined);
    setCustomWidth(next);
    onDevice('custom');
  };
  const setHeight = (next: number | undefined): void => {
    setHeld(undefined);
    setCustomHeight(next);
  };
  // Fit undoes every size the person chose, the height included where one is on show.
  const fit = (): void => {
    if (heightOffered) {
      setCustomHeight(undefined);
    }
    pickDevice('desktop');
  };
  const startResize = useResizeHandler({
    wrapRef,
    frameRef,
    startDrag,
    onDevice,
    setCustomWidth,
    dragHeight,
    setHeld,
    setResizing,
    scale: viewport.scale,
    heldScale,
    available,
    width,
    fill,
    customHeight,
    device,
  });
  // A filling frame's CSS, and its overlay layer's, which is drawn in screen pixels over the scaled frame.
  const fillStyle = { ...fluidFrameStyle(fill), height: customHeight === undefined ? '100%' : `${customHeight}px` };
  const fillOverlayStyle = {
    ...fluidFrameStyle(fill, viewport.scale),
    height: customHeight === undefined ? '100%' : `${customHeight * viewport.scale}px`,
  };
  return {
    wrapRef,
    frameRef,
    wrapWidth: available.width,
    viewport,
    fillStyle,
    fillOverlayStyle,
    // What the preview bar's size controls show and change (PreviewSizeControls.tsx), the same for every host.
    controls: {
      width: viewport.width,
      height: viewport.height,
      chosenHeight: customHeight,
      scale: viewport.scale,
      onWidth: setWidth,
      onHeight: heightOffered ? setHeight : undefined,
      onFit: fit,
    },
    heightOffered,
    pickDevice,
    resizing,
    // True from a side-panel drag's start until the frame after release: the frame skips its size transition.
    panelSettling,
    width,
    activeDevice,
    startResize,
  };
}

/** What decides how the Desktop device is drawn: the project's Desktop width, the canvas pane's (0 before it is
 *  measured) and what an explicit pick of Desktop has left to do. */
export interface DesktopRoom {
  readonly desktopFramePx: number;
  readonly paneWidthPx: number;
  readonly pick: DesktopPick;
}

/**
 * The width the frame draws the page at, or undefined to fill the canvas by CSS. A custom
 * width belongs to the custom device: read on any other, it drew one frame at the old custom
 * width after a device button was pressed, until the effect in usePreviewSizing cleared it.
 * Desktop fills the pane, at 100% and with no frame, unless a pick of it is held in a pane too narrow for the desktop
 * layout. Resizing never scales the page: it ends a pick, and the page reflows, as in a browser window that size.
 */
export function previewFrameWidth(
  device: PreviewDevice,
  customWidth: number | undefined,
  breakpoints: readonly ResolvedBreakpoint[],
  room: DesktopRoom,
): number | undefined {
  if (device === 'custom') {
    return customWidth ?? deviceWidth(device, breakpoints);
  }
  if (device === 'desktop') {
    assert(Number.isSafeInteger(room.desktopFramePx), 'The Desktop width is whole pixels');
    assert(room.desktopFramePx > 0, 'The Desktop width is positive');
    return resolveDesktopPick(room.pick, room.paneWidthPx, desktopRange(breakpoints)) === 'narrow' ? room.desktopFramePx : undefined;
  }
  return deviceWidth(device, breakpoints);
}

/**
 * "Desktop" as a range of widths: from one pixel past the widest `down` canvas (a `width < X` canvas is the last whole
 * pixel inside it) to one pixel short of the narrowest `up` one.
 */
export function desktopRange(breakpoints: readonly ResolvedBreakpoint[]): FillBounds {
  const downs = breakpoints.filter((breakpoint) => breakpoint.direction === 'down').map((breakpoint) => breakpoint.widthPx);
  const ups = breakpoints.filter((breakpoint) => breakpoint.direction === 'up').map((breakpoint) => breakpoint.widthPx);
  return {
    widthPxMin: downs.length === 0 ? 0 : Math.max(...downs) + 1,
    widthPxMax: ups.length === 0 ? undefined : Math.min(...ups) - 1,
  };
}

/**
 * Where a pick stands in a pane this wide. A pane in the range needs no help, so the pick is over, and it does not
 * come back when the pane changes again. The pane is judged by its own width, before any gutter; a wider breakpoint by
 * the width the page would be filled at. An unmeasured pane leaves the pick as it is.
 */
export function resolveDesktopPick(pick: DesktopPick, paneWidthPx: number, range: FillBounds): DesktopPick {
  if (paneWidthPx === 0) {
    return pick;
  }
  const narrow = paneWidthPx < range.widthPxMin;
  const wide = range.widthPxMax !== undefined && fluidFrameWidthPx(paneWidthPx, FILL_UNBOUNDED) > range.widthPxMax;
  switch (pick) {
    case 'none':
      return 'none';
    case 'asked':
      return narrow ? 'narrow' : wide ? 'wide' : 'none';
    case 'narrow':
      return narrow ? 'narrow' : 'none';
    case 'wide':
      return wide ? 'wide' : 'none';
    default: {
      const exhaustive: never = pick;
      return exhaustive;
    }
  }
}

/**
 * The widths a filling frame may draw at. A Desktop frame in a pane that has the desktop range keeps the page in it
 * (the scrollbar's gutters give way first), and one holding a `wide` pick stops short of the wider breakpoint.
 * Everything else takes the pane as it is, at any width.
 */
export function previewFillBounds(device: PreviewDevice, breakpoints: readonly ResolvedBreakpoint[], room: DesktopRoom): FillBounds {
  if (device !== 'desktop') {
    return FILL_UNBOUNDED;
  }
  const range = desktopRange(breakpoints);
  return {
    widthPxMin: room.paneWidthPx >= range.widthPxMin ? range.widthPxMin : 0,
    widthPxMax: resolveDesktopPick(room.pick, room.paneWidthPx, range) === 'wide' ? range.widthPxMax : undefined,
  };
}

// The frame that listens for the device keys keeps the pick: it stores where it stands in its own pane, drops it for
// another device, a resize of that pane, or a change of what the canvas shows. Opening a page is not choosing Desktop.
function useDesktopPickOwner(
  device: PreviewDevice,
  dimensions: PreviewDimensions,
  breakpoints: readonly ResolvedBreakpoint[],
  pane: PaneSize,
  options: PreviewSizingOptions,
): void {
  const { desktopPick, setDesktopPick, pickPane, setPickPane, pickViewRef } = dimensions;
  const owns = options.deviceShortcuts;
  const viewKey = options.viewKey;
  useLayoutEffect(() => {
    if (!owns || viewKey === undefined) {
      return;
    }
    if (pickViewRef.current !== undefined && pickViewRef.current !== viewKey) {
      setDesktopPick('none');
    }
    pickViewRef.current = viewKey;
  }, [owns, viewKey, pickViewRef, setDesktopPick]);
  const stands = device === 'desktop' ? resolveDesktopPick(desktopPick, pane.width, desktopRange(breakpoints)) : 'none';
  const resolved: DesktopPick = paneResized(pickPane, pane) ? 'none' : stands;
  const held = resolved === 'narrow' || resolved === 'wide';
  useLayoutEffect(() => {
    if (!owns) {
      return;
    }
    if (resolved !== desktopPick) {
      setDesktopPick(resolved);
    }
    // A pick that is over holds no pane; `asked` has not been measured yet.
    if (!held && resolved !== 'asked' && pickPane !== undefined) {
      setPickPane(undefined);
    }
  }, [owns, resolved, held, desktopPick, setDesktopPick, pickPane, setPickPane]);
  // Once the pick's own layout has settled, the pane as it then stands is the one the pick is held in.
  const latest = useRef(pane);
  latest.current = pane;
  const settling = owns && held && pickPane === undefined;
  useEffect(() => {
    if (!settling) {
      return undefined;
    }
    const timer = setTimeout(() => setPickPane(latest.current), DESKTOP_PICK_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [settling, setPickPane]);
}

// Measures the canvas. During a side-panel drag the canvas follows the panel live, by CSS
// (the wrap is flex: 1). A fluid frame fills it by CSS too, so its measure (a render of the
// whole preview and its overlays) waits for release and runs once; a fixed-width frame keeps
// measuring each frame, at the observer's own once-per-frame pace, so its scale follows live.
function useMeasuredSize(
  ref: React.RefObject<HTMLDivElement>,
  options: { readonly fluid: boolean },
  setSize: React.Dispatch<React.SetStateAction<{ width: number; height: number }>>,
): void {
  const { fluid } = options;
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    let pending = false;
    const measure = (): void => {
      pending = false;
      const next = { width: element.clientWidth, height: element.clientHeight };
      assert(Number.isFinite(next.width), 'The canvas width is finite');
      setSize((previous) => (previous.width === next.width && previous.height === next.height ? previous : next));
    };
    const observed = (): void => {
      if (fluid && panelDragPhase() === 'dragging') {
        pending = true;
      } else {
        measure();
      }
    };
    measure();
    const observer = new ResizeObserver(observed);
    observer.observe(element);
    const stopPhase = subscribePanelDragPhase(() => {
      if (pending && panelDragPhase() === 'idle') {
        measure();
      }
    });
    return () => {
      stopPhase();
      observer.disconnect();
    };
  }, [ref, fluid, setSize]);
}

// From a side-panel drag's start until the frame after release, the frame skips its width
// transition, so it tracks the panel instead of easing behind it.
type PanelSettling = 'live' | 'dragging' | 'releasing';

function usePanelSettling(phase: PanelDragPhase): boolean {
  const [settling, setSettling] = useState<PanelSettling>('live');
  useLayoutEffect(() => {
    if (phase === 'dragging') {
      setSettling('dragging');
    } else {
      setSettling((current) => (current === 'dragging' ? 'releasing' : current));
    }
  }, [phase]);
  useEffect(() => {
    if (settling !== 'releasing') {
      return undefined;
    }
    const frame = requestAnimationFrame(() => setSettling('live'));
    return () => cancelAnimationFrame(frame);
  }, [settling]);
  return phase === 'dragging' || settling !== 'live';
}

function useDeviceShortcuts(breakpoints: readonly ResolvedBreakpoint[], options: PreviewSizingOptions, onDevice: (device: PreviewDevice) => void): void {
  const onDeviceRef = useRef(onDevice);
  onDeviceRef.current = onDevice;
  const breakpointsRef = useRef(breakpoints);
  breakpointsRef.current = breakpoints;
  const listening = options.deviceShortcuts;
  useEffect(() => {
    if (!listening) {
      return undefined;
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target ?? undefined)) {
        return;
      }
      const device = deviceForShortcut(event.key, breakpointsRef.current);
      if (device) {
        onDeviceRef.current(device);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [listening]);
}

function isTypingTarget(target: EventTarget | undefined): boolean {
  return target instanceof HTMLElement && (target.matches('input, textarea, select') || target.isContentEditable);
}

interface ResizeContext {
  readonly scale: number;
  readonly wrapRef: React.RefObject<HTMLDivElement>;
  readonly frameRef: React.RefObject<HTMLDivElement>;
  readonly startDrag: ReturnType<typeof usePointerDrag>;
  readonly onDevice: (device: PreviewDevice) => void;
  readonly setCustomWidth: React.Dispatch<React.SetStateAction<number | undefined>>;
  readonly dragHeight: (heightPx: number | undefined) => void;
  readonly setHeld: (held: HeldScale | undefined) => void;
  /** The scale an earlier height drag left the frame at, if it still holds. */
  readonly heldScale: number | undefined;
  readonly setResizing: React.Dispatch<React.SetStateAction<boolean>>;
  readonly available: PaneSize;
  /** The frame's fixed width; undefined for a filling frame. */
  readonly width: number | undefined;
  readonly fill: FillBounds;
  readonly customHeight: number | undefined;
  readonly device: PreviewDevice;
}

/** The frame's scale, for the chrome drawn inside it (handles, readout) to stay the same size on screen (styles.css). */
export const FRAME_SCALE_PROPERTY = '--frame-scale';

type ResizeEdge = 'w' | 'e' | 's';

function useResizeHandler(context: ResizeContext) {
  return useCallback(
    (edge: ResizeEdge) =>
      (event: React.PointerEvent<HTMLDivElement>): void => {
        if (event.button !== 0) {
          return;
        }
        event.preventDefault();
        const frame = context.frameRef.current;
        const wrap = context.wrapRef.current;
        if (!frame || !wrap) {
          return;
        }
        const start = {
          x: event.clientX,
          y: event.clientY,
          width: frame.offsetWidth,
          height: frame.offsetHeight,
        };
        // Pointer capture keeps the move events on the handle, not the page under the pointer, so a fast drag over the
        // canvas iframe (another process) never loses a move.
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // A synthetic or already-released pointer has nothing to capture: the window listeners still carry the drag.
        }
        const live = new LiveResize();
        context.setResizing(true);
        // The same hold a side-panel drag takes: measures that render React wait for release (panelDragPhase.ts).
        setPanelDragPhase('dragging');
        context.startDrag(event, {
          cursor: edge === 's' ? 'row-resize' : 'col-resize',
          onMove: (next) => resizeFrame(edge, start, next, wrap, context, live),
          onEnd: () => {
            commitResize(context, live);
            context.setResizing(false);
            setPanelDragPhase('idle');
          },
        });
      },
    [context],
  );
}

// What a drag has drawn so far, in the frame's own DOM. React hears of it when the drag leaves Desktop and at release: a render of the whole preview, toolbar and overlays for every pointer frame was what made a drag jitter.
class LiveResize {
  // Whether React has been told the drag left the Desktop device (once, at the first width move).
  private leftDesktopOnce = false;
  private widthNow: number | undefined = undefined;
  private heightNow: number | undefined = undefined;

  get widthPx(): number | undefined {
    return this.widthNow;
  }

  get heightPx(): number | undefined {
    return this.heightNow;
  }

  setWidth(widthPx: number): void {
    this.widthNow = widthPx;
  }

  setHeight(heightPx: number): void {
    this.heightNow = heightPx;
  }

  /** True the first time it is asked, false after: the one commit that leaves Desktop's flush look. */
  takeLeftDesktop(): boolean {
    const first = !this.leftDesktopOnce;
    this.leftDesktopOnce = true;
    return first;
  }
}

// Writes the drag's size straight to the frame, once per animation frame (usePointerDrag coalesces moves), so the iframe
// reflows to the pointer's own position with no React in between.
function drawFrame(context: ResizeContext, live: LiveResize): void {
  const frame = context.frameRef.current;
  if (!frame) {
    return;
  }
  const readout = frame.querySelector('.rz-readout');
  if (live.widthPx === undefined) {
    // A height drag: the width, and so the scale, stay the frame's own (a fluid frame keeps filling the canvas).
    assert(live.heightPx !== undefined, 'A drag with no width is a height drag');
    frame.style.height = `${live.heightPx}px`;
    if (readout) {
      readout.textContent = `${Math.round(frame.offsetWidth)} × ${Math.round(live.heightPx)}`;
    }
    return;
  }
  const fitted = previewViewport(live.widthPx, context.available, context.customHeight);
  const viewport = { ...fitted, scale: Math.min(fitted.scale, context.heldScale ?? 1) };
  frame.style.width = `${viewport.width}px`;
  frame.style.height = `${viewport.height}px`;
  frame.style.transform = `translateX(-50%) scale(${viewport.scale})`;
  frame.style.setProperty(FRAME_SCALE_PROPERTY, String(viewport.scale));
  if (readout) {
    readout.textContent = `${Math.round(viewport.width)} × ${Math.round(viewport.height)}`;
  }
}

function commitResize(context: ResizeContext, live: LiveResize): void {
  if (live.heightPx !== undefined) {
    commitHeight(context, live.heightPx);
  }
  if (live.widthPx !== undefined) {
    commitWidth(context, live.widthPx);
  }
}

function commitWidth(context: ResizeContext, widthPx: number): void {
  // A held scale holds through a width drag too, or the frame would jump as this one began.
  const { heldScale, customHeight } = context;
  const holds = heldScale !== undefined && customHeight !== undefined;
  context.setHeld(holds ? { scale: heldScale, pane: context.available, width: widthPx, heightPx: customHeight } : undefined);
  context.setCustomWidth(widthPx);
  context.onDevice('custom');
}

function commitHeight(context: ResizeContext, heightPx: number): void {
  const filling = previewViewport(context.width, context.available, undefined, context.fill);
  const reachesEnd = heightPx >= Math.floor(filling.height);
  // Dragged back out to the pane's end, at the scale a filling frame has: the frame fills again, and goes on filling when
  // the window grows. Every other height is the page's own.
  if (reachesEnd && context.scale === filling.scale) {
    const frame = context.frameRef.current;
    if (frame) {
      // React may see no change (it filled before the drag too), so the drag's own height is taken back by hand.
      frame.style.height = context.width === undefined ? '100%' : `${filling.height}px`;
    }
    context.setHeld(undefined);
    context.dragHeight(undefined);
    return;
  }
  const fitted = previewViewport(context.width, context.available, heightPx, context.fill);
  const grows = fitted.scale > context.scale;
  context.setHeld(grows ? { scale: context.scale, pane: context.available, width: context.width, heightPx } : undefined);
  context.dragHeight(heightPx);
}

function resizeFrame(
  edge: ResizeEdge,
  start: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  event: PointerEvent,
  wrap: HTMLDivElement,
  context: ResizeContext,
  live: LiveResize,
): void {
  if (edge === 's') {
    const height = Math.round(start.height + (event.clientY - start.y) / context.scale);
    // The room the frame was fitted to, in whole page pixels; a frame already that tall keeps its rounded height.
    const room = Math.max(start.height, Math.floor(frameRoomHeightPx(context.width, wrap.clientHeight) / context.scale));
    live.setHeight(clamp(height, PREVIEW_HEIGHT_LIMITS.minimum, Math.max(PREVIEW_HEIGHT_LIMITS.minimum, Math.min(room, PREVIEW_HEIGHT_LIMITS.maximum))));
    drawFrame(context, live);
    return;
  }
  const direction = edge === 'e' ? 2 : -2;
  // Leaving Desktop frames the page, and the frame's gutter shrinks a height-bound page a little: the pointer is followed
  // at the scale the drag is drawn at, not the one it began at.
  const heightScale = context.customHeight === undefined ? 1 : frameRoomHeightPx(start.width, context.available.height) / context.customHeight;
  const width = Math.round(start.width + (direction * (event.clientX - start.x)) / Math.min(context.scale, heightScale));
  live.setWidth(clamp(width, PREVIEW_WIDTH_LIMITS.minimum, PREVIEW_WIDTH_LIMITS.maximum));
  drawFrame(context, live);
  // Desktop is drawn flush and every other width framed, so leaving Desktop is the one change React must draw mid-drag. Every
  // other pixel stays in the frame; the toolbar, the style panel's followed query and the overlays catch up at release.
  if (context.device === 'desktop' && live.takeLeftDesktop()) {
    commitWidth(context, live.widthPx ?? width);
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

// A width asked from outside (the style panel's query or Base pick). Applied while
// rendering, not in an effect: the app moves the device to `custom` in the same update as
// the request, and an effect would paint one frame with the custom device at the old
// width (the readout and the frame a step behind the toolbar). The serial makes it apply
// once per request, so a later hand resize is not undone by a re-render.
export function useCanvasWidthRequest(request: CanvasWidthRequest | undefined, setCustomWidth: (width: number | undefined) => void): void {
  const [appliedSerial, setAppliedSerial] = useState<number | undefined>(undefined);
  if (request !== undefined && request.serial !== appliedSerial) {
    const clamped = Math.min(PREVIEW_WIDTH_LIMITS.maximum, Math.max(PREVIEW_WIDTH_LIMITS.minimum, Math.round(request.widthPx)));
    setAppliedSerial(request.serial);
    setCustomWidth(clamped);
  }
}

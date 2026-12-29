import { assert } from '../../../shared/core/assert';

export const PREVIEW_WIDTH_LIMITS = { minimum: 280, maximum: 7_680 } as const;

/** The canvas height a person may choose: the page's viewport height, which `100vh` measures. */
export const PREVIEW_HEIGHT_LIMITS = { minimum: 160, maximum: 7_680 } as const;

export function parsePreviewWidth(input: string): number | undefined {
  return parsePreviewSide(input, PREVIEW_WIDTH_LIMITS);
}

export function parsePreviewHeight(input: string): number | undefined {
  return parsePreviewSide(input, PREVIEW_HEIGHT_LIMITS);
}

function parsePreviewSide(input: string, limits: { readonly minimum: number; readonly maximum: number }): number | undefined {
  if (!/^\d{3,4}$/.test(input.trim())) {
    return undefined;
  }
  const side = Number(input);
  if (side < limits.minimum || side > limits.maximum) {
    return undefined;
  }
  return side;
}

// A fixed-width frame sits in the canvas with a gutter around it (the side handles live in it). A fluid frame (Desktop and the
// all-breakpoints canvas) has no width to give here: it fills the pane's height and its width less a narrow gutter on each
// side, at scale 1. The right gutter holds the canvas's scrollbar (CanvasScrollbar.tsx), so the bar sits beside the page,
// never over it, as on a framed device; the left one keeps the frame centred.
const FRAMED_GUTTER_PX = { side: 24, vertical: 32 } as const;
export const FLUID_GUTTER_PX = { side: 18 } as const;

/** The widths a filling frame may draw the page at (Desktop's range). The all-breakpoints canvas has none. */
export interface FillBounds {
  /** Never narrower, while the pane itself is this wide: the gutters give way first, so the page stays in range. */
  readonly widthPxMin: number;
  /** Never wider: past it the frame is centred, still flush and unframed. */
  readonly widthPxMax: number | undefined;
}

export const FILL_UNBOUNDED: FillBounds = { widthPxMin: 0, widthPxMax: undefined };

/** The style of a filling frame and of its overlay layer: the same bounds as fluidFrameWidthPx, said in CSS, so a
 *  panel drag follows them before any measure. The overlay layer is not scaled by CSS, so it passes the frame's scale. */
export function fluidFrameStyle(bounds: FillBounds, scale = 1): { readonly width: string; readonly minWidth?: string; readonly maxWidth?: string } {
  assert(bounds.widthPxMax === undefined || bounds.widthPxMax >= bounds.widthPxMin, 'fluidFrameStyle: the bounds are ordered');
  assert(scale > 0, 'fluidFrameStyle: the scale is positive');
  // Percentages and lengths scale one by one, so the CSS stays flat at every scale.
  const pane = `${100 * scale}%`;
  return {
    width: `calc(${pane} - ${FLUID_GUTTER_PX.side * scale}px)`,
    ...(bounds.widthPxMin > 0 ? { minWidth: `min(${pane}, ${bounds.widthPxMin * scale}px)` } : {}),
    ...(bounds.widthPxMax === undefined ? {} : { maxWidth: `${bounds.widthPxMax * scale}px` }),
  };
}

/** The width a fluid frame draws the page at in a pane this wide: the pane less its gutters, held within `bounds`
 *  as far as the pane allows; 0 for an unmeasured pane. */
export function fluidFrameWidthPx(paneWidthPx: number, bounds: FillBounds): number {
  assert(Number.isFinite(paneWidthPx), 'fluidFrameWidthPx: the pane width is finite');
  const guttered = Math.max(0, paneWidthPx - FLUID_GUTTER_PX.side);
  const floored = Math.max(guttered, Math.min(Math.max(0, paneWidthPx), bounds.widthPxMin));
  const widthPx = bounds.widthPxMax === undefined ? floored : Math.min(floored, bounds.widthPxMax);
  assert(widthPx <= Math.max(0, paneWidthPx), 'fluidFrameWidthPx: the frame never outgrows its pane');
  return widthPx;
}

/** The height of the pane a frame may take, in screen pixels: a fixed-width frame keeps its gutter, a filling one has none. */
export function frameRoomHeightPx(width: number | undefined, paneHeightPx: number): number {
  assert(Number.isFinite(paneHeightPx), 'frameRoomHeightPx: the pane height is finite');
  return Math.max(1, paneHeightPx - (width === undefined ? 0 : FRAMED_GUTTER_PX.vertical));
}

export function previewViewport(
  width: number | undefined,
  available: { readonly width: number; readonly height: number },
  height: number | undefined,
  bounds: FillBounds = FILL_UNBOUNDED,
) {
  assert(Number.isFinite(available.width), 'Preview container width must be finite');
  assert(Number.isFinite(available.height), 'Preview container height must be finite');
  const fixed = width !== undefined;
  const viewportWidth = fixed ? width : Math.max(1, fluidFrameWidthPx(available.width, bounds));
  assert(viewportWidth > 0, 'Preview width must be positive');
  const roomHeight = frameRoomHeightPx(width, available.height);
  const widthScale = fixed ? Math.min(1, Math.max(1, available.width - FRAMED_GUTTER_PX.side) / viewportWidth) : 1;
  // A chosen height taller than the pane scales the whole frame down, as a wide width does, so its end is never cut off.
  // An unmeasured pane has no height to fit in yet.
  const fitsHeight = height !== undefined && available.height > 0;
  const scale = fitsHeight ? Math.min(widthScale, roomHeight / height) : widthScale;
  // Keep the requested CSS viewport for media queries and viewport units. The
  // iframe scales to fit; overlay geometry scales separately so its labels do not.
  const viewportHeight = height ?? roomHeight / scale;
  return { width: viewportWidth, height: viewportHeight, scale };
}

export interface PreviewSize {
  readonly width: number;
  readonly height: number;
}

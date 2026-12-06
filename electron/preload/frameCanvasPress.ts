// A press on the component canvas. The canvas page's boxes (its frames and the groups around them) hold nothing that can
// be dragged: a component there is selected, never moved. So a press on one is a click however far the pointer drifts
// before it lifts. Without this, a hand that moved six pixels made the press a drag: the click was dropped (the click
// guard, frameInteraction.ts) and a move of the selected page's element was tried and refused (frameDrag.ts), which
// left the box marked and the selection where it was, so selecting a component took a second, stiller click. While the
// canvas pans (Space or the middle button), a moving press is the pan's, as anywhere.
const BOX_SELECTOR = 'stacki-frame, stacki-group';
// Set by the canvas page's own script for as long as a pan lasts (canvasChrome.ts).
const PANNING_ATTRIBUTE = 'data-stacki-panning';

// What the rule asks of a press's target: an element's `closest`, or a text node's element. The platform answers null
// for "none", read here as undefined.
interface Pressed {
  readonly closest?: (selector: string) => unknown;
  readonly parentElement?: unknown;
}

/** Whether the press began on a box of the component canvas page. */
export function pressedCanvasBox(target: unknown): boolean {
  const pressed = asPressed(target);
  // A press on text names the text node; its element is what has ancestors to ask.
  const from = typeof pressed?.closest === 'function' ? pressed : asPressed(pressed?.parentElement);
  const box = from?.closest?.(BOX_SELECTOR) ?? undefined;
  return box !== undefined;
}

function asPressed(value: unknown): Pressed | undefined {
  return typeof value === 'object' ? (value ?? undefined) : undefined;
}

// Set by the canvas page's own script while the pointer is over the selected box's resize edge, and for as long as
// the resize it presses lasts (canvasChrome.ts edgeAt).
const RESIZE_ATTRIBUTE = 'data-stacki-resize';

/**
 * Whether a press resizes a box of the component canvas: it lands on the selected box's edge, where the canvas page's
 * script takes it. Never the start of a move: the edge reaches a few pixels outside the box, onto the space between
 * boxes, and a press there was read as a drag of the page's root (the drop tint, "Moving element", "An element can't go
 * inside itself", owner report). Read before the page's script answers the press, so from what the hover already set.
 */
export function canvasResizePress(root: { readonly hasAttribute: (name: string) => boolean }): boolean {
  return root.hasAttribute(RESIZE_ATTRIBUTE);
}

/** Whether a press that began on a canvas box is still a click though the pointer has moved. */
export function canvasPressStaysClick(pressed: { readonly onBox: boolean }, root: { readonly hasAttribute: (name: string) => boolean }): boolean {
  return pressed.onBox && !root.hasAttribute(PANNING_ATTRIBUTE);
}

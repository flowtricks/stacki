// The open menus, dropdowns and popovers, so a tooltip never covers one. A tip shown over an open menu hid the very item
// the pointer was on (the Frontmatter manager's row tip, "Provided by Astro itself…", drawn over its own dots menu).
// So, app-wide, while a layer is open:
// - a tip that names something outside every open layer (the row, the menu's trigger) is not drawn at all;
// - a tip that names a menu's own item is drawn beside the menu, to its right or left, never over its other items; for
//   a submenu's item that is the submenu, the innermost menu holding it, not the menu the submenu is drawn in;
// - a tip inside a popover that is not a menu (a picker with info marks) is drawn as usual: it belongs to that popover;
// - opening a layer hides any tip on screen (GlobalTooltip listens; the others are placed through FittedTooltip, and
//   `:root[data-layer-open]` hides any tip drawn on its own, popup.css).
// Popup registers every popover it opens here; tooltips themselves are never layers.
import { assert } from '../../shared/core/assert';
import type { TooltipAnchor, TooltipSide } from './delayedTooltip';

/** A menu or listbox, whose items' tips go beside it; or any other popover, whose own tips are drawn as usual. */
export type LayerKind = 'menu' | 'popover';

export interface LayerBox {
  readonly kind: LayerKind;
  readonly rect: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;
  /** Whether the tip's control is inside this layer: known from the document when the caller names its control. */
  readonly holdsControl?: boolean | undefined;
  /** How many other open layers this one is drawn inside: a submenu drawn in its menu is 1. Absent reads as 0. */
  readonly depth?: number | undefined;
}

/** Where a tip goes while layers are open: as asked, beside a menu, or nowhere. */
export type TipPlacement =
  | { readonly kind: 'free'; readonly anchor: TooltipAnchor }
  | { readonly kind: 'beside'; readonly anchor: TooltipAnchor; readonly preferred: TooltipSide }
  | { readonly kind: 'suppressed' };

/** Open layers at once: nested menus and a popover or two; more is a leak. */
const LAYERS_MAX = 32;
const ROOT_ATTRIBUTE = 'data-layer-open';

const layers = new Map<HTMLElement, LayerKind>();
const listeners = new Set<() => void>();
let version = 0;

/** Marks `element` as an open layer until the returned function is called. */
export function registerOpenLayer(element: HTMLElement, kind: LayerKind): () => void {
  layers.set(element, kind);
  assert(layers.size <= LAYERS_MAX, 'menuLayer: open layer bound exceeded');
  changed(element.ownerDocument);
  return () => {
    if (layers.delete(element)) {
      changed(element.ownerDocument);
    }
  };
}

/** Called after any layer opens or closes. Returns an unsubscribe. */
export function onLayersChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Increases on every change, for useSyncExternalStore. */
export function layersVersion(): number {
  return version;
}

/**
 * The open layers' boxes now. With `control`, each says whether it holds that control: a row under an open menu is
 * outside it even where the menu covers the row's middle, so the document, not the boxes, answers.
 */
export function openLayerBoxes(control?: Element): readonly LayerBox[] {
  const boxes: LayerBox[] = [];
  const connected = [...layers].filter(([element]) => element.isConnected);
  for (const [element, kind] of connected) {
    const rect = element.getBoundingClientRect();
    boxes.push({
      kind,
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
      holdsControl: control === undefined ? undefined : element.contains(control),
      depth: connected.filter(([other]) => other !== element && other.contains(element)).length,
    });
  }
  assert(boxes.length <= LAYERS_MAX, 'openLayerBoxes: the open layers are bounded');
  return boxes;
}

/**
 * Where a tip naming `anchor` goes among `boxes` (pure, the one rule every tip follows). No layer: as asked. Inside a
 * menu: beside it, on the row's own height. Inside another popover: as asked. Outside every layer: suppressed.
 */
export function placeTip(anchor: TooltipAnchor, boxes: readonly LayerBox[], preferred: TooltipSide = 'below'): TipPlacement {
  if (boxes.length === 0) {
    return { kind: 'free', anchor };
  }
  const x = anchor.controlLeft + anchor.controlWidth / 2;
  const y = (anchor.controlTop + anchor.controlBottom) / 2;
  // The control's own layer when the caller named it; else the layer under the anchor's centre.
  const holding = boxes.filter((box) =>
    box.holdsControl === undefined ? x >= box.rect.left && x <= box.rect.right && y >= box.rect.top && y <= box.rect.bottom : box.holdsControl,
  );
  if (holding.length === 0) {
    return { kind: 'suppressed' };
  }
  const menu = innermostMenu(holding);
  if (menu === undefined) {
    return { kind: 'free', anchor };
  }
  // The anchor becomes the menu's full width at the row's height: a side placement then clears every item.
  const beside: TooltipAnchor = {
    controlLeft: menu.rect.left,
    controlWidth: menu.rect.right - menu.rect.left,
    controlTop: anchor.controlTop,
    controlBottom: anchor.controlBottom,
  };
  assert(beside.controlWidth >= 0, 'A menu has a width');
  // A caller that already asked for a side (a menu's own info mark) keeps it; any other tip goes to the right.
  return { kind: 'beside', anchor: beside, preferred: preferred === 'left' ? 'left' : 'right' };
}

// The deepest menu among the layers holding the control. A submenu is drawn inside its menu, so both hold its rows;
// beside the outer menu the tip would land on the submenu and cover the row it names. Ties keep the first.
function innermostMenu(holding: readonly LayerBox[]): LayerBox | undefined {
  let innermost: LayerBox | undefined;
  for (const box of holding) {
    if (box.kind === 'menu') {
      if (innermost === undefined || (box.depth ?? 0) > (innermost.depth ?? 0)) {
        innermost = box;
      }
    }
  }
  assert(innermost === undefined || innermost.kind === 'menu', 'innermostMenu: only a menu is chosen');
  return innermost;
}

/** Whether a tip's box overlaps a menu it does not belong beside: the last check before it is drawn. */
export function overlapsMenu(tip: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>, boxes: readonly LayerBox[]): boolean {
  return boxes.some(
    (box) => box.kind === 'menu' && tip.left < box.rect.right && tip.right > box.rect.left && tip.top < box.rect.bottom && tip.bottom > box.rect.top,
  );
}

function changed(document: Document): void {
  version += 1;
  const root = document.documentElement;
  if (layers.size > 0) {
    root.setAttribute(ROOT_ATTRIBUTE, '');
  } else {
    root.removeAttribute(ROOT_ATTRIBUTE);
  }
  for (const listener of [...listeners]) {
    listener();
  }
}

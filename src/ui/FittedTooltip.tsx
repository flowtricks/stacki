// The one way a custom tooltip (`.rail-tooltip`) is drawn: every tip names its control by that control's box and is
// placed from it by `fitTooltip` once the tip's own size is known. Why one component: tips used to place themselves
// from a point and a CSS transform, which cannot know the tip's size, so a tip under a control at the bottom of the
// window was cut off and one beside a narrow panel ran off its edge. One shared path keeps the clamp, the flip and the
// arrow the same for the rail, the tiles, the menus and the settings hints.
import { useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { assert } from '../../shared/core/assert';
import { fitTooltip, type TooltipAnchor, type TooltipSide } from './delayedTooltip';
import { layersVersion, onLayersChange, openLayerBoxes, overlapsMenu, placeTip } from './menuLayer';

interface FittedTooltipProps {
  readonly anchor: TooltipAnchor;
  readonly preferred?: TooltipSide;
  // Extra classes after `rail-tooltip`: the variant's own width and layer.
  readonly className?: string;
  readonly id?: string;
  readonly role?: 'tooltip';
  readonly hidden?: boolean;
  /** The element the tip names, when the caller has it: whether it sits in an open menu is then read from the document. */
  readonly control?: Element | undefined;
  readonly children: ReactNode;
}

export default function FittedTooltip({ anchor, preferred = 'below', className, id, role, hidden, control, children }: FittedTooltipProps) {
  const element = useRef<HTMLDivElement>(null);
  // A menu opening or closing places the tip again: beside the menu, or not at all (menuLayer.ts).
  const layers = useSyncExternalStore(onLayersChange, layersVersion, layersVersion);
  // A layout effect runs before the browser paints, so the tip is never seen at its unfitted place. The position is
  // written to the element directly: it depends on a size that is only known after render, and state would paint twice.
  // It runs after every render because the text, and so the size, can change while the anchor stays the same.
  useLayoutEffect(() => {
    const node = element.current;
    assert(node !== null, 'FittedTooltip: the tip is mounted');
    // Measured at the corner, where nothing narrows it: a fixed box near the right edge would wrap and report a width
    // smaller than the one it needs.
    const boxes = openLayerBoxes(control);
    const placement = placeTip(anchor, boxes, preferred);
    if (placement.kind === 'suppressed') {
      // It names something under an open menu: drawn, it would cover the menu or what the pointer is on in it.
      node.style.display = 'none';
      delete node.dataset['layerTip'];
      return;
    }
    node.style.display = '';
    node.style.left = '0px';
    node.style.top = '0px';
    const box = node.getBoundingClientRect();
    const fit = fitTooltip({
      anchor: placement.anchor,
      preferred: placement.kind === 'beside' ? placement.preferred : preferred,
      tip: { width: box.width, height: box.height },
      viewport: { width: window.innerWidth, height: window.innerHeight },
    });
    const placed = { left: fit.left, top: fit.top, right: fit.left + box.width, bottom: fit.top + box.height };
    if (placement.kind === 'free' && overlapsMenu(placed, boxes)) {
      // A popover's own tip that would land on a menu opened over it: the menu is what the person is using.
      node.style.display = 'none';
      delete node.dataset['layerTip'];
      return;
    }
    node.style.left = `${fit.left}px`;
    node.style.top = `${fit.top}px`;
    node.style.setProperty('--tip-arrow', `${fit.arrowOffset}px`);
    node.dataset['side'] = fit.side;
    // Drawn while a layer is open only because it belongs to that layer; popup.css hides every other tip then.
    if (boxes.length > 0) {
      node.dataset['layerTip'] = 'true';
    } else {
      delete node.dataset['layerTip'];
    }
    assert(layers >= 0, 'FittedTooltip: the layer version counts up');
  });
  return (
    <div
      ref={element}
      className={className === undefined ? 'rail-tooltip' : `rail-tooltip ${className}`}
      data-fitted="true"
      data-side={preferred}
      id={id}
      role={role}
      aria-hidden={hidden}
    >
      {children}
    </div>
  );
}

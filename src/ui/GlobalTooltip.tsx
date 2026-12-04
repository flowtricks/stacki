// The one way hover text is shown: any element with `data-tooltip="…"` gets the app's own dark tip (FittedTooltip) after a
// resting pointer, or at once on keyboard focus, placed from the element's box so it never covers what it names. Why not the
// browser's `title`: the native box is drawn by the operating system, cannot be styled or themed, waits its own long delay,
// and sits on top of the app's tips; AGENTS.md "Tooltips" bans it and nativeTitleScan holds the ban. Why one listener on the
// document instead of a component per control: a tip becomes an attribute swap, so every control keeps its own markup.
// `data-tooltip=""` blanks the tip for an element and everything inside it: a custom tip component (InfoHint, TipAnchor)
// marks its trigger that way so an ancestor's tip never draws a second tip over it, the same way `title=""` stopped
// inheritance. A disabled control still shows its tip: Chromium dispatches `mouseover` to disabled form controls (only the
// press events are withheld), so no wrapper is needed around a disabled button.
import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { assert } from '../../shared/core/assert';
import { tooltipAnchor, tooltipHost, TOOLTIP_DELAY_MS, type TooltipAnchor } from './delayedTooltip';
import FittedTooltip from './FittedTooltip';
import { onLayersChange, openLayerBoxes } from './menuLayer';
import './infoHint.css';

// Longer text is a paragraph, not a tip; it is cut at the boundary so one runaway label cannot fill the window.
export const TOOLTIP_TEXT_LENGTH_MAX = 1000;

interface ShownTip {
  readonly control: HTMLElement;
  readonly text: string;
  readonly anchor: TooltipAnchor;
}

export default function GlobalTooltip() {
  const id = useId();
  const [tip, setTip] = useState<ShownTip | undefined>(undefined);
  useEffect(() => listenForTips(document, setTip), []);
  useEffect(() => {
    if (tip === undefined) {
      return undefined;
    }
    return describeControl(tip.control, id);
  }, [tip, id]);
  if (tip === undefined) {
    return undefined;
  }
  return createPortal(
    <FittedTooltip className="settings-info-tip global-tip" id={id} role="tooltip" anchor={tip.anchor} control={tip.control}>
      {tip.text}
    </FittedTooltip>,
    tooltipHost(tip.control),
  );
}

/** The element whose tip a pointer or focus on `target` asks for, and its text; undefined when there is none to show. */
export function tipFor(target: EventTarget | undefined): { readonly control: HTMLElement; readonly text: string } | undefined {
  if (target instanceof Element) {
    const control = target.closest<HTMLElement>('[data-tooltip]');
    if (control === null) {
      return undefined;
    }
    const text = (control.dataset['tooltip'] ?? '').trim();
    if (text.length === 0) {
      // A blank tip: this element draws its own tip, or none.
      return undefined;
    }
    const blank = control.parentElement?.closest('[data-tooltip=""]') ?? undefined;
    if (blank !== undefined) {
      // Inside a blank: the wrapper (TipAnchor) draws the tip for everything it holds, so a second one would cover it.
      return undefined;
    }
    return { control, text: text.slice(0, TOOLTIP_TEXT_LENGTH_MAX) };
  }
  return undefined;
}

// Adds the tip to the control's description while it shows, and puts the old description back after.
function describeControl(control: HTMLElement, id: string): () => void {
  const previous = control.getAttribute('aria-describedby');
  control.setAttribute('aria-describedby', previous === null ? id : `${previous} ${id}`);
  return () => {
    if (previous === null) {
      control.removeAttribute('aria-describedby');
    } else {
      control.setAttribute('aria-describedby', previous);
    }
  };
}

// Centralizes the tip's control flow: the pointer and focus events choose a control, one timer waits, and every way out
// (leaving, pressing, Escape, scrolling, the control leaving the document) hides it.
function listenForTips(root: Document, show: (tip: ShownTip | undefined) => void): () => void {
  const view = root.defaultView;
  assert(view !== null, 'GlobalTooltip: the document has a window');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let current: HTMLElement | undefined;
  let watch: MutationObserver | undefined;
  const hide = (): void => {
    clearTimeout(timer);
    timer = undefined;
    watch?.disconnect();
    watch = undefined;
    current = undefined;
    show(undefined);
  };
  const open = (control: HTMLElement, text: string): void => {
    assert(control.isConnected, 'GlobalTooltip: the control is in the document');
    show({ control, text, anchor: tooltipAnchor(control.getBoundingClientRect()) });
  };
  const start = (found: { readonly control: HTMLElement; readonly text: string }, delayMs: number): void => {
    hide();
    current = found.control;
    // A control removed from the document sends no `mouseout`, so its tip would stay on screen for good.
    watch = new view.MutationObserver(() => {
      if (current !== undefined && !current.isConnected) {
        hide();
      }
    });
    watch.observe(root, { childList: true, subtree: true });
    if (delayMs > 0) {
      timer = setTimeout(() => open(found.control, found.text), delayMs);
    } else {
      open(found.control, found.text);
    }
  };
  const over = (event: Event): void => {
    const found = tipFor(event.target ?? undefined);
    if (found === undefined) {
      if (current !== undefined) {
        hide();
      }
      return;
    }
    if (found.control !== current) {
      start(found, TOOLTIP_DELAY_MS);
    }
  };
  const out = (event: MouseEvent): void => {
    if (current === undefined) {
      return;
    }
    if (event.relatedTarget instanceof Node && current.contains(event.relatedTarget)) {
      return;
    }
    hide();
  };
  const focusIn = (event: FocusEvent): void => {
    // Keyboard focus shows the tip at once; a click that focuses a control does not, the pointer already rested on it.
    if (event.target instanceof Element && event.target.matches(':focus-visible')) {
      const found = tipFor(event.target ?? undefined);
      if (found !== undefined) {
        start(found, 0);
      }
    }
  };
  const focusOut = (event: FocusEvent): void => {
    if (current !== undefined && event.target instanceof Node && current.contains(event.target)) {
      hide();
    }
  };
  const key = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      if (current !== undefined) {
        hide();
      }
    }
  };
  // Opening a menu hides the tip on screen: it named what is now under the menu (menuLayer.ts).
  let layerCount = openLayerBoxes().length;
  const stopLayers = onLayersChange(() => {
    const now = openLayerBoxes().length;
    if (now > layerCount && current !== undefined) {
      hide();
    }
    layerCount = now;
  });
  root.addEventListener('mouseover', over);
  root.addEventListener('mouseout', out);
  root.addEventListener('focusin', focusIn);
  root.addEventListener('focusout', focusOut);
  root.addEventListener('pointerdown', hide, true);
  root.addEventListener('keydown', key, true);
  view.addEventListener('resize', hide);
  view.addEventListener('blur', hide);
  root.addEventListener('scroll', hide, true);
  return () => {
    hide();
    stopLayers();
    root.removeEventListener('mouseover', over);
    root.removeEventListener('mouseout', out);
    root.removeEventListener('focusin', focusIn);
    root.removeEventListener('focusout', focusOut);
    root.removeEventListener('pointerdown', hide, true);
    root.removeEventListener('keydown', key, true);
    view.removeEventListener('resize', hide);
    view.removeEventListener('blur', hide);
    root.removeEventListener('scroll', hide, true);
  };
}

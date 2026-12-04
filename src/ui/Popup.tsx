import { forwardRef, useLayoutEffect, useRef } from 'react';
import type { CSSProperties, ForwardedRef, ReactNode, RefObject, RefCallback, HTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { POPUP_MOTION_MS, usePopupLifecycle } from './popupLifecycle';
import { usePopupDismiss, popupIsTop, DISMISSED_BY_ATTRIBUTE, POPUP_STANDING_ATTRIBUTE } from './popupDismiss';
import './popup.css';
import { PopupScopeContext, usePopupScope } from './popupScope';
import { popupLayer } from './popupLayer';
import { registerOpenLayer } from './menuLayer';

export interface PopupActions {
  readonly close: () => void;
  readonly finish: (action: () => void) => void;
}
export interface PopupProps extends Pick<
  HTMLAttributes<HTMLDivElement>,
  'onKeyDownCapture' | 'aria-activedescendant' | 'onKeyDown' | 'onMouseDown' | 'onPointerDown' | 'onMouseEnter' | 'onMouseLeave' | 'tabIndex' | 'id'
> {
  readonly mode?: 'modal' | 'popover';
  readonly portal?: boolean;
  readonly open?: boolean;
  readonly onClose: () => void;
  readonly onEscape?: () => void;
  readonly dismissible?: boolean;
  // A popover closes when anything scrolls, because it usually sits on what moved.
  // Set for one placed at the pointer, which a scroll elsewhere leaves where it is.
  readonly keepOnScroll?: boolean;
  readonly anchor?: HTMLElement | undefined;
  // A press inside this element is not an outside press: the popup stays open and the click
  // goes through, so a control beside the anchor (a split button's main half) acts at once.
  readonly within?: HTMLElement | undefined;
  readonly className?: string;
  readonly style?: CSSProperties | undefined;
  readonly role?: 'dialog' | 'alertdialog' | 'menu' | 'listbox' | 'tooltip';
  readonly label?: string | undefined;
  readonly labelledBy?: string | undefined;
  readonly children: ReactNode | ((actions: PopupActions) => ReactNode);
}

// All interactive popup surfaces share presence, focus, motion and dismissal.
// Keep controlled popups mounted with open=false so programmatic exits animate too.
const Popup = forwardRef<HTMLDivElement, PopupProps>(function Popup(props, forwardedRef) {
  const mode = props.mode ?? 'modal';
  const lifecycle = usePopupLifecycle({ open: props.open ?? true }, props.onClose);
  const surface = useRef<Parameters<RefCallback<HTMLDivElement>>[0]>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const active = lifecycle.phase !== 'closed';
  const scope = usePopupScope(surface, { active, anchor: props.anchor, role: props.role });
  usePopupFocus(dialog, surface, { active, mode, anchor: props.anchor });
  // A popup on its way out no longer owns presses: the click that comes during its exit
  // motion (Escape, then straight to another control) belongs to what it lands on.
  const dismissing = lifecycle.phase === 'opening' || lifecycle.phase === 'open';
  usePopupDismiss(surface, { ...props, active: dismissing, mode }, lifecycle);
  useStackAboveAnchor(surface, { active, anchor: props.anchor });
  useOpenLayer(surface, { active: dismissing && props.dismissible !== false, mode, role: props.role });
  const container = useOpenedContainer(mode, { active });
  const content = typeof props.children === 'function' ? props.children(lifecycle) : props.children;
  if (!active || container === undefined) {
    return undefined;
  }
  const body = (
    <div
      ref={(element) => {
        // Measurement callers and the popup share one node.
        surface.current = element;
        assignPopupRef(forwardedRef, element);
      }}
      className={`popup-surface ${props.className ?? ''}`}
      style={{ ...props.style, ...popupMotionStyle() }}
      id={props.id}
      tabIndex={props.tabIndex}
      onKeyDown={props.onKeyDown}
      onKeyDownCapture={props.onKeyDownCapture}
      aria-activedescendant={props['aria-activedescendant']}
      onMouseDown={props.onMouseDown}
      onPointerDown={props.onPointerDown}
      onMouseEnter={props.onMouseEnter}
      onMouseLeave={props.onMouseLeave}
      data-popup-phase={lifecycle.phase}
      data-popup={mode === 'popover' ? mode : undefined}
      {...standingAttribute({ mode, dismissible: props.dismissible })}
      role={mode === 'popover' ? props.role : undefined}
      aria-label={mode === 'popover' ? props.label : undefined}
      aria-labelledby={mode === 'popover' ? props.labelledBy : undefined}
    >
      <PopupScopeContext.Provider value={scope}>{content}</PopupScopeContext.Provider>
    </div>
  );
  if (mode === 'popover' && props.portal === false) {
    return body;
  }
  return createPortal(
    mode === 'modal' ? (
      <dialog
        ref={dialog}
        className="popup-dialog"
        data-popup="modal"
        data-popup-phase={lifecycle.phase}
        style={popupMotionStyle()}
        role={props.role ?? 'dialog'}
        aria-label={props.label}
        aria-labelledby={props.labelledBy}
        onCancel={(event) => {
          event.preventDefault();
          if (props.dismissible !== false && popupIsTop(surface.current)) {
            lifecycle.finish(props.onEscape ?? props.onClose);
          }
        }}
      >
        {body}
      </dialog>
    ) : (
      body
    ),
    container,
  );
});
export default Popup;

// An open popover is a layer no tooltip may cover (menuLayer.ts): a menu or listbox, whose items' tips go beside it, or
// any other popover. A modal dialog is not one: it owns the window, and its own tips are drawn inside it. A tooltip is
// never one, or it would hide itself; nor is a standing popover (dismissible={false}), a window beside the editor that
// stays open while the person works elsewhere.
function useOpenLayer(
  surface: RefObject<HTMLDivElement>,
  layer: { readonly active: boolean; readonly mode: 'modal' | 'popover'; readonly role: PopupProps['role'] },
): void {
  const { active, mode, role } = layer;
  useLayoutEffect(() => {
    const element = surface.current;
    if (!active || mode !== 'popover' || role === 'tooltip' || element === null) {
      return undefined;
    }
    return registerOpenLayer(element, role === 'menu' || role === 'listbox' ? 'menu' : 'popover');
  }, [surface, active, mode, role]);
}

// A popover no press outside closes is a window beside the editor, and says so (popupDismiss.ts).
function standingAttribute({
  mode,
  dismissible,
}: {
  readonly mode: 'modal' | 'popover';
  readonly dismissible: boolean | undefined;
}): Readonly<Record<string, string>> {
  if (mode === 'popover') {
    return dismissible === false ? { [POPUP_STANDING_ATTRIBUTE]: '' } : {};
  }
  return {};
}

/**
 * Where the popup is drawn, chosen when it opens and kept while it is open. Why: the choice depends on which modal is
 * open, and a popover that rendered again while an unrelated modal was open (the pin list re-rendering under the
 * confirm dialog its delete asked) moved into that modal and went with it when the modal closed, its owner still
 * thinking it open, so its button took two clicks to open it again. A container that left the document is chosen again.
 */
function useOpenedContainer(mode: 'modal' | 'popover', { active }: { readonly active: boolean }): HTMLElement | undefined {
  const chosen = useRef<HTMLElement | undefined>(undefined);
  if (!active) {
    chosen.current = undefined; // Closed: nothing is drawn, and the next opening chooses again.
    return undefined;
  }
  const held = chosen.current;
  if (held !== undefined && held.isConnected) {
    return held;
  }
  const container = popupContainer(mode);
  chosen.current = container;
  return container;
}

// The most ancestors a popup's anchor is searched through for the layer it sits in.
const ANCHOR_DEPTH_MAX = 64;

/**
 * A popover drawn above whatever it was opened from. Its stylesheet gives it a
 * place among the app's layers (a menu at 400, a row's pop-up at 390), but one
 * opened from inside a higher layer (the attribute editor, at 450) would land
 * beneath the panel it came from. So the popup reads the highest layer its
 * anchor sits in and, only when that is at or above its own, steps one above
 * it: popups stack by who opened whom, with no number written for the pair.
 */
function useStackAboveAnchor(
  surface: RefObject<HTMLDivElement>,
  { active, anchor }: { readonly active: boolean; readonly anchor: HTMLElement | undefined },
): void {
  useLayoutEffect(() => {
    const element = surface.current ?? undefined;
    if (!active || element === undefined || anchor === undefined) {
      return;
    }
    const owner = anchorLayer(anchor);
    const own = layerOf(element);
    if (owner !== undefined && (own === undefined || owner >= own)) {
      element.style.zIndex = String(owner + 1);
    }
  }, [active, anchor, surface]);
}

// The highest z-index among the positioned elements `anchor` sits in.
function anchorLayer(anchor: HTMLElement): number | undefined {
  let highest: number | undefined;
  let element: HTMLElement | undefined = anchor;
  for (let depth = 0; element !== undefined && depth < ANCHOR_DEPTH_MAX; depth += 1) {
    const layer = layerOf(element);
    if (layer !== undefined && (highest === undefined || layer > highest)) {
      highest = layer;
    }
    element = element.parentElement ?? undefined;
  }
  return highest;
}

function layerOf(element: HTMLElement): number | undefined {
  // Read through the element's own window: a popup can render in a frame's document.
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  if (style === undefined || style.position === 'static') {
    return undefined;
  }
  const value = Number.parseInt(style.zIndex, 10);
  return Number.isFinite(value) ? value : undefined;
}

function assignPopupRef(ref: ForwardedRef<HTMLDivElement>, element: Parameters<RefCallback<HTMLDivElement>>[0]): void {
  if (typeof ref === 'function') {
    ref(element);
  } else if (ref) {
    ref.current = element;
  }
}

function popupContainer(mode: 'modal' | 'popover'): HTMLElement {
  if (mode === 'popover') {
    // A menu opened from a modal must stay inside its native top layer and focus scope.
    const modals = document.querySelectorAll<HTMLDialogElement>('dialog[data-popup][open]');
    const modal = modals.item(modals.length - 1);
    if (modal) {
      return modal;
    }
  }
  return popupLayer();
}

function usePopupFocus(
  dialog: RefObject<HTMLDialogElement>,
  surface: RefObject<HTMLDivElement>,
  {
    active,
    mode,
    anchor,
  }: {
    readonly active: boolean;
    readonly mode: 'modal' | 'popover';
    readonly anchor: HTMLElement | undefined;
  },
): void {
  useLayoutEffect(() => {
    if (!active) {
      return undefined;
    }
    const previousFocus = document.activeElement;
    const element = dialog.current;
    const content = surface.current;
    if (mode === 'modal') {
      element?.showModal();
      firstFocusOnControl(content ?? undefined);
    }
    return () => {
      const focused = document.activeElement;
      // Unanchored editors own their focus; restoring their input can reopen them on blur.
      // Not after a press elsewhere or the page moving (popupDismiss.ts): that left focus where the person put it.
      const pressed = content?.getAttribute(DISMISSED_BY_ATTRIBUTE) !== null && content?.getAttribute(DISMISSED_BY_ATTRIBUTE) !== undefined;
      const restore = mode === 'modal' || (!pressed && anchor !== undefined && (focused === document.body || content?.contains(focused)));
      const target = anchor ?? previousFocus;
      element?.close();
      if (restore && target instanceof window.HTMLElement && target.isConnected) {
        target.focus();
      }
    };
  }, [active, anchor, dialog, mode, surface]);
}

/** What a modal's first focus must never land on: a help "?", a button that is only an icon, a set label's menu. */
// A heading made focusable only for scripts (`tabindex="-1"`) counts too: showModal picks it, and its tip would open.
// `data-no-first-focus` marks the rest: a chip, a chip's or a row's remove button, whose ring would open the dialog
// looking as if something were about to be removed.
const NEVER_FIRST_FOCUS = '.prop-tip-icon, .prop-expr-toggle, .settings-icon-action, .prop-label, [data-no-first-focus], [tabindex="-1"]';
/** The real controls a modal's first focus goes to instead, in document order. */
const FIRST_CONTROL =
  'input:not([type=hidden]):not(:disabled), textarea:not(:disabled), [role="switch"]:not(:disabled), .dd-trigger:not(:disabled), button:not(:disabled):not(.prop-expr-toggle):not(.settings-icon-action)';

/**
 * `showModal` focuses the dialog's first focusable element, which in a settings dialog is often the "?" after the first
 * label, so its tip would open with the dialog. Focus moves to the first real control instead (or the dialog itself).
 */
function firstFocusOnControl(content: HTMLElement | undefined): void {
  const focused = document.activeElement;
  // The window's own constructor, as the cleanup above reads it: the renderer suites' jsdom defines no global HTMLElement.
  if (content === undefined || !(focused instanceof window.HTMLElement) || !content.contains(focused)) {
    return;
  }
  if (focused.closest(NEVER_FIRST_FOCUS) === null) {
    return;
  }
  const first = [...content.querySelectorAll<HTMLElement>(FIRST_CONTROL)].find((each) => each.closest(NEVER_FIRST_FOCUS) === null);
  if (first === undefined) {
    focused.blur();
  } else {
    first.focus({ preventScroll: true });
  }
}

function popupMotionStyle(): CSSProperties & { readonly '--popup-duration': string } {
  return { '--popup-duration': `${POPUP_MOTION_MS}ms` };
}

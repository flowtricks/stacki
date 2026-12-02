// Where the last press landed, for the Delete and Backspace keys (appKeys.ts). A key whose focus
// is a settings view or a dialog is about that view, never the canvas selection behind it; appKeys
// reads the focused element for that. But a control that removes itself as it is clicked (a
// sitemap address's remove button, a font row's) takes the focus with it, and the next key arrives
// at the document body, where nothing says it was meant for that view. That is the likeliest
// route of preview build 26's lost home page: with the page's root selected on the canvas, a
// Backspace after such a click deletes the whole page. So the zone of the last press is remembered here, while the pressed element
// is still in the page, and a key at the body after a press in such a zone is left alone.
//
// A module-level flag rather than React state, as menuPasteClaim.ts is: the reader asks at the
// moment of the key press, so nothing needs to re-render. Only the listeners below write it.

/** Surfaces whose Delete and Backspace never reach the page's selection: the Settings views (fonts,
 * site, sitemap, robots, packages, redirects) and any dialog. */
export const DELETE_KEY_ELSEWHERE = '.settings-panel, [role="dialog"], [role="alertdialog"], [aria-modal="true"]';

let pressedElsewhere = false;

/** Whether the last press was in a surface of its own, and no other press or the canvas came since. */
export function lastPressElsewhere(): boolean {
  return pressedElsewhere;
}

/** Follow presses on `target`; the returned cleanup stops. A press into the canvas frame never
 * reaches this document, but it takes the focus from the window, which clears the zone. */
export function trackDeleteKeyZone(
  target: Pick<Document, 'addEventListener' | 'removeEventListener'>,
  view: Pick<Window, 'addEventListener' | 'removeEventListener'>,
): () => void {
  const onPress = (event: Event): void => {
    const pressed = event.target;
    pressedElsewhere = pressed instanceof Element && pressed.closest(DELETE_KEY_ELSEWHERE) !== null;
  };
  const onBlur = (): void => {
    pressedElsewhere = false;
  };
  target.addEventListener('pointerdown', onPress, { capture: true });
  view.addEventListener('blur', onBlur);
  return () => {
    target.removeEventListener('pointerdown', onPress, { capture: true });
    view.removeEventListener('blur', onBlur);
    pressedElsewhere = false;
  };
}

// What is being typed in on the canvas, whichever editor opened it: the editor of literal words (frameTextNative.ts)
// or the editor of a block or line of words (frameRichText.ts). Every part of the canvas that would take a press for
// itself (the guard that keeps a page from acting on it, the element drag, the context menu) asks here and leaves a
// press inside the edited element to the browser. Why one place: the block editor once registered nowhere, so each of
// its presses was cancelled: a single click moved no caret and no word could be selected.

let editingRoot: HTMLElement | undefined;
let stylesheet: CSSStyleSheet | undefined;

/** Whether `target` is inside the text being edited. */
export function isCanvasTextEditing(target: unknown): boolean {
  return target instanceof Node && !!editingRoot?.contains(target);
}

/** Marks `root` as the element being typed in, until the returned release. */
export function holdTextEditing(root: HTMLElement): () => void {
  editingRoot = root;
  return () => {
    if (editingRoot === root) {
      editingRoot = undefined;
    }
  };
}

/**
 * The look of an element being typed in, for both editors: no focus ring of the browser's own, the browser's caret,
 * and the text cursor over the select mode's arrow. `whiteSpace` is set by the editor that shows typed newlines.
 * The block editor's cue is a thin ring drawn here, in the page (green over a component's rich text, blue over a line
 * of words): its content grows and shrinks as it is typed, which an outline measured by the app would trail behind.
 * The plain text editor's cue is the app's own outline over the canvas.
 */
export function styleTextEditor(whiteSpace: string | undefined): void {
  if (!stylesheet) {
    stylesheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, stylesheet];
  }
  const preserved = whiteSpace === undefined ? '' : ` white-space: ${whiteSpace} !important;`;
  stylesheet.replaceSync(
    `[data-avb-text-editor] { outline: none !important; caret-color: auto !important;${preserved} }` +
      '[data-avb-text-editor][data-avb-text-blocks] { outline: 1px solid #0099ff !important; outline-offset: 3px !important; }' +
      '[data-avb-text-editor][data-avb-text-blocks="rich"] { outline-color: #30c158 !important; }' +
      '[data-avb-text-editor], [data-avb-text-editor] * { cursor: text !important; }' +
      // A pasted image still being saved holds its place; one that could not be brought in is gone from view.
      'img[data-avb-paste-state="pending"] { display: inline-block !important; min-width: 160px; min-height: 90px; border-radius: 6px;' +
      ' background: rgba(127, 127, 127, 0.22) !important; color: transparent !important; content: linear-gradient(transparent, transparent) !important; animation: avb-paste-loading 1.2s ease-in-out infinite alternate; }' +
      '@keyframes avb-paste-loading { to { opacity: 0.45; } }' +
      '@media (prefers-reduced-motion: reduce) { img[data-avb-paste-state="pending"] { animation: none; } }' +
      'img[data-avb-paste-state="failed"] { display: none !important; }',
  );
}

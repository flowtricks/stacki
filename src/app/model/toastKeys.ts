// Keys of Desktop's toasts that a newer one of their kind replaces (toastNotice.ts): each names news where only the latest
// holds. The last undo's result, not every one before it; the preview's latest start, not an earlier failure; the page's
// latest save, which a clean save takes down.
export const TOAST_KEYS = {
  canvasClick: 'canvas-click',
  canvasCompile: 'canvas-compile',
  historyStep: 'history-step',
  pageSave: 'page-save',
  previewStart: 'preview-start',
} as const satisfies Record<string, string>;

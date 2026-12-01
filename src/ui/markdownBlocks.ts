// The Markdown reader the rich text editor opens a body with. It lives with the shared page code, where the canvas's
// preload reads pasted Markdown with it too; the editor's own modules read it from here.
export * from '../../shared/page/markdownRead';

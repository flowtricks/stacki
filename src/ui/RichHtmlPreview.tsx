// An HTML block's preview, drawn over its code while the caret is elsewhere (RichBodyTools.tsx).
//
// The preview is the block's HTML in a sandboxed frame: no script runs (no `allow-scripts`), nothing it styles reaches
// the app, and the app's styles do not reach it. The frame keeps its document's origin (`allow-same-origin`) only so
// the editor can read how tall the rendering is: the preview is sized to its content and its block to the preview,
// so a one-line rendering of a ten-line block leaves no gap under it. A press on it puts the caret in the code, which
// takes the preview away.
import { useCallback, useMemo, useRef, type CSSProperties } from 'react';
import { useTranslate } from '../lib/i18n/useTranslate';

export const HTML_PREVIEW_LIMITS = {
  /** The least a preview is drawn, so an empty block can still be pressed to edit. */
  heightPxMin: 28,
} as const;

export function RichHtmlPreview(props: {
  readonly html: string;
  readonly style: CSSProperties;
  readonly onEdit: () => void;
  /** The rendering's height, which the block is sized to. */
  readonly onHeight: (heightPx: number) => void;
}) {
  const translate = useTranslate();
  const document = useMemo(() => previewDocument(props.html), [props.html]);
  const frame = useRef<HTMLIFrameElement>(null);
  const { onHeight } = props;
  const measure = useCallback(() => {
    // The body, not the document: a document is never shorter than its frame, so it could only ever grow.
    const body = frame.current?.contentDocument?.body ?? undefined;
    if (body !== undefined) {
      onHeight(Math.max(HTML_PREVIEW_LIMITS.heightPxMin, body.offsetHeight));
    }
  }, [onHeight]);
  return (
    <button
      type="button"
      className="rich-html-preview"
      style={props.style}
      aria-label={translate('ui.richHtml.edit')}
      data-tooltip={translate('ui.richHtml.edit')}
      onMouseDown={(event) => {
        event.preventDefault();
        props.onEdit();
      }}
    >
      <iframe ref={frame} title={translate('ui.richHtml.preview')} sandbox="allow-same-origin" srcDoc={document} tabIndex={-1} onLoad={measure} />
    </button>
  );
}

/** The frame's document: the block's HTML on the editor's own text colour and face, with nothing else. */
export function previewDocument(html: string): string {
  const style =
    'html{color-scheme:dark}body{margin:0;padding:10px 14px;font:14px/1.5 system-ui,sans-serif;color:#e6e6e6;overflow-wrap:anywhere}body>:first-child{margin-top:0}body>:last-child{margin-bottom:0}img{max-width:100%}';
  return `<!doctype html><meta charset="utf-8"><style>${style}</style>${html}`;
}

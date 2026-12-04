// A rich-text value drawn on one line as it reads: italic as italic, a link
// in the link colour, a line break as a small mark, an image as the image
// icon, a component as a neutral chip with its name. Used where a compact
// place previews a value the page renders as HTML: list rows in the prop
// panel, the read-only value of a conditional, the data picker, and (later)
// the CMS table's cells.
//
// It never injects markup: richPreviewModel.ts reads the value into a few
// node kinds and each is drawn here as a fixed React element, so nothing in
// the value can add an attribute, a handler or a navigation. The element is
// inline, so the container that holds it clips and ellipsizes the line as it
// does plain words. The full words are its tooltip, as plain text, and a
// copy from it is plain text too. A host with its own tips (the CMS table,
// which tips only a cell it cut short) passes `tip: 'host'`: the preview then
// shows none of its own, so a cell never shows two, and the host reads the
// plain words from the preview's label.

import { useMemo, type ClipboardEvent, type ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { ElementImageIcon } from '../ElementIcons';
import { CornerIcon } from '../Icons';
import { richPreviewOf } from './richPreviewModel';
import { RICH_PREVIEW_LIMITS, type PreviewMark, type PreviewNode } from './richPreviewNodes';
import './richPreview.css';

export { hasRichMarkup, richPreviewOf, plainOf, RICH_PREVIEW_LIMITS } from './richPreviewModel';
export type { PreviewMark, PreviewNode, RichPreviewModel } from './richPreviewModel';

export interface RichPreviewProps {
  /** The value as written: markup words such as `every pet gets a <em>proper</em> hello`. */
  readonly source: string;
  readonly className?: string | undefined;
  /** Who shows the plain words as a tip: the preview itself (the app's tooltip), or the host around it. */
  readonly tip?: 'self' | 'host' | undefined;
}

/** One line of rich text, drawn from an allowlist; the plain words are its tooltip, or its host's. */
export default function RichPreview({ source, className, tip = 'self' }: RichPreviewProps) {
  const model = useMemo(() => richPreviewOf(source), [source]);
  return (
    <span
      className={className === undefined ? 'rich-preview' : `rich-preview ${className}`}
      data-tooltip={tip === 'self' ? model.plain : undefined}
      aria-label={model.plain}
      onCopy={copyPlain}
    >
      <PreviewNodes nodes={model.nodes} depth={0} />
    </span>
  );
}

// The model's depth is bounded (RICH_PREVIEW_LIMITS.depthMax), so the recursion that draws it is too.
function PreviewNodes({ nodes, depth }: { readonly nodes: readonly PreviewNode[]; readonly depth: number }) {
  assert(depth <= RICH_PREVIEW_LIMITS.depthMax, 'PreviewNodes: drawing stays within the model depth bound');
  return (
    <>
      {nodes.map((node, index) => (
        <PreviewNodeView key={index} node={node} depth={depth} />
      ))}
    </>
  );
}

function PreviewNodeView({ node, depth }: { readonly node: PreviewNode; readonly depth: number }) {
  const translate = useTranslate();
  switch (node.kind) {
    case 'text':
      return <>{node.text}</>;
    case 'mark':
      return markElement(node.mark, <PreviewNodes nodes={node.children} depth={depth + 1} />);
    case 'break':
      // The space after the mark keeps the words on either side apart when the line is copied.
      return (
        <>
          <span className="rich-preview-break" role="img" aria-label={translate('ui.richPreview.lineBreak')}>
            <CornerIcon size={10} />
          </span>{' '}
        </>
      );
    case 'image':
      return (
        <span className="rich-preview-image" role="img" aria-label={node.alt === '' ? translate('ui.richPreview.image') : node.alt}>
          <ElementImageIcon size={12} />
        </span>
      );
    case 'chip':
      return <span className="rich-preview-chip">{node.name}</span>;
    default: {
      const exhaustive: never = node;
      return exhaustive;
    }
  }
}

// Each mark is one fixed element. A link is a styled span: the preview never navigates.
function markElement(mark: PreviewMark, children: ReactNode) {
  switch (mark) {
    case 'italic':
      return <em className="rich-preview-italic">{children}</em>;
    case 'bold':
      return <strong className="rich-preview-bold">{children}</strong>;
    case 'underline':
      return <u className="rich-preview-underline">{children}</u>;
    case 'strike':
      return <s className="rich-preview-strike">{children}</s>;
    case 'code':
      return <code className="rich-preview-code">{children}</code>;
    case 'sup':
      return <sup className="rich-preview-sup">{children}</sup>;
    case 'sub':
      return <sub className="rich-preview-sub">{children}</sub>;
    case 'link':
      return <span className="rich-preview-link">{children}</span>;
    default: {
      const exhaustive: never = mark;
      return exhaustive;
    }
  }
}

// A copy from the preview is its words alone: the styling a browser would carry as HTML is left behind.
function copyPlain(event: ClipboardEvent<HTMLSpanElement>): void {
  const selection = window.getSelection();
  if (selection === null) {
    return;
  }
  const words = selection.toString();
  if (words === '') {
    return;
  }
  event.preventDefault();
  event.clipboardData.setData('text/plain', words);
}

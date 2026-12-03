import type { TextareaHTMLAttributes } from 'react';
interface AutoTextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'title'> {
  readonly minRows?: number;
  /** The tallest it grows; longer text scrolls inside it. */
  readonly heightPxMax?: number;
}
import { useLayoutEffect, useRef } from 'react';
import { assert } from '../../shared/core/assert';

// A long value (a sermon transcript) would otherwise push every field after it
// off screen; past this height the text scrolls inside the field instead.
const HEIGHT_PX_MAX = 360;

// Textarea that grows and shrinks to fit its content, up to a height past
// which it scrolls. One row unless asked for more: a field is as tall as its text. Height tracks the value on every change (and on width
// changes via ResizeObserver, since wrapping depends on width).
export default function AutoTextarea({ value, minRows: rowsMin = 1, heightPxMax = HEIGHT_PX_MAX, style, ...props }: AutoTextareaProps) {
  assert(Number.isFinite(heightPxMax), 'A textarea height bound is a number');
  assert(heightPxMax > 0, 'A textarea height bound is positive');
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => fitTextarea(ref.current ?? undefined, heightPxMax), [value, heightPxMax]);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') {
      return;
    }
    const ro = new ResizeObserver(() => fitTextarea(element, heightPxMax));
    ro.observe(element);
    // A web font that finishes loading after the first fit re-wraps the text at the same width, which the observer
    // never sees: the field kept its old height and cut the last line in half (the Page settings description).
    const refit = () => fitTextarea(element, heightPxMax);
    const fonts = typeof document === 'undefined' ? undefined : document.fonts;
    fonts?.addEventListener('loadingdone', refit);
    void fonts?.ready.then(refit);
    return () => {
      ro.disconnect();
      fonts?.removeEventListener('loadingdone', refit);
    };
  }, [heightPxMax]);

  return <textarea ref={ref} rows={rowsMin} value={value} style={{ overflowX: 'hidden', resize: 'none', scrollbarGutter: 'stable', ...style }} {...props} />;
}

// The height its text needs, up to the bound; past it, a scrollbar. The field keeps a stable scrollbar gutter (style above), so
// the bar appearing when the text crosses the bound never narrows the text and re-wraps it.
function fitTextarea(element: HTMLTextAreaElement | undefined, heightPxMax: number): void {
  if (element === undefined) {
    return;
  }
  element.style.height = 'auto';
  // +2 accounts for the 1px top/bottom borders (border-box sizing).
  const fullPx = element.scrollHeight + 2;
  element.style.height = Math.min(fullPx, heightPxMax) + 'px';
  // Owned here, not in the style prop, so a re-render never resets it.
  element.style.overflowY = fullPx > heightPxMax ? 'auto' : 'hidden';
}

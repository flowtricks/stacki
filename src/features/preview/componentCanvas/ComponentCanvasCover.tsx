// The cover over the canvas while a component canvas is on its way: frame-shaped placeholders from the menu press until
// the canvas page has drawn (componentCanvasSession.ts canvasDrawing), so the press answers in the same frame however
// long the dev server takes to render a component it has not compiled yet (docs/ui-loading.md). Never a word or a
// spinner; an open that fails says so in a toast and takes the cover away.
import { useSyncExternalStore } from 'react';
import { Skeleton } from '../../../ui/Skeleton';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { canvasDrawing, subscribeCanvasDrawing } from './componentCanvasSession';
import './componentCanvasCover.css';

/** The placeholder frames' widths in pixels: a row of frames of the sizes a component's variants usually take. */
const FRAME_WIDTHS_PX = [168, 120, 72, 72, 72] as const;

export function ComponentCanvasCover() {
  const translate = useTranslate();
  const shown = useSyncExternalStore(subscribeCanvasDrawing, canvasDrawing);
  if (!shown) {
    return undefined;
  }
  return (
    <div className="component-canvas-cover" data-testid="component-canvas-cover" role="status" aria-busy="true">
      <span className="ui-skeleton-status">{translate('ui.loading')}</span>
      <div className="component-canvas-cover-row">
        {FRAME_WIDTHS_PX.map((width, index) => (
          <div key={index} className="component-canvas-cover-frame">
            <Skeleton width={`${String(Math.floor(width / 2))}px`} height="10px" />
            <Skeleton width={`${String(width)}px`} height="72px" radius="6px" />
          </div>
        ))}
      </div>
    </div>
  );
}

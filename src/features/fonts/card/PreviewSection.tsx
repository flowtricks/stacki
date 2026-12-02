// The sample line of an opened card: the person's own text, typed straight into a line drawn in the font itself
// (one field, not a field and a copy of it), and a size slider. The text and size are kept per project and
// shared by every card and the "not set up" rows, so the fonts can be compared on the same words. The size
// slider is the app's own DragSlider (the Style panel's and the column guide's), not the browser's range input:
// the same thin track, thumb and keys (arrows, Shift ×10, Home and End) everywhere.
import { useState } from 'react';
import { assert } from '../../../../shared/core/assert';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import DragSlider from '../../../ui/DragSlider';
import { SAMPLE_CHARS_MAX, SAMPLE_SIZE } from '../fontsMemory';
import type { CardContext } from './cardContext';

export function SampleLine({
  context,
  stack,
  size,
}: {
  readonly context: CardContext;
  readonly stack: string;
  /** A row's smaller line; the card's line follows the size slider. */
  readonly size: number | undefined;
}) {
  const translate = useTranslate();
  return (
    <input
      type="text"
      className="fonts-sample-line"
      aria-label={translate('fonts.card.sampleLabel')}
      value={context.sampleText}
      maxLength={SAMPLE_CHARS_MAX}
      placeholder={translate('fonts.card.samplePlaceholder')}
      spellCheck={false}
      data-sample-text=""
      style={{ fontFamily: stack, fontSize: `${String(size ?? context.sampleSize)}px` }}
      onChange={(event) => context.setSampleText(event.target.value)}
    />
  );
}

export function PreviewSection({ context, stack }: { readonly context: CardContext; readonly stack: string }) {
  const translate = useTranslate();
  // The readout and the line follow the thumb every frame while a drag is live; the shared size is kept on commit.
  const [live, setLive] = useState<number | undefined>(undefined);
  const size = live ?? context.sampleSize;
  assert(size >= SAMPLE_SIZE.min, 'The sample size is within its slider');
  assert(size <= SAMPLE_SIZE.max, 'The sample size is within its slider');
  return (
    <div className="fonts-preview" data-section="preview">
      <SampleLine context={context} stack={stack} size={size} />
      <div className="fonts-size">
        <span className="fonts-size-label" data-size-readout="">
          {translate('fonts.card.size', { size })}
        </span>
        <DragSlider
          value={context.sampleSize}
          min={SAMPLE_SIZE.min}
          max={SAMPLE_SIZE.max}
          step={1}
          ariaLabel={translate('fonts.card.sizeLabel')}
          className="fonts-size-slider"
          onPreview={setLive}
          onInput={setLive}
          onCommit={(next) => {
            setLive(undefined);
            context.setSampleSize(next);
          }}
        />
      </div>
    </div>
  );
}

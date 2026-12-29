import React, { useEffect, useRef, useState } from 'react';
import { CloseIcon } from '../../ui/Icons';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { PREVIEW_HEIGHT_LIMITS, PREVIEW_WIDTH_LIMITS, parsePreviewHeight, parsePreviewWidth } from './previewViewport';

export interface PreviewSizeControlsProps {
  readonly width: number;
  /** The height the page is drawn at: the chosen one, or the one that fills the window. */
  readonly height: number;
  /** The height the person chose; undefined while the canvas fills the window. */
  readonly chosenHeight: number | undefined;
  readonly scale: number;
  readonly onWidth: (width: number) => void;
  /** A chosen height, or undefined to fill the window again. Absent where the height is not the person's to choose. */
  readonly onHeight: ((height: number | undefined) => void) | undefined;
  readonly onFit: () => void;
}

export function PreviewSizeControls({ width, height, chosenHeight, scale, onWidth, onHeight, onFit }: PreviewSizeControlsProps) {
  const translate = useTranslate();
  const commitWidth = (draft: string): number | undefined => {
    const value = parsePreviewWidth(draft);
    if (value !== undefined) {
      onWidth(value);
    }
    return value;
  };
  return (
    <div className="preview-size-controls">
      {/* Width before height in every language, as the readout on the canvas and screen sizes everywhere are written. */}
      <span className="preview-size-fields" dir="ltr">
        <SizeField
          value={width}
          className="preview-width-field"
          label={translate('preview.size.width')}
          tooltip={translate('preview.size.widthTip')}
          hint={translate('preview.size.widthHint', { minimum: PREVIEW_WIDTH_LIMITS.minimum, maximum: PREVIEW_WIDTH_LIMITS.maximum })}
          commit={commitWidth}
        />
        {onHeight === undefined ? (
          <span>px</span> // One number on its own does not read as a size.
        ) : (
          <>
            <span aria-hidden="true">×</span>
            <HeightField height={height} chosenHeight={chosenHeight} onHeight={onHeight} />
          </>
        )}
      </span>
      <output aria-label={translate('preview.size.scale')} data-tooltip={translate('preview.size.scaleTip')}>
        {Math.round(scale * 100)}%
      </output>
      <button type="button" className="preview-fit" data-tooltip={translate('preview.size.fitTip')} onClick={onFit}>
        {translate('preview.canvas.fit')}
      </button>
    </div>
  );
}

// The height in use: dimmed while it is the window's own, on a filled chip with a button to give it up once chosen. The
// height follows the person into every project, so one set long ago has to be seen, and undone, from the bar alone.
function HeightField({
  height,
  chosenHeight,
  onHeight,
}: Pick<PreviewSizeControlsProps, 'height' | 'chosenHeight'> & { readonly onHeight: (height: number | undefined) => void }) {
  const translate = useTranslate();
  const commit = (draft: string): number | undefined => {
    const value = parsePreviewHeight(draft);
    // An emptied field gives the choice up; any other unusable entry is dropped.
    if (value !== undefined || draft.trim() === '') {
      onHeight(value);
    }
    return value;
  };
  const fill = translate('preview.size.heightClear');
  return (
    <span className={`preview-height ${chosenHeight === undefined ? 'is-auto' : 'is-chosen'}`}>
      <SizeField
        value={height}
        className="preview-height-field"
        label={translate('preview.size.height')}
        tooltip={translate('preview.size.heightTip')}
        hint={translate('preview.size.heightHint', { minimum: PREVIEW_HEIGHT_LIMITS.minimum, maximum: PREVIEW_HEIGHT_LIMITS.maximum })}
        commit={commit}
      />
      {chosenHeight !== undefined && (
        <button type="button" className="preview-height-clear" aria-label={fill} data-tooltip={fill} onClick={() => onHeight(undefined)}>
          <CloseIcon size={10} />
        </button>
      )}
    </span>
  );
}

interface SizeFieldProps {
  readonly value: number;
  readonly className: string;
  readonly label: string;
  readonly tooltip: string;
  readonly hint: string;
  /** Applies an edit and answers the size it asked for; undefined for none, and the field shows the drawn size again. */
  readonly commit: (draft: string) => number | undefined;
}

function SizeField({ value, className, label, tooltip, hint, commit }: SizeFieldProps) {
  const [draft, setDraft] = useState(String(Math.round(value)));
  // Whether the person has typed since the field last showed the canvas size. Asking for a width takes the
  // canvas off Desktop or a breakpoint, so leaving a field that was only looked at must ask for nothing.
  const edited = useRef(false);
  const revert = (): void => {
    edited.current = false;
    setDraft(String(Math.round(value)));
  };
  useEffect(revert, [value]);
  const commitEdit = (): void => {
    if (!edited.current) {
      return;
    }
    edited.current = false;
    // Always written back: an entry equal to the drawn size (`0900` for 900) changes no value to redraw the field with.
    setDraft(String(Math.round(commit(draft) ?? value)));
  };
  return (
    <label className={className} data-tooltip={tooltip}>
      <input
        type="text"
        inputMode="numeric"
        aria-label={label}
        maxLength={4}
        value={draft}
        onChange={(event) => {
          edited.current = true;
          setDraft(event.currentTarget.value);
        }}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={commitEdit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            revert();
          }
        }}
        aria-description={hint}
      />
    </label>
  );
}

import React, { useEffect, useRef, useState } from 'react';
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
  /** A chosen height, or undefined to fill the window again. */
  readonly onHeight: (height: number | undefined) => void;
  readonly onFit: () => void;
}

export function PreviewSizeControls({ width, height, chosenHeight, scale, onWidth, onHeight, onFit }: PreviewSizeControlsProps) {
  const translate = useTranslate();
  const commitWidth = (draft: string): SizeCommit => {
    const value = parsePreviewWidth(draft);
    if (value === undefined) {
      return 'refused';
    }
    onWidth(value);
    return 'taken';
  };
  const commitHeight = (draft: string): SizeCommit => {
    const value = parsePreviewHeight(draft);
    // An emptied field gives the choice up; any other unusable entry is dropped.
    if (value === undefined && draft.trim() !== '') {
      return 'refused';
    }
    onHeight(value);
    // Clearing a height that was never chosen changes nothing, so the field must be put back by hand.
    return value === undefined ? 'refused' : 'taken';
  };
  return (
    <div className="preview-size-controls">
      <SizeField
        value={width}
        className="preview-width-field"
        label={translate('preview.size.width')}
        tooltip={translate('preview.size.widthTip')}
        hint={translate('preview.size.widthHint', { minimum: PREVIEW_WIDTH_LIMITS.minimum, maximum: PREVIEW_WIDTH_LIMITS.maximum })}
        commit={commitWidth}
      />
      <span aria-hidden="true">×</span>
      <SizeField
        value={height}
        className={`preview-height-field ${chosenHeight === undefined ? 'is-auto' : ''}`}
        label={translate('preview.size.height')}
        tooltip={translate('preview.size.heightTip')}
        hint={translate('preview.size.heightHint', { minimum: PREVIEW_HEIGHT_LIMITS.minimum, maximum: PREVIEW_HEIGHT_LIMITS.maximum })}
        commit={commitHeight}
      />
      <output aria-label={translate('preview.size.scale')} data-tooltip={translate('preview.size.scaleTip')}>
        {Math.round(scale * 100)}%
      </output>
      <button type="button" data-tooltip={translate('preview.size.fitTip')} onClick={onFit}>
        {translate('preview.canvas.fit')}
      </button>
    </div>
  );
}

/** Whether an edit became the canvas's size; a refused one puts the drawn size back in the field. */
type SizeCommit = 'taken' | 'refused';

interface SizeFieldProps {
  readonly value: number;
  readonly className: string;
  readonly label: string;
  readonly tooltip: string;
  readonly hint: string;
  readonly commit: (draft: string) => SizeCommit;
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
    if (commit(draft) === 'refused') {
      revert();
    }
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
      <span>px</span>
    </label>
  );
}

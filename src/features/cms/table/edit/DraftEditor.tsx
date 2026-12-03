// The field's own editor for one cell (a picture, a reference, tags, a date, a colour, rich text with its toolbar),
// holding a draft. With a mouse it opens in a panel over the cell, with no backdrop, as Airtable's expanded cell
// editors do: a press elsewhere or Done saves the draft, Cmd/Ctrl+Enter saves, Escape drops it. With a finger it
// rises as a sheet from the bottom, above the keyboard: Done saves, closing it drops the draft.
//
// Why a draft: the item editor's fields save as they change, which would make Escape unable to put a value back
// and would write a half-typed value. Here the field edits a copy; the copy is written once, as one change.
import { useRef, useState, type ReactNode } from 'react';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import { AnchoredPanel } from '../AnchoredPanel';
import { FieldSheet } from '../FieldSheet';
import type { DraftFinish } from '../useTableGrid';

/** Wide enough for a picture picker or a rich text toolbar on one line. */
const WIDTH_PX_MIN = 380;

export function DraftEditor(props: {
  readonly anchor: HTMLElement | undefined;
  readonly coarse: boolean;
  readonly title: string;
  readonly subtitle: string | undefined;
  readonly initial: unknown;
  readonly render: (value: unknown, onChange: (value: unknown) => void) => ReactNode;
  readonly onFinish: (finish: DraftFinish) => void;
}) {
  const translate = useTranslate();
  const [draft, setDraft] = useState<unknown>(props.initial);
  // The latest draft, read when the panel closes: a close can come in the same frame as the last change.
  const latest = useRef<unknown>(props.initial);
  const done = useRef(false);
  const change = (value: unknown) => {
    latest.current = value;
    setDraft(value);
  };
  const finish = (result: DraftFinish) => {
    if (done.current) {
      return;
    }
    done.current = true;
    props.onFinish(result);
  };
  const save = () => finish({ kind: 'save', value: latest.current, then: 'stay' });
  const body = props.render(draft, change);
  if (props.coarse) {
    return (
      <FieldSheet
        title={props.title}
        subtitle={props.subtitle}
        onClose={() => finish({ kind: 'cancel' })}
        footer={(close) => (
          <button
            type="button"
            className="primary"
            onClick={() => {
              save();
              close();
            }}
          >
            {translate('cms.settings.done')}
          </button>
        )}
      >
        {body}
      </FieldSheet>
    );
  }
  return (
    <AnchoredPanel
      anchor={props.anchor}
      placement="over"
      label={props.title}
      className="cms-grid-draft"
      widthPxMin={WIDTH_PX_MIN}
      onClose={save}
      onEscape={() => finish({ kind: 'cancel' })}
    >
      <div
        className="cms-grid-draft-body"
        onKeyDown={(event) => {
          // Keys inside the editor are the editor's; the grid behind it hears none of them.
          event.stopPropagation();
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            save();
          }
        }}
        onCopy={(event) => event.stopPropagation()}
        onPaste={(event) => event.stopPropagation()}
      >
        {body}
      </div>
      <div className="cms-grid-draft-foot">
        <button type="button" className="primary" onClick={save} data-tooltip={translate('cmsGrid.edit.doneHint')}>
          {translate('cms.settings.done')}
        </button>
      </div>
    </AnchoredPanel>
  );
}

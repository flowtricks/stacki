// The Fields panel, as Airtable's "Hide fields" reads: every field with a switch to show or hide it, in the order the
// table shows them, dragged by its handle to a new place (or moved with Alt and the up and down arrows), found with a
// search, and all hidden or shown at once. The title field is always shown and always first, so it has no switch.
// Moving a field here and dragging its header in the table change the same view.
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import { foldForSearch } from '../../../../ui/Dropdown';
import { DragIcon, PinIcon, SearchIcon } from '../../../../ui/Icons';
import { Switch } from '../../../../ui/Switch';
import type { CmsView } from '../../../../../shared/properties/cmsViews';
import type { TableColumn } from '../tableTypes';
import { dropTarget, movedField, orderedFields, withHidden } from './viewModel';

export function FieldsPanel(props: {
  readonly view: CmsView;
  /** Every column, the title first. */
  readonly columns: readonly TableColumn[];
  readonly onChange: (view: CmsView) => void;
}) {
  const translate = useTranslate();
  const [query, setQuery] = useState('');
  const { view } = props;
  const [title, ...rest] = props.columns;
  const pinned = new Set(view.pinned);
  // The panel lists fields as the table draws them: pinned first, then the rest, in the view's order.
  const ordered = orderedFields(rest, view.order);
  const fields = [...ordered.filter((column) => pinned.has(column.key)), ...ordered.filter((column) => !pinned.has(column.key))];
  const keys = fields.map((column) => column.key);
  const hidden = new Set(view.hidden);
  const words = foldForSearch(query.trim());
  const matches = (column: TableColumn) => words === '' || foldForSearch(column.label).includes(words);
  const move = (key: string, index: number) => props.onChange(movedField(view, keys, dropTarget(keys, pinned, { key, index })));
  const drag = useListDrag(keys, move);
  return (
    <div className="cms-grid-panel-body is-fields">
      <label className="cms-grid-panel-search">
        <SearchIcon size={12} />
        <input
          value={query}
          placeholder={translate('cmsGrid.fields.find')}
          aria-label={translate('cmsGrid.fields.find')}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className="cms-grid-fields" ref={drag.list} role="list">
        {title !== undefined && matches(title) && (
          <div className="cms-grid-field-row is-title" role="listitem" data-tooltip={translate('cmsGrid.fields.titleAlways')}>
            <span className="cms-grid-field-handle is-fixed" aria-hidden="true">
              <PinIcon size={12} />
            </span>
            <span className="cms-grid-field-icon">{title.icon}</span>
            <span className="cms-grid-field-label">{title.label}</span>
          </div>
        )}
        {fields.map((column, index) =>
          matches(column) ? (
            <div
              key={column.key}
              role="listitem"
              data-field={column.key}
              className={`cms-grid-field-row${drag.over === index ? ' is-drop-before' : ''}${drag.over === fields.length && index === fields.length - 1 ? ' is-drop-after' : ''}${drag.dragging === column.key ? ' is-dragging' : ''}`}
            >
              <button
                type="button"
                className="ghost cms-grid-field-handle"
                data-tooltip={translate('cmsGrid.fields.dragHint')}
                aria-label={translate('cmsGrid.fields.moveNamed', { field: column.label })}
                onPointerDown={(event) => drag.start(event, column.key)}
                onKeyDown={(event) => {
                  if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                    event.preventDefault();
                    move(column.key, event.key === 'ArrowUp' ? Math.max(0, index - 1) : index + 1);
                  }
                }}
              >
                <DragIcon size={12} />
              </button>
              <span className="cms-grid-field-icon">{column.icon}</span>
              <span className="cms-grid-field-label">{column.label}</span>
              {pinned.has(column.key) && (
                <span className="cms-grid-field-pin" data-tooltip={translate('cmsGrid.header.pinned')} aria-label={translate('cmsGrid.header.pinned')}>
                  <PinIcon size={12} />
                </span>
              )}
              <Switch
                label={translate('cmsGrid.fields.showNamed', { field: column.label })}
                checked={!hidden.has(column.key)}
                onToggle={() => props.onChange(withHidden(view, column.key, { hidden: !hidden.has(column.key) }))}
              />
            </div>
          ) : undefined,
        )}
      </div>
      <div className="cms-grid-panel-foot">
        <button type="button" className="ghost" onClick={() => props.onChange({ ...view, hidden: keys })}>
          {translate('cmsGrid.fields.hideAll')}
        </button>
        <button type="button" className="ghost" onClick={() => props.onChange({ ...view, hidden: [] })}>
          {translate('cmsGrid.fields.showAll')}
        </button>
      </div>
    </div>
  );
}

// A row dragged by its handle: the drop place follows the pointer over the rows, drawn as a fill between two rows,
// and the move happens once, on release. A finger drags the handle the same way (it takes no scroll).
function useListDrag(keys: readonly string[], move: (key: string, index: number) => void) {
  const list = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<string | undefined>(undefined);
  const [over, setOver] = useState<number | undefined>(undefined);
  const start = (event: ReactPointerEvent<HTMLButtonElement>, key: string) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    setDragging(key);
    let place: number | undefined;
    const follow = (moveEvent: PointerEvent) => {
      place = placeAt(list.current ?? undefined, keys, moveEvent.clientY);
      setOver(place);
    };
    const end = (endEvent: PointerEvent) => {
      handle.removeEventListener('pointermove', follow);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      setDragging(undefined);
      setOver(undefined);
      if (endEvent.type === 'pointerup' && place !== undefined) {
        const from = keys.indexOf(key);
        // Places are counted with the dragged row still in the list; the move counts without it.
        move(key, place > from ? place - 1 : place);
      }
    };
    handle.addEventListener('pointermove', follow);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };
  return { list, dragging, over, start };
}

/** The place (0 before the first row, keys.length after the last) the pointer is over. */
function placeAt(list: HTMLElement | undefined, keys: readonly string[], clientY: number): number {
  if (list === undefined) {
    return 0;
  }
  for (let index = 0; index < keys.length; index++) {
    const row = list.querySelector<HTMLElement>(`[data-field="${CSS.escape(keys[index] ?? '')}"]`);
    if (row !== null) {
      const box = row.getBoundingClientRect();
      if (clientY < box.top + box.height / 2) {
        return index;
      }
    }
  }
  return keys.length;
}

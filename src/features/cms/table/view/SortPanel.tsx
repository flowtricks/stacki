// The Sort panel: sorts applied in turn, each a field and a direction worded for the field's kind (A to Z, 1 to 9,
// oldest first). A sort is added, changed, dragged by its handle to a new turn (a filled bar shows where it lands, as
// the Fields panel's does) and removed here; the header menu's A to Z sets one.
import { CMS_VIEWS_LIMITS, type CmsView, type CmsViewDirection, type CmsViewSort } from '../../../../../shared/properties/cmsViews';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import Dropdown from '../../../../ui/Dropdown';
import { CloseIcon, DragIcon, PlusIcon } from '../../../../ui/Icons';
import type { TableColumn } from '../tableTypes';
import { directionLabel } from './viewLabels';
import { fieldOptions } from './fieldOptions';
import { useListDrag } from './useListDrag';

export function SortPanel(props: { readonly view: CmsView; readonly columns: readonly TableColumn[]; readonly onChange: (view: CmsView) => void }) {
  const translate = useTranslate();
  const { view, columns } = props;
  const kindOf = (key: string) => columns.find((column) => column.key === key)?.kind ?? 'text';
  const setSorts = (sorts: readonly CmsViewSort[]) => props.onChange({ ...view, sorts });
  const unused = columns.find((column) => !view.sorts.some((sort) => sort.field === column.key));
  // Rows are named by their turn: a sort's field can change under the drag, its place cannot.
  const keys = view.sorts.map((_, index) => String(index));
  const drag = useListDrag(keys, (key, index) => setSorts(moved(view.sorts, Number(key), index)));
  return (
    <div className="cms-grid-panel-body">
      <div className="cms-grid-panel-heading">{translate('cmsGrid.sort.title')}</div>
      {view.sorts.length === 0 && <div className="cms-grid-panel-empty">{translate('cmsGrid.sort.none')}</div>}
      <div className="cms-grid-sorts" ref={drag.list} role="list">
        {view.sorts.map((sort, index) => (
          <div
            className={`cms-grid-panel-row cms-grid-field-row is-sort${drag.over === index ? ' is-drop-before' : ''}${drag.over === view.sorts.length && index === view.sorts.length - 1 ? ' is-drop-after' : ''}${drag.dragging === String(index) ? ' is-dragging' : ''}`}
            key={`${sort.field}:${index}`}
            role="listitem"
            data-field={String(index)}
          >
            <button
              type="button"
              className="ghost cms-grid-field-handle"
              data-tip={translate('cmsGrid.fields.dragHint')}
              aria-label={translate('cmsGrid.sort.title')}
              disabled={view.sorts.length < 2}
              onPointerDown={(event) => drag.start(event, String(index))}
              onKeyDown={(event) => {
                if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                  event.preventDefault();
                  setSorts(moved(view.sorts, index, event.key === 'ArrowUp' ? Math.max(0, index - 1) : index + 1));
                }
              }}
            >
              <DragIcon size={12} />
            </button>
            <Dropdown<string>
              className="cms-grid-field-dropdown"
              ariaLabel={translate('cmsGrid.field')}
              searchable={columns.length > 8}
              value={sort.field}
              options={fieldOptions(columns)}
              onChange={(field) => setSorts(view.sorts.map((entry, at) => (at === index ? { ...entry, field } : entry)))}
            />
            <Dropdown<CmsViewDirection>
              className="cms-grid-direction-dropdown"
              ariaLabel={translate('cmsGrid.sort.direction')}
              value={sort.direction}
              options={(['ascending', 'descending'] as const).map((direction) => ({
                value: direction,
                label: directionLabel(kindOf(sort.field), direction, translate),
              }))}
              onChange={(direction) => setSorts(view.sorts.map((entry, at) => (at === index ? { ...entry, direction } : entry)))}
            />
            <span className="cms-grid-panel-actions">
              <button
                type="button"
                className="ghost cms-grid-icon-button"
                data-tip={translate('cmsGrid.remove')}
                aria-label={translate('cmsGrid.remove')}
                onClick={() => setSorts(view.sorts.filter((_, at) => at !== index))}
              >
                <CloseIcon size={12} />
              </button>
            </span>
          </div>
        ))}
      </div>
      <button
        type="button"
        className="ghost cms-grid-add"
        disabled={unused === undefined || view.sorts.length >= CMS_VIEWS_LIMITS.sortsMax}
        onClick={() => {
          if (unused !== undefined) {
            setSorts([...view.sorts, { field: unused.key, direction: 'ascending' }]);
          }
        }}
      >
        <PlusIcon size={12} />
        {translate('cmsGrid.sort.add')}
      </button>
    </div>
  );
}

/** The list with the entry at `from` moved to `to` (counted without it), the others keeping their order. */
export function moved<T>(list: readonly T[], from: number, to: number): readonly T[] {
  const entry = list[from];
  if (entry === undefined) {
    return list;
  }
  const rest = list.filter((_, index) => index !== from);
  const at = Math.min(Math.max(0, to), rest.length);
  return [...rest.slice(0, at), entry, ...rest.slice(at)];
}

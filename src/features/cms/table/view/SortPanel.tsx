// The Sort panel: sorts applied in turn, each a field and a direction worded for the field's kind (A to Z, 1 to 9,
// oldest first). A sort is added, changed, dragged to a new place by its grip (the shared insertion line shows where it
// lands; from the keyboard the grip lifts it and the arrow keys move it, ReorderGrip.tsx) and removed here; the header
// menu's A to Z sets one.
import { CMS_VIEWS_LIMITS, type CmsView, type CmsViewDirection, type CmsViewSort } from '../../../../../shared/properties/cmsViews';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import Dropdown from '../../../../ui/Dropdown';
import { CloseIcon, PlusIcon } from '../../../../ui/Icons';
import type { TableColumn } from '../tableTypes';
import { directionLabel } from './viewLabels';
import ReorderGrip from '../../../../ui/ReorderGrip';
import useListReorder from '../../../../ui/useListReorder';
import { assert } from '../../../../../shared/core/assert';
import { fieldOptions } from './fieldOptions';

export function SortPanel(props: { readonly view: CmsView; readonly columns: readonly TableColumn[]; readonly onChange: (view: CmsView) => void }) {
  const translate = useTranslate();
  const { view, columns } = props;
  const kindOf = (key: string) => columns.find((column) => column.key === key)?.kind ?? 'text';
  const setSorts = (sorts: readonly CmsViewSort[]) => props.onChange({ ...view, sorts });
  const unused = columns.find((column) => !view.sorts.some((sort) => sort.field === column.key));
  const move = (source: number, gap: number): void => setSorts(movedTo(view.sorts, source, gap));
  const reorder = useListReorder({ count: view.sorts.length, onMove: move });
  return (
    <div className="cms-grid-panel-body">
      <div className="cms-grid-panel-heading">{translate('cmsGrid.sort.title')}</div>
      {view.sorts.length === 0 && <div className="cms-grid-panel-empty">{translate('cmsGrid.sort.none')}</div>}
      {view.sorts.map((sort, index) => (
        <div className={`cms-grid-panel-row ${reorder.rowClass(index)}`} key={`${sort.field}:${index}`} {...reorder.rowProps(index)}>
          <ReorderGrip
            className="cms-grid-sort-grip"
            label={columns.find((column) => column.key === sort.field)?.label ?? sort.field}
            index={index}
            count={view.sorts.length}
            disabled={false}
            onMove={move}
          />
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

/** The list with the entry at `source` moved into gap `gap` (0 before the first, `list.length` after the last). */
export function movedTo<T>(list: readonly T[], source: number, gap: number): readonly T[] {
  assert(list.length <= CMS_VIEWS_LIMITS.sortsMax, 'movedTo: the sorts are bounded');
  assert(source >= 0, 'movedTo: the source is in the list');
  assert(source < list.length, 'movedTo: the source is in the list');
  assert(gap >= 0, 'movedTo: the gap is in the list');
  assert(gap <= list.length, 'movedTo: the gap is in the list');
  const target = gap > source ? gap - 1 : gap;
  if (target === source) {
    return list;
  }
  const next = list.filter((_, index) => index !== source);
  const moved = list[source];
  assert(moved !== undefined, 'movedTo: the moved entry exists');
  return [...next.slice(0, target), moved, ...next.slice(target)];
}

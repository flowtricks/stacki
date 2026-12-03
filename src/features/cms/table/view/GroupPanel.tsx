// The Group panel: one field to gather rows under, and the order its groups come in. Each group gets a heading with
// its value and how many rows it holds, and folds open and shut (a viewer's own choice, not saved with the view).
import type { CmsView, CmsViewDirection } from '../../../../../shared/properties/cmsViews';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import Dropdown from '../../../../ui/Dropdown';
import { CloseIcon, PlusIcon } from '../../../../ui/Icons';
import type { TableColumn } from '../tableTypes';
import { fieldOptions } from './fieldOptions';
import { directionLabel } from './viewLabels';

export function GroupPanel(props: { readonly view: CmsView; readonly columns: readonly TableColumn[]; readonly onChange: (view: CmsView) => void }) {
  const translate = useTranslate();
  const { view, columns } = props;
  const group = view.group;
  const kind = columns.find((column) => column.key === group?.field)?.kind ?? 'text';
  return (
    <div className="cms-grid-panel-body">
      <div className="cms-grid-panel-heading">{translate('cmsGrid.group.title')}</div>
      {group === undefined ? (
        <button
          type="button"
          className="ghost cms-grid-add"
          disabled={columns.length === 0}
          onClick={() => {
            const column = columns[0];
            if (column !== undefined) {
              props.onChange({ ...view, group: { field: column.key, direction: 'ascending' } });
            }
          }}
        >
          <PlusIcon size={12} />
          {translate('cmsGrid.group.add')}
        </button>
      ) : (
        <div className="cms-grid-panel-row">
          <Dropdown<string>
            className="cms-grid-field-dropdown"
            ariaLabel={translate('cmsGrid.field')}
            searchable={columns.length > 8}
            value={group.field}
            options={fieldOptions(columns)}
            onChange={(field) => props.onChange({ ...view, group: { ...group, field } })}
          />
          <Dropdown<CmsViewDirection>
            className="cms-grid-direction-dropdown"
            ariaLabel={translate('cmsGrid.sort.direction')}
            value={group.direction}
            options={(['ascending', 'descending'] as const).map((direction) => ({ value: direction, label: directionLabel(kind, direction, translate) }))}
            onChange={(direction) => props.onChange({ ...view, group: { ...group, direction } })}
          />
          <button
            type="button"
            className="ghost cms-grid-icon-button"
            data-tooltip={translate('cmsGrid.remove')}
            aria-label={translate('cmsGrid.remove')}
            onClick={() => props.onChange({ ...view, group: undefined })}
          >
            <CloseIcon size={12} />
          </button>
        </div>
      )}
    </div>
  );
}

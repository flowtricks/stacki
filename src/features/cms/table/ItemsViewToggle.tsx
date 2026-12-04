// The switch between a collection's list beside one item, and its table.
// Icons only, with their names for screen readers and as tooltips, so it fits a
// narrow header; its tips hang below it, clear of the window's bar above the header; the choice is remembered for this viewer (viewPreference.ts).
import SegmentedControl from '../../../ui/SegmentedControl';
import { ListViewIcon, TableViewIcon } from '../../../ui/Icons';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { setItemsView, useItemsView, type CmsItemsView } from './viewPreference';

export function ItemsViewToggle() {
  const translate = useTranslate();
  const view = useItemsView();
  const list = translate('cms.table.viewList');
  const table = translate('cms.table.viewTable');
  return (
    <SegmentedControl<CmsItemsView>
      className="cms-items-view-toggle"
      widthMode="hug"
      tooltipSide="below"
      ariaLabel={translate('cms.table.view')}
      value={view}
      onChange={setItemsView}
      options={[
        { value: 'list', label: <ListViewIcon size={14} />, ariaLabel: list, tooltip: list },
        { value: 'table', label: <TableViewIcon size={14} />, ariaLabel: table, tooltip: table },
      ]}
    />
  );
}

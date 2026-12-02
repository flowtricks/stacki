// A column's menu, as Airtable's field header menu: sort this way or that, filter or group by the field, pin or
// unpin it, move it left or right, fit its width to its values, hide it. Every row changes the same view the view bar
// changes. The title column offers only what applies to it: it is always first, shown and pinned.
import { useTranslate } from '../../../lib/i18n/useTranslate';
import Menu, { type MenuEntry } from '../../../ui/Menu';
import { ChevronLeftIcon, ChevronRightIcon, ExpandVerticalIcon, FilterIcon, HideIcon, PinIcon, SortIcon } from '../../../ui/Icons';
import type { TableColumn } from './tableTypes';
import { directionLabel } from './view/viewLabels';
import { GroupIcon } from './view/viewIcons';

export interface HeaderActions {
  readonly sort: (key: string, direction: 'ascending' | 'descending') => void;
  readonly filter: (key: string) => void;
  readonly group: (key: string) => void;
  readonly hide: (key: string) => void;
  readonly pin: (key: string, how: { readonly pinned: boolean }) => void;
  readonly move: (key: string, direction: 'left' | 'right') => void;
  readonly fit: (key: string) => void;
}

export function HeaderMenu(props: {
  readonly anchor: HTMLElement;
  readonly column: TableColumn;
  readonly index: number;
  readonly count: number;
  readonly pinned: boolean;
  readonly actions: HeaderActions;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const { column, actions } = props;
  const title = props.index === 0;
  const key = column.key;
  const entries: MenuEntry[] = [
    {
      kind: 'item',
      id: 'sort-up',
      icon: <SortIcon size={12} />,
      label: directionLabel(column.kind, 'ascending', translate),
      onSelect: () => actions.sort(key, 'ascending'),
    },
    {
      kind: 'item',
      id: 'sort-down',
      icon: <SortIcon size={12} />,
      label: directionLabel(column.kind, 'descending', translate),
      onSelect: () => actions.sort(key, 'descending'),
    },
    { kind: 'divider', id: 'divider-view' },
    { kind: 'item', id: 'filter', icon: <FilterIcon size={12} />, label: translate('cmsGrid.header.filter'), onSelect: () => actions.filter(key) },
    { kind: 'item', id: 'group', icon: <GroupIcon size={12} />, label: translate('cmsGrid.header.group'), onSelect: () => actions.group(key) },
    { kind: 'divider', id: 'divider-layout' },
    { kind: 'item', id: 'fit', icon: <ExpandVerticalIcon size={12} />, label: translate('cmsGrid.header.fit'), onSelect: () => actions.fit(key) },
  ];
  if (!title) {
    entries.push(
      {
        kind: 'item',
        id: 'pin',
        icon: <PinIcon size={12} />,
        label: translate(props.pinned ? 'cmsGrid.header.unpin' : 'cmsGrid.header.pin'),
        onSelect: () => actions.pin(key, { pinned: !props.pinned }),
      },
      {
        kind: 'item',
        id: 'move-left',
        icon: <ChevronLeftIcon size={12} />,
        label: translate('cmsGrid.header.moveLeft'),
        shortcut: '⌥←',
        disabled: props.index <= 1,
        onSelect: () => actions.move(key, 'left'),
      },
      {
        kind: 'item',
        id: 'move-right',
        icon: <ChevronRightIcon size={12} />,
        label: translate('cmsGrid.header.moveRight'),
        shortcut: '⌥→',
        disabled: props.index >= props.count - 1,
        onSelect: () => actions.move(key, 'right'),
      },
      { kind: 'divider', id: 'divider-hide' },
      { kind: 'item', id: 'hide', icon: <HideIcon size={12} />, label: translate('cmsGrid.header.hide'), onSelect: () => actions.hide(key) },
    );
  }
  return <Menu open={true} anchor={props.anchor} entries={entries} label={translate('cmsGrid.header.menu', { field: column.label })} onClose={props.onClose} />;
}

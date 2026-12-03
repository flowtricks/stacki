// The view bar above the grid, as Airtable's: the view's name (switch, add, rename, duplicate, delete), then Fields,
// Filter, Group, Sort and Row height, each opening its panel below its button. A button that is doing something says
// so with a fill and a count ("Filtered by 2"). Changes show at once; while the view differs from the saved one, Save
// and Revert appear. In a narrow table the buttons keep their icons and lose their words (cmsTable.css).
import { useState, type ReactNode } from 'react';
import { CMS_VIEW_ROW_HEIGHTS, type CmsView, type CmsViewRowHeight } from '../../../../../shared/properties/cmsViews';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import type { Translator } from '../../../../lib/i18n/localeContext';
import Menu from '../../../../ui/Menu';
import { ChevronDownIcon, ExpandVerticalIcon, FilterIcon, HelpCircleIcon, HideIcon, SortIcon, TableViewIcon } from '../../../../ui/Icons';
import { AnchoredPanel } from '../AnchoredPanel';
import type { TableColumn } from '../tableTypes';
import { FieldsPanel } from './FieldsPanel';
import { FilterPanel } from './FilterPanel';
import { GroupPanel } from './GroupPanel';
import { SortPanel } from './SortPanel';
import type { TableViewState } from './useTableView';
import { activeConditions } from './viewFilter';
import { FieldsIcon, GroupIcon } from './viewIcons';
import { ViewSwitcher } from './ViewSwitcher';

export type ViewPanel = 'views' | 'fields' | 'filter' | 'group' | 'sort';

export function ViewBar(props: {
  readonly state: TableViewState;
  /** Every column, the title first. */
  readonly columns: readonly TableColumn[];
  readonly panel: ViewPanel | undefined;
  readonly onPanel: (panel: ViewPanel | undefined) => void;
  /** Items whose values are read, where a source reads them one by one. */
  readonly readCount: { readonly read: number; readonly total: number } | undefined;
}) {
  const translate = useTranslate();
  const { state, columns } = props;
  const { view } = state;
  const [anchors] = useState(() => new Map<ViewPanel | 'height', HTMLElement>());
  const [heightOpen, setHeightOpen] = useState(false);
  const change = (next: CmsView) => state.change(() => next);
  const byKey = new Map(columns.map((column) => [column.key, column]));
  const filters = activeConditions(view.filter, byKey).length;
  const hidden = view.hidden.length;
  const button = (panel: ViewPanel, icon: ReactNode, label: string, state: { readonly on: boolean }) => (
    <button
      type="button"
      ref={(element) => {
        if (element !== null) {
          anchors.set(panel, element);
        }
      }}
      className={`ghost cms-grid-bar-button${state.on ? ' is-on' : ''}${props.panel === panel ? ' is-open' : ''}`}
      aria-expanded={props.panel === panel}
      aria-haspopup="dialog"
      data-tooltip={label}
      aria-label={label}
      onClick={() => props.onPanel(props.panel === panel ? undefined : panel)}
    >
      {icon}
      <span className="cms-grid-bar-label">{label}</span>
    </button>
  );
  const panelLabel = (panel: ViewPanel) => barLabel(panel, translate, { filters, hidden, sorts: view.sorts.length, grouped: view.group !== undefined });
  const partial = props.readCount !== undefined && props.readCount.read < props.readCount.total;
  return (
    <div className="cms-grid-bar" role="toolbar" aria-label={translate('cmsGrid.bar.label')}>
      <button
        type="button"
        ref={(element) => {
          if (element !== null) {
            anchors.set('views', element);
          }
        }}
        className={`ghost cms-grid-bar-button cms-grid-view-button${props.panel === 'views' ? ' is-open' : ''}`}
        aria-expanded={props.panel === 'views'}
        aria-haspopup="dialog"
        data-tooltip={translate('cmsGrid.view.title')}
        onClick={() => props.onPanel(props.panel === 'views' ? undefined : 'views')}
      >
        <TableViewIcon size={12} />
        <span className="cms-grid-view-current">{view.name}</span>
        <ChevronDownIcon size={11} />
      </button>
      <span className="cms-grid-bar-gap" aria-hidden="true" />
      {button('fields', hidden > 0 ? <HideIcon size={12} /> : <FieldsIcon size={12} />, panelLabel('fields'), { on: hidden > 0 })}
      {button('filter', <FilterIcon size={12} />, panelLabel('filter'), { on: filters > 0 })}
      {button('group', <GroupIcon size={12} />, panelLabel('group'), { on: view.group !== undefined })}
      {button('sort', <SortIcon size={12} />, panelLabel('sort'), { on: view.sorts.length > 0 })}
      <button
        type="button"
        ref={(element) => {
          if (element !== null) {
            anchors.set('height', element);
          }
        }}
        className="ghost cms-grid-bar-button"
        data-tooltip={translate('cmsGrid.height.title')}
        aria-label={translate('cmsGrid.height.title')}
        aria-haspopup="menu"
        onClick={() => setHeightOpen((open) => !open)}
      >
        <ExpandVerticalIcon size={12} />
        <span className="cms-grid-bar-label">{translate('cmsGrid.height.title')}</span>
      </button>
      {partial && props.readCount !== undefined && (
        <span
          className="cms-grid-bar-partial"
          role="img"
          tabIndex={0}
          aria-label={translate('cmsGrid.bar.partial', { read: props.readCount.read, total: props.readCount.total })}
          data-tooltip={translate('cmsGrid.bar.partial', { read: props.readCount.read, total: props.readCount.total })}
        >
          <HelpCircleIcon size={12} />
        </span>
      )}
      {state.dirty && (
        <span className="cms-grid-unsaved" data-tooltip={state.blocked === undefined ? translate('cmsGrid.view.unsavedHint') : state.blocked}>
          <span className="cms-grid-unsaved-dot" aria-hidden="true" />
          <button type="button" className="ghost" onClick={state.revert}>
            {translate('cmsGrid.view.revert')}
          </button>
          <button type="button" className="primary" disabled={state.blocked !== undefined} onClick={state.save}>
            {translate('cmsGrid.view.save')}
          </button>
        </span>
      )}
      <Menu
        open={heightOpen}
        anchor={anchors.get('height')}
        label={translate('cmsGrid.height.title')}
        onClose={() => setHeightOpen(false)}
        entries={CMS_VIEW_ROW_HEIGHTS.map((height) => ({
          kind: 'item' as const,
          id: height,
          label: heightLabel(height, translate),
          checked: view.rowHeight === height,
          onSelect: () => change({ ...view, rowHeight: height }),
        }))}
      />
      {props.panel !== undefined && (
        <AnchoredPanel
          anchor={anchors.get(props.panel)}
          placement="below"
          label={panelLabel(props.panel)}
          className={`is-${props.panel}`}
          widthPxMin={props.panel === 'filter' ? 520 : 300}
          onClose={() => props.onPanel(undefined)}
        >
          {props.panel === 'views' && <ViewSwitcher state={state} onDone={() => props.onPanel(undefined)} />}
          {props.panel === 'fields' && <FieldsPanel view={view} columns={columns} onChange={change} />}
          {props.panel === 'filter' && <FilterPanel view={view} columns={columns} onChange={change} />}
          {props.panel === 'group' && <GroupPanel view={view} columns={columns} onChange={change} />}
          {props.panel === 'sort' && <SortPanel view={view} columns={columns} onChange={change} />}
        </AnchoredPanel>
      )}
    </div>
  );
}

function barLabel(
  panel: ViewPanel,
  translate: Translator,
  counts: { readonly filters: number; readonly hidden: number; readonly sorts: number; readonly grouped: boolean },
): string {
  switch (panel) {
    case 'views':
      return translate('cmsGrid.view.title');
    case 'fields':
      return counts.hidden > 0 ? translate('cmsGrid.fields.hiddenCount', { count: counts.hidden }) : translate('cmsGrid.fields.title');
    case 'filter':
      return counts.filters > 0 ? translate('cmsGrid.filter.count', { count: counts.filters }) : translate('cmsGrid.filter.title');
    case 'group':
      return counts.grouped ? translate('cmsGrid.group.on') : translate('cmsGrid.group.title');
    case 'sort':
      return counts.sorts > 0 ? translate('cmsGrid.sort.count', { count: counts.sorts }) : translate('cmsGrid.sort.title');
    default: {
      const exhaustive: never = panel;
      return exhaustive;
    }
  }
}

function heightLabel(height: CmsViewRowHeight, translate: Translator): string {
  switch (height) {
    case 'short':
      return translate('cmsGrid.height.short');
    case 'medium':
      return translate('cmsGrid.height.medium');
    case 'tall':
      return translate('cmsGrid.height.tall');
    default: {
      const exhaustive: never = height;
      return exhaustive;
    }
  }
}

// The Assets panel's controls for how it looks at the project: the By folder / All assets toggle under the
// heading, the All assets grid's type filter in the footer, and the heading's "⋯" menu, which holds the panel's
// own window control (fill the editor, or return to the side panel) the way the AI panel's menu does.
//
// Each choice applies in the frame it is made; remembering it per project is the caller's
// (assetScopePreferences.ts, src/lib/panelExpansion.ts). Labels are words, explanations are tooltips.
import type { ReactNode } from 'react';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import type { PanelExpansion } from '../../lib/panelExpansion';
import Menu, { useMenuTrigger, type MenuEntry } from '../../ui/Menu';
import SegmentedControl from '../../ui/SegmentedControl';
import { FilterIcon, FolderIcon, GridViewIcon, LayoutIcon, MoreIcon } from '../../ui/Icons';
import { ASSET_KIND_FILTERS, type AssetKindFilter } from './assetKinds';
import type { AssetScope } from './assetScopePreferences';
import './assetScope.css';

/** By folder, or every asset in one grid. */
export function AssetScopeToggle({ scope, onChange }: { readonly scope: AssetScope; readonly onChange: (scope: AssetScope) => void }) {
  const translate = useTranslate();
  return (
    <div className="asset-scope">
      <SegmentedControl<AssetScope>
        ariaLabel={translate('assets.scope.label')}
        value={scope}
        onChange={onChange}
        options={[
          {
            value: 'folders',
            label: <ScopeLabel icon={<FolderIcon size={12} />} text={translate('assets.scope.folders')} />,
            tooltip: translate('assets.scope.foldersTitle'),
          },
          {
            value: 'all',
            label: <ScopeLabel icon={<GridViewIcon size={12} />} text={translate('assets.scope.all')} />,
            tooltip: translate('assets.scope.allTitle'),
          },
        ]}
      />
    </div>
  );
}

function ScopeLabel({ icon, text }: { readonly icon: ReactNode; readonly text: string }) {
  return (
    <span className="asset-scope-label">
      {icon}
      <span>{text}</span>
    </span>
  );
}

/** The footer's type filter: a funnel that opens the kinds, the chosen one checked at the row's end. */
export function AssetKindFilterButton({ kind, onChange }: { readonly kind: AssetKindFilter; readonly onChange: (kind: AssetKindFilter) => void }) {
  const translate = useTranslate();
  const menu = useMenuTrigger();
  const label = translate('assets.filter.label', { kind: kindText(kind, translate) });
  return (
    <>
      <button
        ref={menu.ref}
        type="button"
        className={`ghost asset-footer-filter ${kind === 'all' ? '' : 'is-active'}`}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={menu.toggle}
      >
        <FilterIcon size={14} />
        {kind !== 'all' && <span className="asset-footer-filter-label">{kindText(kind, translate)}</span>}
      </button>
      <Menu
        open={menu.open}
        anchor={menu.anchor}
        label={translate('assets.filter.menu')}
        placement="above-end"
        entries={menu.open ? kindEntries(kind, translate, onChange) : []}
        onClose={menu.close}
      />
    </>
  );
}

export function kindEntries(kind: AssetKindFilter, translate: Translator, onChange: (kind: AssetKindFilter) => void): readonly MenuEntry[] {
  return ASSET_KIND_FILTERS.map((filter): MenuEntry => ({
    kind: 'item',
    id: `kind-${filter}`,
    label: kindText(filter, translate),
    checked: filter === kind,
    onSelect: () => onChange(filter),
  }));
}

/** The heading's "⋯": the panel's window control, when the host has one. Nothing where it has none (Studio, a pick). */
export function AssetPanelMenu({ expansion }: { readonly expansion: PanelExpansion | undefined }) {
  const translate = useTranslate();
  const menu = useMenuTrigger();
  if (expansion === undefined) {
    return undefined;
  }
  const entries: readonly MenuEntry[] = [
    {
      kind: 'item',
      id: 'expand-panel',
      label: translate(expansion.expanded ? 'ui.panelExpansion.collapse' : 'ui.panelExpansion.expand'),
      icon: <LayoutIcon size={14} />,
      onSelect: expansion.onToggle,
    },
  ];
  return (
    <>
      <button
        ref={menu.ref}
        type="button"
        className="ghost asset-panel-more"
        aria-label={translate('assets.header.more')}
        title={translate('assets.header.more')}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={menu.toggle}
      >
        <MoreIcon size={14} />
      </button>
      <Menu
        open={menu.open}
        anchor={menu.anchor}
        label={translate('assets.header.more')}
        placement="below-end"
        entries={menu.open ? entries : []}
        onClose={menu.close}
      />
    </>
  );
}

function kindText(kind: AssetKindFilter, translate: Translator): string {
  switch (kind) {
    case 'all':
      return translate('assets.filter.all');
    case 'image':
      return translate('assets.filter.image');
    case 'vector':
      return translate('assets.filter.vector');
    case 'video':
      return translate('assets.filter.video');
    case 'audio':
      return translate('assets.filter.audio');
    case 'font':
      return translate('assets.filter.font');
    case 'document':
      return translate('assets.filter.document');
    case 'other':
      return translate('assets.filter.other');
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

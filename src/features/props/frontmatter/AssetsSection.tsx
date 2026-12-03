// The Assets section: every image, video, font or document the frontmatter imports, with its thumbnail, its binding,
// its file and how often the page reads it. A click on the row, or Switch asset… on an image, opens the Assets panel to
// choose the replacement (assetSwitch.ts); Switch rewrites only the path (in the alias style the import already uses),
// so every read stays valid. Rename renames every read; Delete asks first and lists what reads it.
import { useState } from 'react';
import type { FrontmatterInventory, ManagedImport } from '../../../../shared/engine/frontmatterManager/managerTypes';
import { bareSpec } from '../../../../shared/engine/frontmatterManager/importGroup';
import { uniqueBindingName, takenNames } from '../../../../shared/engine/frontmatterManager/bindingNames';
import { FRONTMATTER_MANAGER_LIMITS } from '../../../../shared/engine/frontmatterManager/managerLimits';
import { requestAsset, useAssetPickReplacing } from '../../../ui/assetPick';
import { mediaKindFor } from '../../../ui/AssetThumb';
import { AssetManagerIcon, ExternalIcon, PencilIcon, ReplaceIcon, TrashIcon } from '../../../ui/Icons';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import AssetPreview from './AssetPreview';
import ManagedRow from './ManagedRow';
import ManagedSection from './ManagedSection';
import { applyOperation, deleteImport, importable, moveImportRow, refOf, specInStyle, type Acting } from './importOperations';
import type { FrontmatterManagerHost } from './managerHost';
import { rowUsage } from './rowUsage';
import { assetSwitchRequest, type AssetSwitchOrigin } from './assetSwitch';

export default function AssetsSection({
  host,
  inventory,
  rows,
}: {
  readonly host: FrontmatterManagerHost;
  readonly inventory: FrontmatterInventory;
  readonly rows: readonly ManagedImport[];
}) {
  const translate = useTranslate();
  const acting: Acting = { host, inventory, translate };
  const [renaming, setRenaming] = useState<string | undefined>(undefined);
  const editable = host.apply !== undefined && inventory.valid;
  // The row whose asset the Assets panel is choosing a replacement for, marked until the pick ends.
  const replacing = useAssetPickReplacing();
  const switchAsset = async (entry: ManagedImport, origin: AssetSwitchOrigin): Promise<void> => {
    // The panel opens in the asset's own folder, which the resolved project path names; the spec is the fallback.
    const resolved = host.resolve === undefined ? undefined : await host.resolve(entry.spec);
    const request = assetSwitchRequest({
      mediaKind: mediaKindFor(bareSpec(entry.spec)),
      current: resolved ?? entry.spec,
      origin,
      replacing: entry.bindings[0]?.local ?? bareSpec(entry.spec).split('/').pop() ?? entry.spec,
      onPick: (picked) => {
        if (!importable(acting, picked)) {
          return;
        }
        void specInStyle(acting, picked, entry).then((spec) => {
          if (spec !== undefined) {
            applyOperation(acting, { kind: 'switch-source', entry: refOf(entry), spec });
          }
        });
      },
    });
    requestAsset(request);
  };
  const addAsset = (): void => {
    requestAsset({
      mediaKind: 'asset',
      current: '',
      presentation: 'overlay',
      onPick: (picked) => {
        if (!importable(acting, picked)) {
          return;
        }
        void specInStyle(acting, picked, rows[rows.length - 1]).then((spec) => {
          if (spec !== undefined) {
            const binding = uniqueBindingName(picked, { taken: takenNames(inventory), pascal: false });
            applyOperation(acting, { kind: 'add-import', entry: { spec, binding, group: 'asset' } });
          }
        });
      },
    });
  };
  // Open file, in the row's menu: the file itself, in the app's own opener. A click on the row chooses a replacement instead.
  const openFile = (entry: ManagedImport): void => {
    const { resolve, openFile: open } = host;
    if (resolve !== undefined && open !== undefined) {
      void resolve(entry.spec).then((path) => path !== undefined && open(path));
    }
  };
  return (
    <ManagedSection
      id="frontmatter-assets"
      title={translate('frontmatter.section.assets')}
      icon={<AssetManagerIcon size={12} />}
      rows={rows}
      shownMax={FRONTMATTER_MANAGER_LIMITS.thumbnailsVisibleMax}
      omitted={0}
      openAtFirst={true}
      onMove={editable && rows.length > 1 ? (source, target) => moveImportRow(acting, rows, { source, target }) : undefined}
      add={editable ? { label: translate('frontmatter.add.asset'), onAdd: addAsset } : undefined}
      renderRow={(entry, index, reorder) => {
        const binding = entry.bindings[0];
        const name = binding?.local ?? entry.spec;
        return (
          <ManagedRow
            key={`${entry.order}:${entry.spec}`}
            leading={<AssetPreview spec={entry.spec} host={host} />}
            name={name}
            selected={replacing === name}
            detail={bareSpec(entry.spec).split('/').pop()}
            usage={rowUsage(inventory, binding === undefined ? [] : [binding.local], { translate, instances: false })}
            reorder={reorder}
            onMove={(step) => moveImportRow(acting, rows, { source: index, target: step < 0 ? index - 1 : index + 2 })}
            onOpen={editable ? () => void switchAsset(entry, 'row') : undefined}
            onDelete={editable ? () => void deleteImport(acting, entry) : undefined}
            onRename={editable && binding !== undefined ? (to) => applyOperation(acting, { kind: 'rename', from: binding.local, to }) : undefined}
            renaming={renaming === name}
            onRenameDone={() => setRenaming(undefined)}
            actions={[
              editable &&
                binding !== undefined && { label: translate('frontmatter.rename'), icon: <PencilIcon size={13} />, onSelect: () => setRenaming(name) },
              editable && { label: translate('frontmatter.switch.asset'), icon: <ReplaceIcon size={13} />, onSelect: () => void switchAsset(entry, 'menu') },
              host.openFile !== undefined &&
                host.resolve !== undefined && { label: translate('frontmatter.open.file'), icon: <ExternalIcon size={13} />, onSelect: () => openFile(entry) },
              editable && {
                label: translate('frontmatter.remove'),
                icon: <TrashIcon size={13} />,
                danger: true,
                onSelect: () => void deleteImport(acting, entry),
              },
            ]}
          />
        );
      }}
    />
  );
}

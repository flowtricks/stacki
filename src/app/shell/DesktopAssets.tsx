// Desktop's side of the Assets panel (src/features/assets/): where it sits. Docked in the left panel, or, chosen with
// the header's expand icon, filling the editor over the canvas area (ExpandedPanelCover.tsx), where the grid gets the editor's
// width: more columns and larger thumbnails. The way back is the same icon ("Return to the side panel"),
// Escape, or the rail's Assets button.
//
// Expanding closes the left panel, so the cover is as wide as the editor gets; returning reopens the left panel on
// Assets at the width it had, which the left panel keeps (ResizablePanel). Whether Assets fills the editor is
// remembered per project (src/lib/panelExpansion.ts), so a project reopens the way it was left. One place at a
// time: while it covers the editor the left panel never also draws it, so two panels never answer the same keys.
import { useEffect } from 'react';
import AssetsPanel from '../../features/assets/AssetsPanel';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { setPanelExpanded, usePanelExpanded } from '../../lib/panelExpansion';
import { canPanel } from '../../lib/roleAccess';
import { useCurrentRole } from '../../lib/useCurrentRole';
import type { ShellView } from '../App';
import { ExpandedPanelCover } from './ExpandedPanelCover';

/** The docked panel, inside the left panel; nothing while it fills the editor. */
export function AssetsTab({ app }: { readonly app: ShellView }) {
  const projectPath = app.project.path;
  const expanded = usePanelExpanded('assets', projectPath);
  const { setLeftTab } = app;
  if (expanded) {
    return undefined;
  }
  return (
    <AssetsPanel
      project={app.project}
      showToast={app.showToast}
      onOpenFile={app.onOpenAssetFile}
      pick={app.assetPick}
      onPickCancel={() => app.endAssetPick(false)}
      onRecordUndo={app.pushCommand}
      expansion={{
        expanded: false,
        onToggle: () => {
          setPanelExpanded('assets', projectPath, { expanded: true });
          // The left panel gives the panel up and closes, so the canvas area it now covers is as wide as it gets.
          setLeftTab((tab) => (tab === 'assets' ? undefined : tab));
        },
      }}
    />
  );
}

/** The panel over the canvas area while it fills the editor; nothing otherwise, or for a role without it. */
export function AssetsCover({ app }: { readonly app: ShellView }) {
  const translate = useTranslate();
  const role = useCurrentRole();
  const projectPath = app.project.path;
  const expanded = usePanelExpanded('assets', projectPath) && canPanel(role, 'assets');
  const { leftTab, setLeftTab } = app;
  // Asking for the Assets panel while it fills the editor (a shortcut, a pick, a reopened project) finds it here:
  // the left panel closes rather than draw it a second time.
  useEffect(() => {
    if (expanded && leftTab === 'assets') {
      setLeftTab(undefined);
    }
  }, [expanded, leftTab, setLeftTab]);
  if (!expanded) {
    return undefined;
  }
  const collapse = (): void => {
    setPanelExpanded('assets', projectPath, { expanded: false });
    setLeftTab('assets');
  };
  return (
    <ExpandedPanelCover label={translate('assets.title')} onCollapse={collapse}>
      <AssetsPanel
        project={app.project}
        showToast={app.showToast}
        onOpenFile={app.onOpenAssetFile}
        pick={app.assetPick?.presentation === 'overlay' ? undefined : app.assetPick}
        onPickCancel={() => app.endAssetPick(false)}
        onRecordUndo={app.pushCommand}
        expansion={{ expanded: true, onToggle: collapse }}
      />
    </ExpandedPanelCover>
  );
}

/** The rail's Assets button while the panel fills the editor: lit, and a press closes it, wherever it shows. */
export function useAssetsRail(app: ShellView): { readonly expanded: boolean; readonly select: (id: string) => boolean } {
  const projectPath = app.project.path;
  const expanded = usePanelExpanded('assets', projectPath);
  return {
    expanded,
    select: (id) => {
      if (id !== 'assets' || !expanded) {
        return false;
      }
      setPanelExpanded('assets', projectPath, { expanded: false });
      return true;
    },
  };
}

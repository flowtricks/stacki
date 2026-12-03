// Desktop's side of the Assets panel (src/features/assets/): where it sits. Docked in the left panel, or, chosen with
// the header's expand icon, filling the editor over the canvas area (ExpandedPanelCover.tsx), where the grid gets the editor's
// width: more columns and larger thumbnails. The way back is the same icon ("Return to the side panel"),
// Escape, or the rail's Assets button.
//
// Expanded, Assets is still the open panel (the shell's `leftTab` stays "assets"): the left panel steps aside, so the
// cover is as wide as the editor gets, and returning draws the left panel on Assets at the width it kept
// (ResizablePanel). The expansion belongs to the panel, so it shows only while Assets is the open panel: opening any
// other panel (the rail, its shortcut, a link, a collection opened from elsewhere) shows that panel's own layout, and
// opening Assets again finds it expanded. Whether Assets fills the editor is remembered per project
// (src/lib/panelExpansion.ts), so a project reopened on Assets shows it the way it was left. One place at a time:
// while it covers the editor the left panel never also draws it, so two panels never answer the same keys.
import AssetsPanel from '../../features/assets/AssetsPanel';
import { assert } from '../../../shared/core/assert';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { setPanelExpanded, usePanelExpanded, type ExpandablePanel } from '../../lib/panelExpansion';
import { canPanel } from '../../lib/roleAccess';
import { useCurrentRole } from '../../lib/useCurrentRole';
import type { ShellView } from '../App';
import { ExpandedPanelCover } from './ExpandedPanelCover';

/**
 * The panel that fills the editor: the open panel, when it is expanded and the role has it; otherwise none. The
 * shell reads it once, and both the left panel (which steps aside) and the cover (which shows) follow the answer, so
 * a panel the person left expanded can never cover another one.
 */
export function useFillingPanel(app: ShellView, activeTab: string | undefined): ExpandablePanel | undefined {
  const role = useCurrentRole();
  const assetsExpanded = usePanelExpanded('assets', app.project.path);
  if (activeTab !== 'assets') {
    return undefined;
  }
  if (assetsExpanded && canPanel(role, 'assets')) {
    return 'assets';
  }
  return undefined;
}

/** The docked panel, inside the left panel; nothing while it fills the editor. */
export function AssetsTab({ app }: { readonly app: ShellView }) {
  const projectPath = app.project.path;
  const expanded = usePanelExpanded('assets', projectPath);
  if (expanded) {
    // The shell does not draw the left panel while Assets fills the editor; this keeps one place even if it did.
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
        // Assets stays the open panel; the shell sees it expanded and gives it the editor (useFillingPanel).
        onToggle: () => setPanelExpanded('assets', projectPath, { expanded: true }),
      }}
    />
  );
}

/** The panel over the canvas area while it fills the editor (`filling`, from useFillingPanel); nothing otherwise. */
export function AssetsCover({ app, filling }: { readonly app: ShellView; readonly filling: ExpandablePanel | undefined }) {
  const translate = useTranslate();
  const projectPath = app.project.path;
  const { setLeftTab } = app;
  if (filling !== 'assets') {
    return undefined;
  }
  assert(app.leftTab === 'assets', 'Assets fills the editor only while it is the open panel');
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

/**
 * The rail's Assets button while the panel fills the editor: a press returns it to the side panel rather than closing
 * it. From any other panel the press opens Assets the ordinary way, and it shows expanded if it was left so.
 */
export function useAssetsRail(app: ShellView): { readonly select: (id: string) => boolean } {
  const projectPath = app.project.path;
  const expanded = usePanelExpanded('assets', projectPath);
  const { leftTab } = app;
  return {
    select: (id) => {
      if (id !== 'assets') {
        return false;
      }
      if (leftTab !== 'assets') {
        return false;
      }
      if (!expanded) {
        return false;
      }
      setPanelExpanded('assets', projectPath, { expanded: false });
      return true;
    },
  };
}

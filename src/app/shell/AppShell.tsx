import { ErrorToast } from '../../ui/ErrorToast';
import { ChipKindBody } from '../../ui/chipKind/ChipKinds';
import { useCodeIntel } from '../../features/codeIntel/useCodeIntel';
import { PREVIEW_SHORTCUT, railShortcutLabel } from '../railShortcuts';
import { FilesTab, useGitChangesHost } from './DesktopFiles';
import { revealInFiles } from '../../features/files/fileEditorControl';
import { FilesKeeper } from '../../features/files/FilesKeeper';
import { DesktopPageSettings } from './PageSettingsDesktop';
import { CanvasTextFormatBar } from './CanvasTextFormatBar';
import { CanvasTextSourceCue } from './CanvasTextSourceCue';
import { ResizablePanel } from './ResizablePanel';
import { desktopElementActions } from './desktopElementActions';
import { DefaultsCanvasBar } from '../../features/componentDefaults/DefaultsCanvasBar';
import { desktopDefaultsHost, relativeComponentPath } from '../../features/componentDefaults/defaultsHost';
import { FieldEditingContext, type FieldEditingHost } from '../../features/componentProperties/PropertyEditingSettings';
import { editingOffered, withEditingFieldMoved, withFieldEditing } from '../../../shared/properties/componentDefaults';
import { useDesktopComponentCanvas } from '../state/useDesktopComponentCanvas';
import {
  ComponentCanvasContext,
  frameSettingsShown,
  useComponentCanvas,
  usePageHeight,
  type ComponentCanvasControl,
} from '../../features/preview/componentCanvas/componentCanvasSession';
import { ComponentCanvasFramePopup } from '../../features/preview/componentCanvas/ComponentCanvasFramePopup';
import { canvasNavigatorView } from './canvasFrameSettings';
import { ComponentCanvasBack, ComponentCanvasZoom } from '../../features/preview/componentCanvas/ComponentCanvasControls';
import { DesktopPublishButton } from './DesktopPublishButton';
import { ToastStack } from '../../features/notifications/ToastStack';
import { ProjectFolderDrop } from './ProjectFolderDrop';
// The app's frame: the welcome view, the shell and its overlays, the title
// bar with its URL group and actions, and the left panel with each of its
// tabs (App.tsx).

import { useComponentManagement } from './useComponentManagement';
import ComponentPropertiesPanel from '../../features/componentProperties/ComponentPropertiesPanel';
import PagesPanel from '../../features/pages/PagesPanel';
import { usePageBulkRemoveHost } from './pageBulkRemoveDesktop';
import { ConnectSanity } from '../../features/cmsConnections/ConnectSanity';
import { prewarmSanitySite } from '../../features/cms/sanitySite/sanitySiteCache';
import PalettePanel from '../../features/palette/PalettePanel';
import AddElementsPanel from '../../features/palette/AddElementsPanel';
import { navigatorShown, useElementDragNavigator } from '../state/elementDragNavigator';
import { useComponentRoleRules } from '../roles/componentRoleRules';
import StructurePanel from '../../features/structure/StructurePanel';
import PanelBoundary from '../../ui/PanelBoundary';
import GitChip from '../../features/git/GitChip';
import { CopyOpenLinkMenu } from '../../features/deepLink/CopyOpenLinkMenu';
import { GitSessionDialogs } from '../../features/git/GitSessionDialogs';
import { DesktopGitContext, TitleBarPull, useDesktopGit, useDesktopGitControls, useCommitReminderText } from './DesktopGitPull';
import HistoryPanel from '../../features/history/HistoryPanel';
import { ConfirmHost, confirmDialog } from '../../ui/ConfirmDialog';
import { UpdatePopupHost } from '../../features/update/UpdatePopup';
import LeftRail from '../LeftRail';
import PageSwitcher from '../../features/pages/PageSwitcher';
import DynamicPicker from '../DynamicPicker';
import { DesktopInsertSearch } from './DesktopInsertSearch';
import AssetsPanel from '../../features/assets/AssetsPanel';
import { AssetsCover, AssetsTab, useAssetsRail, useFillingPanel } from './DesktopAssets';
import TerminalDock from '../../features/terminal/TerminalDock';
import { cleanError, cleanErrorKeepingReference } from '../../lib/cleanError';
import { translateErrorText } from '../../lib/i18n/translateErrorText';
import { historyFileLabel } from '../../features/history/historyModel';
import { discardFileChanges, restoreFileFromCommit, type RestoreFileHost } from '../../features/git/restoreFileFlow';
import { PlayIcon, RefreshIcon, ExternalIcon, ChevronLeftIcon, ElementComponentIcon, TerminalIcon } from '../../ui/Icons';
import { openAppSettings } from '../settings/LazySettings';
import { AssetPickOverlay } from '../../ui/AssetPickOverlay';
import type { HistoryCommit, HistoryCommitFile } from '../../features/history/historyBridge';
import { currentDesktopPlatform, shortcutLabel } from '../../lib/shortcutLabel';
import { useDelayedTooltip } from '../../ui/delayedTooltip';
import FittedTooltip from '../../ui/FittedTooltip';
import { type LeftTab } from '../appTypes';
import type { CodeReveal, SourceRange } from '../../features/code/codePanelModel';
import { openExternalURL, restoreProjectVersion } from '../../ipc/appBridge';
import { PhonePreviewButton } from '../../features/preview/phone/PhonePreviewMenu';
import type { ComponentProps, ReactNode } from 'react';
import { memoPanel } from '../../lib/memoPanel';
import { useSameValue } from '../../lib/sameValue';
import { sameShownTree } from '../../editor/shownTree';
import { assert } from '../../../shared/core/assert';
import { parseExplorerPath, type ExplorerPath } from '../../../shared/ipc/fileExplorer';
import { FileChangePanelPortal } from '../../features/files/FileChangePanel';
import { useFileChanges } from '../../features/files/useFileChanges';
import type { Translator } from '../../lib/i18n/localeContext';
import { CmsPanel, VariablesPanel, CodePanel, SelectorsPanel, ProjectSettingsPanel, SanitySiteBrowser, SanitySiteRow, preloadPanels } from '../appPanels';
import { canvasPageOf, findEditorNodeById } from '../../editor/pageState';
import { parsePseudoLayerTarget } from '../../../shared/page/pseudoElements';
import { projectRelative, type VariablePlace } from '../../editor/variablePlace';
import { prewarmKeepList, prewarmSelectorReport } from '../../features/selectors/selectorsBridge';
import { prewarmInstructionsListing } from '../../features/instructions/instructionsListingCache';
import { prewarmSecretsListing } from '../../features/projectSettings/secretsCache';
import { prewarmProjectRoles } from '../roles/rolesCache';
import { prewarmInstalledApps } from '../../features/apps/installedAppsCache';
import { prewarmPageOrder } from '../../features/pages/pageOrderPersistence';
import { useCallback, useEffect, useMemo } from 'react';
import { rootSwatchScope, SwatchScopeContext } from '../../features/style/model/computedColor';
import { useSharedVars } from '../../features/style/sharedVars';
import { PreviewModeStage } from '../../features/preview/SizedFrame';
import { PreviewModeFrame } from './PreviewModeFrame';
import { PreviewCover } from '../../features/preview/PreviewCover';
import { ServerStatusDot } from '../../features/preview/server/ServerStatusDot';
import { previewReloadAsked, useSupervision } from '../../features/preview/previewSupervisorBus';
import { usePreviewSizing } from '../../features/preview/usePreviewSizing';
import { useProjectBreakpoints } from '../../ipc/useProjectBreakpoints';
import { prefetchLater, prefetchPanels, prefetchTimeline } from './panelPrefetch';
import { useLiveInsertables } from './useLiveInsertables';
import { CanvasPane, CanvasCovers, OldVersionCover, RightPanel, CodeWindowHost, ConflictNotice, BusyOverlay, pickPseudo } from './AppPanes';
import { selectedPseudo } from '../model/selectionStructure';
import { templateCodeOwnerOf } from '../../editor/templateCodeRow';
import type { ShellView } from '../App';
import { useCurrentRole } from '../../lib/useCurrentRole';
import { usePasteImportHost } from '../../ui/pasteImportSlot';
import { canPanel, canRailTab } from '../../lib/roleAccess';
import { requestSettingsSection } from '../../lib/settingsSections';
import { setFontsOpener, setSiteFontReader } from '../../lib/siteFonts';
import { desktopSiteFonts } from '../../ipc/fontsBridge';
import { can } from '../../../shared/properties/projectRoles';
import { ViewAsChip } from '../roles/ViewAsChip';
import { AppsTab, DesktopAppsHost } from './DesktopApps';
import { AuditsHost, AuditsTab } from './DesktopAudits';
import { AiCover, AiHost, AiTab, useAiAvailable, useAiRailButton } from './DesktopAi';
import { addCodeToChat } from './aiAddToChat';
import { PinsHost } from './DesktopPins';
import { selectFromPanel } from './panelSelection';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { SettingsButton } from './WelcomeView';
import { SettingsBackScope } from '../SettingsBackScope';
import { PageLoadLine } from '../../features/preview/PageLoadLine';
import { useCodeChips } from '../../features/style/codeChips/CodeChips';
import { RenderProbe } from '../../lib/renderTrace';
import { DesignModeHost } from '../designMode/DesignModeHost'; // Design mode (experimental): docs/design-mode/REMOVE.md

// The editor around an open project.
export function AppShell({ app }: { readonly app: ShellView }) {
  const translate = useTranslate();
  const projectPath = app.project.path;
  // The style selectors check reads every project file and installed package;
  // done once in the background, opening its panel shows a finished report.
  useEffect(() => prewarmSelectorReport(projectPath), [projectPath]);
  // The style panel's font picker lists astro.config's fonts and offers "Add a font" (src/lib/siteFonts.ts).
  const { setLeftTab } = app;
  useEffect(() => {
    setSiteFontReader(desktopSiteFonts);
    setFontsOpener(() => {
      requestSettingsSection('fonts');
      setLeftTab('projectSettings');
    });
    return () => {
      setSiteFontReader(undefined);
      setFontsOpener(undefined);
    };
  }, [setLeftTab]);
  // The other panels' chunks and first reads, so each opens on its content the first time.
  useEffect(() => prefetchPanels({ projectPath, preloadChunks: preloadPanels, hostReads: desktopPanelReads(projectPath) }), [projectPath]);
  // Whether the site already uses Sanity, so the CMS panel's first open draws its Sanity row in its first frame.
  useEffect(() => prefetchLater(() => prewarmSanitySiteChunks(projectPath)), [projectPath]);
  const gitRepository = app.gitInfo?.isRepo ? app.gitInfo : undefined;
  const gitBranch = gitRepository?.branch;
  const gitHead = gitRepository?.head;
  const gitTracked = gitRepository !== undefined;
  useEffect(() => (gitTracked ? prefetchTimeline(projectPath, gitBranch, gitHead) : undefined), [projectPath, gitTracked, gitBranch, gitHead]);
  // A panel the role hides closes, including one open when "View as" switched roles.
  const role = useCurrentRole();
  // Where a rich text paste's images go: the open project, for a role that may add assets and change images.
  usePasteImportHost(can(role, 'panel:assets') && !role.editorOff.has('images') ? projectPath : undefined);
  const leftTab = app.leftTab !== undefined && canRailTab(role, app.leftTab) ? app.leftTab : undefined;
  const aiButton = useAiRailButton(app);
  // The open panel when it fills the editor (DesktopAssets.tsx): the left panel steps aside and its cover shows. Only
  // the open panel can, so one left expanded never covers another; its rail button stays lit, and a press docks it.
  const filling = useFillingPanel(app, leftTab);
  const assetsRail = useAssetsRail(app);
  // The component canvas (useDesktopComponentCanvas.ts): the title bar, the Components panel and the right panel read it.
  const componentCanvas = useDesktopComponentCanvas(app);
  // The window's one git session: the title bar's pull button, ⌥⇧G and the Git panel share it (DesktopGitPull.tsx).
  const git = useDesktopGit(app, componentCanvas);
  return (
    // Every purple chip in the window shows its value's kind, read in the selection's data scope.
    <ChipKindBody
      context={app.bindContext || undefined}
      site={{ projectPath, filePath: app.editStack[app.editStack.length - 1]?.path || app.currentPage?.path || undefined }}
    >
      <DesktopGitContext.Provider value={git}>
        <ComponentCanvasContext.Provider value={componentCanvas}>
          <div className="app" data-component-canvas={componentCanvas.state.kind === 'idle' ? undefined : ''}>
            {app.propertySave.phase === 'saving' && (
              <div className="property-saving-overlay" role="status">
                {translate('shell.saving.properties')}
              </div>
            )}
            <RenderProbe name="TitleBar">
              <TitleBar app={app} />
            </RenderProbe>
            <DefaultsCanvasBar canvas={app.defaultsCanvas} />
            <div className="main">
              <LeftRail
                active={leftTab === 'ai' ? undefined : leftTab}
                componentOpen={app.componentPropertiesOpen}
                projectPath={projectPath}
                onSelect={(id) => {
                  if (!assetsRail.select(id)) {
                    app.setLeftTab((tab) => (tab === id ? undefined : id));
                  }
                }}
                onOpenSettings={(target) => {
                  // Opens, never toggles: the shortcut for a section must not close Settings that is already showing it.
                  requestSettingsSection(target);
                  app.setLeftTab('projectSettings');
                }}
                aiButton={aiButton}
              />
              {leftTab && filling === undefined && <LeftPanel app={app} tab={leftTab} />}
              <div className="center">
                {/* Each pane is its own boundary, so one that throws names itself and the rest of the window keeps working. */}
                <RenderProbe name="CanvasPane">
                  <PanelBoundary name="The canvas" label={translate('recovery.pane.canvas')} resetKey={app.pageUrlPath}>
                    <CanvasPane app={app} />
                  </PanelBoundary>
                </RenderProbe>
                <RenderProbe name="CanvasCovers">
                  <PanelBoundary name="The canvas cover" label={translate('recovery.pane.canvas')} resetKey={app.leftTab}>
                    <CanvasCovers app={app} />
                    {/* A side panel filling the editor, over the other covers: it is the place the person just chose. */}
                    <AssetsCover app={app} filling={filling} />
                    {/* Last, so an expanded chat is on top of any other cover: it is the mode the person just chose. */}
                    <AiCover app={app} />
                  </PanelBoundary>
                </RenderProbe>
                <ComponentCanvasZoom canvas={componentCanvas} />
                <CanvasFramePopup canvas={componentCanvas} />
              </div>
              {app.assetPick?.presentation === 'overlay' && (
                <AssetPickOverlay mediaKind={app.assetPick.mediaKind} onClose={() => app.endAssetPick(false)}>
                  <AssetsPanel
                    project={app.project}
                    showToast={app.showToast}
                    pick={app.assetPick}
                    onPickCancel={() => app.endAssetPick(false)}
                    onRecordUndo={app.pushCommand}
                  />
                </AssetPickOverlay>
              )}
              {app.inPreview && app.previewSource && <PreviewModeView app={app} source={app.previewSource} />}
              <OldVersionCover app={app} />
              {app.pageState?.editable && !app.previewRef && (
                // An open CMS item has nothing to style, so the CMS takes the Style and
                // Settings panel's width too. Hidden, not unmounted: closing the CMS
                // returns the panel as it was, on the same tab and scroll.
                <div style={{ display: cmsCovering(app) ? 'none' : 'contents' }}>
                  <RenderProbe name="RightPanel">
                    <PanelBoundary name="The right panel" label={translate('recovery.pane.rightPanel')} resetKey={app.selectedId}>
                      <RightPanel app={app} />
                    </PanelBoundary>
                  </RenderProbe>
                </div>
              )}
            </div>
            {/* Reads the project's files ahead and keeps them current, so the Files panel opens on its tree. */}
            {canRailTab(role, 'files') && <FilesKeeper key={projectPath} projectPath={projectPath} gitSignal={app.gitInfo} />}
            <RenderProbe name="Overlays">
              <AppOverlays app={app} />
            </RenderProbe>
            <AuditsHost app={app} />
            <AiHost app={app} />
            <PinsHost app={app} />
            <DesignModeHost app={app} /> {/* Design mode (experimental): docs/design-mode/REMOVE.md */}
            {/* The merge review of a pull, here so it opens with the Git panel closed. */}
            <GitSessionDialogs session={git.session} />
          </div>
        </ComponentCanvasContext.Provider>
      </DesktopGitContext.Provider>
    </ChipKindBody>
  );
}

// The selected frame's settings, over the canvas, while the frame is selected and no element in it is. The right panel
// stays the ordinary Style and Settings panel throughout; drilling into a component inside a frame hides this too.
function CanvasFramePopup({ canvas }: { readonly canvas: ComponentCanvasControl }) {
  const state = canvas.state;
  // Frame settings speak of the selected box (a frame's or a group's) or the canvas root, at any depth; minimized, their
  // header stays, and expands them again. With the component itself selected (on the canvas, in the Navigator, or opened
  // inside) they are not offered: its settings are its props, in the Settings panel (frameSettingsShown).
  if (state.kind !== 'open' || !frameSettingsShown(state)) {
    return undefined;
  }
  return <CanvasSwatches>{<ComponentCanvasFramePopup canvas={canvas} state={state} />}</CanvasSwatches>;
}

// The popover's swatches are not an element's styles: a frame background is drawn on the canvas page, so a
// `var(--background)` in it is resolved on that page's root element (where a site declares its theme), with or
// without a selection, instead of against a selected element, which painted a checkerboard while none was.
function CanvasSwatches({ children }: { readonly children: ReactNode }) {
  const { vars } = useSharedVars({ active: true });
  const scope = useMemo(() => rootSwatchScope(vars), [vars]);
  return <SwatchScopeContext.Provider value={scope}>{children}</SwatchScopeContext.Provider>;
}

// The site with no editing, over the panels, at the canvas's own size: the width and height
// handles resize it as they do the canvas, and into the same custom size, so leaving the
// preview keeps the size picked in it. The canvas below keeps listening for the device keys.
function PreviewModeView({ app, source }: { readonly app: ShellView; readonly source: string }) {
  const translate = useTranslate();
  const { resolved: breakpoints, desktopFramePx } = useProjectBreakpoints(app.project.path);
  const pageHeight = usePageHeight();
  const sizing = usePreviewSizing(app.device, app.previewDimensions, breakpoints, { deviceShortcuts: false, desktopFramePx, pageHeight }, app.setDevice);
  // A new document after the preview was recovered (previewSupervisor.ts); the old one stays on show until it loads.
  const { reloads } = useSupervision();
  return (
    <>
      <PreviewModeStage sizing={sizing}>
        <PreviewModeFrame reloads={reloads} source={source} title={translate('shell.preview.interactiveTitle')} frameRef={app.previewIframeRef} />
      </PreviewModeStage>
      <PreviewCover />
    </>
  );
}

// The first reads of the panels Desktop has and Studio's prefetch does not cover,
// each into the cache its panel opens on (panelPrefetch.ts).
function desktopPanelReads(projectPath: string): ReadonlyArray<() => Promise<void>> {
  return [
    () => prewarmPageOrder(projectPath),
    () => prewarmInstalledApps(projectPath),
    () => prewarmKeepList(projectPath),
    () => prewarmInstructionsListing(projectPath),
    () => prewarmSecretsListing(projectPath),
    // The login behind Settings → Roles comes from `gh auth status`, about a second: read it before the tab opens.
    () => prewarmProjectRoles(projectPath),
  ];
}

// The site's Sanity detection and the chunk that draws it, so the CMS panel's first open shows its Sanity row at once.
async function prewarmSanitySiteChunks(projectPath: string): Promise<void> {
  await Promise.all([SanitySiteRow.preload(), SanitySiteBrowser.preload(), prewarmSanitySite(projectPath)]);
}

/** Whether a CMS collection or item covers the canvas (CanvasCovers). */
function cmsCovering(app: ShellView): boolean {
  if (app.leftTab !== 'cms') {
    return false;
  }
  return Boolean(app.cmsRel ?? app.cmsRemote ?? app.contentName);
}

// The terminal shows none of the page: it renders when it opens or closes, never on a page edit (memoPanel.tsx).
const MemoTerminalDock = memoPanel(TerminalDock, 'TerminalDock');

// What floats over the editor: the terminal, the code window, the insert palette,
// the conflict notice, the busy overlay and the toast.
export function AppOverlays({ app }: { readonly app: ShellView }) {
  const translate = useTranslate();
  const role = useCurrentRole();
  const canCode = can(role, 'code:edit');
  return (
    <>
      {/* Below `.main`, so it spans the full window rather than being boxed in
          by the panels. Always mounted but inert until opened: it spawns no
          shell until then, and once open it hides rather than unmounting, so
          toggling it doesn't discard the scrollback — see TerminalDock. */}
      <MemoTerminalDock projectPath={app.project.path} open={app.termOpen && canCode} onClose={() => app.setTermOpen(false)} />
      <PanelBoundary name="The code window" label={translate('recovery.pane.codeView')} resetKey={app.codeWin?.targetId}>
        <CodeWindowHost app={app} />
      </PanelBoundary>
      <CanvasTextFormatBar />
      <CanvasTextSourceCue />
      {app.insertOpen && !role.editorOff.has('insert') && <DesktopInsertSearch app={app} />}
      <ConflictNotice app={app} />
      <ErrorToast
        message={
          app.pageState?.save.tag === 'failed'
            ? app.currentPage === undefined
              ? translate('shell.save.failedFile', { message: app.pageState.save.message })
              : translate('shell.save.failedNamed', { name: app.currentPage.name, message: app.pageState.save.message })
            : undefined
        }
        recovery={[{ label: translate('shell.save.retry'), run: app.flushSave }]}
      />
      {app.busy && <BusyOverlay message={app.busy} />}
      <DesktopAppsHost app={app} />
      <ProjectFolderDrop app={app} />
      <ToastStack notices={app.notices} dismiss={app.dismissToast} />
      <ConfirmHost />
      <UpdatePopupHost />
    </>
  );
}

export function TitleBar({ app }: { readonly app: ShellView }) {
  const translate = useTranslate();
  const canPublish = can(useCurrentRole(), 'publish');
  const commitReminder = useCommitReminderText();
  const componentCanvas = useComponentCanvas();
  // One way back at a time, for the top of the navigation stack: on the canvas page it leaves the canvas; inside an
  // instance (or any component opened from a page) it steps out one level, and the level beneath shows its own back
  // only once it is on top again. Two back buttons side by side read as two places to go, and only one is next.
  const canvasOpen = componentCanvas !== undefined && componentCanvas.state.kind !== 'idle';
  const atCanvas = canvasOpen && app.editStack.length <= 1;
  return (
    <div className="titlebar">
      <button
        className="app-title project-back"
        data-tooltip={translate('shell.titleBar.backToProjects')}
        aria-label={translate('shell.titleBar.backToProjects')}
        disabled={app.propertySave.phase === 'saving' || app.defaultsCanvas.state.kind !== 'idle'}
        onClick={() => {
          void app.leaveProject().catch((error: unknown) => {
            app.showToast(translate('shell.titleBar.backToProjectsFailed', { message: cleanError(error) }), 'error');
          });
        }}
      >
        <ChevronLeftIcon size={13} />
        <span>{app.project.name}</span>
      </button>
      <span className="spacer" />
      {app.defaultsCanvas.state.kind !== 'idle' ? (
        <button
          className="page-switch-btn comp-back"
          data-tooltip={translate('shell.titleBar.closeDefaults')}
          aria-label={translate('shell.titleBar.closeDefaults')}
          disabled={app.defaultsCanvas.state.kind === 'saving'}
          onClick={() => void app.defaultsCanvas.run('done')}
        >
          <ChevronLeftIcon size={13} />
          <span>{translate('shell.titleBar.closeDefaults')}</span>
        </button>
      ) : atCanvas ? (
        <ComponentCanvasBack canvas={componentCanvas} />
      ) : app.editStack.length > 1 ? (
        <button
          className="page-switch-btn comp-back"
          data-tooltip={translate('shell.titleBar.back')}
          onClick={() => {
            // Opening the parent file reports its own failures.
            void app.closeComponent();
          }}
        >
          <ChevronLeftIcon size={13} />
          <span className="comp-back-sep" />
          <ElementComponentIcon size={13} />
          <span className="page-switch-label">{app.currentPage?.name}</span>
        </button>
      ) : (
        <PageSwitcher pages={app.scan.pages} currentPage={app.currentScanPage} onSelect={app.onSelectPage} />
      )}
      <UrlGroup
        app={app}
        trailing={
          <PhonePreviewButton projectPath={app.project.path} devUrl={app.devUrl} devStatus={app.devStatus} route={app.pageUrlPath} showToast={app.showToast} />
        }
        beside={<ServerStatusDot />}
      />
      <span className="spacer" />
      <ViewAsChip />
      <TitleActions app={app} />
      {canPublish && (
        <DesktopPublishButton
          projectPath={app.project.path}
          flushSave={app.flushSave}
          refresh={app.refreshGit}
          saveState={app.pageState?.save}
          repository={app.gitInfo}
          onOpenBranches={() => app.setLeftTab('history')}
          onOpenAudits={() => app.setLeftTab('audits')}
          withBranchChange={app.withBranchChange}
          onBranchSwitched={app.reloadFromDisk}
          beforeBranch={<TitleBarPull />}
          commitReminder={commitReminder}
        />
      )}
      {/* A role that may pull but not publish has no branch chip; the button stands in its place. */}
      {!canPublish && <TitleBarPull />}
    </div>
  );
}

/**
 * The address bar. `trailing` is a host's own control drawn in it before "Open in browser" (Desktop's phone
 * preview, PhonePreviewMenu.tsx); `beside` is one drawn next to it (Desktop's server status dot, ServerStatusDot.tsx).
 * A host without them passes nothing, and the bar is as it always was.
 */
export function UrlGroup({ app, trailing, beside }: { readonly app: ShellView; readonly trailing?: ReactNode; readonly beside?: ReactNode }) {
  const translate = useTranslate();
  const { liveUrl, patternRoute } = app;
  return (
    <div className="url-group">
      {/* A real input, not a label: the URL is something you copy out and
          something you type a route into. Focus selects it all, so one
          click and ⌘C gets the whole thing. */}
      <div className="url-bar">
        <ReloadButton
          disabled={!liveUrl}
          onReload={() => {
            app.setRefreshKey((count) => count + 1);
            // A reload of a dead preview shows nothing, so it is also looked after (previewSupervisor.ts).
            previewReloadAsked();
          }}
        />
        <input
          className="url"
          spellCheck={false}
          value={app.urlDraft ?? liveUrl ?? ''}
          placeholder={app.devStatus === 'starting' ? translate('shell.preview.starting') : translate('shell.preview.offline')}
          readOnly={!liveUrl}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => app.setUrlDraft(event.target.value)}
          onBlur={() => app.setUrlDraft(undefined)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              app.setUrlDraft(undefined);
              event.currentTarget.blur();
              return;
            }
            if (event.key !== 'Enter') {
              return;
            }
            event.currentTarget.blur();
            app.goToUrl(event.currentTarget.value);
          }}
        />
        {trailing}
        <OpenBrowserButton liveUrl={liveUrl} />
        <PageLoadLine />
      </div>
      {beside}
      {/* Which entry of a dynamic route the canvas is showing. The template
          is what gets edited either way — this only changes the data it's
          rendered against. */}
      {patternRoute?.includes('[') && (
        <DynamicPicker
          entries={app.dynamicPaths}
          index={app.dynamicIndex}
          onPick={(index) => {
            // A pick is the person's: the entry a canvas link landed on stops standing in.
            app.setLinkedEntry(undefined);
            app.setDynamicIndex(index);
          }}
          error={app.dynamicError}
          pattern={patternRoute}
        />
      )}
    </div>
  );
}

function OpenBrowserButton({ liveUrl }: { readonly liveUrl: ShellView['liveUrl'] }) {
  const translate = useTranslate();
  return (
    <button
      className="titlebar-btn url-open"
      data-tooltip={translate('shell.titleBar.openInBrowser')}
      aria-label={translate('shell.titleBar.openInBrowser')}
      disabled={!liveUrl}
      onClick={() => {
        if (liveUrl) {
          void openExternalURL(liveUrl);
        }
      }}
    >
      <ExternalIcon size={14} />
    </button>
  );
}

// The refresh button beside the address. Its tip waits for a resting pointer and names the shortcut that does the same from
// anywhere, since the menu always hands ⌘R to the site (electron/app/reloadRouting.ts). The shortcut is never drawn on the button.
export function ReloadButton({ disabled, onReload }: { readonly disabled: boolean; readonly onReload: () => void }) {
  const translate = useTranslate();
  const tooltip = useDelayedTooltip();
  const label = translate('preview.reload');
  const shortcut = shortcutLabel('R', 'primary', currentDesktopPlatform());
  return (
    <>
      <button
        className="titlebar-btn url-reload"
        aria-label={label}
        disabled={disabled}
        onMouseEnter={tooltip.show}
        onMouseLeave={tooltip.hide}
        onClick={() => {
          tooltip.hide();
          onReload();
        }}
      >
        <RefreshIcon size={13} />
      </button>
      {tooltip.value ? (
        <FittedTooltip anchor={tooltip.value}>
          {label} <span className="rail-tooltip-shortcut">{shortcut}</span>
        </FittedTooltip>
      ) : undefined}
    </>
  );
}

// Terminal and interactive preview controls.
export function TitleActions({ app }: { readonly app: ShellView }) {
  const translate = useTranslate();
  const terminalKey = shortcutLabel('J', 'primary', currentDesktopPlatform());
  // The terminal runs anything in the project: it belongs to code editing.
  const canCode = can(useCurrentRole(), 'code:edit');
  return (
    <div className="titlebar-actions">
      {canCode && (
        <button
          className={`titlebar-btn ${app.termOpen ? 'on' : ''}`}
          aria-pressed={app.termOpen}
          data-tooltip={translate(app.termOpen ? 'shell.titleBar.terminalHide' : 'shell.titleBar.terminalShow', { shortcut: terminalKey })}
          aria-label={translate(app.termOpen ? 'shell.titleBar.terminalHide' : 'shell.titleBar.terminalShow', { shortcut: terminalKey })}
          onClick={() => app.setTermOpen((open) => !open)}
        >
          <TerminalIcon size={14} />
        </button>
      )}
      {/* Two things put the canvas into a state you are looking at rather
          than working in — the interactive preview, and an older version —
          and this button is where both of them end. Lit for either, so it
          is never on while the only button that turns it off looks idle. */}
      <PreviewButton app={app} />
      <SettingsButton />
    </div>
  );
}

// Lit for either kind of looking-not-working (see TitleActions). Its tip waits for
// a resting pointer and names ⌥⇧P, the key that does the same from anywhere.
function PreviewButton({ app }: { readonly app: ShellView }) {
  const translate = useTranslate();
  const tooltip = useDelayedTooltip();
  const label = previewButtonLabel(app, currentDesktopPlatform(), translate);
  return (
    <>
      <button
        className={`titlebar-btn preview-btn ${app.inPreview || app.previewRef ? 'on' : ''}`}
        aria-label={label}
        aria-pressed={app.inPreview || app.previewRef !== undefined}
        disabled={!app.devUrl}
        onMouseEnter={tooltip.show}
        onMouseLeave={tooltip.hide}
        onClick={() => {
          tooltip.hide();
          togglePreview(app);
        }}
      >
        <PlayIcon size={16} />
      </button>
      {tooltip.value ? <FittedTooltip anchor={tooltip.value}>{label}</FittedTooltip> : undefined}
    </>
  );
}

// What the preview button does now, with the key for it.
function previewButtonLabel(app: Pick<ShellView, 'inPreview' | 'previewRef'>, platform: NodeJS.Platform, translate: Translator): string {
  const key = platform === 'darwin' ? railShortcutLabel(PREVIEW_SHORTCUT) : 'Alt+Shift+P';
  if (app.previewRef) {
    return translate('shell.preview.backToNow', { shortcut: key });
  }
  return translate(app.inPreview ? 'shell.preview.exit' : 'shell.preview.enter', { shortcut: key });
}

// The preview button: back from an older version, out of the preview, or into it.
export function togglePreview(app: ShellView): void {
  if (app.previewRef) {
    app.onExitCommitPreview();
    return;
  }
  if (app.inPreview) {
    app.exitPreview();
    return;
  }
  app.enterPreview();
}

// The open file decides which `<style>` variables the panel lists: the page, or
// the component drilled into. The selection does not, so the list holds still.
function variablePlace(app: ShellView): VariablePlace {
  const projectPath = app.project.path;
  return {
    openFile: projectRelative(projectPath, app.openEditableFile?.path),
    contextPage: projectRelative(projectPath, canvasPageOf(app.editStack)),
  };
}

// Only the open tab is mounted. Keeping visited tabs mounted and hidden (as
// KeptTabPanel does for the two inspector tabs) would keep their effects live
// while hidden, and React 18 has no way to pause them: the Navigator's arrow keys
// listen on the window and would move the selection from behind another panel,
// and every hidden panel would re-render on each hover and selection change and
// re-read its data on every file change. Each panel instead opens on what it
// showed last (per-project caches, filled ahead by panelPrefetch.ts) and on
// view state derived in its first render, then refreshes in place, which costs a
// few lists of data rather than a few thousand DOM nodes per panel
// (test/renderer/app/panelSwitch.test.js holds this).
export function LeftPanel({ app, tab }: { readonly app: ShellView; readonly tab: LeftTabName }) {
  const translate = useTranslate();
  const { setLeftTab } = app;
  const backToSettings = useCallback(() => setLeftTab('projectSettings'), [setLeftTab]);
  return (
    <RenderProbe name={`LeftPanel:${tab}`}>
      <ResizablePanel kind={tab === 'code' ? 'code' : 'left'}>
        <PanelBoundary name="The left panel" label={translate('recovery.pane.leftPanel')} resetKey={tab}>
          {/* A panel a person moved into Settings gets Settings' back chevron in its header (SettingsBackScope.tsx). */}
          <SettingsBackScope tab={tab} onBack={backToSettings}>
            <LeftPanelBody app={app} tab={tab} />
          </SettingsBackScope>
        </PanelBoundary>
      </ResizablePanel>
    </RenderProbe>
  );
}

function LeftPanelBody({ app, tab }: { readonly app: ShellView; readonly tab: LeftTabName }) {
  return (
    <>
      {tab === 'properties' && <PropertiesTab app={app} />}
      {(tab === 'elements' || tab === 'navigator') && <ElementsOrNavigatorTab app={app} tab={tab} />}
      {tab === 'pages' && <PagesTab app={app} />}
      {tab === 'components' && <PaletteTab app={app} />}
      {tab === 'cms' && <CmsTab app={app} />}
      {tab === 'variables' && <VariablesPanel project={app.project} place={variablePlace(app)} selected={app.varsGroup} onSelect={app.setVarsGroup} />}
      {tab === 'selectors' && <SelectorsPanel project={app.project} showToast={app.showToast} onRecordUndo={app.pushCommand} />}
      {tab === 'code' && <CodeTab app={app} />}
      {tab === 'files' && <FilesTab app={app} />}
      {tab === 'history' && <HistoryTab app={app} />}
      {tab === 'apps' && <AppsTab app={app} />}
      {tab === 'audits' && <AuditsTab app={app} />}
      {tab === 'projectSettings' && (
        <ProjectSettingsPanel
          projectPath={app.project.path}
          showToast={app.showToast}
          onOpenPanel={(panel) => app.setLeftTab(panel)}
          componentOpen={app.componentPropertiesOpen}
          pushCommand={app.pushCommand}
          undo={app.undo}
          openFile={(file, at) => void app.openProjectFile(file, at)}
          previewKey={app.devStatus === 'on' ? `on:${app.devUrl}` : app.devStatus}
          pages={{ scan: app.scan.pages, open: (page) => app.onSelectPage(page) }}
          onOpenFile={(file) => {
            app.setLeftTab('files');
            revealInFiles(app.project.path, parseExplorerPath(file), 'file');
          }}
        />
      )}
      {tab === 'ai' && <AiTab app={app} />}
      {tab === 'assets' && <AssetsTab app={app} />}
    </>
  );
}

export type LeftTabName = NonNullable<LeftTab>;

export function PropertiesTab({ app }: { readonly app: ShellView }) {
  const page = app.currentPage;
  if (page?.kind !== 'component') {
    return undefined;
  }
  return (
    <FieldEditingContext.Provider value={desktopFieldEditing(app, page.path)}>
      <ComponentPropertiesPanel
        key={page.path}
        projectPath={app.project.path}
        file={page.path}
        name={page.name}
        flushSave={app.flushSave}
        onSavePhase={app.propertySave.changePhase}
        onSaved={app.completePropertySave}
        onRecordUndo={app.recordPropertyUndo}
        nodes={app.model?.nodes}
        onSelectNode={app.setSelectedId}
        onReplaceProps={app.replaceProps}
        onOpenFile={(rel) => void app.openProjectFile(rel)}
        onFieldMoved={(from, to) => moveFieldEditing(app, page.path, { from, to })}
      />
    </FieldEditingContext.Provider>
  );
}

// The open component's fields as the Properties panel's editing rows read and write them (.stacki/components.json).
function desktopFieldEditing(app: ShellView, componentPath: string): FieldEditingHost | undefined {
  const component = app.scan.components.find((entry) => entry.path === componentPath);
  if (component === undefined) {
    return undefined;
  }
  const catalogEntry = {
    slots: component.slots ?? [],
    slotText: component.slotText ?? false,
    ...(component.htmlProps === undefined ? {} : { htmlProps: component.htmlProps }),
  };
  return {
    slots: catalogEntry.slots,
    offered: (field) => editingOffered(catalogEntry, field),
    settings: (field) => app.componentEditing(componentPath, field),
    change: (field, setting, state) => {
      const host = desktopDefaultsHost(app.project.path);
      void host
        .load()
        .then((snapshot) => {
          const file = component.file ?? relativeComponentPath(app.project.path, componentPath);
          return host.save({ ...snapshot, config: withFieldEditing(snapshot.config, { file, field }, { setting, state }) });
        })
        .catch(app.reportFailure);
    },
  };
}

// A renamed or deleted prop's editing settings go with it; a file with none for it is not written.
function moveFieldEditing(app: ShellView, componentPath: string, move: { readonly from: string; readonly to: string | undefined }): void {
  const host = desktopDefaultsHost(app.project.path);
  const file = app.scan.components.find((entry) => entry.path === componentPath)?.file ?? relativeComponentPath(app.project.path, componentPath);
  void host
    .load()
    .then((snapshot) => {
      const config = withEditingFieldMoved(snapshot.config, file, move.from, move.to);
      return config === snapshot.config ? snapshot : host.save({ ...snapshot, config });
    })
    .catch(app.reportFailure);
}

export function PagesTab({ app }: { readonly app: ShellView }) {
  const translate = useTranslate();
  const bulkRemove = usePageBulkRemoveHost(app);
  return (
    <PagesPanel
      projectPath={app.project.path}
      scan={app.scan}
      currentPage={app.currentScanPage}
      injectedRoutes={app.injectedRoutes}
      onSelectRoute={app.onSelectRoute}
      onSelect={app.onSelectPage}
      onOpenEndpoint={(endpoint) => void app.openProjectFile(endpoint.file)}
      onCreate={app.onCreatePage}
      onCreateTemplate={app.createTemplate}
      connectSanity={(input) => <ConnectSanity {...input} />}
      onMovePage={app.onMovePage}
      onCreateFolder={app.createPageFolder}
      onRename={async (change) => {
        if (change.kind === 'folder') {
          await app.renamePageFolder(change.from, change.to);
        } else {
          const page = app.scan.pages.find((entry) => entry.name === change.from);
          if (!page) {
            throw new Error(translate('shell.pages.noLongerExists'));
          }
          await app.movePageTo(page, change.to);
        }
      }}
      onRenameFolder={app.onRenamePageFolder}
      bulkRemove={bulkRemove}
      renderPageSettings={(page, close) => <DesktopPageSettings app={app} page={page} close={close} />}
    />
  );
}

// The Navigator renders when what it shows changes (the page's tree, the selection, the row states), never just because
// the editor around it rendered (memoPanel.tsx; docs/perf/edit-latency.md, "Panel redraws").
const MemoStructurePanel = memoPanel(StructurePanel, 'StructurePanel');
const NO_IDS: ReadonlySet<string> = new Set<string>();
const NO_LIVE_CLASSES: ReadonlyMap<string, readonly string[]> = new Map<string, readonly string[]>();

type NavigatorPageState = NonNullable<ComponentProps<typeof StructurePanel>['pageState']>;

// What the Navigator reads of the page: the tree and the source, or why it does not parse. The page state also carries
// the save's progress, which changes twice per edit (saving, then saved) and is none of the Navigator's business, so
// the projection keeps its identity across those changes.
function useNavigatorPageState(pageState: ShellView['pageState']): NavigatorPageState | undefined {
  const editable = pageState?.editable;
  // The save's reply parses to the same tree with new offsets, which the Navigator does not read: it keeps its tree.
  const model = useSameValue(pageState?.editable === true ? pageState.model : undefined, sameShownTree);
  // An editable page's text is shown only when it stops parsing (StructurePanel's parse-error view), so while the tree is
  // there the text it was parsed from is held too: each edit's new text is not news to the Navigator.
  // A text is held only once there is one: the first text a page brings is always taken.
  const source = useSameValue(pageState?.source, (held) => heldWhileTree(held, model));
  const reason = pageState?.editable === false ? pageState.reason : undefined;
  const bail = pageState?.editable === false ? pageState.bail : undefined;
  return useMemo((): NavigatorPageState | undefined => {
    if (source === undefined) {
      return undefined;
    }
    if (model !== undefined) {
      assert(editable === true, 'A page with a tree is editable');
      return { editable: true, model, source };
    }
    return { editable: false, source, ...(reason === undefined ? {} : { reason }), ...(bail === undefined ? {} : { bail }) };
  }, [editable, model, source, reason, bail]);
}

// Whether the Navigator keeps the text it holds: while it shows a tree, and only once it holds a text at all.
function heldWhileTree(held: string | undefined, model: object | undefined): boolean {
  if (held === undefined) {
    return false;
  }
  return model !== undefined;
}

function sameLiveClasses(held: ReadonlyMap<string, readonly string[]>, next: ReadonlyMap<string, readonly string[]>): boolean {
  if (held.size !== next.size) {
    return false;
  }
  for (const [id, classes] of next) {
    const before = held.get(id);
    if (before === undefined) {
      return false;
    }
    if (before.length !== classes.length) {
      return false;
    }
    if (!classes.every((name, index) => before[index] === name)) {
      return false;
    }
  }
  return true;
}

function sameIds(held: ReadonlySet<string>, next: ReadonlySet<string>): boolean {
  if (held.size !== next.size) {
    return false;
  }
  for (const id of next) {
    if (!held.has(id)) {
      return false;
    }
  }
  return true;
}

// `onTileInserted` is told when a tile dropped here from the Add elements panel was really inserted.
export function NavigatorTab({ app, onTileInserted }: { readonly app: ShellView; readonly onTileInserted: () => void }) {
  const translate = useTranslate();
  const intelligence = useCodeIntel(app.project.path, app.openRel);
  const componentCanvas = useComponentCanvas();
  const page = app.currentPage;
  const selectNavigatorNode = (id: string | undefined): void => selectFromPanel(app, id);
  // A ::before or ::after row selects its element, and asks the Style panel
  // for that pseudo-element's selector (the count makes a repeat a new ask).
  const selectPseudo = (id: string, pseudo: 'before' | 'after'): void => {
    app.setNavigatorSelectionTick((tick) => tick + 1);
    app.setSelectedId(id);
    // The row exists only for an HTML element (StructureTree asserts it); a node
    // gone from the model since the row drew selects as itself.
    const target = parsePseudoLayerTarget(findEditorNodeById(app.model?.nodes, id), pseudo);
    if (target.ok) {
      pickPseudo(app, target.value);
    } else {
      app.setPseudoPick(undefined);
    }
  };
  // On the component canvas's page the tree is its boxes, as divs, and in each frame its closed instance
  // (canvasFrameSettings.tsx). The page is generated, so nothing on it can be changed from here.
  const canvasView = canvasNavigatorView(app, componentCanvas);
  // The row states are rebuilt with each page and each canvas report; the same states keep their sets.
  const hidden = useSameValue(app.stateIds.hidden, sameIds);
  const inert = useSameValue(app.stateIds.inert, sameIds);
  const before = useSameValue(app.stateIds.before, sameIds);
  const after = useSameValue(app.stateIds.after, sameIds);
  // Rebuilt from the canvas's reports with every page: the rows (memoised on their data) keep them while they agree.
  const emptyIds = useSameValue(app.emptyNodeIds ?? NO_IDS, sameIds);
  const liveClasses = useSameValue(app.liveClassesById ?? NO_LIVE_CLASSES, sameLiveClasses);
  const pagePseudoIds = useMemo(() => ({ before, after }), [before, after]);
  const pseudoNodeIds = canvasView === undefined ? pagePseudoIds : withoutBoxes(app.stateIds, canvasView.boxIds);
  const pageState = useNavigatorPageState(app.pageState);
  const currentPage = useMemo(() => (page?.kind === 'route' ? { kind: 'route', route: page.route } : page), [page]);
  return (
    <PanelBoundary name="The Navigator" label={translate('shell.navigator.panelName')} resetKey={page?.path}>
      <MemoStructurePanel
        key={page?.path}
        codeExtensions={intelligence}
        pageState={canvasView?.pageState ?? pageState}
        {...(canvasView === undefined ? {} : { rowLabels: canvasView.rowLabels })}
        currentPage={currentPage}
        layouts={app.scan.layouts}
        insertables={app.insertables}
        currentLayoutName={app.currentLayoutName}
        selectedId={app.selectedId}
        emptyNodeIds={emptyIds}
        hiddenNodeIds={hidden}
        inertNodeIds={inert}
        pseudoNodeIds={pseudoNodeIds}
        selectedPseudo={selectedPseudo(app.selectedId, app.pseudoPick)}
        onSelectPseudo={selectPseudo}
        liveClassesById={liveClasses}
        revealTick={app.revealTick}
        onSelect={selectNavigatorNode}
        onHoverNode={(id) => {
          app.hoverPseudo.set(undefined);
          app.setHoverNodeId(id);
        }}
        onHoverPseudo={(id, pseudo) => {
          app.hoverPseudo.set(pseudo);
          app.setHoverNodeId(id);
        }}
        {...desktopElementActions(app)}
        // A loop's Code row opens where its lines are: the Code panel, which shows the selection's range.
        onOpenCode={(id) => (templateCodeOwnerOf(id) === undefined ? app.openCodeWindowById(id) : app.setLeftTab('code'))}
        templateCodeRows={canvasView === undefined}
        onChangeLayout={app.onChangeLayout}
        {...(canvasView === undefined
          ? {
              onDropInsert: (choice, target) => app.insertItemAt(choice, target, onTileInserted),
              onDropComponent: app.onDropComponent,
              onMoveNode: app.moveNode,
            }
          : CANVAS_READ_ONLY)}
        onCodeChange={app.onCodeChange}
        onOpenCodePanel={() => app.setLeftTab('code')}
        devLog={app.devLog}
      />
    </PanelBoundary>
  );
}

// What the Navigator may do on the component canvas's page, which is generated and never edited: nothing that would
// change it. Delete, Cut, Copy, Duplicate and Wrap are greyed out (canChangeStructure), Paste and drops land nowhere.
const CANVAS_READ_ONLY = {
  canChangeStructure: () => false,
  onPasteNode: () => undefined,
  hasClipboard: false,
  onMoveNode: () => undefined,
  onDropComponent: () => undefined,
} as const;

// The page's ::before and ::after rows without the canvas boxes': a box's caption is its ::before, drawn by the canvas.
function withoutBoxes(
  states: { readonly before: ReadonlySet<string>; readonly after: ReadonlySet<string> },
  boxIds: ReadonlySet<string>,
): { readonly before: ReadonlySet<string>; readonly after: ReadonlySet<string> } {
  return {
    before: new Set([...states.before].filter((id) => !boxIds.has(id))),
    after: new Set([...states.after].filter((id) => !boxIds.has(id))),
  };
}

// The Add elements panel and the Navigator. A click on a tile inserts at the selection through the palette's insert; a
// tile dragged out shows the Navigator over the panel (elementDragNavigator.ts), so it is a drop target without the
// left panel changing under the drag, and a tile dropped in it leaves the Navigator as the left panel. One component
// draws both tabs so that Navigator is the same one before and after the switch: its scroll position and its open and
// closed rows stay as they were, where a new one would start over.
export function ElementsOrNavigatorTab({ app, tab }: { readonly app: ShellView; readonly tab: 'elements' | 'navigator' }) {
  const role = useCurrentRole();
  const { setLeftTab } = app;
  const drag = useElementDragNavigator(canPanel(role, 'navigator') ? 'allowed' : 'denied', () => {
    // An insert can finish after the person has opened another panel, which is then theirs to keep.
    setLeftTab((open) => (open === 'elements' ? 'navigator' : open));
  });
  return (
    <div className="elements-tab">
      {tab === 'elements' && (
        <AddElementsPanel
          allowSlot={app.currentPage?.kind === 'component'}
          onInsert={app.insertItem}
          onPickComponent={() => app.setLeftTab('components')}
          onDragPhase={drag.onDragPhase}
        />
      )}
      {(tab === 'navigator' || navigatorShown(drag.state)) && (
        <div className={tab === 'navigator' ? 'elements-navigator' : 'elements-navigator over-panel'}>
          <NavigatorTab app={app} onTileInserted={drag.onInserted} />
        </div>
      )}
    </div>
  );
}

export function PaletteTab({ app }: { readonly app: ShellView }) {
  const roleRules = useComponentRoleRules(app.project.path, app.reportFailure);
  const management = useComponentManagement(app);
  // Counts that follow the open tree: an instance deleted on the page is gone from the count in the same frame.
  const components = useLiveInsertables(app);
  const canvas = useComponentCanvas();
  return (
    <PalettePanel
      canvas={canvas}
      components={components}
      roleRules={roleRules}
      management={management}
      devUrl={app.devUrl}
      trailingSlash={app.trailingSlash}
      onInsert={(name) => {
        void app.addComponent(name, undefined).catch(app.reportFailure);
      }}
      onDragBegin={() => app.setLeftTab('navigator')}
      createFrom={app.createFrom}
      createRequest={app.createRequest}
      onCreateComponent={app.onCreateComponent}
      onUsage={app.componentUsage}
      pageInstances={app.pageInstancesOf}
      onSelectInstance={(id) => {
        app.setLeftTab('navigator');
        app.setSelectedId(id);
      }}
      onOpenUsage={(entry) => openUsage(app, entry)}
    />
  );
}

// A page is opened as a page; a component or layout is drilled into, the same as
// opening one from the canvas.
export function openUsage(app: ShellView, entry: { readonly path: string; readonly rel: string }): void {
  const page = app.scan.pages.find((candidate) => candidate.path === entry.path);
  if (page) {
    app.onSelectPage(page);
    return;
  }
  const name = entry.rel
    .split('/')
    .pop()
    ?.replace(/\.astro$/, '');
  if (name) {
    void app.openComponent(name, undefined, 0, entry.path, 'jump').catch(app.reportFailure);
  }
}

export function CmsTab({ app }: { readonly app: ShellView }) {
  return (
    <CmsPanel
      project={app.project}
      onRecordUndo={(command) => app.pushCommand({ label: command.label, undo: command.undo, redo: command.redo })}
      onOpenFile={(rel) => void app.openProjectFile(rel)}
      selectedRel={app.cmsRel}
      selectedContent={app.contentName}
      selectedRemote={app.cmsRemote}
      onSelectRemote={(selection) => {
        app.setCmsRemote(selection);
        app.setCmsFileSettings(undefined);
        if (selection) {
          app.setCmsRel(undefined);
          app.setContentName(undefined);
          app.setCmsSettings(false);
        }
      }}
      onSelectContent={(name) => {
        app.setContentName(name);
        app.setCmsFileSettings(undefined);
        if (name) {
          app.setCmsRel(undefined);
          app.setCmsRemote(undefined);
          app.setCmsSettings(false);
        }
      }}
      currentFile={app.openFileSourceRel}
      refreshKey={app.cmsTick}
      onSelect={(rel) => {
        app.setCmsRel(rel);
        app.setCmsSettings(false);
        // Any selection in the list, or closing one, leaves a file's settings.
        app.setCmsFileSettings(undefined);
        if (rel) {
          app.setContentName(undefined);
          app.setCmsRemote(undefined);
        }
        // Closing a collection leaves nothing selected anywhere, so
        // the right-hand panels show their empty state rather than
        // the node that happened to be picked before.
        if (!rel) {
          app.setSelectedId(undefined);
        }
      }}
      onOpenSettings={(rel) => {
        app.setCmsFileSettings(undefined);
        app.setCmsRel(rel);
        app.setCmsSettings(true);
      }}
      onConnect={() => openAppSettings('cms')}
      detectedSource={{
        row: (input) => <SanitySiteRow {...input} />,
        browser: (input) => (
          <SanitySiteBrowser {...input} connect={(connect) => <ConnectSanity {...connect} />} onOpenFile={(rel) => void app.openProjectFile(rel)} />
        ),
      }}
      showToast={app.showToast}
      // A data file's gear opens its settings in the main view, in place of whatever was open there.
      onNavigate={() => app.setCmsFileSettings(undefined)}
      onOpenFileSettings={(file) => {
        app.setCmsRel(undefined);
        app.setCmsSettings(false);
        app.setContentName(undefined);
        app.setCmsRemote(undefined);
        app.setCmsFileSettings(file);
      }}
    />
  );
}

/** The Code panel's editor, in its rail tab and in the Files tab for the file the canvas has open (DesktopFiles.tsx). */
export function CodeTab({ app }: { readonly app: ShellView }) {
  const page = app.currentPage;
  const state = app.pageState;
  // The page's `<style>` blocks draw CSS chips; the markup around them is left as it is.
  const codeChips = useCodeChips('markup');
  const intelligence = useCodeIntel(app.project.path, app.openRel);
  // The lines changed since the last commit, as the Files editor marks them. CodePanel draws its file as `astro` text
  // in the default indentation, so the committed text is shown the same way before it is compared.
  const changedFile = projectFileOf(app.openRel);
  const changes = useFileChanges(app.project.path, changedFile, { language: 'astro', indentation: undefined });
  const aiAvailable = useAiAvailable();
  const translate = useTranslate();
  if (!page || page.kind === 'route' || !state) {
    return undefined;
  }
  return (
    <>
      <CodePanel
        source={state.source}
        relativePath={app.openRel ?? page.name}
        model={app.model}
        selectedId={app.selectedId}
        revealRange={revealedCode(app.codeReveal, app.selectedId, state.source)}
        onChange={app.onCodeChange}
        onSelect={app.setSelectedId}
        onOpenComponent={(name, id) => {
          void app.openComponent(name, app.pathFor(id)).catch(app.reportFailure);
        }}
        extensions={[codeChips.extension ?? [], intelligence, changes.extension]}
        overlay={codeChips.overlay}
        onAddToChat={aiAvailable ? (request) => addCodeToChat(app, request, translate) : undefined}
        format={changedFile === undefined ? undefined : { projectPath: app.project.path, path: changedFile, notify: app.showToast }}
      />
      {changedFile === undefined ? undefined : <FileChangePanelPortal bridge={changes} path={changedFile} />}
    </>
  );
}

// The open file as a path of the project's Files, or undefined for one outside it, whose relative path comes back
// absolute (lib/projectPath.ts) and which git's markers cannot speak for.
function projectFileOf(relative: string | undefined): ExplorerPath | undefined {
  if (relative === undefined || relative === '') {
    return undefined;
  }
  if (relative.startsWith('/') || /^[A-Za-z]:\//.test(relative)) {
    return undefined;
  }
  return parseExplorerPath(relative);
}

// The code a refusal pointed at, while it still applies: its element is the one
// selected and the source still holds that code there. Anything else shows the element.
// The reveal itself, not a copy: the Code panel scrolls once for each one it is given.
function revealedCode(reveal: CodeReveal | undefined, selectedId: string | undefined, source: string): SourceRange | undefined {
  if (reveal === undefined || reveal.nodeId !== selectedId) {
    return undefined;
  }
  return source.slice(reveal.from, reveal.to) === reveal.code ? reveal : undefined;
}

export function HistoryTab({ app }: { readonly app: ShellView }) {
  const translate = useTranslate();
  return (
    <HistoryPanel
      project={app.project}
      gitInfo={app.gitInfo}
      controls={<HistoryGitControls app={app} />}
      // A link that opens this project in Stacki, only once there is a remote for it to name (features/deepLink/CopyOpenLinkMenu.tsx).
      headerActions={app.gitInfo?.isRepo === true && app.gitInfo.remote ? <CopyOpenLinkMenu page={app.currentScanPage} showToast={app.showToast} /> : undefined}
      previewRef={app.previewRef}
      onPreviewCommit={app.onPreviewCommit}
      onExitPreview={app.onExitCommitPreview}
      onRestoreFile={(commit, file) => {
        // Restoring reports its own failures.
        void restoreHistoryFile(app, commit, file, translate);
      }}
      onRestoreProject={(commit) => {
        // Restoring reports its own failures.
        void restoreHistoryProject(app, commit, translate);
      }}
    />
  );
}

function HistoryGitControls({ app }: { readonly app: ShellView }) {
  const { session, shortcut } = useDesktopGitControls();
  const changes = useGitChangesHost(app);
  const translate = useTranslate();
  return (
    <GitChip
      key={app.project.path}
      session={session}
      incoming={app.gitIncoming}
      withBranchChange={app.withBranchChange}
      pullShortcut={shortcut}
      changesSignal={changes.changesSignal}
      onOpenFile={changes.onOpenFile}
      onDiscardFile={(path) => {
        // Discarding reports its own failures.
        void discardFileChanges(restoreHost(app, translate), { path });
      }}
    />
  );
}

export async function restoreHistoryFile(app: ShellView, commit: HistoryCommit, file: HistoryCommitFile, translate: Translator): Promise<void> {
  if (!commit.hash) {
    app.showToast(translateErrorText('History commit has no hash', translate), 'error');
    return;
  }
  await restoreFileFromCommit(restoreHost(app, translate), {
    commit: { hash: commit.hash, subject: commit.subject },
    path: file.path,
    name: historyFileLabel(file, translate),
    undo: 'undoable',
  });
}

/** What the shared restore flow (features/git/restoreFileFlow.ts) needs from the window: git and the open files read again once a file is back. */
function restoreHost(app: ShellView, translate: Translator): RestoreFileHost {
  return {
    projectPath: app.project.path,
    translate,
    showToast: app.showToast,
    refresh: async () => {
      await app.refreshGit();
      await app.reloadFromDisk();
    },
  };
}

export async function restoreHistoryProject(app: ShellView, commit: HistoryCommit, translate: Translator): Promise<void> {
  const confirmed = await confirmDialog({
    title: translate('shell.restore.projectTitle', { subject: commit.subject }),
    body: translate('shell.restore.projectBody'),
    confirmLabel: translate('shell.restore.projectConfirm'),
  });
  if (!confirmed) {
    return;
  }
  app.setBusy(translate('shell.restore.going'));
  try {
    if (!commit.hash) {
      throw new Error('History commit has no hash');
    }
    const restored = await restoreProjectVersion(app.project.path, commit.hash);
    await app.refreshGit();
    await app.reloadFromDisk();
    app.showToast(translate(restored?.parked ? 'shell.restore.projectParked' : 'shell.restore.projectDone'), 'success');
  } catch (error: unknown) {
    app.showToast(translateErrorText(cleanErrorKeepingReference(error), translate), 'error');
  } finally {
    app.setBusy(undefined);
  }
}

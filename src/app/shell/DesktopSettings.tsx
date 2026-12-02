// The Settings rail panel on Desktop, composed here because it draws the sections of two features that may not
// import each other: the project's Secrets and MCP (features/projectSettings) and its Instructions, the skills,
// rules and docs that used to have a panel of their own (features/instructions). The frame, the search and the
// folding are the first feature's; this file only tells it which views the person's role may open and how to
// draw the Instructions one. A role with only `panel:instructions` sees Settings with just that link.
// The root's rows are the rail order's Settings list (SettingsRailRows.tsx): reorderable, and shared with the rail.
import { canRailTab, settingsViewsOf } from '../../lib/roleAccess';
import { can } from '../../../shared/properties/projectRoles';
import { DesktopSearchFiles } from './DesktopSearchFiles';
import type { SitemapPagesLink } from '../../features/sitemap/SitemapEditor';
import { DesktopFonts } from './DesktopFonts';
import { DesktopSiteSettings } from './DesktopSiteSettings';
import { DesktopPackages } from './DesktopPackages';
import { DesktopConfigOptions } from './DesktopConfigOptions';
import { selectInstruction } from '../../features/instructions/instructionSelection';
import { shortcutOf } from '../railShortcuts';
import { useCurrentRole } from '../../lib/useCurrentRole';
import InstructionsSections from '../../features/instructions/InstructionsSections';
import ProjectSettingsPanel from '../../features/projectSettings/ProjectSettingsPanel';
import type { CodeOpenAt } from '../../lib/codeSpot';
import { AgentsSettings } from '../settings/AgentsSettings';
import { SettingsRailRows } from '../SettingsRailRows';
import type { RailPanelId } from '../railItems';

export default function DesktopSettings({
  projectPath,
  showToast,
  onOpenPanel,
  componentOpen,
  pushCommand,
  openFile,
  previewKey,
  onOpenFile,
  pages,
}: {
  /** The project's pages as the Pages panel lists them, and how to show one there (the sitemap's rows). */
  readonly pages: SitemapPagesLink;
  /** Opens a project file in the code window (the Site and Redirects screens' "Open as code", the MCP header's file). */
  readonly openFile?: ((file: string, at?: CodeOpenAt) => void) | undefined;
  /** Changes when the project's preview starts, stops or restarts, so the robots.txt and sitemap views ask it again. */
  readonly previewKey: string;
  /** Opens a project file (project-relative) in the Files panel. */
  readonly onOpenFile: (file: string) => void;
  /** The app's undo, which the robots.txt, sitemap, font, site setting, redirect and package changes join. */
  readonly pushCommand: (command: { readonly label: string; readonly undo: () => Promise<void>; redo: () => Promise<void> }) => void;
  readonly projectPath: string;
  readonly showToast: (message: string, kind?: 'info' | 'success' | 'warning' | 'error') => void;
  /** Opens a rail panel a person moved into Settings, in the panel area. */
  readonly onOpenPanel: (panel: RailPanelId) => void;
  readonly componentOpen: boolean;
}) {
  const role = useCurrentRole();
  const views = settingsViewsOf(role);
  return (
    <ProjectSettingsPanel
      projectPath={projectPath}
      openFile={can(role, 'code:edit') ? openFile : undefined}
      views={views}
      // Back closes the instruction opened from the list, as its own close button does: its edits are saved as it unmounts.
      onLeaveView={(view) => {
        if (view === 'instructions') {
          selectInstruction(undefined);
        }
      }}
      shortcuts={{
        secrets: shortcutOf('secrets'),
        mcp: shortcutOf('mcp'),
        instructions: shortcutOf('instructions'),
        agents: shortcutOf('agents'),
        robots: shortcutOf('robots'),
        sitemap: shortcutOf('sitemap'),
        fonts: shortcutOf('fonts'),
        site: shortcutOf('site'),
        redirects: shortcutOf('redirects'),
        packages: shortcutOf('packages'),
        config: shortcutOf('config'),
      }}
      renderSearchFiles={(view) => (
        <DesktopSearchFiles
          key={view}
          view={view}
          projectPath={projectPath}
          write={can(role, 'panel:searchFiles')}
          code={can(role, 'code:edit')}
          record={(step) => pushCommand({ label: step.label, undo: step.undo, redo: step.redo })}
          previewKey={previewKey}
          onOpenFile={canRailTab(role, 'files') ? onOpenFile : undefined}
          pages={pages}
          onOpenCode={openFile !== undefined && can(role, 'code:edit') ? (file, at) => openFile(file, at) : undefined}
        />
      )}
      renderFonts={() => (
        <DesktopFonts
          projectPath={projectPath}
          code={can(role, 'code:edit')}
          assets={can(role, 'panel:assets')}
          record={(step) => pushCommand({ label: step.label, undo: step.undo, redo: step.redo })}
          notify={(message) => showToast(message, 'success')}
          onOpenFile={canRailTab(role, 'files') ? onOpenFile : undefined}
        />
      )}
      renderSite={(view) => (
        <DesktopSiteSettings
          key={view}
          view={view}
          projectPath={projectPath}
          code={can(role, 'code:edit')}
          record={(step) => pushCommand({ label: step.label, undo: step.undo, redo: step.redo })}
          notify={(message) => showToast(message, 'success')}
          openFile={can(role, 'code:edit') ? openFile : undefined}
          config={can(role, 'panel:config')}
        />
      )}
      renderPackages={() => (
        <DesktopPackages
          projectPath={projectPath}
          code={can(role, 'code:edit')}
          record={(step) => pushCommand({ label: step.label, undo: step.undo, redo: step.redo })}
          openFile={can(role, 'code:edit') ? openFile : undefined}
        />
      )}
      renderConfig={() => (
        <DesktopConfigOptions
          projectPath={projectPath}
          code={can(role, 'code:edit')}
          record={(step) => pushCommand({ label: step.label, undo: step.undo, redo: step.redo })}
          notify={(message) => showToast(message, 'success')}
          openFile={can(role, 'code:edit') ? openFile : undefined}
        />
      )}
      renderInstructions={(context) => <InstructionsSections projectPath={projectPath} context={context} showToast={showToast} />}
      // The Agents view: the project's agent definitions; one opens in the Instructions editor over the canvas.
      renderAgents={() => <AgentsSettings projectPath={projectPath} />}
      renderRoot={(show) => <SettingsRailRows show={show} onOpenPanel={onOpenPanel} componentOpen={componentOpen} />}
    />
  );
}

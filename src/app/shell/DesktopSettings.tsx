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
import { DesktopRedirects } from './DesktopRedirects';
import { DesktopPackages } from './DesktopPackages';
import { DesktopConfigOptions } from './DesktopConfigOptions';
import { selectInstruction } from '../../features/instructions/instructionSelection';
import { shortcutOf } from '../railShortcuts';
import { useCurrentRole } from '../../lib/useCurrentRole';
import InstructionsSections from '../../features/instructions/InstructionsSections';
import ProjectSettingsPanel from '../../features/projectSettings/ProjectSettingsPanel';
import { AgentsSettings } from '../settings/AgentsSettings';
import { SettingsRailRows } from '../SettingsRailRows';
import type { RailPanelId } from '../railItems';
import type { CodeReveal } from '../../lib/codeReveal';
import { useMemo, useRef } from 'react';
import type { EnvSchemaHost } from '../../lib/envSchemaHost';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { desktopEnvSchemaHost } from './desktopEnvSchema';
import { desktopSettingTraceHost } from '../../ipc/settingTraceBridge';
import { SettingTraceContext, type SettingTraceHost } from '../../lib/settingTraceHost';

export default function DesktopSettings({
  projectPath,
  showToast,
  onOpenPanel,
  componentOpen,
  pushCommand,
  undo,
  openFile,
  previewKey,
  onOpenFile,
  pages,
}: {
  /** The project's pages as the Pages panel lists them, and how to show one there (the sitemap's rows). */
  readonly pages: SitemapPagesLink;
  /** Opens a project file in the code window (the Config and Redirects screens' "Open as code", the MCP header's file). */
  readonly openFile?: ((file: string, at?: CodeReveal) => void) | undefined;
  /** Changes when the project's preview starts, stops or restarts, so the robots.txt and sitemap views ask it again. */
  readonly previewKey: string;
  /** Opens a project file (project-relative) in the Files panel. */
  readonly onOpenFile: (file: string) => void;
  /** The app's undo, run by a toast's Undo (Redirects) so the history stays in step; undefined where there is none. */
  readonly undo?: (() => Promise<void>) | undefined;
  /** The app's undo, which the robots.txt, sitemap, font, config, redirect and package changes join. */
  readonly pushCommand: (command: { readonly label: string; readonly undo: () => Promise<void>; redo: () => Promise<void> }) => void;
  readonly projectPath: string;
  readonly showToast: (message: string, kind?: 'info' | 'success' | 'warning' | 'error') => void;
  /** Opens a rail panel a person moved into Settings, in the panel area. */
  readonly onOpenPanel: (panel: RailPanelId) => void;
  readonly componentOpen: boolean;
}) {
  const role = useCurrentRole();
  const views = settingsViewsOf(role);
  const traceHost = useSettingTraceHost(projectPath, can(role, 'code:edit') ? openFile : undefined, pushCommand, showToast);
  const envSchema = useEnvSchemaHost(projectPath, { code: can(role, 'code:edit') }, can(role, 'code:edit') ? openFile : undefined, pushCommand);
  return (
    // Every "Set in code" row under Settings traces its value to its source through this one host.
    <SettingTraceContext.Provider value={traceHost}>
      <ProjectSettingsPanel
        projectPath={projectPath}
        openFile={can(role, 'code:edit') ? openFile : undefined}
        envSchema={envSchema}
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
        renderRedirects={() => (
          <DesktopRedirects
            projectPath={projectPath}
            code={can(role, 'code:edit')}
            record={(step) => pushCommand({ label: step.label, undo: step.undo, redo: step.redo })}
            openFile={can(role, 'code:edit') ? openFile : undefined}
            config={can(role, 'panel:config')}
            undo={undo}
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
    </SettingTraceContext.Provider>
  );
}

// astro.config's environment settings for the Secrets view (their one home): read and written through the Config
// service, the app's undo and file opener read when used so the host is not rebuilt on every render.
function useEnvSchemaHost(
  projectPath: string,
  { code }: { readonly code: boolean },
  openFile: ((file: string, at?: CodeReveal) => void) | undefined,
  pushCommand: (command: { readonly label: string; readonly undo: () => Promise<void>; redo: () => Promise<void> }) => void,
): EnvSchemaHost {
  const translate = useTranslate();
  const latest = useRef({ openFile, pushCommand });
  latest.current = { openFile, pushCommand };
  const canOpen = openFile !== undefined;
  return useMemo(
    () =>
      desktopEnvSchemaHost({
        projectPath,
        code,
        translate,
        record: (step) => latest.current.pushCommand({ label: step.label, undo: step.undo, redo: step.redo }),
        openFile: canOpen ? (file, at) => latest.current.openFile?.(file, at) : undefined,
      }),
    [projectPath, code, canOpen, translate],
  );
}

// The trace host for Settings: only where the role may open code, since a trace shows the project's code. The
// app's undo, file opener and toasts are read when used, so the host is not rebuilt on every render.
function useSettingTraceHost(
  projectPath: string,
  openFile: ((file: string, at?: CodeReveal) => void) | undefined,
  pushCommand: (command: { readonly label: string; readonly undo: () => Promise<void>; redo: () => Promise<void> }) => void,
  showToast: (message: string, kind?: 'info' | 'success' | 'warning' | 'error') => void,
): SettingTraceHost | undefined {
  const latest = useRef({ openFile, pushCommand, showToast });
  latest.current = { openFile, pushCommand, showToast };
  const canOpen = openFile !== undefined;
  return useMemo(
    () =>
      canOpen
        ? desktopSettingTraceHost({
            projectPath,
            open: (file, at) => latest.current.openFile?.(file, at),
            record: (step) => latest.current.pushCommand({ label: step.label, undo: step.undo, redo: step.redo }),
            notify: (message) => latest.current.showToast(message, 'success'),
          })
        : undefined,
    [projectPath, canOpen],
  );
}

// The Settings rail panel on Desktop: the shared frame (ProjectSettingsShell.tsx) with the project's own views.
// Secrets and MCP read and write files through the main process; the Instructions view belongs to another
// feature, which features may not import, so the app layer hands it in (src/app/shell/DesktopSettings.tsx).
// Not the app's Settings screen (src/app/settings), which opens from the menu. Hosted Studio draws the same
// frame with views of its own, because it has no main process to ask.
import type { ReactNode } from 'react';
import type { SettingsSectionsContext, SettingsViewId } from '../../lib/settingsSections';
import McpTab from './McpTab';
import ProjectSettingsShell from './ProjectSettingsShell';
import SecretsTab from './SecretsTab';
import type { EnvSchemaHost } from '../../lib/envSchemaHost';

export interface ProjectSettingsPanelProps {
  readonly projectPath: string;
  /** Opens a project file in the code window (the MCP header's `.mcp.json`); undefined where the role may not open code. */
  readonly openFile?: ((file: string) => void) | undefined;
  /** The views the person's role may open, in the order the root lists them. */
  readonly views: readonly SettingsViewId[];
  /** Closes what a view opened in the main area when the person leaves it by Back or Escape. */
  readonly onLeaveView?: ((view: SettingsViewId) => void) | undefined;
  /** The chord that opens each view, shown on its root row. */
  readonly shortcuts?: Readonly<Partial<Record<SettingsViewId, string>>> | undefined;
  /** Draws the Instructions view's sections; called only for that view. */
  readonly renderInstructions: (context: SettingsSectionsContext) => ReactNode;
  /** Draws the robots.txt and sitemap editors (their own features, from the app layer); called only for those views. */
  readonly renderSearchFiles?: ((view: 'robots' | 'sitemap') => ReactNode) | undefined;
  /** Draws the Fonts screen (its own feature, from the app layer); called only for that view. */
  readonly renderFonts?: (() => ReactNode) | undefined;
  /** astro.config's environment declarations and "Check secrets on start", shown with the .env values. */
  readonly envSchema?: EnvSchemaHost | undefined;
  /** Draws the Redirects screen (its own feature, from the app layer); called only for that view. */
  readonly renderRedirects?: (() => ReactNode) | undefined;
  /** Draws the Packages screen (its own feature, from the app layer); called only for that view. */
  readonly renderPackages?: (() => ReactNode) | undefined;
  /** Draws the Config screen (its own feature, from the app layer); called only for that view. */
  readonly renderConfig?: (() => ReactNode) | undefined;
  /** Draws the Agents view (Settings > Agents, from the app layer); called only for that view. */
  readonly renderAgents?: (() => ReactNode) | undefined;
  /** Draws the root's rows (the app layer's reorderable list); the plain list of `views` when absent. */
  readonly renderRoot?: ((show: (view: SettingsViewId) => void) => ReactNode) | undefined;
}

export default function ProjectSettingsPanel({
  projectPath,
  openFile,
  views,
  renderInstructions,
  renderAgents,
  renderSearchFiles,
  renderFonts,
  renderRedirects,
  envSchema,
  renderPackages,
  renderConfig,
  renderRoot,
  onLeaveView,
  shortcuts,
}: ProjectSettingsPanelProps) {
  return (
    // Keyed by project: switching projects drops every revealed value, unsaved form and search with the panel's state.
    <ProjectSettingsShell
      key={projectPath}
      projectKey={projectPath}
      views={views}
      refreshable
      onLeaveView={onLeaveView}
      shortcuts={shortcuts}
      renderRoot={renderRoot}
      renderView={(view, context) => {
        switch (view) {
          case 'secrets':
            return <SecretsTab projectPath={projectPath} envSchema={envSchema} />;
          case 'mcp':
            return <McpTab projectPath={projectPath} openFile={openFile} />;
          case 'instructions':
            return renderInstructions(context);
          case 'agents':
            return renderAgents?.();
          case 'robots':
          case 'sitemap':
            return renderSearchFiles?.(view);
          case 'fonts':
            return renderFonts?.();
          case 'redirects':
            return renderRedirects?.();
          case 'packages':
            return renderPackages?.();
          case 'config':
            return renderConfig?.();
          case 'roles':
            // Desktop's Roles are in its Settings dialog; its root never lists this view.
            return undefined;
          default: {
            const exhaustive: never = view;
            return exhaustive;
          }
        }
      }}
    />
  );
}

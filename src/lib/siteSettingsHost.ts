// The narrow door between the Site settings screen and whoever holds the project: Electron on Desktop
// (src/ipc/siteSettingsBridge.ts). The screen knows nothing else about its host. What the person may do arrives
// here too, from their role; the host's own checks are what hold.
import type {
  SiteChanged,
  SiteChangeRequest,
  SitePlan,
  SiteResult,
  SiteRevertRequest,
  SiteSaveRequest,
  SiteSettingsState,
  SiteSource,
} from '../../shared/properties/siteSettings/siteSettingsContract';
import type { ConfigGroupId } from '../../shared/properties/configOptions/configGroups';
import type { SiteHostingHost } from './siteHostingHost';
import type { SiteIntegrationsHost } from './siteIntegrationsHost';

export interface SiteUndo {
  /** The step's name, as the app's undo shows it. */
  readonly label: string;
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
}

/** Look always; change (and the `{}` view) only with Code permission, because every change is to astro.config. */
export type SiteAccess = { readonly kind: 'change' } | { readonly kind: 'look'; readonly missing: 'code' };

export interface SiteSettingsHost {
  /** Names the project, for what is remembered between visits. */
  readonly project: string;
  readonly access: SiteAccess;
  readonly read: () => Promise<SiteResult<SiteSettingsState>>;
  readonly preview: (request: SiteChangeRequest) => Promise<SiteResult<SitePlan>>;
  readonly change: (request: SiteChangeRequest) => Promise<SiteResult<SiteChanged>>;
  readonly revert: (request: SiteRevertRequest) => Promise<SiteResult<SiteChanged>>;
  readonly readSource: () => Promise<SiteResult<SiteSource>>;
  readonly saveSource: (request: SiteSaveRequest) => Promise<SiteResult<SiteChanged>>;
  /** Hands the app an undo step for a change that was written. */
  readonly record: (step: SiteUndo) => void;
  /** Calls back when the project's files may have changed elsewhere; returns the way to stop. */
  readonly watch: (changed: () => void) => () => void;
  /** Opens a project file as code in the app; undefined where the host has no editor or the role no code. */
  readonly openFile: ((file: string) => void) | undefined;
  /** Opens another Settings view (Redirects, from the redirect count; Packages, from the add-ons). */
  readonly openView: (view: 'redirects' | 'packages') => void;
  /** Opens Settings > Config at a group; absent where the role has no Config screen. */
  readonly openConfig?: (group: ConfigGroupId) => void;
  /** The Hosting rows' changes (siteHostingHost.ts); absent where the host offers none, and the rows say so. */
  readonly hosting?: SiteHostingHost;
  /** The Add-ons rows' options and removal (siteIntegrationsHost.ts); absent where the host offers none. */
  readonly integrations?: SiteIntegrationsHost;
}

export function siteAccessOf(permissions: { readonly code: boolean }): SiteAccess {
  return permissions.code ? { kind: 'change' } : { kind: 'look', missing: 'code' };
}

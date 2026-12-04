// The narrow door between the Config screen and whoever holds the project: Electron on Desktop
// (src/ipc/configOptionsBridge.ts). The screen knows nothing else about its host. What the person may do arrives
// here too, from their role; the host's own checks are what hold. Look always, change (and the `{}` view) only with
// Code permission, because every change is to astro.config.
import type {
  ConfigChanged,
  ConfigChangeRequest,
  ConfigOptionsState,
  ConfigPlan,
  ConfigResult,
  ConfigRevertRequest,
  ConfigSaveRequest,
  ConfigSource,
} from '../../shared/properties/configOptions/configOptionsContract';
import type { SettingsAccess, SettingsUndo } from './settingsSteps';
import type { CodeReveal } from './codeReveal';
import type { SiteHostingHost } from './siteHostingHost';
import type { SiteIntegrationsHost } from './siteIntegrationsHost';

export type { SettingsAccess as ConfigAccess, SettingsUndo as ConfigUndo } from './settingsSteps';
export { settingsAccessOf as configAccessOf } from './settingsSteps';

/**
 * The Settings views a row or a search result may send the person to: the panel that owns what Config only shows
 * or links to (shared/properties/settingHomes.ts).
 */
export type ConfigOtherView = 'redirects' | 'packages' | 'fonts' | 'sitemap' | 'secrets';

export interface ConfigOptionsHost {
  /** Names the project, for what is remembered between visits. */
  readonly project: string;
  readonly access: SettingsAccess;
  readonly read: () => Promise<ConfigResult<ConfigOptionsState>>;
  readonly preview: (request: ConfigChangeRequest) => Promise<ConfigResult<ConfigPlan>>;
  readonly change: (request: ConfigChangeRequest) => Promise<ConfigResult<ConfigChanged>>;
  readonly revert: (request: ConfigRevertRequest) => Promise<ConfigResult<ConfigChanged>>;
  readonly readSource: () => Promise<ConfigResult<ConfigSource>>;
  readonly saveSource: (request: ConfigSaveRequest) => Promise<ConfigResult<ConfigChanged>>;
  /** Hands the app an undo step for a change that was written. */
  readonly record: (step: SettingsUndo) => void;
  /** Calls back when the project's files may have changed elsewhere; returns the way to stop. */
  readonly watch: (changed: () => void) => () => void;
  /**
   * Opens a project file as code in the app, at `at.line` (1-based, selected) when given; undefined where the host
   * has no editor or the role no code.
   */
  readonly openFile: ((file: string, at?: CodeReveal) => void) | undefined;
  readonly openView: (view: ConfigOtherView) => void;
  /** The Hosting rows' changes (hosting mode and adapter); absent where the host offers none, and the rows say so. */
  readonly hosting?: SiteHostingHost;
  /** The Add-ons row's options and removal; absent where the host offers none. */
  readonly integrations?: SiteIntegrationsHost;
}

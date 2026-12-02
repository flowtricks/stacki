// The narrow door between the Config screen and whoever holds the project: Electron on Desktop
// (src/ipc/configOptionsBridge.ts). The screen knows nothing else about its host. What the person may do arrives
// here too, from their role; the host's own checks are what hold. The access rule is Site settings' own: look
// always, change (and the `{}` view) only with Code permission, because every change is to astro.config.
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
import type { SiteAccess, SiteUndo } from './siteSettingsHost';
import type { CodeReveal } from './codeReveal';

export type { SiteAccess as ConfigAccess, SiteUndo as ConfigUndo } from './siteSettingsHost';
export { siteAccessOf as configAccessOf } from './siteSettingsHost';

/** The Settings views a row may send the person to: the screen that owns what the row only shows. */
export type ConfigOtherView = 'redirects' | 'packages';

export interface ConfigOptionsHost {
  /** Names the project, for what is remembered between visits. */
  readonly project: string;
  readonly access: SiteAccess;
  readonly read: () => Promise<ConfigResult<ConfigOptionsState>>;
  readonly preview: (request: ConfigChangeRequest) => Promise<ConfigResult<ConfigPlan>>;
  readonly change: (request: ConfigChangeRequest) => Promise<ConfigResult<ConfigChanged>>;
  readonly revert: (request: ConfigRevertRequest) => Promise<ConfigResult<ConfigChanged>>;
  readonly readSource: () => Promise<ConfigResult<ConfigSource>>;
  readonly saveSource: (request: ConfigSaveRequest) => Promise<ConfigResult<ConfigChanged>>;
  /** Hands the app an undo step for a change that was written. */
  readonly record: (step: SiteUndo) => void;
  /** Calls back when the project's files may have changed elsewhere; returns the way to stop. */
  readonly watch: (changed: () => void) => () => void;
  /**
   * Opens a project file as code in the app, at `at.line` (1-based, selected) when given; undefined where the host
   * has no editor or the role no code.
   */
  readonly openFile: ((file: string, at?: CodeReveal) => void) | undefined;
  readonly openView: (view: ConfigOtherView) => void;
}

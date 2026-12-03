// The narrow door between the Redirects screen and whoever holds the project: Electron on Desktop
// (src/ipc/redirectsBridge.ts). What the person may do arrives here too, from their role; the host's own checks
// are what hold.
import type {
  RedirectsChanged,
  RedirectsChangeRequest,
  RedirectsPlan,
  RedirectsResult,
  RedirectsRevertRequest,
  RedirectsSaveRequest,
  RedirectsSource,
  RedirectsState,
} from '../../shared/properties/redirects/redirectsContract';
import type { SettingsUndo } from './settingsSteps';

/**
 * `all`: every list, and the `{}` view. `file`: Site settings without Code may change a `_redirects` list (a
 * published file, not code) but not astro.config's, and sees no code.
 */
export type RedirectsAccess = { readonly kind: 'all' } | { readonly kind: 'file' };

export interface RedirectsHost {
  readonly project: string;
  readonly access: RedirectsAccess;
  readonly read: () => Promise<RedirectsResult<RedirectsState>>;
  readonly preview: (request: RedirectsChangeRequest) => Promise<RedirectsResult<RedirectsPlan>>;
  readonly change: (request: RedirectsChangeRequest) => Promise<RedirectsResult<RedirectsChanged>>;
  readonly revert: (request: RedirectsRevertRequest) => Promise<RedirectsResult<RedirectsChanged>>;
  readonly readSource: () => Promise<RedirectsResult<RedirectsSource>>;
  readonly saveSource: (request: RedirectsSaveRequest) => Promise<RedirectsResult<RedirectsChanged>>;
  readonly record: (step: SettingsUndo) => void;
  readonly watch: (changed: () => void) => () => void;
  /** Opens a project file as code in the app; undefined where the host has no editor or the role no code. */
  readonly openFile: ((file: string) => void) | undefined;
  /** The app's own undo, which a toast's Undo runs so the history stays in step; undefined where there is none. */
  readonly undo: (() => Promise<void>) | undefined;
  /** Opens Settings > Config at Astro's redirect options (building redirect pages); undefined where the role has no Config. */
  readonly openAstroOptions: (() => void) | undefined;
}

export function redirectsAccessOf(permissions: { readonly code: boolean }): RedirectsAccess {
  return permissions.code ? { kind: 'all' } : { kind: 'file' };
}

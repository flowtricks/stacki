// The narrow door between the Packages screen and whoever holds the project: Electron on Desktop
// (src/ipc/packagesBridge.ts). The screen knows nothing else about its host. What the person may do arrives here too,
// from their role; the host's own checks are what hold. A host that cannot run installs (hosted Studio) says so in
// the state it describes (`canRun`), and the screen shows status only.
import type {
  JobStatus,
  OnlineCheck,
  PackageDetails,
  PackageFlag,
  PackagesChangeRequest,
  PackagesPlan,
  PackagesResult,
  PackagesStartRequest,
  PackagesState,
  SearchHit,
} from '../../shared/properties/packages/packagesContract';
import type { CodeReveal } from './codeReveal';

export interface PackagesUndo {
  /** The step's name, as the app's undo shows it. */
  readonly label: string;
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
}

/** Look always; change only with Code permission as well, because every change rewrites package.json. */
export type PackagesAccess = { readonly kind: 'change' } | { readonly kind: 'look'; readonly missing: 'code' };

export interface PackagesHost {
  /** Names the project, for what is remembered between visits. */
  readonly project: string;
  readonly access: PackagesAccess;
  readonly read: () => Promise<PackagesResult<PackagesState>>;
  readonly consent: (request: { readonly check: OnlineCheck; readonly allow: boolean }) => Promise<PackagesResult<PackagesState>>;
  readonly check: () => Promise<PackagesResult<PackagesState>>;
  readonly search: (text: string) => Promise<PackagesResult<readonly SearchHit[]>>;
  readonly details: (name: string) => Promise<PackagesResult<PackageDetails>>;
  /** Whether search results are deprecated, for the names on screen; an unknown one is left out. */
  readonly flags: (names: readonly string[]) => Promise<PackagesResult<readonly PackageFlag[]>>;
  readonly plan: (request: PackagesChangeRequest) => Promise<PackagesResult<PackagesPlan>>;
  readonly start: (request: PackagesStartRequest) => Promise<PackagesResult<{ readonly id: string }>>;
  readonly job: () => Promise<PackagesResult<JobStatus>>;
  readonly cancel: () => Promise<PackagesResult<{ readonly cancelled: true }>>;
  /** Hands the app an undo step for a change that was kept. */
  readonly record: (step: PackagesUndo) => void;
  /** Calls back when the project's files may have changed elsewhere; returns the way to stop. */
  readonly watch: (changed: () => void) => () => void;
  /**
   * Opens a project file as code in the app, at a place when given (the window centres and bands its line, and steps
   * through the file's other places); undefined where the host has no editor or the role no code.
   */
  readonly openFile: ((file: string, at?: CodeReveal) => void) | undefined;
  /** Opens the Fonts screen, which adds fonts better than a bare install; undefined where the host has none. */
  readonly openFonts: (() => void) | undefined;
}

export function packagesAccessOf(permissions: { readonly code: boolean }): PackagesAccess {
  return permissions.code ? { kind: 'change' } : { kind: 'look', missing: 'code' };
}

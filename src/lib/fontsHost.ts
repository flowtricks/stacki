// The narrow door between the Fonts screen and whoever holds the project: Electron on Desktop
// (src/ipc/fontsBridge.ts). The screen knows nothing else about its host. What the person may do arrives here
// too, from their role; the host's own checks are what hold.
import type {
  FontInspection,
  FontInspectRequest,
  FontPlan,
  FontRevertRequest,
  FontsChanged,
  FontSetupRequest,
  FontsResult,
  FontsState,
} from '../../shared/properties/fonts/fontsContract';

export interface FontsUndo {
  /** The step's name, as the app's undo shows it. */
  readonly label: string;
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
}

/** What the person may do here: look always; add a font only with Fonts, Code and Assets together. */
export type FontsAccess = { readonly kind: 'change' } | { readonly kind: 'look'; readonly missing: 'code' | 'assets' | 'both' | 'studio' };

export interface FontsHost {
  /** Names the project, for what is remembered between visits. */
  readonly project: string;
  readonly access: FontsAccess;
  readonly read: () => Promise<FontsResult<FontsState>>;
  readonly inspect: (request: FontInspectRequest) => Promise<FontsResult<FontInspection>>;
  /** Opens the system file picker; an empty inspection when the person cancels. */
  readonly choose: () => Promise<FontsResult<FontInspection>>;
  /** The absolute path of a dropped file, where the platform gives one. */
  readonly pathOf: (file: File) => string | undefined;
  readonly preview: (request: FontSetupRequest) => Promise<FontsResult<FontPlan>>;
  readonly setUp: (request: FontSetupRequest) => Promise<FontsResult<FontsChanged>>;
  readonly revert: (request: FontRevertRequest) => Promise<FontsResult<FontsChanged>>;
  /** Hands the app an undo step for a change that was written. */
  readonly record: (step: FontsUndo) => void;
  /** Calls back when the project's files may have changed elsewhere; returns the way to stop. */
  readonly watch: (changed: () => void) => () => void;
}

/** Fonts, Code and Assets decide what the screen offers (the approved rule: changes add files and change code). */
export function fontsAccessOf(permissions: { readonly code: boolean; readonly assets: boolean }): FontsAccess {
  if (permissions.code) {
    return permissions.assets ? { kind: 'change' } : { kind: 'look', missing: 'assets' };
  }
  return permissions.assets ? { kind: 'look', missing: 'code' } : { kind: 'look', missing: 'both' };
}

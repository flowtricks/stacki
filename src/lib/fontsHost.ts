// The narrow door between the Fonts screen and whoever holds the project: Electron on Desktop
// (src/ipc/fontsBridge.ts). The screen knows nothing else about its host. What the person may do arrives here
// too, from their role; the host's own checks are what hold.
import type { FontCatalog, OnlinePreviewRequest } from '../../shared/properties/fonts/fontCatalog';
import type { CatalogRequest, PackageFonts } from '../../shared/properties/fonts/fontProviderRequests';
import type { FontCapabilities, FontCapabilitiesRequest } from '../../shared/properties/fonts/fontCapabilities';
import type { FontChangeRequest, FontFileSampleRequest, FontRecoverRequest, FontSample, FontSampleRequest } from '../../shared/properties/fonts/fontChanges';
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
  /** A change to a font already set up, previewed as Review changes, then made. */
  readonly previewChange: (request: FontChangeRequest) => Promise<FontsResult<FontPlan>>;
  readonly change: (request: FontChangeRequest) => Promise<FontsResult<FontsChanged>>;
  /** Puts back, or forgets, a change a crash left half written. */
  readonly recover: (request: FontRecoverRequest) => Promise<FontsResult<FontsChanged>>;
  /** A provider's list of families, downloaded by the host once the person agreed to contact that provider. */
  readonly catalog: (request: CatalogRequest) => Promise<FontsResult<FontCatalog>>;
  /** The font packages the project lists, for the npm provider; nothing is fetched. */
  readonly packageFonts: () => Promise<FontsResult<PackageFonts>>;
  /** One face of a catalog family, as checked bytes. */
  readonly onlinePreview: (request: OnlinePreviewRequest) => Promise<FontsResult<{ readonly bytes: Uint8Array }>>;
  /** What a configured font supports (its character sets, axes, features, characters), for the card's fields. */
  readonly capabilities: (request: FontCapabilitiesRequest) => Promise<FontsResult<FontCapabilities>>;
  /** A configured font's own files, to draw it in itself. */
  readonly sample: (request: FontSampleRequest) => Promise<FontsResult<FontSample>>;
  /** A font file in the project that is not set up yet, read by the separate reading process, to draw it in itself. */
  readonly fileSample: (request: FontFileSampleRequest) => Promise<FontsResult<FontSample>>;
  /** Opens the Packages screen, where a font package is added; undefined where the host has none. */
  readonly openPackages: (() => void) | undefined;
  /** Shows a project file in the Files panel, at a line when given; undefined where the host has no Files panel. */
  readonly openFile: ((file: string, line: number | undefined) => void) | undefined;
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

// The Fonts screen's one service, called by Desktop's IPC handlers. It describes a project's fonts, checks
// files a person adds, previews and makes a setup, and undoes it. It holds the permission rule: looking needs
// the Fonts permission; adding files needs Assets as well; a setup and its undo need Fonts, Code and Assets,
// because they add files and change code. Desktop gives its own person every permission (it does not enforce
// roles) and its screen offers only what a previewed role allows; a host that serves others passes theirs.
// Searching the online catalog and drawing previews need only the Fonts permission: they change nothing.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import type { Digest } from '../../../shared/core/brand';
import { err, ok } from '../../../shared/core/result';
import type { FontCatalog, OnlinePreviewRequest } from '../../../shared/properties/fonts/fontCatalog';
import type { CatalogRequest, PackageFonts } from '../../../shared/properties/fonts/fontProviderRequests';
import type { FontCapabilities, FontCapabilitiesRequest } from '../../../shared/properties/fonts/fontCapabilities';
import type { FontChangeRequest, FontFileSampleRequest, FontRecoverRequest, FontSample, FontSampleRequest } from '../../../shared/properties/fonts/fontChanges';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import type {
  FontInspection,
  FontInspectRequest,
  FontPlan,
  FontRevertRequest,
  FontsChanged,
  FontSetupRequest,
  FontsResult,
  FontsState,
} from '../../../shared/properties/fonts/fontsContract';
import { projectPath } from '../seo/seoFiles';
import { UnreadableFileError } from '../seo/seoStore';
import { planFontChange, type ChangePlan, type ChangeContext } from './fontChangePlan';
import { projectExists } from './fontFiles';
import type { FontJournal } from './fontJournal';
import { planMigration } from './fontMigrate';
import type { OnlineFonts } from './fontOnline';
import { packageFontsOf } from './fontPackages';
import { capabilitiesOf } from './fontCapabilities';
import type { FontReader } from './fontReader';
import { recoverUnfinished } from './fontRecovery';
import { fileSampleOf, SampleQueue, sampleOf, type CachedFace } from './fontSamples';
import { scanFonts, type FontScan } from './fontScan';
import { planFontSetup, type SetupContext, type SetupPlan } from './fontSetup';
import { bytesDigest, FontStaging, type ChosenFile, type ExistingFonts } from './fontStaging';
import { describeFonts } from './fontState';
import { applyStep, FontUndoStore, revertStep, type FontFileChange, type FontFilePort } from './fontStore';

export interface FontCaller {
  readonly fonts: boolean;
  readonly code: boolean;
  readonly assets: boolean;
}

export interface FontHost {
  readonly port: (root: string) => FontFilePort;
  /** Reads font files in a separate process (fontReader.ts). */
  readonly reader: FontReader;
  readonly journal: FontJournal;
  readonly online: OnlineFonts;
}

/** What the service needs beyond the open project: the reading process, the recovery journal, the online catalog. */
export type FontServices = Pick<FontHost, 'reader' | 'journal' | 'online'>;

/** A project file's bytes within the upload limit; undefined when it is missing, too large or not a plain file. */
function readBytes(root: string, file: string): Uint8Array | undefined {
  const absolute = projectPath(root, file);
  try {
    if (absolute === undefined || !fs.lstatSync(absolute).isFile() || fs.statSync(absolute).size > FONT_LIMITS.fileBytesMax) {
      return undefined;
    }
    return fs.readFileSync(absolute);
  } catch {
    return undefined;
  }
}

function existingFonts(root: string, scan: FontScan): ExistingFonts {
  return scan.fontFiles.map((each) => ({
    file: each.file,
    bytes: each.bytes,
    digest: (): Digest | undefined => {
      const absolute = projectPath(root, each.file);
      try {
        return absolute === undefined ? undefined : bytesDigest(fs.readFileSync(absolute));
      } catch {
        return undefined;
      }
    },
  }));
}

export class FontService {
  private readonly staging: FontStaging;
  private readonly undo = new FontUndoStore();
  private readonly memo = new Map<string, CachedFace | undefined>();
  /** Loose files' previews: a few read at once, the rest wait their turn, and the queue itself is bounded. */
  private readonly fileSamples = new SampleQueue();

  constructor(private readonly host: FontHost) {
    this.staging = new FontStaging(host.reader);
  }

  private describe(root: string, scan: FontScan = scanFonts(root)): FontsState {
    const journal = this.host.journal.read(root);
    return describeFonts(scan, journal.kind === 'none' ? undefined : journal.entries.map((entry) => entry.file).slice(0, FONT_LIMITS.batchFilesMax + 8));
  }

  read(root: string, caller: FontCaller): FontsResult<FontsState> {
    if (!caller.fonts) {
      return err({ code: 'needs-permission' });
    }
    return ok(this.describe(root));
  }

  async inspect(root: string, request: FontInspectRequest, caller: FontCaller): Promise<FontsResult<FontInspection>> {
    if (!caller.fonts || !caller.assets) {
      return err({ code: 'needs-permission' });
    }
    // Project files are resolved inside the project only: no `..`, no symbolic link on the way.
    const inProject = request.projectFiles.map((file): ChosenFile => {
      const absolute = projectPath(root, file);
      const name = path.posix.basename(file);
      return absolute === undefined ? { kind: 'unreachable', name } : { kind: 'path', path: absolute, name };
    });
    const dropped = request.paths.map((file): ChosenFile => ({ kind: 'path', path: file, name: path.basename(file) }));
    const chosen = [...dropped, ...inProject];
    assert(chosen.length === request.paths.length + request.projectFiles.length, 'Every requested file is inspected');
    return ok(await this.staging.inspectChosen(chosen, existingFonts(root, scanFonts(root))));
  }

  /** A font file in the project not set up yet, drawn in itself: read in the separate process, bounded, never sent elsewhere. */
  async fileSample(root: string, request: FontFileSampleRequest, caller: FontCaller): Promise<FontsResult<FontSample>> {
    if (!caller.fonts) {
      return err({ code: 'needs-permission' });
    }
    return ok(await this.fileSamples.run(() => fileSampleOf({ root, reader: this.host.reader }, request.file)));
  }

  private setupContext(root: string, scan: FontScan): SetupContext {
    const existing = existingFonts(root, scan);
    const port = this.host.port(root);
    return {
      state: this.describe(root, scan),
      configFile: scan.configFile,
      readText: port.readText,
      exists: (file) => projectExists(root, file),
      staged: (face) => this.staging.get(face.token),
      fontFiles: scan.fontFiles,
      existing: (font) => existing.find((each) => each.bytes === font.bytes.length && each.digest() === font.digest)?.file,
    };
  }

  private write(root: string, changes: readonly FontFileChange[]): FontsResult<FontsChanged> {
    const written = applyStep(this.host.port(root), changes, this.host.journal.forProject(root));
    if (!written.ok) {
      return written;
    }
    const undo = this.undo.record({ root, changes });
    return ok({ state: this.describe(root), undo });
  }

  private planChange(root: string, request: FontChangeRequest, caller: FontCaller): FontsResult<ChangePlan> {
    if (!caller.fonts || !caller.code || !caller.assets) {
      return err({ code: 'needs-permission' });
    }
    const scan = scanFonts(root);
    const context: ChangeContext = { ...this.setupContext(root, scan), scan, readBytes: (file) => readBytes(root, file) };
    try {
      return request.kind === 'migrate' ? planMigration(context, request) : planFontChange(context, request);
    } catch (failure: unknown) {
      if (failure instanceof UnreadableFileError) {
        return err({ code: 'unreadable' });
      }
      throw failure;
    }
  }

  previewChange(root: string, request: FontChangeRequest, caller: FontCaller): FontsResult<FontPlan> {
    const planned = this.planChange(root, request, caller);
    return planned.ok ? ok({ changes: planned.value.views, notes: planned.value.notes }) : planned;
  }

  change(root: string, request: FontChangeRequest, caller: FontCaller): FontsResult<FontsChanged> {
    const planned = this.planChange(root, request, caller);
    return planned.ok ? this.write(root, planned.value.changes) : planned;
  }

  /** Puts back, or forgets, a change a crash left half written. Neither joins undo: it is a repair. */
  recover(root: string, request: FontRecoverRequest, caller: FontCaller): FontsResult<FontsChanged> {
    if (!caller.fonts || !caller.code || !caller.assets) {
      return err({ code: 'needs-permission' });
    }
    if (request.action === 'keep') {
      this.host.journal.clear(root);
      return ok({ state: this.describe(root), undo: undefined });
    }
    const recovered = recoverUnfinished({ root, port: this.host.port(root), journal: this.host.journal, exists: (file) => projectExists(root, file) });
    return recovered.ok ? ok({ state: this.describe(root), undo: undefined }) : recovered;
  }

  catalog(request: CatalogRequest, caller: FontCaller): Promise<FontsResult<FontCatalog>> {
    return caller.fonts ? this.host.online.catalog(request) : Promise.resolve(err({ code: 'needs-permission' }));
  }

  /** The font packages the project lists, for the npm provider; read from the project only, nothing is fetched. */
  packageFonts(root: string, caller: FontCaller): FontsResult<PackageFonts> {
    return caller.fonts ? ok(packageFontsOf(root)) : err({ code: 'needs-permission' });
  }

  onlinePreview(request: OnlinePreviewRequest, caller: FontCaller): Promise<FontsResult<{ readonly bytes: Uint8Array }>> {
    return caller.fonts ? this.host.online.preview(request) : Promise.resolve(err({ code: 'needs-permission' }));
  }

  async sample(root: string, request: FontSampleRequest, caller: FontCaller): Promise<FontsResult<FontSample>> {
    if (!caller.fonts) {
      return err({ code: 'needs-permission' });
    }
    const family = this.describe(root).families.find((each) => each.kind === 'family' && each.cssVariable === request.cssVariable);
    if (family === undefined || family.kind !== 'family') {
      return err({ code: 'not-found' });
    }
    return ok(await sampleOf({ root, reader: this.host.reader, online: this.host.online, memo: this.memo }, family, request));
  }

  /** What a configured font supports, so the card offers only that (fontCapabilities.ts). */
  async capabilities(root: string, request: FontCapabilitiesRequest, caller: FontCaller): Promise<FontsResult<FontCapabilities>> {
    if (!caller.fonts) {
      return err({ code: 'needs-permission' });
    }
    const family = this.describe(root).families.find((each) => each.kind === 'family' && each.cssVariable === request.cssVariable);
    if (family === undefined || family.kind !== 'family') {
      return err({ code: 'not-found' });
    }
    return ok(await capabilitiesOf({ root, reader: this.host.reader, online: this.host.online, memo: this.memo }, family, request));
  }

  private plan(root: string, request: FontSetupRequest, caller: FontCaller): FontsResult<SetupPlan> {
    if (!caller.fonts || !caller.code || !caller.assets) {
      return err({ code: 'needs-permission' });
    }
    const scan = scanFonts(root);
    try {
      return planFontSetup(this.setupContext(root, scan), request);
    } catch (failure: unknown) {
      if (failure instanceof UnreadableFileError) {
        return err({ code: 'unreadable' });
      }
      throw failure;
    }
  }

  preview(root: string, request: FontSetupRequest, caller: FontCaller): FontsResult<FontPlan> {
    const planned = this.plan(root, request, caller);
    return planned.ok ? ok({ changes: planned.value.views, notes: [] }) : planned;
  }

  setUp(root: string, request: FontSetupRequest, caller: FontCaller): FontsResult<FontsChanged> {
    const planned = this.plan(root, request, caller);
    if (!planned.ok) {
      return planned;
    }
    const { changes } = planned.value;
    assert(changes.length > 0, 'A setup always edits the config');
    return this.write(root, changes);
  }

  revert(root: string, request: FontRevertRequest, caller: FontCaller): FontsResult<FontsChanged> {
    if (!caller.fonts || !caller.code || !caller.assets) {
      return err({ code: 'needs-permission' });
    }
    const step = this.undo.get(request.token);
    if (step === undefined || step.root !== root) {
      return err({ code: 'undo-gone' });
    }
    const port = this.host.port(root);
    const journal = this.host.journal.forProject(root);
    const written = request.direction === 'undo' ? revertStep(port, step.changes, journal) : applyStep(port, step.changes, journal);
    return written.ok ? ok({ state: this.describe(root), undo: request.token }) : written;
  }
}

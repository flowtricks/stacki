// The Fonts screen's one service, called by Desktop's IPC handlers. It describes a project's fonts, checks
// files a person adds, previews and makes a setup, and undoes it. It holds the permission rule: looking needs
// the Fonts permission; adding files needs Assets as well; a setup and its undo need Fonts, Code and Assets,
// because they add files and change code. Desktop gives its own person every permission (it does not enforce
// roles) and its screen offers only what a previewed role allows; a host that serves others passes theirs.
import * as fs from 'node:fs';
import { assert } from '../../../shared/core/assert';
import type { Digest } from '../../../shared/core/brand';
import { err, ok } from '../../../shared/core/result';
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
import { projectExists } from './fontFiles';
import { scanFonts, type FontScan } from './fontScan';
import { planFontSetup, type SetupPlan } from './fontSetup';
import { bytesDigest, FontStaging, type ExistingFonts } from './fontStaging';
import { describeFonts } from './fontState';
import { applyStep, FontUndoStore, revertStep, type FontFilePort } from './fontStore';

export interface FontCaller {
  readonly fonts: boolean;
  readonly code: boolean;
  readonly assets: boolean;
}

export interface FontHost {
  readonly port: (root: string) => FontFilePort;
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
  private readonly staging = new FontStaging();
  private readonly undo = new FontUndoStore();

  constructor(private readonly host: FontHost) {}

  read(root: string, caller: FontCaller): FontsResult<FontsState> {
    if (!caller.fonts) {
      return err({ code: 'needs-permission' });
    }
    return ok(describeFonts(scanFonts(root)));
  }

  inspect(root: string, request: FontInspectRequest, caller: FontCaller): FontsResult<FontInspection> {
    if (!caller.fonts || !caller.assets) {
      return err({ code: 'needs-permission' });
    }
    return ok(this.staging.inspect(request.paths, existingFonts(root, scanFonts(root))));
  }

  private plan(root: string, request: FontSetupRequest, caller: FontCaller): FontsResult<SetupPlan> {
    if (!caller.fonts || !caller.code || !caller.assets) {
      return err({ code: 'needs-permission' });
    }
    const scan = scanFonts(root);
    const existing = existingFonts(root, scan);
    const port = this.host.port(root);
    try {
      return planFontSetup(
        {
          state: describeFonts(scan),
          configFile: scan.configFile,
          readText: port.readText,
          exists: (file) => projectExists(root, file),
          staged: (face) => this.staging.get(face.token),
          fontFiles: scan.fontFiles,
          existing: (font) => existing.find((each) => each.bytes === font.bytes.length && each.digest() === font.digest)?.file,
        },
        request,
      );
    } catch (failure: unknown) {
      if (failure instanceof UnreadableFileError) {
        return err({ code: 'unreadable' });
      }
      throw failure;
    }
  }

  preview(root: string, request: FontSetupRequest, caller: FontCaller): FontsResult<FontPlan> {
    const planned = this.plan(root, request, caller);
    return planned.ok ? ok({ changes: planned.value.views }) : planned;
  }

  setUp(root: string, request: FontSetupRequest, caller: FontCaller): FontsResult<FontsChanged> {
    const planned = this.plan(root, request, caller);
    if (!planned.ok) {
      return planned;
    }
    const { changes } = planned.value;
    assert(changes.length > 0, 'A setup always edits the config');
    const written = applyStep(this.host.port(root), changes);
    if (!written.ok) {
      return written;
    }
    const undo = this.undo.record({ root, changes });
    return ok({ state: describeFonts(scanFonts(root)), undo });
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
    const written = request.direction === 'undo' ? revertStep(port, step.changes) : applyStep(port, step.changes);
    return written.ok ? ok({ state: describeFonts(scanFonts(root)), undo: request.token }) : written;
  }
}

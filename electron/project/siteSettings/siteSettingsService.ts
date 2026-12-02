// The Site settings screen's one service, called by Desktop's IPC handlers. It describes what astro.config
// says, previews a change (the lines it takes out and puts in, and what it affects), writes it as one step,
// undoes it, and serves the `{}` view's source. It holds the permission rule: looking needs the Site settings
// permission; any write needs Code as well, because it changes astro.config. Desktop gives its own person every
// permission (it does not enforce roles) and its screen offers only what a previewed role allows; a host that
// serves others passes theirs.
import { assert } from '../../../shared/core/assert';
import { err, ok } from '../../../shared/core/result';
import { previewOf } from '../../../shared/properties/siteSettings/changePreview';
import type {
  SiteChanged,
  SiteChangeRequest,
  SitePlan,
  SiteResult,
  SiteRevertRequest,
  SiteSaveRequest,
  SiteSettingsState,
  SiteSource,
} from '../../../shared/properties/siteSettings/siteSettingsContract';
import { SITE_SETTINGS_LIMITS } from '../../../shared/properties/siteSettings/siteSettingsLimits';
import { readConfigTree } from '../astroConfig/configAst';
import { applyTextStep, revertTextStep, TextUndoStore, type TextChange, type TextFilePort } from '../changeSteps/textSteps';
import { textDigest } from '../seo/seoFiles';
import { UnreadableFileError } from '../seo/seoStore';
import { siteImpact } from './siteImpact';
import { plannedConfig } from './siteSettingsPlan';
import { describeSite, readSiteConfig, siteRevision, type SiteConfig } from './siteSettingsState';

export interface SiteCaller {
  readonly siteSettings: boolean;
  readonly code: boolean;
}

export interface SiteHost {
  readonly port: (root: string) => TextFilePort;
}

type Planned = { readonly config: SiteConfig; readonly file: string; readonly before: string; readonly after: string };

export class SiteSettingsService {
  private readonly undo = new TextUndoStore(SITE_SETTINGS_LIMITS.undoEntriesMax);

  constructor(private readonly host: SiteHost) {}

  read(root: string, caller: SiteCaller): SiteResult<SiteSettingsState> {
    if (!caller.siteSettings) {
      return err({ code: 'needs-permission' });
    }
    return ok(describeSite(readSiteConfig(root)));
  }

  private plan(root: string, request: SiteChangeRequest, caller: SiteCaller): SiteResult<Planned> {
    if (!caller.siteSettings || !caller.code) {
      return err({ code: 'needs-permission' });
    }
    const config = readSiteConfig(root);
    const state = describeSite(config);
    if (state.block !== undefined) {
      return err({ code: 'blocked' });
    }
    if (state.revision !== request.revision) {
      return err({ code: 'changed' });
    }
    const file = config.configFile;
    const before = config.configText;
    assert(file !== undefined, 'A config that may be written exists');
    assert(before !== undefined, 'A config that may be written was read');
    const after = plannedConfig(before, request.changes);
    return after.ok ? ok({ config, file, before, after: after.value }) : after;
  }

  preview(root: string, request: SiteChangeRequest, caller: SiteCaller): SiteResult<SitePlan> {
    const planned = this.plan(root, request, caller);
    if (!planned.ok) {
      return planned;
    }
    const { config, file, before, after } = planned.value;
    return ok({ changes: before === after ? [] : [previewOf(file, before, after)], impact: siteImpact(config, after, request.changes) });
  }

  change(root: string, request: SiteChangeRequest, caller: SiteCaller): SiteResult<SiteChanged> {
    const planned = this.plan(root, request, caller);
    if (!planned.ok) {
      return planned;
    }
    const { file, before, after } = planned.value;
    if (before === after) {
      return ok({ state: describeSite(readSiteConfig(root)), undo: undefined });
    }
    return this.write(root, [{ file, before, after }]);
  }

  private write(root: string, changes: readonly TextChange[]): SiteResult<SiteChanged> {
    try {
      const written = applyTextStep(this.host.port(root), changes);
      if (!written.ok) {
        return err({ code: written.error });
      }
    } catch (failure: unknown) {
      if (failure instanceof UnreadableFileError) {
        return err({ code: 'unreadable' });
      }
      throw failure;
    }
    const undo = this.undo.record({ root, changes });
    return ok({ state: describeSite(readSiteConfig(root)), undo });
  }

  revert(root: string, request: SiteRevertRequest, caller: SiteCaller): SiteResult<SiteChanged> {
    if (!caller.siteSettings || !caller.code) {
      return err({ code: 'needs-permission' });
    }
    const step = this.undo.get(request.token);
    if (step === undefined || step.root !== root) {
      return err({ code: 'undo-gone' });
    }
    const port = this.host.port(root);
    try {
      const written = request.direction === 'undo' ? revertTextStep(port, step.changes) : applyTextStep(port, step.changes);
      return written.ok ? ok({ state: describeSite(readSiteConfig(root)), undo: request.token }) : err({ code: written.error });
    } catch (failure: unknown) {
      if (failure instanceof UnreadableFileError) {
        return err({ code: 'unreadable' });
      }
      throw failure;
    }
  }

  /** The config's text for the `{}` view; writable only with Code permission. */
  readSource(root: string, caller: SiteCaller): SiteResult<SiteSource> {
    if (!caller.siteSettings || !caller.code) {
      return err({ code: 'needs-permission' });
    }
    const config = readSiteConfig(root);
    if (config.configFile === undefined) {
      return err({ code: 'not-found' });
    }
    if (config.configText === undefined) {
      return err({ code: 'unreadable' });
    }
    return ok({ file: config.configFile, text: config.configText, revision: textDigest(config.configText), writable: true });
  }

  /** Saves the `{}` view's text: only over the text it was opened on, and only text that still reads as code. */
  saveSource(root: string, request: SiteSaveRequest, caller: SiteCaller): SiteResult<SiteChanged> {
    if (!caller.siteSettings || !caller.code) {
      return err({ code: 'needs-permission' });
    }
    const config = readSiteConfig(root);
    if (config.configFile === undefined) {
      return err({ code: 'not-found' });
    }
    if (config.configText === undefined) {
      return err({ code: 'unreadable' });
    }
    if (textDigest(config.configText) !== request.revision) {
      return err({ code: 'changed' });
    }
    if (readConfigTree(request.text) === undefined) {
      return err({ code: 'invalid' });
    }
    if (request.text === config.configText) {
      return ok({ state: describeSite(config), undo: undefined });
    }
    assert(siteRevision(config) !== siteRevision({ ...config, configText: request.text }), 'A different text is a different revision');
    return this.write(root, [{ file: config.configFile, before: config.configText, after: request.text }]);
  }
}

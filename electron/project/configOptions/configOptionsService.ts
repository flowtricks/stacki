// The Config screen's one service, called by Desktop's IPC handlers. It describes what astro.config says about
// every option of the catalog, previews a change (the lines it takes out and puts in), writes it as one step,
// undoes it, and serves the `{}` view's source. Same rules as Site settings, whose reader, revision, write step and
// undo store it shares: looking needs the Config permission; any write needs Code as well, because it changes
// astro.config; writes are offered only where Site settings offers them (Astro 7, a config written as an object).
// A write is one file, astro.config, replaced atomically by the host's port and read back: a crash leaves the old
// text or the new one, never half of each, so it needs no recovery journal (Fonts keeps one because it writes
// several files). Preview restarts follow the existing rule: an astro.config edit restarts the preview.
import { assert } from '../../../shared/core/assert';
import { err, ok } from '../../../shared/core/result';
import { configOption, supportedOn } from '../../../shared/properties/configOptions/configCatalog';
import type {
  ConfigChanged,
  ConfigChangeRequest,
  ConfigOptionsState,
  ConfigPlan,
  ConfigResult,
  ConfigRevertRequest,
  ConfigSaveRequest,
  ConfigSource,
} from '../../../shared/properties/configOptions/configOptionsContract';
import { CONFIG_OPTIONS_LIMITS } from '../../../shared/properties/configOptions/configOptionsLimits';
import { previewOf } from '../../../shared/properties/siteSettings/changePreview';
import type { SiteImpact } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { readConfigTree } from '../astroConfig/configAst';
import { applyTextStep, revertTextStep, TextUndoStore, type TextChange, type TextFilePort } from '../changeSteps/textSteps';
import { textDigest } from '../seo/seoFiles';
import { UnreadableFileError } from '../seo/seoStore';
import { readSiteConfig, type SiteConfig } from '../siteSettings/siteSettingsState';
import { siteImpact } from '../siteSettings/siteImpact';
import { plannedOptions, siteChangesOf } from './configOptionsPlan';
import { describeConfig } from './configOptionsState';

export interface ConfigCaller {
  readonly config: boolean;
  readonly code: boolean;
}

export interface ConfigHost {
  readonly port: (root: string) => TextFilePort;
}

type Planned = { readonly file: string; readonly before: string; readonly after: string; readonly config: SiteConfig };

const NO_IMPACT: SiteImpact = { examples: [], files: [], filesMore: 0, searchFiles: false };

export class ConfigOptionsService {
  private readonly undo = new TextUndoStore(CONFIG_OPTIONS_LIMITS.undoEntriesMax);

  constructor(private readonly host: ConfigHost) {}

  read(root: string, caller: ConfigCaller): ConfigResult<ConfigOptionsState> {
    if (!caller.config) {
      return err({ code: 'needs-permission' });
    }
    return ok(describeConfig(readSiteConfig(root)));
  }

  private plan(root: string, request: ConfigChangeRequest, caller: ConfigCaller): ConfigResult<Planned> {
    if (!caller.config || !caller.code) {
      return err({ code: 'needs-permission' });
    }
    const config = readSiteConfig(root);
    const state = describeConfig(config);
    if (state.block !== undefined) {
      return err({ code: 'blocked' });
    }
    if (state.revision !== request.revision) {
      return err({ code: 'changed' });
    }
    for (const change of request.changes) {
      const option = configOption(change.id);
      assert(option !== undefined, 'A parsed request names catalog options');
      if (option.control === 'code') {
        return err({ code: 'read-only' });
      }
      if (!supportedOn(option, state.astroVersion)) {
        return err({ code: 'newer-astro' });
      }
    }
    const file = config.configFile;
    const before = config.configText;
    assert(file !== undefined, 'A config that may be written exists');
    assert(before !== undefined, 'A config that may be written was read');
    const after = plannedOptions(before, request.changes);
    return after.ok ? ok({ file, before, after: after.value, config }) : after;
  }

  preview(root: string, request: ConfigChangeRequest, caller: ConfigCaller): ConfigResult<ConfigPlan> {
    const planned = this.plan(root, request, caller);
    if (!planned.ok) {
      return planned;
    }
    const { file, before, after, config } = planned.value;
    // A change to how addresses are made shows a few addresses before and after and the files worth a look.
    const site = siteChangesOf(request.changes);
    const impact = site.length === 0 ? NO_IMPACT : siteImpact(config, after, site);
    return ok({ changes: before === after ? [] : [previewOf(file, before, after)], impact });
  }

  change(root: string, request: ConfigChangeRequest, caller: ConfigCaller): ConfigResult<ConfigChanged> {
    const planned = this.plan(root, request, caller);
    if (!planned.ok) {
      return planned;
    }
    const { file, before, after } = planned.value;
    if (before === after) {
      return ok({ state: describeConfig(readSiteConfig(root)), undo: undefined });
    }
    return this.write(root, [{ file, before, after }]);
  }

  private write(root: string, changes: readonly TextChange[]): ConfigResult<ConfigChanged> {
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
    return ok({ state: describeConfig(readSiteConfig(root)), undo });
  }

  revert(root: string, request: ConfigRevertRequest, caller: ConfigCaller): ConfigResult<ConfigChanged> {
    if (!caller.config || !caller.code) {
      return err({ code: 'needs-permission' });
    }
    const step = this.undo.get(request.token);
    if (step === undefined || step.root !== root) {
      return err({ code: 'undo-gone' });
    }
    const port = this.host.port(root);
    try {
      const written = request.direction === 'undo' ? revertTextStep(port, step.changes) : applyTextStep(port, step.changes);
      return written.ok ? ok({ state: describeConfig(readSiteConfig(root)), undo: request.token }) : err({ code: written.error });
    } catch (failure: unknown) {
      if (failure instanceof UnreadableFileError) {
        return err({ code: 'unreadable' });
      }
      throw failure;
    }
  }

  /** The config's text for the `{}` view; only with Code permission. */
  readSource(root: string, caller: ConfigCaller): ConfigResult<ConfigSource> {
    if (!caller.config || !caller.code) {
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
  saveSource(root: string, request: ConfigSaveRequest, caller: ConfigCaller): ConfigResult<ConfigChanged> {
    if (!caller.config || !caller.code) {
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
      return ok({ state: describeConfig(config), undo: undefined });
    }
    return this.write(root, [{ file: config.configFile, before: config.configText, after: request.text }]);
  }
}

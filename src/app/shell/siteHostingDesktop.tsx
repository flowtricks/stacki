// Desktop's side of Settings > Config's Hosting rows (src/lib/siteHostingHost.ts): the review and write through main
// (src/ipc/siteHostingBridge.ts), the step recorded on the app's undo as one entry (undone by `page:revertSettings`,
// like the Page settings dialog's rendering steps), and the Page settings dialog's own "Add a server adapter" window
// for choosing "Build on each visit" in a site with no adapter. Composed here because the Config and Pages
// features may not import each other.
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import type { AdapterPlan, AdapterPlanFile } from '../../../shared/properties/adapterPlan';
import { described } from '../../../shared/properties/i18n/messageRef';
import { ADAPTER_PACKAGES, type RenderingAdapter } from '../../../shared/properties/pageRendering';
import type { HostingApplied, HostingApplyRequest, HostingChange, HostingPlan } from '../../../shared/properties/siteHosting';
import { DiffView } from '../../features/ai/transcript/DiffView';
import { AdapterDialog, type AdapterDialogHost } from '../../features/pages/rendering/AdapterDialog';
import { revertPageSettings } from '../../ipc/pageSettingsBridge';
import { applySiteHosting, planSiteHosting, readSiteHosting } from '../../ipc/siteHostingBridge';
import type { Translator } from '../../lib/i18n/localeContext';
import type { SiteHostingHost } from '../../lib/siteHostingHost';
import type { SettingsUndo } from '../../lib/settingsSteps';
import { reportErrorToast } from '../../ui/errorNotices';

export interface SiteHostingOptions {
  readonly projectPath: string;
  readonly translate: Translator;
  readonly record: (step: SettingsUndo) => void;
  readonly notify: (message: string) => void;
  /** Tells the Config screen to read the config again (after a write, an undo or a redo). */
  readonly changed: () => void;
}

export function desktopSiteHostingHost(options: SiteHostingOptions): SiteHostingHost {
  const { projectPath } = options;
  const apply = async (request: HostingApplyRequest): Promise<Result<HostingApplied>> => {
    const applied = await applySiteHosting(projectPath, request);
    if (!applied.ok) {
      return applied;
    }
    const token = applied.value.undo;
    const step = async (direction: 'undo' | 'redo'): Promise<void> => {
      const moved = await revertPageSettings(token, direction);
      if (!moved.ok) {
        reportErrorToast(options.translate('siteHosting.error.undo'));
      }
      options.changed();
    };
    options.record({ label: undoLabel(options.translate, request.change), undo: () => step('undo'), redo: () => step('redo') });
    options.notify(doneText(options.translate, request.change));
    options.changed();
    return applied;
  };
  const plan = (change: HostingChange): Promise<Result<HostingPlan>> => planSiteHosting(projectPath, change);
  // One for the host's life, so the plan it reviewed is still the one it writes when the screen draws again.
  const server = serverAdapterHost(projectPath, plan, apply);
  return {
    unavailable: undefined,
    facts: () => readSiteHosting(projectPath),
    plan,
    apply,
    addServerAdapter: (close) => <AdapterDialog host={server} close={close} />,
  };
}

// The "Add a server adapter" window's host for the whole site: each adapter is planned as "add it and build every
// page on each visit", and confirming writes that one reviewed plan.
function serverAdapterHost(
  projectPath: string,
  plan: (change: HostingChange) => Promise<Result<HostingPlan>>,
  apply: (request: HostingApplyRequest) => Promise<Result<HostingApplied>>,
): AdapterDialogHost {
  let reviewed: HostingPlan | undefined;
  return {
    adapterUnavailable: undefined,
    planAdapter: async (adapter: RenderingAdapter | undefined): Promise<Result<AdapterPlan>> => {
      // Undefined is "the site's host": its adapter when the host is known, else Node.js, as Page settings starts.
      const facts = adapter === undefined ? await readSiteHosting(projectPath) : undefined;
      const chosen = adapter ?? (facts?.ok === true ? facts.value.hostAdapter : undefined) ?? 'node';
      const planned = await plan({ kind: 'adapter', adapter: chosen, then: 'server' });
      if (!planned.ok) {
        return planned;
      }
      reviewed = planned.value;
      assert(planned.value.install === ADAPTER_PACKAGES[chosen].packageName, 'A site with no adapter installs the chosen one');
      return ok({ adapter: chosen, fromHost: planned.value.fromHost, packageName: planned.value.install, files: planned.value.files });
    },
    addAdapter: async (adapter: RenderingAdapter): Promise<Result<void>> => {
      if (reviewed === undefined || reviewed.adapter !== adapter) {
        return err({ code: 'changed', ...described('siteHosting.error.changed') });
      }
      const applied = await apply({ change: reviewed.change, revision: reviewed.revision, removePackage: false });
      return applied.ok ? ok(undefined) : applied;
    },
    drawDiff: (file: AdapterPlanFile) => <DiffView diff={{ path: file.file, oldText: file.before, newText: file.after }} projectPath="" size="compact" />,
  };
}

function undoLabel(translate: Translator, change: HostingChange): string {
  return change.kind === 'mode' ? translate('siteHosting.undo.mode') : translate('siteHosting.undo.adapter');
}

function doneText(translate: Translator, change: HostingChange): string {
  switch (change.kind) {
    case 'mode':
      return translate('siteHosting.done.mode', { mode: translate(change.mode === 'server' ? 'pages.rendering.server' : 'pages.rendering.static') });
    case 'adapter':
      return change.then === 'server'
        ? translate('siteHosting.done.adapterServer', { adapter: ADAPTER_PACKAGES[change.adapter].label })
        : translate('siteHosting.done.adapter', { adapter: ADAPTER_PACKAGES[change.adapter].label });
    case 'no-adapter':
      return translate('siteHosting.done.noAdapter');
    default: {
      const exhaustive: never = change;
      return exhaustive;
    }
  }
}

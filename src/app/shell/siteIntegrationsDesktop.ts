// Desktop's side of Settings > Config's Add-ons row (src/lib/siteIntegrationsHost.ts): the add-ons read and edited
// through main (src/ipc/siteIntegrationsBridge.ts), each write recorded on the app's undo as one entry (undone by
// `page:revertSettings`, like the Hosting rows'), and an option's lines opened and banded in the code window.
import { revertPageSettings } from '../../ipc/pageSettingsBridge';
import { applySiteIntegration, planSiteIntegration, readSiteIntegrations } from '../../ipc/siteIntegrationsBridge';
import type { CodeReveal } from '../../lib/codeReveal';
import type { Translator } from '../../lib/i18n/localeContext';
import type { SiteIntegrationsHost } from '../../lib/siteIntegrationsHost';
import type { SettingsUndo } from '../../lib/settingsSteps';
import { reportErrorToast } from '../../ui/errorNotices';

export function desktopSiteIntegrationsHost(options: {
  readonly projectPath: string;
  readonly translate: Translator;
  readonly record: (step: SettingsUndo) => void;
  readonly notify: (message: string) => void;
  /** Tells the Config screen to read the config again (after a write, an undo or a redo). */
  readonly changed: () => void;
  readonly openFile: ((file: string, at: CodeReveal) => void) | undefined;
}): SiteIntegrationsHost {
  const { projectPath, translate } = options;
  return {
    read: () => readSiteIntegrations(projectPath),
    plan: (edit) => planSiteIntegration(projectPath, edit),
    apply: async (request) => {
      const applied = await applySiteIntegration(projectPath, request);
      if (!applied.ok) {
        return applied;
      }
      const token = applied.value.undo;
      const step = async (direction: 'undo' | 'redo'): Promise<void> => {
        const moved = await revertPageSettings(token, direction);
        if (!moved.ok) {
          reportErrorToast(translate('siteIntegrations.error.undo'));
        }
        options.changed();
      };
      const removal = request.edit.kind === 'remove';
      options.record({
        label: translate(removal ? 'siteIntegrations.undo.remove' : 'siteIntegrations.undo.option'),
        undo: () => step('undo'),
        redo: () => step('redo'),
      });
      options.notify(translate(removal ? 'siteIntegrations.done.remove' : 'siteIntegrations.done.option'));
      options.changed();
      return applied;
    },
    openFile: options.openFile,
  };
}

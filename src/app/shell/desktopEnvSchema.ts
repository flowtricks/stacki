// Desktop's side of the Secrets screen's astro.config environment settings (src/lib/envSchemaHost.ts): read through
// the Config service, and "Check secrets on start" written by it as one undo step on the app's undo. Composed here
// because the Secrets and Config features may not import each other.
import { assert } from '../../../shared/core/assert';
import { configAccessOf, type ConfigOptionsHost, type ConfigUndo } from '../../lib/configOptionsHost';
import type { EnvSchemaHost } from '../../lib/envSchemaHost';
import type { Translator } from '../../lib/i18n/localeContext';
import { desktopConfigOptionsHost } from '../../ipc/configOptionsBridge';
import { requestSettingsSection } from '../../lib/settingsSections';
import { reportErrorToast } from '../../ui/errorNotices';
import type { CodeReveal } from '../../lib/codeReveal';

export function desktopEnvSchemaHost(options: {
  readonly projectPath: string;
  readonly code: boolean;
  readonly translate: Translator;
  readonly record: (step: ConfigUndo) => void;
  readonly openFile: ((file: string, at?: CodeReveal) => void) | undefined;
}): EnvSchemaHost {
  const { translate } = options;
  const config: ConfigOptionsHost = desktopConfigOptionsHost({
    projectPath: options.projectPath,
    access: configAccessOf({ code: options.code }),
    record: options.record,
    openFile: options.openFile,
    openView: (view) => requestSettingsSection(view),
  });
  let configFile: string | undefined;
  const revert = async (token: string, direction: 'undo' | 'redo'): Promise<void> => {
    const moved = await config.revert({ token, direction });
    if (!moved.ok) {
      reportErrorToast(translate('config.error.undoGone'));
    }
  };
  return {
    read: async () => {
      const read = await config.read();
      if (!read.ok) {
        return undefined;
      }
      const state = read.value;
      configFile = state.configFile;
      const blocked = state.block !== undefined;
      const lock = !options.code ? translate('config.lookOnlyHelp') : blocked ? translate('config.error.blocked') : undefined;
      return { schema: state.envSchema, validateSecrets: state.validateSecrets, editable: lock === undefined, lock };
    },
    setValidateSecrets: async (on) => {
      const read = await config.read();
      if (!read.ok) {
        reportErrorToast(translate('config.error.filesystem'));
        return false;
      }
      const changed = await config.change({ revision: read.value.revision, changes: [{ id: 'env.validateSecrets', value: on }] });
      if (!changed.ok) {
        reportErrorToast(translate('config.error.unusualConfig'));
        return false;
      }
      const token = changed.value.undo;
      if (token !== undefined) {
        assert(token.length > 0, 'An undo step is named');
        options.record({ label: translate('config.undo.label'), undo: () => revert(token, 'undo'), redo: () => revert(token, 'redo') });
      }
      return true;
    },
    openSchema:
      options.openFile === undefined
        ? undefined
        : () => {
            if (configFile !== undefined) {
              options.openFile?.(configFile);
            }
          },
    watch: config.watch,
  };
}

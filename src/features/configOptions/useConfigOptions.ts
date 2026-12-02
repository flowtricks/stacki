// The Config screen's life: the description (src/ui/settingsSource/useHostScreen.ts, shared with Site settings)
// and the one change being reviewed. A control proposes a change; the host previews it ("Review changes"); Save
// writes it as one undo step. Nothing is written before Save, and a value that fails the option's own check is
// refused with a toast before anything is asked of the host.
import { useCallback, useState } from 'react';
import { configOption, parseOptionValue } from '../../../shared/properties/configOptions/configCatalog';
import type { ConfigChange, ConfigError, ConfigOptionsState, ConfigPlan } from '../../../shared/properties/configOptions/configOptionsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { ConfigOptionsHost } from '../../lib/configOptionsHost';
import { reportErrorToast } from '../../ui/errorNotices';
import { ScreenCache, useHostScreen, type HostScreen } from '../../ui/settingsSource/useHostScreen';
import { CONFIG_ERROR_KEYS, optionLabel } from './configText';

const CACHE = new ScreenCache<ConfigOptionsState>();

export type ConfigReview =
  | { readonly kind: 'none' }
  | { readonly kind: 'planning'; readonly changes: readonly ConfigChange[] }
  | { readonly kind: 'ready'; readonly changes: readonly ConfigChange[]; readonly plan: ConfigPlan }
  | { readonly kind: 'saving'; readonly changes: readonly ConfigChange[]; readonly plan: ConfigPlan };

export interface ConfigOptionsScreenModel extends HostScreen<ConfigOptionsState, ConfigError> {
  readonly review: ConfigReview;
  /** Checks the values, asks the host what these changes would do, and shows it. */
  readonly propose: (changes: readonly ConfigChange[]) => void;
  readonly cancel: () => void;
  /** Writes the reviewed changes; true when they were written. */
  readonly save: () => Promise<boolean>;
}

export function useConfigOptions(host: ConfigOptionsHost): ConfigOptionsScreenModel {
  const translate = useTranslate();
  const screen = useHostScreen<ConfigOptionsState, ConfigError>(host, {
    cache: CACHE,
    errorText: (error: ConfigError) => translate(CONFIG_ERROR_KEYS[error.code]),
    undoLabel: translate('config.undo.label'),
    failedText: translate('config.error.filesystem'),
  });
  const [review, setReview] = useState<ConfigReview>({ kind: 'none' });
  const state = screen.load.kind === 'ready' ? screen.load.state : undefined;

  const propose = useCallback(
    (changes: readonly ConfigChange[]): void => {
      if (state === undefined || changes.length === 0) {
        return;
      }
      for (const change of changes) {
        const option = configOption(change.id);
        if (option === undefined) {
          return;
        }
        try {
          if (change.value !== undefined) {
            parseOptionValue(option, change.value);
          }
        } catch {
          reportErrorToast(translate('config.invalid', { option: optionLabel(translate, option) }));
          return;
        }
      }
      setReview({ kind: 'planning', changes });
      host.preview({ revision: state.revision, changes }).then(
        (planned) => {
          if (planned.ok) {
            setReview({ kind: 'ready', changes, plan: planned.value });
          } else {
            reportErrorToast(translate(CONFIG_ERROR_KEYS[planned.error.code]));
            setReview({ kind: 'none' });
            screen.reload();
          }
        },
        (failure: unknown) => {
          console.warn('Previewing a config option failed.', failure);
          reportErrorToast(translate('config.error.filesystem'));
          setReview({ kind: 'none' });
        },
      );
    },
    [host, screen, state, translate],
  );

  const save = useCallback(async (): Promise<boolean> => {
    if (review.kind !== 'ready') {
      return false;
    }
    setReview({ ...review, kind: 'saving' });
    const written = await screen.run((current) => host.change({ revision: current.revision, changes: review.changes }));
    setReview(written ? { kind: 'none' } : { kind: 'ready', changes: review.changes, plan: review.plan });
    return written;
  }, [host, review, screen]);

  return { ...screen, review, propose, cancel: () => setReview({ kind: 'none' }), save };
}

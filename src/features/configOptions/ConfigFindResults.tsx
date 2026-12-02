// What "Find a setting" and "Changed" leave on the index: one row per matching option, with the match marked in its
// label, the section it sits in, and its value in words (or Astro's default). A row is one button: it opens the
// section's dialog at that option, opening the cluster or "More options" fold that holds it, so every option is
// reachable from the search whatever the dialog folds. Nothing matching is one quiet line.
import type { ConfigGroupId } from '../../../shared/properties/configOptions/configGroups';
import { CONFIG_GROUP_WORDS } from '../../../shared/properties/configOptions/configGroups';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { HighlightedLabel } from '../../ui/settingsList/settingsQuery';
import type { ConfigRowModel } from './configModel';
import { optionPhrase } from './configSummary';
import { fallbackText, optionLabel } from './configText';

export function ConfigFindResults({
  results,
  onOpen,
}: {
  readonly results: readonly ConfigRowModel[];
  readonly onOpen: (group: ConfigGroupId, option: string) => void;
}) {
  const translate = useTranslate();
  return (
    <ul className="config-results" aria-label={translate('config.search')}>
      {results.map((row) => {
        const section = translate(CONFIG_GROUP_WORDS[row.option.group].label);
        const value = optionPhrase(translate, row.option, row.view) ?? fallbackText(translate, row.option);
        return (
          <li key={row.option.id}>
            <button
              type="button"
              className="config-result"
              data-result={row.option.id}
              data-state={row.view.state}
              onClick={() => onOpen(row.option.group, row.option.id)}
            >
              <span className="config-result-label">
                <HighlightedLabel text={optionLabel(translate, row.option)} />
              </span>
              <span className="config-result-detail">
                {translate('configSection.inSection', { section })} · {value}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

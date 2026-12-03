// What "Find a setting" and "Changed" leave on the index: one row per matching option, with the match marked in its
// label, the section it sits in, and its value in words (or Astro's default). A row is one button: it opens the
// section's dialog at that option, opening the cluster or "More options" fold that holds it, so every option is
// reachable from the search whatever the dialog folds. A setting another panel owns (fonts, redirects:
// shared/properties/settingHomes.ts) is found too, listed after, and opens that panel: one home per setting.
// Nothing matching is one quiet line.
import type { ConfigGroupId } from '../../../shared/properties/configOptions/configGroups';
import { CONFIG_GROUP_WORDS } from '../../../shared/properties/configOptions/configGroups';
import type { ConfigOtherView } from '../../lib/configOptionsHost';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { SETTINGS_VIEW_TITLE_KEYS } from '../../lib/settingsSections';
import { HighlightedLabel } from '../../ui/settingsList/settingsQuery';
import type { ConfigElsewhereResult, ConfigRowModel } from './configModel';
import { optionPhrase } from './configSummary';
import { fallbackText, optionLabel } from './configText';

export function ConfigFindResults({
  results,
  elsewhere,
  onOpen,
  onOpenView,
}: {
  readonly results: readonly ConfigRowModel[];
  readonly elsewhere: readonly ConfigElsewhereResult[];
  readonly onOpen: (group: ConfigGroupId, option: string) => void;
  readonly onOpenView: (view: ConfigOtherView) => void;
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
      {elsewhere.map((result) => {
        const panel = translate(SETTINGS_VIEW_TITLE_KEYS[result.home]);
        // An option without words of its own (`fonts`) is named by the panel that edits it.
        const label = result.option.curated === undefined ? panel : optionLabel(translate, result.option);
        return (
          <li key={result.option.id}>
            <button type="button" className="config-result" data-result={result.option.id} data-home={result.home} onClick={() => onOpenView(result.home)}>
              <span className="config-result-label">
                <HighlightedLabel text={label} />
              </span>
              <span className="config-result-detail">{translate('configSection.inSection', { section: panel })}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

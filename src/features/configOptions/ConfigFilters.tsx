// Finding an option: a search that leaves only the options whose label, key, group or synonyms hold the words (the
// match marked in the label), and a quiet "Changed" toggle that leaves only the options the config decides, with how
// many there are. The search is the settings lists' one search, bounded the same way (settingsQuery.tsx); Escape
// empties it.
import { useTranslate } from '../../lib/i18n/useTranslate';
import { SearchField } from '../../ui/SearchField';
import { SETTINGS_QUERY_CHARS_MAX } from '../../ui/settingsList/settingsQuery';

export function ConfigFilters({
  search,
  changedOnly,
  changedTotal,
  onSearch,
  onChangedOnly,
}: {
  readonly search: string;
  readonly changedOnly: boolean;
  readonly changedTotal: number;
  readonly onSearch: (typed: string) => void;
  readonly onChangedOnly: (on: boolean) => void;
}) {
  const translate = useTranslate();
  return (
    <div className="config-filters">
      <SearchField
        className="config-search"
        label={translate('config.search')}
        clearLabel={translate('config.search')}
        value={search}
        onChange={(typed) => onSearch(typed.slice(0, SETTINGS_QUERY_CHARS_MAX))}
      />
      <button
        type="button"
        className="config-filter"
        aria-pressed={changedOnly}
        aria-label={`${translate('config.changed')} ${changedTotal}: ${translate('config.changedHelp')}`}
        disabled={changedTotal === 0 && !changedOnly}
        onClick={() => onChangedOnly(!changedOnly)}
      >
        {translate('config.changed')}
        <span className="config-filter-count">{changedTotal}</span>
      </button>
    </div>
  );
}

// Finding a setting: a search that leaves only the rows whose label holds the words (marked in the label), and a
// quiet "Changed" toggle that leaves only the settings that differ from Astro's default, with how many there are.
// The search is bounded (settingsQuery.ts); Escape empties it.
import { useTranslate } from '../../lib/i18n/useTranslate';
import { SearchField } from '../../ui/SearchField';
import { SETTINGS_QUERY_CHARS_MAX } from '../../ui/settingsList/settingsQuery';

export function SiteFilters({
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
    <div className="site-filters">
      <SearchField
        className="site-search"
        label={translate('site.search.label')}
        clearLabel={translate('site.search.clear')}
        value={search}
        onChange={(typed) => onSearch(typed.slice(0, SETTINGS_QUERY_CHARS_MAX))}
      />
      <button
        type="button"
        className="site-changed-filter"
        aria-pressed={changedOnly}
        disabled={changedTotal === 0 && !changedOnly}
        onClick={() => onChangedOnly(!changedOnly)}
      >
        {translate('site.filter.changed')}
        <span className="site-changed-count">{changedTotal}</span>
      </button>
    </div>
  );
}

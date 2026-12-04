// Finding a family in a provider's list: a search over the list the host downloaded once (filtered here, so what is
// typed is never sent), or every family when the list is short (an Adobe Fonts web project, Google's icons). Until
// the person agrees to contact the provider, or when it cannot be reached, the name is typed by hand instead.
import { useEffect, useMemo, useState } from 'react';
import { searchCatalog, type CatalogFamily } from '../../../../shared/properties/fonts/fontCatalog';
import { useFormat, useTranslate } from '../../../lib/i18n/useTranslate';
import InfoHint from '../../../ui/InfoHint';
import { SearchField } from '../../../ui/SearchField';
import { Skeleton, SkeletonRows } from '../../../ui/Skeleton';
import TipAnchor from '../../../ui/TipAnchor';
import type { CatalogAccess } from '../useCatalog';

/** Typing settles this long before the list filters: fast typists see one result list, not one per letter. */
const SEARCH_SETTLE_MS = 150;

/** One result row's height with its gap, in pixels (fontsCards.css `.fonts-result`): rows are drawn only in view. */
const ROW_PX = 28;
/** Rows drawn beyond the visible ones on each side, so a fast scroll never shows a blank edge. */
const OVERSCAN_ROWS = 6;
/** The list's height when it is full (fontsCards.css `.fonts-results`). */
const VIEW_PX = 200;

/** The rows in view of a list scrolled to `top`: every family stays reachable, only the drawing is limited. */
export function visibleRows(count: number, top: number): { readonly first: number; readonly last: number } {
  const first = Math.max(0, Math.floor(top / ROW_PX) - OVERSCAN_ROWS);
  const last = Math.min(count, Math.ceil((top + VIEW_PX) / ROW_PX) + OVERSCAN_ROWS);
  return { first, last: Math.max(first, last) };
}

/** A result's quiet second word: free for commercial use where the provider says so, else its kind; nothing for none. */
function metaOf(family: CatalogFamily, free: string): string {
  if (family.license === 'itf-ffl' || family.license === 'ofl') {
    return free;
  }
  return family.category === 'other' ? '' : family.category;
}

function Results({
  found,
  picked,
  onPick,
}: {
  readonly found: readonly CatalogFamily[];
  readonly picked: CatalogFamily | undefined;
  readonly onPick: (family: CatalogFamily) => void;
}) {
  const translate = useTranslate();
  const [top, setTop] = useState(0);
  if (found.length === 0) {
    return <div className="seo-empty-line">{translate('fonts.online.noResults')}</div>;
  }
  const { first, last } = visibleRows(found.length, top);
  return (
    <div className="fonts-results" role="listbox" aria-label={translate('fonts.online.results')} onScroll={(event) => setTop(event.currentTarget.scrollTop)}>
      <div className="fonts-results-track" style={{ height: found.length * ROW_PX }}>
        {found.slice(first, last).map((family, offset) => (
          <button
            key={family.id}
            type="button"
            role="option"
            aria-selected={picked?.id === family.id}
            aria-setsize={found.length}
            aria-posinset={first + offset + 1}
            className={picked?.id === family.id ? 'fonts-result on' : 'fonts-result'}
            style={{ top: (first + offset) * ROW_PX }}
            data-result={family.id}
            onClick={() => onPick(family)}
          >
            <span className="fonts-result-name">{family.family}</span>
            <span className="seo-muted fonts-result-meta">{metaOf(family, translate('fontProviders.freeCommercial'))}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function CatalogPicker({
  catalog,
  only,
  browse,
  provider,
  family,
  picked,
  onType,
  onPick,
}: {
  readonly catalog: CatalogAccess;
  /** `google`: only the families Google Fonts serves (Fontsource marks them). */
  readonly only: 'all' | 'google';
  /** `whole`: every family shows before anything is typed (an Adobe web project); `search`: a search first. */
  readonly browse: 'search' | 'whole';
  /** The provider's name, for the button that agrees to contact it. */
  readonly provider: string;
  readonly family: string;
  readonly picked: CatalogFamily | undefined;
  readonly onType: (family: string) => void;
  readonly onPick: (family: CatalogFamily) => void;
}) {
  const translate = useTranslate();
  const { formatDate } = useFormat();
  const [query, setQuery] = useState(picked === undefined ? family : '');
  const [settled, setSettled] = useState(query);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(query), SEARCH_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [query]);
  const load = catalog.load;
  // A web project's own list is shown whole before anything is typed; a provider's whole catalog waits for a search.
  const found = useMemo(() => {
    if (load.kind !== 'ready') {
      return [];
    }
    if (browse === 'whole' && settled.trim().length === 0) {
      return load.catalog.families;
    }
    return searchCatalog(load.catalog.families, settled, only);
  }, [load, settled, only, browse]);
  if (load.kind === 'off' || load.kind === 'failed') {
    return (
      <div className="fonts-field">
        <label className="fonts-field">
          <span className="fonts-label">
            {translate('fonts.online.family')}
            <InfoHint text={translate('fonts.online.familyHelp')} />
          </span>
          <input
            type="text"
            value={family}
            maxLength={100}
            placeholder={translate('fonts.online.familyPlaceholder')}
            onChange={(event) => onType(event.target.value)}
          />
        </label>
        <button type="button" className="seo-button fonts-search-on" onClick={() => void catalog.turnOn()}>
          {translate('fonts.online.searchOn', { provider })}
        </button>
      </div>
    );
  }
  return (
    <div className="fonts-field">
      <SearchField label={translate('fonts.online.search')} value={query} clearLabel={translate('fonts.online.clear')} onChange={setQuery} />
      {load.kind === 'loading' ? (
        <div className="fonts-results" aria-busy="true">
          <SkeletonRows count={5} row={(width) => <Skeleton width={`${width}%`} height="22px" />} />
        </div>
      ) : (
        (browse === 'whole' || settled.trim().length > 0) && (
          <>
            <Results found={found} picked={picked} onPick={onPick} />
            <TipAnchor
              text={translate('fonts.online.listDate', { date: formatDate(new Date(load.catalog.fetchedMs), { dateStyle: 'medium' }) })}
              className="seo-muted fonts-list-date"
            >
              {translate('fontProviders.fromProvider', { provider })}
            </TipAnchor>
          </>
        )
      )}
    </div>
  );
}

/** A fixed list shown whole, with no download and nothing to agree to: Google's icon families. */
export function FixedPicker({
  families,
  picked,
  onPick,
}: {
  readonly families: readonly CatalogFamily[];
  readonly picked: CatalogFamily | undefined;
  readonly onPick: (family: CatalogFamily) => void;
}) {
  return (
    <div className="fonts-field">
      <Results found={families} picked={picked} onPick={onPick} />
    </div>
  );
}

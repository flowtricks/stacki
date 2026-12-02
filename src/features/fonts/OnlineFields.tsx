// The online half of "Add a font": search Fontsource's list of families (downloaded once and filtered here, so
// what is typed is never sent), pick one, see it drawn in the font itself (one preview face fetched by the app,
// checked, and drawn from memory), then choose its weights (each chip in its own weight), italic and character
// sets from what the family has. Searching is off until the person agrees once to contact Fontsource; until then,
// or offline, the name can be typed by hand. The site itself downloads the font when it is built.
import { useEffect, useMemo, useRef, useState } from 'react';
import { searchCatalog, type CatalogFamily } from '../../../shared/properties/fonts/fontCatalog';
import type { OnlineProvider } from '../../../shared/properties/fonts/fontsContract';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import type { FontsHost } from '../../lib/fontsHost';
import Dropdown from '../../ui/Dropdown';
import InfoHint from '../../ui/InfoHint';
import { SearchField } from '../../ui/SearchField';
import { Skeleton, SkeletonRows } from '../../ui/Skeleton';
import { Switch } from '../../ui/Switch';
import TipAnchor from '../../ui/TipAnchor';
import type { AddDraft } from './addFontModel';
import { previewFamily, previewStack } from './fontFaces';
import { PROVIDER_KEYS } from './fontsText';
import { NAMED_WEIGHTS, weightWord } from './fontWords';
import type { CatalogAccess } from './useCatalog';

type Update = (change: (current: AddDraft) => AddDraft) => void;

/** Typing settles this long before the list filters: fast typists see one result list, not one per letter. */
const SEARCH_SETTLE_MS = 150;
/** Character sets shown as chips; a family with more lists the commonest first. */
const SUBSETS_SHOWN_MAX = 12;

function toggled<T>(values: readonly T[], value: T): readonly T[] {
  return values.includes(value) ? values.filter((each) => each !== value) : [...values, value];
}

/** The picked family drawn in itself: the chosen weights' preview faces, loaded through the host. */
function usePickedPreview(
  host: FontsHost,
  picked: CatalogFamily | undefined,
  choice: { readonly weights: readonly number[]; readonly italic: boolean },
): string | undefined {
  const { weights, italic } = choice;
  const [family, setFamily] = useState<string | undefined>(undefined);
  const wanted =
    picked === undefined ? [] : (weights.length === 0 ? [picked.weights[0] ?? 400] : weights).filter((weight) => picked.weights.includes(weight)).slice(0, 9);
  const key = picked === undefined ? '' : `${picked.id}:${wanted.join(',')}:${String(italic)}`;
  const ticket = useRef(0);
  // What to ask for is read when `key` changes; `key` names the pick, the weights and italic together.
  const asked = useRef({ picked, wanted, italic });
  asked.current = { picked, wanted, italic };
  useEffect(() => {
    const now = asked.current;
    const chosen = now.picked;
    if (chosen === undefined) {
      setFamily(undefined);
      return;
    }
    ticket.current += 1;
    const mine = ticket.current;
    const styles = now.italic && chosen.styles.includes('italic') ? (['normal', 'italic'] as const) : (['normal'] as const);
    const asks = styles.flatMap((style) => now.wanted.map((weight) => ({ weight, style })));
    void Promise.all(asks.map((ask) => host.onlinePreview({ id: chosen.id, subset: chosen.defaultSubset, weight: ask.weight, style: ask.style }))).then(
      async (results) => {
        const faces = results.flatMap((result, index) => {
          const ask = asks[index];
          return result.ok && ask !== undefined ? [{ weight: String(ask.weight), style: ask.style, bytes: result.value.bytes }] : [];
        });
        // A newer pick or choice supersedes this one: its answer is dropped.
        if (mine !== ticket.current) {
          return;
        }
        setFamily(faces.length === 0 ? undefined : await previewFamily(`online:${key}`, faces));
      },
    );
  }, [host, key]);
  return family;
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
  if (found.length === 0) {
    return <div className="seo-empty-line">{translate('fonts.online.noResults')}</div>;
  }
  return (
    <div className="fonts-results" role="listbox" aria-label={translate('fonts.online.results')}>
      {found.map((family) => (
        <button
          key={family.id}
          type="button"
          role="option"
          aria-selected={picked?.id === family.id}
          className={picked?.id === family.id ? 'fonts-result on' : 'fonts-result'}
          data-result={family.id}
          onClick={() => onPick(family)}
        >
          <span>{family.family}</span>
          <span className="seo-muted">{family.category}</span>
        </button>
      ))}
    </div>
  );
}

export function OnlineFields({
  host,
  draft,
  update,
  catalog,
  sampleText,
}: {
  readonly host: FontsHost;
  readonly draft: AddDraft;
  readonly update: Update;
  readonly catalog: CatalogAccess;
  readonly sampleText: string;
}) {
  const translate = useTranslate();
  const { formatDate } = useFormat();
  const [query, setQuery] = useState(draft.picked === undefined ? draft.family : '');
  const [settled, setSettled] = useState(query);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(query), SEARCH_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [query]);
  const load = catalog.load;
  const found = useMemo(
    () => (load.kind === 'ready' ? searchCatalog(load.catalog.families, settled, draft.provider === 'google' ? 'google' : 'all') : []),
    [load, settled, draft.provider],
  );
  const picked = draft.picked;
  const previewName = usePickedPreview(host, picked, { weights: draft.weights, italic: draft.italic });
  const stack = previewStack(previewName, 'sans-serif');
  const providers = (['google', 'fontsource'] as const).map((value) => ({ value, label: translate(PROVIDER_KEYS[value]) }));
  const pick = (family: CatalogFamily): void =>
    update((current) => ({
      ...current,
      picked: family,
      family: family.family,
      weights:
        [400, 700].filter((weight) => family.weights.includes(weight)).length > 0
          ? [400, 700].filter((weight) => family.weights.includes(weight))
          : family.weights.slice(0, 1),
      italic: false,
      subsets: [family.defaultSubset],
    }));
  const weights = picked === undefined ? NAMED_WEIGHTS : NAMED_WEIGHTS.filter((weight) => picked.weights.includes(weight));
  const subsets = picked === undefined ? ['latin', 'latin-ext'] : picked.subsets.slice(0, SUBSETS_SHOWN_MAX);
  return (
    <div className="fonts-fields">
      <div className="fonts-field">
        <span className="fonts-label">
          {translate('fonts.online.provider')}
          <InfoHint text={translate('fonts.online.privacy')} />
        </span>
        <Dropdown<OnlineProvider>
          ariaLabel={translate('fonts.online.provider')}
          value={draft.provider}
          options={providers}
          onChange={(provider) => update((current) => ({ ...current, provider }))}
        />
      </div>
      {load.kind === 'off' || load.kind === 'failed' ? (
        <div className="fonts-field">
          <label className="fonts-field">
            <span className="fonts-label">
              {translate('fonts.online.family')}
              <InfoHint text={translate('fonts.online.familyHelp')} />
            </span>
            <input
              type="text"
              value={draft.family}
              maxLength={100}
              placeholder={translate('fonts.online.familyPlaceholder')}
              onChange={(event) => {
                const family = event.target.value;
                update((current) => ({ ...current, family, picked: undefined }));
              }}
            />
          </label>
          <button type="button" className="seo-button fonts-search-on" onClick={() => void catalog.turnOn()}>
            {translate('fonts.online.searchOn')}
          </button>
        </div>
      ) : (
        <div className="fonts-field">
          <SearchField label={translate('fonts.online.search')} value={query} clearLabel={translate('fonts.online.clear')} onChange={setQuery} />
          {load.kind === 'loading' ? (
            <div className="fonts-results" aria-busy="true">
              <SkeletonRows count={5} row={(width) => <Skeleton width={`${width}%`} height="22px" />} />
            </div>
          ) : (
            settled.trim().length > 0 && (
              <>
                <Results found={found} picked={picked} onPick={pick} />
                <TipAnchor
                  text={translate('fonts.online.listDate', { date: formatDate(new Date(load.catalog.fetchedMs), { dateStyle: 'medium' }) })}
                  className="seo-muted fonts-list-date"
                >
                  {translate('fonts.online.fromFontsource')}
                </TipAnchor>
              </>
            )
          )}
        </div>
      )}
      {picked !== undefined && (
        <div className="fonts-online-preview" data-online-preview={previewName === undefined ? 'loading' : 'ready'}>
          <span className="fonts-online-name" style={{ fontFamily: stack }}>
            {picked.family}
          </span>
          <span className="fonts-sample-text" style={{ fontFamily: stack }}>
            {sampleText.length === 0 ? translate('fonts.card.samplePlaceholder') : sampleText}
          </span>
        </div>
      )}
      <div className="fonts-field">
        <span className="fonts-label">
          {translate('fonts.online.weights')}
          <InfoHint text={translate('fonts.online.weightsHelp')} />
        </span>
        <div className="fonts-weights" role="group" aria-label={translate('fonts.online.weights')}>
          {weights.map((weight) => {
            const on = draft.weights.includes(weight);
            return (
              <button
                key={weight}
                type="button"
                className={on ? 'fonts-weight on' : 'fonts-weight'}
                aria-pressed={on}
                style={{ fontFamily: stack, fontWeight: weight }}
                onClick={() => update((current) => ({ ...current, weights: toggled(current.weights, weight) }))}
              >
                {weightWord(translate, weight)}
              </button>
            );
          })}
        </div>
      </div>
      {(picked === undefined || picked.styles.includes('italic')) && (
        <div className="fonts-switch">
          <span className="fonts-label">{translate('fonts.online.italic')}</span>
          <Switch
            label={translate('fonts.online.italic')}
            checked={draft.italic}
            onToggle={() => update((current) => ({ ...current, italic: !current.italic }))}
          />
        </div>
      )}
      <div className="fonts-field">
        <span className="fonts-label">
          {translate('fonts.online.subsets')}
          <InfoHint text={translate('fonts.online.subsetsHelp')} />
        </span>
        <div className="fonts-toggles" role="group" aria-label={translate('fonts.online.subsets')}>
          {subsets.map((subset) => (
            <button
              key={subset}
              type="button"
              className={draft.subsets.includes(subset) ? 'fonts-toggle on' : 'fonts-toggle'}
              aria-pressed={draft.subsets.includes(subset)}
              onClick={() =>
                update((current) => ({
                  ...current,
                  subsets: current.subsets.length === 1 && current.subsets[0] === subset ? current.subsets : toggled(current.subsets, subset),
                }))
              }
            >
              {subset}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

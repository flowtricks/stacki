// The online half of "Add a font": a provider and a family name, the weights, italic and character sets to
// load. Stacki itself contacts no provider here: the family is written into astro.config, and the computer
// that builds the site downloads the files, which the site then serves from its own address.
import type { OnlineProvider } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown from '../../ui/Dropdown';
import InfoHint from '../../ui/InfoHint';
import { Switch } from '../../ui/Switch';
import { ONLINE_WEIGHTS, SUBSETS, type AddDraft } from './addFontModel';
import { PROVIDER_KEYS } from './fontsText';

type Update = (change: (current: AddDraft) => AddDraft) => void;

function toggled<T>(values: readonly T[], value: T): readonly T[] {
  return values.includes(value) ? values.filter((each) => each !== value) : [...values, value];
}

export function OnlineFields({ draft, update }: { readonly draft: AddDraft; readonly update: Update }) {
  const translate = useTranslate();
  const providers = (['google', 'fontsource'] as const).map((value) => ({ value, label: translate(PROVIDER_KEYS[value]) }));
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
            update((current) => ({ ...current, family }));
          }}
        />
      </label>
      <div className="fonts-field">
        <span className="fonts-label">
          {translate('fonts.online.weights')}
          <InfoHint text={translate('fonts.online.weightsHelp')} />
        </span>
        <div className="fonts-toggles" role="group" aria-label={translate('fonts.online.weights')}>
          {ONLINE_WEIGHTS.map((weight) => (
            <button
              key={weight}
              type="button"
              className={draft.weights.includes(weight) ? 'fonts-toggle on' : 'fonts-toggle'}
              aria-pressed={draft.weights.includes(weight)}
              onClick={() => update((current) => ({ ...current, weights: toggled(current.weights, weight) }))}
            >
              {weight}
            </button>
          ))}
        </div>
      </div>
      <div className="fonts-switch">
        <span className="fonts-label">{translate('fonts.online.italic')}</span>
        <Switch
          label={translate('fonts.online.italic')}
          checked={draft.italic}
          onToggle={() => update((current) => ({ ...current, italic: !current.italic }))}
        />
      </div>
      <div className="fonts-field">
        <span className="fonts-label">
          {translate('fonts.online.subsets')}
          <InfoHint text={translate('fonts.online.subsetsHelp')} />
        </span>
        <div className="fonts-toggles" role="group" aria-label={translate('fonts.online.subsets')}>
          {SUBSETS.map((subset) => (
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

// Where the font comes from, as the config's provider call (`fontProviders.google()`), and the providers it
// could come from instead. Changing provider is a different font file set, so it is "Replace…" with the same
// family: the Google, Fontsource and upload routes Stacki sets up; the providers Astro has but Stacki does not
// set up yet (Bunny, Fontshare, Adobe, NPM) are listed disabled, the reason in their description.
import type { FontProvider } from '../../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CodeInline } from '../../../ui/CodeBlock';
import Dropdown from '../../../ui/Dropdown';
import TipAnchor from '../../../ui/TipAnchor';
import { PROVIDER_KEYS } from '../fontsText';
import type { CardContext, Family } from '../card/cardContext';

/** The providers Astro 7 exports, in the order its docs list them; `other` is a provider Stacki cannot name. */
const ASTRO_PROVIDERS: readonly Exclude<FontProvider, 'other'>[] = ['google', 'fontsource', 'local', 'bunny', 'fontshare', 'adobe', 'npm'];
const SET_UP: ReadonlySet<FontProvider> = new Set(['google', 'fontsource', 'local']);

export function ProviderRow({ context, family }: { readonly context: CardContext; readonly family: Family }) {
  const translate = useTranslate();
  const call = family.provider === 'other' ? undefined : `fontProviders.${family.provider}()`;
  const options = ASTRO_PROVIDERS.map((provider) => ({
    value: provider,
    label: translate(PROVIDER_KEYS[provider]),
    disabled: !SET_UP.has(provider),
    ...(SET_UP.has(provider) ? {} : { description: translate('fonts.advanced.providerLater') }),
  }));
  return (
    <div className="fonts-setting fonts-setting-inline" data-setting="provider">
      <div className="fonts-setting-head">
        <TipAnchor text={translate('fonts.advanced.providerHelp')} className="fonts-setting-name">
          <span tabIndex={0}>{translate('fonts.advanced.provider')}</span>
        </TipAnchor>
        {call !== undefined && <CodeInline text={call} language="javascript" className="fonts-provider-call" />}
        <span className="fonts-setting-control">
          <Dropdown<string>
            ariaLabel={translate('fonts.advanced.provider')}
            className="fonts-setting-dropdown"
            value={family.provider}
            disabled={!context.canChange || family.provider === 'other'}
            options={family.provider === 'other' ? [{ value: 'other', label: translate(PROVIDER_KEYS.other) }] : options}
            optionLayout="stacked"
            onChange={(provider) => {
              if (provider === family.provider) {
                return;
              }
              // Another provider is another set of files: the Replace window, searching for the same family.
              context.act({
                kind: 'add',
                start: {
                  mode: { kind: 'replace', cssVariable: family.cssVariable, family: family.name },
                  cssVariable: undefined,
                  tag: 'exists',
                  search: provider === 'local' ? undefined : family.name,
                  files: [],
                },
              });
            }}
          />
        </span>
      </div>
    </div>
  );
}

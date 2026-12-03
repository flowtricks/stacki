// Where the font comes from, one of the four fields a font card shows first, drawn as the Props panel draws a field:
// the label above, a full-width custom dropdown below whose rows wear the provider's mark (src/ui/ProviderLogo.tsx)
// and name, the check at the row's end, and under it the config's provider call (`fontProviders.google()`) as a
// small highlighted code line. Changing provider is a different set of font files, so a pick opens "Replace…" with
// the same family: the Google, Fontsource and upload routes Stacki sets up. The providers Astro has but Stacki does
// not set up yet (Bunny, Fontshare, Adobe, NPM) are listed off, the reason under their name.
import type { FontProvider } from '../../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CodeInline } from '../../../ui/CodeBlock';
import Dropdown from '../../../ui/Dropdown';
import { FolderOpenIcon, GlobeIcon, GoogleIcon } from '../../../ui/Icons';
import ProviderLogo from '../../../ui/ProviderLogo';
import { PROVIDER_KEYS } from '../fontsText';
import { FieldHelp } from './FieldHelp';
import type { CardContext, Family } from './cardContext';

/** The providers Astro 7 exports, in the order its docs list them; `other` is a provider Stacki cannot name. */
const ASTRO_PROVIDERS: readonly Exclude<FontProvider, 'other'>[] = ['google', 'fontsource', 'local', 'bunny', 'fontshare', 'adobe', 'npm'];
const SET_UP: ReadonlySet<FontProvider> = new Set(['google', 'fontsource', 'local']);
const LOGO_PX = 14;

/**
 * A provider's mark in its row: Google's own mark for Google Fonts, the files' folder for an upload, and the app's
 * globe for the providers with no licensed mark in the app. Never a letter placeholder.
 */
function markOf(provider: FontProvider) {
  switch (provider) {
    case 'google':
      return <GoogleIcon size={LOGO_PX} />;
    case 'local':
      return <FolderOpenIcon size={LOGO_PX} />;
    case 'fontsource':
    case 'bunny':
    case 'fontshare':
    case 'adobe':
    case 'npm':
    case 'other':
      return <GlobeIcon size={LOGO_PX} />;
    default: {
      const exhaustive: never = provider;
      return exhaustive;
    }
  }
}

export function ProviderField({ context, family }: { readonly context: CardContext; readonly family: Family }) {
  const translate = useTranslate();
  const call = family.provider === 'other' ? undefined : `fontProviders.${family.provider}()`;
  const logoOf = (provider: FontProvider) => <ProviderLogo name={translate(PROVIDER_KEYS[provider])} size={LOGO_PX} logo={markOf(provider)} />;
  const options =
    family.provider === 'other'
      ? [{ value: 'other', label: translate(PROVIDER_KEYS.other) }]
      : ASTRO_PROVIDERS.map((provider) => ({
          value: provider,
          label: translate(PROVIDER_KEYS[provider]),
          icon: logoOf(provider),
          disabled: !SET_UP.has(provider),
          ...(SET_UP.has(provider) ? {} : { description: translate('fonts.advanced.providerLater') }),
        }));
  return (
    <div className="props-field fonts-choice-field" data-choice-field="provider" data-setting="provider">
      <label>
        <span className="prop-label">
          <GlobeIcon size={12} className="prop-label-icon is-enum" />
          {translate('fonts.advanced.provider')}
        </span>
        <FieldHelp text={translate('fonts.advanced.providerHelp')} />
      </label>
      <Dropdown<string>
        ariaLabel={translate('fonts.advanced.provider')}
        className="fonts-provider-dropdown"
        value={family.provider}
        disabled={!context.canChange || family.provider === 'other'}
        options={options}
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
      {call !== undefined && <CodeInline text={call} language="javascript" className="fonts-provider-call" />}
    </div>
  );
}

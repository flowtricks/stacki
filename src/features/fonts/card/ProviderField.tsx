// Where the font comes from, one of the four fields a font card shows first, drawn as the Props panel draws a field:
// the label above, a full-width custom dropdown below whose rows wear the provider's mark (fontProviderLogos.tsx, in the
// shared tile of src/ui/ProviderLogo.tsx) and name, the check at the row's end, and under it the config's provider
// call (`fontProviders.adobe({ id: 'abc1234' })`) as a small highlighted code line. Changing provider is a different
// set of font files, so a pick opens "Replace…" on that provider for the same family. Every provider Astro has is
// offered (fontProviderRegistry.ts); a provider Stacki cannot name (a custom one) is shown as it is and left alone.
import { PROVIDER_ORDER } from '../../../../shared/properties/fonts/fontProviderRegistry';
import type { FontProvider, ProviderDetail } from '../../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CodeInline } from '../../../ui/CodeBlock';
import Dropdown from '../../../ui/Dropdown';
import { GlobeIcon } from '../../../ui/Icons';
import { PROVIDER_KEYS } from '../fontsText';
import { FontProviderLogo } from '../fontProviderLogos';
import { FieldHelp } from './FieldHelp';
import type { CardContext, Family } from './cardContext';

/** The call as the config reads, with its own values; undefined for a provider Stacki cannot name. */
export function providerCallText(provider: FontProvider, detail: ProviderDetail): string | undefined {
  if (provider === 'other') {
    return undefined;
  }
  if (detail.kind === 'adobe') {
    const ids = detail.projects.map((project) => `'${project}'`);
    return `fontProviders.adobe({ id: ${ids.length === 1 ? (ids[0] ?? '') : `[${ids.join(', ')}]`} })`;
  }
  return detail.kind === 'code' ? `fontProviders.${provider}(…)` : `fontProviders.${provider}()`;
}

export function ProviderField({ context, family }: { readonly context: CardContext; readonly family: Family }) {
  const translate = useTranslate();
  const call = providerCallText(family.provider, family.detail);
  const custom = family.provider === 'other';
  const logoOf = (provider: FontProvider) => <FontProviderLogo provider={provider} name={translate(PROVIDER_KEYS[provider])} />;
  const options = custom
    ? [{ value: 'other', label: translate(PROVIDER_KEYS.other), icon: logoOf('other'), description: translate('fontProviders.custom') }]
    : PROVIDER_ORDER.map((provider) => ({ value: provider, label: translate(PROVIDER_KEYS[provider]), icon: logoOf(provider) }));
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
        menuClassName="fonts-provider-menu"
        value={family.provider}
        disabled={!context.canChange || custom}
        options={options}
        optionLayout="stacked"
        onChange={(chosen) => {
          const provider = PROVIDER_ORDER.find((each) => each === chosen);
          if (provider === undefined || provider === family.provider) {
            return;
          }
          // Another provider is another set of files: the Replace window, on that provider, for the same family.
          context.act({
            kind: 'add',
            start: {
              mode: { kind: 'replace', cssVariable: family.cssVariable, family: family.name },
              cssVariable: undefined,
              tag: 'exists',
              search: provider === 'local' ? undefined : family.name,
              files: [],
              ...(provider === 'local' ? {} : { provider }),
            },
          });
        }}
      />
      {call !== undefined && <CodeInline text={call} language="javascript" className="fonts-provider-call" />}
    </div>
  );
}

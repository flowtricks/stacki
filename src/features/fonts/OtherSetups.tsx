// "Set up another way": fonts found outside Astro's font system (`@font-face` rules, Google Fonts links,
// Fontsource packages, font files nothing names). Shown as they are; nothing here is rewritten unless asked.
import type { OtherSetup } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { SeoSection } from '../../ui/seo/SeoFrame';
import { OTHER_KEYS } from './fontsText';

export function OtherSetups({ other }: { readonly other: readonly OtherSetup[] }) {
  const translate = useTranslate();
  if (other.length === 0) {
    return undefined;
  }
  return (
    <SeoSection title={translate('fonts.other')} help={translate('fonts.otherHelp')}>
      <div className="seo-list">
        {other.map((each) => (
          <div key={`${each.kind}:${each.family ?? ''}:${each.file}`} className="seo-row fonts-other">
            <span className="seo-row-name">
              <span className="seo-row-text">{each.family ?? translate(OTHER_KEYS[each.kind])}</span>
            </span>
            <span className="fonts-use-file" title={each.file}>
              {each.family === undefined ? each.file : translate('fonts.other.where', { kind: translate(OTHER_KEYS[each.kind]), file: each.file })}
            </span>
          </div>
        ))}
      </div>
    </SeoSection>
  );
}

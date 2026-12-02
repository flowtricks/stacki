// A setting Stacki shows but does not change: worked out by code ("Set in code"), or a plain value the screen does
// not offer (shown as written, in code type). Either way it is one quiet value in the control's place, with the one
// way on at its end: `{}` opens astro.config in the code window, where the role may open code. Why it is read-only
// joins the setting's own explanation in the label's tip (codeStateHelp), so the row keeps one tip.
import type { SiteFieldView } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { BracesIcon } from '../../ui/Icons';
import { SettingsIconAction, SettingsReadOnly } from '../../ui/settingsList/SettingsRowParts';

export function CodeStateValue({ written, openCode }: { readonly written: string | undefined; readonly openCode: (() => void) | undefined }) {
  const translate = useTranslate();
  return (
    <SettingsReadOnly
      tone={written === undefined ? 'quiet' : 'code'}
      end={
        openCode === undefined ? undefined : (
          <SettingsIconAction label={translate('site.openCode')} icon={<BracesIcon size={12} />} presence="always" onClick={openCode} />
        )
      }
    >
      {written ?? translate('site.setInCode')}
    </SettingsReadOnly>
  );
}

/** The row's one tip: the setting's explanation, then why it is read-only when it is. */
export function codeStateHelp(translate: Translator, view: SiteFieldView, help: string): string {
  switch (view.state) {
    case 'code':
      return `${help} ${translate('site.setInCodeHelp')}`;
    case 'unsupported':
      return `${help} ${translate('site.writtenOtherHelp')}`;
    case 'unset':
    case 'value':
      return help;
    default: {
      const exhaustive: never = view;
      return exhaustive;
    }
  }
}

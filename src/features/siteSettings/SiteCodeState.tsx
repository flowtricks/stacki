// A setting Stacki shows but does not change: worked out by code ("Set in code"), or a plain value the screen does
// not offer (shown as written, in code type). Either way it is one quiet value in the control's place, with the one
// way on at its end: `{}` opens astro.config at the setting's lines, where the role may open code; the value is
// traced to where it is really written (src/ui/settingTrace/SettingCodeValue.tsx). Why it is read-only
// joins the setting's own explanation in the label's tip (codeStateHelp), so the row keeps one tip.
import type { SiteFieldView } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { SettingCodeValue } from '../../ui/settingTrace/SettingCodeValue';

export function CodeStateValue({
  path,
  written,
  openCode,
}: {
  /** The setting's path in astro.config, traced to where its value is written. */
  readonly path: readonly string[];
  readonly written: string | undefined;
  readonly openCode: (() => void) | undefined;
}) {
  const translate = useTranslate();
  return (
    <SettingCodeValue
      path={path}
      fallback={written ?? translate('site.setInCode')}
      tone={written === undefined ? 'quiet' : 'code'}
      openLabel={translate('site.openCode')}
      openCode={openCode}
    />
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

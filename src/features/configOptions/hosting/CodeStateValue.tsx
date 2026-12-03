// The hosting mode or adapter when code decides it ("Set in code"): one quiet value in the control's place, with the
// one way on at its end: `{}` opens astro.config at the setting's lines, where the role may open code; the value is
// traced to where it is really written (src/ui/settingTrace/SettingCodeValue.tsx).
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { SettingCodeValue } from '../../../ui/settingTrace/SettingCodeValue';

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

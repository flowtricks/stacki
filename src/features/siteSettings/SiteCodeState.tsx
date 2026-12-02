// A setting Stacki shows but does not change: worked out by code ("Set in code"), or a plain value the screen does
// not offer ("Written another way", with the value as written under the label). The row ends with a quiet chip that
// explains itself as a tip and, where the role may open code, the one way on: astro.config in the code window.
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../../ui/CodeBlock';
import { BracesIcon } from '../../ui/Icons';
import { SettingsChip, SettingsIconAction } from '../../ui/settingsList/SettingsRowParts';

export function CodeStateControl({ written, openCode }: { readonly written: 'code' | 'other'; readonly openCode: (() => void) | undefined }) {
  const translate = useTranslate();
  return (
    <>
      <SettingsChip tip={translate(written === 'code' ? 'site.setInCodeHelp' : 'site.writtenOtherHelp')}>
        {translate(written === 'code' ? 'site.setInCode' : 'site.writtenOther')}
      </SettingsChip>
      {openCode !== undefined && <SettingsIconAction label={translate('site.openCode')} icon={<BracesIcon size={12} />} presence="always" onClick={openCode} />}
    </>
  );
}

/** The value as astro.config writes it, highlighted as code. */
export function WrittenValue({ text }: { readonly text: string }) {
  return <CodeInline text={text} language="javascript" className="site-written" />;
}

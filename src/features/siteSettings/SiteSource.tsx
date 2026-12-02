// The screen's one status line: which file the settings come from. What the screen is for is the line's tip, never
// an info mark or a paragraph.
import { useTranslate } from '../../lib/i18n/useTranslate';
import TipAnchor from '../../ui/TipAnchor';

export function SiteSource({ configFile }: { readonly configFile: string | undefined }) {
  const translate = useTranslate();
  return (
    <div className="seo-heading">
      <TipAnchor text={translate('site.madeHelp')}>
        <span className="seo-made site-made" tabIndex={0}>
          {configFile === undefined ? translate('site.made.none') : translate('site.made', { file: configFile })}
        </span>
      </TipAnchor>
    </div>
  );
}

// Rules other files hold (astro.config beside a `_redirects` list, vercel.json, netlify.toml, .htaccess), shown
// read-only: a host may apply them as well as, or before, the list. They are changed in their own file.
import type { OtherRedirects as Other } from '../../../shared/properties/redirects/redirectsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { BracesIcon } from '../../ui/Icons';
import { useOpenSetting } from '../../ui/settingTrace/useOpenSetting';
import { SeoChip, SeoSection } from '../../ui/seo/SeoFrame';
import { RedirectRow } from './RedirectRow';
import { OTHER_SOURCE_KEYS } from './redirectsText';

const SHOWN_MAX = 20;

export function OtherRedirects({ others, openFile }: { readonly others: readonly Other[]; readonly openFile: ((file: string) => void) | undefined }) {
  const translate = useTranslate();
  const openSetting = useOpenSetting();
  return (
    <>
      {others.map((other) => (
        <SeoSection
          key={`${other.source}:${other.file}`}
          title={translate(OTHER_SOURCE_KEYS[other.source].label, { file: other.file })}
          help={translate(OTHER_SOURCE_KEYS[other.source].help, { file: other.file })}
          action={
            openFile === undefined ? undefined : (
              <button
                type="button"
                className="redirects-open"
                // astro.config's rules open at their own lines; another file opens at its top.
                onClick={() => (other.source === 'astro-config' ? openSetting(['redirects'], () => openFile(other.file)) : openFile(other.file))}
              >
                <BracesIcon size={12} />
                {translate('redirects.openCode')}
              </button>
            )
          }
        >
          <div className="seo-list" data-other={other.source}>
            {other.unreadable && <SeoChip tone="warn" label={translate('redirects.other.unreadable')} help={translate('redirects.other.unreadableHelp')} />}
            {other.rules.slice(0, SHOWN_MAX).map((rule) => (
              <RedirectRow key={rule.id} rule={rule} problems={[]} editable={false} onEdit={() => undefined} onRemove={() => undefined} />
            ))}
            {other.rules.length > SHOWN_MAX && <span className="seo-muted">{translate('redirects.more', { count: other.rules.length - SHOWN_MAX })}</span>}
          </div>
        </SeoSection>
      ))}
    </>
  );
}

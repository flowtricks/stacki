// Rules other files hold (astro.config beside a `_redirects` list, vercel.json, netlify.toml, .htaccess), listed
// read-only under the list: a host may apply them as well as, or before, it. Each file is a quiet heading with a "?"
// on what that host does with it and "Open as code"; its rules are the same one-line rows, every one of them, without
// edit actions. They are changed in their own file.
import { useScrolledSlice } from '../../ui/growingSlice';
import type { OtherRedirects as Other } from '../../../shared/properties/redirects/redirectsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import HelpTip from '../../ui/HelpTip';
import { BracesIcon, WarningTriangleIcon } from '../../ui/Icons';
import { useOpenSetting } from '../../ui/settingTrace/useOpenSetting';
import TipAnchor from '../../ui/TipAnchor';
import { RedirectRow } from './RedirectRow';
import { OTHER_SOURCE_KEYS } from './redirectsText';

export function OtherRedirects({ others, openFile }: { readonly others: readonly Other[]; readonly openFile: ((file: string) => void) | undefined }) {
  const translate = useTranslate();
  const openSetting = useOpenSetting();
  return (
    <>
      {others.map((other) => (
        <section key={`${other.source}:${other.file}`} className="redirects-other" data-other={other.source} aria-label={other.file}>
          <div className="redirects-other-head" data-help-for="other">
            <span className="redirects-other-title">{translate(OTHER_SOURCE_KEYS[other.source].label, { file: other.file })}</span>
            <HelpTip text={translate(OTHER_SOURCE_KEYS[other.source].help, { file: other.file })} />
            {other.unreadable && (
              <TipAnchor text={translate('redirects.other.unreadableHelp')} className="redirects-mark-anchor">
                <span className="redirects-problem" tabIndex={0} data-control="row-problem" role="img" aria-label={translate('redirects.other.unreadable')}>
                  <WarningTriangleIcon size={12} />
                </span>
              </TipAnchor>
            )}
            {openFile !== undefined && (
              <button
                type="button"
                className="redirects-text-button"
                data-control="other-open"
                // astro.config's rules open at their own lines; another file opens at its top.
                onClick={() => (other.source === 'astro-config' ? openSetting(['redirects'], () => openFile(other.file)) : openFile(other.file))}
              >
                <BracesIcon size={12} />
                {translate('redirects.openCode')}
              </button>
            )}
          </div>
          <OtherRules rules={other.rules} />
        </section>
      ))}
    </>
  );
}

/** One file's rules, drawn a batch at a time as the screen is scrolled to them. */
function OtherRules({ rules }: { readonly rules: Other['rules'] }) {
  const { shown, more, sentinelRef } = useScrolledSlice('rules', rules.length, RULES_BATCH);
  return (
    <ol className="redirects-list">
      {rules.slice(0, shown).map((rule) => (
        <RedirectRow key={rule.id} rule={rule} problems={[]} editable={false} draggable={false} rowProps={{}} rowClass="" gap={undefined} actions={undefined} />
      ))}
      {more && <li ref={sentinelRef} aria-hidden="true" />}
    </ol>
  );
}

const RULES_BATCH = 200;

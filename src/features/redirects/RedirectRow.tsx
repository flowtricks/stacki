// One redirect: its old and new address, permanent or temporary, what may be wrong with it (a short tag, the
// explanation in a tip), and, when it can be edited here, Edit and Remove. A rule written in a way this list does
// not edit (code, another status, a host's extras) is shown as it is, with why in a tip.
import type { RedirectProblem } from '../../../shared/properties/redirects/redirectChecks';
import type { RedirectView } from '../../../shared/properties/redirects/redirectsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../../ui/CodeBlock';
import { ArrowRightIcon, PencilIcon, TrashIcon } from '../../ui/Icons';
import { SeoChip } from '../../ui/seo/SeoFrame';
import { REDIRECT_LOCK_KEYS, REDIRECT_PROBLEM_KEYS } from './redirectsText';

export function statusText(translate: ReturnType<typeof useTranslate>, status: number | undefined): string {
  if (status === undefined || status === 301) {
    return translate('redirects.status.permanent');
  }
  return status === 302 ? translate('redirects.status.temporary') : String(status);
}

export function RedirectRow({
  rule,
  problems,
  editable,
  onEdit,
  onRemove,
}: {
  readonly rule: RedirectView;
  readonly problems: readonly RedirectProblem[];
  readonly editable: boolean;
  readonly onEdit: () => void;
  readonly onRemove: () => void;
}) {
  const translate = useTranslate();
  const canEdit = editable && rule.lock === undefined;
  return (
    <div className="redirects-row" data-rule={rule.from} data-lock={rule.lock ?? ''}>
      <div className="redirects-row-main">
        <div className="redirects-addresses">
          <CodeInline text={rule.from || '…'} className="redirects-address" />
          <ArrowRightIcon size={11} className="redirects-arrow" />
          <CodeInline text={rule.to || '…'} className="redirects-address" />
        </div>
        {canEdit && (
          <div className="redirects-actions">
            <button
              type="button"
              className="seo-icon-button"
              data-tooltip={translate('redirects.edit')}
              aria-label={translate('redirects.edit')}
              onClick={onEdit}
            >
              <PencilIcon size={12} />
            </button>
            <button
              type="button"
              className="seo-icon-button"
              data-tooltip={translate('redirects.remove')}
              aria-label={translate('redirects.remove')}
              onClick={onRemove}
            >
              <TrashIcon size={12} />
            </button>
          </div>
        )}
      </div>
      <div className="seo-chips">
        {rule.lock !== 'code' && <span className="redirects-status">{statusText(translate, rule.status)}</span>}
        {rule.lock !== undefined && <SeoChip label={translate(REDIRECT_LOCK_KEYS[rule.lock].label)} help={translate(REDIRECT_LOCK_KEYS[rule.lock].help)} />}
        {problems.map((problem) => (
          <SeoChip
            key={problem.code}
            tone="warn"
            label={translate(REDIRECT_PROBLEM_KEYS[problem.code].label)}
            help={translate(REDIRECT_PROBLEM_KEYS[problem.code].help, { detail: problem.detail })}
          />
        ))}
      </div>
    </div>
  );
}

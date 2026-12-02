// "Add a redirect" and "Edit redirect": the old address, the new address and whether it is permanent (301) or
// temporary (302), then every change it makes to the file, before Save writes it. Addresses are checked where they
// are typed; what is wrong is a toast and a fill on the field, never a line of text under it.
import { useState } from 'react';
import { isNewAddress, isOldAddress, type RedirectStatus } from '../../../shared/properties/redirects/redirectValues';
import type { RedirectEdit, RedirectsPlan } from '../../../shared/properties/redirects/redirectsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { reportErrorToast } from '../../ui/errorNotices';
import InfoHint from '../../ui/InfoHint';
import Popup from '../../ui/Popup';
import SegmentedControl from '../../ui/SegmentedControl';
import { ChangeReview } from '../../ui/settingsSource/ChangeReview';

export interface RedirectDraftForm {
  /** Undefined for a new rule. */
  readonly id: number | undefined;
  readonly from: string;
  readonly to: string;
  readonly status: RedirectStatus;
}

type Step = { readonly kind: 'form' } | { readonly kind: 'review'; readonly plan: RedirectsPlan; readonly edit: RedirectEdit } | { readonly kind: 'busy' };

export function RedirectDialog({
  start,
  pages,
  onPreview,
  onSave,
  onClose,
}: {
  readonly start: RedirectDraftForm;
  /** The site's page addresses, offered as suggestions for the new address. */
  readonly pages: readonly string[];
  readonly onPreview: (edit: RedirectEdit) => Promise<RedirectsPlan | undefined>;
  readonly onSave: (edit: RedirectEdit) => Promise<boolean>;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const [form, setForm] = useState(start);
  const [step, setStep] = useState<Step>({ kind: 'form' });
  const [invalid, setInvalid] = useState<'from' | 'to' | undefined>(undefined);
  const statuses = [
    { value: 'permanent' as const, label: translate('redirects.dialog.permanent') },
    { value: 'temporary' as const, label: translate('redirects.dialog.temporary') },
  ];
  const editOf = (): RedirectEdit | undefined => {
    const from = form.from.trim();
    const to = form.to.trim();
    if (!isOldAddress(from)) {
      setInvalid('from');
      reportErrorToast(translate('redirects.invalid.from'));
      return undefined;
    }
    if (!isNewAddress(to)) {
      setInvalid('to');
      reportErrorToast(translate('redirects.invalid.to'));
      return undefined;
    }
    const rule = { from, to, status: form.status };
    return form.id === undefined ? { kind: 'add', rule } : { kind: 'update', id: form.id, rule };
  };
  const review = async (): Promise<void> => {
    const edit = editOf();
    if (edit === undefined) {
      return;
    }
    setStep({ kind: 'busy' });
    const plan = await onPreview(edit);
    setStep(plan === undefined ? { kind: 'form' } : { kind: 'review', plan, edit });
  };
  const title = translate(form.id === undefined ? 'redirects.add' : 'redirects.edit');
  const suggestions = form.to.trim().length === 0 ? [] : pages.filter((page) => page.startsWith(form.to.trim()) && page !== form.to.trim()).slice(0, 5);
  return (
    <Popup className="modal redirects-dialog" role="dialog" label={title} onClose={onClose}>
      {({ close }) => (
        <>
          <div className="modal-header">{step.kind === 'review' ? translate('redirects.dialog.reviewTitle') : title}</div>
          <div className="modal-body redirects-dialog-body">
            {step.kind === 'review' ? (
              <ChangeReview changes={[step.plan.change]} />
            ) : (
              <>
                <label className="redirects-field">
                  <span className="redirects-label">
                    {translate('redirects.dialog.from')}
                    <InfoHint text={translate('redirects.dialog.fromHelp')} />
                  </span>
                  <input
                    type="text"
                    value={form.from}
                    placeholder="/old-page"
                    spellCheck={false}
                    aria-invalid={invalid === 'from'}
                    onChange={(event) => {
                      const from = event.target.value;
                      setForm((current) => ({ ...current, from }));
                      setInvalid(undefined);
                    }}
                  />
                </label>
                <label className="redirects-field">
                  <span className="redirects-label">
                    {translate('redirects.dialog.to')}
                    <InfoHint text={translate('redirects.dialog.toHelp')} />
                  </span>
                  <input
                    type="text"
                    value={form.to}
                    placeholder="/new-page"
                    spellCheck={false}
                    aria-invalid={invalid === 'to'}
                    onChange={(event) => {
                      const to = event.target.value;
                      setForm((current) => ({ ...current, to }));
                      setInvalid(undefined);
                    }}
                  />
                </label>
                {suggestions.length > 0 && (
                  <div className="redirects-suggestions" aria-label={translate('redirects.dialog.suggestions')}>
                    {suggestions.map((page) => (
                      <button key={page} type="button" className="redirects-suggestion" onClick={() => setForm((current) => ({ ...current, to: page }))}>
                        {page}
                      </button>
                    ))}
                  </div>
                )}
                <div className="redirects-field">
                  <span className="redirects-label">
                    {translate('redirects.dialog.status')}
                    <InfoHint text={translate('redirects.dialog.statusHelp')} />
                  </span>
                  <SegmentedControl<'permanent' | 'temporary'>
                    options={statuses}
                    value={form.status === 301 ? 'permanent' : 'temporary'}
                    onChange={(choice) => setForm((current) => ({ ...current, status: choice === 'permanent' ? 301 : 302 }))}
                    ariaLabel={translate('redirects.dialog.status')}
                  />
                </div>
              </>
            )}
          </div>
          <div className="modal-footer">
            {step.kind === 'review' ? (
              <>
                <button type="button" onClick={() => setStep({ kind: 'form' })}>
                  {translate('redirects.dialog.back')}
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    const edit = step.edit;
                    setStep({ kind: 'busy' });
                    void onSave(edit).then((written) => {
                      if (written) {
                        close();
                      } else {
                        setStep({ kind: 'form' });
                      }
                    });
                  }}
                >
                  {translate('redirects.dialog.save')}
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={close}>
                  {translate('redirects.dialog.cancel')}
                </button>
                <button type="button" className="primary" disabled={step.kind === 'busy'} onClick={() => void review()}>
                  {translate('redirects.dialog.review')}
                </button>
              </>
            )}
          </div>
        </>
      )}
    </Popup>
  );
}

// "Add redirect" and "Edit redirect": the old address (a page or folder of the site from the site path picker, or any
// address typed under Custom…), where it sends visitors (a page or folder of this site, chosen from the same picker,
// or any address typed: a path, a pattern, a full link to another site) and whether it is permanent or
// temporary, each with a "?" in plain words. What would go wrong with the redirect (a loop, a chain, an address used
// twice, a page it hides, a missing leading slash) is checked as it is typed, against the list as it stands, and shown
// as a warning mark on the field's label: its tip says what and how to fix it, and pressing it fixes the field. Save
// writes at once; the toast after it has Undo. A value that cannot be saved at all is a toast, never a line of text.
import { useMemo, useState } from 'react';
import { checkRedirects, type RedirectProblem, type RedirectProblemCode } from '../../../shared/properties/redirects/redirectChecks';
import { isNewAddress, isOldAddress, type RedirectStatus } from '../../../shared/properties/redirects/redirectValues';
import type { RedirectEdit, RedirectsState } from '../../../shared/properties/redirects/redirectsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { reportErrorToast } from '../../ui/errorNotices';
import HelpTip from '../../ui/HelpTip';
import { WarningTriangleIcon } from '../../ui/Icons';
import { SitePathPicker, sitePathChoices, sitePathShown } from '../../ui/SitePathPicker';
import Popup from '../../ui/Popup';
import { markAutofocus } from './redirectsText';
import SegmentedControl from '../../ui/SegmentedControl';
import TipAnchor from '../../ui/TipAnchor';
import { REDIRECT_FIX_KEYS, REDIRECT_PROBLEM_KEYS } from './redirectsText';

export interface RedirectDraftForm {
  /** Undefined for a new rule. */
  readonly id: number | undefined;
  readonly from: string;
  readonly to: string;
  readonly status: RedirectStatus;
}

type TargetKind = 'page' | 'other';

/** What is wrong with the typed redirect, for the field it is about. */
interface FieldIssue {
  readonly text: string;
  /** The field's value after the fix, when one press can fix it. */
  readonly fixed: string | undefined;
}

const FROM_PROBLEMS: ReadonlySet<RedirectProblemCode> = new Set(['duplicate', 'page-hidden', 'slash', 'case']);
const FIXABLE: ReadonlySet<RedirectProblemCode> = new Set(['chain', 'slash', 'case']);

/** The typed redirect checked against the rest of the list, as the host will check it once it is written. */
export function draftProblems(state: RedirectsState, form: Pick<RedirectDraftForm, 'id' | 'from' | 'to'>): readonly RedirectProblem[] {
  const from = form.from.trim();
  // Before a new address is chosen, an outside one stands in: it leads nowhere on the site, so only the old address's
  // own problems (twice, hiding a page, its slash or capitals) are found.
  const to = isNewAddress(form.to.trim()) ? form.to.trim() : 'https://example.invalid/';
  if (!isOldAddress(from)) {
    return [];
  }
  const others = state.rules.filter((rule) => rule.id !== form.id && rule.lock !== 'code' && rule.to.length > 0);
  const rules = [...others.map((rule) => ({ from: rule.from, to: rule.to })), { from, to }];
  const draftIndex = rules.length - 1;
  const context = {
    pages: state.pages,
    routes: state.routes,
    trailingSlash: state.trailingSlash,
    winner: state.target.kind === 'file' ? 'first' : 'last',
  } as const;
  return checkRedirects(rules, context).filter((problem) => problem.index === draftIndex);
}

export function RedirectDialog({
  start,
  state,
  onSave,
  onClose,
}: {
  readonly start: RedirectDraftForm;
  readonly state: RedirectsState;
  /** Writes the edit; true when it was written. */
  readonly onSave: (edit: RedirectEdit) => Promise<boolean>;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const [form, setForm] = useState(start);
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState<'from' | 'to' | undefined>(undefined);
  const [targetKind, setTargetKind] = useState<TargetKind>(() =>
    start.to.length === 0 || sitePathShown(start.to, sitePathChoices(state.pages), { site: false }).kind === 'choice' ? 'page' : 'other',
  );
  const problems = useMemo(() => draftProblems(state, form), [state, form]);
  const issueOf = (field: 'from' | 'to'): FieldIssue | undefined => {
    if (field === 'from') {
      const typed = form.from.trim();
      if (typed.length > 0 && !typed.startsWith('/') && isOldAddress(`/${typed}`)) {
        return {
          text: `${translate('redirects.problem.slashMissingHelp')} ${translate('redirects.fix.slashMissing', { detail: `/${typed}` })}`,
          fixed: `/${typed}`,
        };
      }
    }
    const problem = problems.find((each) => FROM_PROBLEMS.has(each.code) === (field === 'from'));
    if (problem === undefined) {
      return undefined;
    }
    const help = translate(REDIRECT_PROBLEM_KEYS[problem.code].help, { detail: problem.detail });
    if (!FIXABLE.has(problem.code)) {
      return { text: help, fixed: undefined };
    }
    return { text: `${help} ${translate(REDIRECT_FIX_KEYS[problem.code], { detail: problem.detail })}`, fixed: problem.detail };
  };
  const set = (field: 'from' | 'to', value: string): void => {
    setForm((current) => ({ ...current, [field]: value }));
    setInvalid(undefined);
  };
  const save = async (): Promise<void> => {
    const from = form.from.trim();
    const to = form.to.trim();
    if (!isOldAddress(from)) {
      setInvalid('from');
      reportErrorToast(translate('redirects.invalid.from'));
      return;
    }
    if (!isNewAddress(to)) {
      setInvalid('to');
      reportErrorToast(translate('redirects.invalid.to'));
      return;
    }
    const rule = { from, to, status: form.status };
    setBusy(true);
    const written = await onSave(form.id === undefined ? { kind: 'add', rule } : { kind: 'update', id: form.id, rule });
    setBusy(false);
    if (written) {
      onClose();
    }
  };
  const title = translate(form.id === undefined ? 'redirects.add' : 'redirects.dialog.editTitle');
  const choices = useMemo(() => sitePathChoices(state.pages), [state.pages]);
  const pickerWords = {
    label: translate('redirects.dialog.from'),
    search: translate('redirects.dialog.searchPages'),
    folderAll: translate('redirects.dialog.folderAll'),
    site: undefined,
    placeholder: translate('redirects.dialog.choosePage'),
  };
  return (
    <Popup className="modal redirects-dialog" role="dialog" label={title} onClose={onClose}>
      {({ close }) => (
        <form
          className="redirects-dialog-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="modal-header">{title}</div>
          <div className="modal-body redirects-dialog-body">
            <div className="redirects-field">
              <FieldLabel
                text={translate('redirects.dialog.from')}
                help={translate('redirects.dialog.fromHelp')}
                control="dialog-from"
                issue={issueOf('from')}
                onFix={(value) => set('from', value)}
              >
                {form.from.includes('?') && <HelpTip text={translate('redirects.dialog.queryHelp')} />}
              </FieldLabel>
              {/* A page or folder of the site from the menu, or Custom… for any old address (the usual case: an address
                  no page has any more), typed as before. */}
              <div data-control="dialog-from-pick" className="redirects-from-picker">
                <SitePathPicker
                  path={form.from}
                  choices={choices}
                  words={pickerWords}
                  disabled={false}
                  invalid={invalid === 'from'}
                  custom={{
                    label: translate('redirects.dialog.custom'),
                    field: (
                      <input
                        type="text"
                        className="redirects-input"
                        data-control="dialog-from"
                        value={form.from}
                        placeholder="/old-page"
                        spellCheck={false}
                        aria-label={translate('redirects.dialog.from')}
                        aria-invalid={invalid === 'from'}
                        // A modal window gives its first focus to the element marked `autofocus` (showModal), else to its
                        // first focusable one, which here is a "?" whose tip would open at once; React's autoFocus sets no
                        // attribute.
                        ref={markAutofocus}
                        onChange={(event) => set('from', event.target.value)}
                      />
                    ),
                  }}
                  onChoose={(path) => set('from', path)}
                />
              </div>
            </div>
            <div className="redirects-field">
              <FieldLabel
                text={translate('redirects.dialog.to')}
                help={translate('redirects.dialog.toHelp')}
                control="dialog-to-kind"
                issue={issueOf('to')}
                onFix={(value) => set('to', value)}
              />
              <div data-control="dialog-to-kind">
                <SegmentedControl<TargetKind>
                  options={[
                    { value: 'page', label: translate('redirects.dialog.toPage') },
                    { value: 'other', label: translate('redirects.dialog.toOther') },
                  ]}
                  value={targetKind}
                  onChange={setTargetKind}
                  ariaLabel={translate('redirects.dialog.to')}
                />
              </div>
              {targetKind === 'page' ? (
                <div data-control="dialog-page" className="redirects-page-chooser">
                  {/* The same menu as From, without Custom…: any other address is "Other address". */}
                  <SitePathPicker
                    path={form.to}
                    choices={choices}
                    words={{ ...pickerWords, label: translate('redirects.dialog.choosePage') }}
                    disabled={false}
                    invalid={invalid === 'to'}
                    custom={undefined}
                    onChoose={(path) => set('to', path)}
                  />
                </div>
              ) : (
                <input
                  type="text"
                  className="redirects-input"
                  data-control="dialog-to"
                  value={form.to}
                  placeholder="/new-page"
                  spellCheck={false}
                  aria-label={translate('redirects.dialog.to')}
                  aria-invalid={invalid === 'to'}
                  onChange={(event) => set('to', event.target.value)}
                />
              )}
            </div>
            <div className="redirects-field">
              <FieldLabel
                text={translate('redirects.dialog.status')}
                help={translate('redirects.dialog.statusHelp')}
                control="dialog-status"
                issue={undefined}
                onFix={() => undefined}
              />
              <div data-control="dialog-status">
                <SegmentedControl<'permanent' | 'temporary'>
                  options={[
                    { value: 'permanent', label: translate('redirects.dialog.permanent') },
                    { value: 'temporary', label: translate('redirects.dialog.temporary') },
                  ]}
                  value={form.status === 301 ? 'permanent' : 'temporary'}
                  onChange={(choice) => setForm((current) => ({ ...current, status: choice === 'permanent' ? 301 : 302 }))}
                  ariaLabel={translate('redirects.dialog.status')}
                />
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" data-control="dialog-cancel" onClick={close}>
              {translate('redirects.dialog.cancel')}
            </button>
            <button type="submit" className="primary" data-control="dialog-save" disabled={busy}>
              {form.id === undefined ? translate('redirects.add') : translate('redirects.dialog.save')}
            </button>
          </div>
        </form>
      )}
    </Popup>
  );
}

// A field's label: its words, its "?", anything the typed value adds (the query string's own "?"), and, when something
// is wrong, the warning mark at the row's end. A mark that can fix the field is a button.
function FieldLabel({
  text,
  help,
  control,
  issue,
  onFix,
  children,
}: {
  readonly text: string;
  readonly help: string;
  readonly control: string;
  readonly issue: FieldIssue | undefined;
  readonly onFix: (value: string) => void;
  readonly children?: React.ReactNode;
}) {
  return (
    <span className="redirects-label" data-help-for={control}>
      <span className="redirects-label-text">{text}</span>
      <HelpTip text={help} />
      {children}
      {issue !== undefined && (
        <TipAnchor text={issue.text} className="redirects-issue-anchor">
          <button
            type="button"
            className="redirects-problem"
            data-control="dialog-issue"
            disabled={issue.fixed === undefined}
            aria-label={issue.text}
            onClick={() => {
              if (issue.fixed !== undefined) {
                onFix(issue.fixed);
              }
            }}
          >
            <WarningTriangleIcon size={12} />
          </button>
        </TipAnchor>
      )}
    </span>
  );
}

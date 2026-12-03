// One redirect on one line: its old address, an arrow, its new address, each cut short with an ellipsis when the
// panel is narrow (the full address is the tooltip). Pressing an address changes it in place: Enter keeps it, Escape
// puts it back. A clock marks a temporary redirect; a warning mark appears only when something is wrong, its tip says
// what and how it will be fixed, and pressing it fixes it. Edit and Remove show on hover or focus, over the row's end,
// so they take no room at rest; the one mark a row may carry has a fixed slot at the end, so every arrow lines up. A rule written in a way the list does not edit is shown as it is, with why in a tip.
import { useState, type HTMLAttributes, type RefCallback } from 'react';
import { assert } from '../../../shared/core/assert';
import type { RedirectProblem } from '../../../shared/properties/redirects/redirectChecks';
import { isPattern } from '../../../shared/properties/redirects/redirectMatch';
import { REDIRECT_LIMITS } from '../../../shared/properties/redirects/redirectLimits';
import type { RedirectView } from '../../../shared/properties/redirects/redirectsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../../ui/CodeBlock';
import { DropLine } from '../../ui/DropLine';
import { ArrowRightIcon, ClockIcon, LockIcon, PencilIcon, TrashIcon, WarningTriangleIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';
import { REDIRECT_FIX_KEYS, REDIRECT_LOCK_KEYS, REDIRECT_PROBLEM_KEYS } from './redirectsText';

export type AddressField = 'from' | 'to';

export interface RedirectRowActions {
  readonly onEdit: () => void;
  readonly onRemove: () => void;
  /** Presses the warning mark: fixes the first problem. */
  readonly onFix: () => void;
  /** A changed address typed in place; the row goes back to reading once it is handed over. */
  readonly onRename: (field: AddressField, value: string) => void;
}

type RowProps = HTMLAttributes<HTMLElement> & { readonly ref?: RefCallback<HTMLElement> };

export function RedirectRow({
  rule,
  problems,
  editable,
  draggable,
  rowProps,
  rowClass,
  gap,
  actions,
}: {
  readonly rule: RedirectView;
  readonly problems: readonly RedirectProblem[];
  readonly editable: boolean;
  /** The row may be dragged: the list's order decides which rule wins, and it may be changed. */
  readonly draggable: boolean;
  readonly rowProps: RowProps;
  readonly rowClass: string;
  /** While a row is dragged: the blue insertion line in the gap above this row, or below the last. */
  readonly gap: 'before' | 'after' | undefined;
  readonly actions: RedirectRowActions | undefined;
}) {
  const translate = useTranslate();
  const [renaming, setRenaming] = useState<AddressField | undefined>(undefined);
  assert(problems.length <= REDIRECT_LIMITS.problemsMax, 'A row lists a bounded number of problems');
  assert(
    problems.every((problem) => problem.code in REDIRECT_PROBLEM_KEYS),
    'Every problem has words',
  );
  const canEdit = editable && rule.lock === undefined && actions !== undefined;
  const problemText = problems
    .map((problem) => `${translate(REDIRECT_PROBLEM_KEYS[problem.code].help, { detail: problem.detail })}`)
    // A chain's own words already name its fix (point it straight at the end).
    .concat(
      problems[0] === undefined || !canEdit || problems[0].code === 'chain'
        ? []
        : [translate(REDIRECT_FIX_KEYS[problems[0].code], { detail: problems[0].detail })],
    )
    .join(' ');
  const address = (field: AddressField) => {
    const value = rule[field] || '…';
    if (renaming === field && actions !== undefined) {
      return <RenameInput field={field} start={rule[field]} onDone={(next) => finishRename(field, next)} />;
    }
    const tip = field === 'from' && isPattern(rule.from) ? `${value} · ${translate('redirects.wildcardHelp')}` : value;
    return (
      <TipAnchor text={tip} className="redirects-address-anchor">
        <button
          type="button"
          className="redirects-address"
          data-control={field === 'from' ? 'row-from' : 'row-to'}
          data-address={field}
          // A press that moves becomes a drag of the row (useListReorder); a press that stays changes the address.
          data-drag-through={draggable ? '' : undefined}
          disabled={!canEdit}
          aria-label={translate('redirects.editAddress', { address: value })}
          onClick={() => setRenaming(field)}
        >
          <CodeInline text={value} />
        </button>
      </TipAnchor>
    );
  };
  const finishRename = (field: AddressField, next: string | undefined): void => {
    setRenaming(undefined);
    if (next !== undefined && next.trim() !== rule[field] && actions !== undefined) {
      actions.onRename(field, next.trim());
    }
  };
  return (
    <li
      {...rowProps}
      className={['redirects-row', rowClass, problems.length > 0 ? 'has-problem' : ''].filter((name) => name.length > 0).join(' ')}
      data-control="row"
      data-rule={rule.from}
      data-lock={rule.lock ?? ''}
    >
      {gap !== undefined && (
        <span className={`redirects-gap is-${gap}`}>
          <DropLine />
        </span>
      )}
      {address('from')}
      <ArrowRightIcon size={11} className="redirects-arrow" />
      {address('to')}
      <span className="redirects-slot">
        {problems.length === 0 && rule.lock !== undefined && (
          <TipAnchor
            text={`${translate(REDIRECT_LOCK_KEYS[rule.lock].label)}: ${translate(REDIRECT_LOCK_KEYS[rule.lock].help)}`}
            className="redirects-mark-anchor"
          >
            <span className="redirects-mark" data-control="row-lock" tabIndex={0}>
              <LockIcon size={12} />
            </span>
          </TipAnchor>
        )}
        {problems.length === 0 && rule.lock === undefined && rule.status === 302 && (
          <TipAnchor text={`${translate('redirects.status.temporary')}: ${translate('redirects.dialog.statusHelp')}`} className="redirects-mark-anchor">
            <span className="redirects-mark" tabIndex={0} data-control="row-temporary" data-status="temporary">
              <ClockIcon size={12} />
            </span>
          </TipAnchor>
        )}
        {problems.length > 0 && (
          <TipAnchor text={problemText} className="redirects-mark-anchor">
            <button
              type="button"
              className="redirects-problem"
              data-control="row-problem"
              data-problems={problems.map((problem) => problem.code).join(' ')}
              aria-label={problems.map((problem) => translate(REDIRECT_PROBLEM_KEYS[problem.code].label)).join(', ')}
              disabled={!canEdit}
              onClick={actions?.onFix}
            >
              <WarningTriangleIcon size={12} />
            </button>
          </TipAnchor>
        )}
      </span>
      {canEdit && (
        <span className="redirects-row-actions">
          <TipAnchor text={translate('redirects.edit')}>
            <button type="button" className="redirects-icon-button" data-control="row-edit" aria-label={translate('redirects.edit')} onClick={actions.onEdit}>
              <PencilIcon size={12} />
            </button>
          </TipAnchor>
          <TipAnchor text={translate('redirects.remove')}>
            <button
              type="button"
              className="redirects-icon-button"
              data-control="row-remove"
              aria-label={translate('redirects.remove')}
              onClick={actions.onRemove}
            >
              <TrashIcon size={12} />
            </button>
          </TipAnchor>
        </span>
      )}
    </li>
  );
}

// The address as a field, in the row, until Enter keeps it (handed over as typed), Escape or a press elsewhere with
// nothing changed puts it back. A press elsewhere with a change keeps it, as a rename does across the app.
function RenameInput({ field, start, onDone }: { readonly field: AddressField; readonly start: string; readonly onDone: (next: string | undefined) => void }) {
  const [value, setValue] = useState(start);
  return (
    <input
      className="redirects-rename"
      data-control={field === 'from' ? 'row-from' : 'row-to'}
      aria-label={start}
      value={value}
      spellCheck={false}
      // A field that opens where the person pressed is where they mean to type.
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          onDone(value);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onDone(undefined);
        }
      }}
      onBlur={() => onDone(value === start ? undefined : value)}
    />
  );
}

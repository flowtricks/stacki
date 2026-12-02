// One group of advanced settings: a row with the group's icon, its plain-words name and a quiet one-line summary
// of its settings, a small mark when any of them differs from Astro's default (or is set in code), and the
// group's one reset. A tap opens the group in place; the reset opens Review changes for every written setting of
// the group at once, as one undo step (advancedGroups.ts).
import type { ReactNode } from 'react';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { ChevronDownIcon, ChevronRightIcon, ResetIcon } from '../../../ui/Icons';
import TipAnchor from '../../../ui/TipAnchor';
import type { GroupStatus, ShownGroup } from './advancedGroups';

export function AdvancedGroup({
  group,
  icon,
  summary,
  status,
  open,
  onToggle,
  onReset,
  children,
}: {
  readonly group: ShownGroup;
  readonly icon: ReactNode;
  readonly summary: string;
  readonly status: GroupStatus;
  readonly open: boolean;
  readonly onToggle: () => void;
  /** Undefined when nothing in the group can be reset (all default, set in code, or no change rights). */
  readonly onReset: (() => void) | undefined;
  readonly children: ReactNode;
}) {
  const translate = useTranslate();
  const title = translate(group.title);
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
  const mark = status === 'default' ? undefined : translate(status === 'code' ? 'fonts.advanced.codeHelp' : 'fonts.advanced.groupChanged');
  return (
    <section className="fonts-group" data-group={group.id} data-group-status={status} data-open={open ? 'true' : 'false'} aria-label={title}>
      <div className="fonts-group-head">
        <button type="button" className="fonts-group-toggle" aria-expanded={open} data-group-toggle={group.id} onClick={onToggle}>
          <span className="fonts-group-icon" aria-hidden="true">
            {icon}
          </span>
          <span className="fonts-group-title">{title}</span>
          <span className="fonts-group-summary" data-group-summary="">
            {summary}
          </span>
          <Chevron size={12} />
        </button>
        {mark !== undefined && (
          <TipAnchor text={mark}>
            <span className={status === 'code' ? 'fonts-group-mark is-code' : 'fonts-group-mark'} tabIndex={0} aria-label={mark} data-group-mark={status} />
          </TipAnchor>
        )}
        {onReset !== undefined && (
          <TipAnchor text={translate('fonts.advanced.groupReset', { group: title })}>
            <button
              type="button"
              className="fonts-group-reset"
              aria-label={translate('fonts.advanced.groupReset', { group: title })}
              data-group-reset={group.id}
              onClick={onReset}
            >
              <ResetIcon size={12} />
            </button>
          </TipAnchor>
        )}
      </div>
      {open && (
        <div className="fonts-group-body" data-group-body={group.id}>
          {children}
        </div>
      )}
    </section>
  );
}

// One group of advanced settings, flat inside the font card, no card of its own, no fill, no border: groups are set
// apart by space. A group hides its fields behind a header only when the disclosure rule says so (advancedGroups.ts
// `needsDisclosure`: four fields or more, or rare and risky ones); then the header is a plain button (chevron, the
// group's plain-words name, a muted one-line summary) whose focus wears the app's one focus ring (controls.css).
// Otherwise its fields are shown in place under a small muted heading (when the section has enough groups to need
// one). Either way the name's line ends with the one changed mark and the group's undo (ChangedMark.tsx), which opens
// Review changes for every written setting of the group at once, as one undo step.
import type { ReactNode } from 'react';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { ChevronDownIcon, ChevronRightIcon } from '../../../ui/Icons';
import type { GroupStatus, ShownGroup } from './advancedGroups';
import { ChangedMark } from './ChangedMark';

export type GroupLayout = 'disclosure' | 'heading' | 'plain';

export function AdvancedGroup({
  group,
  layout,
  summary,
  status,
  open,
  onToggle,
  onReset,
  children,
}: {
  readonly group: ShownGroup;
  /** `disclosure`: closed behind its header; `heading`: shown under a small heading; `plain`: shown with no heading. */
  readonly layout: GroupLayout;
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
  const shown = layout !== 'disclosure' || open;
  return (
    <section className={`fonts-group is-${layout}`} data-group={group.id} data-group-status={status} data-open={shown ? 'true' : 'false'} aria-label={title}>
      {layout === 'disclosure' && (
        <div className="fonts-group-head">
          <button type="button" className="fonts-group-toggle" aria-expanded={open} data-group-toggle={group.id} onClick={onToggle}>
            <Chevron size={12} className={open ? 'fonts-group-chevron' : 'fonts-group-chevron icon-mirror-rtl'} />
            <span className="fonts-group-title">{title}</span>
            <span className="fonts-group-summary" data-group-summary="">
              {summary}
            </span>
          </button>
          <ChangedMark status={status} name={title} onReset={onReset} />
        </div>
      )}
      {layout === 'heading' && (
        <div className="fonts-group-head">
          <h5 className="fonts-group-heading">{title}</h5>
          <ChangedMark status={status} name={title} onReset={onReset} />
        </div>
      )}
      {shown && (
        <div className="fonts-group-body" data-group-body={group.id}>
          {children}
        </div>
      )}
    </section>
  );
}

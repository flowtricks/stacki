// A group of settings rows under a quiet heading: one icon (the only icons in a settings list; rows are plain
// text), the title in small capitals with its one explanation as a tip, an optional count of changed settings, and
// an optional fold. Groups are set apart by whitespace only: no card, no fill, no border. A folded group draws no
// rows; the heading is a button that says whether it is open. The group is a container for width queries, so its
// rows switch between the narrow layout (label over a full-width control) and the wide one (two aligned columns).
import { useId, type ReactNode } from 'react';
import { ChevronDownIcon, ChevronRightIcon } from '../Icons';
import { useHelpTip } from './useHelpTip';
import './settingsList.css';

export interface SettingsGroupProps {
  /** A stable name for the group, kept on the element so tests and requests can find it. */
  readonly id: string;
  readonly icon: ReactNode;
  readonly title: string;
  /** The group's one explanation, shown as a tip on the title. */
  readonly help?: string;
  /** How many settings in the group differ from their default; shown quietly when above zero. */
  readonly count?: number;
  /** Present when the group folds: whether it is open, and the toggle. */
  readonly fold?: { readonly open: boolean; readonly onToggle: () => void };
  /** A small tool at the heading's end. */
  readonly action?: ReactNode;
  readonly children: ReactNode;
}

export function SettingsGroup({ id, icon, title, help, count, fold, action, children }: SettingsGroupProps) {
  const titleId = useId();
  const tip = useHelpTip(help);
  const open = fold === undefined || fold.open;
  const heading = (
    <>
      <span className="settings-group-icon" aria-hidden="true">
        {icon}
      </span>
      <span
        ref={tip.anchorRef}
        className="settings-group-title settings-help-anchor"
        id={titleId}
        data-help={help === undefined ? undefined : ''}
        {...tip.labelHandlers}
      >
        {title}
      </span>
      {count !== undefined && count > 0 && <span className="settings-group-count">{count}</span>}
    </>
  );
  return (
    <section
      className="settings-group"
      data-settings-group={id}
      data-open={open ? 'true' : 'false'}
      aria-labelledby={titleId}
      aria-describedby={tip.describedBy}
    >
      <div className="settings-group-head" {...tip.rowHandlers}>
        {fold === undefined ? (
          <h4 className="settings-group-heading">{heading}</h4>
        ) : (
          <h4 className="settings-group-heading">
            <button type="button" className="settings-group-fold" aria-expanded={fold.open} onClick={fold.onToggle}>
              {heading}
              <span className="settings-group-chevron" aria-hidden="true">
                {fold.open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
              </span>
            </button>
          </h4>
        )}
        {action}
        {tip.node}
      </div>
      {open && <div className="settings-group-body">{children}</div>}
    </section>
  );
}

/** A plain subheading inside a group, for its sections: text only, no icon, so the group's icon stays the landmark. */
export function SettingsSubgroup({ id, title, children }: { readonly id: string; readonly title: string; readonly children: ReactNode }) {
  const titleId = useId();
  return (
    <div className="settings-subgroup" role="group" aria-labelledby={titleId} data-settings-subgroup={id}>
      <div className="settings-subgroup-title" id={titleId}>
        {title}
      </div>
      {children}
    </div>
  );
}

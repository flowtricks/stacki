// A group of settings rows under a quiet heading: a small icon and the title, with the group's one explanation as a
// tip on the title (no info mark). The rows share one subtle background; nothing inside draws a card per row, a
// border or a divider, so a long settings screen reads as a few calm lists rather than a stack of boxes. The group
// is a container for width queries, so a row's wide input sits beside its label when there is room and drops under
// it in a narrow panel (settingsList.css).
import { useId, type ReactNode } from 'react';
import { useHelpTip } from './useHelpTip';
import './settingsList.css';

export interface SettingsGroupProps {
  /** A stable name for the group, kept on the element so tests and requests can find it. */
  readonly id: string;
  readonly icon: ReactNode;
  readonly title: string;
  /** The group's one explanation, shown as a tip on the title. */
  readonly help?: string;
  /** A small tool at the heading's end. */
  readonly action?: ReactNode;
  readonly children: ReactNode;
}

export function SettingsGroup({ id, icon, title, help, action, children }: SettingsGroupProps) {
  const titleId = useId();
  const tip = useHelpTip(help);
  return (
    <section className="settings-group" data-settings-group={id} aria-labelledby={titleId} aria-describedby={tip.describedBy}>
      <div className="settings-group-head">
        <span className="settings-group-icon" aria-hidden="true">
          {icon}
        </span>
        <h4 className="settings-group-title" id={titleId}>
          <span ref={tip.anchorRef} className="settings-help-anchor" data-help={help === undefined ? undefined : ''} {...tip.labelHandlers}>
            {title}
          </span>
        </h4>
        {action}
        {tip.node}
      </div>
      <div className="settings-group-body">{children}</div>
    </section>
  );
}

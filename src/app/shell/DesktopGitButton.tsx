// The Git panel's button, right after the address bar: page, address, Git, read left to right as "this page, here, in this
// repository". It stands apart from the rail because Git is about the whole project, not about what is on the canvas.
//
// It opens the same panel in the same place the rail's button did (the left panel area), so the history, the branch switcher
// and the commit box keep the width a person gave them, and ⌥G (railShortcuts.ts) still toggles it.
import { useContext } from 'react';
import { CommitReminderRailDot, CommitReminderRailTip } from '../../features/git/GitChipView';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { currentDesktopPlatform } from '../../lib/shortcutLabel';
import { useDelayedTooltip } from '../../ui/delayedTooltip';
import FittedTooltip from '../../ui/FittedTooltip';
import type { ShellView } from '../App';
import { FEATURE_ICONS } from '../featureIcons';
import { shortcutOf } from '../railShortcuts';
import { DesktopGitContext } from './DesktopGitPull';
import './desktopGitButton.css';

const GitPanelIcon = FEATURE_ICONS['panel:history'];

/** The chord as this platform writes it. */
function gitShortcutLabel(platform: NodeJS.Platform): string {
  const label = shortcutOf('history');
  return platform === 'darwin' ? label : label.replace('⌥', 'Alt+');
}

/** Absent for a role without the Git panel, which has nothing to open. */
export function DesktopGitButton({ app }: { readonly app: Pick<ShellView, 'leftTab' | 'setLeftTab' | 'inPreview' | 'exitPreview'> }) {
  const git = useContext(DesktopGitContext);
  const translate = useTranslate();
  const tooltip = useDelayedTooltip();
  if (git === undefined || git.access === 'denied') {
    return undefined;
  }
  const { reminder } = git.session.host;
  const name = translate('rail.history');
  const label = translate('rail.withShortcut', { label: name, shortcut: gitShortcutLabel(currentDesktopPlatform()) });
  // The interactive preview covers the panels, so one open beneath it is not showing.
  const open = app.leftTab === 'history' && !app.inPreview;
  const press = (): void => {
    tooltip.hide();
    if (app.inPreview) {
      // Unlike the rail, this button can be reached during the preview; opening a panel underneath it would look like nothing happened.
      app.exitPreview();
      app.setLeftTab('history');
    } else {
      app.setLeftTab((tab) => (tab === 'history' ? undefined : 'history'));
    }
  };
  return (
    <>
      <button
        type="button"
        className={`titlebar-btn titlebar-git ${open ? 'on' : ''}`}
        aria-label={label}
        aria-pressed={open}
        onMouseEnter={tooltip.show}
        onMouseLeave={tooltip.hide}
        onClick={press}
      >
        <span className="titlebar-git-icon">
          <GitPanelIcon size={14} />
          {/* The open panel's Changes list and note already say what the dot does. */}
          {!open && <CommitReminderRailDot reminder={reminder} />}
        </span>
        <span className="titlebar-git-name">{name}</span>
      </button>
      {tooltip.value ? (
        <FittedTooltip anchor={tooltip.value}>
          <CommitReminderRailTip label={label} reminder={reminder} />
        </FittedTooltip>
      ) : undefined}
    </>
  );
}

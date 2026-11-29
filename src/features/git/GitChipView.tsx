import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import { GitPullControl } from './GitPullControl';
import type { GitIncomingState } from './useGitIncoming';
import { COMMIT_REMINDER_MINUTES, commitReminderDuration, type CommitReminder, type CommitReminderSetting, type GitHost } from './useGitSession';
import React from 'react';
import Dropdown from '../../ui/Dropdown';
import { gitBranchColors, gitBranchColor } from '../../lib/gitBranchColors';
import type { WireGitInfo } from '../../../shared/ipc/ipcResults';
import BranchCreate from './BranchCreate';
import BranchActions from './BranchActions';
import type FileBrowser from './FileBrowser';
import CommitFilePicker, { ChangesList } from './CommitFilePicker';
import { CommitSubjectPreview, CommitTypeDetails, CommitTypeScopeError, CommitTypeSelect, type CommitTypeControl } from './CommitTypePicker';
import { BranchIcon, ClockIcon } from '../../ui/Icons';
import Tooltip from '../../ui/Tooltip';
import TipAnchor from '../../ui/TipAnchor';

type ChangedFiles = React.ComponentProps<typeof FileBrowser>['files'];

interface GitChipViewProps {
  /** The list of changes under the commit box (CommitFilePicker.tsx). */
  readonly changes: React.ComponentProps<typeof ChangesList>;
  readonly info: WireGitInfo;
  readonly busy: string | undefined;
  readonly error: string | undefined;
  readonly commitMessage: string;
  readonly commitType: CommitTypeControl;
  /** The subject a commit would carry now; undefined while the scope is invalid. */
  readonly commitSubject: string | undefined;
  readonly newBranch: string;
  readonly picking: boolean;
  readonly picked: readonly string[] | undefined;
  readonly changed: ChangedFiles;
  readonly onDismissError: () => void;
  readonly onSwitch: (branch: string) => void;
  readonly onMerge: (branch: string) => void;
  readonly onDelete: (branch: string) => void;
  readonly onNewBranch: (value: string) => void;
  readonly onCreateBranch: (branch: string) => void;
  readonly onCommitMessage: (value: string) => void;
  readonly onRefreshFiles: () => void;
  readonly onTogglePicking: () => void;
  readonly onPick: (paths: readonly string[]) => void;
  readonly onCommit: () => void;
  readonly onPull: () => void;
  readonly incoming: GitIncomingState;
  readonly pullAccess: GitHost['pullAccess'];
  readonly pullShortcut: string | undefined;
  readonly reminder: CommitReminder;
}

interface BranchesProps {
  readonly colors: ReadonlyMap<string, number>;
  readonly info: WireGitInfo;
  readonly working: boolean;
  readonly newBranch: string;
  readonly onSwitch: (branch: string) => void;
  readonly onMerge: (branch: string) => void;
  readonly onDelete: (branch: string) => void;
  readonly onNewBranch: (value: string) => void;
  readonly onCreateBranch: (branch: string) => void;
}

interface CommitProps {
  /** The running action's label: the Commit button says it in place, so no status row is added. */
  readonly busy: string | undefined;
  readonly branch: string;
  readonly color: number;
  readonly error: string | undefined;
  readonly dirty: boolean;
  readonly working: boolean;
  readonly message: string;
  readonly commitType: CommitTypeControl;
  readonly subject: string | undefined;
  readonly picking: boolean;
  readonly picked: readonly string[] | undefined;
  readonly changed: ChangedFiles;
  readonly onMessage: (value: string) => void;
  readonly onRefreshFiles: () => void;
  readonly onTogglePicking: () => void;
  readonly onPick: (paths: readonly string[]) => void;
  readonly onCommit: () => void;
  readonly reminder: CommitReminder;
}

function Branches({ colors, info, working, newBranch, onSwitch, onMerge, onDelete, onNewBranch, onCreateBranch }: BranchesProps) {
  const translate = useTranslate();
  return (
    <section className="git-branches" aria-label={translate('git.branch.heading')}>
      <div className="history-branches-heading">
        <h3>{translate('git.branch.heading')}</h3>
        <span>{translate('git.branch.localCount', { count: info.branches.length })}</span>
      </div>
      <div className="git-branch-list">
        {info.branches.map((branch) => (
          <BranchRow key={branch} branch={branch} colors={colors} info={info} working={working} onSwitch={onSwitch} onMerge={onMerge} onDelete={onDelete} />
        ))}
      </div>
      <BranchCreate branches={info.branches} working={working} name={newBranch} onName={onNewBranch} onCreate={onCreateBranch} />
    </section>
  );
}

function BranchRow({
  colors,
  branch,
  info,
  working,
  onSwitch,
  onMerge,
  onDelete,
}: Pick<BranchesProps, 'info' | 'colors' | 'working' | 'onSwitch' | 'onMerge' | 'onDelete'> & {
  readonly branch: string;
}) {
  const translate = useTranslate();
  const current = branch === info.branch;
  return (
    <div className={`history-branch-row ${current ? 'active' : ''}`}>
      <button
        className="history-branch-switch"
        disabled={working || current}
        aria-current={current ? true : undefined}
        aria-label={current ? translate('git.branch.currentLabel', { branch }) : translate('git.branch.switchTo', { branch })}
        onClick={() => onSwitch(branch)}
      >
        <span className="history-branch-icon" style={{ color: gitBranchColor(colors.get(branch) ?? 0) }}>
          <BranchIcon size={14} />
        </span>
        <Tooltip className="history-branch-name" text={branch} />
        {info.parked.includes(branch) && !current && (
          <span className="branch-parked" title={translate('git.branch.parkedTitle')}>
            {translate('git.branch.parkedLabel')}
          </span>
        )}
      </button>
      <BranchActions branch={branch} current={info.branch} trunk={info.trunk} disabled={working} onMerge={onMerge} onDelete={onDelete} />
    </div>
  );
}

function CommitControls({
  branch,
  color,
  dirty,
  working,
  message,
  commitType,
  subject,
  picking,
  picked,
  changed,
  onMessage,
  onTogglePicking,
  onRefreshFiles,
  onPick,
  onCommit,
  error,
  busy,
  reminder,
}: CommitProps) {
  const translate = useTranslate();
  const pickedCount = picked?.length ?? 0;
  const blocked = commitType.state.kind === 'invalid';
  const label = !dirty ? translate('git.commit.nothing') : !picking ? translate('git.commit.all') : translate('git.commit.files', { count: pickedCount });
  return (
    <>
      <div className="divider" />
      <div className="git-commit-heading">
        <h3 className="git-commit-destination">
          {translate('git.commit.to')}{' '}
          <span className={`history-graph-color-${color}`} style={{ color: gitBranchColor(color) }}>
            <BranchIcon size={12} />
            {branch}
          </span>
        </h3>
        <CommitReminderInterval reminder={reminder} disabled={working} />
      </div>
      <div className="dropdown-row" style={{ flexDirection: 'column', gap: 6 }}>
        <CommitReminderNote reminder={reminder} />
        <input
          placeholder={translate('git.commit.message')}
          aria-label={translate('git.commit.message')}
          disabled={working}
          value={message}
          onChange={(event) => onMessage(event.target.value)}
          onKeyDown={(event) => {
            // Enter that confirms an input-method candidate (Japanese, Chinese, Korean) is not a request to commit.
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && dirty && !working && !blocked) {
              onCommit();
            }
          }}
        />
        {/* The message keeps the full width; the optional type and its scope share the row beneath. */}
        <div className="git-commit-type-row">
          <CommitTypeSelect control={commitType} disabled={working} />
          <CommitTypeDetails control={commitType} disabled={working} />
        </div>
        <CommitTypeScopeError control={commitType} />
        <CommitSubjectPreview subject={subject} convention={commitType.state.kind === 'ready' ? commitType.state.convention : undefined} />
        <div className="git-commit-action-row">
          <button className="primary" disabled={working || blocked || !dirty || (picking && pickedCount === 0)} onClick={onCommit}>
            {busy === undefined ? (
              label
            ) : (
              <>
                <span className="mini-spinner" />
                {busy}
              </>
            )}
          </button>
          {dirty && (
            <CommitFilePicker
              files={changed}
              picked={picked}
              picking={picking}
              working={working}
              error={error}
              onTogglePicking={onTogglePicking}
              onRefresh={onRefreshFiles}
              onPick={onPick}
            />
          )}
        </div>
      </div>
    </>
  );
}

export default function GitChipView(props: GitChipViewProps) {
  const translate = useTranslate();
  const working = props.busy !== undefined;
  const colors = gitBranchColors(props.info.branches, props.info.trunk ?? 'main');
  return (
    <div className="git-panel-controls" aria-label={translate('git.chip.controls')} aria-busy={working}>
      {props.info.remote && (
        <GitPullControl
          incoming={props.incoming}
          busy={props.busy}
          info={props.info}
          onPull={props.onPull}
          pullAccess={props.pullAccess}
          shortcut={props.pullShortcut}
        />
      )}
      <Branches
        colors={colors}
        info={props.info}
        working={working}
        newBranch={props.newBranch}
        onSwitch={props.onSwitch}
        onMerge={props.onMerge}
        onDelete={props.onDelete}
        onNewBranch={props.onNewBranch}
        onCreateBranch={props.onCreateBranch}
      />
      <CommitControls
        branch={props.info.branch}
        color={colors.get(props.info.branch) ?? 0}
        error={props.error}
        onRefreshFiles={props.onRefreshFiles}
        dirty={props.info.dirty}
        working={working}
        busy={props.busy}
        message={props.commitMessage}
        commitType={props.commitType}
        subject={props.commitSubject}
        picking={props.picking}
        picked={props.picked}
        changed={props.changed}
        onMessage={props.onCommitMessage}
        onTogglePicking={props.onTogglePicking}
        onPick={props.onPick}
        onCommit={props.onCommit}
        reminder={props.reminder}
      />
      <ChangesList key={props.changes.projectPath} {...props.changes} />
    </div>
  );
}

// The panel's side of the reminder to commit (useGitSession.ts): one line above the commit message once the work has
// stayed uncommitted for the chosen interval, and a clock beside "Commit to" for the interval. The line never
// interrupts: no toast, no dialog, no button. It stays until a commit; Off on the clock is the way to silence it.

/** The line, or nothing while the reminder is quiet. It says what the branch chip's tooltip says. */
export function CommitReminderNote({ reminder }: { readonly reminder: CommitReminder }) {
  const translate = useTranslate();
  const format = useFormat();
  if (reminder.state.kind === 'quiet') {
    return undefined;
  }
  const duration = commitReminderDuration(reminder.nowMs - reminder.state.sinceMs, format);
  return (
    <p className="git-commit-reminder" role="status">
      {translate('git.reminder.chip', { duration })}
    </p>
  );
}

/**
 * The interval, kept for this project on this computer: the app's dropdown with a clock for its trigger, and the app's
 * tooltip naming what the clock is for and the interval chosen. The clock dims while the reminder is off.
 */
export function CommitReminderInterval({ reminder, disabled }: { readonly reminder: CommitReminder; readonly disabled: boolean }) {
  const translate = useTranslate();
  const format = useFormat();
  const label = (setting: CommitReminderSetting) => (setting === 'off' ? translate('git.reminder.off') : commitReminderDuration(setting * 60_000, format));
  const settings: readonly CommitReminderSetting[] = ['off', ...COMMIT_REMINDER_MINUTES];
  const options = settings.map((value) => ({ value, label: label(value), icon: <ClockIcon size={13} /> }));
  return (
    <TipAnchor className="git-commit-reminder-tip" text={translate('git.reminder.settingValue', { interval: label(reminder.setting) })}>
      <Dropdown<CommitReminderSetting>
        className={`git-commit-reminder-interval ${reminder.setting === 'off' ? 'is-off' : ''}`}
        menuClassName="git-commit-reminder-menu"
        menuWidthMin={120}
        ariaLabel={translate('git.reminder.setting')}
        disabled={disabled}
        value={reminder.setting}
        options={options}
        onChange={reminder.choose}
      />
    </TipAnchor>
  );
}

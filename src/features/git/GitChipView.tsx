import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import { GitPullControl } from './GitPullControl';
import type { GitIncomingState } from './useGitIncoming';
import { commitReminderDotLabel, commitReminderHint, commitReminderText, type CommitReminder, type GitHost } from './useGitSession';
import React from 'react';
import { gitBranchColors, gitBranchColor } from '../../lib/gitBranchColors';
import type { WireGitInfo } from '../../../shared/ipc/ipcResults';
import BranchCreate from './BranchCreate';
import BranchActions from './BranchActions';
import type FileBrowser from './FileBrowser';
import CommitFilePicker, { ChangesList, hasGitChanges, useGitChanges, type ChangesSource } from './CommitFilePicker';
import { CommitSubjectPreview, CommitTypeDetails, CommitTypeScopeError, CommitTypeSelect, type CommitTypeControl } from './CommitTypePicker';
import { BranchIcon } from '../../ui/Icons';
import Tooltip from '../../ui/Tooltip';

type ChangedFiles = React.ComponentProps<typeof FileBrowser>['files'];

interface GitChipViewProps {
  /** The list of changes under the commit box (CommitFilePicker.tsx): where it is read from and what its rows do. */
  readonly changes: ChangesSource & Pick<React.ComponentProps<typeof ChangesList>, 'onOpenFile' | 'onDiscardFile'>;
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
          <span className="branch-parked" data-tooltip={translate('git.branch.parkedTitle')}>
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
      <h3 className="git-commit-destination">
        {translate('git.commit.to')}{' '}
        <span className={`history-graph-color-${color}`} style={{ color: gitBranchColor(color) }}>
          <BranchIcon size={12} />
          {branch}
        </span>
      </h3>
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
        {/* The message keeps the full width; the optional type takes the row beneath, and its scope and breaking switch the next. */}
        <div className="git-commit-type-row">
          <CommitTypeSelect control={commitType} disabled={working} />
        </div>
        <CommitTypeDetails control={commitType} disabled={working} />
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
  // One read answers both the Commit button and the Changes count, so they never disagree on whether there is anything to commit.
  const files = useGitChanges(props.changes);
  const dirty = hasGitChanges(files, props.info);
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
        dirty={dirty}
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
      <ChangesList
        key={props.changes.projectPath}
        files={files}
        info={props.info}
        onOpenFile={props.changes.onOpenFile}
        onDiscardFile={props.changes.onDiscardFile}
      />
    </div>
  );
}

// The panel's side of the reminder to commit (useGitSession.ts): one line above the commit message once the work has
// stayed uncommitted for an hour or grown to a couple of hundred changed lines, saying which. The line never interrupts:
// no toast, no dialog, no button, no setting. It stays until a commit.

/** The line, or nothing while the reminder is quiet. It says what the branch chip's tooltip says. */
export function CommitReminderNote({ reminder }: { readonly reminder: CommitReminder }) {
  const translate = useTranslate();
  const format = useFormat();
  const text = commitReminderText(reminder, translate, format);
  if (text === undefined) {
    return undefined;
  }
  return (
    <p className="git-commit-reminder" role="status">
      {text}
    </p>
  );
}

/**
 * The rail's Git tab dot, in Desktop and in Studio (commitReminderDot.ts): grey and small from the first uncommitted
 * change, the accent colour at the usual size once the reminder to commit is due. The size and the name a screen reader
 * hears change with it, so the state never rests on colour alone. Nothing without changes, or where there is no reminder
 * (a role without the Git panel).
 */
export function CommitReminderRailDot({ reminder }: { readonly reminder: CommitReminder | undefined }) {
  const translate = useTranslate();
  const format = useFormat();
  const label = reminder === undefined ? undefined : commitReminderDotLabel(reminder, translate, format);
  if (reminder === undefined || label === undefined) {
    return undefined;
  }
  const { kind } = reminder.dot;
  return <span className={kind === 'grey' ? 'rail-badge is-pending' : 'rail-badge'} data-state={kind} role="status" aria-label={label} />;
}

/**
 * A rail tooltip's words, in Desktop and in Studio: the button's name and key, and for the Git tab, while its dot shows,
 * one more sentence on what the dot's grey or colour means (commitReminderHint).
 */
export function CommitReminderRailTip({ label, reminder }: { readonly label: string; readonly reminder: CommitReminder | undefined }) {
  const translate = useTranslate();
  const hint = reminder === undefined ? undefined : commitReminderHint(reminder, translate);
  if (hint === undefined) {
    return label;
  }
  return (
    <span className="rail-tooltip-noted">
      {label}
      <span className="rail-tooltip-note">{hint}</span>
    </span>
  );
}

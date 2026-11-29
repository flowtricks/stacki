// The one git session behind the History panel's controls and the title bar's pull button: one lock, one pull path and
// one pending merge review. Why one: the top bar and the shortcut pull while the panel is closed, so the lock that stops
// two git actions at once, the toasts and the conflict review cannot belong to the panel. The reminder to commit lives
// here for the same reason: the panel, the branch chip and the rail's Git tab all show it (see its section below).
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { assert } from '../../../shared/core/assert';
import type { Formatters } from '../../../shared/core/i18n/format';
import type { IpcResults } from '../../../shared/ipc/ipcResults';
import { withReferencedMessage } from '../../../shared/core/i18n/referencedMessage';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { cleanErrorKeepingReference, type Failure } from '../../lib/cleanError';
import { translateErrorText } from '../../lib/i18n/translateErrorText';
import { forgetProjectPreference, loadProjectPreference, saveProjectPreference, type ProjectPreferenceSpec } from '../../lib/projectPreference';
import { parseCommitHash } from '../../../shared/ipc/commitAvatars';
import { windowHeld } from '../../ui/busyLock';
// The commit type's key, so both Git preferences tell projects apart the same way (Studio's included).
import { COMMIT_TYPE_PROJECTS_MAX, commitTypeProjectKey } from './commitTypePreference';
import { pullGitBranch } from './gitChipBridge';
import type { Conflict } from './gitConflictModel';

export type ToastKind = 'error' | 'success' | 'info';
export type ShowToast = (message: string, kind: ToastKind) => void;
type ActionWork = () => Promise<void>;
export type RunAction = (work: ActionWork, successMessage: string | undefined, label?: string) => Promise<boolean>;
export type PendingConflict = Conflict & { readonly deleteAfter: boolean };

export interface GitProject {
  readonly path: string;
  readonly name: string;
}

/** What the editor around the session provides. */
export interface GitHost {
  readonly info: IpcResults['git:info'] | undefined;
  readonly refresh: () => Promise<unknown>;
  /** The editor's own long-running work; no git action starts during it. */
  readonly busy: string | undefined;
  readonly project: GitProject;
  readonly showToast: ShowToast;
  readonly flushSave: () => Promise<unknown>;
  readonly onWorktreeChanged?: (() => Promise<unknown>) | undefined;
  /** A pull merged everything GitHub had, so the incoming count is now zero. */
  readonly onPulled?: (() => void) | undefined;
  /** `blocked` while the editor shows a state that reloading the files would break; a pull is refused then. */
  readonly pullAccess?: 'allowed' | 'blocked';
}

/** The pull in progress. `commits` is the count it set out to bring in, when that was known. */
export interface PullProgress {
  readonly commits: number | undefined;
}

export interface GitSession {
  readonly host: GitHost;
  /** The running action's label, the editor's own work included. */
  readonly busy: string | undefined;
  readonly pulling: PullProgress | undefined;
  readonly error: string | undefined;
  readonly setError: React.Dispatch<React.SetStateAction<string | undefined>>;
  readonly runAction: RunAction;
  /** A merge waiting for the person's review (GitSessionDialogs.tsx). */
  readonly conflict: PendingConflict | undefined;
  readonly setConflict: React.Dispatch<React.SetStateAction<PendingConflict | undefined>>;
  readonly pull: (commits: number | undefined) => void;
  /** The reminder to commit, shared by the panel's note, the title bar's branch chip and the rail's Git tab. */
  readonly reminder: CommitReminder;
}

export function useGitSession(host: GitHost): GitSession {
  const translate = useTranslate();
  const [pulling, setPulling] = useState<PullProgress | undefined>(undefined);
  const [conflict, setConflict] = useState<PendingConflict | undefined>(undefined);
  const settled = useCallback(() => setPulling(undefined), []);
  const action = useActionRunner(host, translate, settled);
  const reminder = useCommitReminder(host.info, host.project);
  const busy = action.busy ?? host.busy;
  const pull = (commits: number | undefined): void => {
    const info = host.info;
    if (!info?.isRepo || !info.head || info.branch === 'HEAD') {
      return;
    }
    // A review that is still open is the pull already under way; the window is held by Design mode and the busy cover.
    if (host.pullAccess === 'blocked' || windowHeld() || conflict !== undefined) {
      return;
    }
    // runAction reports its own failures and refuses a second action while one runs.
    void action.runAction(
      async () => {
        setPulling({ commits });
        await pullBranch({ host, branch: info.branch, translate }, setConflict);
      },
      undefined,
      translate('git.busy.pulling'),
    );
  };
  return {
    host,
    busy,
    pulling,
    error: action.error,
    setError: action.setError,
    runAction: action.runAction,
    conflict,
    setConflict,
    pull,
    reminder,
  };
}

async function pullBranch(
  { host, branch, translate }: { readonly host: GitHost; readonly branch: string; readonly translate: Translator },
  onConflict: (conflict: PendingConflict) => void,
): Promise<void> {
  const result = await gitValue(pullGitBranch(host.project.path, branch));
  if ('conflicted' in result) {
    onConflict({ ...result, deleteAfter: false });
  } else if ('dirty' in result) {
    host.showToast(translate('git.pull.dirty'), 'error');
  } else {
    host.onPulled?.();
    host.showToast(translate(result.changed ? 'git.pull.done' : 'git.pull.upToDate'), 'success');
  }
}

export async function gitValue<Value>(pending: Promise<{ readonly ok: true; readonly value: Value } | Failure>): Promise<Value> {
  const result = await pending;
  if (!result.ok) {
    // The reference rides in the message so `runAction` can show our own sentences in the person's language.
    throw new Error(withReferencedMessage(result.error, result.errorRef));
  }
  return result.value;
}

function useActionRunner({ flushSave, refresh, onWorktreeChanged, showToast, busy: externalBusy }: GitHost, translate: Translator, settled: () => void) {
  const [busy, setBusy] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const pending = useRef(false);
  const runAction = useCallback<RunAction>(
    async (work, successMessage, label = translate('git.busy.working')) => {
      if (pending.current || externalBusy) {
        return false;
      }
      // A synchronous lock also covers repeated clicks before React rerenders.
      pending.current = true;
      setBusy(label);
      setError(undefined);
      try {
        await flushSave();
        await work();
        await refresh();
        await onWorktreeChanged?.();
        if (successMessage) {
          showToast(successMessage, 'success');
        }
        return true;
      } catch (caught: unknown) {
        const message = translateErrorText(cleanErrorKeepingReference(caught), translate);
        setError(message);
        showToast(message, 'error');
        return false;
      } finally {
        pending.current = false;
        setBusy(undefined);
        settled();
      }
    },
    [externalBusy, flushSave, onWorktreeChanged, refresh, settled, showToast, translate],
  );
  return { busy, error, setError, runAction } as const;
}

/*
 * The reminder to commit: once a project has held uncommitted changes for a while, the Git panel, the branch chip and
 * the rail's Git tab say so (GitChipView.tsx, BranchIndicator.tsx, DesktopGitPull.tsx).
 *
 * Why a reminder and not automatic backups: a commit is the step people come back to, share and publish. A safety net
 * that saves work on its own teaches people new to Git that committing is optional; a reminder teaches the habit.
 *
 * What is measured is how long the work has stayed uncommitted, never how old the last commit is: a project last
 * committed weeks ago and opened today has nothing to commit until something changes, and an hour with no changes is
 * no reason to remind anyone. The clock starts the first time Stacki sees uncommitted changes on a commit and stops
 * as soon as there are none; a new commit under remaining changes starts it again, since a commit is what it asks for.
 * When it started, and on which commit, is kept per project on this computer: reopened on that same commit with
 * changes, the project is the same uncommitted work, so the clock goes on from then and a reminder already due shows
 * at once. On any other commit (one made elsewhere, an amend, another branch) the changes are newer, and it starts at
 * opening.
 *
 * Both that start and the person's choice of interval are kept per project on this computer
 * (src/lib/projectPreference.ts), never in the project; on by default at one hour, because the habit is the point and
 * the reminder writes nothing in the project.
 */

export const COMMIT_REMINDER_MINUTES = [30, 60, 120, 240] as const;
export type CommitReminderMinutes = (typeof COMMIT_REMINDER_MINUTES)[number];
export type CommitReminderSetting = 'off' | CommitReminderMinutes;
export const COMMIT_REMINDER_DEFAULT: CommitReminderSetting = 60;

/** How long the work has been uncommitted, and on which commit (undefined in a repository with none yet). */
export type CommitReminderClock = { readonly kind: 'clean' } | { readonly kind: 'dirty'; readonly sinceMs: number; readonly head: string | undefined };

/** What a git read says: nothing to commit, or changes on a commit. */
export type CommitReminderRead = { readonly kind: 'clean' } | { readonly kind: 'dirty'; readonly head: string | undefined };

/** When the uncommitted work began and on which commit, as kept on this computer between openings. */
export interface CommitReminderStart {
  readonly sinceMs: number;
  readonly head: string;
}

/** What the panel and the chip show. `dueAtMs` is when a quiet reminder becomes due, if one is on its way. */
export type CommitReminderState = { readonly kind: 'quiet'; readonly dueAtMs: number | undefined } | { readonly kind: 'due'; readonly sinceMs: number };

export const CLEAN_CLOCK: CommitReminderClock = { kind: 'clean' };

/**
 * The clock after a git read: kept while the changes stay on the same commit, stopped when there are none, and
 * otherwise started, from the kept start when it was on this very commit (the same work, left uncommitted while the
 * project was closed), or from now.
 */
export function nextCommitReminderClock(
  clock: CommitReminderClock,
  read: CommitReminderRead,
  nowMs: number,
  kept: CommitReminderStart | undefined,
): CommitReminderClock {
  assert(Number.isFinite(nowMs), 'Commit reminder: the time is a number');
  if (read.kind === 'clean') {
    return CLEAN_CLOCK;
  }
  if (clock.kind === 'dirty' && clock.head === read.head) {
    return clock;
  }
  if (kept !== undefined && kept.head === read.head) {
    // A start ahead of now means this computer's clock went back: the work is counted from now instead.
    if (kept.sinceMs <= nowMs) {
      return { kind: 'dirty', sinceMs: kept.sinceMs, head: read.head };
    }
  }
  return { kind: 'dirty', sinceMs: nowMs, head: read.head };
}

/** A kept start, or undefined for anything an earlier build or another hand may have left there. */
export function parseCommitReminderStart(raw: unknown): CommitReminderStart | undefined {
  if (typeof raw !== 'object' || raw === null) {
    return undefined;
  }
  const value: Readonly<Record<string, unknown>> = { ...raw };
  const sinceMs = value['sinceMs'];
  if (typeof sinceMs !== 'number' || !Number.isSafeInteger(sinceMs) || sinceMs < 0) {
    return undefined;
  }
  try {
    return { sinceMs, head: parseCommitHash(value['head']) };
  } catch {
    // Not a full commit hash: an unreadable start is no start, never a reason to stop.
    return undefined;
  }
}

/** Due once the work has stayed uncommitted for the interval, and until a commit or Off: nothing snoozes it. */
export function commitReminderState(clock: CommitReminderClock, setting: CommitReminderSetting, nowMs: number): CommitReminderState {
  assert(Number.isFinite(nowMs), 'Commit reminder: the time is a number');
  if (setting === 'off') {
    return { kind: 'quiet', dueAtMs: undefined };
  }
  if (clock.kind === 'clean') {
    return { kind: 'quiet', dueAtMs: undefined };
  }
  const dueAtMs = clock.sinceMs + minutesMs(setting);
  assert(dueAtMs > clock.sinceMs, 'Commit reminder: a reminder is due after the work became uncommitted');
  if (nowMs < dueAtMs) {
    return { kind: 'quiet', dueAtMs };
  }
  return { kind: 'due', sinceMs: clock.sinceMs };
}

/**
 * When a due reminder's shown time next changes, as commitReminderDuration words it: the next whole minute under an
 * hour, the next whole hour from there.
 */
export function nextCommitReminderRefreshMs(sinceMs: number, nowMs: number): number {
  assert(Number.isFinite(sinceMs), 'Commit reminder: the time is a number');
  assert(nowMs >= sinceMs, 'Commit reminder: the work became uncommitted before now');
  const minutes = Math.floor((nowMs - sinceMs) / 60_000);
  const minutesNext = minutes < 60 ? minutes + 1 : (Math.floor(minutes / 60) + 1) * 60;
  const refreshMs = sinceMs + minutesNext * 60_000;
  assert(refreshMs > nowMs, 'Commit reminder: the next refresh is ahead');
  return refreshMs;
}

/** A stored interval, or undefined for anything an earlier build or another hand may have left there. */
export function parseCommitReminderSetting(raw: unknown): CommitReminderSetting | undefined {
  if (raw === 'off') {
    return 'off';
  }
  return COMMIT_REMINDER_MINUTES.find((minutes) => minutes === raw);
}

/** A span of time in the locale's own words, in whole minutes under an hour and whole hours from there ("30 minutes", "2 hours"). */
export function commitReminderDuration(durationMs: number, format: Pick<Formatters, 'formatNumber'>): string {
  assert(Number.isFinite(durationMs), 'Commit reminder: a duration is a number');
  assert(durationMs >= 0, 'Commit reminder: a duration is not negative');
  const minutes = Math.floor(durationMs / 60_000);
  if (minutes < 60) {
    return format.formatNumber(minutes, { style: 'unit', unit: 'minute', unitDisplay: 'long' });
  }
  return format.formatNumber(Math.floor(minutes / 60), { style: 'unit', unit: 'hour', unitDisplay: 'long' });
}

export const COMMIT_REMINDER_SPEC: ProjectPreferenceSpec<CommitReminderSetting> = {
  storageKey: 'stacki.git.commitReminders',
  // The interval is kept beside the commit type, per project and on this computer, so both remember as many projects;
  // past the bound the oldest choice falls back to the default.
  projectsMax: COMMIT_TYPE_PROJECTS_MAX,
  parseValue: parseCommitReminderSetting,
};

export const COMMIT_REMINDER_START_SPEC: ProjectPreferenceSpec<CommitReminderStart> = {
  storageKey: 'stacki.git.uncommittedSince',
  // Kept beside the interval, for as many projects; a project past the bound counts again from its next opening.
  projectsMax: COMMIT_TYPE_PROJECTS_MAX,
  parseValue: parseCommitReminderStart,
};

export interface CommitReminder {
  readonly setting: CommitReminderSetting;
  readonly state: CommitReminderState;
  /** The time the state was computed at, so the elapsed time shown agrees with it. */
  readonly nowMs: number;
  readonly choose: (setting: CommitReminderSetting) => void;
}

type Repository = IpcResults['git:info'] | undefined;

/** The reminder for the project on screen, driven by the git info the editor already keeps current. */
export function useCommitReminder(info: Repository, project: GitProject): CommitReminder {
  const projectKey = commitTypeProjectKey(project);
  const setting = useReminderSetting(projectKey);
  const [tracked, setTracked] = useState(() => ({ projectKey, clock: CLEAN_CLOCK }));
  const [nowMs, setNowMs] = useState(() => Date.now());
  // Another project's clock is never carried over.
  const clock = tracked.projectKey === projectKey ? tracked.clock : CLEAN_CLOCK;
  const worktree = worktreeOf(info);
  const head = info?.isRepo ? info.head : undefined;
  useEffect(() => {
    // Until git answers, the clock keeps what it knew.
    if (worktree === 'unknown') {
      return;
    }
    const read: CommitReminderRead = worktree === 'dirty' ? { kind: 'dirty', head } : { kind: 'clean' };
    const kept = loadProjectPreference(COMMIT_REMINDER_START_SPEC, projectKey);
    setTracked((previous) => {
      const base = previous.projectKey === projectKey ? previous.clock : CLEAN_CLOCK;
      const next = nextCommitReminderClock(base, read, Date.now(), kept);
      return next === previous.clock ? previous : { projectKey, clock: next };
    });
  }, [worktree, head, projectKey]);
  useEffect(() => {
    // Written only once the clock agrees with git's last answer: before the clock catches up, or before git answers
    // at all, what is kept is left as it was.
    if (worktree === 'clean' && clock.kind === 'clean') {
      forgetProjectPreference(COMMIT_REMINDER_START_SPEC, projectKey);
    }
    if (worktree === 'dirty' && clock.kind === 'dirty' && clock.head !== undefined) {
      saveProjectPreference(COMMIT_REMINDER_START_SPEC, projectKey, { sinceMs: clock.sinceMs, head: clock.head });
    }
  }, [worktree, clock, projectKey]);
  const state = commitReminderState(clock, setting.value, nowMs);
  // Quiet: wake when it becomes due. Due: wake when the time it shows next changes, since nothing else moves it.
  const wakeAtMs = state.kind === 'quiet' ? state.dueAtMs : nextCommitReminderRefreshMs(state.sinceMs, nowMs);
  useEffect(() => {
    if (wakeAtMs === undefined) {
      return undefined;
    }
    // The longest wait is the longest interval, well under what a browser timer holds (about 24 days).
    const delayMs = Math.max(wakeAtMs - Date.now(), 0);
    assert(delayMs <= minutesMs(240), 'Commit reminder: the wait is at most the longest interval');
    const timer = setTimeout(() => setNowMs(Date.now()), delayMs);
    return () => clearTimeout(timer);
  }, [wakeAtMs]);
  return {
    setting: setting.value,
    state,
    nowMs,
    choose: setting.choose,
  };
}

/** The interval chosen for the project on screen, or the default, and how to change it. */
function useReminderSetting(projectKey: string): { readonly value: CommitReminderSetting; readonly choose: (value: CommitReminderSetting) => void } {
  const [choice, setChoice] = useState(() => ({ projectKey, value: loadProjectPreference(COMMIT_REMINDER_SPEC, projectKey) }));
  // Another project's choice is never carried over: the stored one is read again.
  const stored = choice.projectKey === projectKey ? choice.value : loadProjectPreference(COMMIT_REMINDER_SPEC, projectKey);
  if (choice.projectKey !== projectKey) {
    setChoice({ projectKey, value: stored });
  }
  return {
    value: stored ?? COMMIT_REMINDER_DEFAULT,
    choose: (value) => {
      setChoice({ projectKey, value });
      saveProjectPreference(COMMIT_REMINDER_SPEC, projectKey, value);
    },
  };
}

function worktreeOf(info: Repository): 'dirty' | 'clean' | 'unknown' {
  if (info === undefined) {
    return 'unknown';
  }
  if (info.isRepo) {
    return info.dirty ? 'dirty' : 'clean';
  }
  return 'clean';
}

function minutesMs(minutes: CommitReminderMinutes): number {
  return minutes * 60_000;
}

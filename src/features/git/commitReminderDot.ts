// The rail Git tab's dot for uncommitted work, as one pure model for Desktop's rail (LeftRail.tsx) and Studio's
// (studio/src/app/EditorRail.tsx). Both read the same three facts from their own git status and get the same answer, so the
// dot's states, sizes, names and tooltips never drift between the apps. useGitSession.ts builds the reminder to commit
// on it; the rail draws it through CommitReminderRailDot (GitChipView.tsx).
//
// Why grey first: every edit is saved to disk at once, so from the first change there is something not yet a version.
// People new to Git could not tell until the reminder fired, so a muted grey dot states that fact from the first change.
// It is grey so that a dot nearly always on does not shout. It turns the accent colour, a size larger so the change reads
// without colour, once the work has piled up enough to matter (see useGitSession.ts for why these two thresholds).
import { assert } from '../../../shared/core/assert';

/**
 * How long uncommitted work may wait before the reminder shows. An hour is long enough that a person in the middle of a
 * task is not nagged mid-thought, and short enough that a day's work never goes uncommitted without a word.
 */
export const COMMIT_REMINDER_INTERVAL_MS = 60 * 60_000;

/**
 * The changed lines (added plus deleted, across all files) at which the reminder shows whatever the time. About two
 * hundred lines is the size past which a change is hard to review at a glance and costly to lose or to describe in one
 * commit message: the figure review guidance for a single change commonly gives, and the edge of what one sitting of
 * visual edits (a section restyled, a page rebuilt) adds up to.
 */
export const COMMIT_REMINDER_LINES = 200;

/** What git status says about the uncommitted work. Ignored and generated files are never counted by either app. */
export interface CommitReminderChanges {
  /** Files with uncommitted changes; a binary file counts as a change with no lines. */
  readonly changedFiles: number;
  /** Lines added plus deleted across them, or undefined when they could not be counted (then time alone applies). */
  readonly changedLines: number | undefined;
  /** How long the oldest uncommitted change has waited, or undefined with nothing uncommitted. */
  readonly oldestChangeAgeMs: number | undefined;
}

/**
 * The dot: none with nothing to commit, grey from the first uncommitted change, and the accent colour once the reminder is
 * due, for its reason. `label` names the dot for a screen reader, `hint` is the tooltip's sentence on what it means.
 */
export type CommitReminderDot =
  | { readonly kind: 'none' }
  | { readonly kind: 'grey'; readonly label: 'git.reminder.dot.pending'; readonly hint: 'git.reminder.hint.pending' }
  | { readonly kind: 'colour'; readonly reason: 'lines' | 'time'; readonly label: 'git.reminder.dot.due'; readonly hint: 'git.reminder.hint.due' };

export const NO_COMMIT_REMINDER_DOT: CommitReminderDot = { kind: 'none' };

/**
 * The dot for the uncommitted work: colour at COMMIT_REMINDER_LINES changed lines or after COMMIT_REMINDER_INTERVAL_MS,
 * whichever comes first (lines wins when both hold: its sentence is a plain fact that needs no clock), grey before that,
 * none without a change.
 */
export function commitReminderDot(changes: CommitReminderChanges): CommitReminderDot {
  const { changedFiles, changedLines, oldestChangeAgeMs } = changes;
  assert(Number.isSafeInteger(changedFiles), 'Commit reminder dot: changed files are a whole number');
  assert(changedFiles >= 0, 'Commit reminder dot: changed files are not negative');
  if (changedLines !== undefined) {
    assert(Number.isSafeInteger(changedLines), 'Commit reminder dot: changed lines are a whole number');
    assert(changedLines >= 0, 'Commit reminder dot: changed lines are not negative');
  }
  if (changedFiles === 0) {
    // Nothing uncommitted: whatever line count or age a stale read left is not a reason for a dot.
    return NO_COMMIT_REMINDER_DOT;
  }
  assert(oldestChangeAgeMs !== undefined, 'Commit reminder dot: uncommitted work has an age');
  assert(oldestChangeAgeMs >= 0, 'Commit reminder dot: the oldest change is not in the future');
  if (changedLines !== undefined && changedLines >= COMMIT_REMINDER_LINES) {
    return { kind: 'colour', reason: 'lines', label: 'git.reminder.dot.due', hint: 'git.reminder.hint.due' };
  }
  if (oldestChangeAgeMs >= COMMIT_REMINDER_INTERVAL_MS) {
    return { kind: 'colour', reason: 'time', label: 'git.reminder.dot.due', hint: 'git.reminder.hint.due' };
  }
  return { kind: 'grey', label: 'git.reminder.dot.pending', hint: 'git.reminder.hint.pending' };
}

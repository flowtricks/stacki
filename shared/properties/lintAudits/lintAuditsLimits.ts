// The bounds of the lint-audits feature (docs/lint-audits.md). None of them caps the person's content: a run reports
// every finding the tool prints and every rule the project sets (AGENTS.md rule 11). What is bounded here is what
// the outside world imposes or what Stacki itself keeps: how long a tool may run, how many undo steps stay in memory.

export const LINT_AUDITS_LIMITS = {
  /** The shortest deadline a caller may give a run: below this no tool starts and answers. */
  deadlineMsMin: 1_000,
  /** The longest deadline a caller may give a run: Lighthouse CI on a slow page takes minutes, never an hour. */
  deadlineMsMax: 30 * 60_000,
  /** How long reading a tool's effective settings (`--print-config`, the rule descriptions) may take. */
  readMsMax: 60_000,
  /** How long an install of the tools may take: an outside process, not the person's content. */
  installMsMax: 10 * 60_000,
  /** Undo steps the main process keeps (TextUndoStore); the oldest is forgotten past this. */
  undoEntriesMax: 32,
  /** Characters of a tool's complaint kept for a failure's detail: a toast's worth, from an outside process. */
  detailCharsMax: 400,
} as const satisfies Record<string, number>;
